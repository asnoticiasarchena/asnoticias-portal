import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseMunicipalDate} from '../supabase/functions/_shared/editorial-sources.mjs';
import * as policy from '../supabase/functions/_shared/editorial-policy.mjs';

const {EDITORIAL_POLICY, automaticPublicationGuard, automaticSourceDateStatus, coverStatus,
  generatedPublicationDisposition, qualifiesEditorialScore, channelsForReach,
  classifyEditorialReach, automaticCandidateExclusion, requiresSourceCorroboration, REACH_RUBRIC} = policy;
const generator = fs.readFileSync(new URL('./generate-formi-portal-content.mjs', import.meta.url), 'utf8');
function extract(name) {
  const start = generator.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  assert(start >= 0, name);
  const end = generator.indexOf('\n}', start);
  return generator.slice(start, end + 2);
}

const imageAttachment=vm.runInNewContext(`(${extract('isManualImageAttachment')})`);
const manualCoverContext=vm.createContext({
  normalizePublicUrl:x=>x,
  normalizeCoverImageIdentityUrl:x=>x,
  mirrorReferenceImageToSupabase:async()=>'',
  isSupabasePostImageUrl:x=>x.startsWith('https://storage/'),
});
vm.runInContext(extract('resolveArticleCoverImage'),manualCoverContext);
const requested={manualCoverImageUrl:'https://source/museum.jpg',coverImageCaption:'Museo real'};
assert.equal((await manualCoverContext.resolveArticleCoverImage(requested,[],[],'museum',new Set())).source,'manual_cover_processing_failed');
assert.equal((await manualCoverContext.resolveArticleCoverImage(requested,[],[],'museum',new Set([requested.manualCoverImageUrl]))).source,'manual_cover_already_used');
manualCoverContext.mirrorReferenceImageToSupabase=async()=>'https://storage/museum.webp';
assert.equal((await manualCoverContext.resolveArticleCoverImage(requested,[],[],'museum',new Set())).source,'manual_requested_cover');
const dateContext=vm.createContext({parseMunicipalDate,stripHtml:x=>x.replace(/<[^>]*>/g,''),decodeBasicEntities:x=>x});
for(const name of ['normalizeTwoDigitYear','buildUtcDate','parseSpanishDateFromText','parseMachineDateFromText','inferPublishedAtFromUrl','extractMetaContent','extractPublishedAtFromSourceHtml']) vm.runInContext(extract(name),dateContext);
assert.equal(dateContext.extractPublishedAtFromSourceHtml('<header>3 octubre 2026</header><script type="application/ld+json">{"@type":"NewsArticle","datePublished":"2026-10-02T16:00:02+00:00"}</script>'),'2026-10-02T16:00:02.000Z');
assert.equal(dateContext.extractPublishedAtFromSourceHtml('Publicado: 02/10/2026'),'2026-10-02T00:00:00.000Z');
assert.equal(dateContext.extractPublishedAtFromSourceHtml('<time datetime="2026-10-02T16:00:02Z">ayer</time>'),'2026-10-02T16:00:02.000Z');
const linkContext=vm.createContext({stripHtml:x=>x});
for(const name of ['escapeRegExp','deriveInternalLinkPhrases','linkExistingPhrase']) vm.runInContext(extract(name),linkContext);
assert.equal(linkContext.linkExistingPhrase('Talleres en **Cieza**.',{title:'Cieza suma agentes',url:'https://example.org/police'}),'Talleres en **Cieza**.');
assert.equal(linkContext.linkExistingPhrase('Vecinos de Archena aprenderán pintura.',{title:'Investigación sobre cáncer',url:'https://example.org/health'}),'Vecinos de Archena aprenderán pintura.');
assert.equal(linkContext.linkExistingPhrase('La formación de adultos abre plazo.',{title:'Formación adultos Cieza',url:'https://example.org/adults'}),'La [formación](https://example.org/adults) de adultos abre plazo.');
assert(extract('searchPexelsCoverCandidates').includes("set('locale', 'en-US')"));
assert(imageAttachment('https://example.org/portrait.jpg','image','Retrato real para portada'));
assert(imageAttachment('https://example.org/portrait.jpg?size=1200','','Nombre sin extension'));
assert(imageAttachment('https://example.org/asset','image/jpeg','Retrato'));
assert(!imageAttachment('https://example.org/asset.pdf','application/pdf','Bases'));
assert(!extract('validateCoverBufferForSocialCrops').includes('imageHasHardSplitCardSeam'));
assert(!extract('mirrorReferenceImageToSupabase').includes('imageHasHardSplitCardSeam'));
assert(!extract('ensureEditorialBoldHighlights').includes('boldFirstImportantPhraseInBlock'));
assert(extract('validateCoverBufferForSocialCrops').includes('rostro completo'));

