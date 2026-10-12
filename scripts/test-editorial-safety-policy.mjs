import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { sameMunicipalWeatherSuspension } from './editorial-topic-policy.mjs';
import ts from 'typescript';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { automaticSourceDateStatus, channelsForReach } from '../supabase/functions/_shared/editorial-policy.mjs';
import * as editorialPolicy from '../supabase/functions/_shared/editorial-policy.mjs';

const generator = fs.readFileSync(new URL('./generate-formi-portal-content.mjs', import.meta.url), 'utf8');
const auditor = fs.readFileSync(new URL('./audit-email-alert-post-distribution.mjs', import.meta.url), 'utf8');
function extract(source, name) {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  assert(start >= 0, name);
  const end = source.indexOf('\n}', start);
  assert(end > start, name);
  return source.slice(start, end + 2);
}
function context(source, names, globals = {}) {
  const ctx = vm.createContext({ console, Buffer, Date, URL, process: {env:{}}, ...globals });
  vm.runInContext(names.map(name => extract(source, name)).join('\n'), ctx);
  return ctx;
}

const cover = context(generator, ['generateImage', 'validateCoverBufferForSocialCrops'], {
  OPENAI_API_KEY: '', process: { env: { ASNOTICIAS_ALLOW_AI_IMAGES: '1' } },
});
assert.equal(await cover.generateImage({imagePrompt:'invent a factory'}, []), '');
assert.equal(await cover.generateImage({imagePrompt:'invent a factory'}, [{url:'https://example.org/photo.jpg'}]), '');
assert.equal((await cover.validateCoverBufferForSocialCrops(Buffer.alloc(2048), {})).ok, false);
const resolver = extract(generator, 'resolveArticleCoverImage');
assert(resolver.includes('{photoEditOnly:true,retryQa:true}'), 'Source recovery enables a bounded correction of rejected crops');
assert(resolver.indexOf('const repairedSourceCover') < resolver.indexOf('await searchPexelsCoverCandidates'), 'Recover the source photograph before stock');
assert(resolver.indexOf('const repairedReferenceCover') < resolver.indexOf('await discoverSubjectVisualCandidates'), 'All source references precede wider searches');
assert(resolver.includes('missing_real_photo'));
assert(extract(generator, 'mirrorReferenceImageToSupabase').includes('validateCoverBufferForSocialCrops(normalizedBuffer'));
assert(!extract(generator, 'validateRawCoverCandidateRelevance').includes('ok: !candidateHasVisualDomainMismatch'));
assert(extract(generator,'validateRawCoverCandidateRelevance').includes("fit: 'inside'"), 'Inspect the whole source photo before judging its crop');
assert(extract(generator,'generateImage').includes('validateEditedPhotoFidelity(referenceInputs, normalizedBuffer, article)'), 'Edited photos require original-versus-output identity QA');
assert(!extract(generator,'generateImage').includes('options.allowLastResort'), 'No bypass when edited photo fails QA');

const weakCover=context(generator,['normalizeText','isLikelyWeakCoverImageCandidate']);
assert(!weakCover.isLikelyWeakCoverImageCandidate('https://estaticos-cdn.prensaiberica.es/clip/870e075f_16-9-discover-aspect-ratio_default_0_x1024y307.jpg'));
assert(weakCover.isLikelyWeakCoverImageCandidate('https://example.org/default-avatar.jpg'));
assert(weakCover.isLikelyWeakCoverImageCandidate('https://example.org/placeholder.png'));
assert(!weakCover.isLikelyWeakCoverImageCandidate('https://example.org/photo-thumbnail.jpg','Foto con texto sobreimpreso',{allowPhotoRepair:true}));
assert(!weakCover.isLikelyWeakCoverImageCandidate('https://example.org/captura-acto.jpg','Fotografia de la visita',{allowPhotoRepair:true}));
assert(weakCover.isLikelyWeakCoverImageCandidate('https://example.org/placeholder.png','',{allowPhotoRepair:true}));
const editInputs=context(generator,['buildReferenceImageInputs'],{
  normalizePublicUrl:v=>v,
  isLikelyWeakCoverImageCandidate:()=>{throw Error('Already assessed photo must not be rejected again by filename');},
  referenceImageToInputDataUrl:async url=>({imageUrl:'data:image/png;base64,photo',sourceUrl:url}),
});
assert.equal((await editInputs.buildReferenceImageInputs([{url:'https://example.org/captura-photo-thumbnail.jpg',caption:'Foto con texto sobreimpreso'}])).length,1);
const cropSizes=[];
const crops=context(generator,['validateCoverBufferForSocialCrops','extractResponseText'],{
  OPENAI_API_KEY:'test',OPENAI_CHAT_MODEL:'test',OPENAI_TEXT_REASONING_EFFORT:'low',
  validateCoverPixelGeometry:async()=>({ok:true}),
  sharp:()=>{const image={rotate:()=>image,resize:(w,h)=>{cropSizes.push([w,h]);return image;},jpeg:()=>image,toBuffer:async()=>Buffer.alloc(2048)};return image;},
  fetchOpenAiWithRetry:async(_,url,request)=>{
    const images=JSON.parse(request.body).input[0].content.filter(c=>c.type==='input_image');
    assert.equal(images.length,3,'Visual QA receives three actual crops');
    return {json:async()=>({output_text:'{"ok":true,"reason":"subject preserved"}'})};
  },
});
assert((await crops.validateCoverBufferForSocialCrops(Buffer.alloc(2048),{title:'Test'})).ok);
assert.deepEqual(cropSizes,[[768,432],[480,600],[360,640]]);

