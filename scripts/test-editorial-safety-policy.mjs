import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { sameMunicipalWeatherSuspension } from './editorial-topic-policy.mjs';
import ts from 'typescript';
import crypto from 'node:crypto';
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
assert(resolver.includes('{photoEditOnly:true,retryQa:false}'), 'Source recovery explicitly enables bounded editing only');
assert(resolver.indexOf('const repairedSourceCover') < resolver.indexOf('await searchPexelsCoverCandidates'), 'Recover the source photograph before stock');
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
const cropSizes=[];
const crops=context(generator,['validateCoverBufferForSocialCrops','extractResponseText'],{
  OPENAI_API_KEY:'test',OPENAI_CHAT_MODEL:'test',OPENAI_TEXT_REASONING_EFFORT:'low',
  sharp:()=>{const image={rotate:()=>image,resize:(w,h)=>{cropSizes.push([w,h]);return image;},jpeg:()=>image,toBuffer:async()=>Buffer.alloc(2048)};return image;},
  fetchOpenAiWithRetry:async(_,url,request)=>{
    const images=JSON.parse(request.body).input[0].content.filter(c=>c.type==='input_image');
    assert.equal(images.length,3,'Visual QA receives three actual crops');
    return {json:async()=>({output_text:'{"ok":true,"reason":"subject preserved"}'})};
  },
});
assert((await crops.validateCoverBufferForSocialCrops(Buffer.alloc(2048),{title:'Test'})).ok);
assert.deepEqual(cropSizes,[[768,432],[480,600],[360,640]]);

const recoveredImage='https://test.supabase.co/storage/v1/object/public/post-images/repaired.webp';
const candidate={url:'https://source.example/photo.jpg',source:'source_article_image',sourceImageKind:'source_article_figure',sourceUrl:'https://source.example/article',caption:'A relevant real photo',sourceName:'Source'};
let editCalls=0,stockCalls=0,rawUsable=false,editSucceeds=true,related=true;
const resolveCover=context(generator,['resolveArticleCoverImage'],{
  normalizePublicUrl:v=>v||'',normalizeCoverImageIdentityUrl:v=>v||'',cleanMarkdownLabel:v=>v,
  resolveTrustedPrimarySourceUrl:()=>candidate.sourceUrl,toArticleSourceItems:()=>[],sourceDirectlyMatchesArticle:()=>true,
  fetchVisualReferenceFromUrl:async()=>'',articleLooksTooSpecificForStockCover:()=>true,
  isArticleBodyImageCandidate:()=>true,candidateMatchesArticleSubject:()=>true,candidateMissesArticleSubject:()=>false,
  isLikelySourceBrandingImage:()=>false,isLikelyWeakCoverImageCandidate:()=>false,isLikelyPosterOrBannerCoverCandidate:()=>false,
  candidateHasVisualDomainMismatch:()=>false,isManualRequestedCoverCandidate:()=>false,isReferenceCoverCandidate:()=>false,
  isDirectSourceCoverCandidate:c=>c.source==='source_article_image',shouldUseCandidateAsRawCover:()=>true,
  validateRawCoverCandidateRelevance:async c=>({ok:related || c.source==='pexels_contextual_image',relatedPhoto:related,repairable:related}),
  mirrorReferenceImageToSupabase:async()=>rawUsable?recoveredImage:'',isSupabasePostImageUrl:v=>v===recoveredImage,
  discoverSubjectVisualCandidates:async()=>[],discoverPublicSubjectImageCandidates:async()=>[],discoverAiPublicVisualCandidates:async()=>[],
  searchPexelsCoverCandidates:async()=>{stockCalls++;return [];},
  generateImage:async(article,refs,attempt,options)=>{editCalls++;assert.equal(options.photoEditOnly,true);assert.equal(refs.length,1);assert.equal(refs[0].url,candidate.url);return editSucceeds?recoveredImage:'';},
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

const dates = context(generator, ['dateKeyInTimeZone', 'getFreshAutomaticSourceDateStatus'], {EDITORIAL_SOURCE_DATE_TIME_ZONE:'Europe/Madrid', automaticSourceDateStatus});
assert(dates.getFreshAutomaticSourceDateStatus(Date.now()).ok);
assert(!dates.getFreshAutomaticSourceDateStatus(Date.now() - 86400000).ok);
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