assert(qualifiesEditorialScore(50));
for (const territory of ['Cieza', 'Molina de Segura', 'Región de Murcia']) {
  const plain = policy.discoveryPriority({territory, title:'Datos de empleo'});
  assert(qualifiesEditorialScore(plain));
  assert.equal(policy.discoveryPriority({territory, sourceUrl:'https://www.laopiniondemurcia.es/noticias', title:'Datos de empleo'}), plain);
}
const unrelatedLink = 'https://asnoticias.es/noticia/el-paro-baja-en-cieza';
const topic = policy.editorialTopicText({title:'La Peña Barcelonista abre su sede', summary:'Jornada para aficionados al fútbol', content:[`El paro baja en Cieza ${unrelatedLink}`]});
assert(!topic.includes('paro'));
const radarItem = {generation_options:{source:'radar'},status:'new',generation_status:'idle'};
assert(policy.isPendingRadarSuggestion(radarItem));
assert(policy.isPendingRadarSuggestion({...radarItem,generation_status:'failed'}));
assert(policy.isPendingRadarSuggestion({...radarItem,generation_status:'running'}));
const legacyRadar = {...radarItem,generation_options:{},reason:'Territorio: Cieza. Coincidencia reciente en fuente RSS (52/100).'};
assert(policy.isPendingRadarSuggestion(legacyRadar));
assert(!policy.isPendingRadarSuggestion({...legacyRadar,generation_options:{source:'google_alert_email'}}));
for(const source of ['official_email','official_email_emergency','official_monitor','manual','priority-article-video']) {
  assert(!policy.isPendingRadarSuggestion({...radarItem,generation_options:{source}}));
}
assert(!policy.isPendingRadarSuggestion({title:'Noticia encontrada manualmente',generation_options:{}}));
assert(!policy.isPendingRadarSuggestion({...radarItem,generation_options:{source:'radar',manualContext:{}}}));
for(const status of ['published','scheduled','rejected','archived','accepted','cancelled']) assert(!policy.isPendingRadarSuggestion({...radarItem,status}));
for(const generation_status of ['completed','draft_ready']) assert(!policy.isPendingRadarSuggestion({...radarItem,generation_status}));
assert(!policy.isPendingRadarSuggestion({...radarItem,generated_post_id:'post-1'}));
assert(!policy.isPendingRadarSuggestion({generationOptions:{source:'radar'},status:'new',generationStatus:'idle',generatedPostId:'post-1'}));
assert(policy.isPendingRadarSuggestion({generationOptions:{source:'radar'},status:'new',generationStatus:'failed'}));
const recovery = {decision:'recover',sourceUrl:'https://example.org/job',reviewedAt:'2026-10-03T08:00:00Z',validUntil:'2026-10-18T21:59:00Z',reason:'Convocatoria revisada: el plazo sigue abierto y no está cubierta en el portal.'};
assert(policy.approvedRecovery(recovery,recovery.sourceUrl,Date.parse('2026-10-03T08:10:00Z')));
assert(!policy.approvedRecovery(recovery,'https://example.org/other',Date.parse('2026-10-03T08:10:00Z')));
assert(!policy.approvedRecovery(recovery,recovery.sourceUrl,Date.parse('2026-10-04T08:10:00Z')));
assert(!policy.approvedRecovery({...recovery,validUntil:'2026-10-03T08:05:00Z'},recovery.sourceUrl,Date.parse('2026-10-03T08:10:00Z')));
assert(extract('fetchRecentTopics').includes('return rows;'), 'Coverage history preserves ids and body evidence for candidate-specific retrieval');
assert(extract('fetchRecentTopics').includes('id, title, subtitle, content'));
assert(!extract('fetchRecentTopics').includes('content::text'));
assert(!extract('findPublishedTopicDuplicate').includes('sourceArticleText'));
assert(!extract('articleAlreadyCovered').includes('article.content'));
const analytics=fs.readFileSync(new URL('../server/api/routes/asnoticias-editorial-analytics.ts',import.meta.url),'utf8');
assert(!analytics.includes('if (isEmailAlertSuggestion(suggestion)) return false'));
const intake=fs.readFileSync(new URL('../supabase/functions/ingest-google-alert-email/index.ts',import.meta.url),'utf8');
assert(intake.includes('return discoveryPriority({territory: input.territoryRule.territory})'));
assert(!intake.includes('score -= 28'));
for (const score of [49, null, undefined, '', NaN]) assert(!qualifiesEditorialScore(score));
const madridMidnight = Date.parse('2026-10-02T22:10:00Z');
assert(automaticSourceDateStatus(Date.parse('2026-10-02T22:01:00Z'), madridMidnight).ok);
assert(automaticSourceDateStatus(Date.parse('2026-10-02T21:59:00Z'), madridMidnight).ok);
assert(!automaticSourceDateStatus(madridMidnight - 48 * 3600000 - 1, madridMidnight).ok);
assert(!automaticSourceDateStatus(NaN).ok);
assert(!automaticSourceDateStatus(Date.now() + 86400000).ok);