const pixelQA=context(generator,['validateCoverPixelGeometry'],{sharp,assessCoverGeometry:editorialPolicy.assessCoverGeometry});
const sample=Buffer.alloc(160*90*3);
for(let y=0;y<90;y++)for(let x=0;x<160;x++) {
  const offset=(y*160+x)*3;
  sample[offset]=30+(x*13+y*7)%160; sample[offset+1]=40+(x*7+y*3)%150; sample[offset+2]=50+(x+y*9)%140;
}
const fullPhoto=await sharp(sample,{raw:{width:160,height:90,channels:3}}).resize(1600,900).png().toBuffer();
assert((await pixelQA.validateCoverPixelGeometry(fullPhoto)).ok);
for(const vertical of [true,false]) {
  const boxed=Buffer.from(sample);
  for(let y=0;y<90;y++)for(let x=0;x<160;x++) {
    if(vertical ? x<18||x>=142 : y<9||y>=81) boxed.fill(0,(y*160+x)*3,(y*160+x)*3+3);
  }
  const image=await sharp(boxed,{raw:{width:160,height:90,channels:3}}).resize(1600,900,{kernel:'nearest'}).png().toBuffer();
  const verdict=await pixelQA.validateCoverPixelGeometry(image);
  assert.equal(verdict.ok,false,'A true 16:9 canvas with embedded black bars is not a filled photograph');
  assert(verdict.reason.includes(vertical?'sidebars':'letterbox'));
  crops.validateCoverPixelGeometry=async()=>verdict;
  assert.equal((await crops.validateCoverBufferForSocialCrops(image,{})).ok,false,'Pixel rejection cannot be overridden by positive model QA');
}
const darkPhoto=Buffer.from(sample,0,sample.length).map(value=>5+value%20);
assert((await pixelQA.validateCoverPixelGeometry(await sharp(darkPhoto,{raw:{width:160,height:90,channels:3}}).resize(1600,900).png().toBuffer())).ok,'A dark but textured full-frame image is not padding');
const wrongRatio=await sharp(fullPhoto).resize(1200,840).png().toBuffer();
assert.equal((await pixelQA.validateCoverPixelGeometry(wrongRatio)).reason,'cover_not_exact_16_9');

const territoryLabels=['Archena','Cieza','Las Torres de Cotillas','Murcia','Región de Murcia','Interés general'];
const territory=context(generator,['normalizeText','normalizeTerritoryKey','normalizeTerritoryLabel','sourceTerritoryText','sourceMentionsTerritory','isStrictLocalTerritory','inferItemTerritory','inferBroadTerritoryFromText','resolveResearchItemTerritory','resolveArticleTerritory'],{
  CORE_PUEBLOS:new Set(['Cieza','Las Torres de Cotillas']),
  TERRITORY_RULES:[['Archena',/\barchena\b/i],['Cieza',/\bcieza\b/i],['Las Torres de Cotillas',/\blas torres de cotillas\b/i],['Región de Murcia',/\bregi[oó]n de murcia\b|\bcarm\b/i]],
  TERRITORY_KEY_TO_LABEL:new Map(territoryLabels.map(label=>[label.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),label])),
});
const housingLead={territory:'Las Torres de Cotillas',title:'Miles de murcianos salen a las calles contra la crisis de la vivienda',sourceArticleText:'Miles de personas marchan en Murcia por la vivienda.',sourceName:'Google Alerts Las Torres de Cotillas'};
assert.equal(territory.resolveResearchItemTerritory(housingLead),'Murcia','Alert label cannot override the documented event location');
assert.equal(territory.resolveArticleTerritory({},[housingLead]),'Murcia');
assert.equal(territory.resolveResearchItemTerritory({...housingLead,title:'Las Torres de Cotillas abre su biblioteca'}),'Las Torres de Cotillas');
assert.equal(territory.resolveResearchItemTerritory({territory:'Las Torres de Cotillas',title:'La Región de Murcia amplía las ayudas sociales',sourceName:'Las Torres de Cotillas'}),'Región de Murcia');
assert.equal(territory.resolveResearchItemTerritory({territory:'Cieza',title:'Nueva ley de vivienda',sourceName:'Cieza noticias'}),'','Publisher/alert names alone cannot establish a local territory');

