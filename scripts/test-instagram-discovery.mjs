// Radar reading the covered towns' Instagram posts through Formi (Meta Business Discovery).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { instagramWatchlist, instagramUsernameFromUrl, INSTAGRAM_EXTRA_PROFILES, INSTAGRAM_WATCHLIST_MAX } from '../supabase/functions/_shared/editorial-sources.mjs';
import { instagramPostCandidate, instagramCaptionTitle, cleanInstagramCaption } from './generate-asnoticias-radar.mjs';

const hoursAgo = (hours) => new Date(Date.now() - hours * 3600e3).toISOString();
const archena = { username: 'ayuntamientodearchena', territory: 'Archena', label: 'Ayuntamiento de Archena', official: true };

// Watchlist: every town hall's Instagram plus the extra profiles, once each.
const watchlist = instagramWatchlist();
assert.equal(new Set(watchlist.map((profile) => profile.username)).size, watchlist.length);
assert.ok(watchlist.length <= INSTAGRAM_WATCHLIST_MAX, 'the Formi route takes at most 40 profiles');
assert.ok(watchlist.length >= Math.min(INSTAGRAM_WATCHLIST_MAX, 13 + INSTAGRAM_EXTRA_PROFILES.length - 1));
assert.deepEqual(watchlist.find((profile) => profile.username === 'aytomolina'), { username: 'aytomolina', territory: 'Molina de Segura', label: 'Ayuntamiento de Molina de Segura', official: true, tier: 3 });
assert.ok(watchlist.some((profile) => profile.username === 'policialocalarchena' && profile.territory === 'Archena'));
// Reading order (user rule): Archena town hall, Archena's main profiles, Archena's organizations, other town halls, the rest.
assert.equal(watchlist[0].username, 'ayuntamientodearchena');
assert.deepEqual(watchlist.slice(1, 3).map((profile) => profile.username), ['la8archenatv', 'telearchena']);
const tiers = watchlist.map((profile) => profile.tier);
assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b), 'watchlist must be read in tier order');
const firstTownHall = watchlist.findIndex((profile) => profile.tier === 3);
assert.ok(watchlist.slice(0, firstTownHall).every((profile) => profile.territory === 'Archena'), 'Archena profiles come before the other towns');
assert.equal(instagramUsernameFromUrl('https://www.instagram.com/ayto.lorqui/'), 'ayto.lorqui');
assert.equal(instagramUsernameFromUrl('https://www.instagram.com/p/ABC/'), '');
assert.equal(instagramUsernameFromUrl('https://x.com/AytoLorqui'), '');

// Caption cleanup and radar title.
assert.equal(cleanInstagramCaption('📢 Corte de agua mañana 🚰\n\n#Archena #Agua'), 'Corte de agua mañana');
assert.equal(
  instagramCaptionTitle('📢 ¡ATENCIÓN! Mañana martes se cortará el suministro de agua en la calle Mayor de Archena entre las 8:00 y las 14:00. Disculpen las molestias.'),
  'Mañana martes se cortará el suministro de agua en la calle Mayor de Archena entre las 8:00 y las 14:00.',
);

// A recent, substantive post of a town hall becomes a radar suggestion carrying the post itself.
const post = {
  caption: '📢 Mañana martes se cortará el suministro de agua en la calle Mayor de Archena entre las 8:00 y las 14:00 por obras de mejora de la red. #Archena',
  timestamp: hoursAgo(2),
  permalink: 'https://www.instagram.com/p/ABC123/',
  mediaType: 'IMAGE',
  mediaUrl: 'https://scontent.cdninstagram.com/v/x.jpg?oh=1',
};
const candidate = instagramPostCandidate(archena, post);
assert.ok(candidate, 'recent town-hall post must become a suggestion');
assert.equal(candidate.source_url, post.permalink);
assert.equal(candidate.territory, 'Archena');
assert.equal(candidate.source_name, 'Instagram oficial Ayuntamiento de Archena (@ayuntamientodearchena)');
assert.equal(candidate.generation_options.source, 'radar');
assert.equal(candidate.generation_options.instagram.permalink, post.permalink);
assert.equal(candidate.generation_options.instagram.caption, post.caption);
assert.equal(candidate.generation_options.instagram.mediaUrl, post.mediaUrl);
assert.ok(candidate.score >= 50, 'town-hall Instagram must reach the triage threshold');

// No backlog (user rule: nothing older than 24 h), no empty captions, no links that are not posts.
assert.equal(instagramPostCandidate(archena, { ...post, timestamp: hoursAgo(30) }), null);
assert.equal(instagramPostCandidate(archena, { ...post, caption: '¡Feliz domingo a todos los vecinos! ☀️ #Archena' }), null);
assert.equal(instagramPostCandidate(archena, { ...post, permalink: '' }), null);

// A non-official profile without a known town needs a covered territory in the caption.
const other = { username: 'perfil.regional', territory: '', label: 'Perfil regional', official: false };
assert.equal(instagramPostCandidate(other, { ...post, caption: 'Gran concierto de rock este sábado en Valencia con entradas a la venta desde hoy en la web oficial del festival y en taquilla.' }), null);

// Radar wiring: Formi endpoint, existing Formi key, the post data stored with the suggestion.
const radar = fs.readFileSync(new URL('./generate-asnoticias-radar.mjs', import.meta.url), 'utf8');
assert.match(radar, /api\/external\/as-noticias\/instagram\/discovery/);
assert.match(radar, /readEnv\('ASNOTICIAS_INSTAGRAM_DISCOVERY_TOKEN', 'FORMI_EXTERNAL_KEY'/);
assert.match(radar, /fetchInstagramCandidates\(\)\]\)/);
assert.match(radar, /JSON\.stringify\(candidate\.generation_options \|\| \{source: 'radar'\}\)/);
assert.match(radar, /\^Instagram oficial Ayuntamiento\\b\/i\.test\(sourceName\)\) return 90/);
for (const workflow of ['asnoticias-portal-radar.yml', 'asnoticias-portal-editorial-hourly.yml']) {
  const text = fs.readFileSync(new URL(`../.github/workflows/${workflow}`, import.meta.url), 'utf8');
  assert.match(text, /FORMI_EXTERNAL_KEY: \$\{\{ secrets\.FORMI_EXTERNAL_KEY \}\}/, `${workflow} must pass the Formi key to the radar`);
}

// Generator: never fetches instagram.com (login wall); writes from the stored caption, date and photo.
const generator = fs.readFileSync(new URL('./generate-formi-portal-content.mjs', import.meta.url), 'utf8');
assert.match(generator, /if \(item\?\.instagramPost && item\?\.sourceEnriched !== true\) return enrichInstagramResearchItem\(item\);/);
assert.match(generator, /\.\.\.instagramSuggestionFields\(suggestion, attachmentImages\),/);
assert.match(generator, /sourceTier: instagramPost\.official \? 'official_government' : 'local_priority'/);
assert.match(generator, /sourceEmbeds: \[\{ kind: 'instagram', url: instagramPost\.permalink \}\]/);
assert.match(generator, /mediaType === 'VIDEO' \? raw\.thumbnailUrl/);

console.log('Instagram discovery tests passed');