const realPost = (source = 'source_article_image') => ({title:'Cieza suma dos policías locales procedentes de Jumilla y anuncia seis futuras plazas', image_url:'https://example.org/real.webp', editorial_meta:{coverImageSource:source,coverImageOriginalUrl:'https://example.org/original.jpg'}});
const facts = {automatic:true, sourceSupport:{ok:true,level:'single_source_after_search'}, score:100, needsConcreteCover:true};
assert(!requiresSourceCorroboration(realPost()));
assert(automaticPublicationGuard(realPost(), {...facts, sensitiveTopic:requiresSourceCorroboration(realPost())}).ok);
for (const source of EDITORIAL_POLICY.realCoverSources) {
  const post = realPost(source);
  assert.equal(coverStatus(post), 'concrete', source);
  assert(automaticPublicationGuard(post, facts).ok, source);
}
assert(automaticPublicationGuard(realPost('public_subject_image'), {...facts, sourceSupport:{ok:true,level:'single_authoritative_source'}}).ok);
assert(automaticPublicationGuard(realPost('pexels_contextual_image'), facts).ok);
for (const source of ['generated','generated_editorial_cover']) {
  const guard = automaticPublicationGuard(realPost(source), facts);
  assert(!guard.ok);
  assert.equal(generatedPublicationDisposition('published',guard),'blocked');
}
const missing = automaticPublicationGuard({...realPost(),image_url:''},facts);
assert.equal(generatedPublicationDisposition('published',missing),'blocked');
const good = automaticPublicationGuard(realPost(),facts);
for (const status of ['published','draft','scheduled','pending_review']) assert.equal(generatedPublicationDisposition(status,good),status);
const weak = automaticPublicationGuard(realPost(),{...facts, sensitiveTopic:true});
assert.equal(generatedPublicationDisposition('published',weak),'pending_review');
assert.deepEqual(weak.reasons,['weak_single_source_for_automatic_topic']);
assert(!weak.reasons.includes('cover_fallback_failed'));
assert(!automaticPublicationGuard(realPost('unknown'),facts).ok);
assert(!automaticPublicationGuard(realPost(),{...facts,sourceSupport:{ok:false}}).ok);