const recoveredImage='https://test.supabase.co/storage/v1/object/public/post-images/repaired.webp';
const candidate={url:'https://source.example/photo.jpg',source:'source_article_image',sourceImageKind:'source_article_figure',sourceUrl:'https://source.example/article',caption:'A relevant real photo',sourceName:'Source'};
let editCalls=0,stockCalls=0,rawUsable=false,editSucceeds=true,related=true;
const resolveCover=context(generator,['resolveArticleCoverImage'],{
  normalizePublicUrl:v=>v||'',normalizeCoverImageIdentityUrl:v=>v||'',cleanMarkdownLabel:v=>v,
  resolveTrustedPrimarySourceUrl:()=>candidate.sourceUrl,toArticleSourceItems:()=>[],sourceDirectlyMatchesArticle:()=>true,
  fetchVisualReferenceFromUrl:async()=>'',articleLooksTooSpecificForStockCover:()=>true,
  isArticleBodyImageCandidate:()=>true,candidateMatchesArticleSubject:()=>true,candidateMissesArticleSubject:()=>false,
  isLikelySourceBrandingImage:()=>false,isLikelyWeakCoverImageCandidate:()=>false,isLikelyPosterOrBannerCoverCandidate:()=>false,
  candidateHasVisualDomainMismatch:()=>false,isManualRequestedCoverCandidate:()=>false,isReferenceCoverCandidate:c=>c.source==='source_reference_cover',
  isDirectSourceCoverCandidate:c=>c.source==='source_article_image',shouldUseCandidateAsRawCover:()=>true,
  validateRawCoverCandidateRelevance:async c=>({ok:related || c.source==='pexels_contextual_image',relatedPhoto:related,repairable:related}),
  mirrorReferenceImageToSupabase:async(url,slug,options)=>{if(!rawUsable)options.onCropRejected?.('speaker face lost in Stories');return rawUsable?recoveredImage:'';},isSupabasePostImageUrl:v=>v===recoveredImage,
  discoverSubjectVisualCandidates:async()=>[],discoverPublicSubjectImageCandidates:async()=>[],discoverAiPublicVisualCandidates:async()=>[],
  searchPexelsCoverCandidates:async()=>{stockCalls++;return [];},
  generateImage:async(article,refs,attempt,options)=>{editCalls++;assert.equal(options.photoEditOnly,true);assert.equal(options.retryQa,true);assert(article.imagePrompt.includes('speaker face lost in Stories'));assert.equal(refs.length,1);assert.equal(refs[0].url,candidate.url);return editSucceeds?recoveredImage:'';},
  OPENAI_IMAGE_MODEL:'configured-edit-model',
});
const sourceItem={link:candidate.sourceUrl,sourceName:'Source',imageUrl:candidate.url,sourceImages:[{imageUrl:candidate.url,caption:candidate.caption,source:'source_article_figure'}]};
let selected=await resolveCover.resolveArticleCoverImage({title:'Relevant event'},[sourceItem],[],'test');
assert.equal(selected.url,recoveredImage);
assert.equal(selected.originalUrl,candidate.url);
assert.equal(selected.provenance.aiEdited,true);
assert.equal(stockCalls,0,'Recoverable source photo must win over stock');
rawUsable=true;
await resolveCover.resolveArticleCoverImage({title:'Relevant event'},[sourceItem],[],'test');
assert.equal(editCalls,1,'An already usable source photo must not be edited');
rawUsable=false;related=false;
await resolveCover.resolveArticleCoverImage({title:'Different event'},[sourceItem],[],'test');
assert.equal(editCalls,1,'Do not repair a photograph unrelated to the article');
related=true;editSucceeds=false;
await resolveCover.resolveArticleCoverImage({title:'Relevant event'},[sourceItem],[],'test');
assert.equal(stockCalls,2,'Failed editing may continue to real stock');
resolveCover.generateImage=async()=>{throw Object.assign(new Error('image quota unavailable'),{openAiQuotaExhausted:true});};
await resolveCover.resolveArticleCoverImage({title:'Relevant event'},[sourceItem],[],'test');
assert.equal(stockCalls,3,'Image-edit API failure must not prevent real-photo fallback');

