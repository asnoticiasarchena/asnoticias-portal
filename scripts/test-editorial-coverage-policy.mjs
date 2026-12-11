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
assert(historyFn.includes("'archived'::public.post_status"),'An archived topic blocks a new article before it is written');
assert(extract(auditor,'loadCoverageHistory').includes("'archived'::public.post_status"),'The audit compares with archived copies too');
let response, recorded=[];
const ctx=vm.createContext({console, Date, relatedCoverage, assessCoverageReview, COVERAGE_REVIEW_INSTRUCTIONS, qualifiesEditorialScore, editorialSelectionScore,
  EDITORIAL_AI_TRIAGE_DISABLED:false,hasClaudeKey:()=>true,EDITORIAL_AI_TRIAGE_MAX_ITEMS:24,CANDIDATE_RUBRIC:'',
  AI_TRIAGE_BATCH_SIZE:8,AI_TRIAGE_SCHEMA:{},buildAiTriagePrompt:()=>'',
  scoreResearchItem:()=>75,compactResearchItemForAiTriage:(item,index)=>({...item,id:String(index+1)}),editorialSourceTime:()=>'',
  askClaude:async()=>JSON.stringify(response),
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
ctx.askClaude=async()=>{throw Error('outage');};
assert.equal((await ctx.triageResearchItemsWithAi({},[candidate],history)).length,0);
assert.equal((await ctx.triageResearchItemsWithAi({},[{title:'Archena inaugura una pista de pádel accesible',summary:'Deporte inclusivo'}],history)).length,1,'Model outage must not block unrelated candidates');

// The queue is triaged in batches: a batch cut at max_tokens loses only its own leads.
const freshEvidence='Hecho independiente: no hay antecedentes relacionados en el histórico disponible.';
let triageCalls=0;
ctx.AI_TRIAGE_BATCH_SIZE=2;
ctx.askClaude=async()=>{
  triageCalls+=1;
  if(triageCalls===1) throw Error('Claude triagem editorial compacta cortado em max_tokens (8000).');
  return JSON.stringify({decisions:[
    {id:'3',decision:'approve',priority:90,coverageReview:{kind:'new',relatedPostId:null,evidence:freshEvidence}},
    {id:'4',decision:'reject',priority:10,reason:'Sin interés local',coverageReview:{kind:'new',relatedPostId:null,evidence:freshEvidence}},
  ]});
};
const batchLeads=[
  {title:'Abre un mirador panorámico sobre la huerta',summary:'Turismo'},
  {title:'La biblioteca amplía su horario nocturno',summary:'Cultura'},
  {title:'Feria del aceite con catas gratuitas',summary:'Fiestas'},
  {title:'Nueva línea de autobús al hospital',summary:'Transporte'},
];
const batchResult=await ctx.triageResearchItemsWithAi({},batchLeads,history);
assert.equal(triageCalls,2,'Four leads in batches of two');
assert.deepEqual(Array.from(batchResult,item=>item.title),[
  'Feria del aceite con catas gratuitas',
  'Abre un mirador panorámico sobre la huerta',
  'La biblioteca amplía su horario nocturno',
],'Approved leads first, then the unrelated leads of the failed batch');
ctx.AI_TRIAGE_BATCH_SIZE=8;

// Funding duplicates need the same money amount, not any shared number word or year.
const auditDup=vm.createContext({sameMunicipalWeatherSuspension:()=>false});
vm.runInContext(['text','normalizeText','tokens','moneyAmounts','sharedMoneyAmountCount','planNames','hasRoutineSchoolFundingTopic',
  'hasMaterialUpdateSignal','hasUpdateAllowance','samePublicFundingProgram','strongDuplicate'].map(name=>extract(auditor,name)).join('\n'),auditDup);
const policeFunding='La Región aprueba 105 millones para policías locales y 670 plazas para discapacidad. El programa de ayudas 2026-2030 está dotado con 105 millones de euros e incluye obras en dependencias policiales. Los centros educativos seguros cuentan con 500.000 euros para talleres junto a los colegios.';
const footbridge='Una pasarela de madera de 43 metros cruza el Segura entre Ojós y Ulea. La obra costó 450.000 euros, 250.000 de fondos europeos del Plan de Recuperación. El Plan ClimaTIZA reserva 32.000 euros para colegios de Ulea, una de las mejoras del valle.';
assert.equal(auditDup.strongDuplicate(footbridge,policeFunding),false,'Unrelated funding stories are not duplicates');
assert.equal(auditDup.strongDuplicate(
  'La Comunidad destina 2,4 millones a obras de mejora en colegios de Archena.',
  'Archena recibirá 2,4 millones de euros en ayudas para las obras de mejora de sus centros educativos.'),true,'Same school funding amount is still a duplicate');
assert.deepEqual([...auditDup.moneyAmounts('Cuesta 450.000 euros, 3,3 millones de euros y 105 millones; una obra de 2026.')].sort(),['105 millones','3,3 millones','450000']);

const reach=vm.createContext({console,relatedCoverage,assessCoverageReview,loadCoverageHistory:async()=>history,
  findDuplicatePost:async()=>null,askClaudeForDecision:async()=>({coverageReview:{kind:'update',relatedPostId:'previous',evidence:'Mismos 60 equipos, presupuesto y finalidad: avance operativo del software anunciado anteriormente.'}}),
  classifyEditorialReach:()=>{throw Error('An update must never reach distribution classification');}});
vm.runInContext(extract(auditor,'decideReach'),reach);
assert.equal((await reach.decideReach({}, {...candidate,image_url:'real.jpg'})).decision,'review');

// Archiving a duplicate needs the text rule and Claude to name the same post.
const footbridgePost={id:'bridge-2',title:'Ojós y Ulea estrenan una pasarela de 43 metros sobre el Segura',summary:'La Comunidad culmina la pasarela de madera junto al Salto de la Novia.',
  content:['La pasarela de madera de 43 metros completa el itinerario Caminando por la Vega con una inversión de 450.000 euros.'],image_url:'real.jpg',editorial_meta:{territory:'Ojós'}};
const footbridgeEarlier={id:'bridge-1',title:'Una pasarela de madera de 43 metros cruza el Segura entre Ojós y Ulea',summary:'El Itrem culmina la pasarela junto al Salto de la Novia.',
  content:['La estructura de 43 metros forma parte del itinerario Caminando por la Vega y costó 450.000 euros.'],editorial_meta:{territory:'Ojós'}};
const policePost={id:'police',title:'La Región aprueba 105 millones para policías locales',summary:'Ayudas 2026-2030 para las policías locales.',content:['El Consejo de Gobierno aprueba 105 millones de euros.'],editorial_meta:{}};
const auditHelpers=['text','normalizeText','stripInternalPortalReferences','postText','coverageAntecedent','decideReach'].map(name=>extract(auditor,name)).join('\n');
function reachWith({textMatch,verdict,fail=false}){
  const reachCtx=vm.createContext({console,relatedCoverage,assessCoverageReview,
    loadCoverageHistory:async()=>[footbridgeEarlier,policePost],
    findDuplicatePost:async()=>textMatch,
    askClaudeForDecision:async()=>{if(fail) throw Error('outage'); return {coverageReview:verdict};},
    classifyEditorialReach:()=>({decision:'basic',reason:'nueva'})});
  vm.runInContext(auditHelpers,reachCtx);
  return reachCtx.decideReach({},footbridgePost);
}
const dupVerdict=(id)=>({kind:'duplicate',relatedPostId:id,evidence:'Misma pasarela de 43 metros, mismo presupuesto y misma inauguración ya publicada antes.'});
const newVerdict={kind:'new',relatedPostId:null,evidence:'La pasarela es una obra de turismo; el antecedente trata de ayudas a policías locales.'};
assert.equal((await reachWith({textMatch:footbridgeEarlier,verdict:dupVerdict('bridge-1')})).decision,'archive','Both checks agree: archive');
assert.equal((await reachWith({textMatch:policePost,verdict:newVerdict})).decision,'basic','A text match alone never archives');
assert.equal((await reachWith({textMatch:null,verdict:dupVerdict('bridge-1')})).decision,'review','Claude alone sends the post to an editor');
assert.equal((await reachWith({textMatch:policePost,verdict:dupVerdict('bridge-1')})).decision,'review','Checks naming different posts do not archive');
assert.equal((await reachWith({textMatch:footbridgeEarlier,fail:true})).decision,'defer','No comparison available: retry later, do not archive');
// Automatic featured is capped per day; the rest go out as normal.
const capCtx=vm.createContext({});
vm.runInContext(extract(auditor,'applyFeaturedDailyCap'),capCtx);
assert.equal(capCtx.applyFeaturedDailyCap('featured',2,3),'featured');
assert.equal(capCtx.applyFeaturedDailyCap('featured',3,3),'normal','Daily featured cap');
assert.equal(capCtx.applyFeaturedDailyCap('breaking',9,3),'breaking','Urgent is never capped');
assert(extract(auditor,'applyDecision').includes('applyFeaturedDailyCap'));
console.log('PASS: subject-ranked history, body evidence, validated update/new decisions, triage and pre-distribution gates.');
