import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { sameMunicipalWeatherSuspension } from './editorial-topic-policy.mjs';
import ts from 'typescript';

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
assert(!resolver.includes('generateImage('), 'Covers never fall back to AI creation');
assert(resolver.includes('missing_real_photo'));
assert(extract(generator, 'mirrorReferenceImageToSupabase').includes('validateCoverBufferForSocialCrops(normalizedBuffer'));
assert(!extract(generator, 'validateRawCoverCandidateRelevance').includes('ok: !candidateHasVisualDomainMismatch'));

const dates = context(generator, ['dateKeyInTimeZone', 'getFreshAutomaticSourceDateStatus'], {EDITORIAL_SOURCE_DATE_TIME_ZONE:'Europe/Madrid'});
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

const allChannels=auditor.slice(auditor.indexOf('const ALL_CHANNELS ='),auditor.indexOf('const SOCIAL_PLATFORM_BY_CHANNEL ='));
const reach=context(auditor,['emptyChannels','ordinarySocialChannels','featuredSocialChannels','channelsForDecision','clampDecision'],{
  postText:post=>post.title || '',hasBreakingImmediateEffectSignal:()=>true,hasFeaturedPublicImpactSignal:()=>true,hasRoutineSchoolFundingTopic:()=>false,
});
vm.runInContext(allChannels,reach);
for (const level of ['basic','normal','featured','breaking']) {
  const channels=reach.channelsForDecision(level);
  assert(channels.email && channels.push, level);
  assert.equal(channels.instagram_feed,false,'Priority feed uses video, not duplicate static cards');
}
for (const level of ['silent','archive']) assert(Object.values(reach.channelsForDecision(level)).every(value=>value===false));
assert.equal(reach.clampDecision('silent',{title:'Familias, colegio, policía, alerta'}),'silent');
assert.notEqual(reach.clampDecision('breaking',{editorial_meta:{sourcePublishedAt:new Date(Date.now()-86400000).toISOString()}}),'breaking');
assert.notEqual(reach.clampDecision('breaking',{editorial_meta:{}}),'breaking');
assert.equal(reach.clampDecision('breaking',{editorial_meta:{sourcePublishedAt:new Date().toISOString()}}),'breaking');
assert(auditor.includes('editorialDistribution: finalDecision'));
assert(auditor.includes("and editorial_meta->'distributionAudit'->>'status' = 'pending'"));
const sharedSource = fs.readFileSync(new URL('../supabase/functions/_shared/duplicate-posts.ts',import.meta.url),'utf8');
const shared = vm.createContext({exports:{},Deno:{env:{get:()=>''}},URL,Date});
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
console.log('PASS: real covers, crop QA, freshness, duplicate guards, single-post processing, reach and notifications.');