const stockCandidate={source:'pexels_contextual_image',url:'https://images.pexels.com/photos/27678032/pexels-photo-27678032.jpeg'};
const stockVerdict={ok:true,relatedPhoto:true,repairable:false,relation:'direct_context',visualEvidence:'Young people standing together',identifiablePeople:true};
assert.equal(editorialPolicy.assessVisualCandidate(stockCandidate,stockVerdict).ok,false,'Unrelated recognizable stock people cannot become news participants, even with an AI approval');
assert.equal(editorialPolicy.assessVisualCandidate(stockCandidate,{...stockVerdict,identifiablePeople:false,relation:'topic_only'}).ok,false,'A matching keyword is not an editorial relationship');
assert.equal(editorialPolicy.assessVisualCandidate(stockCandidate,{ok:true,relatedPhoto:true}).ok,false,'A bare approval fails closed');
assert.equal(editorialPolicy.assessVisualCandidate(stockCandidate,{...stockVerdict,identifiablePeople:false,relation:'documentary'}).ok,false,'Stock cannot claim documentary identity');
assert.equal(editorialPolicy.assessVisualCandidate(stockCandidate,{...stockVerdict,identifiablePeople:false,visualEvidence:'Spanish and Italian flags representing the two countries in the agreement'}).ok,true,'Correct real flags remain an eligible contextual alternative');
assert.equal(editorialPolicy.assessVisualCandidate(candidate,{...stockVerdict,relation:'documentary',visualEvidence:'The mayor and Italian authorities at the visit documented by the source'}).ok,true,'The real participants must not be blocked by the stock identity guard');
const needsRepair=editorialPolicy.assessVisualCandidate(candidate,{...stockVerdict,relation:'documentary',repairable:true,requiresRepair:true,reason:'Usable after cropping black sidebars'});
assert.equal(needsRepair.ok,false,'Conditional visual approval must route to repair, not publish');
assert.equal(needsRepair.repairable,true);

// Exercise the actual semantic-QA parser, not just a resolver stub returning false.
let semanticVerdict=stockVerdict;
const semantic=context(generator,['validateRawCoverCandidateRelevance','extractResponseText'],{
  OPENAI_API_KEY:'test',OPENAI_CHAT_MODEL:'test',OPENAI_TEXT_REASONING_EFFORT:'low',
  PORTAL_ORIGIN:'https://asnoticias.es',EDITORIAL_USER_AGENT:'test',
  VISUAL_COVER_INSTRUCTIONS:editorialPolicy.VISUAL_COVER_INSTRUCTIONS,assessVisualCandidate:editorialPolicy.assessVisualCandidate,
  isManualRequestedCoverCandidate:()=>false,candidateHasVisualDomainMismatch:()=>false,normalizePublicUrl:v=>v||'',
  fetchWithTimeout:async()=>({ok:true,headers:new Map([['content-type','image/jpeg']]),arrayBuffer:async()=>Buffer.alloc(2048)}),
  sharp:()=>{const im={rotate:()=>im,resize:()=>im,jpeg:()=>im,toBuffer:async()=>Buffer.alloc(2048)};return im;},
  fetchOpenAiWithRetry:async()=>({json:async()=>({output_text:JSON.stringify(semanticVerdict)})}),
});
assert.equal((await semantic.validateRawCoverCandidateRelevance(stockCandidate,{title:'Ceutí acuerda con Caslino d\'Erba impulsar encuentros culturales, deportivos y juveniles'})).ok,false);
semanticVerdict={...stockVerdict,identifiablePeople:false,visualEvidence:'Flags of Spain and Italy'};
assert.equal((await semantic.validateRawCoverCandidateRelevance(stockCandidate,{})).ok,true);

// Reproduce the failure path: source crop rejected, edit fails, wrong stock must not win.
resolveCover.validateRawCoverCandidateRelevance=async c=>editorialPolicy.assessVisualCandidate(c,c.source==='pexels_contextual_image'?stockVerdict:{...stockVerdict,relation:'documentary'});
resolveCover.generateImage=async()=>'';
resolveCover.searchPexelsCoverCandidates=async()=>[stockCandidate];
const blockedCover=await resolveCover.resolveArticleCoverImage({title:'Ceutí pact and youth exchanges'},[sourceItem],[],'test');
assert.equal(blockedCover.source,'missing_real_photo');
assert(blockedCover.selectionTrace.some(step=>step.reason==='stock_people_cannot_represent_news_participants'));
resolveCover.searchPexelsCoverCandidates=async()=>[{...stockCandidate,url:'https://example.org/flags.jpg',flags:true}];
resolveCover.validateRawCoverCandidateRelevance=async c=>editorialPolicy.assessVisualCandidate(c,c.flags?semanticVerdict:{...stockVerdict,relation:'documentary'});
resolveCover.mirrorReferenceImageToSupabase=async url=>url.endsWith('/flags.jpg')?recoveredImage:'';
assert.equal((await resolveCover.resolveArticleCoverImage({title:'Ceutí pact'},[sourceItem],[],'test')).originalUrl,'https://example.org/flags.jpg');

