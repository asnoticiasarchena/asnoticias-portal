// Canonical municipal endpoints. Social profiles are discovery hints; the town halls' Instagram posts, read through the
// official Meta API by the radar (instagramWatchlist), count as the town hall's own publication.
export const MUNICIPAL_SOURCES = [
  ['Archena', 'archena', 'https://www.archena.es/', 'html', ['https://www.facebook.com/archena.es/', 'https://www.instagram.com/ayuntamientodearchena/', 'https://x.com/AytoArchena']],
  ['Abarán', 'abaran', 'https://abaran.es/feed/', 'rss', ['https://www.facebook.com/aytoabaran/', 'https://www.instagram.com/ayto.abaran/']],
  ['Blanca', 'blanca', 'https://blanca.es/nuevaweb/feed/', 'rss', ['https://www.instagram.com/ayuntamientodeblanca/', 'https://x.com/ayto_blanca']],
  ['Cieza', 'cieza', 'https://cieza.es/', 'html', ['https://www.instagram.com/aytodecieza/']],
  ['Ricote', 'ricote', 'https://www.ricote.es/feed/', 'rss', ['https://www.instagram.com/ayuntamientodericote/']],
  // This public municipal site serves HTTP; its HTTPS endpoint fails TLS negotiation.
  ['Ojós', 'ojos', 'http://www.ayuntamientodeojos.es/index.php?format=feed&type=rss', 'rss', ['https://www.instagram.com/ayuntamiento_oxox/']],
  ['Ulea', 'ulea', 'https://ulea.info/noticias/', 'html', ['https://www.instagram.com/ayuntamiento_ulea/']],
  ['Villanueva del Río Segura', 'villanuevadelriosegura', 'https://www.villanuevadelsegura.es/', 'html', ['https://www.instagram.com/ayuntamientovillanuevadelrio/']],
  ['Ceutí', 'ceuti', 'https://ceuti.es/', 'html', ['https://www.facebook.com/prensaytoceuti/', 'https://www.instagram.com/ceutimurcia/']],
  ['Lorquí', 'lorqui', 'https://ayuntamientodelorqui.es/feed/', 'rss', ['https://www.instagram.com/ayto.lorqui/', 'https://x.com/AytoLorqui']],
  ['Molina de Segura', 'molinadesegura', 'https://portal.molinadesegura.es/feed/', 'rss', ['https://www.facebook.com/AytoMolinaSegura', 'https://www.instagram.com/aytomolina/']],
  ['Alguazas', 'alguazas', 'https://alguazas.es/feed/', 'rss', ['https://www.facebook.com/ayuntamientoalguazas/', 'https://www.instagram.com/ayuntamientodealguazas/']],
  ['Las Torres de Cotillas', 'lastorresdecotillas', 'https://www.lastorresdecotillas.es/noticias', 'html', ['https://www.instagram.com/aytolastorresdecotillas/']],
].map(([territory, id, url, kind, social]) => ({territory, id: `ayto-${id}`, name: `Ayuntamiento de ${territory}`, url, kind, social,
  regionalUrl: `https://www.murcia.com/${id}/`,
  searchQuery: `"${territory}" Murcia -Ceuta -"ojos saltones" when:2d`,
}));

// Instagram profiles the radar reads every run besides the town halls: [username, territory, label, official account].
export const INSTAGRAM_EXTRA_PROFILES = [
  ['policialocalarchena', 'Archena', 'Policía Local de Archena', true],
];

