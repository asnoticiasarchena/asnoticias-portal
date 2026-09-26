import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';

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
  } catch {
    // Keep the original value if it is not URL-like.
  }
  return value;
}

const OPENAI_API_KEY = readEnv('OPENAI_API_KEY', 'OPENAI_KEY', 'OPEN_AI_API_KEY', 'OPEN_AI_KEY');
const OPENAI_CHAT_MODEL = readEnv('OPENAI_CHAT_MODEL', 'OPENAI_TEXT_MODEL') || 'gpt-6-sol';
const OPENAI_TRIAGE_MODEL = readEnv('OPENAI_TRIAGE_MODEL') || 'gpt-6-luna';
const OPENAI_SEARCH_MODEL = readEnv('OPENAI_SEARCH_MODEL') || 'gpt-6-luna';
const OPENAI_TEXT_REASONING_EFFORT = ['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(readEnv('OPENAI_TEXT_REASONING_EFFORT'))
  ? readEnv('OPENAI_TEXT_REASONING_EFFORT')
  : 'low';
const OPENAI_TRIAGE_REASONING_EFFORT = ['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(readEnv('OPENAI_TRIAGE_REASONING_EFFORT'))
  ? readEnv('OPENAI_TRIAGE_REASONING_EFFORT')
  : 'low';
const OPENAI_SEARCH_REASONING_EFFORT = ['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(readEnv('OPENAI_SEARCH_REASONING_EFFORT'))
  ? readEnv('OPENAI_SEARCH_REASONING_EFFORT')
  : 'low';
const OPENAI_IMAGE_REASONING_EFFORT = ['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(readEnv('OPENAI_IMAGE_REASONING_EFFORT'))
  ? readEnv('OPENAI_IMAGE_REASONING_EFFORT')
  : 'none';
const OPENAI_IMAGE_MAIN_MODEL = readEnv('OPENAI_IMAGE_MAIN_MODEL', 'OPENAI_IMAGE_RESPONSES_MODEL') || OPENAI_CHAT_MODEL || 'gpt-5';
const OPENAI_IMAGE_MODEL = readEnv('OPENAI_IMAGE_MODEL') || 'gpt-image-2.5-flare';
const OPENAI_IMAGE_SIZE = readEnv('OPENAI_IMAGE_SIZE') || '1024x1024';
const OPENAI_IMAGE_QUALITY = ['low', 'medium', 'high'].includes(String(readEnv('OPENAI_IMAGE_QUALITY')).toLowerCase())
  ? String(readEnv('OPENAI_IMAGE_QUALITY')).toLowerCase()
  : 'high';
const OPENAI_TEXT_RETRY_ATTEMPTS = Number.parseInt(process.env.OPENAI_TEXT_RETRY_ATTEMPTS || '1', 10);
const OPENAI_IMAGE_RETRY_ATTEMPTS = Number.parseInt(process.env.OPENAI_IMAGE_RETRY_ATTEMPTS || '1', 10);
const OPENAI_REQUEST_TIMEOUT_MS = Number.parseInt(process.env.OPENAI_REQUEST_TIMEOUT_MS || '90000', 10);
const PEXELS_API_KEY = readEnv('PEXELS_API_KEY', 'PEXELS_KEY');
const DATABASE_URL = normalizeDatabaseUrlForPool(readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL'));
const SUPABASE_URL = readEnv('SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const EDITORIAL_MAX_ATTEMPTS = Number.parseInt(process.env.EDITORIAL_MAX_ATTEMPTS || '5', 10);
const EDITORIAL_ATTEMPT_BATCH_SIZE = Number.parseInt(process.env.EDITORIAL_ATTEMPT_BATCH_SIZE || '5', 10);
const DB_QUERY_RETRY_ATTEMPTS = Number.parseInt(process.env.DB_QUERY_RETRY_ATTEMPTS || '5', 10);
const RECENT_NEWS_WINDOW_MINUTES = Number.parseInt(process.env.RECENT_NEWS_WINDOW_MINUTES || '60', 10);
const RECENT_NEWS_FALLBACK_WINDOW_MINUTES = Number.parseInt(process.env.RECENT_NEWS_FALLBACK_WINDOW_MINUTES || '2880', 10);
const EDITORIAL_SOURCE_DATE_TIME_ZONE = readEnv('EDITORIAL_SOURCE_DATE_TIME_ZONE') || 'Europe/Madrid';
const EDITORIAL_AI_TRIAGE_MAX_ITEMS = Number.parseInt(process.env.EDITORIAL_AI_TRIAGE_MAX_ITEMS || '24', 10);
const EDITORIAL_AI_TRIAGE_MIN_SCORE = Number.parseInt(process.env.EDITORIAL_AI_TRIAGE_MIN_SCORE || '50', 10);
const EDITORIAL_MIN_ARTICLE_WORDS = Number.parseInt(process.env.EDITORIAL_MIN_ARTICLE_WORDS || '500', 10);
const EDITORIAL_TARGET_ARTICLE_WORDS = Number.parseInt(process.env.EDITORIAL_TARGET_ARTICLE_WORDS || '650', 10);
const EDITORIAL_MAX_CONTENT_BLOCKS = Number.parseInt(process.env.EDITORIAL_MAX_CONTENT_BLOCKS || '30', 10);
const PORTAL_TOPIC_DEDUP_LOOKBACK_DAYS = Number.parseInt(process.env.PORTAL_TOPIC_DEDUP_LOOKBACK_DAYS || '90', 10);
const PORTAL_TOPIC_DEDUP_LIMIT = Number.parseInt(process.env.PORTAL_TOPIC_DEDUP_LIMIT || '250', 10);
const EDITORIAL_AI_TRIAGE_DISABLED = process.env.EDITORIAL_AI_TRIAGE_DISABLED === '1';
const EDITORIAL_AI_SEARCH_DISABLED = process.env.EDITORIAL_AI_SEARCH_DISABLED === '1';
const MANUAL_SUGGESTION_ID = readEnv('MANUAL_SUGGESTION_ID', 'EDITORIAL_SUGGESTION_ID', 'SUGGESTION_ID');
const AUTOMATED_ARRIVAL_BATCH_ONLY = ['1', 'true', 'yes'].includes(
  readEnv('ASNOTICIAS_AUTOMATED_ARRIVAL_BATCH_ONLY').toLowerCase(),
);
const { Pool } = pg;
const GENERATED_ARTICLE_MANIFEST = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal', 'latest-generated-post.json');
const PORTAL_ORIGIN = (process.env.PORTAL_PUBLIC_URL || 'https://asnoticias.es').replace(/\/+$/, '');
const COVER_TARGET_WIDTH = 1024;
const COVER_TARGET_HEIGHT = 576;
const COVER_TARGET_RATIO = COVER_TARGET_WIDTH / COVER_TARGET_HEIGHT;
const EDITORIAL_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36 ASNoticias/1.0';
let activeRecentNewsWindowMinutes = Number.isFinite(RECENT_NEWS_WINDOW_MINUTES) && RECENT_NEWS_WINDOW_MINUTES > 0
  ? RECENT_NEWS_WINDOW_MINUTES
  : 60;

const SOURCE_TIER_SCORE = {
  official_government: 46,
  local_priority: 40,
  regional_priority: 36,
  national_priority: 30,
  european_priority: 28,
  regional_media: 22,
  official_social: 18,
  google_news: 10,
  ai_web_search: 14,
  global_media: 6,
  executive_business: 12,
  business_brand: 10,
  brand_marketing: 6,
  creative_market: 0,
  agency_trade: -8,
};

const CORE_PUEBLOS = new Set([
  'Abarán',
  'Blanca',
  'Cieza',
  'Ricote',
  'Ojós',
  'Ulea',
  'Villanueva del Río Segura',
  'Ceutí',
  'Lorquí',
  'Molina de Segura',
  'Alguazas',
  'Las Torres de Cotillas',
]);

const BROAD_TERRITORIES = new Set(['Europa', 'España', 'Región de Murcia', 'Murcia', 'Murcia ciudad', 'Interés general']);
const REGION_DE_MURCIA_NON_COVERED_PATTERN = /\b(?:cartagena|lorca|yecla|jumilla|aguilas|[aá]guilas|alcantarilla|mazarr[oó]n|san\s+javier|san\s+pedro\s+del\s+pinatar|los\s+alc[aá]zares|torre\s+pacheco|fuente\s+[aá]lamo|totana|alhama\s+de\s+murcia|caravaca\s+de\s+la\s+cruz|ceheg[ií]n|bullas|mula|pliego|albudeite|campos\s+del\s+r[ií]o|calasparra|moratalla|fortuna|abanilla|santomera|beniel|sanomera|ben[ií]zar|otos|[aá]guilas|puerto\s+lumbreras|la\s+uni[oó]n|cabo\s+de\s+palos|mar\s+menor|la\s+manga)\b/i;
const OUT_OF_COVERAGE_LOCAL_LOW_IMPACT_PATTERN = /\b(?:obra|obras|carretera|drenaje|desbordamiento|cuneta|asfalto|piscina|pabell[oó]n|plaza|calle|acera|alumbrado|colegio|mercado|fiestas?|cartelera|programaci[oó]n|recinto|camino|pedan[ií]a|barrio|jard[ií]n|parque|apertura|reparaci[oó]n|mejora|mejoras|refuerza|renueva|acondiciona)\b/i;
const EDUCATION_DATA_PUBLIC_INTEREST_PATTERN = /\b(?:pisa|informe\s+pisa|lomloe|evaluaci[oó]n\s+educativa|resultados?\s+educativos?|rendimiento\s+escolar|competencia\s+(?:lectora|matem[aá]tica|cient[ií]fica)|alumnado|alumn(?:o|a|os|as)|estudiantes?|profesorado|docentes?|sistema\s+educativo|centros?\s+educativos?|educaci[oó]n|ense[ñn]anza|absentismo|formaci[oó]n|universidad|universidades|colegios?|institutos?)\b/i;
const REPORT_DATA_PUBLIC_INTEREST_PATTERN = /\b(?:informe|estudio|encuesta|ranking|bar[oó]metro|observatorio|estad[ií]stica|estad[ií]sticas|datos?|resultados?|evaluaci[oó]n|evaluaciones|tasa|tasas|media\s+nacional|media\s+regional|por\s+debajo\s+de\s+la\s+media|por\s+encima\s+de\s+la\s+media)\b/i;
const BROAD_PUBLIC_INTEREST_PATTERN = /\b(?:regi[oó]n de murcia|carm|asamblea regional|gobierno regional|112|guardia civil|polic[ií]a nacional|alerta|emergencia|incendio forestal|dana|terremoto|inundaci[oó]n|ola de calor|temporal|sanidad regional|hospital regional|educaci[oó]n regional|transporte regional|ayudas regionales|subvenciones regionales|empleo regional|turismo regional|migraci[oó]n|costa|litoral|espa[ñn]a|europa|pisa|lomloe|informe\s+pisa)\b/i;
const BROAD_TERRITORY_HARD_RELEVANCE_PATTERN = /\b(?:regi[oó]n de murcia|carm|asamblea regional|gobierno regional|112|guardia civil|polic[ií]a nacional|alerta|emergencia|incendio forestal|dana|terremoto|inundaci[oó]n|ola de calor|temporal|aviso amarillo|aviso naranja|aviso rojo|sanidad|hospital|educaci[oó]n|colegio|instituto|universidad|pisa|lomloe|informe\s+pisa|resultados?\s+educativos?|evaluaci[oó]n\s+educativa|transporte|carretera|ayudas|subvenciones|empleo|turismo regional|migraci[oó]n|costa|litoral|seguridad|protecci[oó]n civil|boe|gobierno de espa[ñn]a|estado de alarma|impuesto|vivienda|agua|sequ[ií]a|agricultura|movilidad|tren|autob[uú]s)\b/i;
const CEUTA_PATTERN = /\bceuta\b|\bceut[ií]es\b/i;
const COVERED_CEUTI_PATTERN = /\b(?:ayuntamiento de ceut[ií]|ceut[ií]\s*,?\s*(?:murcia|regi[oó]n de murcia)|ceutimurcia|prensaytoceuti|ceuti\.es|murcia\.com\/ceuti)\b/i;
const COVERED_PORTAL_TERRITORY_PATTERN = /\b(?:archena|abar[aá]n|blanca\s+(?:murcia|regi[oó]n de murcia)|cieza|ricote|oj[oó]s|ulea|villanueva del r[ií]o segura|villanueva del segura|lorqu[ií]|molina de segura|alguazas|las torres de cotillas)\b/i;

function territoryPriority(territory) {
  if (territory === 'Archena') return 140;
  if (CORE_PUEBLOS.has(territory)) return 110;
  if (territory === 'Murcia' || territory === 'Murcia ciudad') return 58;
  if (territory === 'Región de Murcia') return 52;
  if (territory === 'España') return 34;
  if (territory === 'Europa') return 28;
  return 0;
}

const SOURCES = [
  ['Ayuntamiento de Archena', 'https://www.archena.es/', 'official_government'],
  ['Facebook oficial Ayuntamiento de Archena', 'https://www.facebook.com/archena.es/', 'official_social'],
  ['Instagram oficial Ayuntamiento de Archena', 'https://www.instagram.com/ayuntamientodearchena/', 'official_social'],
  ['X oficial Ayuntamiento de Archena', 'https://x.com/AytoArchena', 'official_social'],
  ['SensaCine Cine de Verano de Archena', 'https://www.sensacine.com/cines/cine/E0962/', 'local_priority'],
  ['Cine de Verano Archena', 'https://www.facebook.com/cinearoca/', 'local_priority'],
  ['Facebook Cine de Verano Archena', 'https://www.facebook.com/groups/2532634160315816/', 'official_social'],
  ['Google News Cine de Verano Archena hoy', 'https://news.google.com/rss/search?q=%22Cine%20de%20Verano%20Archena%22%20OR%20%22Cine%20Aroca%22%20OR%20%22cinearoca%22%20when%3A1d&hl=es&gl=ES&ceid=ES:es', 'google_news'],
  ['112 Región de Murcia', 'https://www.112rmurcia.es/', 'official_government'],
  ['Comunidad Autónoma Región de Murcia', 'https://www.carm.es/', 'official_government'],
  ['Murcia.com Archena', 'https://www.murcia.com/archena/', 'local_priority'],
  ['Murcia.com Región', 'https://www.murcia.com/region/', 'regional_media'],
  ['Murcia.com Murcia', 'https://www.murcia.com/murcia/', 'regional_media'],
  ['Murcia.com Cieza', 'https://www.murcia.com/cieza/', 'local_priority'],
  ['Murcia.com Blanca', 'https://www.murcia.com/blanca/', 'local_priority'],
  ['Murcia.com Abarán', 'https://www.murcia.com/abaran/', 'local_priority'],
  ['Murcia.com Molina de Segura', 'https://www.murcia.com/molinadesegura/', 'local_priority'],
  ['Murcia.com Ceutí', 'https://www.murcia.com/ceuti/', 'local_priority'],
  ['Murcia.com Alguazas', 'https://www.murcia.com/alguazas/', 'local_priority'],
  ['Murcia.com Lorquí', 'https://www.murcia.com/lorqui/', 'local_priority'],
  ['Murcia.com Las Torres de Cotillas', 'https://www.murcia.com/lastorresdecotillas/', 'local_priority'],
  ['Onda Regional últimas noticias', 'https://www.orm.es/ultimas-noticias/', 'regional_media'],
  ['Onda Regional informativos', 'https://www.orm.es/informativos/', 'regional_media'],
  ['Onda Regional deportes', 'https://www.orm.es/deportes/', 'regional_media'],
  ['La 7 Región de Murcia', 'https://www.la7tv.es/', 'regional_media'],
  ['La Opinión de Murcia Archena', 'https://www.laopiniondemurcia.es/tags/archena/', 'local_priority'],
  ['La Opinión de Murcia', 'https://www.laopiniondemurcia.es/murcia/', 'regional_media'],
  ['La Verdad Archena', 'https://www.laverdad.es/murcia/archena/', 'local_priority'],
  ['La Verdad Región de Murcia', 'https://www.laverdad.es/murcia/', 'regional_media'],
  ['Cadena SER Murcia', 'https://cadenaser.com/murcia/', 'regional_media'],
  ['COPE Murcia', 'https://www.cope.es/emisoras/region-de-murcia/murcia-provincia/murcia', 'regional_media'],
  ['Onda Cero Murcia', 'https://www.ondacero.es/emisoras/murcia/murcia/', 'regional_media'],
  ['Europa Press Murcia', 'https://www.europapress.es/murcia/', 'regional_media'],
  ['MurciaEconomía', 'https://murciaeconomia.com/', 'regional_media'],
  ['RTVE Región de Murcia', 'https://www.rtve.es/temas/region-de-murcia/1467/', 'regional_media'],
  ['RTVE últimas noticias', 'https://www.rtve.es/noticias/ultimas-noticias/', 'national_priority'],
  ['El País España', 'https://elpais.com/espana/', 'national_priority'],
  ['El Mundo España', 'https://www.elmundo.es/espana.html', 'national_priority'],
  ['ABC España', 'https://www.abc.es/espana/', 'national_priority'],
  ['20 Minutos España', 'https://www.20minutos.es/', 'national_priority'],
  ['elDiario.es España', 'https://www.eldiario.es/', 'national_priority'],
  ['EFE España', 'https://efe.com/espana/', 'national_priority'],
  ['Europa Press España', 'https://www.europapress.es/nacional/', 'national_priority'],
  ['Euronews en español', 'https://es.euronews.com/', 'european_priority'],
  ['BBC Mundo', 'https://www.bbc.com/mundo', 'global_media'],
  ['France 24 Español', 'https://www.france24.com/es/', 'global_media'],
  ['DW Español', 'https://www.dw.com/es/', 'global_media'],
  ['Comisión Europea', 'https://ec.europa.eu/commission/presscorner/home/es', 'official_government'],
  ['Consejo Europeo', 'https://www.consilium.europa.eu/es/press/press-releases/', 'official_government'],
  ['Eurostat', 'https://ec.europa.eu/eurostat/web/products-eurostat-news', 'official_government'],
  ['Ayuntamiento de Ricote', 'https://www.ricote.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Ricote', 'https://www.instagram.com/ayuntamientodericote/', 'official_social'],
  ['Ayuntamiento de Villanueva del Río Segura', 'https://www.villanuevadelsegura.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Villanueva del Río Segura', 'https://www.instagram.com/ayuntamientovillanuevadelrio/', 'official_social'],
  ['Ayuntamiento de Ojós', 'https://www.ojos.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Ojós', 'https://www.instagram.com/ayuntamiento_oxox/', 'official_social'],
  ['Ayuntamiento de Ulea', 'https://www.ulea.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Ulea', 'https://www.instagram.com/ayuntamiento_ulea/', 'official_social'],
  ['Ayuntamiento de Blanca', 'https://www.blanca.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Blanca', 'https://www.instagram.com/ayuntamientodeblanca/', 'official_social'],
  ['X oficial Ayuntamiento de Blanca', 'https://x.com/ayto_blanca', 'official_social'],
  ['Ayuntamiento de Abarán', 'https://abaran.es/', 'official_government'],
  ['Facebook oficial Ayuntamiento de Abarán', 'https://www.facebook.com/aytoabaran/', 'official_social'],
  ['Instagram oficial Ayuntamiento de Abarán', 'https://www.instagram.com/ayto.abaran/', 'official_social'],
  ['X oficial Ayuntamiento de Abarán', 'https://x.com/aytoAbaran', 'official_social'],
  ['Ayuntamiento de Cieza', 'https://www.cieza.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Cieza', 'https://www.instagram.com/aytodecieza/', 'official_social'],
  ['Ayuntamiento de Ceutí', 'https://www.ceuti.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Ceutí', 'https://www.instagram.com/ceutimurcia/', 'official_social'],
  ['Facebook oficial Ayuntamiento de Ceutí', 'https://www.facebook.com/prensaytoceuti/', 'official_social'],
  ['YouTube oficial Ayuntamiento de Ceutí', 'https://www.youtube.com/@ayuntamientodeceuti8621/streams', 'official_social'],
  ['Ayuntamiento de Alguazas', 'https://www.alguazas.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Alguazas', 'https://www.instagram.com/ayuntamientodealguazas/', 'official_social'],
  ['Facebook oficial Ayuntamiento de Alguazas', 'https://www.facebook.com/ayuntamientoalguazas/', 'official_social'],
  ['YouTube oficial Ayuntamiento de Alguazas', 'https://www.youtube.com/@ayuntamientoalguazas7195', 'official_social'],
  ['Ayuntamiento de Lorquí', 'https://www.lorqui.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Lorquí', 'https://www.instagram.com/ayto.lorqui/', 'official_social'],
  ['X oficial Ayuntamiento de Lorquí', 'https://x.com/AytoLorqui', 'official_social'],
  ['Ayuntamiento de Molina de Segura', 'https://www.molinadesegura.es/', 'official_government'],
  ['Facebook oficial Ayuntamiento de Molina de Segura', 'https://www.facebook.com/AytoMolinaSegura', 'official_social'],
  ['Instagram oficial Ayuntamiento de Molina de Segura', 'https://www.instagram.com/aytomolina/', 'official_social'],
  ['X oficial Ayuntamiento de Molina de Segura', 'https://x.com/AytMolinaSegura', 'official_social'],
  ['Ayuntamiento de Las Torres de Cotillas', 'https://www.lastorresdecotillas.es/', 'official_government'],
  ['Instagram oficial Ayuntamiento de Las Torres de Cotillas', 'https://www.instagram.com/aytolastorresdecotillas/', 'official_social'],
  ['Ayuntamiento de Murcia', 'https://www.murcia.es/', 'official_government'],
  ['Facebook oficial Ayuntamiento de Murcia', 'https://www.facebook.com/AyuntamientoDeMurcia', 'official_social'],
  ['Instagram oficial Ayuntamiento de Murcia', 'https://www.instagram.com/ayuntamientodemurcia', 'official_social'],
  ['X oficial Ayuntamiento de Murcia', 'https://x.com/aytomurcia', 'official_social'],
];

function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110) || 'noticia';
}

const STOP_WORDS = new Set([
  'sobre',
  'para',
  'como',
  'mais',
  'menos',
  'marca',
  'marcas',
  'visual',
  'plataforma',
  'plataformas',
  'marketing',
  'branding',
  'design',
  'conteudo',
  'conteúdo',
  'campanha',
  'campanhas',
  'novo',
  'nova',
  'revela',
  'reforca',
  'reforça',
  'amplia',
  'pressiona',
  'disputa',
  'noticia',
  'noticias',
  'murcia',
  'region',
  'región',
  'ayuntamiento',
  'municipio',
  'municipal',
  'publica',
  'publicado',
  'fuente',
  'segun',
  'según',
  'apertura',
  'programacion',
  'programación',
  'temporada',
  'mejora',
  'mejoras',
  'refuerza',
  'informa',
  'informacion',
  'información',
]);

const KNOWN_SUBJECTS = [
  'instagram',
  'google',
  'waymo',
  'kantar',
  'coca-cola',
  'coca cola',
  'openai',
  'chatgpt',
  'meta',
  'tiktok',
  'youtube',
  'linkedin',
  'adobe',
  'canva',
  'figma',
  'ray-ban',
  'ray ban',
  'netflix',
  'spotify',
  'nike',
  'adidas',
  'apple',
  'microsoft',
  'amazon',
  'amazon ads',
  'shopify',
  'salesforce',
  'oracle',
  'sap',
  'nvidia',
  'intel',
  'samsung',
  'sony',
  'disney',
  'warner',
  'paramount',
  'globo',
  'globoplay',
  'mercado livre',
  'meli',
  'magalu',
  'nubank',
  'itau',
  'itaú',
  'bradesco',
  'santander',
  'banco do brasil',
  'pix',
  'ifood',
  'rappi',
  'uber',
  'airbnb',
  'shein',
  'temu',
  'shopee',
  'aliexpress',
  'walmart',
  'target',
  'costco',
  'carrefour',
  'assai',
  'assaí',
  'pao de acucar',
  'pão de açúcar',
  'natura',
  'avon',
  'boticario',
  'o boticário',
  'ambev',
  'heineken',
  'nestle',
  'nestlé',
  'unilever',
  'p&g',
  'procter',
  'loreal',
  "l'oreal",
  'mcdonalds',
  "mcdonald's",
  'burger king',
  'starbucks',
  'kfc',
  'pepsico',
  'pepsi',
  'lego',
  'zara',
  'h&m',
  'louis vuitton',
  'lvmh',
  'prada',
  'gucci',
  'byd',
  'tesla',
  'toyota',
  'volkswagen',
  'gm',
  'ford',
  'volvo',
  'cannes lions',
  'd&ad',
  'super bowl',
];

const AGENCY_SUBJECTS = new Set([
  'david',
  'galeria',
  'africa',
  'africa-creative',
  'almapbbdo',
  'almap',
  'bbdo',
  'ogilvy',
  'dentsu',
  'publicis',
  'wmccann',
  'mccann',
  'havas',
  'lew-lara',
  'lewlara',
  'grey',
  'tbwa',
  'betc',
  'fcb',
  'gut',
  'artplan',
  'suno',
  'ampfy',
  'sunsetddb',
  'wieden-kennedy',
  'w-k',
  'wk',
  'akqa',
  'r-ga',
  'rga',
  'droga5',
  'mother',
  '72andsunny',
  '72-and-sunny',
  'bbh',
  'saatchi',
  'leo-burnett',
  'burnett',
  'jwt',
  'vmly-r',
  'vml',
  'yr',
  'ddb',
]);

const NON_ENTERPRISE_SUBJECTS = new Set([
  'cannes-lions',
  'd&ad',
  'super-bowl',
]);

const ENTITY_STOP_WORDS = new Set([
  'portal',
  'formi',
  'redacao',
  'redação',
  'brasil',
  'brazil',
  'latam',
  'america',
  'américa',
  'latina',
  'latin',
  'global',
  'grupo',
  'company',
  'nacional',
  'marketing',
  'branding',
  'design',
  'experience',
  'creative',
  'review',
  'week',
  'campaign',
  'adweek',
  'digiday',
  'brandingmag',
  'brand',
  'new',
  'the',
  'drum',
  'bulb',
  'marca',
  'marcas',
  'empresa',
  'empresas',
  'novo',
  'nova',
  'quando',
  'como',
  'para',
  'uma',
  'dos',
  'das',
  'com',
  'sem',
  'murcia',
  'region',
  'región',
  'archena',
  'noticias',
  'noticia',
  'fuente',
  'consultada',
  'ayuntamiento',
  'municipio',
  'municipal',
]);

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getContentTokens(value) {
  return normalizeText(value)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 4 && !STOP_WORDS.has(word));
}

const SOURCE_MATCH_GENERIC_TOKENS = new Set([
  'actualidad',
  'agenda',
  'abaran',
  'archena',
  'blanca',
  'cultura',
  'cieza',
  'cotillas',
  'espana',
  'evento',
  'eventos',
  'festival',
  'fiesta',
  'fiestas',
  'general',
  'interes',
  'lorqui',
  'local',
  'localidad',
  'molina',
  'murcia',
  'musica',
  'musical',
  'noticias',
  'patronal',
  'patronales',
  'region',
  'regional',
  'ricote',
  'segura',
  'septiembre',
  'servicio',
  'servicios',
  'torres',
  'vecinos',
  'vega',
  'villanueva',
]);

function getSpecificContentTokens(value) {
  return [...new Set(getContentTokens(value)
    .filter((token) => (token.length >= 6 || /\d/.test(token)) && !SOURCE_MATCH_GENERIC_TOKENS.has(token)))];
}

function getDirectSourceMatchTokens(value) {
  return getSpecificContentTokens(value)
    .filter((token) => !/^\d{4}$/.test(token))
    .filter((token) => !/^(noche|manana|tarde|viernes|sabado|domingo|lunes|martes|miercoles|jueves|fecha|programa|programacion)$/.test(token));
}

const CINEMA_TOPIC_GENERIC_TOKENS = new Set([
  'cine',
  'verano',
  'archena',
  'cinearoca',
  'aroca',
  'cartelera',
  'pelicula',
  'peliculas',
  'film',
  'largometraje',
  'proyecta',
  'programa',
  'programada',
  'programado',
  'figura',
  'llega',
  'sesion',
  'pase',
  'tiene',
  'prevista',
  'previsto',
  'preve',
  'prevé',
  'proyeccion',
  'proyección',
  'segun',
  'según',
  'publicada',
  'publicado',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
  'lunes',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'este',
  'esta',
  'para',
  'las',
  'los',
  'una',
  'uno',
  'del',
]);

function normalizeTopicEventText(value) {
  return normalizeText(value)
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b\d{1,2}[:/.-]\d{1,2}(?:[:/.-]\d{2,4})?\b/g, ' ')
    .replace(/\b20\d{2}\b/g, ' ')
    .replace(/[^a-z0-9ñ\s=&_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCinemaMovieKey(value) {
  const raw = String(value || '');
  const urlMovie = raw.match(/[?&#]movie=([a-z0-9-]+)/i)?.[1];
  if (urlMovie && !/cartelera|empty|placeholder/i.test(urlMovie)) {
    return urlMovie.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  }

  const text = normalizeTopicEventText(raw);
  if (!/\bcine\b/.test(text) || !/\bverano\b/.test(text) || !/\barchena\b/.test(text)) return '';

  const tokens = text
    .split(/\s+/)
    .map((token) => token.replace(/^-+|-+$/g, ''))
    .filter((token) => token.length >= 3)
    .filter((token) => !STOP_WORDS.has(token))
    .filter((token) => !CINEMA_TOPIC_GENERIC_TOKENS.has(token))
    .filter((token) => !/^\d+$/.test(token))
    .filter((token, index, list) => list.indexOf(token) === index)
    .slice(0, 6);

  return tokens.join('-').replace(/^-+|-+$/g, '').slice(0, 80);
}

function planNamesFromText(value) {
  const normalized = normalizeTopicEventText(value);
  const names = new Set();
  for (const match of normalized.matchAll(/\bplan\s+([a-z0-9]{4,}(?:\s+[a-z0-9]{3,}){0,2})\b/g)) {
    const name = match[1]
      .replace(/\b(de|del|la|el|los|las|para|por|con|contra|en)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (name.length >= 4) names.add(`plan-${name.replace(/\s+/g, '-')}`);
  }
  if (/\bclimatiza\b/.test(normalized)) names.add('plan-climatiza');
  return [...names];
}

function hasRoutineSchoolFundingTopic(value) {
  const normalized = normalizeTopicEventText(value);
  return /\b(plan|ayuda|ayudas|subvencion|subvenciones|financia|financiar|financiacion|fondos|millones|presupuesto)\b/.test(normalized)
    && /\b(colegio|colegios|instituto|institutos|centro educativo|centros educativos|educacion|escolar)\b/.test(normalized)
    && /\b(calor|climatiza|climatizacion|climatizar|climatico|climatica|temperatura|obra|obras|mejora|mejoras)\b/.test(normalized);
}

function hasMaterialUpdateSignal(value) {
  const normalized = normalizeTopicEventText(value);
  return /\b(actualiza|actualizacion|amplia|ampliacion|nueva fase|segunda fase|tercera fase|resolucion definitiva|lista definitiva|beneficiarios|adjudica|adjudicacion|plazo nuevo|abre plazo|cierra plazo|modifica|cambia|cambio confirmado|nuevos datos|dato nuevo|programa definitivo|horarios definitivos|fecha definitiva|se acerca|arranca|comienza|empieza|este fin de semana|manana|hoy|ultimos dias|ultima llamada|plazo final|inscripciones abiertas|ultima hora)\b/.test(normalized);
}

function hasUpdateAllowance(candidateText, existingText) {
  if (!hasMaterialUpdateSignal(candidateText)) return false;
  const candidateTokens = new Set(getTopicDedupTokens(candidateText));
  const existingTokens = new Set(getTopicDedupTokens(existingText));
  const updateTokens = new Set([
    'actualiza',
    'actualizacion',
    'amplia',
    'ampliacion',
    'beneficiarios',
    'adjudica',
    'adjudicacion',
    'definitiva',
    'definitivo',
    'horarios',
    'fecha',
    'acerca',
    'arranca',
    'comienza',
    'empieza',
    'manana',
    'ultimos',
    'plazo',
    'inscripciones',
  ]);
  const newSpecificTokens = [...candidateTokens]
    .filter((token) => !existingTokens.has(token))
    .filter((token) => !updateTokens.has(token));
  return newSpecificTokens.length >= 2 || /programa definitivo|horarios definitivos|fecha definitiva|se acerca|arranca|comienza|empieza|este fin de semana|manana|hoy|ultimos dias|ultima llamada|plazo final|inscripciones abiertas/i.test(candidateText);
}

function topicEventKey(value) {
  const movieKey = extractCinemaMovieKey(value);
  if (movieKey) return `archena-cine-verano-${movieKey}`;
  if (hasRoutineSchoolFundingTopic(value)) {
    const plan = planNamesFromText(value)[0];
    if (plan) return `public-school-funding-${plan}`;
  }
  return '';
}

function getDirectSubjectTokenGroups(value) {
  return extractNamedSubjects(value)
    .map((subject) => subject
      .split('-')
      .filter((token) => token.length >= 4)
      .filter((token) => !SOURCE_MATCH_GENERIC_TOKENS.has(token))
      .filter((token) => !/^\d+$/.test(token)))
    .filter((tokens) => tokens.length >= 2);
}

function sourceSharesDirectSubject(articleText, sourceTokens) {
  return getDirectSubjectTokenGroups(articleText).some((tokens) => {
    const shared = tokens.filter((token) => sourceTokens.has(token));
    return shared.length >= Math.min(2, tokens.length);
  });
}

function extractNamedSubjects(value) {
  const normalized = normalizeText(value);
  const subjects = KNOWN_SUBJECTS.filter((subject) => normalized.includes(subject));
  const properNouns = String(value || '').match(/\b(?:[A-ZÀ-Ý][\wÀ-ÿ&.-]{2,}|[A-Z0-9&.-]{2,})(?:\s+(?:[A-ZÀ-Ý][\wÀ-ÿ&.-]{2,}|[A-Z0-9&.-]{2,})){0,3}\b/g) || [];
  for (const noun of properNouns) {
    const clean = normalizeText(noun)
      .replace(/[^a-z0-9&\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean || clean.length < 3) continue;
    const words = clean.split(/\s+/).filter((word) => !ENTITY_STOP_WORDS.has(word));
    if (!words.length) continue;
    const normalizedSubject = words.join('-');
    if (AGENCY_SUBJECTS.has(normalizedSubject)) continue;
    subjects.push(normalizedSubject);
  }
  return [...new Set(subjects.map((subject) => subject.replace(/\s+/g, '-')))];
}

const STRATEGIC_AUDIENCE_SIGNALS = [
  { pattern: /\b(ceo|cmo|chief marketing officer|diretor(?:a)? de marketing|vp de marketing|lideran[cç]a|lideres|líderes|executivo(?:s)?|executiva(?:s)?)\b/i, points: 30 },
  { pattern: /\b(receita|faturamento|lucro|margem|ebitda|resultado(?:s)?|venda(?:s)?|market share|participa[cç][aã]o de mercado|crescimento|expans[aã]o|turnaround|escala|rentabilidade)\b/i, points: 28 },
  { pattern: /\b(neg[oó]cio(?:s)?|empresa(?:s)?|companhia(?:s)?|categoria(?:s)?|setor|mercado|opera[cç][aã]o|unidade de neg[oó]cio|modelo de neg[oó]cio)\b/i, points: 22 },
  { pattern: /\b(varejo|retail|consumo|consumer|cliente(?:s)?|consumidor(?:es)?|loyalty|fidelidade|crm|retail media|e-?commerce|marketplace|omnichannel|loja(?:s)?|shopping)\b/i, points: 22 },
  { pattern: /\b(produto(?:s)?|servi[cç]o(?:s)?|plataforma(?:s)?|app|aplicativo|assinatura|pricing|pre[cç]o(?:s)?|embalagem|packaging|interface|experi[eê]ncia do cliente|cx)\b/i, points: 20 },
  { pattern: /\b(marca(?:s)?|brand(?:s)?|branding|reposicionamento|posicionamento|identidade|rebrand|redesign|brand refresh|brand strategy|arquitetura de marca|reputa[cç][aã]o)\b/i, points: 18 },
  { pattern: /\b(dado(?:s)?|pesquisa|relat[oó]rio|estudo|ranking|insight(?:s)?|tend[eê]ncia(?:s)?|kantar|nielsen|gartner|forrester|ipsos|datafolha|mckinsey|bain|bcg)\b/i, points: 18 },
  { pattern: /\b(intelig[eê]ncia artificial| IA\b| AI\b|automa[cç][aã]o|martech|adtech|dados first-party|privacidade|cookie(?:s)?|creator economy|social commerce|streaming|m[ií]dia digital)\b/i, points: 16 },
  { pattern: /\b(aquisi[cç][aã]o|fus[aã]o|m&a|parceria estrat[eé]gica|joint venture|investimento|capta[cç][aã]o|spin-?off|reestrutura[cç][aã]o)\b/i, points: 16 },
];

const ENTERPRISE_ACTION_SIGNALS = /\b(lan[cç]a|lan[cç]amento|estreia|apresenta|anuncia|revela|testa|muda|altera|expande|abre|fecha|remove|atualiza|transforma|integra|vende|compra|adota|investe|cria|renova)\b/i;

const AGENCY_TRADE_SIGNALS = [
  { pattern: /\b(ag[eê]ncia|agency|holding criativa|rede criativa|shop criativo)\b/i, points: 26 },
  { pattern: /\b(cco|ccos|chief creative officer|diretor(?:a)?(?: executivo(?:a)?)? de cria[cç][aã]o|head de cria[cç][aã]o|comando criativo|lideran[cç]a criativa)\b/i, points: 34 },
  { pattern: /\b(cria[cç][aã]o|criativo(?:s)?|criativa(?:s)?|redator(?:a)?|diretor(?:a)? de arte|planner|planejamento|atendimento|conta publicit[aá]ria|conquista conta)\b/i, points: 18 },
  { pattern: /\b(produtora|filme publicit[aá]rio|comercial|case|portf[oó]lio|campanha assinada|assina campanha|pe[cç]a publicit[aá]ria)\b/i, points: 16 },
  { pattern: /\b(j[úu]ri|jurado(?:s)?|festival|pr[eê]mio(?:s)?|awards?|cannes lions|d&ad|effie|clio|one show)\b/i, points: 14 },
  { pattern: /\b(contrata|nomeia|chega(?:m)?|promove|refor[cç]a|muda comando|novo comando|lideran[cç]a executiva)\b/i, points: 18 },
];

function scoreSourceTier(sourceTier) {
  return SOURCE_TIER_SCORE[sourceTier] || 0;
}

function scorePatternList(text, patterns) {
  return patterns.reduce((total, signal) => total + (signal.pattern.test(text) ? signal.points : 0), 0);
}

function hasKnownEnterpriseSubject(text) {
  const normalized = normalizeText(text);
  return KNOWN_SUBJECTS
    .filter((subject) => !AGENCY_SUBJECTS.has(subject.replace(/\s+/g, '-')))
    .filter((subject) => !NON_ENTERPRISE_SUBJECTS.has(subject.replace(/\s+/g, '-')))
    .some((subject) => normalized.includes(normalizeText(subject)));
}

function hasNamedNonAgencySubject(text) {
  return extractNamedSubjects(text).some((subject) => (
    !AGENCY_SUBJECTS.has(subject)
    && !NON_ENTERPRISE_SUBJECTS.has(subject)
  ));
}

function scoreStrategicAudienceRelevance(text) {
  let score = scorePatternList(text, STRATEGIC_AUDIENCE_SIGNALS);
  if (hasKnownEnterpriseSubject(text) && ENTERPRISE_ACTION_SIGNALS.test(text)) score += 22;
  if (hasKnownEnterpriseSubject(text) && /\b(campanha|ativa[cç][aã]o|publicidade|propaganda|conte[uú]do|creator|influenciador(?:es)?)\b/i.test(text)) score += 12;
  if (hasNamedNonAgencySubject(text) && ENTERPRISE_ACTION_SIGNALS.test(text) && /\b(marca(?:s)?|brand(?:s)?|produto(?:s)?|servi[cç]o(?:s)?|plataforma(?:s)?|empresa(?:s)?|neg[oó]cio(?:s)?|varejo|consumo|cliente(?:s)?|loja(?:s)?|app|campanha|tecnologia|IA\b|AI\b)\b/i.test(text)) score += 14;
  return score;
}

function scoreAgencyTradeRelevance(text) {
  let score = scorePatternList(text, AGENCY_TRADE_SIGNALS);
  const normalizedSubjects = extractNamedSubjects(text);
  if (normalizedSubjects.some((subject) => AGENCY_SUBJECTS.has(subject))) score += 18;
  return score;
}

function isAgencyOnlyTopic(text) {
  const strategicScore = scoreStrategicAudienceRelevance(text);
  const agencyScore = scoreAgencyTradeRelevance(text);
  if (agencyScore < 30) return false;
  return strategicScore < 34;
}

function hasStrategicPortalRelevance(text) {
  const normalized = normalizeText(text);
  if (isOutOfCoverageLocalTopic({ title: text })) return false;
  const territory = inferItemTerritory({ title: text, description: '', link: '', sourceName: '' });
  const localMatchCount = (normalized.match(/archena|cine de verano archena|cine aroca|cinearoca|valle de ricote|ricote|villanueva del rio segura|ojos|ulea|blanca|abaran|cieza|ceuti|lorqui|alguazas|molina de segura|las torres de cotillas|vega media|region de murcia|segura/g) || []).length;
  const topicMatchCount = (normalized.match(/noticia|actualidad|suceso|aviso|alerta|ayuntamiento|municipal|pleno|obra|trafico|servicio|politica|gobierno|asamblea|alcalde|concejal|deporte|futbol|campeonato|salud|sanidad|comercio|empleo|hosteleria|empresa|fiesta|feria|festival|musica|musical|concierto|actuacion|actuaciones|cartel|programacion|cultura|agenda|evento|turismo|cine|cartelera|pelicula|peliculas|proyeccion|sesion|estreno|toros|taurin|corrida|puerta grande|educacion|colegio|instituto|universidad|alumnado|alumnos|estudiantes|profesores|profesorado|pisa|lomloe|informe|estudio|ranking|datos|resultados|evaluacion|evaluaciones|absentismo|tecnologia|juegos|policia|guardia civil|112/g) || []).length;
  if (territory === 'Archena' || CORE_PUEBLOS.has(territory)) return topicMatchCount >= 1;
  if (BROAD_TERRITORIES.has(territory)) {
    return topicMatchCount >= 1 && BROAD_TERRITORY_HARD_RELEVANCE_PATTERN.test(normalized);
  }
  return localMatchCount >= 1 && topicMatchCount >= 1;
}

function isSimilarTopic(candidateText, existingText) {
  const candidateSubjects = extractNamedSubjects(candidateText);
  const existingSubjects = extractNamedSubjects(existingText);
  if (candidateSubjects.some((subject) => existingSubjects.includes(subject))) {
    const visualTopic = /(logo|logotipo|wordmark|identidade|assinatura|visual|rebrand|redesign|plataforma|plataformas)/i;
    if (visualTopic.test(candidateText) && visualTopic.test(existingText)) return true;
  }

  const candidateTokens = new Set(getContentTokens(candidateText));
  if (candidateTokens.size < 3) return false;
  const existingTokens = new Set(getContentTokens(existingText));
  let overlap = 0;
  for (const token of candidateTokens) {
    if (existingTokens.has(token)) overlap += 1;
  }
  return overlap >= 5 || overlap / Math.max(candidateTokens.size, 1) >= 0.45;
}

function isClearlyDuplicateTopic(candidateText, existingText) {
  const normalizedCandidate = normalizeText(candidateText);
  const normalizedExisting = normalizeText(existingText);
  if (!normalizedCandidate || !normalizedExisting) return false;
  if (normalizedCandidate === normalizedExisting) return true;

  const candidateSubjects = extractNamedSubjects(candidateText);
  const existingSubjects = extractNamedSubjects(existingText);
  const sharedSubjects = candidateSubjects.filter((subject) => existingSubjects.includes(subject));
  const hasSharedSubject = sharedSubjects.length > 0;
  if (sharedSubjects.length >= 2) return true;
  const visualTopic = /(logo|logotipo|wordmark|identidade|assinatura|visual|rebrand|redesign|brand-refresh)/i;
  if (hasSharedSubject && visualTopic.test(candidateText) && visualTopic.test(existingText)) {
    return true;
  }

  const candidateTokens = new Set(getContentTokens(candidateText));
  const existingTokens = new Set(getContentTokens(existingText));
  if (candidateTokens.size < 4 || existingTokens.size < 4) return false;

  let overlap = 0;
  for (const token of candidateTokens) {
    if (existingTokens.has(token)) overlap += 1;
  }

  const smallerSetSize = Math.min(candidateTokens.size, existingTokens.size);
  const overlapRatio = overlap / Math.max(smallerSetSize, 1);
  if (hasSharedSubject) {
    const leadershipTopic = /(ceo|cmo|cco|diretor|diretora|executivo|executiva|fundador|fundadora|lideran[cç]a|presidente|nomeia|contrata|promove|assume|comando)/i;
    if (leadershipTopic.test(candidateText) && leadershipTopic.test(existingText) && overlap >= 3) return true;
    return overlap >= 7 && overlapRatio >= 0.5;
  }

  return overlap >= 12 && overlapRatio >= 0.78;
}

const TOPIC_DEDUP_GENERIC_TOKENS = new Set([
  ...STOP_WORDS,
  ...SOURCE_MATCH_GENERIC_TOKENS,
  'abre',
  'abren',
  'acoge',
  'acogera',
  'activa',
  'anuncia',
  'buscan',
  'continua',
  'gobierno',
  'local',
  'nuevo',
  'nueva',
  'primer',
  'primera',
  'publica',
  'regional',
  'segura',
  'servicio',
]);

const TOPIC_DUPLICATE_ANCHOR_TOKENS = new Set([
  'asamblea',
  'balneario',
  'bienestar',
  'campeonato',
  'certamen',
  'congreso',
  'deportiva',
  'deportivo',
  'encuentro',
  'festival',
  'foro',
  'jornada',
  'jornadas',
  'recuperacion',
  'salud',
  'termales',
  'termalismo',
  'termatalia',
  'tratamientos',
  'turismo',
  'villas',
]);

function getTopicDedupTokens(value) {
  return [...new Set(getSpecificContentTokens(value)
    .map((token) => token.replace(/^-+|-+$/g, ''))
    .filter((token) => token.length >= 5 && !TOPIC_DEDUP_GENERIC_TOKENS.has(token)))];
}

function hasSharedConcreteAnchor(candidateTokens, existingTokens) {
  const existing = new Set(existingTokens);
  return candidateTokens.some((token) => (
    existing.has(token)
    && (/\d/.test(token) || token.length >= 8)
  ));
}

function hasSharedSpecificTopicAnchors(sharedTokens) {
  const anchors = sharedTokens.filter((token) => TOPIC_DUPLICATE_ANCHOR_TOKENS.has(token));
  return anchors.length >= 4 && sharedTokens.some((token) => /\d/.test(token) || token.length >= 9);
}

function isStrongPublishedTopicDuplicate(candidateText, existingText) {
  const normalizedCandidate = normalizeText(candidateText).replace(/\s+/g, ' ').trim();
  const normalizedExisting = normalizeText(existingText).replace(/\s+/g, ' ').trim();
  if (!normalizedCandidate || !normalizedExisting) return false;
  if (normalizedCandidate === normalizedExisting) return true;
  if (hasUpdateAllowance(candidateText, existingText)) return false;

  const candidateEventKey = topicEventKey(candidateText);
  const existingEventKey = topicEventKey(existingText);
  if (candidateEventKey && existingEventKey && candidateEventKey === existingEventKey) return true;

  const candidateTokens = getTopicDedupTokens(candidateText);
  const existingTokens = getTopicDedupTokens(existingText);
  if (candidateTokens.length < 3 || existingTokens.length < 3) return false;

  const existingSet = new Set(existingTokens);
  const sharedTokens = candidateTokens.filter((token) => existingSet.has(token));
  const overlapRatio = sharedTokens.length / Math.max(1, Math.min(candidateTokens.length, existingTokens.length));
  const candidateSubjects = extractNamedSubjects(candidateText)
    .filter((subject) => !/^(archena|murcia|region-de-murcia|ayuntamiento|molina-de-segura|las-torres-de-cotillas|noticias)$/i.test(subject));
  const existingSubjects = extractNamedSubjects(existingText)
    .filter((subject) => !/^(archena|murcia|region-de-murcia|ayuntamiento|molina-de-segura|las-torres-de-cotillas|noticias)$/i.test(subject));
  const sharedSubjects = candidateSubjects.filter((subject) => existingSubjects.includes(subject));

  if (sharedSubjects.length >= 2 && sharedTokens.length >= 3 && overlapRatio >= 0.5) return true;
  if (sharedSubjects.length >= 1 && sharedTokens.length >= 5 && overlapRatio >= 0.62) return true;
  if (sharedTokens.length >= 7 && overlapRatio >= 0.38 && hasSharedSpecificTopicAnchors(sharedTokens)) return true;
  if (sharedTokens.length >= 6 && overlapRatio >= 0.72 && hasSharedConcreteAnchor(candidateTokens, existingTokens)) return true;
  return false;
}

function findPublishedTopicDuplicate(item, recentTopics) {
  const itemText = [
    item.title,
    item.description,
    item.summary,
    item.sourceTitle,
    item.sourceDescription,
    item.sourceArticleText,
    item.territory,
    item.category,
    item.link,
    item.sourceUrl,
    item.sourceName,
  ].filter(Boolean).join(' ');
  return recentTopics.find((topic) => isStrongPublishedTopicDuplicate(itemText, topic)) || '';
}

function isSameCandidateTopic(a, b) {
  const aUrl = normalizePublicUrl(a?.link || a?.sourceUrl);
  const bUrl = normalizePublicUrl(b?.link || b?.sourceUrl);
  if (aUrl && bUrl && aUrl === bUrl) return true;
  const aText = `${a?.title || ''} ${a?.description || ''}`;
  const bText = `${b?.title || ''} ${b?.description || ''}`;
  const aEventKey = topicEventKey(`${aText} ${aUrl}`);
  const bEventKey = topicEventKey(`${bText} ${bUrl}`);
  if (aEventKey && bEventKey && aEventKey === bEventKey) return true;
  const aTerritory = normalizeTerritoryLabel(a?.territory || inferItemTerritory(a));
  const bTerritory = normalizeTerritoryLabel(b?.territory || inferItemTerritory(b));
  const sameTerritory = aTerritory && bTerritory && aTerritory === bTerritory;
  if (sameTerritory) {
    const aTokens = getTopicDedupTokens(aText);
    const bTokens = getTopicDedupTokens(bText);
    const bSet = new Set(bTokens);
    const sharedTokens = aTokens.filter((token) => bSet.has(token));
    const overlapRatio = sharedTokens.length / Math.max(1, Math.min(aTokens.length, bTokens.length));
    if (sharedTokens.length >= 3 && (overlapRatio >= 0.42 || hasSharedConcreteAnchor(aTokens, bTokens))) return true;
  }
  return isStrongPublishedTopicDuplicate(aText, bText);
}

function getUrlHostname(value) {
  try {
    return new URL(normalizePublicUrl(value)).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

function isTechnicalReferenceUrl(value) {
  const hostname = getUrlHostname(value);
  return [
    'schema.org',
    'w3.org',
    'ogp.me',
    'purl.org',
    'xmlns.com',
  ].some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}

function sourceDirectlyMatchesArticle(source, article) {
  const sourceUrl = normalizePublicUrl(source?.url || source?.link || source?.sourceUrl);
  const articleText = [
    article?.title,
    article?.subtitle,
    article?.summary,
    article?.categoryTopic,
    ...(Array.isArray(article?.tags) ? article.tags : []),
  ].filter(Boolean).join(' ');
  const sourceText = [
    source?.title,
    source?.name,
    source?.sourceName,
    source?.description,
    source?.sourceTitle,
    source?.sourceDescription,
    source?.sourceArticleText,
    sourceUrl,
  ].filter(Boolean).join(' ');

  const articleTokens = new Set(getSpecificContentTokens(articleText));
  const sourceTokens = new Set(getSpecificContentTokens(sourceText));
  if (articleTokens.size < 3 || sourceTokens.size < 3) return false;

  const directArticleTokens = getDirectSourceMatchTokens(articleText);
  const directSharedTokens = directArticleTokens.filter((token) => sourceTokens.has(token));
  const sharesDirectSubject = sourceSharesDirectSubject(articleText, sourceTokens);
  if (directArticleTokens.length >= 2 && directSharedTokens.length < 2 && !sharesDirectSubject) return false;

  let overlap = 0;
  for (const token of articleTokens) {
    if (sourceTokens.has(token)) overlap += 1;
  }

  const articleSubjects = extractNamedSubjects(articleText)
    .filter((subject) => !/^(murcia|region-de-murcia|archena|ayuntamiento|noticias)$/i.test(subject));
  const sourceNormalized = normalizeText(sourceText).replace(/\s+/g, '-');
  const sharedSubject = articleSubjects.some((subject) => sourceNormalized.includes(subject));
  const concreteArticleTokens = [...articleTokens].filter((token) => (
    /\d/.test(token)
    || token.length >= 7
    || /^(rm-b|benizar|benizar|otos|drenaje|desbordamientos|criptomonedas|gasolinera|tomatina|taranto|perez|zurano)$/i.test(token)
  ));
  let concreteOverlap = 0;
  for (const token of concreteArticleTokens) {
    if (sourceTokens.has(token)) concreteOverlap += 1;
  }
  const requiredOverlap = Math.max(3, Math.min(8, Math.ceil(articleTokens.size * 0.32)));

  return (
    (overlap >= requiredOverlap && concreteOverlap >= 2 && directSharedTokens.length >= 2)
    || (sharesDirectSubject && overlap >= 3 && concreteOverlap >= 1)
    || (sharedSubject && directSharedTokens.length >= 3 && overlap >= 4 && concreteOverlap >= 1)
  );
}

function manualPublicSourceMatchesRequest(source, researchItem) {
  if (sourceDirectlyMatchesArticle(source, {
    title: researchItem?.sourceTitle || researchItem?.title || '',
    subtitle: '',
    summary: researchItem?.sourceDescription || researchItem?.description || '',
    categoryTopic: researchItem?.category || '',
    tags: [researchItem?.territory, researchItem?.sourceName].filter(Boolean),
  })) {
    return true;
  }

  const sourceUrl = normalizePublicUrl(source?.url || source?.link || source?.sourceUrl);
  if (!isAllowedPublicEditorialUrl(sourceUrl)) return false;
  const territory = normalizeTerritoryLabel(researchItem?.territory || inferItemTerritory(researchItem));
  if (territory && !BROAD_TERRITORIES.has(territory) && !sourceMentionsTerritory(territory, [source])) return false;

  const anchorText = [
    researchItem?.sourceTitle,
    researchItem?.title,
    researchItem?.sourceDescription,
    researchItem?.description,
    researchItem?.category,
  ].filter(Boolean).join(' ');
  const sourceText = [
    source?.title,
    source?.name,
    source?.sourceName,
    source?.description,
    source?.sourceTitle,
    source?.sourceDescription,
    source?.sourceArticleText,
    sourceUrl,
  ].filter(Boolean).join(' ');
  const sourceTokens = new Set(getSpecificContentTokens(sourceText));
  const sharedTokens = getSpecificContentTokens(anchorText).filter((token) => sourceTokens.has(token));
  const eventAnchor = /cine\s+de\s+verano|cine\s+aroca|cartelera|programaci[oó]n|fiestas?|preg[oó]n|procesi[oó]n|concierto|feria/i;
  const hasEventAnchor = eventAnchor.test(anchorText) && eventAnchor.test(sourceText);
  return sharedTokens.length >= 3 && (hasEventAnchor || sharedTokens.some((token) => token.length >= 7));
}

function resolvedSourceMatchesOriginalItem(originalItem, resolvedItem) {
  const originalText = [
    originalItem?.sourceTitle,
    originalItem?.title,
    originalItem?.sourceDescription,
    originalItem?.description,
    originalItem?.territory,
  ].filter(Boolean).join(' ');
  const resolvedText = [
    resolvedItem?.sourceTitle,
    resolvedItem?.sourceDescription,
    resolvedItem?.sourceArticleText,
    resolvedItem?.sourceName,
    resolvedItem?.link || resolvedItem?.sourceUrl,
  ].filter(Boolean).join(' ');
  if (!originalText.trim() || !resolvedText.trim()) return false;

  const originalTerritory = normalizeTerritoryLabel(originalItem?.territory || inferItemTerritory(originalItem));
  if (originalTerritory && !BROAD_TERRITORIES.has(originalTerritory) && !sourceMentionsTerritory(originalTerritory, [resolvedItem])) {
    return false;
  }

  return sourceDirectlyMatchesArticle({
    title: resolvedItem?.sourceTitle || '',
    sourceName: resolvedItem?.sourceName || '',
    description: [
      resolvedItem?.sourceDescription,
      resolvedItem?.sourceArticleText,
    ].filter(Boolean).join(' '),
    link: resolvedItem?.link || resolvedItem?.sourceUrl || '',
  }, {
    title: originalItem?.sourceTitle || originalItem?.title || '',
    subtitle: '',
    summary: originalItem?.sourceDescription || originalItem?.description || '',
    categoryTopic: originalItem?.category || '',
    tags: [originalItem?.territory].filter(Boolean),
  });
}

function itemCanSupportAnchor(item, anchor) {
  const anchorTerritory = normalizeTerritoryLabel(anchor?.territory || inferItemTerritory(anchor));
  const itemTerritory = normalizeTerritoryLabel(item?.territory || inferItemTerritory(item));
  if (anchorTerritory && itemTerritory && anchorTerritory !== itemTerritory && !BROAD_TERRITORIES.has(anchorTerritory)) {
    return false;
  }
  return sourceDirectlyMatchesArticle(item, {
    title: anchor?.sourceTitle || anchor?.title || '',
    subtitle: '',
    summary: anchor?.sourceDescription || anchor?.description || '',
    categoryTopic: anchor?.category || '',
    tags: [anchorTerritory].filter(Boolean),
  });
}

function buildAttemptItems(anchor, rankedItems) {
  const batchSize = Number.isFinite(EDITORIAL_ATTEMPT_BATCH_SIZE) && EDITORIAL_ATTEMPT_BATCH_SIZE > 0
    ? EDITORIAL_ATTEMPT_BATCH_SIZE
    : 1;
  const selected = [anchor];
  const selectedUrls = new Set([normalizePublicUrl(anchor.link)]);

  for (const item of rankedItems) {
    const url = normalizePublicUrl(item.link);
    if (!url || selectedUrls.has(url)) continue;
    if (!itemCanSupportAnchor(item, anchor)) continue;

    selected.push(item);
    selectedUrls.add(url);
    if (selected.length >= batchSize) break;
  }

  return selected;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getOpenAiRetryAfterMs(response) {
  const header = response?.headers?.get?.('retry-after');
  if (!header) return 0;

  const seconds = Number.parseFloat(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(300000, Math.ceil(seconds * 1000));
  }

  const retryDate = Date.parse(header);
  if (Number.isFinite(retryDate)) {
    return Math.min(300000, Math.max(0, retryDate - Date.now()));
  }

  return 0;
}

function isNonRetryableOpenAiLimit(errorCode = '', errorType = '', errorMessage = '') {
  const value = `${errorCode} ${errorType} ${errorMessage}`;
  return /(credit_balance_exhausted|spend_limit|usage_limit|insufficient_quota|billing|quota)/i.test(value);
}

function isOpenAiQuotaError(error) {
  return Boolean(error?.openAiQuotaExhausted);
}

async function readOpenAiError(response) {
  if (!response) return { code: '', type: '', message: '' };
  const text = await response.text().catch(() => '');
  if (!text) return { code: '', type: '', message: '' };

  try {
    const parsed = JSON.parse(text);
    const error = parsed?.error || parsed;
    return {
      code: String(error?.code || ''),
      type: String(error?.type || ''),
      message: String(error?.message || text).slice(0, 500),
    };
  } catch {
    return { code: '', type: '', message: text.slice(0, 500) };
  }
}

async function fetchOpenAiWithRetry(label, url, options, attemptsValue) {
  const retryAttempts = Number.isFinite(attemptsValue) && attemptsValue > 0 ? attemptsValue : 5;
  let response = null;

  for (let attempt = 1; attempt <= retryAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Number.isFinite(OPENAI_REQUEST_TIMEOUT_MS) && OPENAI_REQUEST_TIMEOUT_MS > 0 ? OPENAI_REQUEST_TIMEOUT_MS : 90000);
    try {
      response = await fetch(url, {
        ...options,
        signal: controller.signal,
      });
    } catch (error) {
      console.warn(`Falha ao chamar OpenAI para ${label} (tentativa ${attempt}/${retryAttempts}): ${error.message}`);
      response = null;
    } finally {
      clearTimeout(timeout);
    }

    if (response?.ok) return response;

    const status = response?.status || 0;
    const openAiError = await readOpenAiError(response);
    const retryable = status === 0
      || status >= 500
      || (status === 429 && !isNonRetryableOpenAiLimit(openAiError.code, openAiError.type, openAiError.message));
    const codeLabel = openAiError.code || openAiError.type || openAiError.message || 'sem detalhe';
    console.warn(`Falha OpenAI ${label}: ${status || 'network'} (${codeLabel}) tentativa ${attempt}/${retryAttempts}`);

    if (!retryable || attempt === retryAttempts) {
      const error = new Error(`OpenAI ${label} ${status || 'network'} (${codeLabel})`);
      if (status === 429 && isNonRetryableOpenAiLimit(openAiError.code, openAiError.type, openAiError.message)) {
        error.openAiQuotaExhausted = true;
      }
      throw error;
    }

    const waitMs = Math.max(
      getOpenAiRetryAfterMs(response),
      (attempt * 15000) + crypto.randomInt(1000, 5000),
    );
    await sleep(waitMs);
  }

  throw new Error(`OpenAI ${label} falhou sem resposta.`);
}

async function normalizeImageToSixteenByNine(inputBuffer, source = 'imagem') {
  try {
    if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length < 1024) return null;

    const sourceImage = sharp(inputBuffer);
    const metadata = await sourceImage.metadata();
    if (!metadata.width || !metadata.height) return null;
    const sourceRatio = metadata.width / metadata.height;
    const ratioDelta = Math.abs(sourceRatio - COVER_TARGET_RATIO);

    if (metadata.width < 420 || metadata.height < 240) {
      console.warn(`Imagem descartada por tamanho insuficiente (${metadata.width}x${metadata.height}) em ${source}.`);
      return null;
    }
    if (ratioDelta > 1.0) {
      console.warn(`Imagem com proporção inválida/extraída (${metadata.width}x${metadata.height}) em ${source}.`);
    }

    const normalizedBuffer = await sourceImage
      .rotate()
      .resize(COVER_TARGET_WIDTH, COVER_TARGET_HEIGHT, {
        fit: 'cover',
        position: 'entropy',
      })
      .webp({ quality: 88, effort: 5 })
      .toBuffer();

    return normalizedBuffer;
  } catch (error) {
    console.warn(`Falha ao normalizar imagem (${source}): ${error.message}`);
    return null;
  }
}

function isLikelyWeakCoverImageCandidate(candidateUrl = '', candidateCaption = '') {
  const text = normalizeText(`${candidateUrl} ${candidateCaption}`);
  return /(1px|spacer|placeholder|default|favicon|avatar|icone|icon|perfil|profile|author|image not found|not found|generic|stock|template|newsletter|plantillas|plantilla|podcast|esquelas|hamburguesa|modulo_|m[oó]dulo_|educar en la verdad|qui[eé]n es qui[eé]n|talento femenino|screenshot|screen|captura|pantalla|whatsapp|telegram|tweet|post-card|card-noticia|text-heavy|texto sobreimpreso|infograf[ií]a|cartela|frame|thumbnail)/i.test(text)
    || /\.svg(?:$|[?#])/i.test(String(candidateUrl || ''));
}

function isLikelyPosterOrBannerCoverCandidate(candidate = {}) {
  const text = normalizeText([
    candidate?.url,
    candidate?.imageUrl,
    candidate?.caption,
    candidate?.source,
    candidate?.sourceName,
    candidate?.sourceUrl,
  ].filter(Boolean).join(' '));
  return /(cartel|poster|flyer|banner|convocatoria|programaci[oó]n|programacion|story|stories|arte\s+de\s+evento|imagen\s+con\s+texto|text-heavy|woutick|eventbrite|entradas|ticket|pregonera|preg[oó]n.*fiestas|feria\s+y\s+fiestas|fiestas?\s+20\d{2})/i.test(text);
}

const COVER_DOMAIN_MISMATCH_RULES = [
  {
    name: 'motor',
    candidate: /\b(motor|motors?|coche|coches|automovil|automoviles|vehiculo|vehiculos|camion|camiones|moto|motocicleta|concesionario|garaje|gasolinera|neumatico|taller mecanico|apertura motor|grupohuertas)\b/i,
    article: /\b(motor|motors?|coche|coches|automovil|automoviles|vehiculo|vehiculos|camion|camiones|moto|motocicleta|concesionario|garaje|gasolinera|trafico|tr[aá]fico|carretera|autovia|autov[ií]a|accidente|atropello|parking|transporte)\b/i,
  },
  {
    name: 'gastronomia',
    candidate: /\b(restaurante|gastronomia|gastronomico|cocina|chef|tapa|tapas|plato|comida|bar|cafeteria|panaderia|pasteleria)\b/i,
    article: /\b(restaurante|gastronomia|gastron[oó]mico|cocina|chef|tapa|tapas|plato|comida|bar|cafeteria|panaderia|pasteleria|hosteler[ií]a)\b/i,
  },
  {
    name: 'deporte',
    candidate: /\b(futbol|baloncesto|ucam|estadio|pabellon|pabell[oó]n|jugador|partido|liga|carrera|torneo|deporte)\b/i,
    article: /\b(futbol|f[uú]tbol|baloncesto|ucam|estadio|pabellon|pabell[oó]n|jugador|partido|liga|carrera|torneo|deporte)\b/i,
  },
  {
    name: 'sanidad',
    candidate: /\b(hospital|sanidad|salud|medico|m[eé]dico|enfermeria|embarazo|paciente|ambulancia|farmacia)\b/i,
    article: /\b(hospital|sanidad|salud|medico|m[eé]dico|enfermeria|embarazo|paciente|ambulancia|farmacia)\b/i,
  },
];

function candidateHasVisualDomainMismatch(candidate = {}, article = {}) {
  const candidateText = normalizeText([
    candidate?.url,
    candidate?.imageUrl,
    candidate?.caption,
    candidate?.source,
    candidate?.sourceName,
    candidate?.sourceUrl,
    candidate?.sourceImageKind,
    candidate?.query,
  ].filter(Boolean).join(' '));
  if (!candidateText) return false;
  const articleText = [
    article?.title,
    article?.subtitle,
    article?.summary,
    article?.categoryTopic,
    ...(Array.isArray(article?.tags) ? article.tags : []),
    ...(Array.isArray(article?.content) ? article.content.slice(0, 4) : []),
  ].filter(Boolean).join(' ');

  return COVER_DOMAIN_MISMATCH_RULES.some((rule) => rule.candidate.test(candidateText) && !rule.article.test(articleText));
}

async function imageHasHardSplitCardSeam(buffer, source = 'imagem') {
  try {
    if (!Buffer.isBuffer(buffer) || buffer.length < 1024) return false;
    const { data, info } = await sharp(buffer)
      .rotate()
      .resize(320, 180, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const width = Number(info.width || 0);
    const height = Number(info.height || 0);
    const channels = Number(info.channels || 0);
    if (width < 120 || height < 70 || channels < 3) return false;

    const columnStats = [];
    for (let x = 0; x < width - 1; x += 1) {
      let diffSum = 0;
      let strongRows = 0;
      for (let y = 0; y < height; y += 1) {
        const index = (y * width + x) * channels;
        const nextIndex = index + channels;
        const diff = (
          Math.abs(data[index] - data[nextIndex])
          + Math.abs(data[index + 1] - data[nextIndex + 1])
          + Math.abs(data[index + 2] - data[nextIndex + 2])
        ) / 3;
        diffSum += diff;
        if (diff > 45) strongRows += 1;
      }
      columnStats.push({
        x,
        avg: diffSum / height,
        strongRatio: strongRows / height,
      });
    }

    const globalAvg = columnStats.reduce((total, item) => total + item.avg, 0) / Math.max(1, columnStats.length);
    const centralBand = columnStats.filter((item) => item.x > width * 0.30 && item.x < width * 0.70);
    const strongest = centralBand.reduce((best, item) => (item.avg > best.avg ? item : best), centralBand[0] || { avg: 0, strongRatio: 0 });
    const isHardSplit = strongest.avg > Math.max(26, globalAvg * 2.2) && strongest.strongRatio > 0.45;

    if (isHardSplit) {
      console.warn(`Imagem rejeitada por parecer card/flyer dividido em blocos (${source}).`);
    }
    return isHardSplit;
  } catch (error) {
    console.warn(`Falha ao analisar divisão visual da capa (${source}): ${error.message}`);
    return false;
  }
}

async function imageLooksLikeTextDominatedGraphic(buffer, source = 'imagem') {
  try {
    if (!Buffer.isBuffer(buffer) || buffer.length < 1024) return false;
    const { data, info } = await sharp(buffer)
      .rotate()
      .resize(320, 180, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const width = Number(info.width || 0);
    const height = Number(info.height || 0);
    const channels = Number(info.channels || 0);
    if (width < 120 || height < 70 || channels < 3) return false;

    let nearWhite = 0;
    let darkLowSat = 0;
    let lowSaturation = 0;
    const grayscale = new Float32Array(width * height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const pixelIndex = (y * width + x) * channels;
        const r = data[pixelIndex];
        const g = data[pixelIndex + 1];
        const b = data[pixelIndex + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const brightness = (r + g + b) / 3;
        const saturation = max - min;
        grayscale[y * width + x] = brightness;
        if (brightness > 185 && saturation < 55) nearWhite += 1;
        if (brightness < 105 && saturation < 90) darkLowSat += 1;
        if (saturation < 35) lowSaturation += 1;
      }
    }

    let edgeCount = 0;
    let strongEdgeCount = 0;
    const edgeTotal = Math.max(1, (width - 1) * (height - 1));
    for (let y = 0; y < height - 1; y += 1) {
      for (let x = 0; x < width - 1; x += 1) {
        const index = y * width + x;
        const diff = Math.max(
          Math.abs(grayscale[index] - grayscale[index + 1]),
          Math.abs(grayscale[index] - grayscale[index + width]),
        );
        if (diff > 24) edgeCount += 1;
        if (diff > 52) strongEdgeCount += 1;
      }
    }

    const totalPixels = Math.max(1, width * height);
    const nearWhiteRatio = nearWhite / totalPixels;
    const darkLowSatRatio = darkLowSat / totalPixels;
    const lowSaturationRatio = lowSaturation / totalPixels;
    const edgeRatio = edgeCount / edgeTotal;
    const strongEdgeRatio = strongEdgeCount / edgeTotal;
    const obviousTextCard = nearWhiteRatio > 0.68
      && lowSaturationRatio > 0.88
      && strongEdgeRatio > 0.12
      && darkLowSatRatio > 0.05;
    const likelyPlaqueOrDocument = nearWhiteRatio > 0.52
      && lowSaturationRatio > 0.90
      && edgeRatio > 0.13
      && strongEdgeRatio > 0.08
      && darkLowSatRatio > 0.04
      && darkLowSatRatio < 0.20;

    if (obviousTextCard || likelyPlaqueOrDocument) {
      console.warn(`Imagem rejeitada por parecer placa/cartaz/documento dominado por texto (${source}).`);
      return true;
    }
    return false;
  } catch (error) {
    console.warn(`Falha ao analisar texto dominante da capa (${source}): ${error.message}`);
    return false;
  }
}

function isOfficialVisualSource(candidate = {}) {
  const text = normalizeText([
    candidate?.sourceTier,
    candidate?.sourceName,
    candidate?.sourceUrl,
    candidate?.url,
  ].filter(Boolean).join(' '));
  return /official_government|official_social|ayuntamiento|comunidad autonoma|carm|112 region|guardia civil|policia|ministerio|boe|borm|instagram oficial|facebook oficial|x oficial|youtube oficial/i.test(text);
}

function isThirdPartyEditorialSource(candidate = {}) {
  if (isOfficialVisualSource(candidate)) return false;
  const text = normalizeText([
    candidate?.sourceName,
    candidate?.sourceUrl,
    candidate?.url,
  ].filter(Boolean).join(' '));
  return /(abarandiaadia|murcia\.com|la verdad|laverdad|la opini[oó]n|laopiniondemurcia|onda regional|orm\.es|la7|cadena ser|cope|onda cero|europa press|murciaeconomia|rtve|elpais|el mundo|abc|20 minutos|eldiario|efe|euronews|bbc|france24|dw)/i.test(text);
}

function shouldUseCandidateAsRawCover(candidate = {}) {
  if (!candidate?.url) return false;
  if (isLikelyWeakCoverImageCandidate(candidate.url, candidate.caption)) return false;
  if (isLikelyPosterOrBannerCoverCandidate(candidate)) return false;
  if (isLikelySourceBrandingImage(candidate)) return false;
  if (isThirdPartyEditorialSource(candidate) && !isDirectSourceCoverCandidate(candidate) && !isReferenceCoverCandidate(candidate)) return false;
  return true;
}

function isManualRequestedCoverCandidate(candidate = {}) {
  return /manual_requested_cover/i.test(String(candidate?.source || ''));
}

function isDirectSourceCoverCandidate(candidate = {}) {
  return /source_article_image|source_article_figure|source_article_img|source_similar_article_image|manual_source_image|subject_visual_search_image|public_subject_image|ai_public_visual_image/i.test(String(candidate?.source || ''));
}

function isReferenceCoverCandidate(candidate = {}) {
  return /source_reference_cover|source_og_image|source_image/i.test(String(candidate?.source || ''));
}

function isArticleBodyImageCandidate(candidate = {}) {
  return /source_article_figure|source_article_img/i.test(String(candidate?.sourceImageKind || candidate?.source || ''));
}

function isTransientDatabaseError(error) {
  const message = String(error?.message || error || '');
  return /(EMAXCONNSESSION|max clients|too many clients|connection terminated|timeout|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|57P01|53300|08006)/i.test(message);
}

function normalizeNewsWindowMinutes(value, fallback = 60) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function getPrimaryRecentNewsWindowMinutes() {
  return normalizeNewsWindowMinutes(RECENT_NEWS_WINDOW_MINUTES, 60);
}

function getFallbackRecentNewsWindowMinutes() {
  const primaryMinutes = getPrimaryRecentNewsWindowMinutes();
  return Math.max(
    primaryMinutes,
    normalizeNewsWindowMinutes(RECENT_NEWS_FALLBACK_WINDOW_MINUTES, primaryMinutes),
  );
}

function getRecentNewsWindowMs(minutes = activeRecentNewsWindowMinutes) {
  minutes = normalizeNewsWindowMinutes(minutes, getPrimaryRecentNewsWindowMinutes());
  return minutes * 60 * 1000;
}

function formatRecentNewsWindowLabel(minutes = activeRecentNewsWindowMinutes) {
  minutes = normalizeNewsWindowMinutes(minutes, getPrimaryRecentNewsWindowMinutes());
  if (minutes < 60) return `últimos ${minutes} minutos`;
  if (minutes === 60) return 'última hora';

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  const hoursLabel = hours === 1 ? 'última hora' : `últimas ${hours} horas`;
  if (remainingMinutes === 0) return hoursLabel;
  if (remainingMinutes === 1) return `${hoursLabel} e 1 minuto`;
  return `${hoursLabel} e ${remainingMinutes} minutos`;
}

function parsePublishedAt(value) {
  const raw = decodeBasicEntities(value).trim();
  if (!raw) return null;
  const timestamp = Date.parse(raw);
  if (!Number.isFinite(timestamp)) return null;
  return timestamp;
}

function dateKeyInTimeZone(timestamp = Date.now(), timeZone = EDITORIAL_SOURCE_DATE_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(timestamp));
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function shiftDateKey(dateKey, days) {
  const match = String(dateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return date.toISOString().slice(0, 10);
}

function getFreshAutomaticSourceDateStatus(timestamp) {
  if (!Number.isFinite(timestamp)) return { ok: false, priority: 0, label: '', reason: 'missing' };
  const now = Date.now();
  const sourceKey = dateKeyInTimeZone(timestamp);
  const todayKey = dateKeyInTimeZone(now);
  const yesterdayKey = shiftDateKey(todayKey, -1);
  if (sourceKey === todayKey) return { ok: true, priority: 2, label: 'today', reason: '' };
  if (sourceKey === yesterdayKey) return { ok: true, priority: 1, label: 'yesterday', reason: '' };
  if (timestamp > now + 6 * 60 * 60 * 1000) return { ok: false, priority: 0, label: sourceKey, reason: 'future_source_date' };
  return { ok: false, priority: 0, label: sourceKey, reason: 'outside_today_or_yesterday' };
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

function parseSpanishDateFromText(value) {
  const normalized = stripHtml(decodeBasicEntities(value));
  const monthNames = {
    enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
    julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
    ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, oct: 10, nov: 11, dic: 12,
  };

  let match = normalized.match(/\b([0-3]?\d)[/.-]([01]?\d)[/.-](20\d{2}|\d{2})\b/);
  if (match) return buildUtcDate(normalizeTwoDigitYear(match[3]), match[2], match[1]);

  match = normalized.match(/\b([0-3]?\d)\s*(?:de\s*)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\s*,?\s*(?:de\s*)?(20\d{2}|\d{2})\b/i);
  if (match) return buildUtcDate(normalizeTwoDigitYear(match[3]), monthNames[match[2].toLowerCase()] || 1, match[1]);

  return null;
}

function parseMachineDateFromText(value) {
  const raw = String(value || '');
  const match = raw.match(/\b(?:datetime|datePublished|published_time|article:published_time|pubdate|publishdate|date_created)=["']([^"']+)["']/i)
    || raw.match(/\b(20\d{2}-[01]\d-[0-3]\d(?:[T\s][0-2]\d:[0-5]\d(?::[0-5]\d)?(?:\.\d+)?(?:Z|[+-][0-2]\d:?[0-5]\d)?)?)\b/);
  if (!match) return null;
  const timestamp = Date.parse(match[1]);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function extractPublishedAtFromSourceHtml(html, title = '', url = '') {
  const raw = String(html || '');
  const articleFocusedPatterns = [
    /publicado\s*:?\s*(?:el\s*)?([0-3]?\d\s*(?:de\s*)?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\s*,?\s*(?:de\s*)?(?:20\d{2}|\d{2}))/i,
    /publicado\s*:?\s*(?:el\s*)?([0-3]?\d[/.-][01]?\d[/.-](?:20\d{2}|\d{2}))/i,
    /<time[^>]+datetime=["']([^"']+)["'][^>]*>/i,
  ];
  for (const pattern of articleFocusedPatterns) {
    const match = raw.match(pattern);
    const timestamp = match ? (Date.parse(match[1]) || parseSpanishDateFromText(match[1])) : null;
    if (timestamp) return new Date(timestamp).toISOString();
  }

  const headSnippet = raw.slice(0, 20000);
  const machineDate = parseMachineDateFromText(headSnippet);
  if (machineDate) return new Date(machineDate).toISOString();

  const textDate = parseSpanishDateFromText(`${title}\n${headSnippet}`);
  if (textDate) return new Date(textDate).toISOString();

  return inferPublishedAtFromUrl(url);
}

function inferPublishedAtFromUrl(value) {
  const normalized = String(value || '');
  const monthNames = {
    enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
    julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  };

  let match = normalized.match(/\/(20\d{2})\/(0?[1-9]|1[0-2])\/(0?[1-9]|[12]\d|3[01])(?:\/|-)/);
  if (match) return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).toISOString();
  match = normalized.match(/\/(20\d{2})\/(0?[1-9]|1[0-2])(?:\/|-)/);
  if (match) return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)).toISOString();
  match = normalized.match(/\/(0?[1-9]|[12]\d|3[01])[-_](0?[1-9]|1[0-2])[-_](20\d{2})(?:\/|-|\.)/);
  if (match) return new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]))).toISOString();
  match = normalized.match(/\/(20\d{2})\/(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\//i);
  if (match) return new Date(Date.UTC(Number(match[1]), (monthNames[match[2].toLowerCase()] || 1) - 1, 1)).toISOString();
  return '';
}

function isFromNewsWindow(item, minutes = activeRecentNewsWindowMinutes) {
  const timestamp = parsePublishedAt(item?.publishedAt);
  if (!timestamp) return false;
  const ageMs = Date.now() - timestamp;
  return ageMs >= 0 && ageMs <= getRecentNewsWindowMs(minutes);
}

function validateAutomaticSourceFreshness(item, options = {}) {
  if (!item) return { ok: false, reason: 'missing_source_item' };
  const sourcePublishedAt = item.sourcePublishedAt || item.publishedAt || '';
  const sourceTimestamp = parsePublishedAt(sourcePublishedAt);
  if (!sourceTimestamp) {
    const fallbackTimestamp = options.allowEmailArrivalFallback === true
      ? parsePublishedAt(options.emailReceivedAt || '')
      : 0;
    if (fallbackTimestamp) {
      const fallbackDateStatus = getFreshAutomaticSourceDateStatus(fallbackTimestamp);
      if (fallbackDateStatus.ok) {
        return {
          ok: true,
          reason: '',
          detail: `email_arrival_${fallbackDateStatus.label || 'recent'}`,
        };
      }
    }
    return {
      ok: false,
      reason: item.sourceResolvedFromGoogleNews === true
        ? 'resolved_source_missing_real_publication_date'
        : 'source_publication_date_missing',
      detail: 'La fuente final no expuso una fecha real verificable; la publicación automática exige noticias de hoy o, como máximo, de ayer.',
    };
  }

  const dateStatus = getFreshAutomaticSourceDateStatus(sourceTimestamp);
  if (!dateStatus.ok) {
    return {
      ok: false,
      reason: dateStatus.reason === 'future_source_date'
        ? 'source_publication_date_in_future'
        : 'source_publication_date_outside_today_or_yesterday',
      detail: `Fuente publicada en ${new Date(sourceTimestamp).toISOString()} (${dateStatus.label || 'sin día'} en ${EDITORIAL_SOURCE_DATE_TIME_ZONE}); la publicación automática solo acepta hoy o ayer.`,
    };
  }
  return { ok: true, reason: '', detail: dateStatus.label };
}

const TERRITORY_RULES = [
  ['Archena', /\barchena\b|cine de verano archena|cine aroca|cinearoca/i],
  ['Murcia', /\bmurcia ciudad\b|\bayuntamiento de murcia\b|\bmunicipio de murcia\b/i],
  ['Las Torres de Cotillas', /\blas torres de cotillas\b/i],
  ['Molina de Segura', /\bmolina de segura\b/i],
  ['Cieza', /\bcieza\b/i],
  ['Abarán', /\babaran\b|\babar[aá]n\b/i],
  ['Blanca', /\bblanca\s+(?:murcia|regi[oó]n de murcia)\b|\bmunicipio de blanca\b|\bayuntamiento de blanca\b/i],
  ['Ojós', /\bojos\b|\boj[oó]s\b/i],
  ['Ulea', /\bulea\b/i],
  ['Ricote', /\bricote\b/i],
  ['Villanueva del Río Segura', /\bvillanueva del rio segura\b|\bvillanueva del segura\b/i],
  ['Ceutí', COVERED_CEUTI_PATTERN],
  ['Lorquí', /\blorqui\b|\blorqu[ií]\b/i],
  ['Alguazas', /\balguazas\b/i],
  ['Región de Murcia', REGION_DE_MURCIA_NON_COVERED_PATTERN],
  ['Región de Murcia', /\bcosta\s+(?:de\s+)?murcia\b|\blitoral\s+(?:de\s+la\s+)?regi[oó]n\s+de\s+murcia\b/i],
  ['Región de Murcia', /\bservicio murciano de salud\b|\bsms\b(?=.*\b(?:salud|sanidad|em[eé]rito|m[eé]dico|hospital|trasplante|trasplantes))|\bsaludmurcia\b|\bconsejer[ií]a de salud\b/i],
  ['Región de Murcia', /\bregion de murcia\b|\bregi[oó]n de murcia\b|\bcarm\b|\basamblea regional\b|\bgobierno regional\b|\blopez miras\b|\bl[oó]pez miras\b/i],
];

function inferItemTerritory(item) {
  const explicitTerritory = String(item?.territory || '').trim();
  if (explicitTerritory) return explicitTerritory;
  const text = [
    item?.title,
    item?.description,
    item?.link,
    item?.sourceName,
  ].join(' ');
  for (const [territory, pattern] of TERRITORY_RULES) {
    if (pattern.test(text)) return territory;
  }
  return 'Interés general';
}

function isRegionalEducationOrDataTopic(text) {
  const raw = String(text || '');
  const normalized = normalizeText(raw);
  const hasEducationOrReport = EDUCATION_DATA_PUBLIC_INTEREST_PATTERN.test(raw)
    || REPORT_DATA_PUBLIC_INTEREST_PATTERN.test(raw);
  if (!hasEducationOrReport) return false;
  return /\b(?:regi[oó]n\s+de\s+murcia|region\s+de\s+murcia|murcia|carm|gobierno\s+regional|asamblea\s+regional|consejer[ií]a|espa[ñn]a|espana|europa|pisa|lomloe)\b/i.test(raw)
    || /\b(?:region de murcia|murcia|carm|gobierno regional|asamblea regional|consejeria|espana|europa|pisa|lomloe)\b/.test(normalized);
}

function isOutOfCoverageLocalTopic(itemOrArticle) {
  const text = [
    itemOrArticle?.title,
    itemOrArticle?.subtitle,
    itemOrArticle?.summary,
    itemOrArticle?.description,
    itemOrArticle?.link,
    itemOrArticle?.primarySourceName,
    itemOrArticle?.primarySourceUrl,
    itemOrArticle?.sourceName,
    ...(Array.isArray(itemOrArticle?.tags) ? itemOrArticle.tags : []),
  ].join(' ');
  if (isRegionalEducationOrDataTopic(text)) return false;
  if (CEUTA_PATTERN.test(text) && !COVERED_PORTAL_TERRITORY_PATTERN.test(text) && !COVERED_CEUTI_PATTERN.test(text)) return true;
  if (!REGION_DE_MURCIA_NON_COVERED_PATTERN.test(text)) return false;
  if (BROAD_PUBLIC_INTEREST_PATTERN.test(text) && !OUT_OF_COVERAGE_LOCAL_LOW_IMPACT_PATTERN.test(text)) return false;
  return OUT_OF_COVERAGE_LOCAL_LOW_IMPACT_PATTERN.test(text) || !BROAD_PUBLIC_INTEREST_PATTERN.test(text);
}

function normalizeTerritoryKey(value) {
  return normalizeText(value).replace(/[^a-z0-9]+/g, ' ').trim();
}

const TERRITORY_LABELS = [
  'Archena',
  'Abarán',
  'Blanca',
  'Cieza',
  'Ricote',
  'Ojós',
  'Ulea',
  'Villanueva del Río Segura',
  'Ceutí',
  'Lorquí',
  'Molina de Segura',
  'Alguazas',
  'Las Torres de Cotillas',
  'Murcia',
  'Murcia ciudad',
  'Región de Murcia',
  'España',
  'Europa',
  'Valle del Segura',
  'Valle de Ricote',
  'Interés general',
];

const TERRITORY_KEY_TO_LABEL = new Map(TERRITORY_LABELS.map((label) => [normalizeTerritoryKey(label), label]));
const PORTAL_AREA_TAGS = new Set([
  'Archena',
  'Valle del Segura',
  'Valle de Ricote',
  ...CORE_PUEBLOS,
]);

function normalizeTerritoryLabel(value, fallback = '') {
  const key = normalizeTerritoryKey(value);
  return TERRITORY_KEY_TO_LABEL.get(key) || String(value || fallback || '').trim();
}

function sourceTerritoryText(researchItems = []) {
  return researchItems.map((item) => [
    item?.title,
    item?.description,
    item?.sourceTitle,
    item?.sourceDescription,
    item?.sourceArticleText,
    item?.link,
    item?.sourceName,
  ].filter(Boolean).join(' ')).join(' ');
}

function sourceMentionsTerritory(territory, researchItems = []) {
  const label = normalizeTerritoryLabel(territory);
  if (!label) return false;
  if (label === 'Interés general') return false;
  const text = sourceTerritoryText(researchItems);
  const rule = TERRITORY_RULES.find(([candidate]) => normalizeTerritoryKey(candidate) === normalizeTerritoryKey(label));
  if (rule?.[1]?.test(text)) return true;
  return normalizeText(text).includes(normalizeTerritoryKey(label));
}

function isStrictLocalTerritory(territory) {
  const label = normalizeTerritoryLabel(territory);
  return label === 'Archena' || CORE_PUEBLOS.has(label) || label === 'Murcia' || label === 'Murcia ciudad';
}

function inferBroadTerritoryFromText(value) {
  const text = normalizeText(value);
  if (/\b(region de murcia|carm|asamblea regional|gobierno regional|servicio murciano de salud|sms|saludmurcia|litoral|costa de murcia|guardia civil.*murcia|murcia)\b/.test(text)) {
    return 'Región de Murcia';
  }
  if (/\b(espana|espanol|espanola|madrid|barcelona|valencia|ceuta|boe|gobierno de espana|moncloa)\b/.test(text)) {
    return 'España';
  }
  if (/\b(europa|union europea|bruselas|comision europea|japon|tokio|china|eeuu|estados unidos|reino unido|francia|italia|alemania|portugal|internacional|mundo)\b/.test(text)) {
    return 'Europa';
  }
  return 'Interés general';
}

function resolveResearchItemTerritory(item) {
  const explicit = normalizeTerritoryLabel(item?.territory);
  if (explicit && explicit !== 'Interés general' && TERRITORY_KEY_TO_LABEL.has(normalizeTerritoryKey(explicit))) {
    return explicit;
  }
  const inferred = normalizeTerritoryLabel(inferItemTerritory({ ...item, territory: '' }));
  if (inferred && inferred !== 'Interés general' && TERRITORY_KEY_TO_LABEL.has(normalizeTerritoryKey(inferred))) {
    return inferred;
  }
  const broad = normalizeTerritoryLabel(inferBroadTerritoryFromText([
    item?.title,
    item?.description,
    item?.link,
    item?.sourceName,
  ].filter(Boolean).join(' ')));
  return broad && broad !== 'Interés general' ? broad : '';
}

function resolveArticleTerritory(article, researchItems = []) {
  const candidates = [resolveResearchItemTerritory(researchItems[0])];
  for (const candidate of candidates) {
    const label = normalizeTerritoryLabel(candidate);
    if (!label || !TERRITORY_KEY_TO_LABEL.has(normalizeTerritoryKey(label))) continue;
    return label;
  }
  return '';
}

function sanitizeArticleTags(article, researchItems, resolvedTerritory) {
  const allowedTerritory = normalizeTerritoryLabel(resolvedTerritory, 'Interés general');
  const seen = new Set();
  const cleaned = [];
  const add = (value) => {
    const tag = cleanMarkdownLabel(value, '').trim();
    if (!tag) return;
    const key = normalizeTerritoryKey(tag);
    if (!key || seen.has(key)) return;
    const territoryLabel = TERRITORY_KEY_TO_LABEL.get(key);
    if (territoryLabel) {
      if (territoryLabel === allowedTerritory) {
        seen.add(key);
        cleaned.push(territoryLabel);
      }
      return;
    }
    if (PORTAL_AREA_TAGS.has(tag) && tag !== allowedTerritory && !sourceMentionsTerritory(tag, researchItems)) return;
    seen.add(key);
    cleaned.push(tag);
  };

  if (allowedTerritory && allowedTerritory !== 'Interés general') add(allowedTerritory);
  for (const tag of Array.isArray(article.tags) ? article.tags : []) add(tag);
  return cleaned.slice(0, 10);
}

function detectUnsupportedTerritoryDrift(article, researchItems, resolvedTerritory) {
  const territory = normalizeTerritoryLabel(resolvedTerritory);
  if (!BROAD_TERRITORIES.has(territory)) return '';
  const articleLeadText = [
    article?.title,
    article?.subtitle,
    article?.summary,
    ...(Array.isArray(article?.tags) ? article.tags : []),
    Array.isArray(article?.content) ? article.content[0] : '',
  ].filter(Boolean).join(' ');

  for (const candidate of PORTAL_AREA_TAGS) {
    if (candidate === territory) continue;
    if (!sourceMentionsTerritory(candidate, researchItems) && sourceMentionsTerritory(candidate, [{ title: articleLeadText }])) {
      return candidate;
    }
  }
  return '';
}

function dedupeAndRankResearchItems(items) {
  const seen = new Set();
  return items.map((item) => {
    const territory = resolveResearchItemTerritory(item);
    return territory && territory !== item?.territory ? { ...item, territory } : item;
  }).filter((item) => {
    const key = slugify(`${item.sourceName}-${item.title}`);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => scoreResearchItem(b) - scoreResearchItem(a));
}

function scoreResearchItem(item) {
  const timestamp = parsePublishedAt(item?.publishedAt) || 0;
  const ageMinutes = timestamp ? Math.max(0, (Date.now() - timestamp) / 60000) : 9999;
  const rawText = [
    item?.title,
    item?.description,
    item?.link,
    item?.sourceName,
  ].join(' ');
  const text = normalizeText(rawText);
  let score = Math.max(0, 90 - ageMinutes);
  if (isOutOfCoverageLocalTopic(item)) return -999;

  score += scoreSourceTier(item?.sourceTier);
  const localMatches = (text.match(/archena|valle de ricote|ricote|villanueva del rio segura|ojos|ulea|blanca|abaran|cieza|ceuti|lorqui|alguazas|molina de segura|las torres de cotillas|region de murcia|segura/g) || []).length;
  score += Math.min(localMatches, 4) * 18;

  const relevanceSignals = [
    /última hora|urgente|alerta|aviso|112|polic[ií]a|guardia civil|accidente|incendio|rescate/i,
    /ayuntamiento|municipal|pleno|obra|servicio p[uú]blico|tr[aá]fico|transporte/i,
    /deporte|f[uú]tbol|club|campeonato|carrera|torneo|liga/i,
    /salud|sanidad|hospital|centro de salud|farmacia|bienestar/i,
    /comercio|empresa|empleo|hosteler[ií]a|turismo|mercado/i,
    /fiesta|feria|cultura|agenda|evento|concierto|tradici[oó]n|cine de verano|cine aroca|cartelera|pel[ií]cula|proyecci[oó]n|sesi[oó]n|estreno/i,
    /educaci[oó]n|ense[ñn]anza|colegio|instituto|universidad|alumnado|alumn(?:o|a|os|as)|estudiantes?|profesorado|docentes?|pisa|lomloe|informe|estudio|ranking|datos?|resultados?|evaluaci[oó]n/i,
  ];
  for (const signal of relevanceSignals) {
    if (signal.test(text)) score += 12;
  }
  if (/toros|taurin|corrida|puerta grande/i.test(text)) score += 16;

  const territoryLabel = inferItemTerritory(item);
  if (territoryLabel === 'Archena') score += 44;
  else if (CORE_PUEBLOS.has(territoryLabel)) score += 30;
  else if (BROAD_TERRITORIES.has(territoryLabel)) score -= 12;

  if (AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text)) score -= 45;
  if (!hasStrategicPortalRelevance(rawText)) score -= 80;
  if (/newsletter|opini[oó]n|columna|podcast/i.test(text)) score -= 25;
  if (/archdaily|galer[ií]a de edificio|edificio residencial/i.test(text)) score -= 85;
  if (item?.imageUrl) score += 10;
  if (Number.isFinite(item?.diversityPenalty)) score -= item.diversityPenalty;

  return score;
}

function sourceIdentityForItem(item = {}) {
  const url = normalizePublicUrl(item.link || item.sourceUrl || item.primaryUrl || '');
  const host = getUrlHostname(url);
  const sourceName = normalizeText(item.sourceName || item.primarySource || '').replace(/\s+/g, ' ').trim();
  return {
    host,
    sourceName,
    key: host || sourceName || '',
  };
}

async function fetchRecentSourceDiversity(pool) {
  if (!pool) return { sourceCounts: new Map(), territoryCounts: new Map() };
  const { rows } = await queryWithRetry(pool,
    `
    select
      editorial_meta->>'primaryUrl' as primary_url,
      editorial_meta->>'primarySource' as primary_source,
      editorial_meta->>'territory' as territory
    from public.posts
    where deleted_at is null
      and source_kind = 'automation'::public.post_source_kind
      and status in ('published'::public.post_status, 'draft'::public.post_status, 'pending_review'::public.post_status, 'scheduled'::public.post_status)
      and coalesce(published_at, created_at) >= now() - interval '36 hours'
    order by coalesce(published_at, created_at) desc
    limit 40
    `,
    [],
    'histórico recente de fontes',
  );
  const sourceCounts = new Map();
  const territoryCounts = new Map();
  for (const row of rows) {
    const identity = sourceIdentityForItem({
      link: row.primary_url,
      sourceName: row.primary_source,
    });
    if (identity.key) sourceCounts.set(identity.key, (sourceCounts.get(identity.key) || 0) + 1);
    const territory = normalizeTerritoryLabel(row.territory || '');
    if (territory) territoryCounts.set(territory, (territoryCounts.get(territory) || 0) + 1);
  }
  return { sourceCounts, territoryCounts };
}

function sourceDiversityPenalty(item, diversity = {}) {
  if (!item || isOfficialVisualSource(item)) return 0;
  const territory = normalizeTerritoryLabel(item.territory || inferItemTerritory(item));
  if (territory === 'Archena') return 0;

  const identity = sourceIdentityForItem(item);
  const sourceCount = identity.key ? Number(diversity.sourceCounts?.get(identity.key) || 0) : 0;
  const territoryCount = territory ? Number(diversity.territoryCounts?.get(territory) || 0) : 0;
  let penalty = 0;
  if (sourceCount >= 1) penalty += 26;
  if (sourceCount >= 2) penalty += (sourceCount - 1) * 18;
  if (CORE_PUEBLOS.has(territory) && territoryCount >= 3) penalty += 14;
  if (BROAD_TERRITORIES.has(territory) && territoryCount >= 4) penalty += 10;
  return Math.min(70, penalty);
}

function applyEditorialDiversityPenalty(items = [], diversity = {}) {
  return items
    .map((item) => {
      const diversityPenalty = sourceDiversityPenalty(item, diversity);
      return diversityPenalty ? { ...item, diversityPenalty } : item;
    })
    .sort((a, b) => scoreResearchItem(b) - scoreResearchItem(a));
}

function stripHtml(value) {
  return String(value || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBasicEntities(value) {
  return String(value || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&ndash;|&#8211;|&#x2013;/gi, '-')
    .replace(/&mdash;|&#8212;|&#x2014;/gi, '-')
    .replace(/&lsquo;|&#8216;|&#x2018;/gi, "'")
    .replace(/&rsquo;|&#8217;|&#x2019;/gi, "'")
    .replace(/&ldquo;|&#8220;|&#x201c;/gi, '"')
    .replace(/&rdquo;|&#8221;|&#x201d;/gi, '"')
    .replace(/&#(\d+);/g, (_, code) => {
      const point = Number.parseInt(code, 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const point = Number.parseInt(code, 16);
      return Number.isFinite(point) ? String.fromCodePoint(point) : '';
    });
}

function normalizePublicUrl(value, baseUrl = '') {
  const raw = decodeBasicEntities(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, baseUrl || undefined);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function normalizeCoverImageIdentityUrl(value, baseUrl = '') {
  const normalizedUrl = normalizePublicUrl(value, baseUrl);
  if (!normalizedUrl) return '';
  try {
    const url = new URL(normalizedUrl);
    url.hash = '';
    url.search = '';
    url.hostname = url.hostname.replace(/^www\./i, '').toLowerCase();
    url.protocol = 'https:';
    const normalizedPath = decodeURIComponent(url.pathname || '/')
      .replace(/\/asset\/[^/]+\/media\//i, '/media/')
      .replace(/\/+/g, '/')
      .replace(/\/+$/, '');
    return `${url.protocol}//${url.hostname}${normalizedPath}`.toLowerCase();
  } catch {
    return '';
  }
}

function isInstagramPermalink(value) {
  const normalizedUrl = normalizePublicUrl(value);
  if (!normalizedUrl) return false;
  try {
    const url = new URL(normalizedUrl);
    return /(^|\.)instagram\.com$/i.test(url.hostname) && /^\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function extractImageUrlFromMarkup(markup, baseUrl) {
  const patterns = [
    /<meta[^>]+(?:property|name|itemprop)=["'](?:og:image(?::secure_url)?|twitter:image|image)["'][^>]+content=["']([^"']+)["'][^>]*>/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["'](?:og:image(?::secure_url)?|twitter:image|image)["'][^>]*>/i,
    /<media:content[^>]+url=["']([^"']+)["'][^>]*>/i,
    /<media:thumbnail[^>]+url=["']([^"']+)["'][^>]*>/i,
    /<enclosure[^>]+url=["']([^"']+)["'][^>]*(?:type=["']image\/[^"']+["'])?[^>]*>/i,
    /<img[^>]+(?:data-src|data-original|data-lazy-src)=["']([^"']+)["'][^>]*>/i,
    /<img[^>]+srcset=["']([^"'\s,]+)[^"']*["'][^>]*>/i,
    /<img[^>]+src=["']([^"']+)["'][^>]*>/i,
  ];
  for (const pattern of patterns) {
    const match = String(markup || '').match(pattern);
    const imageUrl = normalizePublicUrl(match?.[1], baseUrl);
    if (imageUrl) return imageUrl;
  }
  return '';
}

function extractImageUrlFromImgTag(tag, baseUrl) {
  const html = String(tag || '');
  const candidates = [
    html.match(/(?:data-src|data-original|data-lazy-src)=["']([^"']+)["']/i)?.[1],
    html.match(/srcset=["']([^"'\s,]+)[^"']*["']/i)?.[1],
    html.match(/src=["']([^"']+)["']/i)?.[1],
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (/^data:image\//i.test(candidate)) continue;
    const imageUrl = normalizePublicUrl(candidate, baseUrl);
    if (!imageUrl) continue;
    const isConfirmedMoviePoster = /cartel\s+de/i.test(html) && /(?:^|\/\/)[^/]*acsta\.net\//i.test(imageUrl);
    if (!isConfirmedMoviePoster && isLikelyWeakCoverImageCandidate(imageUrl, html)) continue;
    return imageUrl;
  }
  return '';
}

function extractMetaContent(markup, names = []) {
  const html = String(markup || '');
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`, 'i'),
      new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]*>`, 'i'),
    ];
    for (const pattern of patterns) {
      const value = decodeBasicEntities(html.match(pattern)?.[1] || '').replace(/\s+/g, ' ').trim();
      if (value) return value;
    }
  }
  return '';
}

function stripNonEditorialMarkup(markup) {
  return String(markup || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ');
}

function extractEditorialArticleMarkup(markup) {
  const html = stripNonEditorialMarkup(markup);
  const articleBlocks = [...html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/gi)]
    .map((match) => match[0])
    .filter((block) => stripHtml(block).replace(/\s+/g, ' ').trim().length >= 160);
  if (articleBlocks.length) return articleBlocks.join('\n');

  const mainBlocks = [...html.matchAll(/<main\b[^>]*>[\s\S]*?<\/main>/gi)]
    .map((match) => match[0])
    .filter((block) => stripHtml(block).replace(/\s+/g, ' ').trim().length >= 220);
  if (mainBlocks.length) return mainBlocks.join('\n');

  const editorialContainerPattern = /<(?:section|div)\b[^>]*(?:class|id)=["'][^"']*(?:article|articulo|noticia|news|post|entry|story|content|contenido|cuerpo|body|main)[^"']*["'][^>]*>[\s\S]*?<\/(?:section|div)>/gi;
  const containerBlocks = [...html.matchAll(editorialContainerPattern)]
    .map((match) => match[0])
    .filter((block) => {
      const text = stripHtml(block).replace(/\s+/g, ' ').trim();
      if (text.length < 220) return false;
      return /<p\b|<figure\b|<h[12]\b|<img\b/i.test(block);
    })
    .slice(0, 3);
  if (containerBlocks.length) return containerBlocks.join('\n');

  return '';
}

function extractSourceArticleText(markup) {
  const html = extractEditorialArticleMarkup(markup) || stripNonEditorialMarkup(markup);
  const blocks = [
    ...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi),
    ...html.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi),
    ...html.matchAll(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi),
  ]
    .map((match) => stripHtml(match[1]))
    .map((text) => decodeBasicEntities(text).replace(/\s+/g, ' ').trim())
    .filter((text) => text.length >= 35)
    .filter((text) => !/(cookies|newsletter|suscr[ií]bete|publicidad|regala esta noticia|añ[aá]denos en google|inicia sesi[oó]n|lee sin l[ií]mites|aceptar|privacidad)/i.test(text));

  const seen = new Set();
  return blocks
    .filter((text) => {
      const key = normalizeText(text).slice(0, 140);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 9)
    .join('\n');
}

function extractImagesFromMarkup(markup, baseUrl, options = {}) {
  const fullHtml = String(markup || '');
  const html = extractEditorialArticleMarkup(fullHtml);
  const images = [];
  const seen = new Set();
  const add = (url, caption = '', source = '') => {
    const normalizedUrl = normalizePublicUrl(url, baseUrl);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    if (isLikelyWeakCoverImageCandidate(normalizedUrl, caption)) return;
    seen.add(normalizedUrl);
    images.push({
      imageUrl: normalizedUrl,
      caption: cleanMarkdownLabel(caption, 'Imagen publicada por la fuente.'),
      source,
    });
  };

  if (options.includeMeta === true && html) {
    const metaImage = extractImageUrlFromMarkup(fullHtml, baseUrl);
    const metaCaption = extractMetaContent(fullHtml, ['og:title', 'twitter:title']);
    let metaFileName = '';
    try {
      metaFileName = decodeURIComponent(new URL(metaImage).pathname.split('/').pop() || '');
    } catch {
      metaFileName = '';
    }
    if (metaFileName && normalizeText(html).includes(normalizeText(metaFileName))) {
      add(metaImage, metaCaption, 'source_article_meta_image');
    }
  }

  if (!html) return images;

  for (const figure of html.matchAll(/<figure\b[\s\S]*?<\/figure>/gi)) {
    const block = figure[0];
    const src = block.match(/<img[^>]+(?:data-src|data-original|data-lazy-src|src)=["']([^"']+)["'][^>]*>/i)?.[1]
      || block.match(/<img[^>]+srcset=["']([^"'\s,]+)[^"']*["'][^>]*>/i)?.[1];
    const caption = stripHtml(block.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1] || '');
    add(src, caption, 'source_article_figure');
  }

  for (const img of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = img[0];
    if (/<(?:svg|use)\b/i.test(tag)) continue;
    const src = tag.match(/(?:data-src|data-original|data-lazy-src|src)=["']([^"']+)["']/i)?.[1]
      || tag.match(/srcset=["']([^"'\s,]+)[^"']*["']/i)?.[1];
    const alt = tag.match(/alt=["']([^"']*)["']/i)?.[1] || '';
    add(src, alt, 'source_article_img');
    if (images.length >= 8) break;
  }

  return images.slice(0, 8);
}

function extractPublicImagesFromFullMarkup(markup, baseUrl) {
  const html = String(markup || '');
  const images = [];
  const seen = new Set();
  const add = (url, caption = '', source = 'public_subject_page_image') => {
    const normalizedUrl = normalizePublicUrl(url, baseUrl);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    if (isLikelyWeakCoverImageCandidate(normalizedUrl, caption)) return;
    seen.add(normalizedUrl);
    images.push({
      imageUrl: normalizedUrl,
      caption: cleanMarkdownLabel(caption, 'Imagen pública relacionada al tema.'),
      source,
    });
  };

  const metaImage = extractImageUrlFromMarkup(html, baseUrl);
  const metaCaption = extractMetaContent(html, ['og:title', 'twitter:title']);
  add(metaImage, metaCaption, 'public_subject_page_meta_image');

  for (const img of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = img[0];
    if (/<(?:svg|use)\b/i.test(tag)) continue;
    const src = tag.match(/(?:data-src|data-original|data-lazy-src|src)=["']([^"']+)["']/i)?.[1]
      || tag.match(/srcset=["']([^"'\s,]+)[^"']*["']/i)?.[1];
    const alt = tag.match(/alt=["']([^"']*)["']/i)?.[1] || '';
    const title = tag.match(/title=["']([^"']*)["']/i)?.[1] || '';
    let fileName = '';
    try {
      fileName = decodeURIComponent(new URL(normalizePublicUrl(src, baseUrl)).pathname.split('/').pop() || '');
    } catch {
      fileName = '';
    }
    add(src, [alt, title, fileName].filter(Boolean).join(' · '), 'public_subject_page_image');
    if (images.length >= 18) break;
  }

  return images.slice(0, 18);
}

function extractEmbedsFromMarkup(markup, baseUrl) {
  const html = String(markup || '');
  const embeds = [];
  const seen = new Set();
  const add = (url, kind) => {
    const normalizedUrl = normalizePublicUrl(url, baseUrl);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    seen.add(normalizedUrl);
    embeds.push({ kind, url: normalizedUrl });
  };

  for (const match of html.matchAll(/https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?/gi)) {
    add(match[0], 'instagram');
  }
  for (const match of html.matchAll(/https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\/[^"'\s<]+\/status\/\d+/gi)) {
    add(match[0], 'x');
  }
  for (const match of html.matchAll(/https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)[^"'\s<]+/gi)) {
    add(match[0], 'youtube');
  }
  return embeds.slice(0, 6);
}

async function enrichResearchItemFromSource(item) {
  const url = normalizePublicUrl(item?.link);
  if (!url || item?.sourceEnriched === true) return item;
  if (isSupabasePostImageUrl(url) || /\.(?:jpe?g|png|webp|gif|mp4|mov)(?:[?#].*)?$/i.test(url)) return item;

  try {
    const response = await fetchWithTimeout(url, 15000, {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
    if ([404, 410].includes(response.status)) {
      return {
        ...item,
        sourceResolutionRejected: true,
        sourceResolutionError: `source_http_${response.status}`,
        sourceHttpStatus: response.status,
        sourceEnriched: true,
      };
    }
    if (!response.ok) {
      return {
        ...item,
        sourceHttpStatus: response.status,
      };
    }
    const contentType = response.headers.get('content-type') || '';
    if (!/html|xml|text/i.test(contentType)) return item;
    const html = await responseTextWithCharset(response);
    const sourceTitle = extractMetaContent(html, ['og:title', 'twitter:title']) || stripHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
    const sourceDescription = extractMetaContent(html, ['og:description', 'twitter:description', 'description']);
    const sourceArticleText = extractSourceArticleText(html);
    const sourcePublishedAt = extractPublishedAtFromSourceHtml(html, sourceTitle || item?.title || '', url);
    const sourceImages = extractImagesFromMarkup(html, url);
    const sourceImage = sourceImages[0]?.imageUrl || '';
    const sourceEmbeds = extractEmbedsFromMarkup(html, url);
    const imageContext = sourceImages.length
      ? `Imágenes detectadas en la fuente:\n${sourceImages.map((image, index) => `${index + 1}. ${image.caption}\nURL: ${image.imageUrl}`).join('\n')}`
      : '';
    const embedContext = sourceEmbeds.length
      ? `Inserciones detectadas en la fuente:\n${sourceEmbeds.map((embed, index) => `${index + 1}. ${embed.kind}: ${embed.url}`).join('\n')}`
      : '';
    const contextParts = [
      item.description,
      sourceTitle ? `Título original de la fuente: ${sourceTitle}.` : '',
      sourcePublishedAt ? `Fecha real publicada por la fuente: ${sourcePublishedAt}.` : '',
      sourceDescription ? `Descripción de la fuente: ${sourceDescription}.` : '',
      sourceArticleText ? `Contexto ampliado leído en la fuente:\n${sourceArticleText}` : '',
      imageContext,
      embedContext,
    ].filter(Boolean);
    return {
      ...item,
      description: contextParts.join('\n\n').slice(0, 11000),
      imageUrl: item.imageUrl || sourceImage,
      sourceImages,
      sourceEmbeds,
      sourceTitle,
      sourceDescription,
      sourceArticleText,
      sourcePublishedAt,
      publishedAt: sourcePublishedAt || item.publishedAt,
      sourceEnriched: true,
    };
  } catch (error) {
    console.warn(`No se pudo enriquecer la fuente principal (${url}): ${error.message}`);
    return item;
  }
}

async function enrichResearchItemsFromSources(items = []) {
  const enriched = [];
  for (let index = 0; index < items.length; index += 1) {
    const originalItem = { ...(items[index] || {}) };
    const item = { ...(items[index] || {}) };
    const originalUrl = normalizePublicUrl(item?.link || item?.sourceUrl);
    const finalSourceUrl = await resolveFinalSourceUrl(item?.link || item?.sourceUrl);
    const finalUrlChanged = Boolean(finalSourceUrl && finalSourceUrl !== originalUrl);
    if (finalSourceUrl && finalSourceUrl !== item?.link) {
      item.link = finalSourceUrl;
      item.sourceUrl = finalSourceUrl;
      item.sourceName = inferSourceNameFromUrl(finalSourceUrl, item.sourceName || item.title || 'Fuente consultada');
      item.sourceResolvedFromGoogleNews = isNewsGoogleUrl(originalUrl);
      item.originalPublishedAt = item.publishedAt || '';
    }
    const enrichedItem = (finalUrlChanged || index === 0 || !item?.description || !item?.imageUrl)
      ? await enrichResearchItemFromSource(item)
      : item;
    if (finalUrlChanged && !resolvedSourceMatchesOriginalItem(originalItem, enrichedItem)) {
      console.warn(`Fonte final rejeitada por não confirmar a pauta: ${originalItem.title || originalUrl} -> ${finalSourceUrl}`);
      enriched.push({
        ...enrichedItem,
        sourceResolutionRejected: true,
        sourceResolutionError: 'resolved_url_mismatch',
        originalSourceUrl: originalUrl,
      });
      continue;
    }
    enriched.push(enrichedItem);
  }
  return enriched;
}

function mapTopicToDbCategory(topic) {
  const normalized = String(topic || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const startsWithTopic = (topicName) => normalized === topicName || normalized.startsWith(`${topicName} `);
  if (/\b(?:pisa|informe pisa|lomloe|evaluacion educativa|resultados educativos|rendimiento escolar)\b/.test(normalized)) {
    return 'educacion';
  }
  const declaredTopic = ['noticias', 'deporte', 'salud', 'comercio', 'fiestas', 'opinion', 'politica', 'sucesos', 'cultura', 'educacion', 'tecnologia', 'juegos', 'curiosidad', 'curiosidade', 'curiosidades']
    .find((topicName) => startsWithTopic(topicName));
  const signalText = declaredTopic ? normalized.slice(declaredTopic.length).trim() : normalized;

  const countSignalMatches = (pattern) => (signalText.match(pattern) || []).length;
  const newsMatches = countSignalMatches(/\b(actualidad|aviso|alerta|obra|trafico|servicio publico|municipal|vecinos)\b/gi);
  const sportMatches = countSignalMatches(/\b(deporte|deportivo|futbol|baloncesto|club|campeonato|torneo|liga|carrera|maraton|media maraton|atletismo|competicion)\b/gi);
  const healthMatches = countSignalMatches(/\b(salud|sanidad|sanitario|hospital|centro de salud|consultorio|farmacia|bienestar|vacuna|medico|enfermeria)\b/gi);
  const commerceMatches = countSignalMatches(/\b(comercio|comercial|empresa|empleo|hosteleria|turismo|tienda|mercado|negocio|autonomo|industria|economia local)\b/gi);
  const politicsMatches = countSignalMatches(/\b(politica|ayuntamiento|pleno|alcalde|alcaldesa|concejal|gobierno|asamblea|mocion|iu-verdes|pp|psoe|vox|podemos)\b/gi);
  const incidentsMatches = countSignalMatches(/\b(suceso|sucesos|policia|guardia civil|112|accidente|incendio|rescate|detenido|emergencia|seguridad)\b/gi);
  const cultureMatches = countSignalMatches(/\b(fiesta|fiestas|feria|cultura|agenda|evento|concierto|procesion|tradicion|ocio|novedades|programacion|festival|cine|cartelera|pelicula|peliculas|proyeccion|sesion|estreno|largometraje|toros|taurino|corrida|puerta grande)\b/gi);
  const educationMatches = countSignalMatches(/\b(educacion|ensenanza|colegio|instituto|escuela|universidad|alumno|alumna|alumnos|alumnas|alumnado|estudiante|estudiantes|profesor|profesora|profesores|profesorado|docente|docentes|absentismo|formacion|pisa|lomloe|informe pisa|evaluacion educativa|resultados educativos|rendimiento escolar)\b/gi);
  const techMatches = countSignalMatches(/\b(tecnologia|innovacion|digital|ciber|ia|inteligencia artificial|app|software)\b/gi);
  const gamesMatches = countSignalMatches(/\b(juego|juegos|gaming|videojuego|e-?sports|ajedrez)\b/gi);
  const curiosityMatches = countSignalMatches(/\b(curiosidad|curiosidade|curiosidades|curioso|origen|nombre|toponimia|historia local|sabias que|sabias)\b/gi);
  const opinionMatches = countSignalMatches(/\b(opinion|columna|analisis|articulo)\b/gi);

  const scores = {
    noticias: newsMatches * 14,
    deporte: sportMatches * 18,
    salud: healthMatches * 18,
    comercio: commerceMatches * 16,
    politica: politicsMatches * 18,
    sucesos: incidentsMatches * 20,
    cultura: cultureMatches * 16,
    educacion: educationMatches * 16,
    tecnologia: techMatches * 16,
    juegos: gamesMatches * 16,
    curiosidade: curiosityMatches * 18,
    opinion: opinionMatches * 12,
  };
  if (declaredTopic === 'opinion') scores.opinion += 24;

  const declaredCategory = {
    noticias: 'noticias',
    deporte: 'deporte',
    salud: 'salud',
    comercio: 'comercio',
    fiestas: 'cultura',
    politica: 'politica',
    sucesos: 'sucesos',
    cultura: 'cultura',
    educacion: 'educacion',
    tecnologia: 'tecnologia',
    juegos: 'juegos',
    curiosidad: 'curiosidade',
    curiosidade: 'curiosidade',
    curiosidades: 'curiosidade',
  }[declaredTopic];
  if (declaredCategory) scores[declaredCategory] += 24;

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (ranked[0]?.[1] > 0) return ranked[0][0];
  return declaredCategory || 'noticias';
}

function getPool() {
  if (!DATABASE_URL) return null;
  return new Pool({
    connectionString: DATABASE_URL,
    ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
    max: 1,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 5000,
    allowExitOnIdle: true,
  });
}

async function queryWithRetry(pool, queryText, params = [], label = 'consulta') {
  const attempts = Number.isFinite(DB_QUERY_RETRY_ATTEMPTS) && DB_QUERY_RETRY_ATTEMPTS > 0
    ? DB_QUERY_RETRY_ATTEMPTS
    : 5;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await pool.query(queryText, params);
    } catch (error) {
      if (attempt >= attempts || !isTransientDatabaseError(error)) {
        throw error;
      }

      const waitMs = (attempt * 1500) + crypto.randomInt(250, 1250);
      console.warn(`Banco ocupado em ${label}; nova tentativa ${attempt + 1}/${attempts} em ${waitMs}ms.`);
      await sleep(waitMs);
    }
  }

  throw new Error(`Falha inesperada ao executar ${label}.`);
}

async function fetchWithTimeout(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/rss+xml, application/xml, text/xml, text/html;q=0.8',
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
  } finally {
    clearTimeout(timeout);
  }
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

function extractFeedItems(xml, sourceName, sourceUrl, sourceTier) {
  const blocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>|<entry\b[\s\S]*?<\/entry>/gi)]
    .map((match) => match[0])
    .slice(0, 8);
  return blocks.map((block) => {
    const title = stripHtml((block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/^<!\[CDATA\[|\]\]>$/g, ''));
    const link = stripHtml(block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i)?.[1] || block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] || sourceUrl);
    const description = stripHtml((block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] || block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i)?.[1] || '').replace(/^<!\[CDATA\[|\]\]>$/g, ''));
    const publishedAt = stripHtml(block.match(/<(pubDate|published|updated)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] || '');
    const imageUrl = extractImageUrlFromMarkup(block, sourceUrl);
    return { sourceName, sourceUrl, sourceTier, title, link, description, publishedAt, imageUrl };
  }).filter((item) => item.title.length > 12);
}

function extractHtmlItems(html, sourceName, sourceUrl, sourceTier) {
  if (/SensaCine Cine de Verano de Archena/i.test(sourceName)) {
    const sourceHtml = String(html || '');
    const movieBlocks = [...sourceHtml.matchAll(/<div\b[^>]+class=["'][^"']*movie-card-theater[^"']*["'][\s\S]*?(?=<div\b[^>]+class=["'][^"']*movie-card-theater[^"']*["']|$)/gi)]
      .map((match) => match[0]);
    const blocks = movieBlocks.length ? movieBlocks : [sourceHtml];
    const seen = new Set();
    const items = [];
    for (const block of blocks) {
      const movieTitle = stripHtml(block.match(/<a[^>]+class=["'][^"']*meta-title-link[^"']*["'][^>]*>([\s\S]*?)<\/a>/i)?.[1]
        || block.match(/<h2 class="meta-title">[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i)?.[1]
        || '');
      if (!movieTitle) continue;
      const synopsis = stripHtml(block.match(/<div class="synopsis">([\s\S]*?)<\/div>\s*<\/div>/i)?.[1] || '');
      const posterTag = block.match(/<figure\b[\s\S]*?<img\b[^>]*>/i)?.[0]
        || block.match(/<img\b[^>]+class=["'][^"']*thumbnail-img[^"']*["'][^>]*>/i)?.[0]
        || '';
      const imageUrl = extractImageUrlFromImgTag(posterTag, sourceUrl);
      const showtimes = [...block.matchAll(/data-showtime-time=["']([^"']+)["'][\s\S]*?<span class="showtimes-hours-item-value">([^<]+)<\/span>/gi)];
      for (const match of showtimes) {
        const showtime = new Date(match[1]);
        if (Number.isNaN(showtime.getTime())) continue;
        const dateKey = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Europe/Madrid',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(showtime);
        const dateText = new Intl.DateTimeFormat('es-ES', {
          dateStyle: 'long',
          timeZone: 'Europe/Madrid',
        }).format(showtime);
        const timeText = new Intl.DateTimeFormat('es-ES', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'Europe/Madrid',
        }).format(showtime);
        const movieKey = extractCinemaMovieKey(`Cine de Verano de Archena ${movieTitle}`) || slugify(movieTitle).slice(0, 80);
        const title = `Cine de Verano de Archena proyecta ${movieTitle} el ${dateText} a las ${timeText}`;
        const uniqueKey = `${movieKey}-${dateKey}-${timeText}`;
        if (seen.has(uniqueKey)) continue;
        seen.add(uniqueKey);
        items.push({
          sourceName,
          sourceUrl,
          sourceTier,
          title,
          link: `${sourceUrl.replace(/#.*$/, '')}#shwt_date=${dateKey}&movie=${movieKey}`,
          description: `${movieTitle} figura en la cartelera del Cine de Verano de Archena para el ${dateText} a las ${timeText}. ${synopsis}`,
          publishedAt: new Date().toISOString(),
          imageUrl,
        });
      }
    }
    return items;
  }
  const titleMatches = [...html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]{20,240}?)<\/a>/gi)]
    .slice(0, 60)
    .map((match) => {
      const link = new URL(match[1], sourceUrl).toString();
      return {
        sourceName,
        sourceUrl,
        sourceTier,
        title: stripHtml(match[2]),
        link,
        description: '',
        publishedAt: inferPublishedAtFromUrl(link),
        imageUrl: '',
      };
    })
    .filter((item) => item.title.length >= 30 && !/cookie|privacy|newsletter|login|subscribe/i.test(item.title));
  const seen = new Set();
  return titleMatches.filter((item) => {
    const key = `${item.title}|${item.link}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 6);
}

async function discoverItemsForSource([sourceName, sourceUrl, sourceTier = 'brand_marketing']) {
  const candidates = [
    `${sourceUrl.replace(/\/+$/, '')}/feed/`,
    `${sourceUrl.replace(/\/+$/, '')}/rss/`,
    `${sourceUrl.replace(/\/+$/, '')}/feed.xml`,
    sourceUrl,
  ];
  for (const candidate of candidates) {
    try {
      const response = await fetchWithTimeout(candidate);
      if (!response.ok) continue;
      const text = await responseTextWithCharset(response);
      const items = /<rss|<feed|<item|<entry/i.test(text)
        ? extractFeedItems(text, sourceName, sourceUrl, sourceTier)
        : extractHtmlItems(text, sourceName, sourceUrl, sourceTier);
      if (items.length) return items;
    } catch {
      // Segue para a próxima variação de feed.
    }
  }
  return [];
}

async function collectResearchItemWindows() {
  const batches = await Promise.allSettled(SOURCES.map(discoverItemsForSource));
  const items = batches.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  const primaryMinutes = getPrimaryRecentNewsWindowMinutes();
  const fallbackMinutes = getFallbackRecentNewsWindowMinutes();
  const primaryItems = dedupeAndRankResearchItems(items.filter((item) => isFromNewsWindow(item, primaryMinutes)));
  const fallbackItems = fallbackMinutes > primaryMinutes
    ? dedupeAndRankResearchItems(items.filter((item) => isFromNewsWindow(item, fallbackMinutes)))
    : primaryItems;

  console.log(`Fontes visitadas: ${SOURCES.length}. Pautas com data na janela recente (${formatRecentNewsWindowLabel(primaryMinutes)}): ${primaryItems.length}. Fallback (${formatRecentNewsWindowLabel(fallbackMinutes)}): ${fallbackItems.length}.`);
  return {
    primary: { minutes: primaryMinutes, label: formatRecentNewsWindowLabel(primaryMinutes), items: primaryItems },
    fallback: { minutes: fallbackMinutes, label: formatRecentNewsWindowLabel(fallbackMinutes), items: fallbackItems },
  };
}

async function sourceAlreadyUsed(pool, url) {
  if (!pool || !url) return false;
  const { rows } = await queryWithRetry(pool,
    "select 1 from public.posts where editorial_meta->>'primaryUrl' = $1 and deleted_at is null limit 1",
    [url],
    'verificação de fonte usada',
  );
  return rows.length > 0;
}

async function fetchUsedSourceUrls(pool) {
  if (!pool) return new Set();
  const { rows } = await queryWithRetry(pool,
    `
    select distinct editorial_meta->>'primaryUrl' as url
    from public.posts
    where deleted_at is null
      and editorial_meta ? 'primaryUrl'
      and editorial_meta->>'primaryUrl' is not null
      and created_at >= now() - interval '90 days'
    `,
    [],
    'fontes ja usadas',
  );
  return new Set(rows.map((row) => normalizePublicUrl(row.url)).filter(Boolean));
}

async function fetchUsedCoverImageKeys(pool) {
  if (!pool) return new Set();
  const { rows } = await queryWithRetry(pool,
    `
    select image_url, editorial_meta->>'coverImageOriginalUrl' as original_url
    from public.posts
    where deleted_at is null
      and status in (
        'published'::public.post_status,
        'scheduled'::public.post_status,
        'pending_review'::public.post_status,
        'draft'::public.post_status
      )
      and coalesce(created_at, published_at, now()) >= now() - interval '180 days'
    `,
    [],
    'capas ja usadas',
  );
  const keys = new Set();
  for (const row of rows) {
    const imageKey = normalizeCoverImageIdentityUrl(row.image_url);
    const originalKey = normalizeCoverImageIdentityUrl(row.original_url);
    if (imageKey) keys.add(imageKey);
    if (originalKey) keys.add(originalKey);
  }
  return keys;
}

async function fetchRecentTopics(pool) {
  if (!pool) return [];
  const lookbackDays = Number.isFinite(PORTAL_TOPIC_DEDUP_LOOKBACK_DAYS) && PORTAL_TOPIC_DEDUP_LOOKBACK_DAYS > 0
    ? Math.min(PORTAL_TOPIC_DEDUP_LOOKBACK_DAYS, 365)
    : 90;
  const resultLimit = Number.isFinite(PORTAL_TOPIC_DEDUP_LIMIT) && PORTAL_TOPIC_DEDUP_LIMIT > 0
    ? Math.min(PORTAL_TOPIC_DEDUP_LIMIT, 500)
    : 250;
  const { rows } = await queryWithRetry(pool,
    `
    select
      title,
      summary,
      category,
      tags,
      editorial_meta->>'primaryUrl' as primary_url,
      left(coalesce(content::text, ''), 5000) as content_text
    from public.posts
    where deleted_at is null
      and status in ('published'::public.post_status, 'scheduled'::public.post_status, 'draft'::public.post_status, 'pending_review'::public.post_status)
      and coalesce(published_at, created_at) >= now() - ($1::text || ' days')::interval
    order by coalesce(published_at, created_at) desc
    limit $2
    `,
    [lookbackDays, resultLimit],
    'temas recentes',
  );
  return rows.map((row) => [
    row.title || '',
    row.summary || '',
    row.category || '',
    Array.isArray(row.tags) ? row.tags.join(' ') : '',
    row.primary_url || '',
    row.content_text || '',
  ].filter(Boolean).join(' ')).filter(Boolean);
}

async function findActivePostTopicDuplicate(pool, post) {
  if (!pool || !post) return null;
  try {
    const { rows } = await queryWithRetry(pool,
      `
      with candidate as (
        select
          public.asnoticias_active_post_topic_key(
            $1,
            $2,
            $3::public.post_category,
            $4::text[],
            $5::jsonb
          ) as topic_key,
          public.asnoticias_primary_source_key(
            $1,
            $2,
            $5::jsonb
          ) as source_key
      )
      select
        post.id,
        post.title,
        candidate.topic_key,
        candidate.source_key
      from candidate
      join public.posts post on post.deleted_at is null
      where (candidate.topic_key is not null or candidate.source_key is not null)
        and post.status in (
          'draft'::public.post_status,
          'pending_review'::public.post_status,
          'scheduled'::public.post_status,
          'published'::public.post_status
        )
        and coalesce(post.published_at, post.created_at) >= now() - interval '120 days'
        and (
          (
            candidate.topic_key is not null
            and public.asnoticias_active_post_topic_key(post.title, post.summary, post.category, post.tags, post.editorial_meta) = candidate.topic_key
          )
          or (
            candidate.source_key is not null
            and public.asnoticias_primary_source_key(post.title, post.summary, post.editorial_meta) = candidate.source_key
          )
        )
      order by coalesce(post.published_at, post.created_at) desc
      limit 1
      `,
      [
        post.title || '',
        post.summary || '',
        post.category || 'noticias',
        Array.isArray(post.tags) ? post.tags : [],
        JSON.stringify(post.editorial_meta || {}),
      ],
      'verificação de duplicidade ativa por chave editorial',
    );
    return rows[0] || null;
  } catch (error) {
    if (/asnoticias_active_post_topic_key|does not exist|undefined_function|42883/i.test(String(error?.message || error))) {
      console.warn('Trava geral de topicKey ainda não disponível no banco; seguindo com dedupe local.');
      return null;
    }
    throw error;
  }
}

function buildTopicDuplicateCandidateFromArticle(article, researchItems) {
  const title = String(article?.title || '').trim();
  const summary = String(article?.summary || article?.subtitle || '').trim();
  const territory = resolveArticleTerritory(article, researchItems);
  const tags = sanitizeArticleTags(article, researchItems, territory);
  const category = mapTopicToDbCategory([article?.categoryTopic, title, summary, ...tags].join(' '));
  const consultedSources = normalizeConsultedSources(article, researchItems);
  const primaryPublicSource = pickPrimaryPublicSource(article, researchItems, consultedSources);
  return {
    title,
    summary,
    category,
    tags,
    editorial_meta: {
      territory,
      primarySource: primaryPublicSource.name || article?.primarySourceName || '',
      primaryUrl: primaryPublicSource.url || article?.primarySourceUrl || '',
    },
  };
}

async function fetchTodayRadarSuggestions(pool, usedSourceUrls) {
  if (!pool) return [];
  const lookbackMinutes = Number.isFinite(RECENT_NEWS_FALLBACK_WINDOW_MINUTES) && RECENT_NEWS_FALLBACK_WINDOW_MINUTES > 0
    ? RECENT_NEWS_FALLBACK_WINDOW_MINUTES
    : 1440;
  const { rows } = await queryWithRetry(pool,
    `
    select *
    from public.editorial_suggestions
    where status = 'new'
      and coalesce(generation_status, 'idle') = 'idle'
      and source_url is not null
      and source_url <> ''
      and source_published_at is not null
      and source_published_at >= now() - ($1::text || ' minutes')::interval
      and (source_published_at at time zone $3)::date >= ((now() at time zone $3)::date - 1)
      and (source_published_at at time zone $3)::date <= (now() at time zone $3)::date
      and score > $2
    order by
      is_favorite desc,
      case
        when concat_ws(' ', title, summary, category, territory) ~* '(muere|muerte|fallece|fallecid[oa]|muert[ao]|sin vida|cad[aá]ver|herid[oa][[:space:]]+grave|grave(?:mente)?[[:space:]]+herid[oa]|accidente|atropello|colisi[oó]n|incendio|explosi[oó]n|112|emergencia|evacuaci[oó]n|alerta roja|alerta naranja|DANA|temporal|inundaci[oó]n|riesgo extremo)' then 220
        when concat_ws(' ', title, summary, category, territory) ~* '(detenid[oa]|polic[ií]a|guardia civil|homicidio|agresi[oó]n|violencia|terremoto|temblor|sismo|magnitud)' then 170
        else 0
      end desc,
      case
        when territory = 'Archena' then 140
        when territory in ('Abarán', 'Blanca', 'Cieza', 'Ricote', 'Ojós', 'Ulea', 'Villanueva del Río Segura', 'Ceutí', 'Lorquí', 'Molina de Segura', 'Alguazas', 'Las Torres de Cotillas') then 110
        when territory in ('Murcia', 'Murcia ciudad') then 58
        when territory = 'Región de Murcia' then 52
        when territory = 'España' then 34
        when territory = 'Europa' then 28
        else 0
      end desc,
      source_published_at desc,
      score desc,
      discovered_at desc
    limit 30
    `,
    [lookbackMinutes, Number.isFinite(EDITORIAL_AI_TRIAGE_MIN_SCORE) ? EDITORIAL_AI_TRIAGE_MIN_SCORE : 50, EDITORIAL_SOURCE_DATE_TIME_ZONE],
    'pautas recentes do radar',
  );
  const seen = new Set();
  return rows.filter((suggestion) => {
    const url = normalizePublicUrl(suggestion.source_url);
    if (!url || isTechnicalReferenceUrl(url) || usedSourceUrls.has(url) || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

async function fetchPendingAutomatedArrivalSuggestions(pool) {
  const { rows } = await queryWithRetry(
    pool,
    `
    select *
    from public.editorial_suggestions
    where status = 'new'
      and generated_post_id is null
      and (
        coalesce(generation_status, 'idle') = 'idle'
        or (
          generation_status = 'failed'
          and generation_error = 'openai_quota_exhausted'
        )
      )
      and coalesce(generation_options->>'trigger', '') in ('email_arrival', 'official_source_update')
      and created_at >= now() - interval '36 hours'
      and score > $1
    order by created_at asc, score desc
    `,
    [EDITORIAL_AI_TRIAGE_MIN_SCORE],
    'pautas automáticas pendentes',
  );
  return rows || [];
}

function topicAlreadyCovered(item, recentTopics) {
  const itemText = `${item.title || ''} ${item.description || ''} ${item.sourceName || ''}`;
  return recentTopics.some((topic) => isClearlyDuplicateTopic(itemText, topic));
}

function articleAlreadyCovered(article, recentTopics) {
  const articleText = [
    article.title,
    article.subtitle,
    article.summary,
    Array.isArray(article.tags) ? article.tags.join(' ') : '',
    Array.isArray(article.content) ? article.content.join(' ') : '',
    article.primarySourceUrl,
    article.primarySourceName,
    ...(Array.isArray(article.consultedSources) ? article.consultedSources.flatMap((source) => [source?.name, source?.url]) : []),
  ].filter(Boolean).join(' ');
  if (!articleText.trim()) return false;
  return recentTopics.some((topic) => isStrongPublishedTopicDuplicate(articleText, topic));
}

async function dedupeCandidateTopicsForGeneration(pool, items) {
  const clusters = [];
  for (const item of items) {
    let cluster = clusters.find((candidateCluster) => candidateCluster.some((candidate) => isSameCandidateTopic(candidate, item)));
    if (!cluster) {
      cluster = [];
      clusters.push(cluster);
    }
    cluster.push(item);
  }

  const selected = [];
  for (const cluster of clusters) {
    const rankedCluster = [...cluster].sort((a, b) => {
      const sourceTierDelta = scoreSourceTier(b?.sourceTier) - scoreSourceTier(a?.sourceTier);
      if (sourceTierDelta) return sourceTierDelta;
      return scoreResearchItem(b) - scoreResearchItem(a);
    });
    const winner = rankedCluster[0];
    selected.push(winner);
    for (const loser of rankedCluster.slice(1)) {
      if (!loser?.suggestionId) continue;
      await markManualSuggestionFailed(pool, loser.suggestionId, `duplicate_candidate_kept:${winner.title || winner.link || 'selected_candidate'}`);
    }
  }
  return selected.sort((a, b) => scoreResearchItem(b) - scoreResearchItem(a));
}

const AUTOMATION_CONCRETE_TOPIC_PATTERN = /(ayuntamiento|municipal|pleno|obra|servicio|aviso|alerta|suceso|polic[ií]a|guardia civil|112|accidente|incendio|rescate|tr[aá]fico|carretera|contrato|adjudica|conservaci[oó]n|corte|salud|sanidad|hospital|centro de salud|deporte|f[uú]tbol|club|campeonato|carrera|fiesta|feria|festival|cartel|programaci[oó]n|m[uú]sica|musical|grupo|banda|actuaci[oó]n|actuaciones|re[uú]ne|reune|cultura|agenda|evento|concierto|cine de verano|cine aroca|cartelera|pel[ií]cula|peliculas|películas|proyecci[oó]n|sesi[oó]n|estreno|educaci[oó]n|ense[ñn]anza|colegio|instituto|universidad|alumnado|alumn(?:o|a|os|as)|estudiantes?|profesorado|docentes?|pisa|lomloe|informe|estudio|ranking|datos?|resultados?|evaluaci[oó]n|evaluaciones|absentismo|comercio|empleo|empresa|hosteler[ií]a|turismo|ayuda|subvenci[oó]n|convocatoria|inversi[oó]n|abre|abierto|renueva|presenta|anuncia|publica|convoca|aprueba|inicia|finaliza|suspende|cancela)/i;
const AUTOMATION_ABSTRACT_TOPIC_PATTERN = /(reflexi[oó]n|opini[oó]n|ensayo|manual|gu[ií]a|consejos|tendencias|balance|resumen|historia de|efem[eé]ride|sin fecha|atemporal|rumor|trasciende sin confirmar)/i;

function hasConcreteAutomationSubject(article) {
  const text = [
    article.title,
    article.subtitle,
    article.summary,
    article.primarySourceName,
    article.primarySourceUrl,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].join(' ');
  const hasConcreteTerm = AUTOMATION_CONCRETE_TOPIC_PATTERN.test(text) || isRegionalEducationOrDataTopic(text);
  const hasStrategicRelevance = hasStrategicPortalRelevance(text);
  const isAbstract = AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text) && !isRegionalEducationOrDataTopic(text);
  return hasConcreteTerm && hasStrategicRelevance && !isAbstract && !isOutOfCoverageLocalTopic(article);
}

function hasConcreteResearchSubject(item) {
  const text = [
    item.title,
    item.description,
    item.link,
  ].join(' ');
  const hasConcreteTerm = AUTOMATION_CONCRETE_TOPIC_PATTERN.test(text) || isRegionalEducationOrDataTopic(text);
  const hasStrategicRelevance = hasStrategicPortalRelevance(text);
  const isAbstract = AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text) && !isRegionalEducationOrDataTopic(text);
  return hasConcreteTerm && hasStrategicRelevance && !isAbstract && !isOutOfCoverageLocalTopic(item);
}

function hasTriageableResearchSubject(item) {
  const text = [
    item.title,
    item.description,
    item.link,
  ].join(' ');
  const hasNamedSubject = hasStrategicPortalRelevance(text);
  const hasBusinessSignal = /(noticia|actualidad|municipal|servicio|deporte|salud|comercio|fiesta|evento|agenda|cine de verano|cine aroca|cartelera|pel[ií]cula|proyecci[oó]n|sesi[oó]n|estreno|empleo|turismo|suceso|aviso|alerta|educaci[oó]n|ense[ñn]anza|colegio|instituto|universidad|alumnado|alumn(?:o|a|os|as)|estudiantes?|profesorado|pisa|lomloe|informe|estudio|ranking|datos?|resultados?|evaluaci[oó]n|ayuntamiento|murcia|archena|molina de segura|valle de ricote)/i.test(text);
  const isColdAbstract = AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text) && !hasKnownEnterpriseSubject(text) && !isRegionalEducationOrDataTopic(text);
  return hasNamedSubject && hasBusinessSignal && !isColdAbstract;
}

function compactResearchItemForAiTriage(item, index) {
  const url = normalizePublicUrl(item?.link || item?.sourceUrl);
  const territory = normalizeTerritoryLabel(item?.territory || inferItemTerritory(item));
  const publishedAt = parsePublishedAt(item?.publishedAt) || parsePublishedAt(item?.source_published_at) || 0;
  return {
    id: String(index + 1),
    url,
    title: cleanMarkdownLabel(item?.title || item?.sourceTitle || '', '').slice(0, 180),
    sourceName: cleanMarkdownLabel(item?.sourceName || '', '').slice(0, 80),
    sourceTier: String(item?.sourceTier || '').slice(0, 40),
    territory: territory || 'Interés general',
    category: cleanMarkdownLabel(item?.category || '', '').slice(0, 40),
    score: Math.round(scoreResearchItem(item)),
    diversityPenalty: Number.isFinite(item?.diversityPenalty) ? Math.round(item.diversityPenalty) : 0,
    publishedAt: publishedAt ? new Date(publishedAt).toISOString() : '',
    summary: cleanMarkdownLabel(item?.description || item?.sourceDescription || '', '').slice(0, 280),
  };
}

function parseAiTriagePayload(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.decisions) ? parsed.decisions : [];
  } catch {
    const jsonText = extractFirstJsonObject(raw);
    if (!jsonText) return [];
    try {
      const parsed = JSON.parse(jsonText);
      return Array.isArray(parsed?.decisions) ? parsed.decisions : [];
    } catch {
      return [];
    }
  }
}

function extractFirstJsonObject(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{');
  if (start < 0) return '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < raw.length; index += 1) {
    const char = raw[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return raw.slice(start, index + 1);
    }
  }
  return '';
}

async function triageResearchItemsWithAi(pool, items, recentTopics = []) {
  if (EDITORIAL_AI_TRIAGE_DISABLED || !OPENAI_API_KEY) {
    return items.sort((a, b) => scoreResearchItem(b) - scoreResearchItem(a));
  }

  const maxItems = Number.isFinite(EDITORIAL_AI_TRIAGE_MAX_ITEMS) && EDITORIAL_AI_TRIAGE_MAX_ITEMS > 0
    ? EDITORIAL_AI_TRIAGE_MAX_ITEMS
    : 24;
  const ranked = [...items].sort((a, b) => scoreResearchItem(b) - scoreResearchItem(a));
  const compactItems = ranked.slice(0, maxItems).map(compactResearchItemForAiTriage);
  const recentContext = recentTopics.slice(0, 30).map((title, index) => `${index + 1}. ${title}`).join('\n') || 'Sin temas recientes.';
  const prompt = `
Actúa como editor jefe de AS Noticias. No escribas artículos. Solo clasifica pautas candidatas para decidir cuáles merecen gastar generación de noticia.

Cobertura editorial:
- Solo aprueba pautas con prioridad editorial real superior a ${Number.isFinite(EDITORIAL_AI_TRIAGE_MIN_SCORE) ? EDITORIAL_AI_TRIAGE_MIN_SCORE : 50}/100; una pauta local, curiosa o rutinaria no basta si no aporta impacto público, relevancia social o interés general claro.
- Prioridad máxima: Archena.
- Prioridad alta: Abarán, Blanca, Cieza, Ricote, Ojós, Ulea, Villanueva del Río Segura, Ceutí, Lorquí, Molina de Segura, Alguazas y Las Torres de Cotillas.
- Murcia ciudad y Región de Murcia solo si el tema tiene impacto real para lectores del Valle del Segura o interés regional claro.
- Aprueba como factual una apertura comercial concreta en un pueblo cubierto, un casting/rodaje con fecha o mes definido en la Región, avisos AEMET vigentes, servicios municipales, eventos locales con fecha y datos económicos recientes con fuente pública.
- Aprueba como factual informes, rankings o resultados educativos recientes, como PISA o LOMLOE, cuando hablen de la Región de Murcia, Murcia o España con fuente pública directa.
- España y Europa solo si es una noticia fuerte, factual, relevante o curiosa para la audiencia local.
- Rechaza noticias locales de municipios fuera de la lista cuando sean obras, fiestas, tráfico, sucesos menores o agenda sin impacto regional.
- Rechaza duplicados solo cuando el mismo hecho ya esté cubierto en AS Noticias o cuando haya dos candidatos sobre el mismo hecho; en ese caso debe quedar aprobado el mejor candidato, no rechazar todo el grupo.
- Rechaza galerías puras sin hecho noticioso, titulares genéricos, agregadores sin asunto claro, opinión, efemérides flojas y temas sin fecha/fuente concreta.
- Rechaza pautas antiguas: para publicación automática la fecha real de la fuente debe ser de hoy o, como máximo, de ayer. Prioriza siempre lo publicado hoy.
- No fuerces Archena ni ningún pueblo si la fuente no lo sustenta.
- Si una pauta llega con "diversityPenalty" mayor que 0, trátala con más exigencia: solo apruébala si el hecho es claramente relevante, reciente y aporta algo que no esté dominando ya el portal.

Devuelve JSON válido con este formato:
{
  "decisions": [
    {
      "id": "1",
      "url": "https://...",
      "decision": "approve" o "reject",
      "priority": 0-100,
      "territory": "territorio correcto",
      "category": "noticias|politica|sucesos|deporte|salud|comercio|cultura|educacion|tecnologia|juegos|opinion",
      "reason": "motivo editorial breve"
    }
  ]
}

Pautas candidatas:
${JSON.stringify(compactItems, null, 2)}

Temas recientes que NO se deben duplicar:
${recentContext}
`;

  try {
    const response = await fetchOpenAiWithRetry('triagem editorial compacta', 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_TRIAGE_MODEL,
        reasoning_effort: OPENAI_TRIAGE_REASONING_EFFORT,
        messages: [
          { role: 'system', content: 'Eres editor jefe local. Responde solo JSON válido, sin markdown.' },
          { role: 'user', content: prompt },
        ],
        response_format: { type: 'json_object' },
      }),
    }, OPENAI_TEXT_RETRY_ATTEMPTS);
    const payload = await response.json();
    const decisions = parseAiTriagePayload(payload.choices?.[0]?.message?.content || '');
    const byKey = new Map();
    for (const decision of decisions) {
      const id = String(decision?.id || '').trim();
      const url = normalizePublicUrl(decision?.url || '');
      if (id) byKey.set(`id:${id}`, decision);
      if (url) byKey.set(`url:${url}`, decision);
    }

    const approved = [];
    const rejectedSuggestions = [];
    for (let index = 0; index < compactItems.length; index += 1) {
      const compact = compactItems[index];
      const item = ranked[index];
      const decision = byKey.get(`id:${compact.id}`) || byKey.get(`url:${compact.url}`);
      if (!decision) {
        rejectedSuggestions.push([item, 'ai_triage_no_decision']);
        continue;
      }
      const approvedByAi = String(decision.decision || '').toLowerCase() === 'approve';
      const priority = Number.parseInt(decision.priority || '0', 10);
      if (approvedByAi && Number.isFinite(priority) && priority > EDITORIAL_AI_TRIAGE_MIN_SCORE) {
        approved.push({
          ...item,
          territory: normalizeTerritoryLabel(decision.territory || item.territory || inferItemTerritory(item)) || item.territory,
          category: mapTopicToDbCategory([decision.category, item.category, item.title, item.description].filter(Boolean).join(' ')),
          aiTriagePriority: priority,
          aiTriageReason: cleanMarkdownLabel(decision.reason || '', '').slice(0, 300),
        });
      } else {
        rejectedSuggestions.push([item, `ai_triage_rejected:${cleanMarkdownLabel(decision.reason || 'sin prioridad editorial suficiente', '').slice(0, 180)}`]);
      }
    }

    console.log(`Triagem GPT: ${compactItems.length} candidato(s), ${approved.length} aprovado(s), ${rejectedSuggestions.length} rejeitado(s).`);
    for (const item of approved.slice(0, 5)) {
      console.log(`Triagem GPT aprovou: ${item.aiTriagePriority}/100 - ${item.territory} - ${item.title}${item.aiTriageReason ? ` (${item.aiTriageReason})` : ''}`);
    }
    for (const [item, reason] of rejectedSuggestions) {
      if (item?.suggestionId) await markManualSuggestionFailed(pool, item.suggestionId, reason);
    }
    return approved.sort((a, b) => (b.aiTriagePriority || 0) - (a.aiTriagePriority || 0));
  } catch (error) {
    console.warn(`Triagem GPT indisponível; usando ordenação heurística atual: ${error.message}`);
    return ranked;
  }
}

function extractResponsesText(payload) {
  if (payload?.output_text) return String(payload.output_text);
  const chunks = [];
  for (const output of Array.isArray(payload?.output) ? payload.output : []) {
    for (const content of Array.isArray(output?.content) ? output.content : []) {
      if (content?.text) chunks.push(String(content.text));
      if (content?.type === 'output_text' && content?.text) chunks.push(String(content.text));
    }
  }
  return chunks.join('\n').trim();
}

function normalizeAiSearchCandidate(candidate) {
  const url = normalizePublicUrl(candidate?.url || candidate?.sourceUrl || candidate?.link);
  const title = cleanMarkdownLabel(candidate?.title || '', '').slice(0, 220);
  if (!url || title.length < 12) return null;
  const territory = normalizeTerritoryLabel(candidate?.territory || inferItemTerritory({ title, link: url, sourceName: candidate?.sourceName || '' }));
  const category = mapTopicToDbCategory([candidate?.category, title, candidate?.summary].filter(Boolean).join(' '));
  return {
    sourceName: cleanMarkdownLabel(candidate?.sourceName || inferSourceNameFromUrl(url, 'Búsqueda editorial asistida'), '').slice(0, 100),
    sourceUrl: url,
    sourceTier: 'ai_web_search',
    title,
    link: url,
    description: cleanMarkdownLabel(candidate?.summary || candidate?.reason || '', '').slice(0, 500),
    publishedAt: candidate?.publishedAt || candidate?.date || new Date().toISOString(),
    imageUrl: normalizePublicUrl(candidate?.imageUrl || '', url),
    territory: territory || 'Interés general',
    category,
    aiSearchReason: cleanMarkdownLabel(candidate?.reason || '', '').slice(0, 300),
  };
}

async function discoverAiEditorialSearchCandidates(recentTopics = []) {
  if (EDITORIAL_AI_SEARCH_DISABLED || !OPENAI_API_KEY) return [];
  const recentContext = recentTopics.slice(0, 25).map((title, index) => `${index + 1}. ${title}`).join('\n') || 'Sin temas recientes.';
  const today = new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'full',
    timeZone: 'Europe/Madrid',
  }).format(new Date());
  const prompt = `
Busca en la web pautas periodísticas actuales para AS Noticias hoy (${today}, hora de Madrid).

Misión:
- Encontrar noticias reales, recientes y publicables, con fuente pública y URL directa.
- Priorizar Archena y después Abarán, Blanca, Cieza, Ricote, Ojós, Ulea, Villanueva del Río Segura, Ceutí, Lorquí, Molina de Segura, Alguazas y Las Torres de Cotillas.
- Revisar señales de ayuntamientos, páginas oficiales, medios locales/regionales y Google News.
- España/Europa solo si la noticia es importante o curiosa para lectores del entorno de Archena.
- No incluir duplicados, páginas genéricas, tags, portadas, galerías sin hecho, opiniones ni temas fuera de cobertura.
- No inventar enlaces ni fuentes. Si no hay fuente pública directa, rechaza.

Temas recientes ya cubiertos:
${recentContext}

Devuelve solo JSON:
{
  "candidates": [
    {
      "title": "titular factual",
      "url": "URL directa de la fuente",
      "sourceName": "medio o institución",
      "publishedAt": "ISO si se conoce",
      "territory": "territorio correcto",
      "category": "noticias|politica|sucesos|deporte|salud|comercio|cultura|educacion|tecnologia|juegos|opinion",
      "summary": "qué ocurrió y por qué importa",
      "reason": "por qué encaja con AS Noticias"
    }
  ]
}
`;

  try {
    const response = await fetchOpenAiWithRetry('busca editorial assistida', 'https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_SEARCH_MODEL,
        reasoning: { effort: OPENAI_SEARCH_REASONING_EFFORT },
        input: prompt,
        tools: [{ type: 'web_search', search_context_size: 'low' }],
        tool_choice: 'auto',
        max_output_tokens: 1800,
      }),
    }, OPENAI_TEXT_RETRY_ATTEMPTS);
    const payload = await response.json();
    const text = extractResponsesText(payload);
    let parsed = {};
    try {
      parsed = JSON.parse(text || '{}');
    } catch {
      const jsonText = extractFirstJsonObject(text);
      parsed = jsonText ? JSON.parse(jsonText) : {};
    }
    const candidates = (Array.isArray(parsed?.candidates) ? parsed.candidates : [])
      .map(normalizeAiSearchCandidate)
      .filter(Boolean);
    const seen = new Set();
    const unique = candidates.filter((candidate) => {
      const url = normalizePublicUrl(candidate.link);
      if (!url || seen.has(url)) return false;
      seen.add(url);
      return true;
    }).slice(0, 10);
    console.log(`Busca GPT/web encontrou ${unique.length} candidato(s) complementar(es).`);
    for (const item of unique.slice(0, 5)) {
      console.log(`Busca GPT/web: ${item.territory} - ${item.title} (${item.sourceName})`);
    }
    return unique;
  } catch (error) {
    console.warn(`Busca GPT/web indisponível; seguindo apenas com fontes monitoradas: ${error.message}`);
    return [];
  }
}

async function discoverManualAiSecondarySources(researchItem) {
  if (EDITORIAL_AI_SEARCH_DISABLED || !OPENAI_API_KEY) return [];
  const title = cleanMarkdownLabel(researchItem?.sourceTitle || researchItem?.title || '', '').slice(0, 220);
  const summary = cleanMarkdownLabel(researchItem?.sourceDescription || researchItem?.description || '', '').slice(0, 600);
  if (!title && !summary) return [];
  const territory = normalizeTerritoryLabel(researchItem?.territory || inferItemTerritory(researchItem), '');
  const prompt = `
Busca fuentes públicas directas para una pauta que un editor ya pidió generar en AS Noticias.

Objetivo:
- Encontrar URL directa de fuente oficial, medio o publicación social pública que confirme exactamente el mismo hecho central.
- No devuelvas Google News, agregadores, páginas genéricas, portadas ni resultados de tema parecido.
- Si encuentras una sola fuente pública directa que confirma el hecho, devuélvela.
- Si no hay fuente directa verificable, devuelve candidates vacío.

Pauta obligatoria:
Título: ${title}
Territorio: ${territory || 'sin territorio explícito'}
Resumen/contexto: ${summary}
URL original recibida: ${normalizePublicUrl(researchItem?.link || researchItem?.sourceUrl)}

Devuelve solo JSON:
{
  "candidates": [
    {
      "title": "titular de la fuente",
      "url": "URL directa",
      "sourceName": "nombre de la fuente",
      "publishedAt": "ISO si se conoce",
      "territory": "territorio correcto",
      "category": "noticias|politica|sucesos|deporte|salud|comercio|cultura|educacion|tecnologia|juegos|opinion",
      "summary": "dato confirmado por esa fuente"
    }
  ]
}
`;

  try {
    const response = await fetchOpenAiWithRetry('busca web da pauta manual', 'https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_SEARCH_MODEL,
        reasoning: { effort: OPENAI_SEARCH_REASONING_EFFORT },
        input: prompt,
        tools: [{ type: 'web_search', search_context_size: 'low' }],
        tool_choice: 'auto',
        max_output_tokens: 1200,
      }),
    }, OPENAI_TEXT_RETRY_ATTEMPTS);
    const payload = await response.json();
    const text = extractResponsesText(payload);
    let parsed = {};
    try {
      parsed = JSON.parse(text || '{}');
    } catch {
      const jsonText = extractFirstJsonObject(text);
      parsed = jsonText ? JSON.parse(jsonText) : {};
    }
    const candidates = (Array.isArray(parsed?.candidates) ? parsed.candidates : [])
      .map(normalizeAiSearchCandidate)
      .filter(Boolean)
      .filter((item) => isAllowedPublicEditorialUrl(item.link));
    const enriched = await enrichResearchItemsFromSources(candidates.slice(0, 6));
    const matching = enriched.filter((item) => {
      if (item?.sourceResolutionRejected) return false;
      if (!isAllowedPublicEditorialUrl(item?.link || item?.sourceUrl)) return false;
      return manualPublicSourceMatchesRequest(item, researchItem);
    });
    const unique = dedupeAndRankResearchItems(matching).slice(0, 4);
    if (unique.length) {
      console.log(`Busca GPT/web da pauta manual encontrou ${unique.length} fonte(s) direta(s): ${unique.map((item) => item.title).join(' | ').slice(0, 700)}`);
    } else {
      console.log('Busca GPT/web da pauta manual não encontrou fonte pública direta compatível.');
    }
    return unique;
  } catch (error) {
    console.warn(`Busca GPT/web da pauta manual indisponível: ${error.message}`);
    return [];
  }
}

async function fetchInternalLinkCandidates(pool) {
  if (!pool) return [];
  const { rows } = await queryWithRetry(pool,
    `
    select title, slug, category
    from public.posts
    where deleted_at is null
      and status = 'published'::public.post_status
      and slug is not null
      and title !~* '(^\\s*quando\\b|\\bplaybook\\b|\\bmanual\\s+para\\s+CMOs\\b|\\bCMOs\\s+brasileiros\\b)'
    order by coalesce(published_at, created_at) desc
    limit 24
    `,
    [],
    'links internos',
  );
  return rows
    .map((row) => ({
      title: cleanMarkdownLabel(row.title, 'matéria do AS Noticias'),
      url: `${PORTAL_ORIGIN}/noticia/${row.slug}`,
      category: row.category,
    }))
    .filter((item) => item.title && item.url);
}

function buildEditorialPrompt(items, internalLinks = [], recentTopics = []) {
  const research = items.map((item, index) => {
    const sourceImages = Array.isArray(item.sourceImages) && item.sourceImages.length
      ? `\nImágenes/fotos detectadas: ${item.sourceImages.slice(0, 5).map((image, imageIndex) => `${imageIndex + 1}. ${image.caption || 'Imagen de la fuente'} (${image.imageUrl})`).join(' | ')}`
      : '';
    const sourceEmbeds = Array.isArray(item.sourceEmbeds) && item.sourceEmbeds.length
      ? `\nEmbeds detectados: ${item.sourceEmbeds.slice(0, 4).map((embed, embedIndex) => `${embedIndex + 1}. ${embed.kind}: ${embed.url}`).join(' | ')}`
      : '';
    return `${index + 1}. ${item.sourceName}: ${item.title}\nPublicado: ${item.publishedAt || 'sem data'}\nURL: ${item.link}\nResumo/contexto disponível: ${item.description || 'sem resumo'}${sourceImages}${sourceEmbeds}`;
  }).join('\n\n');
  const internalContext = internalLinks.length
    ? internalLinks.map((item, index) => `${index + 1}. ${item.title}\nURL: ${item.url}\nCategoria: ${item.category || 'portal'}`).join('\n\n')
    : 'Nenhuma matéria interna disponível ainda.';
  const recentContext = recentTopics.length
    ? recentTopics.slice(0, 14).map((topic, index) => `${index + 1}. ${cleanMarkdownLabel(String(topic).slice(0, 220), 'tema recente')}`).join('\n')
    : 'Nenhum tema recente registrado.';
  const recentWindowLabel = formatRecentNewsWindowLabel();
  return `
Você é a redação do AS Noticias, um portal local com foco prioritário em Archena e cobertura dos pueblos do entorno do río Segura.

Use as pautas abaixo apenas como referência jornalística. Não copie frases, não traduza literalmente e não reescreva matéria de terceiros. Produza uma matéria original em espanhol da Espanha, com foco local, serviço público e impacto real para moradores, comércios, visitantes, associações, clubes, saúde, festas, acontecimentos e ayuntamientos de Archena, Abarán, Blanca, Cieza, Ricote, Ojós, Ulea, Villanueva del Río Segura, Ceutí, Lorquí, Molina de Segura, Alguazas, Las Torres de Cotillas, Murcia e Región de Murcia.

Evite temas nacionais, europeus, genéricos ou frios quando não houver impacto claro para Archena e arredores. Europa, España, Región de Murcia e Murcia só entram quando forem assuntos importantes, úteis, curiosos ou com impacto provável para habitantes de Archena e dos pueblos cobertos. Para Abarán, Blanca, Cieza, Ricote, Ojós, Ulea, Villanueva del Río Segura, Ceutí, Lorquí, Molina de Segura, Alguazas e Las Torres de Cotillas, cubra tudo que seja fato concreto, recente e verificável. Só retorne "skip": true quando a pauta não tiver fato concreto, data recente, fonte confiável ou utilidade real para leitores desses territórios.

Território e foco factual:
- O território selecionado nos dados da pauta 1 é vinculante para tags/chips e metadados. Se não houver território selecionado nos dados da pauta, deixe o território vazio: não deduza, não invente e não use fallback textual.
- Se a pauta 1 vier com território selecionado como "Región de Murcia", "Murcia", "España", "Europa" ou "Interés general", respeite esse território no título, subtítulo, resumo, tags/chips, abertura e SEO.
- Não introduza Archena, Molina de Segura, Valle del Segura, Valle de Ricote ou qualquer pueblo coberto no título, subtítulo, resumo, tags ou primeiro parágrafo se esses lugares não aparecem de forma factual na fonte principal ou nas fontes secundárias consultadas.
- Nunca use fórmulas como "con interés para Archena", "para el eje de Archena y el Segura", "para vecinos de Archena" ou variações em matérias regionais/amplas quando a fonte não mencionar esses lugares concretamente.
- Quando a notícia for da Región de Murcia, Murcia, España ou Europa, escreva sobre o impacto real desse território sem fingir vínculo específico com Archena. O portal pode cobrir assuntos regionais sem forçar localismo artificial.
- Se a pauta vier com território selecionado e citar uma cidade da Región de Murcia que não está na lista de pueblos cobertos do portal, o território/chip correto é "Región de Murcia", não o nome dessa cidade.
- Se a pauta for local/municipal de uma cidade da Región de Murcia fora da lista de cobertura, como obra em estrada local, programação municipal, piscina, bairro, pedania, pavimentação, drenagem, agenda comum ou aviso administrativo sem impacto regional claro, retorne "skip": true. Não publique apenas por estar dentro da Región de Murcia.
- Se a pauta vier com território selecionado e for de Espanha fora da Región de Murcia, o território/chip correto é "España"; se for europeia fora de Espanha, use "Europa".
- Ceuta não é Ceutí. "Ceutí" só pode ser usado quando a fonte disser claramente o pueblo murciano, seu ayuntamiento, Murcia.com/Ceutí, ceuti.es, ceutimurcia ou contexto equivalente. Se o texto fala de Ceuta, ceutíes ou da cidade autônoma espanhola no norte da África, nunca use o chip "Ceutí".
- Não publique conflito, protesto, crime ou tensão local de outro território espanhol/europeu só por ser chamativo. Fora da área coberta, precisa haver impacto direto, oficial, útil ou excepcional para leitores de Archena e do Valle del Segura; caso contrário, retorne "skip": true.
- As tags devem representar o assunto e o território selecionado da pauta quando existir. Não inclua território por leitura do texto, por branding ou por proximidade.
- Busque contraste e contexto quando houver mais fontes disponíveis: priorize fonte oficial relacionada diretamente ao fato, publicação pública do órgão/entidade envolvida e uma segunda fonte jornalística quando existir. Fonte secundária precisa falar do mesmo assunto concreto, não apenas do mesmo território ou tema amplo. Use consultedSources apenas para fontes úteis realmente consultadas.
- Não use portal estrangeiro como referência principal para uma notícia local espanhola quando houver fonte espanhola, oficial ou diretamente envolvida. Se só houver fonte estrangeira para um caso local sem impacto direto no portal, retorne "skip": true.
- Capa: não use prints de tela, capturas com interface, imagens cheias de texto, posters recortados, frames de baixa resolução ou thumbnails ruins como capa final. Use foto real informativa quando existir; se não existir imagem válida, gere uma capa limpa sem inventar pessoas reais.
- Hierarquia obrigatória da capa: 1) primeiro veja se o artigo fonte tem outra foto real no corpo/galeria, diferente de card, logo, banner ou poster, e use essa foto se servir; 2) se a notícia for muito específica, procure fonte direta semelhante sobre o mesmo fato e use uma foto real diferente quando houver; 3) se o tema não for específico, use imagem contextual real do assunto, território, pessoa, cidade ou objeto citado, sem repetir capa de referência quando houver alternativa boa; 4) se nada melhor existir, use a capa original da referência; 5) só depois use biblioteca contextual como Pexels; 6) IA é último recurso absoluto.
- Nunca escolha como capa uma imagem que não apareça no artigo fonte, em fonte direta semelhante, em biblioteca contextual identificada ou em referência pública coerente. Asset solto de metadados, imagem antiga de outro artigo, logo de portal, og-image genérico e miniatura sem relação direta devem ser rejeitados.
- A página-fonte pode conter fotos relacionadas, banners, anúncios, chamadas de outras matérias ou imagens antigas sem relação. A capa final só pode usar imagem da página quando ela representa visualmente o fato central, a pessoa, o lugar, o objeto ou a ação da notícia. Se URL, legenda, arquivo ou aparência indicarem outro tema, descarte.

Regras obrigatórias do texto:
- Todos os campos editoriais em espanhol precisam usar alfabeto latino/espanhol. Nunca misture caracteres de qualquer alfabeto não latino, como árabe, cirílico, grego, georgiano, hebraico, bengalí, devanágari, chinês, japonês ou coreano em títulos, resumo, tags, alt, legenda ou conteúdo.
- O corpo final precisa mirar cerca de ${EDITORIAL_TARGET_ARTICLE_WORDS} palavras reais em "content" e nunca ficar abaixo de ${EDITORIAL_MIN_ARTICLE_WORDS}, sem contar JSON, metadados, resumo, tags ou referências.
- Escreva como portal de notícias. Não use fórmula de artigo de opinião, aula, consultoria ou "manual".
- A headline precisa ser própria do AS Noticias: não copie a manchete da fonte, não traduza literalmente, não mantenha a mesma estrutura e não use a fonte como sujeito principal quando o fato puder ser contado pelo impacto local.
- A escrita também precisa ser própria: jornalística, clara e verificável, com tom 50/50 entre formal e natural. Deve soar profissional, mas amigável para moradores e leitores locais.
- A pauta 1 da lista é a pauta âncora desta tentativa. Use a pauta 1 como assunto principal da matéria. Se a pauta 1 não for publicável, retorne "skip": true. Nunca substitua a pauta 1 por outra pauta da lista.
- A fonte principal final precisa confirmar a pauta âncora: mesmo fato, mesmo assunto central e dados essenciais compatíveis. Se a URL aberta/redirecionada falar de outro evento, outra cidade, outra pessoa ou apenas de um tema genérico parecido, não escreva usando essa fonte.
- Quando a fonte principal não confirmar claramente a pauta, pesquise de novo pelo título, pessoas, local, entidade e termos específicos da pauta. Use outra fonte pública apenas se ela confirmar o mesmo fato central.
- Antes de escrever, use todo o contexto da pauta âncora: título original, descrição, parágrafos extraídos, fotos/imagens detectadas, legenda de imagem, embeds e dados de fonte. Se a fonte traz história, discurso, frase direta, personagens, local exato ou contexto humano, esses elementos precisam aparecer na matéria com atribuição e naturalidade.
- Quando a pauta âncora vier do radar/sugestões com título factual, URL pública, data recente, fonte identificável e território coberto, considere que pode existir pauta factual mínima apenas se a fonte final e/ou fontes secundárias confirmarem o mesmo assunto central. Se essa confirmação não existir, retorne "skip": true para essa pauta e siga para as próximas pautas disponíveis; não publique só por semelhança de tema amplo.
- Pautas sobre PISA, LOMLOE, resultados educativos, informes, rankings, estudos, estatísticas ou dados recentes são factuais quando trazem fonte pública direta e território "Región de Murcia", "Murcia", "España" ou "Europa". Não descarte esse tipo de pauta como abstrata apenas por ser relatório, resultado ou dado comparativo.
- Sempre tente encontrar uma segunda fonte útil: fonte oficial, publicação pública da entidade envolvida, medio local/regional ou fonte contextual diretamente relacionada. Se existir, registre em consultedSources.
- Se, depois da busca, só houver uma fonte pública, publique apenas quando essa fonte confirmar claramente o fato. Nesse caso, use consultedSources com apenas ela, escreva de forma cautelosa e não acrescente dados não confirmados.
- Retorne "skip": true somente quando nenhuma fonte pública confirmar a pauta ou quando a única fonte encontrada não for clara o suficiente para sustentar a matéria.
- Se houver foto real/informativa detectada na fonte da pauta âncora, trate essa foto como referência visual preferencial. Não gere capa com pessoa aleatória, cena genérica ou “parecida”. Para pessoa pública identificável, só use foto real da fonte/referência pública ou uma reimaginação fiel baseada nela.
- Se a fonte tiver vídeo, Instagram, X/Twitter, galeria ou embed relevante, indique em visualReferences ou inlineVisual quando isso ajudar o leitor a entender o fato. Não omita material visual relevante por comodidade.
- Nunca escreva uma matéria rasa quando a pauta âncora traz contexto ampliado. Responda às perguntas invisíveis do leitor: quem é a pessoa, por que ela importa, onde ocorreu, o que foi dito, qual é o contexto local e por que isso interessa aos moradores.
- O foco editorial é local: noticias, deporte, salud, comercio, novedades, fiestas, cine de verano/cartelera, sucesos, agenda, avisos públicos, turismo, servicios municipales e temas relevantes para Archena e os pueblos cobertos.
- A automação só deve cobrir fatos concretos, verificáveis e recentes. Declarações públicas de governos, partidos, ayuntamientos, entidades, serviços públicos, clubes e órgãos oficiais podem ser notícia quando o fato for recente e verificável, mas escreva com atribuição, contexto e cautela. Não transforme ensaio, rumor, tendência abstrata ou conteúdo sem data confiável em matéria automática.
- Use somente pautas publicadas na janela recente configurada (${recentWindowLabel}) nas fontes monitoradas. Não use pauta antiga, atemporal ou sem data confiável.
- Para pauta manual enviada pelo Studio com anexo visual, considere o envio do administrador como fonte editorial recente. Se o anexo for cartaz/arte de evento com dia, mês, horário, local, cidade, organização ou acesso, trate como pauta factual concreta mesmo quando o cartaz não mostrar o ano; nesse caso, use o ano corrente (${new Date().getFullYear()}) quando a data for compatível com evento futuro/próximo.
- Se o administrador informar que o anexo veio de story, post ou comunicação oficial de ayuntamiento/prefeitura/órgão público, aceite o anexo como fonte primária suficiente mesmo sem outra página indexada. Não descarte por falta de portal secundário; mencione apenas nas fontes finais o anexo/peça oficial enviada à redação e, quando possível, o perfil oficial do órgão.
- Se a pauta âncora for abstrata, fria, duplicada, antiga ou sem relevância local concreta, retorne JSON com "skip": true e "skipReason": "sem pauta factual concreta". Não pule uma pauta só porque a fonte tem tom político, crítico ou institucional; nesses casos, transforme o fato verificável em notícia equilibrada.
- Considere duplicidade apenas quando a pauta, o fato ou a manchete forem essencialmente a mesma notícia já publicada. Nunca descarte uma pauta por palavras soltas, tema amplo, categoria parecida ou empresa citada em outro contexto.
- Nunca use títulos com "Quando..." como abertura recorrente, "playbook", "manual para CMOs", "CMOs brasileiros" ou variações desse formato.
- O título precisa parecer manchete factual para negócios: marca/empresa/plataforma + ação/notícia + consequência editorial. Evite agência como sujeito da manchete, exceto quando a notícia tiver impacto de negócio claro.
- Não escreva frases como "a matéria cruza contexto", "a apuração parte de", "segundo [portal concorrente]" ou qualquer fórmula que dê protagonismo editorial a outro veículo. A notícia é do AS Noticias.
- Não cite nomes de veículos concorrentes dentro do texto editorial, exceto quando o próprio veículo for o assunto da notícia. Fontes externas ficam apenas em consultedSources/editorial_meta para aparecerem pequenas no final da página.
- Use negrito Markdown em "content" de forma seletiva para destacar informações principais: nomes de pessoas, instituições, empresas, entidades, eventos, serviços, datas, horários, valores, lugares e dados centrais da notícia. Destaque só a primeira menção útil ou as menções mais importantes; não use negrito em excesso e nunca envolva um link Markdown inteiro em negrito.
- Dentro de "content", inclua pelo menos 3 hiperlinks internos do AS Noticias quando houver matérias internas disponíveis: um no começo, um no meio e um no fim. Use apenas palavras-chave ou frases que já pertencem naturalmente ao parágrafo. Não crie chamada, não escreva "leia também", não direcione o texto e não acrescente uma seção de links.
- Estruture "content" com subtítulos H2 em Markdown usando blocos separados que começam com "## ". Use pelo menos 3 subtítulos objetivos e úteis para SEO.
- Cada H2 deve ocupar um bloco sozinho, apenas com o texto do subtítulo. O parágrafo explicativo vem sempre no bloco seguinte, sem começar por "#".
- Nunca retorne dois H2 seguidos. Nunca coloque parágrafo, frase longa ou corpo da matéria dentro do mesmo bloco do H2.
- O primeiro bloco de "content" deve ser um parágrafo de abertura jornalístico, não um subtítulo.
- Defina uma palavra-chave de foco em espanhol, específica e natural. Use essa palavra-chave no título ou subtítulo quando fizer sentido, no primeiro parágrafo e em pelo menos um H2, sem repetição forçada.
- Crie "metaDescription" entre 135 e 158 caracteres, com a palavra-chave de foco ou variação próxima, escrita para clique no Google.
- Use palavras de sinalização em espanhol para fluidez, como "Además", "Por tanto", "En este sentido", "Finalmente" e "Sin embargo", sem exagerar.
- Não repita a palavra-chave de foco de forma artificial. Prefira sinônimos e variações naturais.
- Toda imagem precisa ter alt SEO descritivo, legenda factual e relação direta com o fato. Nome de arquivo/capa deve ser otimizado em WebP 16:9 quando for publicado.
- Use links externos dentro de "content" apenas para fonte oficial, post oficial, relatório oficial, página pública da marca, campanha, produto ou referência visual citada. Nunca use links externos para frases de muleta editorial.
- Se o assunto citar pessoa pública, liderança, executivo, fundador, CMO/CEO/CCO, marca, empresa, produto, embalagem, logo, nova imagem, nova sede, novo escritório, rebrand, campanha, interface, loja, identidade visual, peça, fachada, showroom, key visual ou imagem pública, inclua em "visualReferences" pelo menos uma referência pública real com sourceUrl e caption. Se houver imageUrl pública nessa página, informe também. Não invente imagem nem use referência genérica.
- A capa nunca pode ser genérica quando a pauta tiver marca, campanha, logo, produto, escritório, interface ou peça visual pública. A capa precisa refletir diretamente a marca, matéria, órgão, empresa ou produto citado.
- Se a notícia for sobre pessoa, use/reimagine a foto pública da fonte como referência. Se for sobre novo logo, wordmark, identidade visual, campanha, embalagem, interface ou produto, use/reimagine uma imagem pública real dessa referência visual. Nesse caso é permitido que o próprio logo/wordmark/peça apareça na imagem, porque ele é o assunto da matéria.
- Para capa, prefira fotografia real, aplicação do sistema visual, produto em uso, campanha, embalagem, interface ou cena oficial da pauta. Evite wordmark/logo isolado ou comparativo com texto quando houver uma aplicação real disponível.
- Não use como capa imagem genérica de mesa, celular, escritório, pessoa usando app, gradiente abstrato ou cena "inspirada" quando existir referência pública real da marca/produto/notícia.
- Para marcas/produtos, a marca/logo/embalagem precisa aparecer aplicada na imagem final, como no padrão aprovado para Eskort. Para pessoas, as pessoas reais precisam aparecer/reaparecer na imagem final, como no padrão aprovado para DAVID.
- Para notícias sobre alcaldes, alcaldesas, concejales, pregoneros, deportistas, artistas, autoridades ou vizinhos citados nominalmente, é proibido usar rosto/pessoa inventada. Se não houver foto pública concreta, use capa alternativa factual sem rosto identificável inventado ou retorne skip quando a imagem for indispensável.
- Depois de escrever a matéria, avalie caso a caso se uma imagem no meio do texto realmente melhora a compreensão do leitor. Não decida por categoria fixa: pense no fato, no texto, no que a capa já mostra e no que o leitor precisa visualizar. Use inlineVisual.needed=true só quando a ausência da imagem deixaria a matéria menos clara ou menos verificável. Use false quando a imagem seria apenas decoração, contexto genérico, cópia fraca da fonte ou repetição da capa.
- Se a redação pedir "usar esta imagem como capa/portada", use a imagem só como capa do artigo. Não insira essa mesma imagem no corpo, não crie bloco Markdown com ela e não marque inlineVisual.needed=true por causa da capa. Só insira imagens no corpo quando o pedido disser explicitamente galería, insertar fotos, colocar imagens no artigo ou equivalente; mesmo assim, não repita no corpo a imagem escolhida como capa.
- Nunca insira imagem de fonte genérica, contextual, baixa qualidade, cidade, escritório, mesa, celular, ilustração solta ou captions do tipo "Referência visual pública citada pela fonte...". Não mencione esta decisão nem a lógica visual dentro do texto da matéria.
- A capa precisa sair em formato 16:9 no resultado final da publicação.
- Não invente texto artificial, headline ou mockup genérico dentro da imagem. Texto só é aceitável quando faz parte da referência pública real citada.
- Nunca escolha capa com texto excessivo (slogans, cartelas, chamadas em letras grandes, marcas d'água ou arte de apresentação). Busque enquadramento de fotografia real de marca/produto/evento.
- Se a referência visual pública for uma publicação do Instagram, coloque também no array "content" um bloco separado exatamente neste formato: "[instagram](https://www.instagram.com/p/.../)". Esse bloco deve aparecer perto do trecho que comenta a referência visual.
- Use "isBreaking": true apenas para acontecimento factual urgente de última hora que exige publicação imediata por alterar agora a rotina do público ou o entendimento sobre um evento em andamento: alerta oficial ativo, emergência, acidente com corte/afetação, incêndio ativo, evacuação, desaparecimento/busca ativa, corte importante de serviço/tráfego, aviso 112, alerta sanitário/climático severo ou decisão pública com efeito imediato. Evento comum, agenda, obra rotineira, nota institucional, opinião, resumo frio ou fato sem urgência operacional devem ser false.
- Use "isFeatured": true apenas quando a matéria tiver alto impacto público, relevância social clara ou grande interesse geral: afeta muitos vizinhos, muda serviços essenciais, segurança, saúde, educação, mobilidade, economia local, vida municipal relevante, emergência, investigação de forte interesse público, decisão pública importante ou evento excepcional para o território. Rotina municipal simples, agenda menor, obra/ayuda comum, opinião ou conteúdo sem consequência clara devem ser false.
- Se houver dúvida entre true e false para "isBreaking" ou "isFeatured", use false. "Interessante", "curioso" ou "local" não basta para destaque sem impacto público, relevância social ou grande interesse geral.
- Planos, ayudas, subvenciones ou financiamentos públicos rotineiros para colegios/institutos, climatización, obras escolares ou melhorias contra el calor devem ser "isFeatured": false, mesmo quando envolvam valores em milhões ou vários ayuntamientos. Só podem ser destaque se houver urgência, emergência, risco imediato, fechamento de centros, alerta sanitário/meteorológico severo ou consequência excepcional explicitamente confirmada.
- Classifique "categoryTopic" pelo assunto principal do portal: noticias para actualidad, avisos, obras e serviços públicos; politica para ayuntamientos, partidos, plenos, gobierno, mociones e decisões públicas; sucesos para emergencias, 112, policía, Guardia Civil, accidentes, incendios e seguridad; deporte para clubes, competições, corridas e resultados; salud para saúde, sanidade e bem-estar; comercio para empresas, emprego, turismo, hostelería e economia local; cultura para cine, cultura, cartelera, toros/corridas, agenda, eventos, tradições e novidades; educacion para colegios, absentismo, formación e juventud; tecnologia para innovación, digital e ciencia; juegos para videojuegos, gaming, esports, ajedrez e ocio interactivo; opinion apenas para coluna/análise opinativa.

Retorne somente JSON válido, sem texto fora do JSON, neste formato:
{
  "title": "título jornalístico com até 120 caracteres",
  "subtitle": "subtítulo opcional",
  "summary": "resumo entre 130 e 280 caracteres",
  "categoryTopic": "noticias | politica | sucesos | deporte | salud | comercio | cultura | educacion | tecnologia | juegos | opinion",
  "tags": ["tag1", "tag2"],
  "isBreaking": false,
  "isFeatured": false,
  "primarySourceName": "nome da fonte principal",
  "primarySourceUrl": "url da fonte principal",
  "consultedSources": [{"name":"...", "url":"..."}],
  "focusKeyword": "palavra-chave de foco em espanhol",
  "metaDescription": "meta description entre 135 e 158 caracteres",
  "coverImageAlt": "alt SEO descritivo e factual da imagem de capa",
  "coverImageCaption": "legenda factual da imagem de capa, sem ficar vazia",
  "visualReferences": [{"label":"referência visual citada", "sourceUrl":"url pública da referência", "imageUrl":"url pública da imagem quando houver", "caption":"legenda factual"}],
  "inlineVisual": {"needed": false, "reason": "decisão editorial interna, não publicar no texto", "caption": "legenda factual se needed=true", "placementAfterParagraph": 2, "generateIfMissing": false, "prompt": "prompt em inglês para imagem de apoio se uma imagem no corpo for necessária e nenhuma referência pública boa estiver disponível"},
  "content": ["parágrafo 1 com **informação principal** e [hiperlink](https://...)", "parágrafo 2", "parágrafo 3", "parágrafo 4", "parágrafo 5", "parágrafo 6"],
  "imagePrompt": "prompt em inglês para reimaginar a capa a partir das referências públicas da pauta; cite exatamente qual pessoa, marca, produto, logo, sede, embalagem, interface ou aplicação precisa aparecer; exigir composição center-safe para recortes 9:16 Stories e 4:5 Feed, sem empurrar o sujeito para laterais; sem texto artificial, headline, flyer/card ou metáforas genéricas"
}

Pautas pesquisadas:
${research}

Matérias internas disponíveis para linkagem contextual:
${internalContext}

Manchetes recentes que devem ser evitadas apenas se a nova pauta for a mesma notícia:
${recentContext}
`;
}

const REJECTED_NEWS_TITLE_PATTERN = /(^\s*quando\b|\bplaybook\b|\bmanual\s+para\s+CMOs\b|\bCMOs\s+brasileiros\b)/i;
const INVALID_SPANISH_TEXT_SYMBOL_PATTERN = /[\uFFFD\u25A0-\u25A3]/u;
const LETTER_PATTERN = /\p{Letter}/u;
const LATIN_SCRIPT_LETTER_PATTERN = /\p{Script_Extensions=Latin}/u;

function isRejectedNewsTitle(title) {
  return REJECTED_NEWS_TITLE_PATTERN.test(String(title || ''));
}

function findInvalidSpanishTextScript(value) {
  const text = String(value || '');
  for (let index = 0; index < text.length;) {
    const codePoint = text.codePointAt(index);
    const char = String.fromCodePoint(codePoint || text.charCodeAt(index));
    const invalidSymbol = INVALID_SPANISH_TEXT_SYMBOL_PATTERN.test(char);
    const invalidLetter = LETTER_PATTERN.test(char) && !LATIN_SCRIPT_LETTER_PATTERN.test(char);
    if (invalidSymbol || invalidLetter) {
      const start = Math.max(0, index - 38);
      const end = Math.min(text.length, index + 39);
      return {
        char,
        sample: text.slice(start, end).replace(/\s+/g, ' ').trim(),
      };
    }
    index += char.length;
  }
  return null;
}

function findArticleSpanishTextScriptIssue(article) {
  if (!article || typeof article !== 'object') return null;
  const fields = [
    ['title', article.title],
    ['subtitle', article.subtitle],
    ['summary', article.summary],
    ['focusKeyword', article.focusKeyword],
    ['metaDescription', article.metaDescription],
    ['imagePrompt', article.imagePrompt],
    ['coverImageAlt', article.coverImageAlt],
    ['coverImageCaption', article.coverImageCaption],
  ];
  if (Array.isArray(article.tags)) {
    article.tags.forEach((tag, index) => fields.push([`tags[${index}]`, tag]));
  }
  if (Array.isArray(article.content)) {
    article.content.forEach((block, index) => fields.push([`content[${index}]`, block]));
  }
  if (Array.isArray(article.visualReferences)) {
    article.visualReferences.forEach((reference, index) => {
      fields.push([`visualReferences[${index}].label`, reference?.label]);
      fields.push([`visualReferences[${index}].caption`, reference?.caption]);
    });
  }
  if (article.inlineVisual && typeof article.inlineVisual === 'object') {
    fields.push(['inlineVisual.caption', article.inlineVisual.caption]);
    fields.push(['inlineVisual.prompt', article.inlineVisual.prompt]);
  }
  for (const [field, value] of fields) {
    const issue = findInvalidSpanishTextScript(value);
    if (issue) return { field, ...issue };
  }
  return null;
}

function isSoftFactualSkipReason(reason) {
  return /sem pauta factual concreta|sin pauta factual|no_concrete|non_factual|abstract_or_non_factual|manual_suggestion_skipped_by_ai|sin prioridad editorial suficiente/i.test(String(reason || ''));
}

function hasLinkedPublicFactualBase(item) {
  if (!item || !isAllowedPublicEditorialUrl(item.link || item.sourceUrl)) return false;
  const text = [
    item.title,
    item.description,
    item.sourceTitle,
    item.sourceDescription,
    item.sourceArticleText,
    item.link,
    item.sourceName,
    item.territory,
    item.category,
  ].filter(Boolean).join(' ');
  if (!text.trim() || isOutOfCoverageLocalTopic(item)) return false;
  return hasConcreteResearchSubject(item) || hasTriageableResearchSubject(item) || isRegionalEducationOrDataTopic(text);
}

function buildFactualSkipRecoveryFeedback(skipReason, anchorItem) {
  const territory = normalizeTerritoryLabel(anchorItem?.territory || inferItemTerritory(anchorItem), 'Interés general');
  return `
La respuesta anterior fue rechazada porque devolvió skip="${cleanMarkdownLabel(skipReason || 'sin pauta factual concreta', '')}" para una pauta que sí tiene base factual pública.

Debes escribir la noticia sobre la pauta 1, sin cambiar de tema:
- Título de la pauta: ${cleanMarkdownLabel(anchorItem?.title || '', '')}
- Fuente: ${cleanMarkdownLabel(anchorItem?.sourceName || '', '')}
- URL pública: ${normalizePublicUrl(anchorItem?.link || anchorItem?.sourceUrl)}
- Territorio editorial: ${territory}

Si se trata de PISA, LOMLOE, resultados educativos, informe, ranking, estudio o datos regionales/nacionales recientes, trátalo como hecho noticioso verificable. Solo puedes devolver skip si la URL no confirma el asunto central, si ya está publicado el mismo hecho o si la fuente queda fuera de cobertura de forma directa. No uses "sem pauta factual concreta" para una pauta factual con URL pública directa.`;
}

function getSuggestionGenerationOptions(suggestion) {
  return suggestion?.generation_options && typeof suggestion.generation_options === 'object' && !Array.isArray(suggestion.generation_options)
    ? suggestion.generation_options
    : {};
}

function isEmailArrivalSuggestion(suggestion) {
  const options = getSuggestionGenerationOptions(suggestion);
  const markerText = [
    options.trigger,
    options.source,
    options.sourceLabel,
    options.distributionMode,
    suggestion?.source_name,
    suggestion?.reason,
    ...(Array.isArray(suggestion?.tags) ? suggestion.tags : []),
  ].filter(Boolean).join(' ');
  return options.trigger === 'email_arrival'
    || options.distributionMode === 'silent_first_pass'
    || /email[_\s-]?alert|google[_\s-]?alert|official[_\s-]?email|google alerts|alerta de google|email_arrival/i.test(markerText);
}

function isOfficialMonitorSuggestion(suggestion) {
  const options = getSuggestionGenerationOptions(suggestion);
  const markerText = [
    options.trigger,
    options.source,
    options.sourceLabel,
    options.sourceName,
    suggestion?.source_name,
    suggestion?.reason,
    ...(Array.isArray(suggestion?.tags) ? suggestion.tags : []),
  ].filter(Boolean).join(' ');
  return options.trigger === 'official_source_update'
    || options.source === 'official_monitor'
    || /official[_\s-]?monitor|official[_\s-]?source[_\s-]?update|fuente oficial monitorizada/i.test(markerText);
}

function shouldForceSuggestionGeneration(suggestion) {
  if (!suggestion) return false;
  if (isEmailArrivalSuggestion(suggestion) || isOfficialMonitorSuggestion(suggestion)) return false;
  const options = getSuggestionGenerationOptions(suggestion);
  return options.forceGenerate === true || Boolean(MANUAL_SUGGESTION_ID);
}

async function generateExplicitSuggestionArticle(items, internalLinks = [], recentTopics = [], skipReason = '') {
  if (!OPENAI_API_KEY) throw new Error('OPENAI_API_KEY ausente.');
  const basePrompt = buildEditorialPrompt(items, internalLinks, recentTopics);
  const anchorItem = items[0] || {};
  let rejectionFeedback = '';
  let rejectionReason = '';

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetchOpenAiWithRetry('texto factual forzado', 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_CHAT_MODEL,
        reasoning_effort: OPENAI_TEXT_REASONING_EFFORT,
        messages: [
          { role: 'system', content: 'Eres redactor de AS Noticias. Responde solo JSON válido de artículo. Esta generación fue solicitada explícitamente por un editor, así que no devuelvas skip por valoración editorial de oportunidad.' },
          {
            role: 'user',
            content: `${basePrompt}

GENERACIÓN EXPLÍCITA DEL EDITOR
El editor ha pulsado generar en este card. La pauta 1 es obligatoria como asunto principal.
Mensaje anterior del sistema si existía: ${cleanMarkdownLabel(skipReason || 'sin mensaje previo', '')}.

Reglas específicas:
- No filtres si la pauta merece publicarse; esa decisión ya la tomó el editor al hacer clic.
- Está prohibido devolver "skip": true por "sem pauta factual concreta", "sin pauta factual", "no_concrete", "abstract_or_non_factual", "sin prioridad editorial suficiente" o motivos equivalentes.
- La generación explícita salta la valoración de oportunidad, pero no salta el estándar del portal: el cuerpo final debe apuntar a unas ${EDITORIAL_TARGET_ARTICLE_WORDS} palabras reales, nunca bajar de ${EDITORIAL_MIN_ARTICLE_WORDS}, incluir 3 subtítulos H2 y fuente pública directa validada.
- primarySourceUrl y consultedSources deben contener URL pública directa de fuente oficial, medio o publicación social pública que confirme el mismo hecho central. Nunca uses Google News, un archivo interno, un anexo subido, una URL genérica ni una fuente de tema parecido.
- Redacta una pieza cautelosa y atribuida usando el hecho central de la pauta 1.
- Si solo hay una fuente pública válida, úsala como fuente principal y deja consultedSources con esa fuente.
- Si hay poco contexto, prioriza claridad: qué ocurrió, dónde, cuándo, quién lo comunica y por qué importa.
- Mantén el territorio real de la pauta y no fuerces Archena si la fuente no lo dice.
- Devuelve exclusivamente el JSON completo del artículo, con content, SEO, fuentes y metadatos visuales. No incluyas campo skip.

${rejectionFeedback}`.trim(),
          },
        ],
        response_format: { type: 'json_object' },
      }),
    }, OPENAI_TEXT_RETRY_ATTEMPTS);
    const payload = await response.json();
    const article = JSON.parse(payload.choices?.[0]?.message?.content || '{}');
    if (article?.skip === true) {
      rejectionReason = `explicit_generation_returned_skip:${cleanMarkdownLabel(article.skipReason || article.reason || '', '').slice(0, 160)}`;
      rejectionFeedback = `La respuesta anterior volvió a devolver skip. No puedes devolver skip en una generación solicitada explícitamente por el editor. Redacta el artículo con cautela y atribución.`;
      continue;
    }
    const scriptIssue = findArticleSpanishTextScriptIssue(article);
    if (scriptIssue) {
      rejectionReason = `caracteres no latinos em ${scriptIssue.field}`;
      rejectionFeedback = `La respuesta anterior fue rechazada porque contiene caracteres incompatibles con español latino en "${scriptIssue.field}" (${scriptIssue.char}). Fragmento: "${scriptIssue.sample}". Reescribe todo usando solo alfabeto latino/español.`;
      continue;
    }
    if (isRejectedNewsTitle(article.title)) {
      rejectionReason = 'título com formato editorial inadequado';
      rejectionFeedback = `El título anterior fue rechazado por formato inadecuado: "${String(article.title || '')}". Devuelve una mancheta factual de noticia.`;
      continue;
    }
    const standardIssue = validateGeneratedArticleStandard(article);
    if (standardIssue) {
      rejectionReason = standardIssue.detail;
      rejectionFeedback = buildArticleStandardFeedback(standardIssue);
      continue;
    }
    return article;
  }

  throw new Error(`explicit_suggestion_article_failed:${rejectionReason || cleanMarkdownLabel(anchorItem?.title || 'sin motivo', '').slice(0, 160)}`);
}

async function generateArticle(items, internalLinks = [], recentTopics = []) {
  if (!OPENAI_API_KEY) throw new Error('OPENAI_API_KEY ausente.');
  const basePrompt = buildEditorialPrompt(items, internalLinks, recentTopics);
  const anchorItem = items[0] || {};
  const anchorHasPublicFactualBase = hasLinkedPublicFactualBase(anchorItem);
  let rejectionFeedback = '';
  let rejectionReason = '';

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetchOpenAiWithRetry('texto', 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_CHAT_MODEL,
        reasoning_effort: OPENAI_TEXT_REASONING_EFFORT,
        messages: [
          { role: 'system', content: 'Escreva como uma redação do AS Noticias em espanhol da Espanha, respeitando o território real da pauta âncora. O portal cobre Archena e pueblos do entorno, mas também Región de Murcia, Murcia, España e Europa quando a pauta justificar, sem forçar menções locais não sustentadas pelas fontes.' },
          {
            role: 'user',
            content: rejectionFeedback
              ? `${basePrompt}\n\n${rejectionFeedback}`
              : basePrompt,
          },
        ],
        response_format: { type: 'json_object' },
      }),
    }, OPENAI_TEXT_RETRY_ATTEMPTS);
    const payload = await response.json();
    const article = JSON.parse(payload.choices?.[0]?.message?.content || '{}');
    if (article?.skip === true) {
      const skipReason = cleanMarkdownLabel(article.skipReason || article.reason || '', '');
      if (anchorHasPublicFactualBase && isSoftFactualSkipReason(skipReason) && attempt < 2) {
        rejectionReason = `falso skip factual: ${skipReason || 'sem pauta factual concreta'}`;
        rejectionFeedback = buildFactualSkipRecoveryFeedback(skipReason, anchorItem);
        continue;
      }
      return article;
    }
    const scriptIssue = findArticleSpanishTextScriptIssue(article);
    if (scriptIssue) {
      rejectionReason = `caracteres no latinos em ${scriptIssue.field}`;
      rejectionFeedback = `La respuesta anterior fue rechazada porque contiene caracteres incompatibles con español latino en "${scriptIssue.field}" (${scriptIssue.char}). Fragmento: "${scriptIssue.sample}". Reescribe toda la noticia usando solo alfabeto latino/español en título, subtítulo, resumen, tags, alt, leyenda y contenido.`;
      continue;
    }
    if (isRejectedNewsTitle(article.title)) {
      rejectionReason = 'título com formato editorial inadequado';
      rejectionFeedback = `O título anterior foi rejeitado por parecer artigo/consultoria: "${String(article.title || '')}". Gere outra matéria com manchete factual de notícia.`;
      continue;
    }
    const standardIssue = validateGeneratedArticleStandard(article);
    if (standardIssue) {
      rejectionReason = standardIssue.detail;
      rejectionFeedback = buildArticleStandardFeedback(standardIssue);
      continue;
    }
    return article;
  }

  throw new Error(`Texto gerado rejeitado por controle editorial: ${rejectionReason}`);
}

async function generateManualVisualArticle(researchItem, internalLinks = []) {
  if (!OPENAI_API_KEY) throw new Error('OPENAI_API_KEY ausente.');
  const internalContext = internalLinks.length
    ? internalLinks.map((item, index) => `${index + 1}. ${item.title}\nURL: ${item.url}\nCategoria: ${item.category || 'portal'}`).join('\n\n')
    : 'Nenhuma matéria interna disponível ainda.';
  const prompt = `
Você é a redação do AS Noticias. Gere uma notícia original em espanhol da Espanha a partir de uma pauta manual enviada por administrador com anexo visual já lido por OCR.

Esta pauta NÃO deve ser descartada se houver evento, data, hora, local, cidade, organizador, pessoa citada ou acesso identificáveis no contexto abaixo. Quando o administrador disser que o material veio de story/post/comunicação oficial de ayuntamiento, prefeitura ou órgão público, trate o anexo como fonte primária suficiente mesmo sem outra fonte indexada. Se o cartaz não mostrar ano, use ${new Date().getFullYear()} quando for compatível com evento futuro/próximo. Escreva com tom jornalístico local, claro, 50/50 formal e natural.

Contexto da pauta manual:
Fonte/anexo: ${researchItem.link}
Território: ${researchItem.territory || 'Interés general'}
Categoria sugerida: ${researchItem.category || 'cultura'}
Título/prompt original: ${researchItem.title}
Resumo/OCR/contexto: ${researchItem.description}

Regras:
- Não exponha instruções internas nem diga que a pauta veio de OCR.
- A headline deve ser própria do AS Noticias.
- Todos os campos editoriais em espanhol precisam usar alfabeto latino/espanhol. Nunca misture caracteres de qualquer alfabeto não latino, como árabe, cirílico, grego, georgiano, hebraico, bengalí, devanágari, chinês, japonês ou coreano.
- Mínimo 500 palavras no conteúdo final.
- Use pelo menos 3 subtítulos H2 em Markdown.
- Cada H2 deve ocupar um bloco sozinho, apenas com o texto do subtítulo. O parágrafo explicativo vem sempre no bloco seguinte.
- Nunca retorne dois H2 seguidos. Nunca coloque corpo da matéria dentro do mesmo bloco do H2.
- O primeiro bloco de "content" deve ser um parágrafo de abertura jornalístico, não um subtítulo.
- Use negrito Markdown em "content" de forma seletiva para destacar informações principais: nomes de pessoas, instituições, empresas, entidades, eventos, serviços, datas, horários, valores, lugares e dados centrais da notícia. Destaque só a primeira menção útil ou as menções mais importantes; não use negrito em excesso e nunca envolva um link Markdown inteiro em negrito.
- Coloque 3 links internos do AS Noticias em palavras naturais quando houver links disponíveis.
- Use foco SEO, metaDescription 135-158 caracteres, tags úteis, alt/caption factual.
- Para evento cultural/local, normalmente categoryTopic deve ser "cultura"; use "noticias" só se for aviso público geral.
- isBreaking deve ser true apenas para acontecimento factual urgente de última hora que exige publicação imediata por alterar agora a rotina do público ou o entendimento sobre um evento em andamento. Fora disso, false.
- isFeatured deve ser true apenas quando houver alto impacto público, relevância social clara ou grande interesse geral para o território. Evento local comum, agenda menor ou aviso rotineiro deve ser false.
- Se houver dúvida entre true e false para "isBreaking" ou "isFeatured", use false.
	- Use a imagem anexada como referência visual, mas arquivo/anexo enviado à redação NÃO é fonte pública e não deve aparecer em consultedSources.
	- Se a imagem anexada for pedida como capa/portada, ela não deve aparecer também em content. Capa é image_url do artigo, não bloco Markdown no corpo. Só use imagem no corpo se o pedido mencionar explicitamente galería ou inserir fotos no artigo, e nunca duplique a capa no corpo.
	- Em primarySourceName/consultedSources, inclua apenas URLs públicas de fonte jornalística, órgão oficial, post público de Instagram/Facebook ou página oficial. Se só houver anexo interno, deixe consultedSources vazio e use a referência visual apenas em visualReferences.

Matérias internas disponíveis:
${internalContext}

Retorne somente JSON válido:
{
  "title": "título jornalístico com até 120 caracteres",
  "subtitle": "subtítulo opcional",
  "summary": "resumo entre 130 e 280 caracteres",
  "categoryTopic": "noticias | politica | sucesos | deporte | salud | comercio | cultura | educacion | tecnologia | juegos | opinion",
  "tags": ["tag1", "tag2"],
  "isBreaking": false,
  "isFeatured": false,
  "primarySourceName": "Anexo editorial AS Noticias",
  "primarySourceUrl": "${researchItem.link}",
  "consultedSources": [],
  "focusKeyword": "palabra clave de foco en español",
  "metaDescription": "meta description entre 135 e 158 caracteres",
  "coverImageAlt": "alt SEO descritivo e factual da imagem de capa",
  "coverImageCaption": "legenda factual da imagem de capa, sem ficar vazia",
  "visualReferences": [{"label":"Cartel oficial del evento", "sourceUrl":"${researchItem.link}", "imageUrl":"${researchItem.imageUrl || researchItem.link}", "caption":"Cartel del evento anunciado en Archena."}],
  "inlineVisual": {"needed": false, "reason": "no publicar", "caption": "", "placementAfterParagraph": 2, "generateIfMissing": false, "prompt": ""},
  "content": ["parágrafo 1 com **informação principal**", "parágrafo 2", "parágrafo 3", "parágrafo 4", "parágrafo 5", "parágrafo 6"],
  "imagePrompt": "Use the attached official event poster only as factual and visual reference. Create a clean polished 16:9 editorial cover for the local event in Archena, preserving the concrete subject from the poster, especially the named tribute/person and local event atmosphere. The main subject must stay centered inside the central 9:16 Stories crop and 4:5 Feed crop; do not push the subject to the right or left for headline space. Do not reuse the text-heavy flyer layout. Do not invent a different singer, presenter or unrelated person. No fake text, no generic concert concept, no abstract symbolism."
}
`;

  let rejectionFeedback = '';
  let rejectionReason = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetchOpenAiWithRetry('texto pauta manual visual', 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_CHAT_MODEL,
        reasoning_effort: OPENAI_TEXT_REASONING_EFFORT,
        messages: [
          { role: 'system', content: 'Escreva como uma redação local do AS Noticias em espanhol da Espanha. Retorne apenas JSON válido.' },
          { role: 'user', content: rejectionFeedback ? `${prompt}\n\n${rejectionFeedback}` : prompt },
        ],
        response_format: { type: 'json_object' },
      }),
    }, OPENAI_TEXT_RETRY_ATTEMPTS);
    const payload = await response.json();
    const article = JSON.parse(payload.choices?.[0]?.message?.content || '{}');
    const scriptIssue = findArticleSpanishTextScriptIssue(article);
    if (!scriptIssue) return article;
    rejectionReason = `caracteres no latinos em ${scriptIssue.field}`;
    rejectionFeedback = `La respuesta anterior fue rechazada porque contiene caracteres incompatibles con español latino en "${scriptIssue.field}" (${scriptIssue.char}). Fragmento: "${scriptIssue.sample}". Reescribe toda la noticia usando solo alfabeto latino/español en título, subtítulo, resumen, tags, alt, leyenda y contenido.`;
  }
  throw new Error(`Texto manual visual rejeitado por controle editorial: ${rejectionReason}`);
}

async function describeManualSuggestionImage(imageUrl, userPrompt = '') {
  const normalizedImageUrl = normalizePublicUrl(imageUrl);
  if (!OPENAI_API_KEY || !normalizedImageUrl) return '';
  if (!isSupabasePostImageUrl(normalizedImageUrl) && !/^https?:\/\/\S+\.(?:jpe?g|png|webp)(?:[?#].*)?$/i.test(normalizedImageUrl)) return '';

  try {
    const response = await fetchOpenAiWithRetry('visão da pauta manual', 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_CHAT_MODEL,
        reasoning_effort: OPENAI_TEXT_REASONING_EFFORT,
        messages: [
          {
            role: 'system',
            content: 'Extraia fatos jornalísticos verificáveis de uma imagem anexada por uma redação local. Não invente nada. Se for cartaz/arte, faça OCR dos dados principais.',
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `Prompt do usuário: ${userPrompt || 'sem prompt adicional'}\n\nDescreva em espanhol da Espanha, de forma objetiva, os fatos extraídos da imagem: tipo de evento/notícia, data, hora, local, cidade, pessoas citadas, organização, acesso/preço, contexto útil e qualquer texto legível. Termine indicando se há pauta factual concreta.`,
              },
              {
                type: 'image_url',
                image_url: {
                  url: normalizedImageUrl,
                  detail: 'high',
                },
              },
            ],
          },
        ],
      }),
    }, OPENAI_TEXT_RETRY_ATTEMPTS);

    const payload = await response.json();
    return cleanMarkdownLabel(payload.choices?.[0]?.message?.content || '', 'Descripción visual de la pauta').slice(0, 2500);
  } catch (error) {
    console.warn(`Falha ao descrever imagem da pauta manual: ${error.message}`);
    return '';
  }
}

function buildManualSecondarySearchQueries(visualDescription, researchItem) {
  const text = decodeBasicEntities([
    visualDescription,
    researchItem?.sourceTitle,
    researchItem?.title,
    researchItem?.sourceDescription,
    researchItem?.description,
  ].filter(Boolean).join(' '));
  const queries = new Set();
  const add = (query) => {
    const cleaned = String(query || '')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 8) queries.add(cleaned);
  };

  const title = cleanMarkdownLabel(researchItem?.sourceTitle || researchItem?.title || '', '').replace(/\s*\|\s*.*$/, '');
  const territory = cleanMarkdownLabel(researchItem?.territory || '', '');
  const specificTokens = getSpecificContentTokens(`${title} ${text}`).slice(0, 10);
  if (territory && specificTokens.length >= 3) add([territory, ...specificTokens.slice(0, 6)].join(' '));
  if (specificTokens.length >= 4) add(specificTokens.slice(0, 7).join(' '));
  if (title && territory) add(`${territory} ${title.slice(0, 90)}`);

  const corePhrases = [
    ...text.matchAll(/\bCala de los [A-ZÁÉÍÓÚÑa-záéíóúñ ]{3,35}\b/g),
    ...text.matchAll(/\bCartagena\b/gi),
    ...text.matchAll(/\bembarcaci[oó]n\b/gi),
    ...text.matchAll(/\binmigrantes\b/gi),
    ...text.matchAll(/\bGuardia Civil\b/gi),
  ].map((match) => match[0]);
  if (corePhrases.length) add(corePhrases.slice(0, 4).map((phrase) => `"${phrase}"`).join(' '));

  const importantPhrases = [
    ...text.matchAll(/\bD[ií]a del Polvor[ií]n\b/gi),
    ...text.matchAll(/\bNino Bravo\b/gi),
    ...text.matchAll(/\bJos[eé]\s+Luis\s+Palmer\b/gi),
    ...text.matchAll(/\bPlaza\s+1\s+de\s+Mayo\b/gi),
  ].map((match) => match[0]);

  if (importantPhrases.length) {
    add([`"${importantPhrases[0]}"`, territory ? `"${territory}"` : ''].filter(Boolean).join(' '));
    add([...importantPhrases.slice(0, 2).map((phrase) => `"${phrase}"`), territory ? `"${territory}"` : ''].filter(Boolean).join(' '));
  }
  const dateMatch = text.match(/\b(\d{1,2})\s+de\s+([a-záéíóúñ]+)\b/i);
  if (dateMatch && (importantPhrases.length || title)) add([`"${dateMatch[1]} de ${dateMatch[2]}"`, territory ? `"${territory}"` : '', title ? `"${title.slice(0, 60)}"` : ''].filter(Boolean).join(' '));
  if (territory && (title || corePhrases.length || importantPhrases.length)) {
    add([`"${territory}"`, title ? `"${title.slice(0, 70)}"` : corePhrases.slice(0, 3).map((phrase) => `"${phrase}"`).join(' ')].filter(Boolean).join(' '));
  }
  return [...queries].slice(0, 6);
}

function buildSecondarySearchQueriesForResearchItem(researchItem) {
  const text = decodeBasicEntities([
    researchItem?.sourceTitle,
    researchItem?.title,
    researchItem?.sourceDescription,
    researchItem?.description,
    researchItem?.territory,
    researchItem?.sourceName,
  ].filter(Boolean).join(' '));
  const queries = new Set();
  const add = (query) => {
    const cleaned = String(query || '')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 8) queries.add(cleaned);
  };

  const title = cleanMarkdownLabel(researchItem?.sourceTitle || researchItem?.title || '', '').replace(/\s*\|\s*.*$/, '');
  const territory = cleanMarkdownLabel(researchItem?.territory || inferItemTerritory({
    title: text,
    description: '',
    link: researchItem?.link || '',
    sourceName: researchItem?.sourceName || '',
  }) || '', '');
  const specificTokens = getSpecificContentTokens(`${title} ${text}`).slice(0, 10);
  if (territory && specificTokens.length >= 3) add([territory, ...specificTokens.slice(0, 6)].join(' '));
  if (specificTokens.length >= 4) add(specificTokens.slice(0, 7).join(' '));
  if (title && territory) add(`${territory} ${title.slice(0, 90)}`);

  const quotedPeople = [...text.matchAll(/\b[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){1,3}\b/g)]
    .map((match) => match[0])
    .filter((name) => !/La Verdad|Regi[oó]n de Murcia|Valle de Ricote|San Agust[ií]n|Virgen de la Cabeza/i.test(name));
  for (const name of quotedPeople.slice(0, 3)) {
    add(territory ? `"${name}" "${territory}"` : `"${name}"`);
  }

  const eventPhrases = [
    ...text.matchAll(/\bpreg[oó]n de las fiestas\b/gi),
    ...text.matchAll(/\bfiestas de [A-ZÁÉÍÓÚÑa-záéíóúñ ]{3,35}\b/g),
    ...text.matchAll(/\bcine de verano\b/gi),
    ...text.matchAll(/\bpuerta grande\b/gi),
  ].map((match) => match[0]);
  for (const phrase of eventPhrases.slice(0, 3)) {
    add(territory ? `"${phrase}" "${territory}"` : `"${phrase}"`);
  }

  if (territory && title) add(`${territory} ${title.slice(0, 70)}`);
  if (territory && specificTokens.length >= 3) add([`"${territory}"`, ...specificTokens.slice(0, 5)].join(' '));
  if (specificTokens.length >= 4) add(specificTokens.slice(0, 6).join(' '));
  return [...queries].slice(0, 6);
}

async function discoverManualSecondarySources(visualDescription, researchItem) {
  const queries = buildManualSecondarySearchQueries(visualDescription, researchItem);
  const results = [];
  const primaryUrl = normalizePublicUrl(researchItem?.link);
  for (const query of queries) {
    const sourceUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:30d`)}&hl=es&gl=ES&ceid=ES:es`;
    try {
      const items = await discoverItemsForSource([`Búsqueda secundaria`, sourceUrl, 'local_priority']);
      for (const item of items.slice(0, 10)) {
        const enrichedItem = (await enrichResearchItemsFromSources([item]))[0];
        if (enrichedItem?.sourceResolutionRejected) continue;
        const normalizedFinalUrl = normalizePublicUrl(enrichedItem?.link || item.link);
        if (!normalizedFinalUrl || normalizedFinalUrl === primaryUrl) continue;
        if (/news\.google\.com$/i.test(new URL(normalizedFinalUrl).hostname)) continue;
        if (!manualPublicSourceMatchesRequest({
          ...enrichedItem,
          url: normalizedFinalUrl,
          link: normalizedFinalUrl,
        }, researchItem)) continue;
        const sourceName = inferSourceNameFromUrl(normalizedFinalUrl, item.sourceName || item.title || 'Fuente consultada');
        results.push({
          ...enrichedItem,
          link: normalizedFinalUrl,
          sourceUrl: normalizedFinalUrl,
          sourceName,
          sourceTier: 'local_priority',
          territory: researchItem?.territory || item.territory || '',
        });
      }
    } catch (error) {
      console.warn(`Falha na pesquisa secundaria da pauta manual (${query}): ${error.message}`);
    }
  }
  return dedupeAndRankResearchItems(results).slice(0, 4);
}

async function discoverSecondarySourcesForResearchItem(researchItem) {
  const queries = buildSecondarySearchQueriesForResearchItem(researchItem);
  const primaryUrl = normalizePublicUrl(researchItem?.link);
  const results = [];
  for (const query of queries) {
    const sourceUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:7d`)}&hl=es&gl=ES&ceid=ES:es`;
    try {
      const items = await discoverItemsForSource([`Búsqueda de contraste: ${query}`, sourceUrl, 'regional_media']);
      for (const item of items.slice(0, 10)) {
        const enrichedItem = (await enrichResearchItemsFromSources([item]))[0];
        if (enrichedItem?.sourceResolutionRejected) continue;
        const normalizedFinalUrl = normalizePublicUrl(enrichedItem?.link || item.link);
        if (!normalizedFinalUrl || normalizedFinalUrl === primaryUrl) continue;
        if (!sourceDirectlyMatchesArticle({
          ...enrichedItem,
          url: normalizedFinalUrl,
          link: normalizedFinalUrl,
        }, {
          title: researchItem?.sourceTitle || researchItem?.title || '',
          subtitle: '',
          summary: researchItem?.sourceDescription || researchItem?.description || '',
          tags: [researchItem?.territory, researchItem?.sourceName].filter(Boolean),
        })) continue;
        results.push({
          ...enrichedItem,
          link: normalizedFinalUrl,
          sourceUrl: normalizedFinalUrl,
          sourceName: enrichedItem.sourceName || item.sourceName || `Búsqueda de contraste: ${query}`,
          sourceTier: enrichedItem.sourceTier || item.sourceTier || 'regional_media',
          territory: researchItem?.territory || item.territory || '',
        });
      }
    } catch (error) {
      console.warn(`Falha na busca secundaria da pauta (${query}): ${error.message}`);
    }
  }
  return dedupeAndRankResearchItems(results)
    .filter((item) => normalizePublicUrl(item.link) !== primaryUrl)
    .slice(0, 4);
}

function buildSubjectVisualSearchQueries(article = {}, researchItems = []) {
  const queries = new Set();
  const add = (value) => {
    const cleaned = cleanMarkdownLabel(value, '')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 8) queries.add(cleaned);
  };
  const text = normalizeText([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    article.category,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(researchItems || []).map((item) => item?.title || item?.sourceTitle || item?.description || ''),
  ].filter(Boolean).join(' '));
  const territory = normalizeTerritoryLabel(article?.editorial_meta?.territory || article?.territory || (Array.isArray(article.tags) ? article.tags.find((tag) => TERRITORY_KEY_TO_LABEL.has(normalizeTerritoryKey(tag))) : ''), '');
  const title = cleanMarkdownLabel(article.title || '', '').replace(/\s*\|\s*.*$/, '');
  const subjects = extractNamedSubjects([
    article.title,
    article.summary,
    ...(researchItems || []).map((item) => item?.title || item?.sourceTitle || ''),
  ].join(' '))
    .filter((subject) => !/(as noticias|regi[oó]n de murcia|murcia|espa[ñn]a|valle de ricote|google news)/i.test(subject))
    .slice(0, 3);
  const namedHumanSubject = articleHasNamedHumanSubject(article, researchItems);
  for (const subject of subjects) {
    add(`"${subject}" foto`);
    if (namedHumanSubject) add(`"${subject}" artista cantante foto`);
    add(territory ? `"${subject}" "${territory}" foto` : `"${subject}" Murcia foto`);
  }
  if (territory && territory !== 'Interés general') {
    add(`${territory} Murcia foto noticia`);
    add(`${territory} Murcia patrimonio plaza ayuntamiento`);
  }
  const specificTokens = getSpecificContentTokens(`${title} ${text}`).slice(0, 8);
  if (specificTokens.length >= 4) add(`${specificTokens.slice(0, 6).join(' ')} foto`);
  if (title && territory) add(`${territory} ${title.slice(0, 90)} foto`);
  if (/\b(alcalde|alcaldesa|concejal|concejala|diputad|senador|senadora|presidente|presidenta|director|directora)\b/.test(text) && subjects.length) {
    for (const subject of subjects.slice(0, 2)) add(`"${subject}" cargo publico Murcia foto`);
  }
  if (/\b(f[uú]tbol|club|equipo|liga|torneo|partido|jornada|gol|marcador|victoria|derrota|empate)\b/.test(text)) {
    add(`${specificTokens.slice(0, 6).join(' ')} club equipo foto`);
  }
  return [...queries].slice(0, 5);
}

function subjectVisualItemLooksRelevant(item = {}, article = {}, query = '') {
  const articleText = normalizeText([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    article.category,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].filter(Boolean).join(' '));
  const itemText = normalizeText([
    item.title,
    item.sourceTitle,
    item.description,
    item.sourceDescription,
    item.sourceArticleText,
    item.sourceName,
    item.link,
    query,
  ].filter(Boolean).join(' '));
  if (!itemText) return false;
  const territory = normalizeTerritoryLabel(article?.editorial_meta?.territory || article?.territory || (Array.isArray(article.tags) ? article.tags.find((tag) => TERRITORY_KEY_TO_LABEL.has(normalizeTerritoryKey(tag))) : ''), '');
  const territoryKey = normalizeText(territory);
  const subjects = getArticleSubjects(article)
    .filter((subject) => !/(as noticias|regi[oó]n de murcia|murcia|espa[ñn]a|valle de ricote|google news)/i.test(subject))
    .filter((subject) => !territoryKey || normalizeText(subject) !== territoryKey);
  const tokens = getSpecificContentTokens([
    article.title,
    article.subtitle,
    article.summary,
  ].filter(Boolean).join(' ')).slice(0, 8);
  const hits = tokens.filter((token) => itemText.includes(normalizeText(token))).length;
  const hasSubjectHit = subjects.some((subject) => itemText.includes(subject));
  const needsExactContext = /\b(accidente|incendio|rescate|detenido|detenida|fallece|muere|evento|fiesta|feria|concierto|programa|agenda|curso|taller|partido|torneo|gol|victoria|derrota|empate|obra|corte\s+de\s+agua|corte\s+de\s+tr[aá]fico)\b/.test(articleText);
  const isPublicPersonStory = /\b(alcalde|alcaldesa|concejal|concejala|diputad|senador|senadora|presidente|presidenta|director|directora)\b/.test(articleText);
  if (hasSubjectHit) {
    if (needsExactContext && hits === 0 && !isPublicPersonStory) return false;
    return true;
  }
  if (hits >= 3) return true;
  if (territoryKey && itemText.includes(territoryKey) && !needsExactContext && hits >= 1) return true;
  return false;
}

function publicSubjectImageLooksRelevant(candidate = {}, article = {}, researchItems = []) {
  const articleText = getArticleVisualSearchText(article, researchItems);
  const candidateVisualText = normalizeText([
    candidate.url,
    candidate.caption,
    candidate.sourceName,
    candidate.sourceUrl,
  ].filter(Boolean).join(' '));
  const candidateText = normalizeText([
    candidateVisualText,
    candidate.query,
  ].filter(Boolean).join(' '));
  if (!candidateText) return false;

  const territory = getArticleTerritoryLabel(article, researchItems);
  const territoryKey = normalizeText(territory);
  const subjects = getArticleSubjects(article)
    .filter((subject) => !/(as noticias|regi[oó]n de murcia|murcia|espa[ñn]a|valle de ricote|google news)/i.test(subject))
    .filter((subject) => !territoryKey || normalizeText(subject) !== territoryKey);
  const tokens = getSpecificContentTokens([
    article.title,
    article.subtitle,
    article.summary,
  ].filter(Boolean).join(' ')).slice(0, 8);
  const hits = tokens.filter((token) => candidateVisualText.includes(normalizeText(token))).length;
  const hasSubjectHit = candidateHasConcreteSubjectHit(candidate, article, researchItems)
    || subjects.some((subject) => candidateVisualText.includes(subject));
  const hasTerritoryHit = Boolean(territoryKey && candidateVisualText.includes(territoryKey));
  const contextualAllowed = articleCanUseContextualPublicSubjectImage(article, researchItems);
  const directSubjectRequired = articleRequiresDirectSubjectCover(article, researchItems);
  const officialLocalVisual = /official_government|territory_public|public_subject|ayuntamiento|municipio|turismo|plaza|pueblo|ciudad|sede|fachada/i.test([
    candidate.source,
    candidate.sourceTier,
    candidate.sourceName,
    candidate.caption,
    candidate.url,
  ].filter(Boolean).join(' '));

  if (directSubjectRequired && candidateIsOnlyLooseTerritoryMatch(candidate, article, researchItems)) return false;
  if (directSubjectRequired && !hasSubjectHit && hits < 3 && !isMunicipalAdministrativeArticle(article, researchItems)) return false;
  if (hasSubjectHit && (contextualAllowed || hits >= 1)) return true;
  if (hits >= 3) return true;
  if (isMunicipalAdministrativeArticle(article, researchItems) && hasTerritoryHit && officialLocalVisual) return true;
  if (contextualAllowed && hasTerritoryHit && hits >= 1 && officialLocalVisual) return true;
  if (contextualAllowed && /municipal|ayuntamiento|pleno|servicio publico|servicio p[uú]blico|tasa|ibi|residuos|fiscal|tribut/i.test(articleText) && officialLocalVisual) return true;
  return false;
}

function buildPublicSubjectImagePageUrls(article = {}, researchItems = []) {
  const urls = new Map();
  const add = (url, label = '', tier = '') => {
    const normalizedUrl = normalizePublicUrl(url);
    if (!normalizedUrl) return;
    urls.set(normalizedUrl, { url: normalizedUrl, label, tier });
  };
  const territory = getArticleTerritoryLabel(article, researchItems);
  const territoryKey = normalizeTerritoryKey(territory);
  const primaryHost = (() => {
    try {
      const primaryUrl = normalizePublicUrl(article.primarySourceUrl || researchItems[0]?.link || researchItems[0]?.sourceUrl);
      return primaryUrl ? new URL(primaryUrl).hostname.replace(/^www\./i, '') : '';
    } catch {
      return '';
    }
  })();

  for (const item of researchItems.slice(0, 5)) {
    const itemUrl = normalizePublicUrl(item?.link || item?.sourceUrl);
    if (!itemUrl) continue;
    if (/official_government|official_social|local_priority|regional_media/i.test(String(item?.sourceTier || ''))) {
      add(itemUrl, item.sourceName || item.title || '', item.sourceTier || '');
      try {
        const origin = new URL(itemUrl).origin;
        add(origin, item.sourceName || item.title || '', item.sourceTier || '');
      } catch {
        // Ignore invalid URLs already normalized above.
      }
    }
  }

  for (const [name, url, tier] of SOURCES) {
    const sourceTerritory = normalizeTerritoryLabel(name.replace(/^(?:Ayuntamiento|Instagram oficial Ayuntamiento|Facebook oficial Ayuntamiento|X oficial Ayuntamiento|YouTube oficial Ayuntamiento)\s+de\s+/i, ''), '');
    const nameKey = normalizeTerritoryKey(name);
    const sourceHost = (() => {
      try { return new URL(url).hostname.replace(/^www\./i, ''); } catch { return ''; }
    })();
    const matchesTerritory = territoryKey && (nameKey.includes(territoryKey) || normalizeTerritoryKey(sourceTerritory) === territoryKey);
    const matchesPrimaryHost = primaryHost && sourceHost && (primaryHost === sourceHost || primaryHost.endsWith(`.${sourceHost}`) || sourceHost.endsWith(`.${primaryHost}`));
    if (!matchesTerritory && !matchesPrimaryHost) continue;
    if (!/official_government|local_priority|regional_media/i.test(tier)) continue;
    add(url, name, tier);
  }

  const expanded = new Map(urls);
  for (const item of urls.values()) {
    try {
      const base = new URL(item.url).origin;
      if (territory && CORE_PUEBLOS.has(territory)) {
        add(`${base}/turismo/`, item.label, item.tier);
        add(`${base}/municipio/`, item.label, item.tier);
        add(`${base}/galeria/`, item.label, item.tier);
      }
    } catch {
      // Ignore.
    }
  }

  return Array.from(new Map([...expanded, ...urls]).values()).slice(0, 10);
}

async function discoverPublicSubjectImageCandidates(article = {}, researchItems = [], usedCoverImageKeys = new Set()) {
  const pages = buildPublicSubjectImagePageUrls(article, researchItems);
  const candidates = [];
  const seen = new Set();

  for (const page of pages) {
    try {
      const response = await fetchWithTimeout(page.url, 14000, {
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'User-Agent': EDITORIAL_USER_AGENT,
        },
      });
      if (!response.ok) continue;
      const contentType = response.headers.get('content-type') || '';
      if (!/html|xml|text/i.test(contentType)) continue;
      const html = await responseTextWithCharset(response);
      const images = extractPublicImagesFromFullMarkup(html, page.url);
      for (const image of images) {
        const imageUrl = normalizePublicUrl(image.imageUrl, page.url);
        if (!imageUrl || seen.has(imageUrl)) continue;
        const key = normalizeCoverImageIdentityUrl(imageUrl);
        if (key && usedCoverImageKeys.has(key)) continue;
        const candidate = {
          url: imageUrl,
          caption: cleanMarkdownLabel(
            image.caption || `Imagen pública localizada en ${page.label || inferSourceNameFromUrl(page.url, 'fuente pública')}.`,
            'Imagen pública relacionada al tema.',
          ),
          source: 'public_subject_image',
          sourceName: page.label || inferSourceNameFromUrl(page.url, 'fuente pública'),
          sourceUrl: page.url,
          sourceTier: page.tier || 'public_subject_search',
          query: page.label || page.url,
        };
        if (!publicSubjectImageLooksRelevant(candidate, article, researchItems)) continue;
        seen.add(imageUrl);
        candidates.push(candidate);
      }
    } catch (error) {
      console.warn(`Falha ao buscar imagem pública do assunto (${page.url}): ${error.message}`);
    }
    if (candidates.length >= 10) break;
  }

  return candidates.slice(0, 10);
}

function normalizeAiPublicVisualCandidate(candidate = {}) {
  const genericUrl = candidate?.url || '';
  const genericUrlLooksImage = /\.(?:jpe?g|png|webp|avif)(?:[?#].*)?$/i.test(String(genericUrl || ''));
  const rawImageUrl = candidate?.imageUrl || candidate?.image || candidate?.image_url || (genericUrlLooksImage ? genericUrl : '');
  const rawPageUrl = candidate?.pageUrl || candidate?.sourceUrl || candidate?.source_url || (genericUrlLooksImage ? '' : genericUrl);
  const sourceUrl = normalizePublicUrl(rawPageUrl);
  const imageUrl = normalizePublicUrl(rawImageUrl, sourceUrl || undefined);
  if (!sourceUrl && !imageUrl) return null;
  return {
    imageUrl,
    sourceUrl: sourceUrl || imageUrl,
    title: cleanMarkdownLabel(candidate?.title || candidate?.caption || candidate?.description || '', '').slice(0, 220),
    sourceName: cleanMarkdownLabel(candidate?.sourceName || inferSourceNameFromUrl(sourceUrl || imageUrl, 'Búsqueda visual pública'), '').slice(0, 120),
    caption: cleanMarkdownLabel(candidate?.caption || candidate?.description || candidate?.title || '', '').slice(0, 260),
    reason: cleanMarkdownLabel(candidate?.reason || '', '').slice(0, 260),
  };
}

async function discoverAiPublicVisualCandidates(article = {}, researchItems = [], usedCoverImageKeys = new Set()) {
  if (EDITORIAL_AI_SEARCH_DISABLED || !OPENAI_API_KEY) return [];
  const title = cleanMarkdownLabel(article.title || '', '').slice(0, 220);
  const summary = cleanMarkdownLabel(article.summary || article.subtitle || '', '').slice(0, 520);
  if (!title && !summary) return [];
  const territory = getArticleTerritoryLabel(article, researchItems);
  const sourceContext = (researchItems || []).slice(0, 4).map((item, index) => {
    const itemUrl = normalizePublicUrl(item?.link || item?.sourceUrl);
    return `${index + 1}. ${item?.sourceName || inferSourceNameFromUrl(itemUrl, 'Fuente')} - ${item?.title || item?.sourceTitle || ''}\n${itemUrl || ''}`;
  }).join('\n');
  const prompt = `
Busca en la web imágenes públicas reales que puedan servir como portada editorial de AS Noticias.

La búsqueda debe ser por el asunto concreto de la noticia, no solo por el territorio ni por una palabra aislada. Puede ser una persona, institución, edificio, evento, equipo, producto, calle, servicio público, objeto o lugar citado.

Orden editorial:
- Prioriza imágenes publicadas dentro del artículo/fuente, galerías oficiales, páginas institucionales, perfiles oficiales o páginas públicas directamente relacionadas.
- Si no hay imagen exacta, busca una imagen pública contextual claramente relacionada con el tema.
- No devuelvas carteles, flyers, screenshots, logos aislados, banners, imágenes genéricas, imágenes de otra noticia que contradigan el contexto ni fotos elegidas solo porque comparten municipio, persona o palabra clave.
- Cuando el hecho sea específico, exige relación visual concreta con el hecho central. Los ejemplos no son reglas cerradas: la regla es evitar cualquier imagen que no haga sentido con la materia.
- Si encuentras una URL directa de imagen real, úsala en imageUrl. Si solo encuentras la página donde está la imagen, usa pageUrl. No inventes URLs.
- No uses Pexels ni bancos de stock en esta etapa.

Noticia:
Título: ${title}
Resumen: ${summary}
Territorio: ${territory || 'no indicado'}
Categoría/tags: ${[
    article.categoryTopic,
    article.category,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].filter(Boolean).join(', ')}

Fuentes conocidas:
${sourceContext || 'Sin fuentes adicionales.'}

Devuelve solo JSON:
{
  "candidates": [
    {
      "title": "qué muestra la imagen",
      "imageUrl": "URL directa de imagen si existe",
      "pageUrl": "URL pública donde aparece la imagen",
      "sourceName": "fuente pública",
      "caption": "leyenda breve",
      "reason": "por qué representa esta noticia"
    }
  ]
}
`;

  try {
    const response = await fetchOpenAiWithRetry('busca visual pública assistida', 'https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_SEARCH_MODEL,
        reasoning: { effort: OPENAI_SEARCH_REASONING_EFFORT },
        input: prompt,
        tools: [{ type: 'web_search', search_context_size: 'low' }],
        tool_choice: 'auto',
        max_output_tokens: 1500,
      }),
    }, 1);
    const payload = await response.json();
    const text = extractResponsesText(payload);
    let parsed = {};
    try {
      parsed = JSON.parse(text || '{}');
    } catch {
      const jsonText = extractFirstJsonObject(text);
      parsed = jsonText ? JSON.parse(jsonText) : {};
    }
    const normalizedCandidates = (Array.isArray(parsed?.candidates) ? parsed.candidates : [])
      .map(normalizeAiPublicVisualCandidate)
      .filter(Boolean)
      .slice(0, 8);
    const candidates = [];
    const seen = new Set();
    const addCandidate = (url, candidate, caption = '') => {
      const imageUrl = normalizePublicUrl(url, candidate.sourceUrl);
      if (!imageUrl || seen.has(imageUrl)) return;
      const key = normalizeCoverImageIdentityUrl(imageUrl);
      if (key && usedCoverImageKeys.has(key)) return;
      const visualCandidate = {
        url: imageUrl,
        caption: cleanMarkdownLabel(
          caption || candidate.caption || candidate.title || candidate.reason || 'Imagen pública relacionada al tema.',
          'Imagen pública relacionada al tema.',
        ),
        source: 'ai_public_visual_image',
        sourceName: candidate.sourceName || inferSourceNameFromUrl(candidate.sourceUrl, 'Búsqueda visual pública'),
        sourceUrl: candidate.sourceUrl,
        sourceTier: 'ai_public_visual_search',
        query: `${title} ${territory}`.trim(),
      };
      if (!publicSubjectImageLooksRelevant(visualCandidate, article, researchItems)) return;
      seen.add(imageUrl);
      candidates.push(visualCandidate);
    };

    for (const candidate of normalizedCandidates) {
      if (candidate.imageUrl) {
        addCandidate(candidate.imageUrl, candidate);
      }
      if (!candidate.sourceUrl || candidates.length >= 10) continue;
      try {
        const responseFromPage = await fetchWithTimeout(candidate.sourceUrl, 12000, {
          headers: {
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'User-Agent': EDITORIAL_USER_AGENT,
          },
        });
        if (!responseFromPage.ok) continue;
        const contentType = responseFromPage.headers.get('content-type') || '';
        if (!/html|xml|text/i.test(contentType)) continue;
        const html = await responseTextWithCharset(responseFromPage);
        const pageImages = extractPublicImagesFromFullMarkup(html, candidate.sourceUrl);
        for (const image of pageImages.slice(0, 6)) {
          addCandidate(image.imageUrl, candidate, image.caption || candidate.caption);
        }
      } catch (error) {
        console.warn(`Falha ao abrir página de busca visual pública (${candidate.sourceUrl}): ${error.message}`);
      }
      if (candidates.length >= 10) break;
    }
    return candidates.slice(0, 10);
  } catch (error) {
    console.warn(`Busca visual pública assistida indisponível: ${error.message}`);
    return [];
  }
}

async function discoverSubjectVisualCandidates(article = {}, researchItems = [], usedCoverImageKeys = new Set()) {
  const queries = buildSubjectVisualSearchQueries(article, researchItems);
  const primaryUrls = new Set(
    (researchItems || [])
      .map((item) => normalizePublicUrl(item?.link || item?.sourceUrl))
      .filter(Boolean),
  );
  const candidates = [];
  const seen = new Set();
  for (const query of queries) {
    const sourceUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:180d`)}&hl=es&gl=ES&ceid=ES:es`;
    try {
      const items = await discoverItemsForSource([`Búsqueda visual: ${query}`, sourceUrl, 'subject_visual_search']);
      const enrichedItems = await enrichResearchItemsFromSources(items.slice(0, 6));
      for (const item of enrichedItems) {
        if (item?.sourceResolutionRejected) continue;
        const itemUrl = normalizePublicUrl(item?.link || item?.sourceUrl);
        if (!itemUrl || primaryUrls.has(itemUrl)) continue;
        if (!subjectVisualItemLooksRelevant(item, article, query)) continue;
        const images = [
          ...(Array.isArray(item.sourceImages) ? item.sourceImages : []),
          item.imageUrl ? { imageUrl: item.imageUrl, caption: item.sourceTitle || item.title || '' } : null,
        ].filter(Boolean);
        for (const image of images.slice(0, 4)) {
          const imageUrl = normalizePublicUrl(image.imageUrl, itemUrl);
          if (!imageUrl || seen.has(imageUrl)) continue;
          const key = normalizeCoverImageIdentityUrl(imageUrl);
          if (key && usedCoverImageKeys.has(key)) continue;
          seen.add(imageUrl);
          candidates.push({
            url: imageUrl,
            caption: cleanMarkdownLabel(
              `${image.caption || item.sourceTitle || item.title || 'Imagen pública relacionada al tema.'} Búsqueda visual: ${query}`,
              'Imagen pública relacionada al tema.',
            ),
            source: 'subject_visual_search_image',
            sourceName: item.sourceName || `Búsqueda visual: ${query}`,
            sourceUrl: itemUrl,
            sourceTier: item.sourceTier || 'subject_visual_search',
            query,
          });
        }
      }
    } catch (error) {
      console.warn(`Falha na busca visual da pauta (${query}): ${error.message}`);
    }
    if (candidates.length >= 8) break;
  }
  return candidates.slice(0, 8);
}

function classifyCoverSubject(article) {
  const text = normalizeText([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(article.content) ? article.content : []),
  ].join(' '));

  if (/\b(pessoa|executivo|executiva|ceo|cmo|cco|fundador|fundadora|diretor|diretora|lider|lideranca|lideranca|presidente|nomeia|contrata|promove|assume|chaves|pretto)\b/i.test(text)) {
    return 'person';
  }
  if (/\b(produto|embalagem|packaging|linha|sabor|steak|grillers|gloss|app|interface|plataforma|loja|varejo|showroom)\b/i.test(text)) {
    return 'product';
  }
  if (/\b(logo|logotipo|wordmark|identidade|rebrand|redesign|marca|brand|campanha|sede|fachada|escritorio|escritório)\b/i.test(text)) {
    return 'brand';
  }
  return 'business';
}

function normalizeTextAfterInlineQuote(value) {
  return String(value || '').replace(/([“"«][^”"»]{18,420}[”"»])\s*[,.;:!?\-]*\s+(\p{Ll})/gu, (_, quote, firstLetter) => (
    `${quote}\n\n${String(firstLetter).toLocaleUpperCase('es-ES')}`
  ));
}

function splitPackedArticleText(value) {
  const rawText = normalizeTextAfterInlineQuote(String(value || '').replace(/\r\n?/g, '\n').trim());
  if (!rawText) return [];
  if (/\n{2,}|^#{2,3}\s+|^>\s+/m.test(rawText)) return [rawText.replace(/\n{3,}/g, '\n\n').trim()];

  const text = rawText.replace(/\s+/g, ' ').trim();
  return text
    .replace(/([.!?])\s+(?=[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[a-záéíóúñ]+){0,7}\s+[A-ZÁÉÍÓÚÑ])/g, '$1\n\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 24);
}

async function referenceImageToInputDataUrl(imageUrl, source = 'referência') {
  const normalizedUrl = normalizePublicUrl(imageUrl);
  if (!normalizedUrl || /\.svg(?:$|[?#])/i.test(normalizedUrl)) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(normalizedUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        Referer: normalizePublicUrl(source) || PORTAL_ORIGIN,
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
    if (!response.ok) return null;

    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/') || /svg/i.test(contentType)) return null;

    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) return null;

    const image = sharp(buffer).rotate();
    const metadata = await image.metadata();
    if (!metadata.width || !metadata.height || metadata.width < 260 || metadata.height < 180) return null;

    const preparedBuffer = await image
      .resize(1536, 1536, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .png({ compressionLevel: 9 })
      .toBuffer();

    return {
      imageUrl: `data:image/png;base64,${preparedBuffer.toString('base64')}`,
      sourceUrl: normalizedUrl,
      width: metadata.width,
      height: metadata.height,
    };
  } catch (error) {
    console.warn(`Falha ao preparar imagem de referência (${source}): ${error.message}`);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function buildReferenceImageInputs(referenceImages = []) {
  const inputs = [];
  const seen = new Set();
  for (const reference of referenceImages) {
    const url = normalizePublicUrl(reference?.url || reference?.imageUrl || reference?.originalUrl);
    if (
      !url
      || seen.has(url)
      || isLikelyWeakCoverImageCandidate(url, reference?.caption)
    ) continue;
    seen.add(url);
    const prepared = await referenceImageToInputDataUrl(url, reference?.sourceUrl || reference?.sourceName || reference?.caption || 'referência visual');
    if (prepared) inputs.push(prepared);
    if (inputs.length >= 3) break;
  }
  return inputs;
}

function extractResponseText(payload) {
  if (typeof payload?.output_text === 'string') return payload.output_text;
  if (!Array.isArray(payload?.output)) return '';
  return payload.output
    .flatMap((item) => Array.isArray(item?.content) ? item.content : [])
    .map((part) => part?.text || part?.output_text || '')
    .filter(Boolean)
    .join('\n')
    .trim();
}

async function validateCoverBufferForSocialCrops(buffer, article) {
  if (!OPENAI_API_KEY || !Buffer.isBuffer(buffer) || buffer.length < 1024) {
    return { ok: true, reason: 'qa_unavailable' };
  }

  if (await imageHasHardSplitCardSeam(buffer, 'imagem gerada por IA')) {
    return { ok: false, reason: 'La imagen parece un card/flyer dividido en bloques o collage.' };
  }

  let previewBuffer;
  try {
    previewBuffer = await sharp(buffer)
      .rotate()
      .resize(768, 432, { fit: 'cover', position: 'center' })
      .jpeg({ quality: 78 })
      .toBuffer();
  } catch (error) {
    console.warn(`Falha ao preparar QA visual da capa: ${error.message}`);
    return { ok: true, reason: 'qa_prepare_failed' };
  }

  const prompt = `
Eres director visual de AS Noticias. Evalúa si esta portada 16:9 puede publicarse como master para web, Instagram feed 4:5 y Stories 9:16.

Artículo:
${article.title || ''}
${article.summary || article.subtitle || ''}

Criterios obligatorios:
- Debe ser una foto/editorial realista, no flyer, cartel, card, collage, screenshot ni imagen llena de texto.
- El sujeto principal debe quedar dentro del recorte central de Stories 9:16: cara, torso/objeto clave y la razón visual de la noticia deben seguir siendo claros si se recortan los laterales.
- También debe funcionar en recorte central 4:5 para feed.
- No aceptes sujetos principales pegados a la derecha/izquierda o dependientes de zonas laterales.
- Si hay persona protagonista, su rostro y cuerpo principal deben estar centrados o dentro del área central segura; no basta con dejar espacio para texto.

Devuelve solo JSON:
{"ok":true|false,"reason":"motivo breve en español"}
`.trim();

  try {
    const response = await fetchOpenAiWithRetry('QA visual de portada social-safe', 'https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_CHAT_MODEL,
        reasoning: { effort: OPENAI_TEXT_REASONING_EFFORT },
        input: [{
          role: 'user',
          content: [
            { type: 'input_text', text: prompt },
            {
              type: 'input_image',
              image_url: `data:image/jpeg;base64,${previewBuffer.toString('base64')}`,
              detail: 'low',
            },
          ],
        }],
      }),
    }, 1);
    const payload = await response.json();
    const text = extractResponseText(payload);
    const match = text.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : JSON.parse(text);
    return {
      ok: parsed?.ok === true,
      reason: String(parsed?.reason || 'QA visual rechazó la portada.').slice(0, 280),
    };
  } catch (error) {
    console.warn(`QA visual de portada indisponível; não bloqueou a publicação: ${error.message}`);
    return { ok: true, reason: 'qa_failed_open' };
  }
}

async function validateRawCoverCandidateRelevance(candidate = {}, article = {}) {
  if (!candidate?.url) return { ok: false, reason: 'candidate_without_url' };
  if (isManualRequestedCoverCandidate(candidate)) return { ok: true, reason: 'manual_requested_cover' };
  if (candidateHasVisualDomainMismatch(candidate, article)) {
    return { ok: false, reason: 'La URL, archivo o leyenda de la imagen apunta a otro tema visual que no coincide con la noticia.' };
  }
  if (!OPENAI_API_KEY) return { ok: true, reason: 'semantic_qa_unavailable' };

  let previewBuffer;
  try {
    const response = await fetchWithTimeout(candidate.url, 16000, {
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        Referer: normalizePublicUrl(candidate.sourceUrl) || PORTAL_ORIGIN,
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
    if (!response.ok) return { ok: false, reason: `No se pudo leer la imagen candidata (${response.status}).` };
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.startsWith('image/') || /svg/i.test(contentType)) {
      return { ok: false, reason: 'La candidata no es una fotografía usable.' };
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 1024) return { ok: false, reason: 'La candidata está vacía o corrupta.' };
    previewBuffer = await sharp(buffer)
      .rotate()
      .resize(640, 360, { fit: 'cover', position: 'center' })
      .jpeg({ quality: 76 })
      .toBuffer();
  } catch (error) {
    console.warn(`QA semântico de capa não conseguiu ler candidata (${candidate.url}): ${error.message}`);
    return { ok: !candidateHasVisualDomainMismatch(candidate, article), reason: 'semantic_qa_fetch_failed' };
  }

  const prompt = `
Eres editor visual de AS Noticias. Decide si la imagen candidata puede ser portada directa de esta noticia.

Noticia:
Título: ${article.title || ''}
Resumen: ${article.summary || article.subtitle || ''}
Categoría/territorio/tags: ${[
    article.categoryTopic,
    article?.editorial_meta?.territory,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].filter(Boolean).join(', ')}

Datos de la imagen:
URL: ${candidate.url || ''}
Leyenda/metadatos: ${candidate.caption || ''}
Fuente: ${candidate.sourceName || ''} ${candidate.sourceUrl || ''}

Reglas:
- Acepta solo si la imagen representa directamente el hecho central, la persona, el lugar, el objeto o la acción de la noticia.
- Rechaza si parece foto de otra noticia, anuncio, motor/coche, deporte, comida, salud, cartelera u otro tema no mencionado por el artículo.
- Rechaza si es logo, icono, banner, card, flyer, collage, screenshot, publicidad o imagen genérica.
- Si la fuente es subject_visual_search_image, acepta solo si la imagen se relaciona con el asunto concreto buscado. No basta que comparta una palabra, una persona o un municipio si la escena visual no representa el hecho central.
- Si la fuente es ai_public_visual_image, aplica el mismo criterio de búsqueda visual pública: debe representar el asunto, persona, institución, lugar, evento, equipo, producto, objeto o acción de la noticia, con buena calidad y proporción usable. Rechaza coincidencias flojas, solo territoriales o basadas en una palabra suelta.
- Si la fuente es public_subject_image, acepta una imagen pública real del asunto, lugar, institución, persona, evento u objeto citado. Para temas municipales/administrativos rutinarios, una foto real del ayuntamiento, sede, plaza o municipio citado es preferible a documentos falsos o IA, pero solo si no contradice el asunto de la noticia.
- Si la fuente es Pexels o stock_contextual, acepta una fotografía real contextual cuando representa de forma limpia la categoría, el lugar general o la acción principal de la noticia sin inventar identidades, logos, equipos, marcadores ni detalles factuales.
- Si la noticia nombra a una persona, artista, político, deportista, equipo, evento concreto, institución u organismo reconocible, acepta solo una imagen real o pública directamente ligada a ese sujeto. Rechaza paisajes, plazas, valles o fotos solo territoriales aunque el municipio coincida.
- Para artistas/personas, la portada debe mostrar a esa persona o material visual directamente vinculado a su actuación/obra. No sustituyas a la persona por una foto bonita del pueblo.
- Para instituciones u órganos, prioriza sede, edificio, fachada, acto público o escena real de atención/servicio. Rechaza logos aislados como portada.
- Para eventos, deportes, sucesos o temas sensibles, la imagen debe representar el hecho o su contexto visual directo. No aceptes una imagen solo porque comparta una palabra, una fuente o el mismo lugar.

Devuelve solo JSON:
{"ok":true|false,"reason":"motivo breve en español"}
`.trim();

  try {
    const response = await fetchOpenAiWithRetry('QA semântico de imagem de capa', 'https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_CHAT_MODEL,
        reasoning: { effort: OPENAI_TEXT_REASONING_EFFORT },
        input: [{
          role: 'user',
          content: [
            { type: 'input_text', text: prompt },
            {
              type: 'input_image',
              image_url: `data:image/jpeg;base64,${previewBuffer.toString('base64')}`,
              detail: 'low',
            },
          ],
        }],
      }),
    }, 1);
    const payload = await response.json();
    const text = extractResponseText(payload);
    const match = text.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : JSON.parse(text);
    return {
      ok: parsed?.ok === true,
      reason: String(parsed?.reason || 'QA semántico rechazó la portada.').slice(0, 280),
    };
  } catch (error) {
    console.warn(`QA semântico de capa indisponível: ${error.message}`);
    return { ok: !candidateHasVisualDomainMismatch(candidate, article), reason: 'semantic_qa_failed_heuristic_only' };
  }
}

function buildGeneratedCoverPrompt(article, referenceInputs = []) {
  const subjectType = classifyCoverSubject(article);
  const articleContext = [
    `Title: ${article.title || ''}`,
    `Summary: ${article.summary || ''}`,
    `Source: ${article.primarySourceName || ''} ${article.primarySourceUrl || ''}`,
    `Tags: ${Array.isArray(article.tags) ? article.tags.join(', ') : ''}`,
  ].join('\n');

  const subjectRule = {
    person: 'If the story is about people, preserve the real public figures from the reference image: facial identity, hair, body type, age range and styling cues. Reimagine them only into a more polished editorial portrait.',
    product: 'If the story is about a product, packaging or retail item, preserve the real product/packaging/brand cues from the reference image and show the product in a credible branded application, like the approved Eskort cover.',
    brand: 'If the story is about a brand, logo, campaign, office, storefront or identity, make the brand application clearly visible in the environment. The named brand/logo must be present as a real application, not a floating headline.',
    business: 'If the story is a broader business move, anchor the image in the named company, public figure, product, platform, office, store, interface or official visual reference from the source.',
  }[subjectType];

  const hasPosterReference = referenceInputs.length && /cartel|poster|flyer|arte|story|stories|programaci[oó]n|programacion/i.test([
    article.imagePrompt,
    article.primarySourceName,
    article.primarySourceUrl,
    Array.isArray(article.tags) ? article.tags.join(' ') : '',
  ].join(' '));
  const municipalAdministrativeCover = isMunicipalAdministrativeArticle(article);

  const noReferenceRule = subjectType === 'person'
    ? 'No public image file was available in the payload. If the story names a public person but no real visual reference was found, do not fabricate a recognizable face or pretend to show that exact person. Create a concrete documentary-style contextual scene tied to the office, place, institution, action or public setting of the story, without fake identity details.'
    : 'No public image file was available in the payload. Create a concrete, article-specific cover anchored in the named public brand, product, company, institution, public building, office, storefront, interface, campaign, place, object or action. Do not use a generic office, generic product, generic meeting, generic hands-with-phone, abstract gradient, chart or stock metaphor.';
  const referenceRule = referenceInputs.length
    ? [
        'Use the attached public reference image(s) as the factual base.',
        hasPosterReference
          ? 'When the reference is a poster/flyer/story, use it as factual visual briefing: preserve the named person/event/date/local mood, but create a clean 16:9 editorial cover without copying the text-heavy flyer composition.'
          : 'Edit/reimagine from them.',
        'Do not replace the subject with generic business photography, generic event photography or unrelated people.',
      ].join(' ')
    : noReferenceRule;

  return `${article.imagePrompt || ''}

AS Noticias cover standard:
${articleContext}

${referenceRule}
${subjectRule}
${municipalAdministrativeCover ? 'For municipal administrative, fiscal, tax, public notice or waste-service stories, do not create staged paperwork, fake forms, fake stamps, symbolic desks, castle backgrounds, abstract offices or invented documents. If AI is unavoidable, create a realistic local press photo of the named municipality: town hall exterior, municipal public-service setting, street/plaza context, or citizens at a real-looking municipal office, with no readable fake text.' : ''}

Create a polished, premium editorial news cover in 16:9. The result must look like the approved AS Noticias standard: specific subject, brand/person/product visible, tasteful composition, realistic light, no generic stock look.

Hard requirements:
- The cover must be photorealistic editorial photography, edge-to-edge filled 16:9, with no borders, no padding, no blurred side extensions, no poster collage and no letterboxing.
- Social crop safety is mandatory and has priority over hero text space: the same image must still make editorial sense when center-cropped to 4:5 and 9:16. Keep faces, bodies, logos, key objects and the reason for the story inside the central safe area.
- Treat the 16:9 cover as a multi-format master for web, Feed and Stories. Do not push the main subject to the far right or far left to create empty headline space. The important subject must sit centered or near-centered inside the vertical Stories zone and the central Feed/WhatsApp crop.
- If the visual subject is a person, show a complete readable composition in the central safe area: face, torso and key gesture/object visible in the central crop; no cropped torso-only image, no face cut off, no hand/key object cut off, no body sliced by the social crop, no unclear close-up.
- Never create a generic scene.
- Never create a conceptual cover when a concrete person, place, event, poster, official image or source visual exists.
- Never use a poster, flyer, banner, text-heavy card, screenshot, event artwork or graphic announcement as the cover image.
- For manual suggestions, treat attached posters/artwork as factual source material and OCR briefing only. If the attachment is a poster/flyer/banner, create a real photographic scene that represents the event/place/fact instead of reproducing the artwork.
- For cultural tribute stories, the cover must reflect the tribute subject named in the source; do not invent another performer or show an unrelated person with a microphone.
- For health, pregnancy, prevention or public-health campaigns, do not use anonymous cropped torsos, partial bodies, abstract clinic corners or stock pregnancy close-ups. Show a respectful, contextual, readable scene whose subject is complete enough to make sense in the center crop.
- People stories must show/reimagine the actual people from the source reference.
- If no real public reference image of a named person was found, do not generate a fake likeness of that person. Use a truthful contextual press scene instead.
- Product stories must show/reimagine the actual product, packaging, label, logo or application from the source reference.
- Brand/company stories may show the official identity only when it appears applied in a plausible real place: wall sign, packaging, storefront, interface, campaign piece, office plaque or product use. Do not use an isolated floating logo.
- Institution/public-body stories must not use an isolated logo as the cover. Use a real sede, fachada, public-service scene, official act, street/plaza context or applied real-world identity instead.
- No unrelated people, no unrelated logos, no fake company names, no large title cards, no artificial news headline, no abstract gradients, no random charts, no generic office meeting, no generic phone-in-hand.
- The image must look like a real, logical and contextual press photo: a believable subject, place, action or object directly connected to the article. It must immediately explain why this image belongs to this news item.
- Reject artificial-looking or symbolic compositions that could fit any institutional article. Avoid staged still lifes, generic paperwork, empty facades, anonymous hands, fake official objects, abstract metaphors and any scene that feels like a stock illustration instead of local journalism.
- If no usable real photo exists, create an organic documentary-style scene with people, place, object or action that feels like a natural local press photo, not a synthetic institutional illustration.
- No readable text, no fake typography, no watermark and no made-up signage unless the visible logo/text is part of a real photographed public reference and is the subject of the story.
- Before generating, answer the invisible reader questions implied by the article: who/what is the story about, why it matters, where it happens, and which concrete visual would make that immediately clear.
- Compose for a 16:9 news cover crop with the essential subject centered for social crops first, then leave any extra space only if it does not harm the central 9:16 and 4:5 crops.`;
}

async function generateImage(article, referenceImages = [], qaAttempt = 1, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return '';
  if (!OPENAI_API_KEY || !article.imagePrompt) return '';

  const referenceInputs = await buildReferenceImageInputs(referenceImages);
  const prompt = buildGeneratedCoverPrompt(article, referenceInputs);
  const input = referenceInputs.length
    ? [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: prompt },
          ...referenceInputs.map((reference) => ({
            type: 'input_image',
            image_url: reference.imageUrl,
            detail: 'auto',
          })),
        ],
      },
    ]
    : prompt;

  let response = null;
  const requestBody = {
    model: OPENAI_IMAGE_MAIN_MODEL,
    reasoning: { effort: OPENAI_IMAGE_REASONING_EFFORT },
    input,
    tools: [
      {
        type: 'image_generation',
        model: OPENAI_IMAGE_MODEL,
        action: referenceInputs.length ? 'edit' : 'generate',
        size: OPENAI_IMAGE_SIZE,
        quality: OPENAI_IMAGE_QUALITY,
        output_format: 'webp',
      },
    ],
    tool_choice: { type: 'image_generation' },
  };

  const retryAttempts = Number.isFinite(OPENAI_IMAGE_RETRY_ATTEMPTS) && OPENAI_IMAGE_RETRY_ATTEMPTS > 0
    ? OPENAI_IMAGE_RETRY_ATTEMPTS
    : 5;

  for (let attempt = 1; attempt <= retryAttempts; attempt += 1) {
    const controller = new AbortController();
    const imageTimeoutMs = article.manualSuggestion === true
      ? Math.max(180000, Number.isFinite(OPENAI_REQUEST_TIMEOUT_MS) ? OPENAI_REQUEST_TIMEOUT_MS : 0)
      : 180000;
    const timeout = setTimeout(() => controller.abort(), imageTimeoutMs);
    try {
      response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
      });
    } catch (error) {
      console.warn(`Falha ao chamar OpenAI para imagem (tentativa ${attempt}/${retryAttempts}): ${error.message}`);
      response = null;
    } finally {
      clearTimeout(timeout);
    }

    if (response?.ok) break;

    const status = response?.status || 0;
    const openAiError = await readOpenAiError(response);
    const retryable = status === 0
      || status >= 500
      || (status === 429 && !isNonRetryableOpenAiLimit(openAiError.code, openAiError.type, openAiError.message));
    const codeLabel = openAiError.code || openAiError.type || openAiError.message || 'sem detalhe';
    console.warn(`Falha ao gerar imagem: ${status || 'network'} (${codeLabel}) tentativa ${attempt}/${retryAttempts}`);
    if (!retryable || attempt === retryAttempts) {
      if (status === 429 && isNonRetryableOpenAiLimit(openAiError.code, openAiError.type, openAiError.message)) {
        const error = new Error(`OpenAI imagem ${status} (${codeLabel})`);
        error.openAiQuotaExhausted = true;
        throw error;
      }
      return '';
    }
    const waitMs = Math.max(
      getOpenAiRetryAfterMs(response),
      (attempt * 15000) + crypto.randomInt(1000, 5000),
    );
    await sleep(waitMs);
  }

  if (!response?.ok) return '';
  const payload = await response.json();
  const imageOutput = Array.isArray(payload.output)
    ? payload.output.find((item) => item?.type === 'image_generation_call')
    : null;
  const generatedResult = imageOutput?.result || imageOutput?.content?.[0]?.image_url || imageOutput?.content?.[0]?.url || '';

  let generatedBuffer;
  if (typeof generatedResult === 'string' && /^[A-Za-z0-9+/=]+$/.test(generatedResult)) {
    generatedBuffer = Buffer.from(generatedResult, 'base64');
  } else if (typeof generatedResult === 'string' && /^https?:\/\//i.test(generatedResult)) {
    const imageResponse = await fetch(generatedResult, { method: 'GET' });
    if (!imageResponse.ok) return '';
    generatedBuffer = Buffer.from(await imageResponse.arrayBuffer());
  } else {
    return '';
  }

  const normalizedBuffer = await normalizeImageToSixteenByNine(generatedBuffer, 'imagem gerada por IA');
  if (!normalizedBuffer) return '';

  const coverQa = await validateCoverBufferForSocialCrops(normalizedBuffer, article);
  if (!coverQa.ok) {
    console.warn(`Capa gerada rejeitada pelo QA visual (${qaAttempt}/2): ${coverQa.reason}`);
    if (qaAttempt < 2) {
      return generateImage({
        ...article,
        imagePrompt: [
          article.imagePrompt,
          `Previous cover rejected by AS Noticias visual QA: ${coverQa.reason}`,
          'Regenerate the cover with the main subject centered inside the central 9:16 Stories crop and 4:5 Feed crop. Do not create side-heavy hero composition, flyer, card, poster, text, collage or subject pushed to the right/left.',
        ].filter(Boolean).join('\n\n'),
      }, referenceImages, qaAttempt + 1, options);
    }
    if (options.allowLastResort === true) {
      console.warn(`Capa gerada aceita como fallback manual de último recurso apesar do QA visual: ${coverQa.reason}`);
    } else {
      return '';
    }
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const path = `automation/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${slugify(article.title)}.webp`;
  const { error } = await supabase.storage.from('post-images').upload(path, normalizedBuffer, {
    contentType: 'image/webp',
    upsert: false,
  });
  if (error) {
    console.warn(`Falha ao subir imagem: ${error.message}`);
    return '';
  }
  const { data } = supabase.storage.from('post-images').getPublicUrl(path);
  return data.publicUrl || '';
}

async function resolveFinalSourceUrl(url) {
  const normalizedUrl = normalizePublicUrl(url);
  if (!normalizedUrl) return '';
  if (!/(^|\.)news\.google\.com$/i.test(new URL(normalizedUrl).hostname)) return normalizedUrl;

  const decodedGoogleNewsUrl = await decodeGoogleNewsArticleUrl(normalizedUrl);
  if (decodedGoogleNewsUrl) return decodedGoogleNewsUrl;

  try {
    const response = await fetchWithTimeout(normalizedUrl, 12000, {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
    const html = await response.text().catch(() => '');
    const candidates = [
      html.match(/<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>/i)?.[1],
      html.match(/URL=([^"'>\s]+)/i)?.[1],
      html.match(/"(https?:\/\/[^"]*laverdad\.es[^"]+)"/i)?.[1],
      response.url,
    ].map((candidate) => normalizePublicUrl(decodeURIComponent(String(candidate || ''))))
      .filter(Boolean)
      .filter((candidate) => !/(^|\.)news\.google\.com$/i.test(new URL(candidate).hostname));

    return candidates[0] || normalizedUrl;
  } catch {
    return normalizedUrl;
  }
}

function getGoogleNewsArticleId(value) {
  try {
    const url = new URL(value);
    if (!/(^|\.)news\.google\.com$/i.test(url.hostname)) return '';
    const parts = url.pathname.split('/').filter(Boolean);
    const markerIndex = parts.findIndex((part) => part === 'articles' || part === 'read');
    return markerIndex >= 0 ? parts[markerIndex + 1] || '' : '';
  } catch {
    return '';
  }
}

function extractGoogleNewsDecodeParams(html) {
  const signature = String(html || '').match(/\bdata-n-a-sg=["']([^"']+)["']/i)?.[1] || '';
  const timestamp = String(html || '').match(/\bdata-n-a-ts=["']([^"']+)["']/i)?.[1] || '';
  return signature && timestamp ? { signature, timestamp } : null;
}

function extractDecodedUrlFromGoogleNewsBatch(text) {
  const raw = String(text || '').replace(/^\)\]\}'\s*/, '').trim();
  const body = raw.includes('\n\n') ? raw.slice(raw.indexOf('\n\n') + 2).trim() : raw;
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return '';
  }
  if (!Array.isArray(parsed)) return '';
  for (const entry of parsed) {
    const payload = Array.isArray(entry) ? entry[2] : '';
    if (typeof payload !== 'string') continue;
    try {
      const decoded = JSON.parse(payload)?.[1];
      const normalized = normalizePublicUrl(decoded);
      if (normalized && !isNewsGoogleUrl(normalized)) return normalized;
    } catch {
      // Keep scanning other batch entries.
    }
  }
  return '';
}

async function decodeGoogleNewsArticleUrl(url) {
  const articleId = getGoogleNewsArticleId(url);
  if (!articleId) return '';
  const candidatePages = [
    `https://news.google.com/articles/${articleId}`,
    `https://news.google.com/rss/articles/${articleId}`,
  ];

  let params = null;
  for (const pageUrl of candidatePages) {
    try {
      const response = await fetchWithTimeout(pageUrl, 12000);
      if (!response.ok) continue;
      params = extractGoogleNewsDecodeParams(await responseTextWithCharset(response));
      if (params) break;
    } catch {
      // Try the next Google News page form.
    }
  }
  if (!params) return '';

  try {
    const payload = [
      'Fbv4je',
      `["garturlreq",[["X","X",["X","X"],null,null,1,1,"ES:es",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"${articleId}",${params.timestamp},"${params.signature}"]`,
    ];
    const body = new URLSearchParams({
      'f.req': JSON.stringify([[payload]]),
    });
    const response = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': EDITORIAL_USER_AGENT,
      },
      body,
    });
    if (!response.ok) return '';
    return extractDecodedUrlFromGoogleNewsBatch(await response.text());
  } catch {
    return '';
  }
}

function buildManualFallbackImagePrompt(article, researchItem) {
  const title = cleanMarkdownLabel(article?.title || researchItem?.title || '', '');
  const summary = cleanMarkdownLabel(article?.summary || researchItem?.description || '', '');
  const territory = cleanMarkdownLabel(researchItem?.territory || '', '');
  const source = cleanMarkdownLabel(article?.primarySourceName || researchItem?.sourceName || '', '');
  return [
    `Create a realistic 16:9 editorial news cover for this AS Noticias article: "${title}".`,
    summary ? `Context: ${summary}.` : '',
    territory ? `Territory: ${territory}.` : '',
    source ? `Source context: ${source}.` : '',
    'The cover must be concrete and article-specific, never abstract or generic.',
    'If the story names public people, represent those named public figures in a credible journalistic scene related to the reported event.',
    'For bullfighting or local event stories, show the real event context: bullring, toreros, audience, arena atmosphere, and local setting, without fake text, posters, logos or headline overlays.',
    'No concept image, no symbolic stock photo, no generic city view, no unrelated people, no text card.',
    'The image must look like a real, logical and contextual press photo: a believable subject, place, action or object directly connected to the article.',
    'Reject artificial-looking or symbolic compositions that could fit any institutional article, including staged still lifes, generic paperwork, empty facades, anonymous hands, fake official objects, abstract metaphors and stock-like illustrations.',
    'If there is no usable public image, make it feel like an organic local press photo with people, place, object or action.',
  ].filter(Boolean).join('\n');
}

function ensureManualArticleImagePrompt(article, researchItem) {
  const prompt = String(article?.imagePrompt || '').trim();
  if (prompt.length >= 80) return article;
  return {
    ...article,
    imagePrompt: buildManualFallbackImagePrompt(article, researchItem),
  };
}

function isSupabasePostImageUrl(url) {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/post-images\/\S+$/i.test(String(url || '').trim());
}

async function getRemoteImageMetadata(imageUrl) {
  const normalizedUrl = normalizePublicUrl(imageUrl);
  if (!normalizedUrl) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(normalizedUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        Referer: PORTAL_ORIGIN,
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) return null;
    return await sharp(buffer).metadata();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function shouldUseManualCandidateAsCover(candidate) {
  const metadata = await getRemoteImageMetadata(candidate?.url);
  const width = Number(metadata?.width || 0);
  const height = Number(metadata?.height || 0);
  if (!width || !height) return false;
  if (width < 960 || height < 540) return false;
  const ratio = width / height;
  const text = normalizeText([candidate?.url, candidate?.caption, candidate?.source, candidate?.sourceName].join(' '));
  const looksLikePosterOrArtwork = /cartel|poster|arte|flyer|convocatoria|programacion|programación|texto|story|stories/i.test(text);
  if (looksLikePosterOrArtwork || isLikelyPosterOrBannerCoverCandidate(candidate)) return false;
  if (ratio < 1.45 || ratio > 2.05) return false;
  if (isLikelyWeakCoverImageCandidate(candidate?.url, candidate?.caption)) return false;
  return true;
}

async function mirrorReferenceImageToSupabase(imageUrl, slug, options = {}) {
  if (!imageUrl || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return imageUrl;
  if (/\.svg(?:$|[?#])/i.test(imageUrl)) return '';
  const allowManualCover = options.allowManualCover === true;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    if (!allowManualCover && isLikelyWeakCoverImageCandidate(imageUrl)) {
      return '';
    }

    const response = await fetch(imageUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        Referer: PORTAL_ORIGIN,
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
    if (!response.ok) return imageUrl;

    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return imageUrl;
    if (/svg/i.test(contentType)) return '';

    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) return imageUrl;
    const metadata = await sharp(buffer).metadata().catch(() => ({}));
    if (!allowManualCover && ((metadata.width && metadata.width < 960) || (metadata.height && metadata.height < 540))) {
      return '';
    }
    if (!allowManualCover && await imageHasHardSplitCardSeam(buffer, imageUrl)) {
      return '';
    }
    if (!allowManualCover && await imageLooksLikeTextDominatedGraphic(buffer, imageUrl)) {
      return '';
    }
    if (imageUrl.startsWith(`${SUPABASE_URL}/storage/v1/object/public/post-images/`)) {
      const ratio = metadata.width && metadata.height ? metadata.width / metadata.height : 0;
      if (metadata.width >= COVER_TARGET_WIDTH && metadata.height >= COVER_TARGET_HEIGHT && Math.abs(ratio - COVER_TARGET_RATIO) <= 0.02) {
        return imageUrl;
      }
    }

    const normalizedBuffer = await normalizeImageToSixteenByNine(buffer, `referência ${slug}`);
    if (!normalizedBuffer) return '';

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const hash = crypto.createHash('sha1').update(imageUrl).digest('hex').slice(0, 12);
    const objectPath = `references/${new Date().toISOString().slice(0, 10)}/${slug}-${hash}.webp`;
    const { error } = await supabase.storage.from('post-images').upload(objectPath, normalizedBuffer, {
      contentType: 'image/webp',
      upsert: true,
    });
    if (error) {
      console.warn(`Referência visual mantida na URL pública (${slug}): ${error.message}`);
      return '';
    }

    const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
    return data.publicUrl || imageUrl;
  } catch (error) {
    console.warn(`Referência visual mantida na URL pública (${slug}): ${error.message}`);
    return '';
  } finally {
    clearTimeout(timeout);
  }
}

function articleLooksTooSpecificForStockCover(article = {}) {
  const text = normalizeText([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    article.category,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].filter(Boolean).join(' '));
  return /\b(preg[oó]n|pregonera|fiestas?\s+patronales|inauguraci[oó]n|detenido|detenida|accidente|incendio|rescate|fallece|muere|corte\s+de\s+agua|obra\s+concreta|curso\s+gratuito|taller\s+de\s+dj|polvor[ií]n|feria\s+de\s+murcia|noria|concierto|torneo|partido|presentaci[oó]n|alcalde|alcaldesa|concejal|carmina|nombre\s+propio|f[uú]tbol|club|equipo|liga|gol|marcador|descuento|jornada|derrota|victoria|empate|castellonense|cieza|[0-9]+\s*[-–]\s*[0-9]+)\b/.test(text)
    || extractNamedSubjects(text).length >= 3;
}

function getArticleVisualSearchText(article = {}, researchItems = []) {
  return normalizeText([
    article.title,
    article.subtitle,
    article.summary,
    article.primarySourceName,
    article.primarySourceUrl,
    article.categoryTopic,
    article.category,
    article?.editorial_meta?.territory,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(researchItems) ? researchItems.slice(0, 4).flatMap((item) => [
      item?.title,
      item?.description,
      item?.sourceName,
      item?.territory,
      item?.link,
      item?.sourceUrl,
    ]) : []),
  ].filter(Boolean).join(' '));
}

function getArticleTerritoryLabel(article = {}, researchItems = []) {
  const fromMeta = normalizeTerritoryLabel(article?.editorial_meta?.territory || article?.territory || '', '');
  if (fromMeta && fromMeta !== 'Interés general') return fromMeta;
  const fromTags = Array.isArray(article.tags)
    ? article.tags.map((tag) => normalizeTerritoryLabel(tag, '')).find((label) => label && label !== 'Interés general')
    : '';
  if (fromTags) return fromTags;
  const fromItems = Array.isArray(researchItems)
    ? researchItems.map((item) => normalizeTerritoryLabel(item?.territory || inferItemTerritory(item), '')).find((label) => label && label !== 'Interés general')
    : '';
  return fromItems || '';
}

function getConcreteArticleSubjects(article = {}, researchItems = []) {
  const territory = getArticleTerritoryLabel(article, researchItems);
  const territoryKey = normalizeText(territory);
  const rawSubjects = extractNamedSubjects([
    article.title,
    article.subtitle,
    article.summary,
    article.primarySourceName,
    article.categoryTopic,
    article.category,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(researchItems) ? researchItems.slice(0, 4).flatMap((item) => [
      item?.title,
      item?.sourceTitle,
      item?.description,
      item?.sourceName,
    ]) : []),
  ].filter(Boolean).join(' '));
  return rawSubjects
    .map((subject) => normalizeText(subject).replace(/\s+/g, '-'))
    .filter(Boolean)
    .filter((subject) => !/(as-noticias|region-de-murcia|murcia|espana|valle-de-ricote|google-news|noticias|ayuntamiento)$/i.test(subject))
    .filter((subject) => !territoryKey || normalizeText(subject) !== territoryKey)
    .filter((subject, index, list) => list.indexOf(subject) === index)
    .slice(0, 6);
}

function articleHasNamedHumanSubject(article = {}, researchItems = []) {
  const text = getArticleVisualSearchText(article, researchItems);
  return /\b(artista|cantante|musico|musica|m[uú]sico|m[uú]sica|jazz|concierto|actuara|actuará|actuacion|actuaci[oó]n|pregoner|alcalde|alcaldesa|concejal|concejala|diputad|senador|senadora|presidente|presidenta|director|directora|deportista|jugador|jugadora|entrenador|entrenadora|autor|autora|vecino|vecina|profesor|profesora)\b/i.test(text)
    && getConcreteArticleSubjects(article, researchItems).length > 0;
}

function articleRequiresDirectSubjectCover(article = {}, researchItems = []) {
  const text = getArticleVisualSearchText(article, researchItems);
  if (isEducationalOpportunityArticle(article, researchItems)) return false;
  if (articleHasNamedHumanSubject(article, researchItems)) return true;
  if (isSpecificSportsResultArticle(article)) return true;
  if (/\b(cartelera|pel[ií]cula|film|obra|concierto|festival|evento|desfile|carroza|carrozas|exposici[oó]n|premio|campeonato|torneo|partido|club|equipo|incendio|accidente|detenido|detenida|rescate|fallece|muere|producto|marca|empresa|sede|fachada|instituci[oó]n|organismo|centro educativo|colegio|instituto|hospital|centro de salud)\b/i.test(text)
    && getConcreteArticleSubjects(article, researchItems).length > 0) {
    return true;
  }
  return false;
}

function isEducationalOpportunityArticle(article = {}, researchItems = []) {
  const text = getArticleVisualSearchText(article, researchItems);
  const isEducation = /\b(educaci[oó]n|formaci[oó]n|alumnado|estudiantes|eso|personas adultas|adultos|aula|centro educativo|colegio|instituto)\b/i.test(text);
  const isOpportunity = /\b(premios?|becas?|ayudas?|galardones?|reconocimiento|convocatoria)\b/i.test(text);
  return isEducation && isOpportunity && !articleHasNamedHumanSubject(article, researchItems);
}

function candidateHasConcreteSubjectHit(candidate = {}, article = {}, researchItems = [], options = {}) {
  const candidateText = normalizeText([
    candidate.url,
    candidate.caption,
    candidate.source,
    candidate.sourceName,
    candidate.sourceUrl,
    options.includeQuery === true ? candidate.query : '',
  ].filter(Boolean).join(' '));
  if (!candidateText) return false;
  return getConcreteArticleSubjects(article, researchItems).some((subject) => {
    const normalizedSubject = normalizeText(subject).replace(/-/g, ' ');
    const compactSubject = normalizeText(subject).replace(/-/g, '');
    return candidateText.includes(normalizedSubject)
      || candidateText.includes(normalizedSubject.replace(/\s+/g, '-'))
      || (compactSubject.length >= 7 && candidateText.replace(/\s+/g, '').includes(compactSubject));
  });
}

function candidateIsOnlyLooseTerritoryMatch(candidate = {}, article = {}, researchItems = []) {
  const territory = getArticleTerritoryLabel(article, researchItems);
  const territoryKey = normalizeText(territory);
  if (!territoryKey) return false;
  const candidateText = normalizeText([
    candidate.url,
    candidate.caption,
    candidate.sourceName,
    candidate.sourceUrl,
    candidate.query,
  ].filter(Boolean).join(' '));
  if (!candidateText.includes(territoryKey)) return false;
  return !candidateHasConcreteSubjectHit(candidate, article, researchItems);
}

function isMunicipalAdministrativeArticle(article = {}, researchItems = []) {
  const text = getArticleVisualSearchText(article, researchItems);
  const hasMunicipalSource = /\b(ayuntamiento|borm|bolet[ií]n oficial|sede electr[oó]nica|padr[oó]n|padrones|municipal|tribut|fiscal|impuesto|ibi|tasa|tasas|residuos|recogida de residuos|catastro|liquidaci[oó]n|aprobaci[oó]n inicial|aprobaci[oó]n definitiva)\b/i.test(text);
  const hasLocalTerritory = CORE_PUEBLOS.has(getArticleTerritoryLabel(article, researchItems));
  return hasMunicipalSource && hasLocalTerritory;
}

function articleCanUseContextualPublicSubjectImage(article = {}, researchItems = []) {
  const text = getArticleVisualSearchText(article, researchItems);
  // These signals do not ban a topic. They only require a stricter visual match
  // so the cover cannot be chosen just because it shares a loose place/keyword.
  if (isSpecificSportsResultArticle(article)) return false;
  if (/\b(accidente|incendio|rescate|detenido|detenida|fallece|muere|desaparecid|herid[oa]s?|atraco|agresi[oó]n|violencia|delito|guardia civil|polic[ií]a|112|emergencia)\b/i.test(text)) return false;
  if (/\b(partido|marcador|gol|descuento|victoria|derrota|empate|jornada|liga|torneo|campeonato)\b/i.test(text)) return false;
  return true;
}

function isSpecificSportsResultArticle(article = {}) {
  const text = normalizeText([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    article.category,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].filter(Boolean).join(' '));
  const isSports = /\b(deporte|deportes|f[uú]tbol|club|equipo|liga|torneo|partido|jornada)\b/.test(text);
  const hasResultSignal = /\b([0-9]+\s*[-–]\s*[0-9]+|gol(?:es)?|marcador|descuento|derrota|victoria|empate|cay[oó]|cae|pierde|gan[oó]|vence|ante|frente\s+a)\b/.test(text);
  return Boolean(isSports && hasResultSignal);
}

function articleRequiresConcreteCoverBeforeAi(article = {}) {
  const text = normalizeText([
    article.title,
    article.subtitle,
    article.summary,
    article.primarySourceName,
    article.primarySourceUrl,
    article.categoryTopic,
    article.category,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].filter(Boolean).join(' '));
  return /\b(cine de verano|cine aroca|cinearoca|cartelera|pelicula|peliculas|film|largometraje|proyeccion|sesion|estreno|producto|packaging|envase|logo|logotipo|marca|persona|alcalde|alcaldesa|concejal|pregonera|detenido|accidente|incendio|rescate|fallece|muere)\b/.test(text)
    || isMunicipalAdministrativeArticle(article)
    || isSpecificSportsResultArticle(article)
    || articleLooksTooSpecificForStockCover(article);
}

function buildPexelsCoverQueries(article = {}, researchItems = []) {
  const queries = [];
  const add = (value) => {
    const cleaned = cleanMarkdownLabel(value, '')
      .replace(/\b(noticia|noticias|regi[oó]n|region|seg[uú]n|hoy|ayer|ma[ñn]ana)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 4 && !queries.some((query) => normalizeText(query) === normalizeText(cleaned))) {
      queries.push(cleaned);
    }
  };

  const text = normalizeText([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].filter(Boolean).join(' '));
  if (isEducationalOpportunityArticle(article, researchItems)) {
    add('adult education classroom');
    add('adult students exam classroom');
  }
  if (isMunicipalAdministrativeArticle(article, researchItems)) {
    add('ayuntamiento pueblo España');
    add('edificio municipal España');
    add('administración municipal España');
    add('oficina municipal España');
    add('pueblo español ayuntamiento');
  }
  if (/\b(formaci[oó]n profesional|fp|alumnado|aula|educaci[oó]n|curso|estudiantes)\b/.test(text)) add('aula formación profesional España');
  if (/\b(salud|sanidad|hospital|embarazo|alcohol fetal|prevenci[oó]n)\b/.test(text)) add('salud pública España');
  if (/\b(murcia|regi[oó]n de murcia|carm)\b/.test(text)) add('Murcia España ciudad');
  if (/\b(archena|valle de ricote|segura)\b/.test(text)) add('Murcia pueblo España');
  if (/\b(empresa|comercio|supermercado|empleo|turismo|hosteler[ií]a)\b/.test(text)) add('comercio local España');
  if (/\b(tecnolog[ií]a|ia|inteligencia artificial|ciberseguridad|digital)\b/.test(text)) add('tecnología aula España');
  if (/\b(fiesta|feria|cultura|concierto|m[uú]sica)\b/.test(text)) add('fiesta local España');
  if (/\b(trump|estados unidos|eeuu)\b/.test(text)) add('Donald Trump');

  const subjects = extractNamedSubjects([
    article.title,
    article.summary,
    ...(researchItems || []).map((item) => item?.title || ''),
  ].join(' ')).slice(0, 2);
  for (const subject of subjects) {
    if (!/(as noticias|regi[oó]n de murcia|murcia|espa[ñn]a)/i.test(subject)) add(subject);
  }

  // Territory is useful only after the subject/action searches. Otherwise a
  // generic city result can consume the whole Pexels candidate budget.
  const territory = normalizeTerritoryLabel(article?.editorial_meta?.territory || article?.territory || (Array.isArray(article.tags) ? article.tags.find((tag) => TERRITORY_KEY_TO_LABEL.has(normalizeTerritoryKey(tag))) : ''), '');
  if (territory && territory !== 'Interés general') add(`${territory} Murcia España`);

  return queries.slice(0, 5);
}

async function searchPexelsCoverCandidates(article, researchItems = [], usedCoverImageKeys = new Set()) {
  if (!PEXELS_API_KEY) return [];
  const queries = buildPexelsCoverQueries(article, researchItems);
  const candidates = [];
  const seen = new Set();

  for (const query of queries) {
    try {
      const endpoint = new URL('https://api.pexels.com/v1/search');
      endpoint.searchParams.set('query', query);
      endpoint.searchParams.set('orientation', 'landscape');
      endpoint.searchParams.set('per_page', '8');
      endpoint.searchParams.set('locale', 'es-ES');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const response = await fetch(endpoint, {
        signal: controller.signal,
        headers: {
          Authorization: PEXELS_API_KEY,
          Accept: 'application/json',
          'User-Agent': EDITORIAL_USER_AGENT,
        },
      }).finally(() => clearTimeout(timeout));
      if (!response.ok) {
        console.warn(`Pexels não retornou candidatos para "${query}": ${response.status}`);
        continue;
      }
      const payload = await response.json();
      for (const photo of (Array.isArray(payload?.photos) ? payload.photos : []).slice(0, 4)) {
        const imageUrl = normalizePublicUrl(photo?.src?.large2x || photo?.src?.large || photo?.src?.original || '');
        const sourceUrl = normalizePublicUrl(photo?.url || '');
        if (!imageUrl || seen.has(imageUrl)) continue;
        const key = normalizeCoverImageIdentityUrl(imageUrl);
        if (key && usedCoverImageKeys.has(key)) continue;
        seen.add(imageUrl);
        candidates.push({
          url: imageUrl,
          caption: `Foto de ${cleanMarkdownLabel(photo?.photographer || 'Pexels', 'Pexels')} en Pexels.`,
          source: 'pexels_contextual_image',
          sourceName: 'Pexels',
          sourceUrl,
          sourceTier: 'stock_contextual',
          query,
        });
      }
    } catch (error) {
      console.warn(`Falha ao buscar capa no Pexels (${query}): ${error.message}`);
    }
  }
  return candidates.slice(0, 20);
}

function hasPortalLink(blocks) {
  return blocks.some((block) => /\[[^\]]+\]\((?:https:\/\/asnoticias\.es\/noticia\/|https:\/\/portal\.oformi\.com\.br\/noticia\/|\/noticia\/)[^)]+\)/i.test(String(block || '')));
}

function countPortalLinks(blocks) {
  return blocks.reduce((total, block) => {
    const matches = String(block || '').match(/\[[^\]]+\]\((?:https:\/\/asnoticias\.es\/noticia\/|https:\/\/portal\.oformi\.com\.br\/noticia\/|\/noticia\/)[^)]+\)/gi);
    return total + (matches ? matches.length : 0);
  }, 0);
}

function cleanMarkdownLabel(value, fallback = 'fonte') {
  const label = stripHtml(value)
    .replace(/[\[\]()`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (label || fallback).slice(0, 90);
}

function stripInlineMarkdownLinks(value) {
  return String(value || '')
    .replace(/\[([^\]]+)]\((?:https?:\/\/|\/)[^)]+\)/gi, '$1')
    .replace(/<a\b[^>]*href=["'][^"']+["'][^>]*>([\s\S]*?)<\/a>/gi, '$1');
}

function cleanShortArticleTextField(value) {
  return stripHtml(stripInlineMarkdownLinks(value))
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isInternalEditorialAssetUrl(value) {
  try {
    const url = new URL(value);
    if (/(?:^|\.)supabase\.co$/i.test(url.hostname)
      && /\/storage\/v1\/object\/public\/(?:post-videos|studio-attachments|studio-attachments-raw|post-images\/manual-suggestions)\//i.test(url.pathname)) {
      return true;
    }
    if (/^(?:www\.)?asnoticias\.es$/i.test(url.hostname)
      && /^\/(?:conta|editorial|api|preview)(?:\/|$)/i.test(url.pathname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isNewsGoogleUrl(value) {
  try {
    return /(?:^|\.)news\.google\.com$/i.test(new URL(value).hostname);
  } catch {
    return false;
  }
}

function isAllowedPublicEditorialUrl(value) {
  const normalizedUrl = normalizePublicUrl(value);
  if (!normalizedUrl) return false;
  if (isInternalEditorialAssetUrl(normalizedUrl)) return false;
  if (isNewsGoogleUrl(normalizedUrl)) return false;
  return true;
}

function isPublicEditorialReference(name, url) {
  const label = cleanMarkdownLabel(name, '');
  const normalizedUrl = normalizePublicUrl(url);
  if (!normalizedUrl) return false;
  if (isInternalEditorialAssetUrl(normalizedUrl)) return false;
  if (isNewsGoogleUrl(normalizedUrl)) return false;
  if (/^material\s+(?:audiovisual|adjunto|remitido|enviado)|anexo|archivo|attachment/i.test(label)) return false;
  if (/^b[uú]squeda\s+(?:secundaria|de contraste)/i.test(label)) return false;
  return true;
}

function countWords(value) {
  return stripHtml(value)
    .replace(/!\[[^\]]*]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]+\)/g, '$1')
    .replace(/[#*_>`~|]+/g, ' ')
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
    .length;
}

function countArticleBodyWords(articleOrPost) {
  const blocks = Array.isArray(articleOrPost?.content) ? articleOrPost.content : [];
  return countWords(blocks.join(' '));
}

function countArticleH2Blocks(articleOrPost) {
  const blocks = Array.isArray(articleOrPost?.content) ? articleOrPost.content : [];
  return blocks.filter((block) => /^##\s+\S/.test(String(block || '').trim())).length;
}

function hasDirectPublicArticleReference(articleOrPost) {
  const meta = articleOrPost?.editorial_meta && typeof articleOrPost.editorial_meta === 'object'
    ? articleOrPost.editorial_meta
    : {};
  const directCandidates = [
    { name: meta.primarySource || articleOrPost?.primarySourceName || '', url: meta.primaryUrl || articleOrPost?.primarySourceUrl || '' },
    ...(Array.isArray(meta.consultedSources) ? meta.consultedSources : []),
    ...(Array.isArray(articleOrPost?.consultedSources) ? articleOrPost.consultedSources : []),
  ];
  return directCandidates.some((source) => isPublicEditorialReference(
    source?.name || source?.title || source?.sourceName,
    source?.url || source?.link || source?.sourceUrl,
  ));
}

function isTrustedManualSuggestionArticle(articleOrPost) {
  const meta = articleOrPost?.editorial_meta && typeof articleOrPost.editorial_meta === 'object'
    ? articleOrPost.editorial_meta
    : {};
  return articleOrPost?.manualSuggestion === true
    || meta.manualSuggestion === true
    || meta.manualSourceTrustedByEditor === true
    || meta.generationMode === 'manual_suggestion_github_action';
}

function findEditorialTextQualityIssue(articleOrPost) {
  const fields = [
    ['title', articleOrPost?.title],
    ['subtitle', articleOrPost?.subtitle],
    ['summary', articleOrPost?.summary],
    ['image_caption', articleOrPost?.image_caption || articleOrPost?.coverImageCaption],
  ];
  if (Array.isArray(articleOrPost?.content)) {
    articleOrPost.content.forEach((block, index) => fields.push([`content[${index}]`, block]));
  }
  for (const [field, value] of fields) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (/\b(de|del|en|con|por|para)\s+\1\b/i.test(text)) {
      return { field, reason: 'repeated_preposition', sample: text.slice(0, 180) };
    }
    if (/\b(?:de|del|en|con|por|para)\s*[.;:!?](?:\s|$)/i.test(text)) {
      return { field, reason: 'dangling_preposition', sample: text.slice(0, 180) };
    }
  }
  return null;
}

function validateGeneratedArticleStandard(articleOrPost) {
  const minWords = Number.isFinite(EDITORIAL_MIN_ARTICLE_WORDS) && EDITORIAL_MIN_ARTICLE_WORDS > 0
    ? EDITORIAL_MIN_ARTICLE_WORDS
    : 500;
  const wordCount = countArticleBodyWords(articleOrPost);
  if (wordCount < minWords) {
    return {
      reason: 'article_below_minimum_words',
      detail: `article_below_minimum_words:${wordCount}/${minWords}`,
      feedback: `El cuerpo generado tiene ${wordCount} palabras y el estándar mínimo del portal es ${minWords}. Reescribe ampliando contexto, impacto local/regional, datos verificados, antecedentes y próximos pasos, sin relleno y manteniendo atribución.`,
    };
  }
  const h2Count = countArticleH2Blocks(articleOrPost);
  if (h2Count < 3) {
    return {
      reason: 'article_missing_h2_sections',
      detail: `article_missing_h2_sections:${h2Count}/3`,
      feedback: 'El artículo debe incluir al menos 3 subtítulos H2 en bloques separados dentro de content. Reestructura la pieza con secciones claras y párrafos completos debajo de cada H2.',
    };
  }
  if (!hasDirectPublicArticleReference(articleOrPost) && !isTrustedManualSuggestionArticle(articleOrPost)) {
    return {
      reason: 'missing_public_reference',
      detail: 'missing_public_reference',
      feedback: 'Falta fuente pública directa. primarySourceUrl y consultedSources deben usar URL directa oficial, medio o publicación social pública que confirme exactamente el hecho central. No uses Google News, archivos internos, anexos subidos ni fuentes genéricas.',
    };
  }
  const textQualityIssue = findEditorialTextQualityIssue(articleOrPost);
  if (textQualityIssue) {
    return {
      reason: `article_text_quality_${textQualityIssue.reason}`,
      detail: `article_text_quality_${textQualityIssue.reason}:${textQualityIssue.field}`,
      feedback: `Hay una frase rota o mal ensamblada en ${textQualityIssue.field}: "${textQualityIssue.sample}". Revisa conectores, preposiciones repetidas y frases incompletas antes de devolver el JSON final.`,
    };
  }
  const coverSource = String(articleOrPost?.editorial_meta?.coverImageSource || '');
  if (
    /^(source_image|source_page_image|source_og_image|manual_source_image)$/i.test(coverSource)
    && isThirdPartyEditorialSource({
      url: articleOrPost?.editorial_meta?.coverImageOriginalUrl || articleOrPost?.image_url || '',
      sourceName: articleOrPost?.editorial_meta?.primarySource || articleOrPost?.primarySourceName || '',
      sourceUrl: articleOrPost?.editorial_meta?.primaryUrl || articleOrPost?.primarySourceUrl || '',
    })
  ) {
    return {
      reason: 'third_party_raw_cover_image',
      detail: 'third_party_raw_cover_image',
      feedback: 'La imagen de portada procede cruda de un medio tercero. Úsala solo como referencia visual y genera o selecciona una foto editorial orgánica propia, sin logos, marcas de agua, textos grandes ni diseño de otro portal.',
    };
  }
  return null;
}

function buildArticleStandardFeedback(issue) {
  if (!issue) return '';
  return `
La respuesta anterior no cumple el estándar master de AS Noticias.
Motivo técnico: ${issue.detail}.
Corrección obligatoria:
- ${issue.feedback}
- Mantén la pauta 1 como asunto principal.
- No devuelvas skip por oportunidad editorial si la generación fue solicitada manualmente.
- No guardes ni dejes campos vacíos de fuente. Si solo hay una fuente pública directa y confirma el hecho, úsala como primarySourceUrl y también en consultedSources.
- El resultado final debe volver como JSON completo, listo para revisión, con content, SEO, fuentes, caption y imagePrompt.
`.trim();
}

function inferSourceNameFromUrl(url, fallback = 'Fuente consultada') {
  const knownSources = [
    ['laverdad.es', 'La Verdad'],
    ['infobae.com', 'Infobae'],
    ['europapress.es', 'Europa Press'],
    ['murcia.com', 'Murcia.com'],
    ['murciaplaza.com', 'Murcia Plaza'],
    ['laopiniondemurcia.es', 'La Opinión de Murcia'],
    ['orm.es', 'Onda Regional de Murcia'],
    ['carm.es', 'Región de Murcia'],
    ['archena.es', 'Ayuntamiento de Archena'],
    ['sensacine.com', 'SensaCine'],
  ];
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    const match = knownSources.find(([domain]) => host === domain || host.endsWith(`.${domain}`));
    if (match) return match[1];
    const root = host.split('.')[0] || fallback;
    return root.replace(/[-_]+/g, ' ').replace(/\b\p{L}/gu, (letter) => letter.toUpperCase()).slice(0, 70);
  } catch {
    return cleanMarkdownLabel(fallback, 'Fuente consultada');
  }
}

function collectSourceLinks(article, researchItems) {
  const links = [];
  const seen = new Set();
  const addLink = (name, url) => {
    const normalizedUrl = normalizePublicUrl(url);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    if (!isPublicEditorialReference(name, normalizedUrl)) return;
    seen.add(normalizedUrl);
    links.push({ name: inferSourceNameFromUrl(normalizedUrl, name || 'Fuente consultada'), url: normalizedUrl });
  };

  addLink(article.primarySourceName, article.primarySourceUrl);
  for (const source of Array.isArray(article.consultedSources) ? article.consultedSources : []) {
    if (typeof source === 'string') {
      const url = normalizePublicUrl(source);
      addLink(url ? new URL(url).hostname.replace(/^www\./, '') : source, source);
    } else if (source && typeof source === 'object') {
      addLink(source.name || source.title || source.sourceName, source.url || source.link);
    }
  }
  for (const item of researchItems) addLink(item.sourceName, item.link);
  return links.slice(0, 6);
}

function pickPrimaryPublicSource(article, researchItems, consultedSources = []) {
  const allowedUrls = new Set([
    ...consultedSources.map((source) => normalizePublicUrl(source?.url)),
    ...researchItems.map((item) => normalizePublicUrl(item?.link || item?.sourceUrl)),
  ].filter(Boolean));
  const candidates = [
    { name: article.primarySourceName || '', url: article.primarySourceUrl || '' },
    ...consultedSources,
    ...researchItems.map((item) => ({ name: item.sourceName || item.title || '', url: item.link || item.sourceUrl || '' })),
  ];
  for (const candidate of candidates) {
    const url = normalizePublicUrl(candidate?.url);
    if (allowedUrls.size && !allowedUrls.has(url)) continue;
    if (!isAllowedPublicEditorialUrl(url)) continue;
    if (!isPublicEditorialReference(candidate?.name, url)) continue;
    return {
      name: inferSourceNameFromUrl(url, candidate?.name || 'Fuente consultada'),
      url,
    };
  }
  return { name: '', url: '' };
}

function getPublicEditorialSourceItems(items = []) {
  const seen = new Set();
  const sources = [];
  for (const item of items) {
    const url = normalizePublicUrl(item?.link || item?.sourceUrl);
    if (!url || seen.has(url)) continue;
    if (!isAllowedPublicEditorialUrl(url)) continue;
    const name = inferSourceNameFromUrl(url, item?.sourceName || item?.title || 'Fuente consultada');
    if (!isPublicEditorialReference(name, url)) continue;
    seen.add(url);
    sources.push({
      name,
      url,
      title: item?.title || item?.sourceTitle || '',
      description: item?.description || item?.sourceDescription || '',
    });
  }
  return sources;
}

function sanitizeArticlePublicReferences(article, researchItems = []) {
  if (!article || typeof article !== 'object') return article;

  const seen = new Set();
  const sources = [];
  const addSource = (name, url) => {
    const normalizedUrl = normalizePublicUrl(url);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    if (!isPublicEditorialReference(name, normalizedUrl)) return;
    seen.add(normalizedUrl);
    sources.push({ name: inferSourceNameFromUrl(normalizedUrl, name || 'Fuente consultada'), url: normalizedUrl });
  };

  addSource(article.primarySourceName, article.primarySourceUrl);
  for (const source of Array.isArray(article.consultedSources) ? article.consultedSources : []) {
    if (typeof source === 'string') {
      addSource(source, source);
    } else if (source && typeof source === 'object') {
      addSource(source.name || source.title || source.sourceName, source.url || source.link || source.sourceUrl);
    }
  }
  for (const source of getPublicEditorialSourceItems(researchItems)) {
    addSource(source.name, source.url);
  }

  const primary = sources[0] || { name: '', url: '' };
  return {
    ...article,
    primarySourceName: primary.name,
    primarySourceUrl: primary.url,
    consultedSources: sources,
  };
}

function ensureArticlePublicReferences(article, researchItems = []) {
  return sanitizeArticlePublicReferences(article, researchItems);
}

function ensureHyperlinks(content) {
  return content;
}

function countEditorialBoldPairs(blocks = []) {
  return (blocks.join('\n').match(/\*\*/g) || []).length / 2;
}

function isArticleTextBlock(block = '') {
  const value = String(block || '').trim();
  if (!value) return false;
  if (/^#{1,6}\s+/.test(value)) return false;
  if (isMarkdownImageBlock(value)) return false;
  if (/^\[instagram\]\(/i.test(value)) return false;
  if (/^https?:\/\//i.test(value)) return false;
  return value.length >= 45;
}

function protectMarkdownInlineSegments(value = '') {
  const segments = [];
  const protectedText = String(value || '').replace(/(\*\*[\s\S]+?\*\*|\[[^\]]+\]\([^)]+\)|`[^`]+`)/g, (match) => {
    const token = `\uE000${segments.length}\uE001`;
    segments.push(match);
    return token;
  });
  const restore = (text) => String(text || '').replace(/\uE000(\d+)\uE001/g, (_, index) => segments[Number(index)] || '');
  return { protectedText, restore };
}

function normalizeBoldTerm(value = '') {
  return cleanMarkdownLabel(value, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function addUniqueBoldTerm(terms, value) {
  const term = normalizeBoldTerm(value);
  if (term.length < 3 || term.length > 70) return;
  const normalized = normalizeText(term);
  if (!normalized || STOP_WORDS.has(normalized)) return;
  if (/^(noticias|cultura|deporte|salud|politica|pol[ií]tica|sucesos|murcia|regi[oó]n de murcia|espa[ñn]a|redacci[oó]n)$/i.test(term)) return;
  if (terms.some((item) => normalizeText(item) === normalized)) return;
  terms.push(term);
}

function buildEditorialBoldTerms(article = {}, contentBlocks = [], researchItems = []) {
  const terms = [];
  for (const tag of Array.isArray(article.tags) ? article.tags : []) addUniqueBoldTerm(terms, tag);
  for (const subject of getConcreteArticleSubjects(article, researchItems)) addUniqueBoldTerm(terms, subject.replace(/-/g, ' '));
  for (const subject of extractNamedSubjects([
    article.title,
    article.subtitle,
    article.summary,
    ...(Array.isArray(researchItems) ? researchItems.slice(0, 4).flatMap((item) => [item?.title, item?.sourceTitle, item?.description]) : []),
    contentBlocks.slice(0, 4).join(' '),
  ].filter(Boolean).join(' '))) {
    addUniqueBoldTerm(terms, subject.replace(/-/g, ' '));
  }
  const institutionMatches = contentBlocks.join('\n').match(/\b(?:Ayuntamiento|Concejal[ií]a|Consejer[ií]a|Comunidad Aut[oó]noma|Regi[oó]n de Murcia|CARM|Guardia Civil|Polic[ií]a Local|Protecci[oó]n Civil|Centro de Salud|Hospital|Instituto|Colegio|Universidad|Federaci[oó]n|Club|Asociaci[oó]n|Balneario|Festival|Certamen|Escenario|Auditorio|Teatro)\s+(?:de\s+)?[A-ZÀ-Ý][\wÀ-ÿ.-]+(?:\s+[A-ZÀ-Ý][\wÀ-ÿ.-]+){0,4}/g) || [];
  for (const term of institutionMatches.slice(0, 10)) addUniqueBoldTerm(terms, term);
  const addressMatches = contentBlocks.join('\n').match(/\b(?:calle|avenida|plaza|paseo|camino|carretera|ronda|paraje|sal[oó]n|centro|escenario|auditorio|teatro)\s+[A-ZÀ-Ý0-9][\wÀ-ÿ0-9ºª., -]{3,55}/gi) || [];
  for (const term of addressMatches.slice(0, 8)) addUniqueBoldTerm(terms, term);
  const titleTerms = String(article.title || '')
    .split(/\s+(?:y|e|con|para|por|tras|ante|del|de|la|el|los|las|en|a)\s+/i)
    .map((part) => part.trim())
    .filter((part) => part.length >= 12 && part.length <= 62);
  for (const term of titleTerms.slice(0, 4)) addUniqueBoldTerm(terms, term);
  return terms
    .filter((term) => contentBlocks.some((block) => normalizeText(block).includes(normalizeText(term))))
    .sort((a, b) => b.length - a.length)
    .slice(0, 24);
}

function boldFirstUnprotectedMatch(block, regex) {
  const { protectedText, restore } = protectMarkdownInlineSegments(block);
  let applied = false;
  const next = protectedText.replace(regex, (match, prefix = '', highlight = '') => {
    if (applied || !highlight || /\uE000\d+\uE001/.test(match)) return match;
    applied = true;
    return `${prefix}**${highlight}**`;
  });
  return { block: restore(next), applied };
}

function boldFirstTermInBlock(block, term) {
  const pattern = escapeRegExp(term).replace(/\s+/g, '\\s+');
  const regex = new RegExp(`(^|[^\\p{L}\\p{N}])(${pattern})(?=$|[^\\p{L}\\p{N}])`, 'iu');
  return boldFirstUnprotectedMatch(block, regex);
}

function boldFirstStatisticInBlock(block) {
  const numberWithUnit = /(^|[^\p{L}\p{N}])(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d+)?\s*(?:%|euros?|millones?|plazas?|habitantes?|establecimientos?|pernoctaciones?|tratamientos?|kil[oó]metros?|horas?|d[ií]as?|a[nñ]os?|participantes?|personas?|empresas?|viviendas?|luminarias?|hect[aá]reas?|puestos?|metros?))(?=$|[^\p{L}\p{N}])/iu;
  const dateOrTime = /(^|[^\p{L}\p{N}])((?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\s+\d{1,2}\s+de\s+[a-záéíóúñ]+|\d{1,2}\s+de\s+[a-záéíóúñ]+|\d{1,2}[:.]\d{2}\s*horas?)(?=$|[^\p{L}\p{N}])/iu;
  const numeric = boldFirstUnprotectedMatch(block, numberWithUnit);
  if (numeric.applied) return numeric;
  return boldFirstUnprotectedMatch(block, dateOrTime);
}

function boldFirstImportantPhraseInBlock(block) {
  const phrase = /(^|[^\p{L}\p{N}])((?:pretende|busca|permitir[aá]|supone|marca|confirma|refuerza|abre|cierra|celebra|presenta|renueva|impulsa|afecta|beneficia|reclama|advierte|prev[eé])\s+(?:[^\n.!?]{12,90}?))(?=[,.!?;]|$)/iu;
  return boldFirstUnprotectedMatch(block, phrase);
}

function ensureEditorialBoldHighlights(content = [], article = {}, researchItems = []) {
  if (!Array.isArray(content) || !content.length) return content;
  const blocks = content.map((block) => String(block || ''));
  const wordCount = blocks.join(' ').split(/\s+/).filter(Boolean).length;
  const targetBoldPairs = Math.min(22, Math.max(8, Math.ceil(wordCount / 40)));
  let currentBoldPairs = countEditorialBoldPairs(blocks);
  if (currentBoldPairs >= targetBoldPairs) return blocks;

  const perBlockAdds = new Map();
  const canAddToBlock = (index) => isArticleTextBlock(blocks[index]) && (perBlockAdds.get(index) || 0) < 2;
  const applyAt = (index, updater) => {
    if (!canAddToBlock(index) || currentBoldPairs >= targetBoldPairs) return false;
    const before = blocks[index];
    const result = updater(before);
    if (!result?.applied || result.block === before) return false;
    blocks[index] = result.block;
    perBlockAdds.set(index, (perBlockAdds.get(index) || 0) + 1);
    currentBoldPairs += 1;
    return true;
  };

  for (let index = 0; index < blocks.length && currentBoldPairs < targetBoldPairs; index += 1) {
    applyAt(index, boldFirstStatisticInBlock);
  }

  const terms = buildEditorialBoldTerms(article, blocks, researchItems);
  for (const term of terms) {
    if (currentBoldPairs >= targetBoldPairs) break;
    for (let index = 0; index < blocks.length && currentBoldPairs < targetBoldPairs; index += 1) {
      if (applyAt(index, (block) => boldFirstTermInBlock(block, term))) break;
    }
  }

  for (let index = 0; index < blocks.length && currentBoldPairs < targetBoldPairs; index += 1) {
    applyAt(index, boldFirstImportantPhraseInBlock);
  }

  return blocks;
}

function scoreInternalLink(link, article) {
  const haystack = [
    article.title,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(article.content) ? article.content : []),
  ].join(' ').toLowerCase();
  const words = String(link.title || '')
    .toLowerCase()
    .split(/[^a-z0-9áéíóúâêôãõç]+/i)
    .filter((word) => word.length > 4);
  return words.reduce((score, word) => score + (haystack.includes(word) ? 1 : 0), 0);
}

function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const INTERNAL_LINK_FALLBACK_PHRASES = [
  'Archena',
  'Valle de Ricote',
  'Región de Murcia',
  'Murcia',
  'deporte local',
  'servicios públicos',
  'comercio local',
  'turismo',
  'salud',
  'fiestas',
  'agenda local',
  'Ayuntamiento',
  'río Segura',
  'vecinos',
  'visitantes',
];

function deriveInternalLinkPhrases(link) {
  const words = stripHtml(link.title || '')
    .toLowerCase()
    .replace(/[-–—:;,.!?()[\]{}"']/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 4);
  const phrases = [];
  for (let index = 0; index < words.length - 1; index += 1) {
    phrases.push(`${words[index]} ${words[index + 1]}`);
  }
  return [...new Set([...phrases, ...words.slice(0, 4), ...INTERNAL_LINK_FALLBACK_PHRASES])];
}

function linkExistingPhrase(block, link) {
  const value = String(block || '');
  if (/<a\b/i.test(value) || /\[[^\]]+\]\([^)]+\)/.test(value)) return value;
  for (const phrase of deriveInternalLinkPhrases(link)) {
    if (!phrase || phrase.length < 4) continue;
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeRegExp(phrase)})(?=$|[^\\p{L}\\p{N}_])`, 'iu');
    if (pattern.test(value)) {
      return value.replace(pattern, (_match, prefix, label) => `${prefix}[${label}](${link.url})`);
    }
  }
  return value;
}

function ensureInternalPortalLinks(content, article, internalLinks = []) {
  let portalLinkCount = countPortalLinks(content);
  if (portalLinkCount >= 3 || !internalLinks.length) return content;
  const ranked = [...internalLinks]
    .map((link) => ({ ...link, score: scoreInternalLink(link, article) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  if (!ranked.length) return content;
  if (!content.length) return content;

  const nextContent = [...content];
  const slots = [
    0,
    Math.max(0, Math.floor(nextContent.length / 2)),
    Math.max(0, nextContent.length - 1),
  ].filter((slot, index, all) => all.indexOf(slot) === index);
  let linkIndex = 0;
  for (const slot of slots) {
    if (portalLinkCount >= 3 || linkIndex >= ranked.length) break;
    const link = ranked[linkIndex];
    const linkedBlock = linkExistingPhrase(nextContent[slot], link);
    if (linkedBlock !== nextContent[slot]) {
      nextContent[slot] = linkedBlock;
      portalLinkCount += 1;
    }
    linkIndex += 1;
  }
  return nextContent;
}

const VISUAL_REFERENCE_PATTERN = /(novo logo|nova logo|novo logotipo|nova identidade|nova imagem|novo visual|nova sede|novo escritorio|novo escritório|logo|logotipo|redesign|rebrand|brand refresh|identidade visual|assinatura visual|visual identity|branding visual|brand identity|campanha visual|key visual|poster|cartaz|anuncio|anúncio|filme|embalagem|packaging|interface|layout|site|app|office|headquarters|sede|escritorio|escritório|loja|fachada|storefront|showroom|flagship|imagem|visual|peça|peca|outdoor|mupi)/i;

function needsVisualReference(article) {
  return VISUAL_REFERENCE_PATTERN.test([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(article.content) ? article.content : []),
  ].join(' '));
}

function isMarkdownImageBlock(value) {
  return /^!\[[^\]]*\]\(https?:\/\//i.test(String(value || '').trim());
}

function parseMarkdownImageBlock(value) {
  const match = String(value || '').trim().match(/^!\[([^\]]*)\]\((https?:\/\/[^)]+)\)$/i);
  if (!match) return null;
  return { alt: match[1] || '', url: match[2] || '' };
}

function isGenericInlineVisualText(value) {
  const text = normalizeText(value);
  return /(referencia visual publica citada pela fonte|imagem publica relacionada a pauta|imagem relacionada pendente|imagem editorial gerada especificamente|fonte consultada|foto ilustrativa|imagem ilustrativa|imagem generica|generic image|stock image)/i.test(text);
}

function isGenericInlineImageBlock(value) {
  const image = parseMarkdownImageBlock(value);
  if (!image) return false;
  return isGenericInlineVisualText(`${image.alt} ${image.url}`)
    || isLikelyWeakCoverImageCandidate(image.url, image.alt);
}

function normalizeInlineVisualDecision(article) {
  const raw = article?.inlineVisual;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      needed: false,
      reason: '',
      caption: '',
      placementAfterParagraph: 2,
      generateIfMissing: false,
      prompt: '',
    };
  }

  const caption = cleanMarkdownLabel(raw.caption || raw.label || '', '');
  return {
    needed: raw.needed === true,
    reason: cleanMarkdownLabel(raw.reason || '', ''),
    caption: isGenericInlineVisualText(caption) ? '' : caption,
    placementAfterParagraph: Math.max(1, Math.min(Number.parseInt(raw.placementAfterParagraph || '2', 10) || 2, 8)),
    generateIfMissing: raw.generateIfMissing === true,
    prompt: String(raw.prompt || '').trim().slice(0, 1200),
  };
}

function getArticleEditorialDecisionText(article, researchItems = []) {
  return [
    article?.title,
    article?.subtitle,
    article?.summary,
    article?.categoryTopic,
    ...(Array.isArray(article?.tags) ? article.tags : []),
    ...(Array.isArray(researchItems) ? researchItems.slice(0, 3).flatMap((item) => [
      item?.title,
      item?.description,
      item?.sourceName,
    ]) : []),
  ].filter(Boolean).join(' ');
}

function hasColdOrRoutineEditorialSignal(text) {
  return /(opini[oó]n|opini[aã]o|art[ií]culo|ensaio|columna|tendencia|tend[eê]ncia|balance|resumen|recordatorio|agenda semanal|programaci[oó]n ordinaria|programa habitual|cartelera|cine de verano|cine aroca|pel[ií]culas?|proyecci[oó]n|sesi[oó]n|estreno|nota institucional|comunicado ordinario|obra rutinaria|obra rotineira|mejora ordinaria|ayuda ordinaria|subvenci[oó]n ordinaria|premio|premia[cç][aã]o|galard[oó]n|nombramiento|contrata|nomeia|promove|designa)/i.test(text);
}

function hasBreakingImmediateEffectSignal(text) {
  return /(última hora|ultima hora|urgente|alerta (?:roja|naranja|sanitaria|alimentaria|meteorológica|meteorologica)|aviso (?:rojo|naranja|urgente)|emergencia|incendio (?:activo|forestal)|accidente grave|rescate|evacuaci[oó]n|desalojo|desaparecid|b[úu]squeda activa|corte (?:inmediato|urgente) de (?:tr[aá]fico|agua|luz)|carretera cortada|suspensi[oó]n inmediata|cancelaci[oó]n urgente|riesgo extremo|temporal|dana|inundaci[oó]n|terremoto|brote|retirada alimentaria|cierre inmediato|confinamiento|112|protecci[oó]n civil|polic[ií]a|guardia civil)/i.test(text);
}

function hasHotEditorialSignal(text) {
  return hasBreakingImmediateEffectSignal(text)
    || /(investigaci[oó]n judicial|detenido|detenidos|operaci[oó]n policial|delito grave|violencia|agresi[oó]n|fallece|fallecimiento|muere|muerte|hospitalizad|herid[oa] grave|salud p[uú]blica|seguridad p[uú]blica|convocatoria extraordinaria|decisi[oó]n extraordinaria)/i.test(text);
}

function hasFeaturedEditorialSignal(text) {
  return /(alto impacto|relevancia social|inter[eé]s general|afecta a (?:miles|cientos|muchos|todos)|servicio esencial|seguridad p[uú]blica|salud p[uú]blica|emergencia|112|alerta|riesgo|evacuaci[oó]n|carretera cortada|transporte p[uú]blico|corte de (?:agua|luz|tr[aá]fico)|hospital|sanidad|educaci[oó]n regional|centros cerrados|cierre de centros|vivienda|empleo|presupuesto municipal|decisi[oó]n p[uú]blica importante|pleno extraordinario|investigaci[oó]n judicial|operaci[oó]n policial|guardia civil|polic[ií]a|dana|temporal|incendio|terremoto|inundaci[oó]n|brote|retirada alimentaria|cambio normativo|boe|borm|gran evento|evento excepcional|impacto econ[oó]mico relevante)/i.test(text);
}

function shouldMarkBreaking(article, researchItems = []) {
  if (article?.isBreaking !== true) return false;
  const text = getArticleEditorialDecisionText(article, researchItems);
  if (!text || hasColdOrRoutineEditorialSignal(text)) return false;
  const hasRecentSource = researchItems.some((item) => isFromNewsWindow(item, Math.min(activeRecentNewsWindowMinutes, 180)));
  return hasRecentSource && hasBreakingImmediateEffectSignal(text);
}

function shouldMarkFeatured(article, researchItems = []) {
  if (article?.isFeatured !== true) return false;
  const text = getArticleEditorialDecisionText(article, researchItems);
  if (!text || hasColdOrRoutineEditorialSignal(text)) return false;
  if (hasRoutineSchoolFundingTopic(text) && !hasHotEditorialSignal(text)) return false;
  const hasRecentSource = researchItems.some((item) => isFromNewsWindow(item, getFallbackRecentNewsWindowMinutes()));
  const localSignals = (normalizeText(text).match(/archena|valle de ricote|molina de segura|cieza|abaran|abaran|blanca|ricote|ojos|ojos|ulea|ceuti|lorqui|alguazas|murcia|region de murcia|regi[oó]n de murcia/g) || []).length;
  const impactSignals = (normalizeText(text).match(/urgente|alerta|emergencia|evacuacion|riesgo|seguridad|salud publica|servicio esencial|corte|carretera cortada|trafico|transporte publico|hospital|sanidad|centros cerrados|vivienda|empleo|presupuesto|pleno extraordinario|investigacion|operacion policial|112|policia|guardia civil|dana|temporal|incendio|terremoto|inundacion|brote|retirada alimentaria|boe|borm|cambio normativo|impacto economico/g) || []).length;
  return hasRecentSource && hasFeaturedEditorialSignal(text) && (localSignals >= 1 || impactSignals >= 2);
}

function sanitizeCoverImageCaption(value) {
  const caption = cleanMarkdownLabel(value || '', '');
  if (!caption) return '';
  if (isGenericInlineVisualText(caption)) return '';
  if (/(capa editorial reimaginada|imagem editorial gerada|imagem relacionada pendente|refer[eê]ncia visual p[uú]blica|imagem p[uú]blica relacionada|fonte consultada|foto ilustrativa|imagem ilustrativa|imagem gen[eé]rica)/i.test(caption)) return '';
  return caption;
}

function firstSentence(value) {
  const clean = cleanMarkdownLabel(String(value || ''), '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const match = clean.match(/^(.{45,180}?[.!?])(?:\s|$)/);
  return (match?.[1] || clean.slice(0, 180)).trim();
}

function buildFallbackCoverText(article, coverImage = {}, primaryPublicSource = {}) {
  const articleTitle = cleanMarkdownLabel(article?.title || 'la noticia', 'la noticia');
  const articleSummary = firstSentence(article?.summary || '');
  const focus = articleSummary && articleSummary.length >= 45 ? articleSummary : articleTitle;
  const sourceName = cleanMarkdownLabel(primaryPublicSource?.name || coverImage?.sourceName || '', '');
  const captionFromAi = sanitizeCoverImageCaption(article?.coverImageCaption || '');
  const captionFromImage = sanitizeCoverImageCaption(coverImage?.caption || '');
  const caption = captionFromAi
    || captionFromImage
    || (sourceName
      ? `Imagen difundida por ${sourceName} vinculada a ${articleTitle}.`
      : `Imagen de la noticia vinculada a ${articleTitle}.`);
  const altFromAi = cleanMarkdownLabel(article?.coverImageAlt || '', '');
  const alt = altFromAi
    || captionFromImage
    || `Imagen sobre ${focus}`;
  return { alt, caption };
}

function shouldKeepContentImageBlock(value, article) {
  if (!isMarkdownImageBlock(value)) return true;
  if (isGenericInlineImageBlock(value)) return false;
  return normalizeInlineVisualDecision(article).needed;
}

function isManualRequestedCoverReference(reference = {}) {
  return /manual_requested_cover/i.test(String(reference?.source || ''));
}

function removeCoverAndDuplicateImageBlocks(content, coverImage = {}, article = {}) {
  const coverKeys = new Set([
    coverImage?.url,
    coverImage?.originalUrl,
    article?.manualCoverImageUrl,
  ].map((value) => normalizeCoverImageIdentityUrl(value)).filter(Boolean));
  const seenImageKeys = new Set();
  return content.filter((block) => {
    const image = parseMarkdownImageBlock(String(block || '').trim());
    if (!image) return true;
    const imageKey = normalizeCoverImageIdentityUrl(image.url) || normalizePublicUrl(image.url);
    if (!imageKey) return true;
    if (coverKeys.has(imageKey)) return false;
    if (seenImageKeys.has(imageKey)) return false;
    seenImageKeys.add(imageKey);
    return true;
  });
}

function toArticleSourceItems(article) {
  const sources = [];
  const addSource = (source) => {
    if (!source) return;
    if (typeof source === 'string') {
      const url = normalizePublicUrl(source);
      if (!url) return;
      sources.push({
        sourceName: new URL(url).hostname.replace(/^www\./, ''),
        sourceUrl: url,
        title: source,
        link: url,
        description: '',
        publishedAt: '',
        imageUrl: '',
      });
      return;
    }
    const url = normalizePublicUrl(source.url || source.link || source.sourceUrl);
    if (!url) return;
    sources.push({
      sourceName: cleanMarkdownLabel(source.name || source.title || source.sourceName, new URL(url).hostname.replace(/^www\./, '')),
      sourceUrl: url,
      title: cleanMarkdownLabel(source.title || source.name || source.sourceName, new URL(url).hostname.replace(/^www\./, '')),
      link: url,
      description: String(source.description || ''),
      publishedAt: '',
      imageUrl: normalizePublicUrl(source.imageUrl || source.image_url, url),
    });
  };

  addSource({
    name: article.primarySourceName,
    url: article.primarySourceUrl,
    title: article.primarySourceName,
  });
  for (const source of Array.isArray(article.consultedSources) ? article.consultedSources : []) {
    addSource(source);
  }

  const seen = new Set();
  return sources.filter((source) => {
    if (!source.link || seen.has(source.link)) return false;
    seen.add(source.link);
    return true;
  });
}

function getArticleSubjects(article) {
  const subjects = extractNamedSubjects([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].join(' '));
  return subjects.length ? subjects : [];
}

function candidateMatchesArticleSubject(candidate, article) {
  const subjects = getArticleSubjects(article);
  if (!subjects.length) return true;
  const text = normalizeText([candidate.url, candidate.caption, candidate.source, candidate.sourceName, candidate.sourceUrl].join(' '));
  return subjects.some((subject) => text.includes(subject));
}

function candidateMissesArticleSubject(candidate, article) {
  const subjects = getArticleSubjects(article);
  return subjects.length > 0 && !candidateMatchesArticleSubject(candidate, article);
}

function isLikelySourceBrandingImage(candidate) {
  const text = normalizeText([candidate.url, candidate.caption].join(' '));
  return /(og-image|default|placeholder|logo|logomarca|site-logo|favicon|brand-mark|socialshare)/i.test(text);
}

async function fetchVisualReferenceFromUrl(url) {
  const normalizedUrl = normalizePublicUrl(url);
  if (!normalizedUrl) return '';
  try {
    const response = await fetchWithTimeout(normalizedUrl, 12000);
    if (!response.ok) return '';
    const contentType = response.headers.get('content-type') || '';
    if (contentType.startsWith('image/')) return normalizedUrl;
    const html = await responseTextWithCharset(response);
    return extractImageUrlFromMarkup(html, normalizedUrl);
  } catch {
    return '';
  }
}

async function resolveVisualReferences(article, researchItems, slug) {
  const manualInlineImages = Array.isArray(article.manualInlineImages) ? article.manualInlineImages : [];
  const manualCoverImageUrl = normalizePublicUrl(article.manualCoverImageUrl || '');
  if (!needsVisualReference(article) && !manualInlineImages.length && !manualCoverImageUrl) return [];

  const references = [];
  const addReference = async (rawReference, fallbackItem) => {
    const sourceUrl = normalizePublicUrl(rawReference?.sourceUrl || rawReference?.url || fallbackItem?.link);
    const directImageUrl = normalizePublicUrl(rawReference?.imageUrl || rawReference?.image_url || fallbackItem?.imageUrl, sourceUrl || fallbackItem?.sourceUrl);
    const isInstagramReference = isInstagramPermalink(sourceUrl);
    const sourcePageImageUrl = sourceUrl && !isInstagramReference ? await fetchVisualReferenceFromUrl(sourceUrl) : '';
    const discoveredImageUrl = sourcePageImageUrl || directImageUrl;
    if (!discoveredImageUrl && !isInstagramReference) return;

    const mirroredImageUrl = discoveredImageUrl ? await mirrorReferenceImageToSupabase(discoveredImageUrl, slug) : '';
    const sourceKind = String(rawReference?.source || rawReference?.kind || '');
    const finalImageUrl = mirroredImageUrl || (/manual_/i.test(sourceKind) ? discoveredImageUrl : '');
    if (!finalImageUrl && !isInstagramReference) return;
    references.push({
      label: cleanMarkdownLabel(rawReference?.label || fallbackItem?.title || article.title, 'referência visual'),
      sourceUrl,
      imageUrl: finalImageUrl,
      embedKind: isInstagramReference ? 'instagram' : 'image',
      source: sourceKind,
	  caption: cleanMarkdownLabel(rawReference?.caption || fallbackItem?.description || `${article.title || 'Referencia visual de la noticia'}.`, 'Referencia visual de la noticia.'),
    });
  };

  if (manualCoverImageUrl) {
    await addReference({
      label: 'Imagen de portada indicada por la redacción',
      sourceUrl: manualCoverImageUrl,
      imageUrl: manualCoverImageUrl,
      caption: article.coverImageCaption || 'Imagen aportada por la redacción para la portada.',
      source: 'manual_requested_cover',
    }, null);
  }

  for (const image of manualInlineImages) {
    const imageUrl = normalizePublicUrl(image?.imageUrl || image?.url);
    if (!imageUrl) continue;
    await addReference({
      label: image?.label || 'Imagen adjunta por la redacción',
      sourceUrl: imageUrl,
      imageUrl,
      caption: image?.caption || 'Imagen adjunta por la redacción.',
      source: 'manual_inline_image',
    }, null);
  }

  if (references.length) return references.slice(0, Math.max(2, Math.min(6, references.length)));

  for (const reference of Array.isArray(article.visualReferences) ? article.visualReferences : []) {
    await addReference(reference, null);
    if (references.length) return references.slice(0, 2);
  }

  const articleSourceItems = toArticleSourceItems(article);
  const primaryUrl = resolveTrustedPrimarySourceUrl(article, researchItems);
  const sourcePool = [...articleSourceItems, ...researchItems]
    .filter((item) => {
      if (item?.sourceResolutionRejected) return false;
      const url = normalizePublicUrl(item?.link || item?.sourceUrl);
      if (!url) return false;
      if (primaryUrl && url === primaryUrl) return true;
      return sourceDirectlyMatchesArticle(item, article);
    });
  for (const item of sourcePool) {
    if (Array.isArray(item?.sourceImages)) {
      for (const sourceImage of item.sourceImages.slice(0, 5)) {
        await addReference({
          label: sourceImage.caption || item.title,
          sourceUrl: item.link || item.sourceUrl,
          imageUrl: sourceImage.imageUrl,
          caption: sourceImage.caption || `Imagen publicada por ${item.sourceName || article.primarySourceName || 'la fuente'}.`,
        }, item);
        if (references.length) return references.slice(0, 2);
      }
    }
  }

  const primary = sourcePool.find((item) => normalizePublicUrl(item?.link || item?.sourceUrl) === primaryUrl) || sourcePool[0];
  if (primary) await addReference({}, primary);
  if (references.length) return references.slice(0, 2);

  for (const item of sourcePool.slice(0, 8)) {
    await addReference({}, item);
    if (references.length) break;
  }

  return references.slice(0, 2);
}

function shouldInsertInlineVisualReference(article, reference, coverImage = {}) {
  const decision = normalizeInlineVisualDecision(article);
  if (!decision.needed || !reference?.imageUrl) return false;
  const referenceUrl = normalizePublicUrl(reference.imageUrl, reference.sourceUrl);
  if (!referenceUrl) return false;
  const caption = cleanMarkdownLabel(reference.caption || reference.label || '', '');
  if (isGenericInlineVisualText(`${caption} ${referenceUrl}`)) return false;
  if (isLikelyWeakCoverImageCandidate(referenceUrl, caption)) return false;
  if (referenceUrl === normalizePublicUrl(coverImage.url)) return false;
  const candidate = {
    url: referenceUrl,
    caption,
    source: 'visual_reference',
    sourceName: reference.label || '',
  };
  return !candidateMissesArticleSubject(candidate, article);
}

function resolveTrustedPrimarySourceUrl(article, researchItems = []) {
  const researchUrls = new Set(researchItems.map((item) => normalizePublicUrl(item?.link || item?.sourceUrl)).filter(Boolean));
  const articlePrimaryUrl = normalizePublicUrl(article?.primarySourceUrl || '');
  if (articlePrimaryUrl && researchUrls.has(articlePrimaryUrl)) return articlePrimaryUrl;
  return normalizePublicUrl(researchItems[0]?.link || researchItems[0]?.sourceUrl || articlePrimaryUrl);
}

async function generateInlineVisual(article, visualReferences = []) {
  const decision = normalizeInlineVisualDecision(article);
  if (!decision.needed || !decision.generateIfMissing || !decision.prompt || decision.prompt.length < 40) return '';
  const referenceImages = visualReferences
    .filter((reference) => reference?.embedKind === 'image' && reference.imageUrl)
    .map((reference) => ({
      url: reference.imageUrl,
      caption: reference.caption || reference.label || '',
      sourceUrl: reference.sourceUrl,
    }));
  return generateImage({ ...article, imagePrompt: decision.prompt }, referenceImages);
}

async function insertVisualReferenceBlocks(content, visualReferences, article, coverImage = {}) {
  const decision = normalizeInlineVisualDecision(article);
  const hasVisualBlock = content.some((block) => {
    const value = String(block || '').trim();
    return isMarkdownImageBlock(value)
      || /^\[instagram\]\(https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?\)/i.test(value);
  });
  if (!decision.needed || hasVisualBlock) return content;
  const manualVisualReferences = visualReferences
    .filter((reference) => /manual_inline_image/i.test(String(reference?.source || '')))
    .filter((reference) => reference?.embedKind === 'image' && reference.imageUrl);
  if (manualVisualReferences.length) {
    const insertAt = Math.min(decision.placementAfterParagraph, Math.max(1, content.length));
    const blocks = manualVisualReferences.slice(0, 8).map((reference) => {
      const alt = cleanMarkdownLabel(reference.caption || reference.label || article.title || 'Imagen de la noticia', 'Imagen de la noticia');
      return `![${alt}](${normalizePublicUrl(reference.imageUrl, reference.sourceUrl)})`;
    });
    return [...content.slice(0, insertAt), ...blocks, ...content.slice(insertAt)];
  }
  if (!visualReferences.length) {
    const generatedUrl = await generateInlineVisual(article, visualReferences);
    if (!generatedUrl) return content;
    const alt = decision.caption || cleanMarkdownLabel(article.title || 'Imagem da pauta', 'Imagem da pauta');
    const insertAt = Math.min(decision.placementAfterParagraph, Math.max(1, content.length));
    return [...content.slice(0, insertAt), `![${alt}](${generatedUrl})`, ...content.slice(insertAt)];
  }
  const reference = visualReferences.find((item) => !isManualRequestedCoverReference(item));
  if (!reference) return content;
  if (reference?.embedKind === 'instagram' && isInstagramPermalink(reference.sourceUrl)) {
    const insertAt = Math.min(decision.placementAfterParagraph, Math.max(1, content.length));
    const caption = cleanMarkdownLabel(reference.caption || reference.label || `${article.title || 'Referencia visual de la noticia'}.`, 'Referencia visual de la noticia.');
    return [...content.slice(0, insertAt), `[instagram](${normalizePublicUrl(reference.sourceUrl)})\n${caption}`, ...content.slice(insertAt)];
  }
  if (shouldInsertInlineVisualReference(article, reference, coverImage)) {
    const referenceUrl = normalizePublicUrl(reference.imageUrl, reference.sourceUrl);
    const alt = decision.caption || cleanMarkdownLabel(reference.caption || reference.label || 'Imagem da pauta', 'Imagem da pauta');
    const insertAt = Math.min(decision.placementAfterParagraph, Math.max(1, content.length));
    return [...content.slice(0, insertAt), `![${alt}](${referenceUrl})`, ...content.slice(insertAt)];
  }
  const generatedUrl = await generateInlineVisual(article, visualReferences);
  if (generatedUrl) {
    const alt = decision.caption || cleanMarkdownLabel(article.title || 'Imagem da pauta', 'Imagem da pauta');
    const insertAt = Math.min(decision.placementAfterParagraph, Math.max(1, content.length));
    return [...content.slice(0, insertAt), `![${alt}](${generatedUrl})`, ...content.slice(insertAt)];
  }
  return content;
}

async function resolveArticleCoverImage(article, researchItems, visualReferences, slug, usedCoverImageKeys = new Set()) {
  const candidates = [];
  const seen = new Set();
  const articleText = [
    article.title,
    article.subtitle,
    article.summary,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].join(' ').toLowerCase();
  const hasConcreteVisualSubject = /(novo logo|novo logotipo|nova identidade|rebrand|redesign|campanha|campaign|embalagem|packaging|interface|produto|product|sede|escrit[oó]rio|loja|showroom|key visual|wordmark|sistema visual|brand refresh)/i.test(articleText);
  const primaryUrl = resolveTrustedPrimarySourceUrl(article, researchItems);
  const articleSourceItems = toArticleSourceItems(article);
  const sourcePool = [...articleSourceItems, ...researchItems]
    .filter((item) => {
      if (item?.sourceResolutionRejected) return false;
      const url = normalizePublicUrl(item?.link || item?.sourceUrl);
      if (!url) return false;
      if (primaryUrl && url === primaryUrl) return true;
      return sourceDirectlyMatchesArticle(item, article);
    });
  const addCandidate = (url, caption, source, baseUrl = '', extra = {}) => {
    const normalizedUrl = normalizePublicUrl(url, baseUrl);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    seen.add(normalizedUrl);
    const sourceItem = sourcePool.find((item) => normalizePublicUrl(item?.link || item?.sourceUrl) === normalizePublicUrl(baseUrl));
    candidates.push({
      ...extra,
      url: normalizedUrl,
      caption: cleanMarkdownLabel(caption, 'Imagem pública relacionada à pauta.'),
      source,
      sourceName: sourceItem?.sourceName || '',
      sourceUrl: normalizePublicUrl(baseUrl),
      sourceTier: sourceItem?.sourceTier || '',
    });
  };

  const addSourceCandidate = (item, sourceKind) => {
    if (!item) return;
    if (item.imageUrl) {
      const normalizedUrl = normalizePublicUrl(item.imageUrl, item.link);
      if (normalizedUrl && !seen.has(normalizedUrl)) {
        seen.add(normalizedUrl);
        candidates.push({
          url: normalizedUrl,
          caption: `Imagem pública relacionada à pauta em ${item.sourceName}.`,
          source: sourceKind,
          sourceName: item.sourceName || '',
          sourceUrl: normalizePublicUrl(item.link || item.sourceUrl),
          sourceTier: item.sourceTier || '',
        });
      }
    }
  };

  for (const reference of visualReferences) {
    if (reference?.embedKind === 'image' && reference.imageUrl) {
      const referenceSource = String(reference?.source || '');
      const referenceSourceUrl = normalizePublicUrl(reference.sourceUrl);
      const candidateUrl = /manual_requested_cover/i.test(referenceSource) && referenceSourceUrl
        ? referenceSourceUrl
        : reference.imageUrl;
      const normalizedUrl = normalizePublicUrl(candidateUrl, reference.sourceUrl);
      if (normalizedUrl && !seen.has(normalizedUrl)) {
        seen.add(normalizedUrl);
        candidates.push({
          url: normalizedUrl,
          caption: cleanMarkdownLabel(reference.caption || reference.label || 'Referência visual pública citada na matéria.', 'Referência visual pública citada na matéria.'),
          source: referenceSource || 'visual_reference',
          sourceName: reference.label || '',
          sourceUrl: referenceSourceUrl,
          sourceTier: '',
        });
      }
    }
  }

  const primary = sourcePool.find((item) => normalizePublicUrl(item?.link || item?.sourceUrl) === primaryUrl) || sourcePool[0];
  addSourceCandidate(primary, 'source_reference_cover');
  for (const item of sourcePool.slice(0, 6)) {
    if (!Array.isArray(item?.sourceImages)) continue;
    const itemUrl = normalizePublicUrl(item?.link || item?.sourceUrl);
    const sourceKind = primaryUrl && itemUrl === primaryUrl ? 'source_article_image' : 'source_similar_article_image';
    for (const sourceImage of item.sourceImages.slice(0, 5)) {
      addCandidate(
        sourceImage.imageUrl,
        sourceImage.caption || `Imagen publicada por ${item.sourceName || 'la fuente'}.`,
        sourceKind,
        item.link || item.sourceUrl,
        { sourceImageKind: sourceImage.source || '' },
      );
    }
  }

  const primaryDiscovered = primary?.link ? await fetchVisualReferenceFromUrl(primary.link) : '';
  if (primaryDiscovered) {
    const normalizedUrl = normalizePublicUrl(primaryDiscovered, primary.link);
    if (normalizedUrl && !seen.has(normalizedUrl)) {
      seen.add(normalizedUrl);
      candidates.push({
        url: normalizedUrl,
        caption: `Imagem pública relacionada à pauta em ${primary.sourceName}.`,
        source: 'source_reference_cover',
        sourceName: primary.sourceName || '',
        sourceUrl: normalizePublicUrl(primary.link || primary.sourceUrl),
        sourceTier: primary.sourceTier || '',
      });
    }
  }

  for (const item of sourcePool.slice(0, 10)) {
    addSourceCandidate(item, 'source_reference_cover');
  }

  const scoreCoverCandidate = (candidate) => {
    const text = [candidate.url, candidate.caption, candidate.source].join(' ').toLowerCase();
    let score = 0;
    if (/manual_requested_cover/i.test(candidate.source)) score += 120;
    if (/manual_inline_image/i.test(candidate.source)) score += 30;
    if (/source_article_image|source_similar_article_image/i.test(candidate.source)) score += isArticleBodyImageCandidate(candidate) ? 34 : 5;
    if (/subject_visual_search_image/i.test(candidate.source)) score += 18;
    if (/public_subject_image/i.test(candidate.source)) score += 16;
    if (/ai_public_visual_image/i.test(candidate.source)) score += 15;
    if (/source_reference_cover/i.test(candidate.source)) score += 7;
    if (/pexels_contextual_image/i.test(candidate.source)) score += articleLooksTooSpecificForStockCover(article) ? -8 : 9;
    if (/visual_reference/i.test(candidate.source)) score += hasConcreteVisualSubject ? 7 : -4;
    if (candidateMatchesArticleSubject(candidate, article)) score += 12;
    if (!candidateMatchesArticleSubject(candidate, article) && isLikelySourceBrandingImage(candidate)) score -= 18;
    if (!candidateMatchesArticleSubject(candidate, article) && /visual_reference/i.test(candidate.source)) score -= 10;
    if (isLikelyWeakCoverImageCandidate(candidate.url, candidate.caption)) score -= 18;
    if (isLikelyPosterOrBannerCoverCandidate(candidate)) score -= 80;
    if (/(foto|photo|registro|event|evento|retrato|portrait|preg[oó]n|pregonera|alcalde|alcaldesa|acto|campanha|campaign|produto|product|embalagem|packaging|interface|aplica|application|uso|sede|escrit[oó]rio|office|loja|store|showroom|key visual|sistema visual|brand system)/i.test(text)) score += 6;
    if (/(oficial|official|p[uú]blica|public|source_image|source_og_image|visual_reference)/i.test(text)) score += 2;
    if (/(award|awards|premia[cç][aã]o|calendar|calend[aá]rio|agenda)/i.test(text) && !/(award|awards|premia[cç][aã]o)/i.test(articleText)) score -= 8;
    if (/(wordmark|logo|logotipo|gradient|gradiente|before|after|comparativo|assinatura isolada)/i.test(text)) score -= 3;
    return score;
  };

  const candidateAlreadyUsed = (candidate) => {
    const key = normalizeCoverImageIdentityUrl(candidate?.url);
    return Boolean(key && usedCoverImageKeys.has(key));
  };
  const markCoverImageUsed = (value) => {
    const key = normalizeCoverImageIdentityUrl(value);
    if (key) usedCoverImageKeys.add(key);
  };
  const tryUseRawCoverCandidate = async (candidate, label, options = {}) => {
    if (!candidate?.url) return null;
    const directSubjectRequired = articleRequiresDirectSubjectCover(article, researchItems);
    const candidateSource = [candidate.source, candidate.sourceTier, candidate.sourceName].filter(Boolean).join(' ');
    if (
      directSubjectRequired
      && !isMunicipalAdministrativeArticle(article, researchItems)
      && !isEducationalOpportunityArticle(article, researchItems)
      && /pexels_contextual_image|stock_contextual/i.test(candidateSource)
    ) {
      console.log(`${label}: Pexels/stock rejeitado porque a pauta exige imagem direta do sujeito, não recurso genérico: ${candidate.url}`);
      return null;
    }
    if (
      directSubjectRequired
      && candidateIsOnlyLooseTerritoryMatch(candidate, article, researchItems)
      && !isMunicipalAdministrativeArticle(article, researchItems)
    ) {
      console.log(`${label}: imagem rejeitada por ser só correspondência territorial, sem sujeito concreto da pauta: ${candidate.url}`);
      return null;
    }
    if (!shouldUseCandidateAsRawCover(candidate)) {
      console.log(`${label}: imagem rejeitada pelo padrão visual do portal: ${candidate.url}`);
      return null;
    }
    const relevance = await validateRawCoverCandidateRelevance(candidate, article);
    if (!relevance.ok) {
      console.log(`${label}: imagem rejeitada por não ter relação visual direta com a pauta: ${candidate.url} (${relevance.reason})`);
      return null;
    }
    if (options.requireManualQuality === true && !(await shouldUseManualCandidateAsCover(candidate))) {
      console.log(`${label}: imagem rejeitada por qualidade/proporção insuficiente: ${candidate.url}`);
      return null;
    }
    const mirroredUrl = await mirrorReferenceImageToSupabase(candidate.url, slug, { allowManualCover: options.allowManualCover === true });
    if (!isSupabasePostImageUrl(mirroredUrl)) return null;
    markCoverImageUsed(candidate.url);
    markCoverImageUsed(mirroredUrl);
    console.log(`${label}: ${article.title || 'sem titulo'}`);
    return {
      url: mirroredUrl,
      caption: candidate.caption,
      source: candidate.source,
      originalUrl: candidate.url,
    };
  };
  const tryUseRawCoverCandidates = async (candidateList, label, options = {}) => {
    for (const candidate of candidateList) {
      const result = await tryUseRawCoverCandidate(candidate, label, options);
      if (result?.url) return result;
    }
    return null;
  };
  const availableCandidates = candidates.filter((candidate) => {
    if (candidateHasVisualDomainMismatch(candidate, article)) {
      console.log(`Capa candidata ignorada por domínio visual incompatível com a pauta: ${candidate.url}`);
      return false;
    }
    if (!candidateAlreadyUsed(candidate)) return true;
    console.log(`Capa candidata ignorada porque a imagem original já foi usada em outro post: ${candidate.url}`);
    return false;
  });
  const sortedCandidates = [...availableCandidates].sort((a, b) => scoreCoverCandidate(b) - scoreCoverCandidate(a));
  const requiresConcreteCoverBeforeAi = article.manualSuggestion === true
    ? false
    : articleRequiresConcreteCoverBeforeAi(article);
  const buildEmergencyGeneratedCoverArticle = (reason = '') => {
    const sportsResult = isSpecificSportsResultArticle(article);
    const municipalAdministrative = isMunicipalAdministrativeArticle(article, researchItems);
    return {
      ...article,
      imagePrompt: [
        article.imagePrompt,
        'Fallback obligatorio de portada AS Noticias: fuente, anexos y Pexels no entregaron una imagen concreta y usable.',
        'Genera una portada editorial 16:9 realista, limpia y profesional. No incluyas texto, titulares, carteles, logos inventados, marcas inventadas, rostros reconocibles inventados ni detalles factuales no verificados.',
        sportsResult
          ? 'Si la pauta es deportiva y no hay foto real del partido, usa una escena neutral de recurso: campo, balón, portería, grada o detalle deportivo sin escudos, jugadores identificables, marcador ni equipaciones concretas.'
          : municipalAdministrative
            ? 'Si la pauta es municipal/administrativa, no hagas mesa con papeles falsos, formularios inventados, sellos, castillos ni metáforas fiscales. Usa una escena local de prensa: exterior del ayuntamiento, plaza municipal, ventanilla pública realista o contexto urbano del pueblo, sin texto legible inventado.'
            : 'Usa una escena contextual y neutra relacionada con el tema, el lugar o la acción principal, sin simular documentos, personas o entidades específicas si no están en la referencia.',
        reason ? `Motivo del fallback: ${reason}` : '',
      ].filter(Boolean).join('\n\n'),
    };
  };
  const tryGenerateEmergencyCover = async (reason = '') => {
    const generatedUrl = await generateImage(
      buildEmergencyGeneratedCoverArticle(reason),
      [],
      1,
      { allowLastResort: true },
    );
    if (!generatedUrl) return null;
    markCoverImageUsed(generatedUrl);
    console.log(`Usou capa IA neutra de último recurso: ${article.title || 'sem titulo'}`);
    return {
      url: generatedUrl,
      caption: '',
      source: 'generated_last_resort',
      originalUrl: '',
    };
  };
  const manualRequestedCover = sortedCandidates.find((candidate) => isManualRequestedCoverCandidate(candidate));
  if (manualRequestedCover?.url) {
    const mirroredUrl = await mirrorReferenceImageToSupabase(manualRequestedCover.url, slug, { allowManualCover: true });
    if (isSupabasePostImageUrl(mirroredUrl)) {
      markCoverImageUsed(manualRequestedCover.url);
      markCoverImageUsed(mirroredUrl);
      console.log(`Usou imagem anexada indicada pela redação como capa final: ${article.title || 'sem titulo'}`);
      return {
        url: mirroredUrl,
        caption: manualRequestedCover.caption,
        source: 'manual_requested_cover',
        originalUrl: manualRequestedCover.url,
      };
    }
    console.log(`Imagem indicada pela redação como capa não pôde ser processada; gerador tentará recompor: ${manualRequestedCover.url}`);
  }

  const primaryArticleImageCandidates = sortedCandidates
    .filter((candidate) => /source_article_image/i.test(candidate.source))
    .filter((candidate) => isArticleBodyImageCandidate(candidate))
    .filter((candidate) => !candidateMissesArticleSubject(candidate, article) || normalizePublicUrl(candidate.sourceUrl) === primaryUrl);
  const primaryArticleCover = await tryUseRawCoverCandidates(primaryArticleImageCandidates, 'Usou imagem real encontrada dentro do artigo como capa');
  if (primaryArticleCover) return primaryArticleCover;

  const similarArticleImageCandidates = sortedCandidates
    .filter((candidate) => /source_similar_article_image/i.test(candidate.source))
    .filter((candidate) => isArticleBodyImageCandidate(candidate))
    .filter((candidate) => !candidateMissesArticleSubject(candidate, article));
  const similarArticleCover = await tryUseRawCoverCandidates(similarArticleImageCandidates, 'Usou imagem real de fonte direta semelhante como capa');
  if (similarArticleCover) return similarArticleCover;

  const subjectVisualCandidates = await discoverSubjectVisualCandidates(article, researchItems, usedCoverImageKeys);
  const subjectVisualCover = await tryUseRawCoverCandidates(subjectVisualCandidates, 'Usou imagem pública encontrada por busca temática antes do Pexels');
  if (subjectVisualCover) return subjectVisualCover;

  const publicSubjectCandidates = await discoverPublicSubjectImageCandidates(article, researchItems, usedCoverImageKeys);
  const publicSubjectCover = await tryUseRawCoverCandidates(publicSubjectCandidates, 'Usou imagem pública do assunto antes do Pexels');
  if (publicSubjectCover) return publicSubjectCover;

  const aiPublicVisualCandidates = await discoverAiPublicVisualCandidates(article, researchItems, usedCoverImageKeys);
  const aiPublicVisualCover = await tryUseRawCoverCandidates(aiPublicVisualCandidates, 'Usou imagem pública encontrada por busca visual antes do Pexels');
  if (aiPublicVisualCover) return aiPublicVisualCover;

  const referenceCoverCandidates = sortedCandidates
    .filter((candidate) => isReferenceCoverCandidate(candidate))
    .filter((candidate) => !candidateMissesArticleSubject(candidate, article) || normalizePublicUrl(candidate.sourceUrl) === primaryUrl);
  const referenceCover = await tryUseRawCoverCandidates(referenceCoverCandidates, 'Usou a capa original da referência como capa');
  if (referenceCover) return referenceCover;

  const pexelsCandidates = await searchPexelsCoverCandidates(article, researchItems, usedCoverImageKeys);
  const fallbackPexelsCover = await tryUseRawCoverCandidates(pexelsCandidates, 'Usou imagem contextual do Pexels como fallback antes da IA');
  if (fallbackPexelsCover) return fallbackPexelsCover;

  const generationReferenceCandidates = sortedCandidates
    .filter((candidate) => !isLikelyWeakCoverImageCandidate(candidate.url, candidate.caption))
    .filter((candidate) => !/pexels_contextual_image/i.test(candidate.source))
    .filter((candidate) => candidateMatchesArticleSubject(candidate, article) || !isLikelySourceBrandingImage(candidate))
    .filter((candidate) => scoreCoverCandidate(candidate) >= -90)
    .slice(0, 3);
  const concreteReferenceCandidates = sortedCandidates
    .filter((candidate) => {
      if (!candidateMissesArticleSubject(candidate, article)) return true;
      const sourceUrl = normalizePublicUrl(candidate.sourceUrl);
      const sourceItem = sourcePool.find((item) => normalizePublicUrl(item?.link || item?.sourceUrl) === sourceUrl);
      const isPrimarySourcePhoto = primaryUrl && sourceUrl === primaryUrl && sourceItem;
      return Boolean(isPrimarySourcePhoto)
        && !isLikelyWeakCoverImageCandidate(candidate.url, candidate.caption)
        && !isLikelyPosterOrBannerCoverCandidate(candidate)
        && !isLikelySourceBrandingImage(candidate);
    })
    .filter((candidate) => !isLikelyPosterOrBannerCoverCandidate(candidate))
    .filter((candidate) => scoreCoverCandidate(candidate) >= 0)
    .slice(0, 3);

  if (concreteReferenceCandidates.length) {
    for (const candidate of concreteReferenceCandidates) {
      if (!shouldUseCandidateAsRawCover(candidate)) {
        console.log(`Imagem crua rejeitada como capa final; será apenas referência visual se a IA puder recompor: ${candidate.url}`);
        continue;
      }
      const relevance = await validateRawCoverCandidateRelevance(candidate, article);
      if (!relevance.ok) {
        console.log(`Imagem crua rejeitada por não pertencer visualmente à pauta; será ignorada: ${candidate.url} (${relevance.reason})`);
        continue;
      }
      if (article.manualSuggestion === true && !(await shouldUseManualCandidateAsCover(candidate))) {
        console.log(`Pauta manual rejeitou imagem crua como capa e vai gerar 16:9 editorial: ${candidate.url}`);
        continue;
      }
      const mirroredUrl = await mirrorReferenceImageToSupabase(candidate.url, slug);
      if (isSupabasePostImageUrl(mirroredUrl)) {
        console.log(`Usou imagem real da fonte como capa: ${article.title || 'sem titulo'}`);
        markCoverImageUsed(candidate.url);
        markCoverImageUsed(mirroredUrl);
        return {
          url: mirroredUrl,
          caption: candidate.caption,
          source: article.manualSuggestion === true ? 'manual_source_image' : candidate.source,
          originalUrl: candidate.url,
        };
      }
    }
  }

  const generatedFromReferenceUrl = await generateImage(
    article,
    generationReferenceCandidates.length ? generationReferenceCandidates : concreteReferenceCandidates,
    1,
    { allowLastResort: article.manualSuggestion === true },
  );
  if (generatedFromReferenceUrl) {
    const sourceOriginalUrl = generationReferenceCandidates[0]?.url || concreteReferenceCandidates[0]?.url || '';
    markCoverImageUsed(sourceOriginalUrl);
    markCoverImageUsed(generatedFromReferenceUrl);
    return {
      url: generatedFromReferenceUrl,
      caption: '',
      source: (generationReferenceCandidates.length || concreteReferenceCandidates.length) ? 'generated_from_reference' : 'generated',
      originalUrl: sourceOriginalUrl,
    };
  }

  if (concreteReferenceCandidates.length) {
    if (article.manualSuggestion === true) {
      for (const candidate of concreteReferenceCandidates) {
        if (!shouldUseCandidateAsRawCover(candidate)) {
          console.log(`Capa IA falhou; imagem crua rejeitada pelo padrão visual do portal: ${candidate.url}`);
          continue;
        }
        const relevance = await validateRawCoverCandidateRelevance(candidate, article);
        if (!relevance.ok) {
          console.log(`Capa IA falhou; imagem crua rejeitada por não pertencer visualmente à pauta: ${candidate.url} (${relevance.reason})`);
          continue;
        }
        if (!(await shouldUseManualCandidateAsCover(candidate))) {
          console.log(`Capa IA falhou; imagem manual crua não será usada como capa: ${candidate.url}`);
          continue;
        }
        const mirroredUrl = await mirrorReferenceImageToSupabase(candidate.url, slug);
        if (isSupabasePostImageUrl(mirroredUrl)) {
          console.log(`Capa IA falhou; pauta manual usou imagem real da fonte em 16:9: ${article.title || 'sem titulo'}`);
          markCoverImageUsed(candidate.url);
          markCoverImageUsed(mirroredUrl);
          return {
            url: mirroredUrl,
            caption: candidate.caption,
            source: 'manual_source_image',
            originalUrl: candidate.url,
          };
        }
      }
    }
    console.log(`Capa gerada a partir de referência falhou; foto crua não será usada como capa: ${article.title || 'sem titulo'}`);
    if (requiresConcreteCoverBeforeAi) {
      const emergencyCover = await tryGenerateEmergencyCover('las referencias concretas disponibles fallaron QA o no eran publicables como portada');
      if (emergencyCover) return emergencyCover;
      console.warn(`Capa de último recurso falhou para pauta específica: ${article.title || 'sem titulo'}`);
    }
    console.log(`Tentando gerar capa limpa sem referência ruim para a pauta: ${article.title || 'sem titulo'}`);
  }

  for (const candidate of sortedCandidates.filter((item) => !candidateMissesArticleSubject(item, article))) {
    if (!shouldUseCandidateAsRawCover(candidate)) {
      console.log(`Imagem crua rejeitada como capa final: ${candidate.url}`);
      continue;
    }
    const relevance = await validateRawCoverCandidateRelevance(candidate, article);
    if (!relevance.ok) {
      console.log(`Imagem crua rejeitada por não ter relação visual direta com a pauta: ${candidate.url} (${relevance.reason})`);
      continue;
    }
    const mirroredUrl = await mirrorReferenceImageToSupabase(candidate.url, slug);
    if (isSupabasePostImageUrl(mirroredUrl)) {
      markCoverImageUsed(candidate.url);
      markCoverImageUsed(mirroredUrl);
      return {
        url: mirroredUrl,
        caption: candidate.caption,
        source: candidate.source,
        originalUrl: candidate.url,
      };
    }
  }

  if (requiresConcreteCoverBeforeAi) {
    const emergencyCover = await tryGenerateEmergencyCover('no se encontró una imagen real útil después de revisar fuentes y candidatos');
    if (emergencyCover) return emergencyCover;
    console.warn(`Capa IA de último recurso falhou; post segue sem capa apenas por falha técnica de geração: ${article.title || 'sem titulo'}`);
  }

  const generatedUrl = await generateImage(
    article,
    [],
    1,
    { allowLastResort: article.manualSuggestion === true },
  );
  if (generatedUrl) {
    markCoverImageUsed(generatedUrl);
    return {
      url: generatedUrl,
      caption: '',
      source: 'generated',
      originalUrl: '',
    };
  }

  return {
    url: '',
    caption: '',
    source: 'missing',
    originalUrl: '',
  };
}

function normalizeConsultedSources(article, researchItems) {
  const primaryUrl = resolveTrustedPrimarySourceUrl(article, researchItems);
  const primaryHost = getUrlHostname(primaryUrl);
  const allowedUrls = new Set(
    researchItems
      .map((item) => normalizePublicUrl(item.link))
      .filter((url) => url && !isInternalEditorialAssetUrl(url) && !isNewsGoogleUrl(url)),
  );
  const sources = [
    {
      name: article.primarySourceName || researchItems[0]?.sourceName || '',
      url: article.primarySourceUrl || researchItems[0]?.link || '',
    },
    ...(Array.isArray(article.consultedSources) ? article.consultedSources : []),
    ...researchItems.slice(0, 6).map((item) => ({
      name: item.sourceName,
      url: item.link,
      title: item.title || item.sourceTitle || '',
      description: item.description || item.sourceDescription || '',
    })),
  ];
  const seen = new Set();
  const seenHosts = new Set();
  return sources
    .map((source) => ({
      name: inferSourceNameFromUrl(source?.url, source?.name || 'Fuente consultada'),
      url: normalizePublicUrl(source?.url),
      title: source?.title || source?.name || '',
      description: source?.description || '',
    }))
    .filter((source) => source.url && allowedUrls.has(source.url))
    .filter((source) => isPublicEditorialReference(source.name, source.url))
    .filter((source) => {
      if (seen.has(source.url)) return false;
      const host = getUrlHostname(source.url);
      if (!host) return false;
      if (source.url !== primaryUrl && !sourceDirectlyMatchesArticle(source, article)) return false;
      if (host === primaryHost && source.url !== primaryUrl) return false;
      if (seenHosts.has(host)) return false;
      seen.add(source.url);
      seenHosts.add(host);
      return true;
    })
    .map(({ name, url }) => ({ name, url }));
}

function isAuthoritativeSingleSource(item, post) {
  const sourceName = [item?.sourceName, post?.editorial_meta?.primarySource].filter(Boolean).join(' ');
  const sourceTier = String(item?.sourceTier || '');
  if (/official_government|official_social/i.test(sourceTier)) return true;
  if (/\b(ayuntamiento|comunidad aut[oó]noma|carm|112 regi[oó]n|guardia civil|polic[ií]a|ministerio|boe|borm)\b/i.test(sourceName)) return true;
  const substantiveText = [item?.sourceArticleText, item?.sourceDescription].filter(Boolean).join(' ');
  return substantiveText.length >= 1200 && /local_priority|regional_media|regional_priority|national_priority/i.test(sourceTier);
}

function evaluateSourceSupport(post, researchItems = []) {
  const sources = Array.isArray(post?.editorial_meta?.consultedSources)
    ? post.editorial_meta.consultedSources
    : [];
  const uniqueHosts = new Set(sources.map((source) => getUrlHostname(source?.url)).filter(Boolean));
  const publicSourceCount = uniqueHosts.size;
  if (publicSourceCount >= 2) {
    return {
      ok: true,
      level: 'multi_source',
      publicSourceCount,
      note: 'La pauta cuenta con fuente principal y apoyo público independiente.',
    };
  }
  if (isAuthoritativeSingleSource(researchItems[0], post)) {
    return {
      ok: true,
      level: 'single_authoritative_source',
      publicSourceCount,
      note: 'No se encontró una segunda fuente útil; se acepta por fuente primaria oficial o suficientemente sustantiva.',
    };
  }
  if (publicSourceCount >= 1) {
    return {
      ok: true,
      level: 'single_source_after_search',
      publicSourceCount,
      note: 'No se encontró una segunda fuente útil; la pauta se acepta con una fuente pública y redacción cautelosa.',
    };
  }
  return {
    ok: false,
    level: 'insufficient_source_support',
    publicSourceCount,
    note: 'La pauta automática no alcanzó dos fuentes públicas útiles ni una fuente primaria oficial/sustantiva.',
  };
}

function isRadarAutomationPost(post = {}) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  const mode = String(meta.generationMode || '');
  return mode === 'radar_suggestion_automation'
    || (post?.source_kind === 'automation' && !isTrustedManualSuggestionArticle(post));
}

function getAutomationSuggestionScore(post = {}, researchItems = []) {
  const metaScore = Number(post?.editorial_meta?.suggestionScore);
  if (Number.isFinite(metaScore)) return metaScore;
  const itemScore = Number(researchItems.find((item) => Number.isFinite(Number(item?.suggestionScore)))?.suggestionScore);
  return Number.isFinite(itemScore) ? itemScore : null;
}

function hasConcreteRealCover(post = {}) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  const coverSource = String(meta.coverImageSource || '');
  if (!post?.image_url) return false;
  if (/^(source_article_image|source_similar_article_image|source_reference_cover|manual_source_image|manual_requested_cover)$/i.test(coverSource)) {
    return Boolean(meta.coverImageOriginalUrl || /manual_requested_cover/i.test(coverSource));
  }
  return false;
}

function hasAcceptedFallbackCover(post = {}) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  const coverSource = String(meta.coverImageSource || '');
  if (!post?.image_url) return false;
  return /^(pexels_contextual_image|generated|generated_from_reference|generated_last_resort)$/i.test(coverSource);
}

function hasAiGeneratedCover(post = {}) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  return /^generated/i.test(String(meta.coverImageSource || ''));
}

function evaluateAutomaticPublicationGuard(post, researchItems = [], sourceSupport = {}) {
  if (!isRadarAutomationPost(post)) {
    return { ok: true, reasons: [] };
  }

  const reasons = new Set();
  const score = getAutomationSuggestionScore(post, researchItems);
  const sourceLevel = String(sourceSupport?.level || '');
  const needsConcreteCover = articleRequiresConcreteCoverBeforeAi(post);
  const specificSportsResult = isSpecificSportsResultArticle(post);
  const municipalAdministrative = isMunicipalAdministrativeArticle(post, researchItems);
  const hasConcreteCover = hasConcreteRealCover(post);

  if (needsConcreteCover && !hasConcreteCover && !hasAcceptedFallbackCover(post)) {
    reasons.add(specificSportsResult
      ? 'specific_sports_result_requires_real_cover'
      : 'specific_topic_requires_real_cover');
  }

  if (municipalAdministrative && hasAiGeneratedCover(post)) {
    reasons.add('municipal_administrative_cover_requires_public_or_pexels_image');
  }

  if (
    sourceLevel === 'single_source_after_search'
    && (
      specificSportsResult
      || articleLooksTooSpecificForStockCover(post)
      || (Number.isFinite(score) && score < 55)
    )
  ) {
    reasons.add('weak_single_source_for_automatic_topic');
  }

  return {
    ok: reasons.size === 0,
    reasons: Array.from(reasons),
    score,
    sourceLevel,
    needsConcreteCover,
    hasConcreteCover,
  };
}

async function normalizeArticle(article, researchItems, internalLinks = [], usedCoverImageKeys = new Set()) {
  const scriptIssue = findArticleSpanishTextScriptIssue(article);
  if (scriptIssue) {
    throw new Error(`Texto gerado rejeitado por caracteres no latinos em ${scriptIssue.field}: ${scriptIssue.sample}`);
  }

  const title = cleanShortArticleTextField(article.title);
  const summary = cleanShortArticleTextField(article.summary);
  const subtitle = cleanShortArticleTextField(article.subtitle);
  const primary = researchItems.find((item) => normalizePublicUrl(item.link) === normalizePublicUrl(article.primarySourceUrl)) || researchItems[0];
  const territory = resolveArticleTerritory(article, researchItems);
  const tags = sanitizeArticleTags(article, researchItems, territory);
  const category = mapTopicToDbCategory([article.categoryTopic, title, summary, ...tags].join(' '));
  const slug = `${slugify(title)}-${crypto.randomBytes(3).toString('hex')}`;
  const baseContent = Array.isArray(article.content)
    ? article.content
      .map((item) => String(item).trim())
      .flatMap((item) => splitPackedArticleText(item))
      .filter((item) => item.length > 24)
      .filter((item) => shouldKeepContentImageBlock(item, article))
      .filter((item) => !/^image\s*prompt/i.test(item))
      .filter((item) => !/^imagePrompt/i.test(item))
      .filter((item) => !/^categoryTopic/i.test(item))
      .slice(0, EDITORIAL_MAX_CONTENT_BLOCKS)
    : [summary];
  const visualReferences = await resolveVisualReferences(article, researchItems, slug);
  const coverImage = await resolveArticleCoverImage(article, researchItems, visualReferences, slug, usedCoverImageKeys);
  const coverWasGenerated = String(coverImage.source || '').startsWith('generated');
  const consultedSources = normalizeConsultedSources(article, researchItems);
  const primaryPublicSource = pickPrimaryPublicSource(article, researchItems, consultedSources);
  const suppressManualPrimarySourceName = article.manualSuggestion === true && !primaryPublicSource.url;
  const contentWithReferences = await insertVisualReferenceBlocks(baseContent.length ? baseContent : [summary], visualReferences, article, coverImage);
  const contentWithoutCoverDuplicates = removeCoverAndDuplicateImageBlocks(contentWithReferences, coverImage, article);
  const contentWithBoldHighlights = ensureEditorialBoldHighlights(contentWithoutCoverDuplicates, {
    ...article,
    title,
    subtitle,
    summary,
    category,
    tags,
    editorial_meta: {
      ...(article.editorial_meta || {}),
      territory,
    },
  }, researchItems);
  const contentWithSourceLinks = ensureHyperlinks(contentWithBoldHighlights, article, researchItems);
  const content = ensureInternalPortalLinks(contentWithSourceLinks, article, internalLinks);
  const coverText = buildFallbackCoverText(article, coverImage, primaryPublicSource);

  return {
    legacy_id: `formi-auto-${crypto.randomUUID()}`,
    slug,
    title,
    subtitle,
    summary,
    content: content.length ? content : [summary],
    category,
    tags,
    image_url: coverImage.url,
    image_alt: coverText.alt,
    image_caption: coverText.caption,
    author_name: 'Redacción',
    author_id: null,
    source_kind: 'automation',
    status: 'draft',
    is_breaking: shouldMarkBreaking(article, researchItems),
    is_featured: shouldMarkFeatured(article, researchItems),
    published_at: new Date().toISOString(),
    editorial_meta: {
      primarySource: suppressManualPrimarySourceName ? '' : (primaryPublicSource.name || article.primarySourceName || primary?.sourceName || ''),
      primaryUrl: primaryPublicSource.url,
      sourcePublishedAt: primary?.sourcePublishedAt || primary?.publishedAt || '',
      consultedSources,
      territory,
      internalLinks: internalLinks.slice(0, 6),
      visualReferences,
      inlineVisual: normalizeInlineVisualDecision(article),
      coverImageSource: coverImage.source,
      coverImageOriginalUrl: coverImage.originalUrl,
      generatedAt: new Date().toISOString(),
      model: OPENAI_CHAT_MODEL,
      imageModel: coverWasGenerated ? OPENAI_IMAGE_MODEL : null,
      imageMainModel: coverWasGenerated ? OPENAI_IMAGE_MAIN_MODEL : null,
      imageSize: coverWasGenerated ? OPENAI_IMAGE_SIZE : null,
      imageQuality: coverWasGenerated ? OPENAI_IMAGE_QUALITY : null,
      imageFallback: false,
    },
  };
}

async function insertPost(pool, post) {
  const { rows } = await queryWithRetry(pool,
    `
    insert into public.posts (
      legacy_id, slug, title, subtitle, summary, content, category, tags,
      image_url, image_alt, image_caption, author_name, author_id, source_kind,
      status, is_breaking, is_featured, published_at, editorial_meta
    )
    values (
      $1, $2, $3, $4, $5, $6::jsonb, $7::post_category, $8::text[],
      $9, $10, $11, $12, $13, $14::post_source_kind,
      $15::post_status, $16, $17, $18, $19::jsonb
    )
    returning id, slug, title, status
    `,
    [
      post.legacy_id,
      post.slug,
      post.title,
      post.subtitle,
      post.summary,
      JSON.stringify(post.content),
      post.category,
      post.tags,
      post.image_url,
      post.image_alt,
      post.image_caption,
      post.author_name,
      post.author_id,
      post.source_kind,
      post.status,
      post.is_breaking,
      post.is_featured,
      post.published_at,
      JSON.stringify(post.editorial_meta),
    ],
    'insert do post gerado',
  );
  return rows[0];
}

async function updatePendingGeneratedPost(pool, postId, post) {
  if (!postId) return null;
  const { rows } = await queryWithRetry(pool,
    `
    update public.posts
    set title = $2,
        subtitle = $3,
        summary = $4,
        content = $5::jsonb,
        category = $6::post_category,
        tags = $7::text[],
        image_url = $8,
        image_alt = $9,
        image_caption = $10,
        author_name = $11,
        author_id = $12,
        source_kind = $13::post_source_kind,
        status = $14::post_status,
        is_breaking = $15,
        is_featured = $16,
        published_at = $17,
        editorial_meta = $18::jsonb,
        updated_at = now()
    where id = $1
      and deleted_at is null
      and status in ('draft'::public.post_status, 'pending_review'::public.post_status, 'scheduled'::public.post_status)
    returning id, slug, title, status
    `,
    [
      postId,
      post.title,
      post.subtitle,
      post.summary,
      JSON.stringify(post.content),
      post.category,
      post.tags,
      post.image_url,
      post.image_alt,
      post.image_caption,
      post.author_name,
      post.author_id,
      post.source_kind,
      post.status,
      post.is_breaking,
      post.is_featured,
      post.published_at,
      JSON.stringify(post.editorial_meta),
    ],
    'atualização do post gerado pendente',
  );
  return rows[0] || null;
}

async function saveGeneratedPostForSuggestion(pool, suggestion, post) {
  const existingPostId = String(suggestion?.generated_post_id || '').trim();
  if (existingPostId) {
    const updated = await updatePendingGeneratedPost(pool, existingPostId, post);
    if (updated) return updated;
  }
  return insertPost(pool, post);
}

async function writeManifest(post) {
  await fs.mkdir(path.dirname(GENERATED_ARTICLE_MANIFEST), { recursive: true });
  await fs.writeFile(
    GENERATED_ARTICLE_MANIFEST,
    `${JSON.stringify({
      id: post.id,
      slug: post.slug,
      title: post.title,
      suggestionId: post.editorial_meta?.generatedFromSuggestionId || '',
      generatedAt: new Date().toISOString(),
    }, null, 2)}\n`,
    'utf8',
  );
}

function suggestionToResearchItem(suggestion) {
  const tags = Array.isArray(suggestion.tags) ? suggestion.tags.join(', ') : String(suggestion.tags || '');
  const territory = String(suggestion.territory || '').trim();
  const attachmentUrls = normalizeSuggestionStringArray(suggestion.attachment_urls)
    .map((url) => normalizePublicUrl(url))
    .filter(Boolean);
  const attachmentNames = normalizeSuggestionStringArray(suggestion.attachment_names);
  const attachmentKinds = normalizeSuggestionStringArray(suggestion.attachment_kinds);
  const attachmentImages = attachmentUrls
    .map((url, index) => ({
      imageUrl: url,
      name: attachmentNames[index] || `Imagen adjunta ${index + 1}`,
      kind: attachmentKinds[index] || '',
      caption: attachmentNames[index]
        ? `Imagen adjunta por la redacción: ${attachmentNames[index]}.`
        : `Imagen adjunta por la redacción ${index + 1}.`,
    }))
    .filter((item) => isManualImageAttachment(item.imageUrl, item.kind, item.name));
  return {
    sourceName: String(suggestion.source_name || 'Pauta del radar AS Noticias'),
    sourceUrl: String(suggestion.source_url || ''),
    sourceTier: 'local_priority',
    title: String(suggestion.title || '').trim(),
    link: normalizePublicUrl(suggestion.source_url),
    description: [
      String(suggestion.summary || '').trim(),
      territory ? `Territorio: ${territory}.` : '',
      tags ? `Tags: ${tags}.` : '',
    ].filter(Boolean).join(' '),
    publishedAt: suggestion.source_published_at || '',
    imageUrl: '',
    territory,
    category: suggestion.category,
    suggestionId: suggestion.id,
    contentKind: suggestion.content_kind || 'article',
    suggestionScore: suggestion.score || null,
    attachmentUrls,
    attachmentNames,
    attachmentKinds,
    manualAttachmentImages: attachmentImages,
    sourceImages: attachmentImages.map((image) => ({
      imageUrl: image.imageUrl,
      caption: image.caption,
    })),
  };
}

function normalizeSuggestionStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item || '').trim())
    .filter(Boolean);
}

function isManualImageAttachment(url, kind = '', name = '') {
  const text = `${url || ''} ${kind || ''} ${name || ''}`;
  return /^image\//i.test(String(kind || ''))
    || /\.(?:jpe?g|png|webp|avif|gif|heic|heif|tiff?)(?:[?#].*)?$/i.test(text);
}

function manualAttachmentIntentText(suggestion) {
  return normalizeText([
    suggestion?.title,
    suggestion?.summary,
    suggestion?.reason,
  ].filter(Boolean).join(' '));
}

function wantsManualAttachmentAsCover(suggestion) {
  const text = manualAttachmentIntentText(suggestion);
  return /\b(capa|cover|portada|imagen principal|foto principal|imagem principal)\b/i.test(text)
    || /\b(usa|usar|use|utiliza|utilizar|coloca|poner|pon|mete|inserta)\b.{0,80}\b(imagen|imagem|foto|anexo|adjunto)\b.{0,80}\b(capa|cover|portada|principal)\b/i.test(text)
    || /\b(capa|cover|portada|principal)\b.{0,80}\b(imagen|imagem|foto|anexo|adjunto)\b/i.test(text);
}

function wantsManualAttachmentGallery(suggestion) {
  const text = manualAttachmentIntentText(suggestion);
  return /\b(galeria|galer[ií]a|galeria de fotos|fotos no artigo|fotos en el art[ií]culo|imagenes en el art[ií]culo|im[aá]genes en el art[ií]culo)\b/i.test(text)
    || /\b(inserir|inserta|insertar|coloca|poner|pon|usa|usar|use|utiliza|utilizar)\b.{0,80}\b(fotos|imagens|imagenes|im[aá]genes|anexos|adjuntos)\b/i.test(text);
}

function selectManualCoverImage(images, suggestion) {
  if (!images.length) return null;
  const text = manualAttachmentIntentText(suggestion);
  const ordinalMatch = text.match(/\b(?:imagen|imagem|foto|anexo|adjunto)\s*(?:n[ºo.]?\s*)?([1-9]\d*)\b/i)
    || text.match(/\b(?:primeira|primera|first)\s+(?:imagen|imagem|foto|anexo|adjunto)\b/i)
    || text.match(/\b(?:segunda|second)\s+(?:imagen|imagem|foto|anexo|adjunto)\b/i)
    || text.match(/\b(?:terceira|tercera|third)\s+(?:imagen|imagem|foto|anexo|adjunto)\b/i);
  if (ordinalMatch) {
    const ordinalWords = ['primeira', 'primera', 'first', 'segunda', 'second', 'terceira', 'tercera', 'third'];
    const wordIndex = ordinalWords.findIndex((word) => new RegExp(`\\b${word}\\b`, 'i').test(text));
    const explicitIndex = ordinalMatch[1] ? Number.parseInt(ordinalMatch[1], 10) - 1 : (wordIndex <= 2 ? 0 : wordIndex <= 4 ? 1 : 2);
    if (images[explicitIndex]) return images[explicitIndex];
  }

  for (const image of images) {
    const name = normalizeText(image.name || '').replace(/\.[a-z0-9]+$/i, '').trim();
    if (name.length >= 4 && text.includes(name)) return image;
  }

  return images[0];
}

function applyManualAttachmentDirectivesToArticle(article, researchItem, suggestion) {
  const images = Array.isArray(researchItem?.manualAttachmentImages)
    ? researchItem.manualAttachmentImages
    : [];
  if (!images.length) return article;

  const useCover = wantsManualAttachmentAsCover(suggestion);
  const useGallery = wantsManualAttachmentGallery(suggestion);

  const coverImage = selectManualCoverImage(images, suggestion) || images[0];
  const visualReferences = Array.isArray(article?.visualReferences) ? [...article.visualReferences] : [];
  if (useCover && coverImage?.imageUrl) {
    visualReferences.unshift({
      label: 'Imagen de portada indicada por la redacción',
      sourceUrl: coverImage.imageUrl,
      imageUrl: coverImage.imageUrl,
      embedKind: 'image',
      source: 'manual_requested_cover',
      caption: coverImage.caption || 'Imagen aportada por la redacción para la portada.',
    });
  }
  if (!useCover && !useGallery) {
    images.forEach((image, index) => {
      if (!image?.imageUrl) return;
      visualReferences.push({
        label: image.name || `Imagen adjunta ${index + 1}`,
        sourceUrl: image.imageUrl,
        imageUrl: image.imageUrl,
        embedKind: 'image',
        source: 'manual_attachment_reference',
        caption: image.caption || `Imagen adjunta por la redacción ${index + 1}.`,
      });
    });
    return {
      ...article,
      visualReferences,
      imagePrompt: [
        article.imagePrompt,
        'La redacción adjuntó imágenes sin indicar portada ni cuerpo. Interpreta cuál funciona mejor como referencia visual; si ninguna sirve como portada directa, úsala solo como briefing para crear una portada editorial 16:9 limpia y contextual.',
      ].filter(Boolean).join('\n\n'),
    };
  }

  const inlineImages = useGallery
    ? images
      .filter((image) => !(useCover && normalizePublicUrl(image.imageUrl) === normalizePublicUrl(coverImage?.imageUrl)))
      .map((image, index) => ({
        imageUrl: image.imageUrl,
        caption: image.caption || `Imagen adjunta por la redacción ${index + 1}.`,
      }))
    : [];

  return {
    ...article,
    visualReferences,
    manualCoverImageUrl: useCover ? coverImage?.imageUrl || '' : '',
    manualInlineImages: inlineImages,
    inlineVisual: useGallery
      ? {
        needed: inlineImages.length > 0,
        reason: 'La redacción pidió insertar las imágenes adjuntas en el artículo.',
        caption: inlineImages[0]?.caption || 'Imagen adjunta por la redacción.',
        placementAfterParagraph: 2,
        generateIfMissing: false,
        prompt: '',
      }
      : useCover
        ? {
          needed: false,
          reason: 'La imagen adjunta fue indicada como portada, no como imagen de cuerpo.',
          caption: '',
          placementAfterParagraph: 2,
          generateIfMissing: false,
          prompt: '',
        }
        : article.inlineVisual,
    imagePrompt: useCover
      ? [
        article.imagePrompt,
        `Use la imagen adjunta indicada por la redacción como base visual obligatoria de la portada. Mantenga el sujeto real y conviértala en una portada editorial 16:9 limpia, lógica y contextual para AS Noticias, sin bordes, sin barras laterales, sin flyer ni texto añadido.`,
      ].filter(Boolean).join('\n\n')
      : article.imagePrompt,
  };
}

async function fetchManualSuggestion(pool, suggestionId) {
  const { rows } = await queryWithRetry(pool,
    `
    select *
    from public.editorial_suggestions
    where id = $1
    limit 1
    `,
    [suggestionId],
    'pauta manual',
  );
  return rows[0] || null;
}

async function markManualSuggestionAccepted(pool, suggestionId, postId, generationStatus = 'completed') {
  if (!suggestionId) return;
  await queryWithRetry(pool,
    `
    update public.editorial_suggestions
    set status = 'accepted',
        generation_status = $4,
        generated_post_id = $3,
        generation_finished_at = now(),
        generation_error = null,
        reviewed_at = now(),
        reason = concat(coalesce(reason, ''), case when coalesce(reason, '') = '' then '' else E'\n' end, $2::text)
    where id = $1
    `,
    [suggestionId, `Notícia gerada por GitHub Actions como post ${postId}.`, postId, generationStatus],
    'marcação de pauta manual',
  );
}

async function markManualSuggestionFailed(pool, suggestionId, reason) {
  if (!suggestionId) return;
  await queryWithRetry(pool,
    `
    update public.editorial_suggestions
    set generation_status = 'failed',
        generation_finished_at = now(),
        generation_error = $2,
        reason = concat(coalesce(reason, ''), case when coalesce(reason, '') = '' then '' else E'\n' end, $3::text)
    where id = $1
    `,
    [suggestionId, String(reason || 'generation_failed').slice(0, 500), `Falha no gerador: ${reason || 'sem motivo informado'}.`],
    'marcação de falha da pauta manual',
  );
}

async function postJsonWithTimeout(url, payload, headers = {}, timeoutMs = 180000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(payload || {}),
    });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = { text: await response.text().catch(() => '') };
    }
    return { ok: response.ok, status: response.status, body };
  } finally {
    clearTimeout(timeout);
  }
}

async function notifyGeneratedPostNow(postId) {
  if (!postId || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return { skipped: 'supabase_notification_env_missing' };
  }
  return postJsonWithTimeout(
    `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/notify-new-post`,
    { post_id: postId, force: true },
    {
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: SUPABASE_SERVICE_ROLE_KEY,
    },
    90000,
  );
}

async function processGeneratedPostSocialQueueNow(postId) {
  if (!postId || !SUPABASE_SERVICE_ROLE_KEY) {
    return { skipped: 'social_publish_env_missing' };
  }
  const endpoint = new URL('/api/portal-social-publish', PORTAL_ORIGIN);
  endpoint.searchParams.set('post_id', postId);
  endpoint.searchParams.set('limit', '10');
  return postJsonWithTimeout(
    endpoint.toString(),
    { source: 'generator-immediate-dispatch', post_id: postId },
    { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` },
    240000,
  );
}

async function dispatchPublishedGeneratedPostNow(post) {
  if (!post?.id || post.status !== 'published') return { skipped: 'post_not_published' };
  const results = {};
  try {
    results.notify = await notifyGeneratedPostNow(post.id);
  } catch (error) {
    results.notify = { ok: false, error: error.message || String(error) };
  }
  try {
    results.social = await processGeneratedPostSocialQueueNow(post.id);
  } catch (error) {
    results.social = { ok: false, error: error.message || String(error) };
  }
  console.log(`Disparo imediato pós-publicação: ${JSON.stringify({
    postId: post.id,
    notifyStatus: results.notify?.status || results.notify?.skipped || results.notify?.error || null,
    socialStatus: results.social?.status || results.social?.skipped || results.social?.error || null,
    processed: results.social?.body?.processed ?? null,
  })}`);
  return results;
}

const DEFAULT_PUBLICATION_CHANNELS = {
  push: true,
  email: true,
  whatsapp_channel: true,
  instagram_story: true,
  instagram_feed: false,
  instagram_reel: false,
  x_twitter: true,
  youtube: false,
  tiktok: false,
  linkedin: false,
  threads: true,
  facebook: false,
};

function emptyPublicationChannels() {
  return Object.fromEntries(Object.keys(DEFAULT_PUBLICATION_CHANNELS).map((key) => [key, false]));
}

function readNullablePublicationFlag(raw, keys) {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    const value = raw[key];
    if (value === true || value === 'true' || value === '1' || value === 1) return true;
    if (value === false || value === 'false' || value === '0' || value === 0) return false;
  }
  return null;
}

function buildPublicationChannelsForClassification(isFeatured, isBreaking) {
  return {
    ...DEFAULT_PUBLICATION_CHANNELS,
    instagram_feed: isFeatured === true,
    facebook: isFeatured === true,
    linkedin: isFeatured === true,
    instagram_reel: isBreaking === true,
    youtube: isBreaking === true,
    tiktok: isBreaking === true,
  };
}

function applyPendingDistributionAudit(post, source, reason) {
  post.is_breaking = false;
  post.is_featured = false;
  post.editorial_meta = {
    ...post.editorial_meta,
    publicationChannels: emptyPublicationChannels(),
    distributionAudit: {
      status: 'pending',
      phase: 'post_publication_reach_decision',
      firstPass: 'silent_publish',
      source,
      queuedAt: new Date().toISOString(),
      reason,
    },
    publicationClassification: {
      isFeatured: false,
      isBreaking: false,
      pendingReachAudit: true,
    },
  };
  return post;
}

function parseManualSuggestionGenerationOptions(suggestion) {
  const raw = suggestion?.generation_options && typeof suggestion.generation_options === 'object'
    ? suggestion.generation_options
    : {};
  const mode = ['now', 'scheduled', 'review'].includes(String(raw.mode || '').trim())
    ? String(raw.mode).trim()
    : 'now';
  const requestedFeatured = readNullablePublicationFlag(raw, ['isFeatured', 'is_featured', 'featured', 'destacado']);
  const requestedBreaking = readNullablePublicationFlag(raw, ['isBreaking', 'is_breaking', 'breaking']);
  const channels = buildPublicationChannelsForClassification(requestedFeatured === true, requestedBreaking === true);
  if (mode === 'review') {
    return {
      mode,
      status: 'pending_review',
      publishedAt: null,
      channels,
      isFeatured: requestedFeatured,
      isBreaking: requestedBreaking,
    };
  }
  const scheduledAt = raw.scheduledAt ? new Date(String(raw.scheduledAt)) : null;
  const hasValidFutureSchedule = scheduledAt && Number.isFinite(scheduledAt.getTime()) && scheduledAt.getTime() > Date.now() + 60_000;
  if (mode === 'scheduled' && hasValidFutureSchedule) {
    return {
      mode,
      status: 'scheduled',
      publishedAt: scheduledAt.toISOString(),
      channels,
      isFeatured: requestedFeatured,
      isBreaking: requestedBreaking,
    };
  }
  return {
    mode: 'now',
    status: 'published',
    publishedAt: new Date().toISOString(),
    channels,
    isFeatured: requestedFeatured,
    isBreaking: requestedBreaking,
  };
}

async function generatePostFromManualSuggestion(pool, suggestionId, internalLinks, recentTopics = [], usedSourceUrls = new Set()) {
  const suggestion = await fetchManualSuggestion(pool, suggestionId);
  if (!suggestion) {
    await writeSkippedManifest('manual_suggestion_not_found');
    console.log(`Pauta manual nao encontrada: ${suggestionId}`);
    return { status: 'skipped', reason: 'manual_suggestion_not_found' };
  }

  const forceSuggestionGeneration = shouldForceSuggestionGeneration(suggestion);
  const researchItem = suggestionToResearchItem(suggestion);
  const emailArrivalSuggestion = isEmailArrivalSuggestion(suggestion);
  const officialMonitorSuggestion = isOfficialMonitorSuggestion(suggestion);
  const automatedArrivalSuggestion = emailArrivalSuggestion || officialMonitorSuggestion;
  const suggestionScore = Number(suggestion.score);
  if (automatedArrivalSuggestion && Number.isFinite(suggestionScore) && suggestionScore <= EDITORIAL_AI_TRIAGE_MIN_SCORE) {
    const reason = `${emailArrivalSuggestion ? 'email_alert' : 'official_monitor'}_low_editorial_score:${suggestionScore}<=${EDITORIAL_AI_TRIAGE_MIN_SCORE}`;
    await writeSkippedManifest(reason);
    await markManualSuggestionFailed(pool, suggestionId, reason);
    return { status: 'skipped', reason };
  }

  const researchItemUrl = normalizePublicUrl(researchItem.link || researchItem.sourceUrl);
  if (!forceSuggestionGeneration && (!researchItemUrl || isTechnicalReferenceUrl(researchItemUrl))) {
    const reason = !researchItemUrl ? 'automatic_suggestion_missing_public_reference' : 'automatic_suggestion_technical_reference_url';
    await writeSkippedManifest(reason);
    await markManualSuggestionFailed(pool, suggestionId, reason);
    return { status: 'skipped', reason };
  }
  if (!forceSuggestionGeneration && usedSourceUrls.has(researchItemUrl)) {
    const reason = 'duplicate_source_already_published';
    await writeSkippedManifest(reason);
    await markManualSuggestionFailed(pool, suggestionId, reason);
    return { status: 'skipped', reason };
  }
  if (!forceSuggestionGeneration) {
    const publishedDuplicate = findPublishedTopicDuplicate(researchItem, recentTopics);
    if (publishedDuplicate) {
      const reason = `duplicate_topic_prefilter:${publishedDuplicate.slice(0, 160)}`;
      await writeSkippedManifest(reason);
      await markManualSuggestionFailed(pool, suggestionId, reason);
      return { status: 'skipped', reason };
    }
  }

  if (researchItem.link) {
    const enrichedManualResearchItem = (await enrichResearchItemsFromSources([researchItem]))[0];
    if (enrichedManualResearchItem?.sourceResolutionRejected) {
      console.log(`Fonte principal da pauta manual não confirmou o assunto; tentando buscar confirmação pública: ${researchItem.title}`);
      const recoveredSources = await discoverManualSecondarySources(researchItem.description || researchItem.title, researchItem);
      const recoveredPrimary = recoveredSources[0];
      if (!recoveredPrimary) {
        if (forceSuggestionGeneration) {
          Object.assign(researchItem, enrichedManualResearchItem, {
            description: [
              researchItem.description,
              enrichedManualResearchItem?.sourceArticleText,
              `Aviso interno: la fuente no se pudo confirmar automáticamente (${enrichedManualResearchItem.sourceResolutionError || 'manual_source_mismatch'}), pero la generación fue solicitada explícitamente por el editor.`,
            ].filter(Boolean).join(' '),
          });
        } else {
          await writeSkippedManifest(enrichedManualResearchItem.sourceResolutionError || 'manual_source_mismatch');
          await markManualSuggestionFailed(pool, suggestionId, enrichedManualResearchItem.sourceResolutionError || 'manual_source_mismatch');
          return { status: 'skipped', reason: enrichedManualResearchItem.sourceResolutionError || 'manual_source_mismatch' };
        }
      } else {
        Object.assign(researchItem, recoveredPrimary);
      }
    } else {
      Object.assign(researchItem, enrichedManualResearchItem);
    }
  }
  researchItem.imageUrl = researchItem.imageUrl || (researchItem.link ? await fetchVisualReferenceFromUrl(researchItem.link) : '');
  if (researchItem.imageUrl && isSupabasePostImageUrl(researchItem.imageUrl)) {
    const visualDescription = await describeManualSuggestionImage(researchItem.imageUrl, suggestion.summary || suggestion.title);
    if (visualDescription) {
      console.log(`Leitura visual/OCR da pauta manual: ${visualDescription.slice(0, 500)}`);
      researchItem.title = `${researchItem.title}\nDatos factuales del anexo visual: ${visualDescription.slice(0, 900)}`;
      researchItem.description = [
        researchItem.description,
        `Lectura visual/OCR del anexo aportado por la redacción: ${visualDescription}`,
        'Para pautas manuales con cartel, arte o imagen adjunta, usa los datos visuales legibles como fuente factual principal y no descartes la pauta si contiene fecha, lugar, evento u organizador verificable.',
      ].filter(Boolean).join(' ');
    }
  }
  const needsPublicReferenceSearch = !isAllowedPublicEditorialUrl(researchItem.link)
    || (researchItem.imageUrl && isSupabasePostImageUrl(researchItem.imageUrl))
    || researchItem.link.includes('/editorial/studio/pauta-');
  const secondarySources = needsPublicReferenceSearch
    ? await discoverManualSecondarySources(researchItem.description, researchItem)
    : [];
  if ((!secondarySources.length || !isAllowedPublicEditorialUrl(researchItem.link)) && forceSuggestionGeneration) {
    const aiSecondarySources = await discoverManualAiSecondarySources(researchItem);
    for (const source of aiSecondarySources) {
      const url = normalizePublicUrl(source?.link || source?.sourceUrl);
      if (!url) continue;
      if (secondarySources.some((item) => normalizePublicUrl(item?.link || item?.sourceUrl) === url)) continue;
      secondarySources.push(source);
    }
  }
  if (!isAllowedPublicEditorialUrl(researchItem.link) && secondarySources[0]?.link) {
    researchItem.link = secondarySources[0].link;
    researchItem.sourceUrl = secondarySources[0].link;
    researchItem.sourceName = secondarySources[0].sourceName || researchItem.sourceName;
  }
  if (secondarySources.length) {
    console.log(`Pesquisa secundaria da pauta manual encontrou ${secondarySources.length} fonte(s): ${secondarySources.map((item) => item.title).join(' | ').slice(0, 700)}`);
  }
  const manualResearchItems = [researchItem, ...secondarySources];
  if (!forceSuggestionGeneration) {
    const freshnessIssue = validateAutomaticSourceFreshness(researchItem, {
      allowEmailArrivalFallback: emailArrivalSuggestion,
      emailReceivedAt: suggestion.created_at || suggestion.updated_at || '',
    });
    if (!freshnessIssue.ok) {
      const reason = `${freshnessIssue.reason}:${String(freshnessIssue.detail || '').slice(0, 180)}`;
      await writeSkippedManifest(reason);
      await markManualSuggestionFailed(pool, suggestionId, reason);
      return { status: 'skipped', reason };
    }
    const enrichedDuplicate = findPublishedTopicDuplicate(researchItem, recentTopics);
    if (enrichedDuplicate) {
      const reason = `duplicate_topic_after_source_enrichment:${enrichedDuplicate.slice(0, 160)}`;
      await writeSkippedManifest(reason);
      await markManualSuggestionFailed(pool, suggestionId, reason);
      return { status: 'skipped', reason };
    }
  }
  const manualPublicSources = getPublicEditorialSourceItems(manualResearchItems);
  if (!manualPublicSources.length) {
    console.log(`Pauta manual sem fonte pública direta seguirá por garantia editorial do envio: ${suggestion.title} (${suggestionId})`);
  }

  activeRecentNewsWindowMinutes = RECENT_NEWS_FALLBACK_WINDOW_MINUTES;
  console.log(`Geracao manual acionada pela pauta: ${suggestion.title} (${suggestionId})`);
  let article = forceSuggestionGeneration
    ? await generateExplicitSuggestionArticle(manualResearchItems, internalLinks, [], '')
    : await generateArticle(manualResearchItems, internalLinks, []);
  if (article?.skip === true) {
    const skipReason = cleanMarkdownLabel(article.skipReason || article.reason || '', '');
    if (forceSuggestionGeneration) {
      console.log(`Generación explícita solicitada por editor; se ignora descarte editorial automático: "${skipReason}".`);
      article = await generateExplicitSuggestionArticle(manualResearchItems, internalLinks, [], skipReason);
    }
  }
  if (article?.skip === true) {
    if (researchItem.imageUrl && isSupabasePostImageUrl(researchItem.imageUrl)) {
      console.log(`Triagem padrão pulou pauta manual (${article.skipReason || 'sem motivo'}); tentando gerador visual específico.`);
      article = await generateManualVisualArticle(researchItem, internalLinks);
    }
  }
  if (article?.skip === true) {
    const skipReason = cleanMarkdownLabel(article.skipReason || article.reason || '', '');
    const finalReason = hasLinkedPublicFactualBase(researchItem) && isSoftFactualSkipReason(skipReason)
      ? 'manual_suggestion_factual_article_retry_failed'
      : (skipReason || 'manual_suggestion_skipped_by_ai');
    await writeSkippedManifest(finalReason);
    await markManualSuggestionFailed(pool, suggestionId, finalReason);
    return { status: 'skipped', reason: finalReason };
  }
  article = applyManualAttachmentDirectivesToArticle(article, researchItem, suggestion);
  article = ensureManualArticleImagePrompt(article, researchItem);
  article = ensureArticlePublicReferences(article, manualResearchItems);
  if (!forceSuggestionGeneration) {
    if (articleAlreadyCovered(article, recentTopics)) {
      const reason = 'manual_suggestion_duplicate_topic_after_generation';
      await writeSkippedManifest(reason);
      await markManualSuggestionFailed(pool, suggestionId, reason);
      return { status: 'skipped', reason };
    }
    const activeTopicDuplicate = await findActivePostTopicDuplicate(pool, buildTopicDuplicateCandidateFromArticle(article, manualResearchItems));
    if (activeTopicDuplicate) {
      const reason = `manual_suggestion_duplicate_active_topic:${String(activeTopicDuplicate.title || activeTopicDuplicate.id || '').slice(0, 160)}`;
      await writeSkippedManifest(reason);
      await markManualSuggestionFailed(pool, suggestionId, reason);
      return { status: 'skipped', reason };
    }
  }

  const usedCoverImageKeys = await fetchUsedCoverImageKeys(pool);
  const primaryManualPublicSource = manualPublicSources[0] || null;
  const post = await normalizeArticle({
    ...article,
    manualSuggestion: true,
    primarySourceName: article.primarySourceName || primaryManualPublicSource?.name || '',
    primarySourceUrl: article.primarySourceUrl || primaryManualPublicSource?.url || '',
  }, manualResearchItems, internalLinks, usedCoverImageKeys);
  const publicationOptions = parseManualSuggestionGenerationOptions(suggestion);
  if (publicationOptions.isFeatured !== null) post.is_featured = publicationOptions.isFeatured;
  if (publicationOptions.isBreaking !== null) post.is_breaking = publicationOptions.isBreaking;
  post.status = publicationOptions.status;
  post.published_at = publicationOptions.publishedAt;
  const silentFirstPass = automatedArrivalSuggestion && publicationOptions.status === 'published';
  post.editorial_meta = {
    ...post.editorial_meta,
    generatedFromSuggestionId: suggestion.id,
    generationMode: 'manual_suggestion_github_action',
    manualSuggestion: true,
    manualSourceTrustedByEditor: true,
    manualPublicReferenceRequired: false,
    publicationMode: publicationOptions.mode,
    publicationChannels: buildPublicationChannelsForClassification(post.is_featured, post.is_breaking),
    publicationClassification: {
      isFeatured: post.is_featured,
      isBreaking: post.is_breaking,
    },
    suggestionTerritory: suggestion.territory || '',
    suggestionScore: suggestion.score || null,
  };
  if (silentFirstPass) {
    applyPendingDistributionAudit(
      post,
      emailArrivalSuggestion ? 'email_arrival' : 'official_monitor',
      'Pautas automáticas de email ou fonte oficial monitorizada publicam primeiro sem push, email ou redes; a auditoria posterior decide se arquiva, mantém silencioso, distribui normal, destaca ou trata como breaking.',
    );
  }
  post.editorial_meta.sourceSupport = manualPublicSources.length
    ? evaluateSourceSupport(post, manualResearchItems)
    : {
        ok: true,
        level: 'manual_editorial_attestation',
        publicSourceCount: 0,
        note: 'Pauta manual enviada por la redacción; el anexo o dato aportado por el editor se acepta como base editorial y no se muestra como fuente pública.',
      };

  const coverFallbackFailed = !post.image_url || ['missing'].includes(String(post.editorial_meta?.coverImageSource || ''));
  if (coverFallbackFailed) {
    post.status = 'pending_review';
    post.published_at = null;
    post.editorial_meta = {
      ...post.editorial_meta,
      publicationMode: 'review',
      coverIssue: {
        reason: 'cover_fallback_failed',
        requiresReview: true,
        note: 'La noticia fue generada, pero fuente, busqueda visual, Pexels e IA no entregaron una portada publicable. Revisar portada manualmente antes de publicar.',
      },
    };
  }
  const standardIssue = validateGeneratedArticleStandard(post);
  if (standardIssue) {
    const reason = `manual_suggestion_${standardIssue.reason}`;
    await writeSkippedManifest(standardIssue.detail);
    await markManualSuggestionFailed(pool, suggestionId, reason);
    return { status: 'skipped', reason };
  }

  const inserted = await saveGeneratedPostForSuggestion(pool, suggestion, post);
  await markManualSuggestionAccepted(pool, suggestion.id, inserted.id, coverFallbackFailed || suggestion.content_kind === 'article_reels' ? 'draft_ready' : 'completed');
  await writeManifest(inserted);
  if (post.status === 'published') {
    if (inserted.editorial_meta?.distributionAudit?.status === 'pending') {
      console.log(`Notícia manual publicada sem alcance até auditoria posterior: ${inserted.title} (${inserted.slug})`);
      return { status: 'published', reason: 'pending_distribution_audit', post: inserted };
    }
    await dispatchPublishedGeneratedPostNow(inserted);
    console.log(`Notícia manual gerada e publicada no Supabase: ${inserted.title} (${inserted.slug})`);
    return { status: 'published', reason: '', post: inserted };
  }
  console.log(`Notícia manual gerada para revisão por falta de capa publicável: ${inserted.title} (${inserted.slug})`);
  return { status: 'review', reason: coverFallbackFailed ? 'cover_fallback_failed' : '', post: inserted };
}

async function writeSkippedManifest(reason) {
  await fs.mkdir(path.dirname(GENERATED_ARTICLE_MANIFEST), { recursive: true });
  await fs.writeFile(
    GENERATED_ARTICLE_MANIFEST,
    `${JSON.stringify({
      skipped: true,
      reason,
      generatedAt: new Date().toISOString(),
    }, null, 2)}\n`,
    'utf8',
  );
}

async function generatePostFromResearchItems(pool, researchItems, internalLinks, recentTopics, usedSourceUrls, usedCoverImageKeys = new Set(), excludedUrls = new Set()) {
  const concreteItems = [];
  const triageFallbackItems = [];
  for (const item of researchItems) {
    const itemUrl = normalizePublicUrl(item.link);
    const markItemFailed = async (reason) => {
      if (!item.suggestionId) return;
      await markManualSuggestionFailed(pool, item.suggestionId, reason);
    };
    if (!itemUrl || excludedUrls.has(itemUrl)) {
      await markItemFailed('missing_public_reference');
      continue;
    }
    if (usedSourceUrls.has(itemUrl)) {
      await markItemFailed('duplicate_source_already_published');
      continue;
    }
    const publishedDuplicate = findPublishedTopicDuplicate(item, recentTopics);
    if (publishedDuplicate) {
      await markItemFailed(`duplicate_topic_prefilter:${publishedDuplicate.slice(0, 160)}`);
      continue;
    }
    if (hasConcreteResearchSubject(item)) {
      concreteItems.push(item);
      continue;
    }
    if (hasTriageableResearchSubject(item)) {
      triageFallbackItems.push(item);
      continue;
    }
    await markItemFailed(isOutOfCoverageLocalTopic(item) ? 'out_of_coverage_local_topic' : 'no_concrete_editorial_topic_prefilter');
  }

  const freshItems = await dedupeCandidateTopicsForGeneration(pool, [...concreteItems, ...triageFallbackItems]);
  if (!freshItems.length) {
    console.log(`Nenhuma pauta nova publicável na janela ${formatRecentNewsWindowLabel()}.`);
    return { status: 'skipped', reason: 'duplicate_topics' };
  }

  console.log(`Pautas novas para tentativa editorial: ${freshItems.length} (${concreteItems.length} concretas, ${triageFallbackItems.length} para triagem IA antes da deduplicação por cluster).`);
  const rankedFreshItems = await triageResearchItemsWithAi(pool, freshItems, recentTopics);
  if (!rankedFreshItems.length) {
    console.log('Triagem editorial não aprovou nenhuma pauta com força suficiente para publicação automática.');
    return { status: 'skipped', reason: 'ai_triage_no_publishable_topic' };
  }
  const attempts = Number.isFinite(EDITORIAL_MAX_ATTEMPTS) && EDITORIAL_MAX_ATTEMPTS > 0
    ? Math.min(EDITORIAL_MAX_ATTEMPTS, rankedFreshItems.length)
    : rankedFreshItems.length;
  const usedAnchorUrls = new Set();
  let lastSkipReason = 'no_publishable_topic';

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const anchor = rankedFreshItems.find((item) => {
      const url = normalizePublicUrl(item.link);
      return url && !usedAnchorUrls.has(url);
    });
    if (!anchor) break;

    usedAnchorUrls.add(normalizePublicUrl(anchor.link));
    const markAnchorFailed = async (reason) => {
      if (!anchor.suggestionId) return;
      await markManualSuggestionFailed(pool, anchor.suggestionId, reason);
    };
    let selectedItems = await enrichResearchItemsFromSources(buildAttemptItems(anchor, rankedFreshItems));
    if (selectedItems[0]?.sourceResolutionRejected) {
      console.log(`Fonte final não confirmou a pauta; tentando recuperar por busca pública antes de pular: ${anchor.title}`);
      const recoverySources = await discoverSecondarySourcesForResearchItem(anchor);
      if (recoverySources.length) {
        selectedItems = await enrichResearchItemsFromSources(recoverySources);
      }
      if (!recoverySources.length || selectedItems[0]?.sourceResolutionRejected) {
        lastSkipReason = selectedItems[0]?.sourceResolutionError || 'resolved_source_mismatch';
        console.log(`Tentativa ${attempt + 1}/${attempts} rejeitada sem confirmação pública suficiente: ${anchor.title}`);
        await markAnchorFailed(lastSkipReason);
        continue;
      }
    }
    const freshnessIssue = validateAutomaticSourceFreshness(selectedItems[0]);
    if (!freshnessIssue.ok) {
      lastSkipReason = freshnessIssue.reason;
      console.log(`Tentativa ${attempt + 1}/${attempts} rejeitada por data real da fonte: ${anchor.title} (${freshnessIssue.detail})`);
      await markAnchorFailed(`${freshnessIssue.reason}:${String(freshnessIssue.detail || '').slice(0, 180)}`);
      continue;
    }
    const contrastSources = await discoverSecondarySourcesForResearchItem(selectedItems[0]);
    if (contrastSources.length) {
      console.log(`Busca de contraste encontrou ${contrastSources.length} fonte(s): ${contrastSources.map((item) => item.title).join(' | ').slice(0, 700)}`);
      selectedItems = await enrichResearchItemsFromSources([...selectedItems, ...contrastSources]);
    } else {
      console.log('Busca de contraste não encontrou fonte secundária relevante; a pauta seguirá com a fonte principal enriquecida.');
    }
    if (!selectedItems.length) continue;
    console.log(`Tentativa ${attempt + 1}/${attempts} com pauta ancora: ${anchor.sourceName} - ${anchor.title}`);

    const article = await generateArticle(selectedItems, internalLinks, recentTopics);
    if (article?.skip === true) {
      const skipReason = cleanMarkdownLabel(article.skipReason || article.reason || '', '');
      lastSkipReason = hasLinkedPublicFactualBase(anchor) && isSoftFactualSkipReason(skipReason)
        ? 'factual_linked_topic_ai_retry_failed'
        : (skipReason || 'no_concrete_editorial_topic');
      console.log(`Tentativa ${attempt + 1}/${attempts} pulada pela triagem editorial: ${lastSkipReason}`);
      await markAnchorFailed(lastSkipReason);
      continue;
    }
    if (isOutOfCoverageLocalTopic(article) || isOutOfCoverageLocalTopic(selectedItems[0])) {
      lastSkipReason = 'out_of_coverage_local_topic';
      console.log(`Tentativa ${attempt + 1}/${attempts} rejeitada por assunto local fora da cobertura: ${article.title || selectedItems[0]?.title || 'sem titulo'}`);
      await markAnchorFailed(lastSkipReason);
      continue;
    }
    const resolvedTerritory = resolveArticleTerritory(article, selectedItems);
    const territoryDrift = detectUnsupportedTerritoryDrift(article, selectedItems, resolvedTerritory);
    if (territoryDrift) {
      lastSkipReason = 'unsupported_territory_drift';
      console.log(`Tentativa ${attempt + 1}/${attempts} rejeitada por forçar território sem fonte (${territoryDrift}) em pauta ${resolvedTerritory}: ${article.title || 'sem titulo'}`);
      await markAnchorFailed(`${lastSkipReason}:${territoryDrift}`);
      continue;
    }
    if (!hasConcreteAutomationSubject(article)) {
      lastSkipReason = 'abstract_or_non_factual_topic';
      console.log(`Tentativa ${attempt + 1}/${attempts} sem assunto factual/concreto suficiente: ${article.title || 'sem titulo'}`);
      await markAnchorFailed(lastSkipReason);
      continue;
    }
    if (articleAlreadyCovered(article, recentTopics)) {
      lastSkipReason = 'duplicate_topic_after_generation';
      console.log(`Tentativa ${attempt + 1}/${attempts} duplicada apos geracao do texto: ${article.title || 'sem titulo'}`);
      await markAnchorFailed(lastSkipReason);
      continue;
    }

    const activeTopicDuplicate = await findActivePostTopicDuplicate(pool, buildTopicDuplicateCandidateFromArticle(article, selectedItems));
    if (activeTopicDuplicate) {
      lastSkipReason = 'duplicate_active_topic';
      console.log(`Tentativa ${attempt + 1}/${attempts} bloqueada por pauta já existente no portal: ${article.title || 'sem titulo'} -> ${activeTopicDuplicate.title || activeTopicDuplicate.id}`);
      await markAnchorFailed(`${lastSkipReason}:${String(activeTopicDuplicate.title || activeTopicDuplicate.id || '').slice(0, 160)}`);
      continue;
    }

    const post = await normalizeArticle(article, selectedItems, internalLinks, usedCoverImageKeys);
    const selectedSuggestion = selectedItems.find((item) => item.suggestionId);
    if (selectedSuggestion?.suggestionId) {
      post.editorial_meta = {
        ...post.editorial_meta,
        generatedFromSuggestionId: selectedSuggestion.suggestionId,
        suggestionTerritory: selectedSuggestion.territory || '',
        suggestionScore: selectedSuggestion.suggestionScore || null,
        generationMode: 'radar_suggestion_automation',
      };
    }
    const coverFallbackFailed = !post.image_url || ['missing'].includes(String(post.editorial_meta?.coverImageSource || ''));
    if (coverFallbackFailed) {
      post.status = 'pending_review';
      post.published_at = null;
      post.editorial_meta = {
        ...post.editorial_meta,
        coverIssue: {
          reason: 'cover_fallback_failed',
          requiresReview: true,
          note: 'La noticia fue generada, pero fuente, busqueda visual, Pexels e IA no entregaron una portada publicable. Revisar portada manualmente antes de publicar.',
        },
      };
    }
    const standardIssue = validateGeneratedArticleStandard(post);
    if (standardIssue) {
      lastSkipReason = standardIssue.reason;
      console.log(`Tentativa ${attempt + 1}/${attempts} fora do padrão editorial (${standardIssue.detail}): ${post.title || 'sem titulo'}`);
      await markAnchorFailed(lastSkipReason);
      continue;
    }
    const sourceSupport = evaluateSourceSupport(post, selectedItems);
    post.editorial_meta = {
      ...post.editorial_meta,
      sourceSupport,
    };
    if (!sourceSupport.ok) {
      lastSkipReason = sourceSupport.level;
      console.log(`Tentativa ${attempt + 1}/${attempts} rejeitada por suporte fraco de fontes (${sourceSupport.publicSourceCount}): ${post.title || 'sem titulo'}`);
      await markAnchorFailed(lastSkipReason);
      continue;
    }
    if (coverFallbackFailed) {
      const inserted = await insertPost(pool, post);
      if (selectedSuggestion?.suggestionId) {
        await markManualSuggestionAccepted(pool, selectedSuggestion.suggestionId, inserted.id, 'draft_ready');
      }
      await writeManifest(inserted);
      console.log(`Notícia automática gerada para revisão por falta de capa publicável: ${inserted.title} (${inserted.slug})`);
      return { status: 'review', reason: 'cover_fallback_failed', post: inserted };
    }
    const publicationGuard = evaluateAutomaticPublicationGuard(post, selectedItems, sourceSupport);
    post.editorial_meta = {
      ...post.editorial_meta,
      publicationGuard,
    };
    if (!publicationGuard.ok) {
      lastSkipReason = publicationGuard.reasons[0] || 'automatic_publication_guard';
      console.log(`Tentativa ${attempt + 1}/${attempts} bloqueada pela trava final (${publicationGuard.reasons.join(', ')}): ${post.title || 'sem titulo'}`);
      await markAnchorFailed(lastSkipReason);
      continue;
    }
    applyPendingDistributionAudit(
      post,
      selectedSuggestion?.suggestionId ? 'radar_suggestion_automation' : 'github_action_automation',
      'Toda noticia gerada automaticamente pela Action publica primeiro sem push, email ou redes; a auditoria posterior decide se arquiva, mantém silenciosa, distribui normal, destaca ou trata como breaking.',
    );

    const inserted = await insertPost(pool, post);
    if (selectedSuggestion?.suggestionId) {
      await markManualSuggestionAccepted(pool, selectedSuggestion.suggestionId, inserted.id, selectedSuggestion.contentKind === 'article_reels' ? 'draft_ready' : 'completed');
    }
    await writeManifest(inserted);
    console.log(`Notícia automática publicada sem alcance até auditoria posterior: ${inserted.title} (${inserted.slug})`);
    return { status: 'published', reason: '', post: inserted };
  }

  return { status: 'skipped', reason: lastSkipReason };
}

async function main() {
  const pool = getPool();
  if (!pool) throw new Error('DATABASE_URL ausente. A automação do Formi grava no banco Supabase via Postgres.');

  try {
    if (MANUAL_SUGGESTION_ID) {
      const internalLinks = await fetchInternalLinkCandidates(pool);
      const recentTopics = await fetchRecentTopics(pool);
      const usedSourceUrls = await fetchUsedSourceUrls(pool);
      await generatePostFromManualSuggestion(pool, MANUAL_SUGGESTION_ID, internalLinks, recentTopics, usedSourceUrls);
      return;
    }

    const internalLinks = await fetchInternalLinkCandidates(pool);
    const recentTopics = await fetchRecentTopics(pool);
    const usedSourceUrls = await fetchUsedSourceUrls(pool);
    const usedCoverImageKeys = await fetchUsedCoverImageKeys(pool);
    const recentSourceDiversity = await fetchRecentSourceDiversity(pool);
    const pendingArrivalSuggestions = await fetchPendingAutomatedArrivalSuggestions(pool);
    if (pendingArrivalSuggestions.length) {
      console.log(`Processando ${pendingArrivalSuggestions.length} pauta(s) pendente(s) de email/fonte oficial.`);
      for (const suggestion of pendingArrivalSuggestions) {
        try {
          await generatePostFromManualSuggestion(pool, suggestion.id, internalLinks, recentTopics, usedSourceUrls);
        } catch (error) {
          if (isOpenAiQuotaError(error)) throw error;
          const detail = String(error?.message || error || 'unknown_error').replace(/\s+/g, ' ').trim().slice(0, 360);
          const reason = `automated_arrival_item_failed:${detail || 'unknown_error'}`;
          console.error(`Falha isolada na pauta de chegada automatica ${suggestion.id}: ${detail || 'sem detalhes'}`);
          await markManualSuggestionFailed(pool, suggestion.id, reason);
        }
      }
    }
    if (AUTOMATED_ARRIVAL_BATCH_ONLY) {
      console.log('Lote de alertas por email/fontes oficiais concluido; radar geral fica reservado ao cron regular.');
      return;
    }
    const radarSuggestions = await fetchTodayRadarSuggestions(pool, usedSourceUrls);
    if (radarSuggestions.length) {
      activeRecentNewsWindowMinutes = RECENT_NEWS_FALLBACK_WINDOW_MINUTES;
      const radarItems = applyEditorialDiversityPenalty(radarSuggestions.map(suggestionToResearchItem), recentSourceDiversity);
      console.log(`Tentando primeiro ${radarItems.length} pauta(s) visíveis do radar de hoje.`);
      const radarResult = await generatePostFromResearchItems(
        pool,
        radarItems,
        internalLinks,
        recentTopics,
        usedSourceUrls,
        usedCoverImageKeys,
      );
      if (radarResult.status === 'published') return;
      console.log(`Radar do dia nao gerou materia publicavel agora: ${radarResult.reason || 'sem motivo informado'}. Seguindo para pesquisa direta.`);
    }

    const researchWindows = await collectResearchItemWindows();
    const aiSearchItems = await discoverAiEditorialSearchCandidates(recentTopics);
    if (aiSearchItems.length) {
      researchWindows.primary.items = applyEditorialDiversityPenalty(
        dedupeAndRankResearchItems([...researchWindows.primary.items, ...aiSearchItems]),
        recentSourceDiversity,
      );
      researchWindows.fallback.items = applyEditorialDiversityPenalty(
        dedupeAndRankResearchItems([...researchWindows.fallback.items, ...aiSearchItems]),
        recentSourceDiversity,
      );
    } else {
      researchWindows.primary.items = applyEditorialDiversityPenalty(researchWindows.primary.items, recentSourceDiversity);
      researchWindows.fallback.items = applyEditorialDiversityPenalty(researchWindows.fallback.items, recentSourceDiversity);
    }
    if (!researchWindows.primary.items.length && !researchWindows.fallback.items.length) {
      activeRecentNewsWindowMinutes = researchWindows.fallback.minutes;
      await writeSkippedManifest('no_recent_window_news');
      console.log(`Nenhuma pauta com data confiável na janela recente (${formatRecentNewsWindowLabel()}) encontrada nas fontes monitoradas. Nada antigo será publicado.`);
      return;
    }

    let lastSkipReason = 'no_publishable_topic';
    const primaryUrls = new Set(researchWindows.primary.items.map((item) => normalizePublicUrl(item.link)).filter(Boolean));
    const fallbackOnlyItems = researchWindows.fallback.items.filter((item) => {
      const url = normalizePublicUrl(item.link);
      return url && !primaryUrls.has(url);
    });
    const windowsToTry = [];
    if (researchWindows.primary.items.length) windowsToTry.push({ ...researchWindows.primary, type: 'primary', excludedUrls: new Set() });
    if (researchWindows.fallback.minutes > researchWindows.primary.minutes && fallbackOnlyItems.length) {
      windowsToTry.push({
        ...researchWindows.fallback,
        type: 'fallback',
        items: fallbackOnlyItems,
        excludedUrls: new Set(),
      });
    } else if (!researchWindows.primary.items.length && researchWindows.fallback.items.length) {
      windowsToTry.push({ ...researchWindows.fallback, type: 'fallback', excludedUrls: new Set() });
    }

    for (const researchWindow of windowsToTry) {
      activeRecentNewsWindowMinutes = researchWindow.minutes;
      if (researchWindow.type === 'fallback') {
        console.log(`Fallback editorial acionado: tentando pautas das ${researchWindow.label} porque a janela curta nao gerou materia publicavel.`);
      }

      const result = await generatePostFromResearchItems(
        pool,
        researchWindow.items,
        internalLinks,
        recentTopics,
        usedSourceUrls,
        usedCoverImageKeys,
        researchWindow.excludedUrls,
      );
      if (result.status === 'published') return;
      lastSkipReason = result.reason || lastSkipReason;
    }

    console.log(`Nenhuma tentativa gerou materia publicavel sem duplicar ou usar capa fraca. Motivo final: ${lastSkipReason}`);
    await writeSkippedManifest(lastSkipReason);
  } catch (error) {
    if (!isOpenAiQuotaError(error)) throw error;
    console.warn(`OpenAI sem saldo/quota para gerar conteúdo agora. Automação marcada como pulada: ${error.message}`);
    await writeSkippedManifest('openai_quota_exhausted');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