const now = Date.parse('2026-10-03T07:00:00Z');
const post = {title:'Noticia de Molina de Segura',editorial_meta:{sourcePublishedAt:'2026-10-03T06:30:00Z',territory:'Molina de Segura'}};
const assess = (utility,impact,novelty,urgency,extra={}) => ({utility,impact,novelty,urgency,
  utilityEvidence:'Datos de servicio verificados en la noticia.',impactEvidence:'Consecuencia municipal concreta y documentada.',
  noveltyEvidence:'Hecho nuevo identificado por la fuente.',urgencyEvidence:'Plazo y efecto inmediato descritos en el texto.',
  immediateEffect:false,reason:'Evaluación apoyada en datos concretos de la noticia.',...extra});
const cases = [
  ['Agenda cultural con fecha y acceso',assess(1,1,2,1),'basic'],
  ['Nuevos agentes de Cieza',assess(2,1,2,0),'normal'],
  ['Convocatoria laboral municipal',assess(2,1,2,1),'normal'],
  ['Financiación rutinaria de colegios',assess(2,1,2,0),'normal'],
  ['Gran infraestructura local confirmada',assess(2,3,2,1),'featured'],
  ['Hito cultural local excepcional',assess(1,3,3,0),'featured'],
  ['Evacuación activa recién anunciada',assess(3,3,3,3,{immediateEffect:true}),'breaking'],
  ['Noticia importante sin efecto inmediato',assess(3,3,2,3),'featured'],
  ['Nota de interés muy limitado',assess(0,1,1,0),'silent'],
  ['Solo palabras alerta, policía, familias',assess(0,0,0,0),'silent'],
  ['Acto cancelado sin utilidad nueva',assess(1,1,0,0,{invalidReason:'cancelled'}),'archive'],
  ['Cancelación útil anunciada hoy',assess(2,1,2,2),'normal'],
  ['Gripe aviar: prohibida la cría al aire libre en Lorquí y Molina',assess(2,2,2,2),'normal'],
  ['Noticia local de impacto 2 sin utilidad práctica',assess(1,2,2,1),'normal'],
  ['Consecuencia relevante repetida sin dato nuevo',assess(2,2,1,0),'normal'],
  ['Choque en la A-30 con atascos ahora',assess(3,2,2,3,{immediateEffect:true}),'breaking'],
];
for (const [label,assessment,expected] of cases) assert.equal(classifyEditorialReach(assessment,post,now).decision,expected,label);
const urgent=assess(3,3,3,3,{immediateEffect:true});
assert.equal(classifyEditorialReach(urgent,{editorial_meta:{sourcePublishedAt:'2026-10-02T06:00:00Z',territory:'Archena'}},now).decision,'featured');
assert.equal(classifyEditorialReach(urgent,{editorial_meta:{territory:'Archena'}},now).decision,'featured');
// A serious event is still urgent (video) the same day: up to 12 h after the source.
assert.equal(classifyEditorialReach(urgent,{editorial_meta:{sourcePublishedAt:'2026-10-02T20:00:00Z',territory:'Archena'}},now).decision,'breaking');
assert.equal(classifyEditorialReach(urgent,{editorial_meta:{sourcePublishedAt:'2026-10-02T18:00:00Z',territory:'Archena'}},now).decision,'featured');
// Urgent (push, email, feed, video) only for the covered towns or region-wide events.
const fresh={sourcePublishedAt:'2026-10-03T06:30:00Z'};
const region={...fresh,territory:'Región de Murcia'};
assert.notEqual(classifyEditorialReach({...urgent,area:'otro'},{title:'Un joven muere por disparos en plena calle en Águilas',editorial_meta:region},now).decision,'breaking','Serious event outside the zone is not urgent');
assert.notEqual(classifyEditorialReach({...urgent,area:'zona'},{title:'Muere una mujer al cruzar la mediana un camión en la A-7, en Santomera',editorial_meta:{...fresh,territory:'Murcia'}},now).decision,'breaking','Town outside the zone even if the model says zona');
assert.equal(classifyEditorialReach({...urgent,area:'otro'},{title:'Dos camiones chocan en la A-30 a su paso por Archena',editorial_meta:region},now).decision,'breaking','Covered town named in the headline');
assert.equal(classifyEditorialReach({...urgent,area:'zona'},{title:'Pedradas contra los bomberos',editorial_meta:{...fresh,territory:'Cieza'}},now).decision,'breaking');
assert.equal(classifyEditorialReach({...urgent,area:'region'},{title:'Huelga general en la Región: piquetes',editorial_meta:region},now).decision,'breaking','Region-wide event');
assert.notEqual(classifyEditorialReach({...urgent,area:'otro'},{title:'Atropellado junto a una furgoneta blanca en Murcia',editorial_meta:region},now).decision,'breaking','"blanca" is not the town of Blanca');
// Feed (featured) is for Archena news; elsewhere only an exceptional fact (impact 3).
const archena={title:'Archena abre la inscripción del mercado navideño',editorial_meta:{sourcePublishedAt:'2026-10-03T06:30:00Z',territory:'Archena'}};
assert.equal(classifyEditorialReach(assess(1,1,2,1),archena,now).decision,'featured','New Archena news goes to the feed');
assert.equal(classifyEditorialReach(assess(1,1,1,0),archena,now).decision,'basic','Archena reminder without a new fact');
assert.equal(classifyEditorialReach(assess(0,0,2,0),archena,now).decision,'silent','Archena note with no utility or impact');
assert.equal(classifyEditorialReach(assess(1,1,2,1),{title:'Dos camiones chocan en la A-30 a su paso por Archena',editorial_meta:{territory:'Región de Murcia'}},now).decision,'featured','Archena named in the headline');
assert.equal(classifyEditorialReach(assess(2,2,2,1),post,now).decision,'normal','Another covered town needs impact 3');
assert.equal(classifyEditorialReach(assess(2,3,2,1),post,now).decision,'featured');
const regionPost={title:'Subida para los empleados públicos de la Región',editorial_meta:{sourcePublishedAt:'2026-10-03T06:30:00Z',territory:'Región de Murcia'}};
assert.equal(classifyEditorialReach(assess(2,2,2,2),regionPost,now).decision,'normal','Impact 2 outside the towns is not featured');
assert.equal(classifyEditorialReach(assess(2,3,2,2,{area:'region'}),regionPost,now).decision,'featured');
assert.equal(classifyEditorialReach(assess(0,3,2,1,{area:'otro'}),{title:'Alcaraz conquista París',editorial_meta:{territory:'España'}},now).decision,'featured','Exceptional national fact');
// A covered town is never archived as out of coverage (the "area" field once made Molina "fuera").
const outOfCoverage=assess(1,1,2,1,{invalidReason:'out_of_coverage',area:'otro'});
assert.equal(classifyEditorialReach(outOfCoverage,{title:'Las familias de Molina podrán pintar la Huerta',editorial_meta:{...fresh,territory:'Molina de Segura'}},now).decision,'basic');
assert.equal(classifyEditorialReach(outOfCoverage,{title:'Una escaladora queda colgada en Jumilla',editorial_meta:region},now).decision,'archive');
assert(!REACH_RUBRIC.includes('Impacto 2 significa'),'Impact 2 is not widened to any newsworthy topic');
assert(REACH_RUBRIC.includes('NUNCA es motivo de invalidReason'));
assert(REACH_RUBRIC.includes('accidente con muertos o heridos graves'),'Rubric anchors local serious events as urgent');
assert.notEqual(classifyEditorialReach({...urgent,impactEvidence:'',urgencyEvidence:''},post,now).decision,'breaking');
assert.equal(classifyEditorialReach({},post,now).decision,'basic');
for (const level of ['basic','normal','featured','breaking']) {
  const channels=channelsForReach(level);
  assert.equal(channels.email,['featured','breaking'].includes(level));
  assert.equal(channels.push,['featured','breaking'].includes(level));
  assert.equal(channels.instagram_feed,['featured','breaking'].includes(level));
  assert.equal(channels.instagram_reel,level==='breaking');
}
assert(Object.values(channelsForReach('silent')).every(value=>value===false));
for (const level of ['basic','normal']) {
  assert.deepEqual(Object.keys(channelsForReach(level)).filter(key=>channelsForReach(level)[key]).sort(),
    ['instagram_story','threads','whatsapp_channel']);
}
assert.equal(automaticCandidateExclusion({title:'Estado completo',source_url:'https://www.aemet.es/notices.tar.gz'}),'technical_source_bundle');
assert.equal(automaticCandidateExclusion({title:'MURCIA',source_url:'https://www.boe.es/diario_boe/txt.php?id=BOE-B-2026-1'}),'official_notice_without_news_subject');
assert.equal(automaticCandidateExclusion({title:'Aviso amarillo',source_url:'https://www.aemet.es/notice.xml'}),'');