export function instagramUsernameFromUrl(url) {
  const username = String(url || '').match(/instagram\.com\/([^/?#]+)/i)?.[1]?.toLowerCase() || '';
  return /^[a-z0-9._]{1,30}$/.test(username) && !['p', 'reel', 'reels', 'tv', 'stories', 'explore'].includes(username) ? username : '';
}

export function instagramWatchlist() {
  const fromTownHalls = MUNICIPAL_SOURCES.flatMap(source => (source.social || [])
    .map(instagramUsernameFromUrl)
    .filter(Boolean)
    .map(username => ({username, territory: source.territory, label: source.name, official: true})));
  const extra = INSTAGRAM_EXTRA_PROFILES.map(([username, territory, label, official]) => ({username, territory, label, official: Boolean(official)}));
  const seen = new Set();
  return [...fromTownHalls, ...extra].filter(profile => profile.username && !seen.has(profile.username) && seen.add(profile.username));
}

export function municipalDiscoverySources() {
  return MUNICIPAL_SOURCES.flatMap(source => [
    [source.name, source.url, 'official_government'],
    [`Murcia.com ${source.territory}`, source.regionalUrl, 'local_priority'],
    [`Google News ${source.territory} hoy`, `https://news.google.com/rss/search?q=${encodeURIComponent(source.searchQuery)}&hl=es&gl=ES&ceid=ES:es`, 'google_news'],
  ]);
}

const fold = value => String(value || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
export const NATIONAL_CIVIC_EVENT = /fiesta nacional|dia de la hispanidad|desfile (?:militar|del? 12 de octubre)|dia de la constitucion/i;
export function isNationalCivicNews(text) {
  const value = fold(text);
  return NATIONAL_CIVIC_EVENT.test(value) && !/miami|estados unidos|argentina|mexico|chile|colombia|venezuela|peru/.test(value);
}

export function namedMunicipality(text) {
  const value = fold(text);
  // These words also denote an adjective, a colour or a body part.
  const ambiguousContext = /murcia|ayuntamiento|municipio|valle de ricote|vega media|alcald|concejal/;
  return MUNICIPAL_SOURCES.filter(({territory}) => {
    const name = fold(territory);
    if (name === 'ceuti' && /ceuta|union africa|ua ceuti|sociedad deportiva union/.test(value)) return false;
    const namedPlace = name === 'ojos' ? /\bOjós\b/u.test(String(text))
      : name === 'ceuti' ? /\bCeutí(?:\s|[,.:;!?]|$)/u.test(String(text))
      : /(?:\ben |\bde |\ba |^)Blanca(?:\s|[,.:;!?]|$)/u.test(String(text)) && !/casa blanca|blanca nieves/i.test(value);
    if (['ojos', 'blanca', 'ceuti'].includes(name) && !ambiguousContext.test(value) && !namedPlace) return false;
    const geographicText = name === 'ricote' ? value.replace(/valle de ricote/g, '') : value;
    return new RegExp(`\\b${name}\\b`).test(geographicText);
  }).sort((a, b) => value.indexOf(fold(a.territory)) - value.indexOf(fold(b.territory)))[0]?.territory || '';
}

export function sourceTerritory(sourceName) {
  return MUNICIPAL_SOURCES.find(source => source.name === sourceName || `Murcia.com ${source.territory}` === sourceName || `Google News ${source.territory} hoy` === sourceName)?.territory || '';
}

export function primaryTerritory(title, summary = '', trustedFallback = '') {
  if (isNationalCivicNews(title) && !namedMunicipality(title)) return 'España';
  return namedMunicipality(title) || trustedFallback || namedMunicipality(summary);
}

export function parseMunicipalDate(value) {
  const text = String(value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const months = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const match = text.match(/\b(\d{1,2})\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+(?:de\s+)?(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/i);
  if (!match) return null;
  const [, day, month, year, hour = '12', minute = '00'] = match;
  const monthNumber = months.indexOf(month.toLowerCase()) + 1;
  const nominal = Date.UTC(+year, monthNumber - 1, +day, +hour, +minute);
  if (new Date(nominal).getUTCDate() !== +day || +hour > 23 || +minute > 59) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23', minute: '2-digit'}).formatToParts(nominal).map(p => [p.type, p.value]));
  const offset = (+parts.hour - +hour + 24) % 24;
  return new Date(nominal - offset * 3600000).toISOString();
}

export function sourceHealth({body = '', count = 0, error = '', latest = null}) {
  if (error) return {status: 'failed', detail: error};
  if (/checkpoint|challenge-platform|you must log in|log in to (?:facebook|instagram)|enable javascript and cookies/i.test(body)) return {status: 'blocked', detail: 'Source requires login or browser challenge; use public search fallback'};
  if (count) return {status: 'ok', detail: ''};
  if (latest) return {status: 'no_recent_items', detail: `Latest dated item: ${latest}`};
  return {status: 'unparsed', detail: 'No dated news extracted; empty output does not confirm absence of news'};
}