// A source image carried only as a visual reference still wins before public/stock search.
let widerSearchCalls=0;
resolveCover.mirrorReferenceImageToSupabase=async()=>recoveredImage;
resolveCover.discoverSubjectVisualCandidates=async()=>{widerSearchCalls++;return [];};
const referenceSelected=await resolveCover.resolveArticleCoverImage({title:'Ceutí pact'},[{link:candidate.sourceUrl}], [{embedKind:'image',imageUrl:candidate.url,sourceUrl:candidate.sourceUrl}], 'test');
assert.equal(referenceSelected.originalUrl,candidate.url);
assert.equal(widerSearchCalls,0);

// Two unsuccessful source photos must not exhaust repair for later public photos.
for (const stage of ['subject_visual_search_image','public_subject_image','ai_public_visual_image']) {
  const attempted=[];
  const publicPhoto={url:'https://public.example/photo.jpg',source:stage,sourceUrl:'https://public.example/news',caption:'Pertinent public photo with poor framing'};
  const publicContext=context(generator,['resolveArticleCoverImage','isDirectSourceCoverCandidate','isReferenceCoverCandidate'],{
    ...resolveCover,
    validateRawCoverCandidateRelevance:async()=>({ok:false,relatedPhoto:true,repairable:true,reason:'Poor framing and removable overlay'}),
    discoverSubjectVisualCandidates:async()=>stage==='subject_visual_search_image'?[publicPhoto]:[],
    discoverPublicSubjectImageCandidates:async()=>stage==='public_subject_image'?[publicPhoto]:[],
    discoverAiPublicVisualCandidates:async()=>stage==='ai_public_visual_image'?[publicPhoto]:[],
    searchPexelsCoverCandidates:async()=>{throw Error('Stock attempted before recovering public photo');},
    generateImage:async(_,refs)=>{attempted.push(refs[0].url);return refs[0].url===publicPhoto.url?recoveredImage:'';},
  });
  const twoSources={...sourceItem,sourceImages:[...sourceItem.sourceImages,{imageUrl:'https://source.example/second.jpg',caption:'Second real source photo',source:'source_article_figure'}]};
  const publicResult=await publicContext.resolveArticleCoverImage({title:'Real event'},[twoSources],[],'test');
  assert.equal(publicResult.originalUrl,publicPhoto.url);
  assert.deepEqual(attempted,[candidate.url,'https://source.example/second.jpg',publicPhoto.url]);
  assert.equal(publicResult.provenance.aiEdited,true);
}

// Run generateImage's actual retry branch with a failed first crop, not a stub.
let editRequests=0,cropChecks=0,fidelityChecks=0,uploads=0;
const retryEdit=context(generator,['generateImage'],{
  OPENAI_API_KEY:'test',SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'test',
  OPENAI_IMAGE_MAIN_MODEL:'test',OPENAI_IMAGE_REASONING_EFFORT:'low',OPENAI_IMAGE_MODEL:'test',OPENAI_IMAGE_QUALITY:'medium',OPENAI_IMAGE_RETRY_ATTEMPTS:1,
  buildReferenceImageInputs:async()=>[{imageUrl:'data:image/jpeg;base64,original'}],
  AbortController,setTimeout,clearTimeout,crypto,slugify:()=> 'test',
  fetch:async(url,request)=>{editRequests++;const body=JSON.parse(request.body);assert.equal(body.tools[0].action,'edit');assert.equal(body.input[0].content[1].image_url,'data:image/jpeg;base64,original');if(editRequests===2)assert(body.input[0].content[0].text.includes('speaker face lost in Stories'));return {ok:true,json:async()=>({output:[{type:'image_generation_call',result:Buffer.alloc(2048).toString('base64')}]})};},
  normalizeImageToSixteenByNine:async b=>b,
  validateEditedPhotoFidelity:async()=>{fidelityChecks++;return true;},
  validateCoverBufferForSocialCrops:async()=>({ok:++cropChecks===2,reason:'speaker face lost in Stories'}),
  createClient:()=>({storage:{from:()=>({upload:async()=>{uploads++;return {};},getPublicUrl:()=>({data:{publicUrl:recoveredImage}})})}}),
});
assert.equal(await retryEdit.generateImage({imagePrompt:'Reframe the original'},[candidate],1,{photoEditOnly:true,retryQa:true}),recoveredImage);
assert.equal(editRequests,2);
assert.equal(fidelityChecks,2);
assert.equal(uploads,1,'Never upload the rejected first edit');
editRequests=0;cropChecks=0;fidelityChecks=0;uploads=0;
retryEdit.validateCoverBufferForSocialCrops=async()=>({ok:false,reason:'speaker face lost in Stories'});
assert.equal(await retryEdit.generateImage({imagePrompt:'Reframe the original'},[candidate],1,{photoEditOnly:true,retryQa:true}),'');
assert.equal(editRequests,2,'A second failed crop ends recovery rather than looping');
assert.equal(uploads,0,'No rejected edit is ever uploaded');
console.log('PASS: source recovery feedback, Ceuti stock regression, truthful contextual fallback and source-first ordering.');

