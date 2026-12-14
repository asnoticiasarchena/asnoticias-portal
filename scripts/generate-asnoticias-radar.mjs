import crypto from 'node:crypto';
import pg from 'pg';
import { pathToFileURL } from 'node:url';
import { municipalDiscoverySources, namedMunicipality, sourceTerritory, primaryTerritory, parseMunicipalDate, sourceHealth, NATIONAL_CIVIC_EVENT, instagramWatchlist } from '../supabase/functions/_shared/editorial-sources.mjs';
import { searchTerritorialCoverage, saveSourceHealth } from './lib/territorial-discovery.mjs';
import { EDITORIAL_POLICY, automaticSourceDateStatus, automaticCandidateExclusion, discoveryPriority } from '../supabase/functions/_shared/editorial-policy.mjs';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

function normalizeDatabaseUrlForPool(value) {
  if (!value || process.env.SUPABASE_FORCE_SESSION_POOLER === '1') return value;
  try {
    const url = new URL(value);
    if (/\.pooler\.supabase\.com$/i.test(url.hostname) && url.port === '5432') {
      url.port = '6543';
      return url.toString();
    }
  } catch {}
  return value;
}

const DATABASE_URL = normalizeDatabaseUrlForPool(readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL'));
const SUPABASE_ACCESS_TOKEN = readEnv('SUPABASE_ACCESS_TOKEN');
const SUPABASE_PROJECT_REF = readEnv('SUPABASE_PROJECT_REF', 'SUPABASE_PROJECT_ID') || 'ruhstkkmkzxttxhowhjs';
const { Pool } = pg;
// Posts recentes do Instagram das prefeituras e perfis locais, lidos pela Formi com a API oficial da Meta
const INSTAGRAM_DISCOVERY_URL = readEnv('ASNOTICIAS_INSTAGRAM_DISCOVERY_URL')
  || 'https://app.oformi.com.br/api/external/as-noticias/instagram/discovery';
const INSTAGRAM_DISCOVERY_TOKEN = readEnv('ASNOTICIAS_INSTAGRAM_DISCOVERY_TOKEN', 'FORMI_EXTERNAL_KEY', 'PORTAL_INSTAGRAM_PUBLISH_TOKEN', 'ASNOTICIAS_INSTAGRAM_PUBLISH_TOKEN');
const INSTAGRAM_POSTS_PER_PROFILE = 6;
const SEARCH_SOURCE_TERRITORIES = new Map([
  ['Ayuntamiento de Archena', 'Archena'],
  ['Facebook oficial Ayuntamiento de Archena', 'Archena'],
  ['Instagram oficial Ayuntamiento de Archena', 'Archena'],
  ['X oficial Ayuntamiento de Archena', 'Archena'],
  ['SensaCine Cine de Verano de Archena', 'Archena'],
  ['Cine de Verano Archena', 'Archena'],
  ['Facebook Cine de Verano Archena', 'Archena'],
  ['Google News Cine de Verano Archena hoy', 'Archena'],
  ['Murcia.com Archena', 'Archena'],
  ['La Opinión de Murcia Archena', 'Archena'],
  ['La Verdad Archena', 'Archena'],
  ['Ayuntamiento de Ricote', 'Ricote'],
  ['Instagram oficial Ayuntamiento de Ricote', 'Ricote'],
  ['Ayuntamiento de Villanueva del Río Segura', 'Villanueva del Río Segura'],
  ['Instagram oficial Ayuntamiento de Villanueva del Río Segura', 'Villanueva del Río Segura'],
  ['Ayuntamiento de Ojós', 'Ojós'],
  ['Instagram oficial Ayuntamiento de Ojós', 'Ojós'],
  ['Ayuntamiento de Ulea', 'Ulea'],
  ['Instagram oficial Ayuntamiento de Ulea', 'Ulea'],
  ['Ayuntamiento de Blanca', 'Blanca'],
  ['Instagram oficial Ayuntamiento de Blanca', 'Blanca'],
  ['X oficial Ayuntamiento de Blanca', 'Blanca'],
  ['Ayuntamiento de Abarán', 'Abarán'],
  ['Facebook oficial Ayuntamiento de Abarán', 'Abarán'],
  ['Instagram oficial Ayuntamiento de Abarán', 'Abarán'],
  ['X oficial Ayuntamiento de Abarán', 'Abarán'],
  ['Ayuntamiento de Cieza', 'Cieza'],
  ['Instagram oficial Ayuntamiento de Cieza', 'Cieza'],
  ['Murcia.com Cieza', 'Cieza'],
  ['Murcia.com Blanca', 'Blanca'],
  ['Murcia.com Abarán', 'Abarán'],
  ['Ayuntamiento de Molina de Segura', 'Molina de Segura'],
  ['Facebook oficial Ayuntamiento de Molina de Segura', 'Molina de Segura'],
  ['Instagram oficial Ayuntamiento de Molina de Segura', 'Molina de Segura'],
  ['X oficial Ayuntamiento de Molina de Segura', 'Molina de Segura'],
  ['Murcia.com Molina de Segura', 'Molina de Segura'],
  ['Ayuntamiento de Ceutí', 'Ceutí'],
  ['Instagram oficial Ayuntamiento de Ceutí', 'Ceutí'],
  ['Facebook oficial Ayuntamiento de Ceutí', 'Ceutí'],
  ['YouTube oficial Ayuntamiento de Ceutí', 'Ceutí'],
  ['Murcia.com Ceutí', 'Ceutí'],
  ['Ayuntamiento de Alguazas', 'Alguazas'],
  ['Instagram oficial Ayuntamiento de Alguazas', 'Alguazas'],
  ['Facebook oficial Ayuntamiento de Alguazas', 'Alguazas'],
  ['YouTube oficial Ayuntamiento de Alguazas', 'Alguazas'],
  ['Murcia.com Alguazas', 'Alguazas'],
  ['Ayuntamiento de Lorquí', 'Lorquí'],
  ['Instagram oficial Ayuntamiento de Lorquí', 'Lorquí'],
  ['X oficial Ayuntamiento de Lorquí', 'Lorquí'],
  ['Murcia.com Lorquí', 'Lorquí'],
  ['Ayuntamiento de Las Torres de Cotillas', 'Las Torres de Cotillas'],
  ['Instagram oficial Ayuntamiento de Las Torres de Cotillas', 'Las Torres de Cotillas'],
  ['Murcia.com Las Torres de Cotillas', 'Las Torres de Cotillas'],
  ['Google News Las Torres de Cotillas hoy', 'Las Torres de Cotillas'],
  ['Ayuntamiento de Murcia', 'Murcia'],
  ['Facebook oficial Ayuntamiento de Murcia', 'Murcia'],
  ['Instagram oficial Ayuntamiento de Murcia', 'Murcia'],
  ['X oficial Ayuntamiento de Murcia', 'Murcia'],
  ['Murcia.com Murcia', 'Murcia'],
]);

const SOURCES = [
  ...municipalDiscoverySources(),
  ['SensaCine Cine de Verano de Archena', 'https://www.sensacine.com/cines/cine/E0962/'],
  ['Cine de Verano Archena', 'https://www.facebook.com/cinearoca/'],
  ['Facebook Cine de Verano Archena', 'https://www.facebook.com/groups/2532634160315816/'],
  ['Comunidad Autónoma Región de Murcia', 'https://www.carm.es/'],
  ['112 Región de Murcia', 'https://www.112rmurcia.es/'],
  ['Murcia.com Región', 'https://www.murcia.com/region/'],
  ['Murcia.com Murcia', 'https://www.murcia.com/murcia/'],
  ['Onda Regional últimas noticias', 'https://www.orm.es/ultimas-noticias/'],
  ['Onda Regional informativos', 'https://www.orm.es/informativos/'],
  ['Onda Regional deportes', 'https://www.orm.es/deportes/'],
  ['La 7 Región de Murcia', 'https://www.la7tv.es/'],
  ['La Opinión de Murcia Archena', 'https://www.laopiniondemurcia.es/tags/archena/'],
  ['La Opinión de Murcia', 'https://www.laopiniondemurcia.es/murcia/'],
  ['La Verdad Archena', 'https://www.laverdad.es/murcia/archena/'],
  ['La Verdad Región de Murcia', 'https://www.laverdad.es/murcia/'],
  ['Cadena SER Murcia', 'https://cadenaser.com/murcia/'],
  ['COPE Murcia', 'https://www.cope.es/emisoras/region-de-murcia/murcia-provincia/murcia'],
  ['Onda Cero Murcia', 'https://www.ondacero.es/emisoras/murcia/murcia/'],
  ['Europa Press Murcia', 'https://www.europapress.es/murcia/'],
  ['MurciaEconomía', 'https://murciaeconomia.com/'],
  ['RTVE últimas noticias', 'https://www.rtve.es/noticias/ultimas-noticias/'],
  ['RTVE Región de Murcia', 'https://www.rtve.es/temas/region-de-murcia/1467/'],
  ['El País España', 'https://elpais.com/espana/'],
  ['El Mundo España', 'https://www.elmundo.es/espana.html'],
  ['ABC España', 'https://www.abc.es/espana/'],
  ['20 Minutos España', 'https://www.20minutos.es/'],
  ['elDiario.es España', 'https://www.eldiario.es/'],
  ['EFE España', 'https://efe.com/espana/'],
  ['Europa Press España', 'https://www.europapress.es/nacional/'],
  ['Euronews en español', 'https://es.euronews.com/'],
  ['BBC Mundo', 'https://www.bbc.com/mundo'],
  ['France 24 Español', 'https://www.france24.com/es/'],
  ['DW Español', 'https://www.dw.com/es/'],
  ['Comisión Europea', 'https://ec.europa.eu/commission/presscorner/home/es'],
  ['Consejo Europeo', 'https://www.consilium.europa.eu/es/press/press-releases/'],
  ['Eurostat', 'https://ec.europa.eu/eurostat/web/products-eurostat-news'],
  ['Ayuntamiento de Murcia', 'https://www.murcia.es/'],
  ['Facebook oficial Ayuntamiento de Murcia', 'https://www.facebook.com/AyuntamientoDeMurcia'],
  ['Instagram oficial Ayuntamiento de Murcia', 'https://www.instagram.com/ayuntamientodemurcia'],
  ['X oficial Ayuntamiento de Murcia', 'https://x.com/aytomurcia'],
  ['Google News Cine de Verano Archena hoy', 'https://news.google.com/rss/search?q=%22Cine%20de%20Verano%20Archena%22%20OR%20%22Cine%20Aroca%22%20OR%20%22cinearoca%22%20when%3A1d&hl=es&gl=ES&ceid=ES:es'],
  ['Google News Murcia ciudad hoy', 'https://news.google.com/rss/search?q=%22Murcia%20ciudad%22%20OR%20%22Ayuntamiento%20de%20Murcia%22%20when%3A1d&hl=es&gl=ES&ceid=ES:es'],
  ['Google News Región de Murcia hoy', 'https://news.google.com/rss/search?q=%22Regi%C3%B3n%20de%20Murcia%22%20%28sanidad%20OR%20educaci%C3%B3n%20OR%20transporte%20OR%20alerta%20OR%20112%20OR%20ayudas%20OR%20empleo%29%20when%3A1d&hl=es&gl=ES&ceid=ES:es'],
];

const LOCAL_TERMS = [
  'archena', 'cine de verano archena', 'cine aroca', 'cinearoca', 'valle de ricote', 'ricote', 'villanueva del rio segura', 'villanueva del río segura',
  'ojos', 'ojós', 'ulea', 'blanca', 'abaran', 'abará', 'cieza', 'ceutí', 'ceuti', 'alguazas',
  'lorquí', 'lorqui', 'molina de segura', 'las torres de cotillas', 'vega media', 'region de murcia', 'región de murcia',
  'segura',
];

const COVERED_TERRITORIES = [
  ['Archena', /\barchena\b/i],
  ['Villanueva del Río Segura', /\bvillanueva del r[ií]o segura\b|\bvillanueva del segura\b/i],
  ['Molina de Segura', /\bmolina de segura\b/i],
  ['Las Torres de Cotillas', /\blas torres de cotillas\b/i],
  ['Abarán', /\babar[aá]n\b/i],
  ['Blanca', /\bblanca\s+(?:murcia|regi[oó]n de murcia)\b|\bmunicipio de blanca\b|\bayuntamiento de blanca\b/i],
  ['Cieza', /\bcieza\b/i],
  ['Ojós', /\boj[oó]s\b/i],
  ['Ulea', /\bulea\b/i],
  ['Ricote', /\bricote\b/i],
  ['Ceutí', /\b(?:ayuntamiento de ceut[ií]|ceut[ií]\s*,?\s*(?:murcia|regi[oó]n de murcia)|ceutimurcia|prensaytoceuti|ceuti\.es|murcia\.com\/ceuti)\b/i],
  ['Lorquí', /\blorqu[ií]\b/i],
  ['Alguazas', /\balguazas\b/i],
  ['Murcia', /\bmurcia ciudad\b|\bayuntamiento de murcia\b|\bmunicipio de murcia\b/i],
  ['Región de Murcia', /\bregi[oó]n de murcia\b|\bcarm\b|\b112 regi[oó]n\b|\basamblea regional\b|\bgobierno regional\b|\bmurcia\b/i],
];

const CORE_PUEBLOS = new Set(EDITORIAL_POLICY.pueblos);
const BROAD_TERRITORIES = new Set(['Europa', 'España', 'Región de Murcia', 'Murcia', 'Interés general']);
const BROAD_IMPORTANCE_PATTERN = /\b(terremoto|se[ií]smo|dana|inundaci[oó]n|incendio forestal|alerta roja|emergencia nacional|papa|vaticano|gobierno de espa[ñn]a|boe|estado de alarma|protecci[oó]n civil|sanidad alerta|crisis migratoria|guardia civil|seguridad|costa|temporal|ola de calor|aviso amarillo|aviso naranja)\b/i;
const ARCHENA_AUDIENCE_INTEREST_PATTERN = /\b(archena|valle de ricote|vega media|segura|murcia|transporte|carretera|sanidad|hospital|centro de salud|educaci[oó]n|colegio|ayudas|empleo|turismo|comercio|112|meteorolog[ií]a|alerta|dana|incendio|accidente|impuesto|vivienda|agua|sequ[ií]a|agricultura|movilidad|tren|autob[uú]s)\b/i;
const BROAD_TERRITORY_HARD_RELEVANCE_PATTERN = /\b(regi[oó]n de murcia|carm|asamblea regional|gobierno regional|112|guardia civil|polic[ií]a nacional|alerta|emergencia|incendio forestal|dana|terremoto|inundaci[oó]n|ola de calor|temporal|aviso amarillo|aviso naranja|aviso rojo|sanidad|hospital|educaci[oó]n|colegio|transporte|carretera|ayudas|subvenciones|empleo|turismo regional|migraci[oó]n|costa|litoral|seguridad|protecci[oó]n civil|boe|gobierno de espa[ñn]a|estado de alarma|impuesto|vivienda|agua|sequ[ií]a|agricultura|movilidad|tren|autob[uú]s)\b/i;
const GENERIC_BULLETIN_PATTERN = /^(actualidad:?|la\s*7\s*noticias|regi[oó]n de murcia noticias|informativos?|bolet[ií]n|edici[oó]n\s+(matinal|tarde|mediod[ií]a)|noticias\s*\([^)]*\)|m[aá]s noticias(?:\s+de\s+.+)?|ayuntamiento\s+de\s+.+\s*-\s*ayuntamiento\s+de\s+.+|(?:todas?|[uú]ltimas?)\s+noticias(?:\s+de\s+.+)?|agenda(?:\s+municipal)?|programaci[oó]n(?:\s+municipal)?)\b/i;
const NON_NEWS_FORMAT_PATTERN = /\b(t\d{2}c\d+|podcast|episodio|programa completo|tertulia|magazine|en im[aá]genes|mejores fotos)\b/i;
const NON_NEWS_TITLE_PATTERN = /^\s*(?:\d{8,}|\d{1,2}[:/.-]\d{2}|\w+\s+\d{1,2}\s+\w+\s+20\d{2}(?:\s+\d{1,2}:\d{2}\s+horas?)?)\s*(?:\(\d+\))?\s*$/i;
const OUT_OF_COVERAGE_LOCAL_PATTERN = /\b(vega baja|ceuta|cartagena|lorca|alcantarilla|san javier|san pedro del pinatar|yecla|jumilla|mazarr[oó]n|[aá]guilas|totana|alhama de murcia|torre pacheco|fuente [aá]lamo|abanilla|caravaca|bullas|moratalla|ceheg[ií]n|mula|pliego|campos del r[ií]o|santomera|alcantarilla|beniel|los alc[aá]zares|la uni[oó]n|librilla|fortuna|ca[ñn]ada gallego|matalasca[ñn]as|huelva|cantabria|santander|buenavista de valdavia|jorquera|salto|malague[ñn]o|san juan)\b/i;
const REGIONAL_SCOPE_PATTERN = /\b(regi[oó]n de murcia|carm|asamblea regional|gobierno regional|l[oó]pez miras|sanidad|educaci[oó]n|transportes|carreteras|protecci[oó]n civil|112|meteorolog[ií]a|alerta|turismo regional|empleo regional|ayudas regionales|comunidad aut[oó]noma)\b/i;
const FALSE_POSITIVE_LOCAL_TERM_PATTERN = /\b(arma blanca|fiesta blanca|blanca li|do[ñn]a blanca|carta blanca|marca blanca|ropa blanca|ceuta|ceut[ií]es)\b/i;