// Execute the real orchestration with mock I/O: a bad cover must not end the cycle.
const failures=[],inserted=[];
const ctx=vm.createContext({console:{log(){}}, ...policy, EDITORIAL_MAX_ATTEMPTS:2,
  normalizePublicUrl:x=>x, findPublishedTopicDuplicate:()=>null,
  hasConcreteResearchSubject:()=>true, hasTriageableResearchSubject:()=>true,
  dedupeCandidateTopicsForGeneration:async(_,items)=>items,triageResearchItemsWithAi:async(_,items)=>items,
  enrichResearchItemsFromSources:async items=>items,buildAttemptItems:anchor=>[anchor],
  validateAutomaticSourceFreshness:()=>({ok:true}),discoverSecondarySourcesForResearchItem:async()=>[],
  generateArticle:async items=>({title:items[0].title}),isOutOfCoverageLocalTopic:()=>false,
  resolveArticleTerritory:()=> 'Cieza',detectUnsupportedTerritoryDrift:()=>null,
  articleAlreadyCovered:()=>false,
  findActivePostTopicDuplicate:async()=>null,buildTopicDuplicateCandidateFromArticle:()=>({}),
  normalizeArticle:async article=>({...realPost(),title:article.title,image_url:article.title==='Bad cover'?'':realPost().image_url}),
  validateGeneratedArticleStandard:()=>null,evaluateSourceSupport:()=>facts.sourceSupport,
  evaluateAutomaticPublicationGuard:post=>automaticPublicationGuard(post,facts),
  applyPendingDistributionAudit:()=>{},insertPost:async(_,post)=>{assert(post.image_url);inserted.push(post);return {...post,id:'post-id'};},
  markManualSuggestionFailed:async(_,id,reason)=>failures.push({id,reason}),
  markManualSuggestionAccepted:async()=>{},writeManifest:async()=>{},
});
vm.runInContext(extract('generatePostFromResearchItems'),ctx);
const result=await ctx.generatePostFromResearchItems({},[
  {title:'Bad cover',link:'https://example.org/1',suggestionId:'1'},
  {title:'Good cover',link:'https://example.org/2',suggestionId:'2'},
],[],[],new Set());
assert.equal(result.status,'published');
assert.equal(inserted.length,1);
assert.equal(inserted[0].title,'Good cover');
assert.deepEqual(failures,[{id:'1',reason:'cover_fallback_failed'}]);
assert(extract('generatePostFromManualSuggestion').includes("if (disposition === 'blocked')"));
assert(extract('fetchTodayRadarSuggestions').includes('and score >= $2'));
assert(extract('fetchPendingAutomatedArrivalSuggestions').includes('and score >= $1'));
const candidateContext = vm.createContext({normalizePublicUrl:x=>x,scoreResearchItem:item=>item.score || 50});
vm.runInContext(extract('dedupeCandidateTopicsForGeneration'),candidateContext);
const weatherCandidates=[
  {link:'https://example.org/forecast',title:'La Aemet avisa de lo que viene este fin de semana tras la alerta roja',score:50},
  {link:'https://example.org/recap',title:'Alerta roja: el temporal deja más de 100 litros y 301 llamadas al 112',score:50},
];
assert.equal((await candidateContext.dedupeCandidateTopicsForGeneration({},weatherCandidates)).length,2,'Different facts about the same weather episode reach editorial triage');
assert.equal((await candidateContext.dedupeCandidateTopicsForGeneration({},[weatherCandidates[0],weatherCandidates[0]])).length,1);
const visualContext=vm.createContext({...policy,hasClaudeKey:()=>true,
  askClaudeJson:async(options)=>{assert(options.system.startsWith(policy.VISUAL_SEARCH_INSTRUCTIONS));assert.equal(options.tier,'light');return {queries:['rain wet pavement','rain wet pavement','storm clouds']};},
});
vm.runInContext(extract('buildPexelsCoverQueries'),visualContext);
assert.deepEqual(Array.from(await visualContext.buildPexelsCoverQueries({title:'Aviso por lluvias'})),['rain wet pavement','storm clouds']);
assert(extract('validateRawCoverCandidateRelevance').includes('${VISUAL_COVER_INSTRUCTIONS}'));
assert(!generator.includes('Pexels/stock rejeitado porque a pauta exige imagem direta'), 'No keyword-based stock veto before shared semantic visual assessment');
assert(policy.editorialSourceTime('2026-10-03T06:35:26Z').includes('8:35'));
assert(policy.editorialSourceTime('2026-12-03T06:35:26Z').includes('7:35'));
assert(extract('buildEditorialPrompt').includes('${VISUAL_COVER_INSTRUCTIONS}'));
assert(!extract('buildEditorialPrompt').includes('IA é último recurso'));
assert(!generator.includes('function shouldMarkBreaking('));
assert(!generator.includes('function shouldMarkFeatured('));
assert(!generator.includes('function hasConcreteAutomationSubject('));
assert(!generator.includes('AUTOMATION_ABSTRACT_TOPIC_PATTERN'));
const selectionContext=vm.createContext({hasStrategicPortalRelevance:()=>true,isOutOfCoverageLocalTopic:()=>false});
vm.runInContext(extract('hasTriageableResearchSubject'),selectionContext);
assert(selectionContext.hasTriageableResearchSubject({title:'Balance del 112: 424 llamadas por las lluvias en Murcia',description:'Datos oficiales publicados hoy'}));
assert(selectionContext.hasTriageableResearchSubject({title:'Blanca presenta su agenda cultural',description:'Actividades de hoy y acceso gratuito'}));
assert(extract('buildAiTriagePrompt').includes('${CANDIDATE_RUBRIC}'));
assert(!extract('buildAiTriagePrompt').includes('una pauta local, curiosa o rutinaria no basta'));
assert(policy.CANDIDATE_RUBRIC.includes('NO su alcance'));
const xml='<alert><info><description>Precipitación acumulada en una hora: 15 mm.</description><onset>2026-10-03T15:00:00+02:00</onset></info></alert>';
const sourceContext=vm.createContext({...policy,console,normalizePublicUrl:x=>x,isSupabasePostImageUrl:()=>false,
  EDITORIAL_USER_AGENT:'test',fetchWithTimeout:async()=>({ok:true,status:200,headers:{get:()=> 'application/xml'}}),
  responseTextWithCharset:async()=>xml,extractMetaContent:()=>'',stripHtml:()=>'',extractSourceArticleText:()=>'',
  extractPublishedAtFromSourceHtml:()=>'',extractImagesFromMarkup:()=>[],extractEmbedsFromMarkup:()=>[],
});
vm.runInContext(extract('enrichResearchItemFromSource'),sourceContext);
const enriched=await sourceContext.enrichResearchItemFromSource({link:'https://example.org/alert.xml'});
assert.equal(enriched.sourceArticleText,xml,'Official XML facts must reach the writer, not disappear in HTML extraction');
assert(enriched.description.includes('15 mm'));
console.log('PASS: shared policy, midnight/date/score boundaries, real-cover regressions, review/schedule safety, candidate continuation, evidence-based reach and all channel levels.');