const dates = context(generator, ['dateKeyInTimeZone', 'getFreshAutomaticSourceDateStatus'], {EDITORIAL_SOURCE_DATE_TIME_ZONE:'Europe/Madrid', automaticSourceDateStatus});
assert(dates.getFreshAutomaticSourceDateStatus(Date.now()).ok);
assert(dates.getFreshAutomaticSourceDateStatus(Date.now() - 86400000).ok);
assert(!dates.getFreshAutomaticSourceDateStatus(Date.now() - 49 * 3600000).ok);
assert(!dates.getFreshAutomaticSourceDateStatus(NaN).ok);
assert(!dates.getFreshAutomaticSourceDateStatus(Date.now() + 86400000).ok);

const manual = context(generator, ['getSuggestionGenerationOptions', 'isEmailArrivalSuggestion', 'isOfficialMonitorSuggestion', 'shouldForceSuggestionGeneration'], {MANUAL_SUGGESTION_ID:'explicit-id'});
assert(!manual.shouldForceSuggestionGeneration({generation_options:{trigger:'email_arrival',forceGenerate:true}}));
assert(!manual.shouldForceSuggestionGeneration({generation_options:{trigger:'official_source_update',forceGenerate:true}}));
assert(manual.shouldForceSuggestionGeneration({generation_options:{forceGenerate:true}}));
assert(generator.includes('manualSourceTrustedByEditor: !automatedArrivalSuggestion'));
assert(generator.includes('if (result.post?.id) return;'), 'One manifest and one audit per generated post');

const normalizer = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const first = 'Molina de Segura activa su plan municipal de emergencias ante el aviso naranja del viernes 2 de octubre. Se suspenden actividades culturales y deportivas por lluvias.';
const second = 'Molina de Segura suspende las actividades municipales de este viernes 2 de octubre, incluido el mercado de El Llano, ante el aviso naranja por lluvias.';
assert(sameMunicipalWeatherSuspension(first,second));
assert(!sameMunicipalWeatherSuspension(first,second.replace('2 de octubre','3 de octubre')));
assert(!sameMunicipalWeatherSuspension(first,second.replace('Molina de Segura','Archena')));
assert(!sameMunicipalWeatherSuspension(first,second.replace('naranja','rojo')));
for (const [source, tokenFn] of [[generator,'getTopicDedupTokens'],[auditor,'tokens']]) {
  const dedup=context(source,['hasMaterialUpdateSignal','hasUpdateAllowance'],{normalizeText:normalizer,normalizeTopicEventText:normalizer,[tokenFn]:value=>normalizer(value).split(/\W+/)});
  assert(!dedup.hasUpdateAllowance('Molina suspende hoy actividades por aviso naranja', 'Molina suspende actividades por aviso naranja'));
  assert(!dedup.hasUpdateAllowance('El evento comienza mañana en Archena', 'El evento en Archena'));
}

const reach=context(auditor,['emptyChannels','channelsForDecision'],{channelsForReach});
for (const level of ['basic','normal','featured','breaking']) {
  const channels=reach.channelsForDecision(level);
  assert.equal(channels.email, ['featured','breaking'].includes(level), level);
  assert.equal(channels.push, ['featured','breaking'].includes(level), level);
  assert.equal(channels.instagram_feed,['featured','breaking'].includes(level));
  assert.equal(channels.facebook,['featured','breaking'].includes(level));
  assert.equal(channels.x_twitter,false);
  assert.equal(Boolean(channels.instagram_reel),level==='breaking');
}
for (const level of ['silent','archive']) assert(Object.values(reach.channelsForDecision(level)).every(value=>value===false));
assert(auditor.includes('editorialDistribution: finalDecision'));
assert(auditor.includes("and editorial_meta->'distributionAudit'->>'status' = 'pending'"));
const sharedSource = fs.readFileSync(new URL('../supabase/functions/_shared/duplicate-posts.ts',import.meta.url),'utf8');
const shared = vm.createContext({exports:{},Deno:{env:{get:()=>''}},URL,Date,
  require(specifier) {
    assert.equal(specifier, './editorial-policy.mjs', 'Unexpected duplicate guard dependency');
    return editorialPolicy;
  },
});
vm.runInContext(ts.transpile(sharedSource,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),shared);
let lookups=0;
const query={};
for(const key of ['select','is','in','gte','order'])query[key]=()=>query;
query.limit=async()=>({data:[{id:'existing',title:'Previous article',editorial_meta:{primaryUrl:'https://example.org/covered',internalLinks:[{url:'https://example.org/unrelated'}]}}]});
const client={from:()=>{lookups++;return query;}};
const checked=await shared.exports.filterCandidatesAlreadyCovered(client,[
  {title:'Candidate 1',source_url:'https://example.org/covered'},
  {title:'Candidate 2',source_url:'https://example.org/unrelated'},
]);
assert.equal(lookups,1,'Only one database lookup per source scan');
assert.equal(checked.duplicates.length,1);
assert.equal(checked.actionable.length,1,'Internal links are not primary sources');
query.limit=async()=>({data:[{id:'weather',title:'Aviso amarillo por lluvia en el Noroeste',editorial_meta:{primaryUrl:'https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/Z_CAP_C_LEMM_20261003170158_AFAZ733002PRP10520.xml'}}]});
const weatherChecked=await shared.exports.filterCandidatesAlreadyCovered(client,[
  {title:'Aviso amarillo por tormentas en el Noroeste',source_url:'https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/Z_CAP_C_LEMM_20261003180158_AFAZ733002TOTO0520.xml'},
  {title:'Aviso naranja por tormentas en el Noroeste',source_url:'https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/Z_CAP_C_LEMM_20261003180158_AFAZ733002TOTO0521.xml'},
]);
assert.equal(weatherChecked.duplicates.length,1,'The real imported weather policy merges related bulletins');
assert.equal(weatherChecked.actionable.length,1,'A severity upgrade remains actionable');
console.log('PASS: real covers, crop QA, freshness, duplicate guards, single-post processing, reach and notifications.');