const CATEGORY_RULES = [
  ['deporte', /deporte|fútbol|baloncesto|club|campeonato|carrera|torneo|liga/i],
  ['salud', /salud|sanidad|médic|hospital|farmacia|bienestar|alerta sanitaria/i],
  ['politica', /pol[ií]tica|partido|asamblea|gobierno|alcald[ei]|concej|pleno|moci[oó]n|iu-verdes|pp|psoe|vox|podemos/i],
  ['sucesos', /suceso|polic[ií]a|guardia civil|112|accidente|incendio|rescate|detenid|emergencia|seguridad/i],
  ['comercio', /comercio|empresa|hosteler|empleo|mercado|tienda|negocio/i],
  ['cultura', /fiesta|agenda|cultura|evento|feria|concierto|procesión|turismo|cine de verano|cine aroca|cartelera|pel[ií]cula|proyecci[oó]n|sesi[oó]n|toros|taurin|corrida|puerta grande/i],
  ['educacion', /educaci[oó]n|colegio|instituto|escuela|universidad|alumn|profesor|absentismo/i],
  ['tecnologia', /tecnolog[ií]a|innovaci[oó]n|digital|ciber|ia|inteligencia artificial|app|software/i],
  ['juegos', /juego|gaming|videojuego|e-?sports|ajedrez/i],
  ['noticias', /ayuntamiento|obra|tráfico|servicio|aviso|municipal/i],
];

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&aacute;/gi, 'á')
    .replace(/&eacute;/gi, 'é')
    .replace(/&iacute;/gi, 'í')
    .replace(/&oacute;/gi, 'ó')
    .replace(/&uacute;/gi, 'ú')
    .replace(/&ntilde;/gi, 'ñ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCandidateTitle(value) {
  return decodeEntities(stripHtml(value)).replace(/\s+/g, ' ').trim();
}

