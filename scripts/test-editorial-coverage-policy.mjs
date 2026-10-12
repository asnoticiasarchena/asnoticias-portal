import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {editorialSelectionScore} from '../supabase/functions/_shared/editorial-policy.mjs';
import {relatedCoverage, assessCoverageReview, editorialTopicText, COVERAGE_REVIEW_INSTRUCTIONS, qualifiesEditorialScore} from '../supabase/functions/_shared/editorial-policy.mjs';

const previous = {id:'previous',title:'Blanca instala 60 sensores para saber cuándo se llenan los contenedores',
  summary:'Los dispositivos medirán el nivel de residuos y la temperatura; inversión de 30.000 euros.',
  content:['La primera fase contempla 60 dispositivos de ultrasonidos que envían datos en tiempo real. La actuación está vinculada a SmartRegion y fondos FEDER 2021-2027.'],
  territory:'Blanca',published_at:'2026-10-01T13:22:00Z'};
const candidate = {id:'new',title:'Los contenedores de Blanca ya reportan datos en tiempo real a SmartRegion',
  summary:'Los 60 sensores instalados en los principales puntos de recogida de residuos ya contribuyen a mejorar la limpieza.',
  description:'El software conecta los dispositivos al panel centralizado: mapas de calor, alertas y estadísticas.',territory:'Blanca'};
const filler = Array.from({length:400},(_,index)=>({id:`filler-${index}`,title:`Agenda cultural de Cieza ${index}`,summary:'Un concierto de jazz y una exposición de pintura.'}));
const otherProject={id:'air',title:'Blanca activa su red de sensores de calidad del aire y ruido',summary:'Los dispositivos miden partículas y decibelios en el colegio y la residencia.',territory:'Blanca'};
const history=[...filler,otherProject,previous];
const related=relatedCoverage(candidate,history);
assert.equal(related[0].id,'previous','Find the actual antecedent beyond both the 30/120/250 global cutoffs');
assert(related[0].excerpt.includes('ultrasonidos'),'Use body evidence, not just a paraphrased headline');
assert(!related.some(row=>row.id.startsWith('filler')),'Shared region or broad municipal category is not evidence');
assert(relatedCoverage({...candidate,id:'previous'},history).every(row=>row.id!=='previous'));
assert.equal(editorialTopicText('legacy title'),'legacy title');
assert.equal(assessCoverageReview({kind:'update',relatedPostId:'previous',evidence:'Los mismos 60 sensores pasan a enviar datos al software previsto, sin ampliar el servicio.'},related).allowNew,false);
assert.equal(assessCoverageReview({kind:'duplicate',relatedPostId:'invented',evidence:'No hay nuevos hechos en esta comunicación del Ayuntamiento.'},related).kind,'unresolved');
assert.equal(assessCoverageReview(undefined,related).allowNew,false,'Missing model comparison must not default to publication');
assert.equal(assessCoverageReview(undefined,[]).allowNew,true,'Unrelated news is not blocked');
for (const evidence of [
  'La nueva ampliación añade 120 dispositivos y duplica la cobertura; no es la conexión de los 60 anteriores.',
  'La actuación es de Ceutí, no de Blanca: no comparte emplazamientos ni contrato con el antecedente.',
  'El nuevo sistema mide contaminación del aire y ruido, no llenado de los contenedores de residuos.',
]) assert(assessCoverageReview({kind:'new',relatedPostId:'previous',evidence},related).allowNew);

const generator=fs.readFileSync(new URL('./generate-formi-portal-content.mjs',import.meta.url),'utf8');
const auditor=fs.readFileSync(new URL('./audit-email-alert-post-distribution.mjs',import.meta.url),'utf8');
function extract(source,name){const ast=ts.createSourceFile('test.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);const fn=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name);assert(fn,name);return fn.getText(ast);}
const historyFn=extract(generator,'fetchRecentTopics');
assert(!/limit \$2/i.test(historyFn));
assert(historyFn.includes('content') && historyFn.includes('return rows;'));
assert(!extract(auditor,'loadCoverageHistory').includes('limit 120'));
let response, recorded=[];
const ctx=vm.createContext({console, Date, relatedCoverage, assessCoverageReview, COVERAGE_REVIEW_INSTRUCTIONS, qualifiesEditorialScore, editorialSelectionScore,
  EDITORIAL_AI_TRIAGE_DISABLED:false,OPENAI_API_KEY:'test',EDITORIAL_AI_TRIAGE_MAX_ITEMS:24,CANDIDATE_RUBRIC:'',
  OPENAI_TRIAGE_MODEL:'test',OPENAI_TRIAGE_REASONING_EFFORT:'low',OPENAI_TEXT_RETRY_ATTEMPTS:1,
  scoreResearchItem:()=>75,compactResearchItemForAiTriage:(item,index)=>({...item,id:String(index+1)}),editorialSourceTime:()=>'',
  fetchOpenAiWithRetry:async()=>({json:async()=>({choices:[{message:{content:JSON.stringify(response)}}]})}),
  parseAiTriagePayload:text=>JSON.parse(text).decisions,normalizePublicUrl:value=>value,normalizeTerritoryLabel:value=>value,
  inferItemTerritory:()=>'',mapTopicToDbCategory:()=> 'noticias',cleanShortArticleTextField:value=>value,
  recordCoverageReview:async(_,item,review)=>recorded.push({item,review}),markManualSuggestionFailed:async()=>{},
});
vm.runInContext(extract(generator,'triageResearchItemsWithAi')+'\n'+extract(generator,'retainUnreviewedCandidates'),ctx);
response={decisions:[{id:'1',decision:'approve',priority:94,coverageReview:{kind:'update',relatedPostId:'previous',evidence:'Son los mismos 60 dispositivos y presupuesto ya cubiertos; solo termina la conexión del software.'}}]};
assert.equal((await ctx.triageResearchItemsWithAi({},[candidate],history)).length,0,'An approve/94 score cannot bypass update verdict');
assert.equal(recorded[0].review.relatedPostId,'previous');
response.decisions[0].coverageReview={kind:'new',relatedPostId:'previous',evidence:'Se aprueba financiación nueva y se triplica el número de sensores, un cambio material verificable.'};
assert.equal((await ctx.triageResearchItemsWithAi({},[candidate],history)).length,1);
ctx.fetchOpenAiWithRetry=async()=>{throw Error('outage');};
assert.equal((await ctx.triageResearchItemsWithAi({},[candidate],history)).length,0);
assert.equal((await ctx.triageResearchItemsWithAi({},[{title:'Archena inaugura una pista de pádel accesible',summary:'Deporte inclusivo'}],history)).length,1,'Model outage must not block unrelated candidates');

const reach=vm.createContext({console,relatedCoverage,assessCoverageReview,loadCoverageHistory:async()=>history,
  findDuplicatePost:async()=>null,askOpenAiForDecision:async()=>({coverageReview:{kind:'update',relatedPostId:'previous',evidence:'Mismos 60 equipos, presupuesto y finalidad: avance operativo del software anunciado anteriormente.'}}),
  classifyEditorialReach:()=>{throw Error('An update must never reach distribution classification');}});
vm.runInContext(extract(auditor,'decideReach'),reach);
assert.equal((await reach.decideReach({}, {...candidate,image_url:'real.jpg'})).decision,'review');
console.log('PASS: subject-ranked history, body evidence, validated update/new decisions, triage and pre-distribution gates.');