const reelSource = fs.readFileSync(new URL('./generate-asnoticias-reel.mjs', import.meta.url), 'utf8');
const reel = context(reelSource, ['deterministicUuid', 'reelChannelAction', 'articleVideoPublicationState', 'holdArticleVideo', 'updateReelProgressOptions', 'distributeReel', 'withReelSocialStatus', 'providerUrlFromSocialResult', 'providerIdFromSocialResult', 'publishReelChannel'], {crypto, DRY_RUN:false});
assert.equal(reel.deterministicUuid('same-video'),reel.deterministicUuid('same-video'));
assert.match(reel.deterministicUuid('video'), /^[a-f0-9]{8}-[a-f0-9]{4}-5[a-f0-9]{3}-a[a-f0-9]{3}-[a-f0-9]{12}$/);
assert(!extract(reelSource,'publishTikTokWithStorrito').includes('Date.now()'));
assert.equal(reel.reelChannelAction({status:'published'},true),'skip');
assert.equal(reel.reelChannelAction({status:'publishing'},true),'reconcile');
assert.equal(reel.reelChannelAction({status:'failed'},false),'reconcile');
assert.equal(reel.reelChannelAction({status:'failed'},true),'publish');
assert.equal(reel.reelChannelAction(undefined,false),'publish');
let attempts=0;
const saved=[];
Object.assign(reel,{
  getSuggestionChannels:()=>({instagram:true}),
  markSuggestion:async(_,patch)=>saved.push(structuredClone(patch)),
  publishInstagram:async()=>{attempts++;return {success:true,postUrl:'https://example.org/reel',postId:'published-id'};},
  loadGeneratedPost:async()=>({status:'scheduled',is_breaking:true,published_at:new Date(Date.now()+3600000).toISOString(),editorial_meta:{}}),
});
const suggestion={generation_options:{priorityVideo:true,reelSocial:{}}};
const held=await reel.distributeReel({},suggestion,'https://example.org/video.mp4',{caption:'Test'});
assert(held.deferred);
assert.equal(attempts,0,'Preparing a scheduled video must never publish it early');
assert.equal(saved[0].generation_status,'completed','Rendering is ready, publication is separate');
assert.equal(saved[0].generation_options.priorityVideoPublicationStatus,'scheduled');
const now=Date.now();
const duePost={status:'published',is_breaking:true,published_at:new Date(now-1000).toISOString(),editorial_meta:{}};
assert.equal(reel.articleVideoPublicationState(duePost,true,now),'due');
assert.equal(reel.articleVideoPublicationState({...duePost,is_breaking:false,is_featured:true},true,now),'cancelled','Featured never authorizes automatic video');
assert.equal(reel.articleVideoPublicationState({...duePost,is_breaking:false,is_featured:true},false,now),'due','Explicit manual video still works');
assert(extract(reelSource,'main').indexOf('articleVideoPublicationState') < extract(reelSource,'main').indexOf('downloadMedia'), 'Reject ineligible auto video before rendering');
assert.equal(reel.articleVideoPublicationState({...duePost,status:'scheduled'},true,now),'scheduled','Wait until article publication, even after the time passes');
assert.equal(reel.articleVideoPublicationState({...duePost,published_at:new Date(now+1000).toISOString()},true,now),'scheduled');
assert.equal(reel.articleVideoPublicationState({...duePost,published_at:null},true,now),'scheduled');
assert.equal(reel.articleVideoPublicationState({...duePost,published_at:new Date(now).toISOString()},true,now),'due');
assert.equal(reel.articleVideoPublicationState({...duePost,status:'draft'},true,now),'cancelled');
assert.equal(reel.articleVideoPublicationState({...duePost,editorial_meta:{editorialDistribution:'silent'}},true,now),'cancelled');
assert.equal(reel.articleVideoPublicationState({...duePost,editorial_meta:{distributionAudit:{status:'pending'}}},true,now),'cancelled');
saved.length=0;
reel.loadGeneratedPost=async()=>duePost;
await reel.distributeReel({},suggestion,'https://example.org/video.mp4',{caption:'Test'});
assert.equal(saved[0].generation_options.reelSocial.instagram_reel.status,'publishing');
assert.equal(saved[1].generation_options.reelSocial.instagram_reel.status,'published');
await reel.distributeReel({},suggestion,'https://example.org/video.mp4',{caption:'Test'});
assert.equal(attempts,1,'Already published channels are never posted twice');
reel.loadGeneratedPost=async()=>({status:'scheduled',is_featured:true,deleted_at:new Date().toISOString()});
await assert.rejects(()=>reel.distributeReel({},suggestion,'https://example.org/video.mp4',{}),/cancelled/);
let reads=0,youtubeAttempts=0;
reel.getSuggestionChannels=()=>({instagram:true,youtube:true});
reel.publishYouTube=async()=>{youtubeAttempts++;return {success:true};};
reel.loadGeneratedPost=async()=>++reads===1?duePost:{...duePost,status:'scheduled',published_at:new Date(now+3600000).toISOString()};
const rescheduled=await reel.distributeReel({},{generation_options:{priorityVideo:true,reelSocial:{}}},'https://example.org/other.mp4',{caption:'Test'});
assert(rescheduled.deferred);
assert.equal(youtubeAttempts,0,'A rescheduled article stops remaining destinations');
console.log('PASS: stable TikTok ID, per-channel checkpoints, safe resume, prepare early but hold scheduled delivery, rescheduling and cancellation guards.');