function isGenericSuggestionTitle(title, sourceName = '') {
  const cleanTitle = cleanCandidateTitle(title);
  if (!cleanTitle) return true;
  if (GENERIC_BULLETIN_PATTERN.test(cleanTitle)) return true;
  if (NON_NEWS_TITLE_PATTERN.test(cleanTitle)) return true;
  const normalizedTitle = normalizeTopicText(cleanTitle);
  const normalizedSource = normalizeTopicText(sourceName);
  if (!normalizedTitle) return true;
  if (normalizedSource && normalizedTitle === normalizedSource) return true;
  if (/^(ayuntamiento de|mas noticias|ultimas noticias|todas las noticias|agenda|programacion)\b/.test(normalizedTitle)) return true;
  return false;
}

function titleWithoutPublisher(value) {
  return cleanCandidateTitle(value).replace(/\s+-\s+[^-]{2,80}$/i, '').trim();
}

async function responseTextWithCharset(response) {
  const buffer = Buffer.from(await response.arrayBuffer());
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  const charset = contentType.match(/charset=([^;\s]+)/i)?.[1]?.trim().replace(/["']/g, '') || '';
  const preferLatin = /iso-8859-1|latin1|windows-1252/.test(charset);
  const primary = new TextDecoder(preferLatin ? 'windows-1252' : 'utf-8').decode(buffer);
  if (!primary.includes('�')) return primary;
  const fallback = new TextDecoder(preferLatin ? 'utf-8' : 'windows-1252').decode(buffer);
  return fallback.includes('�') && primary.length >= fallback.length ? primary : fallback;
}

function territoryPriority(territory) {
  if (territory === 'Archena') return 140;
  if (CORE_PUEBLOS.has(territory)) return 110;
  if (territory === 'Murcia') return 58;
  if (territory === 'Región de Murcia') return 52;
  if (territory === 'España') return 34;
  if (territory === 'Europa') return 28;
  return 0;
}

function sourcePriority(sourceName = '') {
  if (/^Instagram oficial Ayuntamiento\b/i.test(sourceName)) return 90;
  if (/^Instagram oficial\b/i.test(sourceName)) return 80;
  // Perfis de Archena lidos pela API (TVs locais, festas, bandas): fonte local de primeira mão
  if (/^Instagram\b.*Archena/i.test(sourceName)) return 70;
  if (/^Ayuntamiento\b|Comunidad Autónoma|^112 Región|Comisión Europea|Consejo Europeo|Eurostat|RTVE/i.test(sourceName)) return 90;
  if (/La Verdad|La Opinión|Onda Regional|La 7|Cadena SER|COPE|Onda Cero|Europa Press|MurciaEconomía|Murcia\.com|El País|El Mundo|ABC|20 Minutos|elDiario|EFE|Euronews|BBC|France 24|DW/i.test(sourceName)) return 70;
  if (/^Google News\b/i.test(sourceName)) return 45;
  if (/Instagram|Facebook|X oficial|YouTube/i.test(sourceName)) return 25;
  return 40;
}

function scoreText(text, territory = '') {
  return discoveryPriority({territory});
}

const TOPIC_STOPWORDS = new Set([
  'sobre', 'desde', 'hasta', 'para', 'como', 'este', 'esta', 'estos', 'estas', 'entre', 'tras',
  'ante', 'todo', 'toda', 'todos', 'todas', 'cada', 'donde', 'cuando', 'porque', 'segun',
  'noticia', 'noticias', 'ultima', 'ultimas', 'hora', 'region', 'murcia', 'archena',
  'ayuntamiento', 'oficial', 'municipal', 'comunidad', 'autonoma', 'espana', 'europa',
  'valle', 'ricote', 'vega', 'media', 'segura', 'noticias', 'asnoticias',
  'recibe', 'segun', 'hoy', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado',
  'domingo', 'consulta', 'nuevo', 'nueva', 'nuevos', 'nuevas', 'refuerza', 'impulsa',
  'bate', 'record', 'frente', 'pasado', 'ano', 'anos', 'trabajadores', 'euros',
  'cine', 'verano', 'cinearoca', 'aroca', 'cartelera', 'pelicula', 'peliculas', 'film',
  'largometraje', 'proyecta', 'programa', 'programada', 'programado', 'figura', 'llega',
  'sesion', 'pase', 'septiembre', 'octubre', 'noviembre', 'diciembre', 'enero', 'febrero',
  'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'tiene', 'prevista', 'previsto',
  'preve', 'prevé', 'proyeccion', 'proyección', 'segun', 'según', 'publicada', 'publicado',
]);

function normalizeTopicText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s[-|]\s(?:murcia\.com|la verdad|la opinion de murcia|murcia plaza|onda regional de murcia|orm|abarandiaadia\.com|murciaeconomia\.com|aplausos\.es|totana\.com)\b.*$/i, ' ')
    .replace(/\b\d{1,2}[:/.-]\d{1,2}(?:[:/.-]\d{2,4})?\b/g, ' ')
    .replace(/\b20\d{2}\b/g, ' ')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCinemaMovieKey(value) {
  const raw = String(value || '');
  const urlMovie = raw.match(/[?&#]movie=([a-z0-9-]+)/i)?.[1];
  if (urlMovie && !/cartelera|empty|placeholder/i.test(urlMovie)) {
    return urlMovie.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  }

  const text = normalizeTopicText(raw);
  if (!/\bcine\b/.test(text) || !/\bverano\b/.test(text) || !/\barchena\b/.test(text)) return '';
  return text
    .split(/\s+/)
    .map((token) => token.replace(/^-+|-+$/g, ''))
    .filter((token) => token.length >= 3)
    .filter((token) => !TOPIC_STOPWORDS.has(token))
    .filter((token) => !/^\d+$/.test(token))
    .filter((token, index, list) => list.indexOf(token) === index)
    .slice(0, 6)
    .join('-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function topicEventKey(value) {
  const text = normalizeTopicText(value);
  const has = (pattern) => pattern.test(text);
  if (has(/desfile|fiesta nacional/) && has(/12 de octubre|hispanidad|fiesta nacional/)
      && !has(/tension|disturbio|herido|detenido|protesta/)) return 'espana-desfile-fiesta-nacional';

  if (has(/\bcine\b/) && has(/\bverano\b/) && has(/\barchena\b/)) {
    const movie = extractCinemaMovieKey(value);
    return `archena-cine-verano-${movie || 'cartelera'}`;
  }
  if (has(/\bcieza\b/) && (has(/\bfiesta/) || has(/\bsan\b/) && has(/\bbartolome\b/))) return 'cieza-fiestas-san-bartolome';
  if (has(/\bturis(?:mo|tico|tica|ticos|ticas)\b/) && has(/\bempleo\b/) && (has(/\bjulio\b/) || has(/\btrabajador/))) return 'region-empleo-turistico-julio';
  if ((has(/\bl[oó]pez miras\b/) || has(/\bmiras\b/)) && has(/\bs[aá]nchez\b/) && (has(/\bmigrant/) || has(/\binmigrant/) || has(/\blancha/) || has(/\bcosta/))) return 'region-murcia-lopez-miras-sanchez-costa-migracion';
  if (has(/\brepintad/) && has(/\bcoleg/) && (has(/\bmunicipio de murcia\b/) || has(/\bmurcia\b/))) return 'murcia-repintado-entornos-colegios';
  if (has(/\babaran\b/) && has(/\babsentismo\b/) && has(/\bescolar\b/)) return 'abaran-prevencion-absentismo-escolar';
  if ((has(/\bzincaman\b/) || has(/\btandem\b/)) && (has(/\bareas\b/) || has(/\bindustrial/) || has(/\bempleo\b/))) return 'region-zincaman-tandem-empleo-industrial';
  if (has(/\bcieza\b/) && has(/\bcasco\b/) && has(/\bantiguo\b/)) return 'cieza-casco-antiguo';
  if (has(/\bincendio\b/) && (has(/\balberca\b/) || has(/\bargaz\b/) || has(/\bcieza\b/))) {
    const place = has(/\bargaz\b/) ? 'argaz-cieza' : has(/\balberca\b/) ? 'la-alberca' : 'cieza';
    return `incendio-${place}`;
  }
  if (has(/\boj[oó]s\b/) && has(/\batletismo\b/) && has(/\btotana\b/)) return 'ojos-running-challenge-atletismo-totana';

  return '';
}

function topicTokensFromText(value) {
  const words = normalizeTopicText(value).split(/\s+/).filter(Boolean);
  const tokens = [];
  const seen = new Set();
  for (const word of words) {
    if (word.length < 4) continue;
    if (TOPIC_STOPWORDS.has(word)) continue;
    if (/^\d+$/.test(word)) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    tokens.push(word);
  }
  return tokens;
}

function topicProfile(item) {
  const fullText = [
    item?.title,
    item?.summary,
    item?.source_url,
    item?.sourceUrl,
    item?.link,
  ].filter(Boolean).join(' ');
  const tokens = topicTokensFromText(fullText);
  return {
    title: normalizeTopicText(item?.title || ''),
    territory: normalizeTopicText(item?.territory || ''),
    eventKey: topicEventKey(fullText),
    tokens,
    tokenSet: new Set(tokens),
  };
}

function isSameTopic(a, b) {
  const left = a?.tokenSet ? a : topicProfile(a);
  const right = b?.tokenSet ? b : topicProfile(b);
  if (!left.tokens.length || !right.tokens.length) return false;
  if (left.title && right.title && left.title === right.title) return true;
  if (left.eventKey && right.eventKey && left.eventKey === right.eventKey) return true;

  let overlap = 0;
  for (const token of left.tokenSet) {
    if (right.tokenSet.has(token)) overlap += 1;
  }

  const shortest = Math.min(left.tokens.length, right.tokens.length);
  const union = new Set([...left.tokens, ...right.tokens]).size || 1;
  const sameTerritory = left.territory && right.territory && left.territory === right.territory;
  if (overlap >= 4 && overlap / shortest >= 0.5) return true;
  if (sameTerritory && overlap >= 3 && overlap / union >= 0.32) return true;
  return false;
}

function dedupeCandidatesByTopic(candidates, existingTopics = []) {
  const accepted = [];
  const topicProfiles = existingTopics.map(topicProfile);

  for (const candidate of candidates) {
    const profile = topicProfile(candidate);
    const duplicate = topicProfiles.some((existing) => isSameTopic(profile, existing));
    if (duplicate) continue;
    accepted.push(candidate);
    topicProfiles.push(profile);
  }

  return accepted;
}

function detectTerritory(text, sourceName = '') {
  const haystack = String(text || '');
  if (FALSE_POSITIVE_LOCAL_TERM_PATTERN.test(haystack)) return '';
  const primary = primaryTerritory(haystack, '', /^Google News/.test(sourceName) ? '' : sourceTerritory(sourceName));
  if (primary) return primary;
  for (const [territory, pattern] of COVERED_TERRITORIES) {
    if (['Ojós', 'Blanca', 'Ceutí'].includes(territory) && !namedMunicipality(haystack)) continue;
    if (pattern.test(haystack)) return territory;
  }
  const fallbackTerritory = SEARCH_SOURCE_TERRITORIES.get(sourceName);
  if (fallbackTerritory && !/^Google News\b/i.test(sourceName)) return fallbackTerritory;
  if (BROAD_IMPORTANCE_PATTERN.test(haystack)) {
    if (/\beuropa|uni[oó]n europea|bruselas|comisi[oó]n europea\b/i.test(haystack)) return 'Europa';
    if (/\bespa[ñn]a|madrid|barcelona|boe|gobierno de espa[ñn]a\b/i.test(haystack)) return 'España';
    return 'Interés general';
  }
  return '';
}

function isCoveredOrHighlyRelevant(text, sourceName = '') {
  if (FALSE_POSITIVE_LOCAL_TERM_PATTERN.test(text)) return false;
  if (OUT_OF_COVERAGE_LOCAL_PATTERN.test(text) && !BROAD_IMPORTANCE_PATTERN.test(text)) return false;
  const territory = detectTerritory(text, sourceName);
  if (!territory) return false;
  if (territory === 'Archena' || CORE_PUEBLOS.has(territory)) return true;
  if (territory === 'Murcia' || territory === 'Región de Murcia') {
    return REGIONAL_SCOPE_PATTERN.test(text) && ARCHENA_AUDIENCE_INTEREST_PATTERN.test(text);
  }
  if (territory === 'Región de Murcia' && OUT_OF_COVERAGE_LOCAL_PATTERN.test(text) && !REGIONAL_SCOPE_PATTERN.test(text) && !BROAD_IMPORTANCE_PATTERN.test(text)) return false;
  if (territory === 'España' || territory === 'Europa' || territory === 'Interés general') {
    if (NATIONAL_CIVIC_EVENT.test(text)) return true;
    return BROAD_IMPORTANCE_PATTERN.test(text) && BROAD_TERRITORY_HARD_RELEVANCE_PATTERN.test(text);
  }
  return false;
}

function buildSuggestionSummary(title, sourceName, territory) {
  const cleanTitle = stripHtml(title).replace(/\s+/g, ' ').trim();
  if (!cleanTitle) return '';
  const normalizedTitle = cleanTitle.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const normalizedTerritory = String(territory || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const territoryText = territory && normalizedTerritory && !normalizedTitle.includes(normalizedTerritory) ? ` en ${territory}` : '';
  const sourceText = sourceName ? ` según ${sourceName}` : '';
  return `${cleanTitle}${territoryText}${sourceText}.`;
}

function categorize(text) {
  for (const [category, pattern] of CATEGORY_RULES) {
    if (pattern.test(text)) return category;
  }
  return 'noticias';
}

function candidateId(url, title) {
  return crypto.createHash('sha1').update(`${url}\n${title}`).digest('hex').slice(0, 12);
}

function normalizeTwoDigitYear(value) {
  const year = Number(value);
  if (year >= 100) return year;
  return year >= 70 ? 1900 + year : 2000 + year;
}

function buildUtcDate(year, month, day) {
  const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day));
  const date = new Date(timestamp);
  if (
    date.getUTCFullYear() !== Number(year)
    || date.getUTCMonth() !== Number(month) - 1
    || date.getUTCDate() !== Number(day)
  ) {
    return null;
  }
  return timestamp;
}

function inferDateFromUrlInfo(value) {
  const normalized = String(value || '');
  const monthNames = {
    enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
    julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
    jan: 1, ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6,
    jul: 7, ago: 8, sep: 9, oct: 10, nov: 11, dic: 12,
  };

  let match = normalized.match(/\/(20\d{2})\/(0?[1-9]|1[0-2])\/(0?[1-9]|[12]\d|3[01])(?:\/|-)/);
  if (match) return { timestamp: buildUtcDate(match[1], match[2], match[3]), precision: 'day' };
  match = normalized.match(/\/(20\d{2})\/(0?[1-9]|1[0-2])(?:\/|-)/);
  if (match) return { timestamp: buildUtcDate(match[1], match[2], 1), precision: 'month' };
  match = normalized.match(/\/(0?[1-9]|[12]\d|3[01])[-_](0?[1-9]|1[0-2])[-_](20\d{2})(?:\/|-|\.)/);
  if (match) return { timestamp: buildUtcDate(match[3], match[2], match[1]), precision: 'day' };
  match = normalized.match(/\/(20\d{2})\/(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\//i);
  if (match) return { timestamp: buildUtcDate(match[1], monthNames[match[2].toLowerCase()] || 1, 1), precision: 'month' };
  return { timestamp: null, precision: 'none' };
}

function inferDateFromUrl(value) {
  return inferDateFromUrlInfo(value).timestamp || 0;
}

function parseSpanishDateFromText(value) {
  const municipal = parseMunicipalDate(value);
  if (municipal) return Date.parse(municipal);
  const normalized = stripHtml(value);
  const monthNames = {
    enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
    julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
    ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, oct: 10, nov: 11, dic: 12,
  };

  let match = normalized.match(/\b([0-3]?\d)[/.-]([01]?\d)[/.-](20\d{2}|\d{2})\b/);
  if (match) return buildUtcDate(normalizeTwoDigitYear(match[3]), match[2], match[1]);

  match = normalized.match(/\b([0-3]?\d)\s*(?:de\s*)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\s*(?:de\s*)?(20\d{2}|\d{2})\b/i);
  if (match) return buildUtcDate(normalizeTwoDigitYear(match[3]), monthNames[match[2].toLowerCase()] || 1, match[1]);

  return null;
}

function parseMachineDateFromText(value) {
  const raw = String(value || '');
  const match = raw.match(/\b(?:datetime|datePublished|dateModified|published_time|pubdate|content)=["']([^"']+)["']/i)
    || raw.match(/\b(20\d{2}-[01]\d-[0-3]\d(?:[T\s][0-2]\d:[0-5]\d(?::[0-5]\d)?(?:\.\d+)?(?:Z|[+-][0-2]\d:?[0-5]\d)?)?)\b/);
  if (!match) return null;
  const timestamp = Date.parse(match[1]);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function parseFeedDate(value) {
  const raw = stripHtml(value);
  if (!raw) return null;
  const timestamp = Date.parse(raw);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function inferReliablePublishedAt(url, title, anchorHtml, contextHtml) {
  const urlInfo = inferDateFromUrlInfo(url);
  if (urlInfo.precision === 'day' && urlInfo.timestamp) return urlInfo.timestamp;

  const machineDate = parseMachineDateFromText(`${anchorHtml} ${contextHtml}`);
  if (machineDate) return machineDate;

  const textDate = parseSpanishDateFromText(`${title} ${contextHtml}`);
  if (textDate) return textDate;

  return null;
}

function isRecentTimestamp(timestamp) {
  if (!timestamp) return false;
  return automaticSourceDateStatus(timestamp).ok;
}

function sqlLiteral(value) {
  return `'${String(value ?? '').replace(/'/g, "''")}'`;
}

function sqlArray(values) {
  const safeValues = Array.isArray(values) ? values : [];
  return `array[${safeValues.map(sqlLiteral).join(',')}]::text[]`;
}

function feedTagValue(item, tagName) {
  const match = String(item || '').match(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i'));
  if (!match) return '';
  return stripHtml(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
}

function extractFeedCandidates(sourceName, sourceUrl, xml) {
  const items = [...String(xml || '').matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map((match) => match[0]);
  const candidates = [];
  for (const item of items) {
    const title = cleanCandidateTitle(feedTagValue(item, 'title'));
    if (title.includes('�')) continue;
    if (isGenericSuggestionTitle(title, sourceName)) continue;
    if (NON_NEWS_FORMAT_PATTERN.test(title)) continue;
    if (title.length < 28 || title.length > 180) continue;
    const linkTag = feedTagValue(item, 'link');
    const hrefMatch = item.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i)?.[1];
    const url = normalizeAbsoluteUrl(linkTag || hrefMatch, sourceUrl);
    if (!url) continue;
    const publishedAt = parseFeedDate(feedTagValue(item, 'pubDate') || feedTagValue(item, 'published') || feedTagValue(item, 'updated'));
    if (!isRecentTimestamp(publishedAt)) continue;
    const description = feedTagValue(item, 'description') || feedTagValue(item, 'summary');
    const editorialTitle = titleWithoutPublisher(title) || title;
    const relevanceText = `${editorialTitle} ${description}`;
    const territory = detectTerritory(relevanceText, sourceName);
    if (!isCoveredOrHighlyRelevant(relevanceText, sourceName)) continue;
    const score = scoreText(`${relevanceText} ${sourceName}`, territory) + 6;
    if (score < 24) continue;
    candidates.push({
      title,
      summary: buildSuggestionSummary(title, sourceName, territory),
      category: categorize(`${editorialTitle} ${description} ${sourceName}`),
      source_name: sourceName,
      source_url: url,
      source_published_at: new Date(publishedAt).toISOString(),
      territory,
      score: Math.min(score, 100),
      reason: `${territory ? `Territorio: ${territory}. ` : ''}Coincidencia reciente en fuente RSS (${Math.min(score, 100)}/100).`,
      tags: [...new Set([territory, 'AS Noticias', sourceName.split(/\s+/)[0]].filter(Boolean))],
      id: candidateId(url, title),
    });
  }
  return candidates;
}

function formatSpanishDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { dateText: '', dateKey: '', timeText: '' };
  return {
    dateText: new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'long',
      timeZone: 'Europe/Madrid',
    }).format(date),
    dateKey: new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date),
    timeText: new Intl.DateTimeFormat('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Europe/Madrid',
    }).format(date),
  };
}

function extractSensacineCinemaCandidates(sourceName, sourceUrl, html) {
  const sourceHtml = String(html || '');
  const movieBlocks = [...sourceHtml.matchAll(/<h2 class="meta-title">[\s\S]*?(?=<h2 class="meta-title">|<div class="meta-title">|$)/gi)]
    .map((match) => match[0]);
  const seen = new Set();
  const candidates = [];

  for (const block of movieBlocks) {
    const movieTitle = stripHtml(block.match(/<a[^>]*class=["'][^"']*meta-title-link[^"']*["'][^>]*>([\s\S]*?)<\/a>/i)?.[1] || '');
    if (!movieTitle) continue;

    const synopsis = stripHtml(block.match(/<div class="synopsis">([\s\S]*?)<\/div>\s*<\/div>/i)?.[1] || '');
    const showtimes = [...block.matchAll(/data-showtime-time=["']([^"']+)["'][\s\S]*?<span class="showtimes-hours-item-value">([^<]+)<\/span>/gi)];
    for (const match of showtimes) {
      const showtimeIso = match[1];
      const { dateText, dateKey, timeText } = formatSpanishDateTime(showtimeIso);
      if (!dateText || !dateKey || seen.has(`${movieTitle}-${showtimeIso}`)) continue;
      seen.add(`${movieTitle}-${showtimeIso}`);
      const movieKey = normalizeTopicText(movieTitle).replace(/\s+/g, '-').slice(0, 80) || candidateId('', movieTitle);
      const title = `Cine de Verano de Archena proyecta ${movieTitle} el ${dateText} a las ${timeText}`;
      const summary = `${movieTitle} figura en la cartelera del Cine de Verano de Archena para el ${dateText} a las ${timeText}${synopsis ? `. ${synopsis.slice(0, 180)}` : ''}.`;
      candidates.push({
        title,
        summary,
        category: 'cultura',
        source_name: sourceName,
        source_url: `${sourceUrl.replace(/#.*$/, '')}#shwt_date=${dateKey}&movie=${movieKey}`,
        source_published_at: new Date().toISOString(),
        territory: 'Archena',
        score: 100,
        reason: `Territorio: Archena. Cartelera futura detectada en SensaCine para el ${dateText} a las ${timeText}.`,
        tags: ['Archena', 'Cine de Verano', movieTitle, 'Agenda cultural'],
        id: candidateId(`${sourceUrl}#${showtimeIso}`, title),
      });
    }
  }

  return candidates;
}

function normalizeAbsoluteUrl(value, baseUrl = '') {
  const raw = decodeEntities(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, baseUrl || undefined);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function extractCandidates(sourceName, sourceUrl, html) {
  if (/SensaCine Cine de Verano de Archena/i.test(sourceName)) {
    return extractSensacineCinemaCandidates(sourceName, sourceUrl, html);
  }
  if (/<(?:rss|feed)\b|<item\b|<entry\b/i.test(String(html || '').slice(0, 1000))) {
    return extractFeedCandidates(sourceName, sourceUrl, html);
  }
  const anchors = [...String(html || '').matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const candidates = [];
  const sourceHtml = String(html || '');
  for (const match of anchors) {
    const href = match[1];
    const title = cleanCandidateTitle(match[2]);
    if (title.includes('�')) continue;
    if (isGenericSuggestionTitle(title, sourceName)) continue;
    if (NON_NEWS_FORMAT_PATTERN.test(title)) continue;
    if (title.length < 28 || title.length > 180) continue;
    let url;
    try {
      url = new URL(href, sourceUrl).toString();
    } catch {
      continue;
    }
    const contextStart = Math.max(0, Number(match.index || 0) - 900);
    const contextEnd = Math.min(sourceHtml.length, Number(match.index || 0) + match[0].length + 900);
    const publishedAt = inferReliablePublishedAt(url, title, match[0], sourceHtml.slice(contextStart, contextEnd));
    if (!isRecentTimestamp(publishedAt)) continue;
    const editorialTitle = titleWithoutPublisher(title) || title;
    const text = `${editorialTitle} ${sourceName}`;
    const territory = detectTerritory(editorialTitle, sourceName);
    if (!isCoveredOrHighlyRelevant(editorialTitle, sourceName)) continue;
    const score = scoreText(text, territory);
    if (score < 18) continue;
    candidates.push({
      title,
      summary: buildSuggestionSummary(title, sourceName, territory),
      category: categorize(text),
      source_name: sourceName,
      source_url: url,
      source_published_at: new Date(publishedAt).toISOString(),
      territory,
      score,
      reason: `${territory ? `Territorio: ${territory}. ` : ''}Coincidencia local detectada (${score}/100).`,
      tags: [...new Set([territory, 'AS Noticias', sourceName.split(/\s+/)[0]].filter(Boolean))],
      id: candidateId(url, title),
    });
  }
  return candidates;
}

async function fetchSource(source) {
  const [name, url] = source;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'ASNoticias/1.0 (+https://asnoticias.es)',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await responseTextWithCharset(response);
    const candidates = extractCandidates(name, response.url || url, body);
    const dates = [...body.matchAll(/<(?:pubDate|published|updated)[^>]*>([^<]+)</gi)].map(match => Date.parse(match[1])).filter(Number.isFinite);
    const latest = dates.length ? new Date(Math.max(...dates)).toISOString() : parseMunicipalDate(body);
    return {candidates, health: {source_key: `radar:${url}`, territory: sourceTerritory(name), url, collector: 'radar', candidate_count: candidates.length, ...sourceHealth({body, count: candidates.length, latest})}};
  } catch (error) {
    console.warn(`Radar source failed: ${name}: ${error.message}`);
    return {candidates: [], health: {source_key: `radar:${url}`, territory: sourceTerritory(name), url, collector: 'radar', candidate_count: 0, ...sourceHealth({error: error.message})}};
  } finally {
    clearTimeout(timeout);
  }
}

const EMOJI_PATTERN = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}\u{1F1E6}-\u{1F1FF}]/gu;

// Texto da legenda sem emojis, hashtags soltas no fim e espaços repetidos
function cleanInstagramCaption(caption) {
  return String(caption || '')
    .replace(EMOJI_PATTERN, ' ')
    .replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Primeira frase ou linha com cara de manchete, para a pauta do radar (o gerador escreve o título final)
function instagramCaptionTitle(caption) {
  const lines = cleanInstagramCaption(caption).split(/\n+/)
    .map(line => line
      .replace(/^[\s¡!¿?*•\-–—:|]+/, '')
      .replace(/^(?:(?:atenci[oó]n|aviso|importante|[uú]ltima hora|recordatorio|informaci[oó]n|comunicado)\s*[!:.]+\s*)+/i, '')
      .trim())
    .filter(Boolean);
  const text = lines.find(line => line.replace(/[#@]\S+/g, '').trim().length >= 28) || lines.join(' ');
  const sentence = text.match(/^(.{28,160}?[.!?])(?:\s|$)/)?.[1] || text;
  const title = sentence.length > 160 ? `${sentence.slice(0, 157).replace(/\s+\S*$/, '')}...` : sentence;
  return title.replace(/\s+/g, ' ').trim();
}

function instagramPostCandidate(profile, post) {
  const permalink = normalizeAbsoluteUrl(post?.permalink);
  const publishedAt = Date.parse(post?.timestamp || '');
  if (!permalink || !Number.isFinite(publishedAt) || !isRecentTimestamp(publishedAt)) return null;
  const caption = cleanInstagramCaption(post?.caption);
  // Legenda curta (só emoji, "¡Feliz día!", convite sem dado) não sustenta matéria
  if (caption.replace(/[#@]\S+/g, '').trim().length < 80) return null;
  const title = instagramCaptionTitle(caption);
  if (title.length < 28) return null;
  const sourceName = `${profile.official ? 'Instagram oficial' : 'Instagram'} ${profile.label} (@${profile.username})`;
  const territory = profile.territory || detectTerritory(caption, sourceName);
  if (!profile.territory && !isCoveredOrHighlyRelevant(caption, sourceName)) return null;
  const score = scoreText(`${caption} ${sourceName}`, territory) + (profile.official ? 12 : 6);
  if (score < 24) return null;
  return {
    title,
    summary: buildSuggestionSummary(title, sourceName, territory),
    category: categorize(`${caption} ${sourceName}`),
    source_name: sourceName,
    source_url: permalink,
    source_published_at: new Date(publishedAt).toISOString(),
    territory,
    score: Math.min(score, 100),
    reason: `${territory ? `Territorio: ${territory}. ` : ''}Publicación reciente de @${profile.username} en Instagram (${Math.min(score, 100)}/100).`,
    tags: [...new Set([territory, 'AS Noticias', 'Instagram'].filter(Boolean))],
    id: candidateId(permalink, title),
    generation_options: {
      source: 'radar',
      instagram: {
        username: profile.username,
        profileName: profile.label,
        official: Boolean(profile.official),
        caption: String(post.caption || '').slice(0, 2200),
        timestamp: new Date(publishedAt).toISOString(),
        permalink,
        mediaType: String(post.mediaType || ''),
        mediaUrl: String(post.mediaUrl || ''),
        thumbnailUrl: String(post.thumbnailUrl || ''),
      },
    },
  };
}

async function fetchInstagramCandidates(watchlist = instagramWatchlist()) {
  const health = {source_key: 'radar:instagram-discovery', territory: '', url: INSTAGRAM_DISCOVERY_URL, collector: 'radar', candidate_count: 0};
  if (!INSTAGRAM_DISCOVERY_TOKEN || !watchlist.length) {
    console.log('Instagram dos pueblos: leitura desligada (sem chave da Formi ou sem perfis).');
    return {candidates: [], health: null};
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);
  try {
    const response = await fetch(INSTAGRAM_DISCOVERY_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {'Content-Type': 'application/json', Authorization: `Bearer ${INSTAGRAM_DISCOVERY_TOKEN}`},
      body: JSON.stringify({usernames: watchlist.map(profile => profile.username), limit: INSTAGRAM_POSTS_PER_PROFILE}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.success !== true) throw new Error(`HTTP ${response.status}: ${String(data?.error || 'resposta sem JSON da Formi').slice(0, 300)}`);
    const byUsername = new Map(watchlist.map(profile => [profile.username, profile]));
    const profiles = Array.isArray(data?.profiles) ? data.profiles : [];
    const candidates = profiles.flatMap(result => {
      const profile = byUsername.get(String(result?.username || '').toLowerCase());
      if (!profile || !Array.isArray(result?.posts)) return [];
      return result.posts.map(post => instagramPostCandidate(profile, post)).filter(Boolean);
    });
    const failed = profiles.filter(result => result?.error).map(result => `@${result.username}: ${result.error}`);
    const latest = profiles.flatMap(result => (result?.posts || []).map(post => Date.parse(post.timestamp))).filter(Number.isFinite);
    console.log(`Instagram dos pueblos: ${profiles.length - failed.length} de ${watchlist.length} perfil(is) lido(s), ${candidates.length} pauta(s) recente(s)${data?.stoppedReason ? `, leitura interrompida (${data.stoppedReason})` : ''}.`);
    for (const candidate of candidates) console.log(`  Instagram ${candidate.generation_options?.instagram?.username ? `@${candidate.generation_options.instagram.username}` : candidate.source_name} (${candidate.territory || 'sem pueblo'}): ${String(candidate.title || '').slice(0, 140)}`);
    if (failed.length) console.warn(`Instagram sem leitura: ${failed.join('; ').slice(0, 900)}`);
    return {candidates, health: {...health, candidate_count: candidates.length, ...sourceHealth({body: 'instagram', count: candidates.length, latest: latest.length ? new Date(Math.max(...latest)).toISOString() : null})}};
  } catch (error) {
    console.warn(`Instagram dos pueblos falhou: ${error.message}`);
    return {candidates: [], health: {...health, ...sourceHealth({error: error.message})}};
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchExistingTopics(pool) {
  const result = await pool.query(`
    select title, summary, territory, source_url
    from public.editorial_suggestions
    where status in ('new', 'accepted')
      and coalesce(source_name, '') <> 'Pauta manual'
      and discovered_at >= now() - interval '14 days'
    union all
    select title, coalesce(subtitle, ''), coalesce(editorial_meta->>'territory', ''), coalesce(editorial_meta->>'primaryUrl', '')
    from public.posts
    where status in ('published'::public.post_status, 'scheduled'::public.post_status, 'pending_review'::public.post_status)
      and deleted_at is null
      and created_at >= now() - interval '30 days'
  `);
  return result.rows || [];
}

async function supabaseQuery(sql) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${SUPABASE_PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SUPABASE_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Supabase query failed: ${response.status}`);
  return Array.isArray(data) ? data : [];
}

async function fetchExistingTopicsViaSupabase() {
  return supabaseQuery(`
    select title, summary, territory, source_url
    from public.editorial_suggestions
    where status in ('new', 'accepted')
      and coalesce(source_name, '') <> 'Pauta manual'
      and discovered_at >= now() - interval '14 days'
    union all
    select title, coalesce(subtitle, '') as summary, coalesce(editorial_meta->>'territory', '') as territory, coalesce(editorial_meta->>'primaryUrl', '') as source_url
    from public.posts
    where status in ('published'::public.post_status, 'scheduled'::public.post_status, 'pending_review'::public.post_status)
      and deleted_at is null
      and created_at >= now() - interval '30 days'
  `);
}

async function main() {
  const batches = await Promise.all([...SOURCES.map(fetchSource), fetchInstagramCandidates()]);
  const health = batches.map(batch => batch.health).filter(Boolean);
  const searchPool = DATABASE_URL ? new Pool({connectionString: DATABASE_URL, ssl: {rejectUnauthorized: false}, max: 1}) : null;
  let searchCandidates = [];
  try {
    if (searchPool) {
      for (const entry of health) await saveSourceHealth(searchPool, entry);
      searchCandidates = await searchTerritorialCoverage(searchPool);
    }
  } finally { await searchPool?.end(); }
  console.log('Source health:', JSON.stringify(health));
  const seen = new Set();
  const uniqueByUrl = [...batches.flatMap(batch => batch.candidates), ...searchCandidates]
    .filter((candidate) => {
      if (automaticCandidateExclusion(candidate)) return false;
      const key = candidate.source_url.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (
      territoryPriority(b.territory) - territoryPriority(a.territory)
      || sourcePriority(b.source_name) - sourcePriority(a.source_name)
      || b.score - a.score
      || new Date(b.source_published_at || 0).getTime() - new Date(a.source_published_at || 0).getTime()
    ));
  let candidates = dedupeCandidatesByTopic(uniqueByUrl);

  let inserted = 0;
  if (DATABASE_URL) {
    const pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
      max: 1,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 5000,
      allowExitOnIdle: true,
    });

    const existingTopics = await fetchExistingTopics(pool);
    candidates = dedupeCandidatesByTopic(candidates, existingTopics);

    for (const candidate of candidates) {
      const result = await pool.query(
        `
        insert into public.editorial_suggestions
          (title, summary, category, source_name, source_url, source_published_at, territory, score, reason, tags, generation_options)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
        on conflict (lower(source_url)) where source_url <> '' do nothing
        `,
        [
          candidate.title,
          candidate.summary,
          candidate.category,
          candidate.source_name,
          candidate.source_url,
          candidate.source_published_at,
          candidate.territory,
          candidate.score,
          candidate.reason,
          candidate.tags,
          JSON.stringify(candidate.generation_options || {source: 'radar'}),
        ],
      );
      inserted += result.rowCount || 0;
    }
    await pool.end();
  } else if (SUPABASE_ACCESS_TOKEN) {
    const existingTopics = await fetchExistingTopicsViaSupabase();
    candidates = dedupeCandidatesByTopic(candidates, existingTopics);

    for (const candidate of candidates) {
      const sql = `
        insert into public.editorial_suggestions
          (title, summary, category, source_name, source_url, source_published_at, territory, score, reason, tags, generation_options)
        values (
          ${sqlLiteral(candidate.title)},
          ${sqlLiteral(candidate.summary)},
          ${sqlLiteral(candidate.category)},
          ${sqlLiteral(candidate.source_name)},
          ${sqlLiteral(candidate.source_url)},
          ${candidate.source_published_at ? sqlLiteral(candidate.source_published_at) : 'null'},
          ${sqlLiteral(candidate.territory)},
          ${Number(candidate.score) || 0},
          ${sqlLiteral(candidate.reason)},
          ${sqlArray(candidate.tags)},
          ${sqlLiteral(JSON.stringify(candidate.generation_options || {source: 'radar'}))}::jsonb
        )
        on conflict (lower(source_url)) where source_url <> '' do nothing
        returning id;
      `
      const data = await supabaseQuery(sql);
      inserted += data.length;
    }
  } else {
    throw new Error('DATABASE_URL ou SUPABASE_ACCESS_TOKEN ausente.');
  }

  console.log(`Radar AS Noticias: ${inserted} pautas novas de ${candidates.length} candidatas.`);
}

export { extractCandidates, detectTerritory, isCoveredOrHighlyRelevant, fetchSource, SOURCES, instagramPostCandidate, instagramCaptionTitle, cleanInstagramCaption, fetchInstagramCandidates };
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
