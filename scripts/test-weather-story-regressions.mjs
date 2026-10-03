import assert from 'node:assert/strict';
import fs from 'node:fs';
import {automaticCandidateExclusion,officialWeatherBulletin,sameOfficialWeatherEpisode} from '../supabase/functions/_shared/editorial-policy.mjs';
import vm from 'node:vm';
import ts from 'typescript';
const bulletin=(hazard='PRP1',zone='733002',color='amarillo',day='05')=>({title:`Aviso. Nivel ${color}. Lluvias. Noroeste de Murcia`,source_url:`https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/Z_CAP_C_LEMM_20261003170158_AFAZ${zone}${hazard}${day}20.xml`});
assert.equal(automaticCandidateExclusion(bulletin()),'routine_weather_outside_core');
assert.equal(automaticCandidateExclusion(bulletin('TOTO')),'routine_weather_outside_core');
assert.equal(automaticCandidateExclusion(bulletin('PRP1','733003')),'');
for(const color of ['naranja','rojo'])assert.equal(automaticCandidateExclusion(bulletin('PRP1','733002',color)),'');
assert.equal(automaticCandidateExclusion({title:'Ricote cambia de sede un concierto por la lluvia',source_url:'https://ricote.es/concierto'}),'');
assert.equal(automaticCandidateExclusion({title:'Aviso amarillo',source_url:'https://example.org/Noroeste'}),'');
assert.equal(automaticCandidateExclusion({source_url:'https://www.aemet.es/es/eltiempo/observacion/ultimosdatos.csv'}),'weather_observation_not_news');
assert.equal(officialWeatherBulletin(bulletin()).day,'2026-10-05');
assert.equal(officialWeatherBulletin({...bulletin(),source_url:bulletin().source_url.replace('20261003','20260930').replace('0520','0120')}).day,'2026-10-01');
assert(sameOfficialWeatherEpisode(bulletin('TOTO'),bulletin()));
assert(sameOfficialWeatherEpisode({...bulletin(),source_url:bulletin().source_url.replace('170158','180000')},bulletin()));
assert(!sameOfficialWeatherEpisode(bulletin('PRP1','733002','naranja'),bulletin()));
assert(!sameOfficialWeatherEpisode(bulletin('PRP1','733003'),bulletin()));
assert(!sameOfficialWeatherEpisode(bulletin('PRP1','733002','amarillo','06'),bulletin()));
assert(sameOfficialWeatherEpisode(bulletin('TOTO'),{title:bulletin().title,editorial_meta:{primaryUrl:bulletin().source_url}}));
const route=fs.readFileSync(new URL('../server/api/routes/portal-social-publish.ts',import.meta.url),'utf8');
const source=ts.createSourceFile('route.ts',route,ts.ScriptTarget.Latest,true);
const names=new Set(['normalizeReelSocialPlatforms','publishGeneratedReelToPlatform']);
const selected=source.statements.filter(node=>
  (ts.isFunctionDeclaration(node)&&names.has(node.name?.text)) ||
  (ts.isVariableStatement(node)&&node.declarationList.declarations.some(declaration=>
    ['allowedReelSocialPlatforms','allowedManualSocialPlatforms'].includes(declaration.name.getText(source)))));
const calls=[];
const context=vm.createContext({
  PermanentSocialPublishError:Error,
  publishGeneratedReelToInstagramApi:async (...args)=>{calls.push(args);return {ok:true};},
});
vm.runInContext(ts.transpileModule(selected.map(node=>node.getText(source)).join('\n'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None},
}).outputText,context);
assert.equal(vm.runInContext("allowedReelSocialPlatforms.has('instagram_story')",context),false);
assert.equal(vm.runInContext("allowedManualSocialPlatforms.has('instagram_story')",context),true);
assert.deepEqual(Array.from(context.normalizeReelSocialPlatforms(['instagram_story','instagram_reel','instagram_reel','youtube_video'])),['instagram_reel','youtube_video']);
assert.equal(context.normalizeReelSocialPlatforms('instagram_story').length,0);
await assert.rejects(context.publishGeneratedReelToPlatform({},'instagram_story'),/Stories solo admite piezas estáticas/);
assert.equal(calls.length,0);
await context.publishGeneratedReelToPlatform({},'instagram_reel','Caption');
assert.equal(calls.length,1);
assert.equal(calls[0][1],'Caption');
assert(!route.includes('publishGeneratedReelStory'));
assert(route.includes('if (!allowedReelSocialPlatforms.has(platform)) continue;'));
const instagram=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='publishGeneratedReelToInstagramApi').getText(source);
assert(instagram.includes("contentType: 'reels'"));
const story=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='publishInstagramStoryWithStorrito').getText(source);
assert(story.includes('storyAsset.publicUrl'));
assert(story.includes('<img src='));
assert(!story.includes('generated_reel_url'));
const ui=fs.readFileSync(new URL('../src/pages/editorial/page.tsx',import.meta.url),'utf8');
const uiSource=ts.createSourceFile('page.tsx',ui,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
for(const name of ['reelSocialChannels','socialPublishChannels']){
  const declaration=uiSource.statements.filter(ts.isVariableStatement).flatMap(node=>Array.from(node.declarationList.declarations)).find(node=>node.name.getText(uiSource)===name);
  assert.equal(declaration.getText(uiSource).includes("'instagram_story'"),name==='socialPublishChannels');
}
console.log('Weather, static Stories and blocked video Stories regression tests passed.');