const captions=context(reelSource,['normalizeCaption','stripCaptionBoilerplate','uniqueHashtags','captionFallbackHashtags'], {REEL_FOLLOW_CTA:'Para más noticias como esta, sigue nuestro perfil.',normalizeText:normalizer});
const clean=captions.normalizeCaption('Nuevas reglas desde octubre de 2026. Las luces, desde octubre de 2027. Fotografía real de recurso: Ahmad Robin / Pexels.\n\nPara más noticias como esta, sigue nuestro perfil.\n\n#asnoticias #archenaseguranoticias #dgt #seguridadvial #murcia');
assert(!/Ahmad|Pexels|Fotografía/.test(clean));
assert(clean.includes('2026') && clean.includes('2027'));
assert.equal(clean.match(/#[\p{L}\p{N}_]+/gu).length,5);
assert.equal(captions.stripCaptionBoilerplate('El museo presenta una exposición de fotografía.'),'El museo presenta una exposición de fotografía.');
assert.equal(captions.stripCaptionBoilerplate('Foto: Ahmad Robin / Pexels.\nNuevas reglas.'),'Nuevas reglas.');
const apiSource=fs.readFileSync(new URL('../server/api/routes/generate-post-reel.ts',import.meta.url),'utf8');
assert(!apiSource.includes('post.is_breaking || post.is_featured'));
const apiChannels=context(ts.transpile(apiSource,{target:ts.ScriptTarget.ES2022}),['readChannels','normalizeVideoChannels']);
assert(Object.values(apiChannels.normalizeVideoChannels({is_featured:true},{})).every(value=>value===false));
assert(apiChannels.normalizeVideoChannels({is_breaking:true},{}).instagram_reel);
assert(apiChannels.normalizeVideoChannels({is_featured:true},{channels:{instagram_reel:true}}).instagram_reel);
console.log('PASS: breaking-only automation, explicit manual video, featured static feed, photo credits excluded from captions.');
assert(generator.includes("photographer: cleanMarkdownLabel(photo?.photographer || '', '')"));
assert(generator.includes('visualProvenance: coverImage.provenance || {}'));
assert(!generator.includes('caption: `Foto de ${cleanMarkdownLabel(photo?.photographer'));
const socialSource=fs.readFileSync(new URL('../server/api/routes/portal-social-publish.ts',import.meta.url),'utf8');
const captionApi=context(ts.transpile(socialSource,{target:ts.ScriptTarget.ES2022}),['resolveReelCaption'],{
  compactText:val=>String(val||''),looksLikeRawReelPrompt:()=>false,buildReelCaptionFromSuggestion:s=>s.generation_options.reelCaption,
});
assert(!/Pexels|Ahmad/.test(captionApi.resolveReelCaption({generation_options:{reelCaption:'Las reglas. Fotografía real de recurso: Ahmad Robin / Pexels.'}})));
console.log('PASS: Pexels provenance retained internally and direct publishing caption guard.');
