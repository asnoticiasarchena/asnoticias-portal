import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { filterCandidatesAlreadyCovered, summarizeDuplicateMatches } from "../_shared/duplicate-posts.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-official-monitor-secret, x-cron-secret",
};

const GITHUB_OWNER = Deno.env.get("ASNOTICIAS_GITHUB_OWNER") || Deno.env.get("FORMI_PORTAL_GITHUB_OWNER") || "asnoticiasarchena";
const GITHUB_REPO = Deno.env.get("ASNOTICIAS_GITHUB_REPO") || Deno.env.get("FORMI_PORTAL_GITHUB_REPO") || "asnoticias-portal";
const GITHUB_WORKFLOW = Deno.env.get("ASNOTICIAS_GITHUB_WORKFLOW") || Deno.env.get("FORMI_PORTAL_GITHUB_WORKFLOW") || "asnoticias-portal-editorial-hourly.yml";
const GITHUB_REF = Deno.env.get("ASNOTICIAS_GITHUB_REF") || Deno.env.get("FORMI_PORTAL_GITHUB_REF") || "main";
const MAX_ITEMS_PER_SOURCE = clampInteger(Deno.env.get("OFFICIAL_MONITOR_MAX_ITEMS_PER_SOURCE"), 1, 20, 8);
const MAX_DISPATCHES_PER_RUN = clampInteger(Deno.env.get("OFFICIAL_MONITOR_MAX_DISPATCHES_PER_RUN"), 1, 30, 12);
const FETCH_TIMEOUT_MS = clampInteger(Deno.env.get("OFFICIAL_MONITOR_FETCH_TIMEOUT_MS"), 3000, 30000, 12000);

type SourceKind = "rss" | "wp-json" | "html";

type OfficialSource = {
  id: string;
  name: string;
  url: string;
  kind: SourceKind;
  category: string;
  score: number;
  defaultTerritory?: string;
  tags: string[];
  requireRelevance?: boolean;
  requireDate?: boolean;
  relevancePattern?: RegExp;
  skipPattern?: RegExp;
};

type Candidate = {
  title: string;
  summary: string;
  category: string;
  source_name: string;
  source_url: string;
  source_published_at: string | null;
  territory: string;
  score: number;
  reason: string;
  tags: string[];
  generation_options: Record<string, unknown>;
};

type InsertedSuggestion = {
  id: string;
  title: string;
  source_url: string;
  territory: string;
  score?: number;
};

const TERRITORY_RULES = [
  { territory: "Archena", category: "archena", score: 98, pattern: /\barchena\b/i },
  { territory: "Abarán", category: "valle_de_ricote", score: 94, pattern: /\babar[aá]n\b/i },
  { territory: "Blanca", category: "valle_de_ricote", score: 94, pattern: /\bblanca\b/i },
  { territory: "Cieza", category: "valle_de_ricote", score: 94, pattern: /\bcieza\b/i },
  { territory: "Ricote", category: "valle_de_ricote", score: 94, pattern: /\bricote\b/i },
  { territory: "Ojós", category: "valle_de_ricote", score: 94, pattern: /\boj[oó]s\b/i },
  { territory: "Ulea", category: "valle_de_ricote", score: 94, pattern: /\bulea\b/i },
  { territory: "Villanueva del Río Segura", category: "valle_de_ricote", score: 94, pattern: /villanueva\s+del\s+r[ií]o\s+segura/i },
  { territory: "Ceutí", category: "murcia", score: 90, pattern: /\bceut[ií]\b/i },
  { territory: "Lorquí", category: "murcia", score: 90, pattern: /\blorqu[ií]\b/i },
  { territory: "Molina de Segura", category: "murcia", score: 90, pattern: /molina\s+de\s+segura/i },
  { territory: "Alguazas", category: "murcia", score: 90, pattern: /\balguazas\b/i },
  { territory: "Las Torres de Cotillas", category: "murcia", score: 90, pattern: /las\s+torres\s+de\s+cotillas/i },
  { territory: "Murcia ciudad", category: "murcia", score: 80, pattern: /murcia\s+ciudad|ayuntamiento\s+de\s+murcia|municipio\s+de\s+murcia/i },
  { territory: "Región de Murcia", category: "murcia", score: 78, pattern: /regi[oó]n\s+de\s+murcia|\bmurcia\b|\bcarm\b|112\s+regi[oó]n/i },
  { territory: "España", category: "noticias", score: 58, pattern: /\bespa[ñn]a\b|\bdgt\b|gobierno\s+de\s+espa[ñn]a|ministerio\s+de\s+sanidad/i },
  { territory: "Europa", category: "noticias", score: 52, pattern: /\beuropa\b|uni[oó]n\s+europea|bruselas|comisi[oó]n\s+europea/i },
];

const TERRITORY_RELEVANCE_PATTERN = /archena|abar[aá]n|blanca|cieza|ricote|oj[oó]s|ulea|villanueva\s+del\s+r[ií]o\s+segura|ceut[ií]|lorqu[ií]|molina\s+de\s+segura|alguazas|las\s+torres\s+de\s+cotillas|\bmurcia\b|regi[oó]n\s+de\s+murcia|vega\s+media|valle\s+de\s+ricote|r[ií]o\s+segura/i;
const HIGH_IMPACT_PATTERN = /alerta|aviso|emergencia|riesgo|incendio|terremoto|sismo|se[ií]smo|inundaci[oó]n|gota\s+fr[ií]a|dana|tormenta|lluvia|viento|calor|fr[ií]o|salud|sanidad|seguridad\s+(?:ciudadana|p[uú]blica|vial)|tr[aá]fico|carretera|corte|evacuaci[oó]n|rescate|detenid|operaci[oó]n\s+policial|protecci[oó]n\s+civil|fraude|phishing|smishing|ciberseguridad|retirada|salmonella|listeria|al[eé]rgeno|gluten|medicamento|producto\s+sanitario/i;
const MUNICIPAL_RELEVANCE_PATTERN = /noticia|actualidad|aviso|bando|comunicado|pleno|junta\s+de\s+gobierno|alcald|concejal|ayuntamiento|municipal|obra|calle|tr[aá]fico|corte|agua|luz|servicio|transporte|seguridad|polic[ií]a|guardia\s+civil|protecci[oó]n\s+civil|salud|centro\s+de\s+salud|colegio|instituto|educaci[oó]n|familias|juventud|mayores|deporte|club|campeonato|cultura|fiesta|feria|festival|teatro|concierto|turismo|comercio|empleo|empresa|ayuda|subvenci[oó]n|convocatoria|inscripci[oó]n|plazo|curso|taller|sede|licitaci[oó]n|contrato|presupuesto|impuesto|tasa|patrimonio|medio\s+ambiente|residuos|limpieza|parque|jard[ií]n/i;
const MUNICIPAL_SKIP_PATTERN = /^(inicio|contacto|agenda|sede|sede electr[oó]nica|transparencia|mapa|accesibilidad|aviso legal|pol[ií]tica de privacidad|cookies?|buscar|login|iniciar sesi[oó]n|participaci[oó]n ciudadana|perfil del contratante|tabl[oó]n de anuncios|directorio|tel[eé]fonos|municipio|ayuntamiento)$/i;

function municipalSource(
  id: string,
  name: string,
  url: string,
  kind: SourceKind,
  defaultTerritory: string,
  score = 92,
): OfficialSource {
  return {
    id,
    name,
    url,
    kind,
    category: "noticias",
    score,
    defaultTerritory,
    tags: ["official-source", "municipal", defaultTerritory],
    requireDate: true,
    requireRelevance: true,
    relevancePattern: MUNICIPAL_RELEVANCE_PATTERN,
    skipPattern: MUNICIPAL_SKIP_PATTERN,
  };
}

const SOURCES: OfficialSource[] = [
  municipalSource(
    "ayto-archena-web",
    "Ayuntamiento de Archena",
    "https://www.archena.es/",
    "html",
    "Archena",
    98,
  ),
  municipalSource(
    "ayto-archena-transparencia",
    "Sede de transparencia Ayuntamiento de Archena",
    "https://sede.archena.regiondemurcia.es/web/transparencia/QXl1bnRhbWllbnRvIGRlIEFyY2hlbmFAQEAxNQ==/30009",
    "html",
    "Archena",
    90,
  ),
  municipalSource(
    "ayto-ricote-feed",
    "Ayuntamiento de Ricote",
    "https://www.ricote.es/feed/",
    "rss",
    "Ricote",
  ),
  municipalSource(
    "ayto-villanueva-web",
    "Ayuntamiento de Villanueva del Río Segura",
    "https://www.villanuevadelsegura.es/",
    "html",
    "Villanueva del Río Segura",
  ),
  municipalSource(
    "ayto-ojos-web",
    "Ayuntamiento de Ojós",
    "https://www.ayuntamientodeojos.es/",
    "html",
    "Ojós",
  ),
  municipalSource(
    "ayto-ulea-web",
    "Ayuntamiento de Ulea",
    "http://www.ulea.es/",
    "html",
    "Ulea",
  ),
  municipalSource(
    "ayto-blanca-wp",
    "Ayuntamiento de Blanca",
    "https://www.blanca.es/wp-json/wp/v2/posts?per_page=8",
    "wp-json",
    "Blanca",
  ),
  municipalSource(
    "ayto-abaran-feed",
    "Ayuntamiento de Abarán",
    "https://abaran.es/feed/",
    "rss",
    "Abarán",
  ),
  municipalSource(
    "ayto-cieza-web",
    "Ayuntamiento de Cieza",
    "https://cieza.es/",
    "html",
    "Cieza",
  ),
  municipalSource(
    "ayto-ceuti-wp",
    "Ayuntamiento de Ceutí",
    "https://www.ceuti.es/wp-json/wp/v2/posts?per_page=8",
    "wp-json",
    "Ceutí",
  ),
  municipalSource(
    "ayto-alguazas-wp",
    "Ayuntamiento de Alguazas",
    "https://www.alguazas.es/wp-json/wp/v2/posts?per_page=8",
    "wp-json",
    "Alguazas",
  ),
  municipalSource(
    "ayto-lorqui-web",
    "Ayuntamiento de Lorquí",
    "https://www.lorqui.es/",
    "html",
    "Lorquí",
  ),
  municipalSource(
    "ayto-molina-web",
    "Ayuntamiento de Molina de Segura",
    "https://portal.molinadesegura.es/",
    "html",
    "Molina de Segura",
  ),
  municipalSource(
    "ayto-las-torres-web",
    "Ayuntamiento de Las Torres de Cotillas",
    "https://www.lastorresdecotillas.es/noticias",
    "html",
    "Las Torres de Cotillas",
  ),
  municipalSource(
    "ayto-murcia-web",
    "Ayuntamiento de Murcia",
    "https://www.murcia.es/",
    "html",
    "Murcia ciudad",
    86,
  ),
  {
    id: "aemet-murcia-alerts",
    name: "AEMET avisos Región de Murcia",
    url: "https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/rss/CAP_AFAC73_RSS.xml",
    kind: "rss",
    category: "sucesos",
    score: 99,
    defaultTerritory: "Región de Murcia",
    tags: ["official-source", "aemet", "weather-alert"],
    skipPattern: /no\s+hay\s+avisos|sin\s+avisos|no\s+existen\s+avisos/i,
  },
  {
    id: "ign-sismologia",
    name: "Instituto Geografico Nacional - sismologia",
    url: "https://www.ign.es/ign/RssTools/sismologia.xml",
    kind: "rss",
    category: "sucesos",
    score: 96,
    defaultTerritory: "Región de Murcia",
    tags: ["official-source", "ign", "earthquake-alert"],
    requireRelevance: true,
    relevancePattern: /murcia|\bmu\b|\.mu\b|beniel|archena|cieza|mula|lorca|bullas|cartagena|san\s+javier|mar\s+menor|vega\s+media|segura|alicante|torrevieja|albacete|granada|albor[aá]n/i,
  },
  {
    id: "boe",
    name: "BOE",
    url: "https://www.boe.es/rss/boe.php",
    kind: "rss",
    category: "politica",
    score: 82,
    defaultTerritory: "España",
    tags: ["official-source", "boe"],
    requireRelevance: true,
    relevancePattern: new RegExp(`${TERRITORY_RELEVANCE_PATTERN.source}|confederaci[oó]n\\s+hidrogr[aá]fica\\s+del\\s+segura|alerta|emergencia|salud|sanidad|tr[aá]fico|carretera|protecci[oó]n\\s+civil|sequ[ií]a|inundaci[oó]n|incendio|epidemi|riesgo`, "i"),
    skipPattern: /anuncio\s+de\s+(?:licitaci[oó]n|formalizaci[oó]n|adjudicaci[oó]n)|contrataci[oó]n|concurso\s+de\s+acceso|cuerpos\s+docentes|libre\s+designaci[oó]n|provisi[oó]n\s+de\s+puesto|nombramiento|cese|subasta|mesa\s+de\s+contrataci[oó]n|extrav[ií]o\s+de\s+t[ií]tulo|t[ií]tulo\s+universitario|facultad|universidad|confederaci[oó]n\s+hidrogr[aá]fica\s+del\s+(?:duero|guadalquivir|mi[ñn]o-sil|ebro|tajo|j[uú]car|cant[aá]brico|guadiana)/i,
  },
  {
    id: "dgt-revista-noticias",
    name: "DGT - Revista Trafico y Seguridad Vial",
    url: "https://revista.dgt.es/es/rss/noticias.xml",
    kind: "rss",
    category: "noticias",
    score: 84,
    defaultTerritory: "España",
    tags: ["official-source", "dgt", "traffic-alert"],
    requireRelevance: true,
    relevancePattern: new RegExp(`${TERRITORY_RELEVANCE_PATTERN.source}|dgt|tr[aá]fico|carretera|seguridad\\s+vial|siniestralidad|accidente|operaci[oó]n\\s+especial|desplazamientos|radar|permiso|itv`, "i"),
  },
  {
    id: "aesan-alertas-alimentarias",
    name: "AESAN alertas alimentarias",
    url: "https://www.aesan.gob.es/alertas/alertas-alimentarias",
    kind: "html",
    category: "salud",
    score: 94,
    defaultTerritory: "España",
    tags: ["official-source", "aesan", "food-alert", "health-alert"],
    requireDate: true,
    requireRelevance: true,
    relevancePattern: /alerta|advertencia|ampliaci[oó]n|salmonella|listeria|gluten|al[eé]rgeno|intolerancia|cuerpos\s+extra[ñn]os|retirada|riesgo|salud|complemento\s+alimenticio/i,
  },
  {
    id: "chs-home-noticias",
    name: "Confederacion Hidrografica del Segura",
    url: "https://www.chsegura.es/es/",
    kind: "html",
    category: "noticias",
    score: 90,
    defaultTerritory: "Región de Murcia",
    tags: ["official-source", "chs", "water", "rio-segura"],
    requireDate: true,
    requireRelevance: true,
    relevancePattern: new RegExp(`${TERRITORY_RELEVANCE_PATTERN.source}|segura|cuenca|sequ[ií]a|embalse|r[ií]o|rambla|inundaci[oó]n|avenida|cauce|agua|regantes`, "i"),
  },
  {
    id: "sanidad-rss",
    name: "Ministerio de Sanidad",
    url: "https://www.sanidad.gob.es/rss/cargar.do?eleccionRss=1",
    kind: "html",
    category: "salud",
    score: 86,
    defaultTerritory: "España",
    tags: ["official-source", "sanidad", "health-alert"],
    requireDate: true,
    requireRelevance: true,
    relevancePattern: /alerta|emergencia|salud|sanidad|hospital|vacuna|virus|epidemi|vigilancia|medicamento|enfermedad|transplante|trasplante|mosquito|calor|riesgo/i,
  },
];

function clampInteger(value: unknown, min: number, max: number, fallback: number) {
  const parsed = Number.parseInt(String(value || ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isAuthorized(req: Request) {
  const authHeader = req.headers.get("Authorization") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (serviceKey && authHeader === `Bearer ${serviceKey}`) return true;

  const monitorSecret = Deno.env.get("OFFICIAL_MONITOR_SECRET") || "";
  const cronSecret = Deno.env.get("SCHEDULED_POSTS_CRON_SECRET") || "";
  const urlSecret = new URL(req.url).searchParams.get("secret") || "";
  return Boolean(
    (monitorSecret && (req.headers.get("x-official-monitor-secret") === monitorSecret || urlSecret === monitorSecret)) ||
    (cronSecret && req.headers.get("x-cron-secret") === cronSecret)
  );
}

function decodeEntities(value: unknown) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&(aacute|eacute|iacute|oacute|uacute|ntilde|uuml);/gi, (_, name) => {
      const letters: Record<string, string> = { aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü" };
      const letter = letters[name.toLowerCase()];
      return name[0] === name[0].toUpperCase() ? letter.toUpperCase() : letter;
    })
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16) || 32));
}

function stripHtml(value: unknown) {
  return decodeEntities(value)
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>|<\/div>|<\/li>|<\/tr>|<\/h\d>/gi, " ")
    .replace(/<[^>]+>/g, " ");
}

function cleanText(value: unknown, limit = 240) {
  const text = stripHtml(value)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 3)).trimEnd()}...`;
}

function absoluteUrl(value: unknown, baseUrl: string) {
  const raw = decodeEntities(value).trim();
  if (!raw) return "";
  try {
    const url = new URL(raw, baseUrl);
    url.hash = "";
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(utm_|fbclid|gclid|mc_cid|mc_eid|igshid)$/i.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return "";
  }
}

function xmlTag(block: string, tag: string) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = block.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i"));
  return match ? decodeEntities(match[1]) : "";
}

function xmlLink(block: string, baseUrl: string) {
  const textLink = xmlTag(block, "link");
  if (textLink) return absoluteUrl(textLink, baseUrl);
  const atomLink = block.match(/<link\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/i);
  return atomLink ? absoluteUrl(atomLink[1], baseUrl) : "";
}

function parseDate(value: unknown) {
  const date = new Date(String(value || ""));
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function isFresh(value: string | null) {
  if (!value) return false;
  const time = new Date(value).getTime();
  if (!Number.isFinite(time) || time > Date.now() + 6 * 60 * 60 * 1000) return false;
  const format = new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
  return format.format(time) === format.format(Date.now());
}

function inferTerritory(text: string, fallback = "") {
  const rule = TERRITORY_RULES.find((entry) => entry.pattern.test(text));
  if (rule) return rule;
  if (fallback) {
    const fallbackRule = TERRITORY_RULES.find((entry) => entry.territory === fallback);
    if (fallbackRule) return fallbackRule;
  }
  return null;
}

function categoryFor(source: OfficialSource, text: string, territoryCategory: string) {
  if (/incibe|ciberseguridad|phishing|smishing|malware|ransomware|vulnerabilidad|cve|0day|zero-day|datos personales/i.test(text)) return "tecnologia";
  if (/salud|sanidad|hospital|aemps|aesan|farmacia|epidemi|virus|vacuna/i.test(text)) return "salud";
  if (/colegio|instituto|universidad|educaci[oó]n|alumno|docente/i.test(text)) return "educacion";
  if (/carretera|tr[aá]fico|dgt|transporte|autob[uú]s|tren/i.test(text)) return "noticias";
  if (/ayuda|subvenci[oó]n|empleo|empresa|comercio|licitaci[oó]n/i.test(text)) return "comercio";
  if (/pleno|gobierno|consejer|ministerio|boe|borm|orden|decreto|ley|resoluci[oó]n/i.test(text)) return "politica";
  return source.category || territoryCategory || "noticias";
}

async function fetchWithTimeout(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/rss+xml, application/atom+xml, application/json, application/xml, text/xml, text/html, */*",
        "User-Agent": "Mozilla/5.0 (compatible; ASNoticiasOfficialMonitor/1.0; +https://asnoticias.es/)",
      },
    });
    const buffer = await response.arrayBuffer();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentType = response.headers.get("content-type") || "";
    const charset = contentType.match(/charset=([^;\s]+)/i)?.[1]?.trim().toLowerCase() || "utf-8";
    try {
      return new TextDecoder(charset).decode(buffer);
    } catch {
      return new TextDecoder("utf-8").decode(buffer);
    }
  } finally {
    clearTimeout(timer);
  }
}

function parseSpanishDateFromText(value: string) {
  const match = value.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const [, day, month, year, hour, minute, second = "00"] = match;
  const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T${hour.padStart(2, "0")}:${minute}:${second.padStart(2, "0")}+02:00`;
  return parseDate(iso);
}

const SPANISH_MONTHS: Record<string, string> = {
  enero: "01",
  febrero: "02",
  marzo: "03",
  abril: "04",
  mayo: "05",
  junio: "06",
  julio: "07",
  agosto: "08",
  septiembre: "09",
  setiembre: "09",
  octubre: "10",
  noviembre: "11",
  diciembre: "12",
};

function normalizeSpanishMonth(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function parseSpanishLongDateFromText(value: string) {
  const text = cleanText(value, 1200);
  const numeric = text.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:\s*[-–]?\s*(\d{1,2}):(\d{2}))?/);
  if (numeric) {
    const [, day, month, year, hour = "12", minute = "00"] = numeric;
    return parseDate(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T${hour.padStart(2, "0")}:${minute}:00+02:00`);
  }

  const longDate = text.match(/\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+de\s+(\d{4})/i);
  if (longDate) {
    const [, day, monthName, year] = longDate;
    const month = SPANISH_MONTHS[normalizeSpanishMonth(monthName)];
    if (month) return parseDate(`${year}-${month}-${day.padStart(2, "0")}T12:00:00+02:00`);
  }

  const chsDate = text.match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+(\d{1,2})\s+(\d{4})/i);
  if (chsDate) {
    const [, monthName, day, year] = chsDate;
    const month = SPANISH_MONTHS[normalizeSpanishMonth(monthName)];
    if (month) return parseDate(`${year}-${month}-${day.padStart(2, "0")}T12:00:00+02:00`);
  }

  return null;
}

function parseRssItems(xml: string, source: OfficialSource) {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  return blocks.map((block) => {
    const title = cleanText(xmlTag(block, "title"), 180);
    const description = cleanText(
      xmlTag(block, "description") || xmlTag(block, "summary") || xmlTag(block, "content:encoded"),
      700,
    );
    const sourceUrl = xmlLink(block, source.url) || absoluteUrl(xmlTag(block, "guid"), source.url);
    const publishedAt = parseDate(xmlTag(block, "pubDate") || xmlTag(block, "updated") || xmlTag(block, "published") || xmlTag(block, "dc:date")) ||
      parseSpanishDateFromText(`${title} ${description}`) ||
      parseSpanishLongDateFromText(`${title} ${description}`);
    return { title, summary: description, sourceUrl, publishedAt };
  });
}

function parseWordPressItems(text: string, source: OfficialSource) {
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) return [];
  return parsed.map((item) => {
    const title = cleanText(item?.title?.rendered || item?.title || "", 180);
    const summary = cleanText(item?.excerpt?.rendered || item?.content?.rendered || "", 700);
    const sourceUrl = absoluteUrl(item?.link || "", source.url);
    const publishedAt = parseDate(item?.date_gmt ? `${item.date_gmt}Z` : item?.date);
    return { title, summary, sourceUrl, publishedAt };
  });
}

function parseHtmlItems(text: string, source: OfficialSource) {
  const items: Array<{ title: string; summary: string; sourceUrl: string; publishedAt: string | null }> = [];
  const seen = new Set<string>();
  const anchorPattern = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of text.matchAll(anchorPattern)) {
    const sourceUrl = absoluteUrl(match[1], source.url);
    if (!sourceUrl || seen.has(sourceUrl.toLowerCase())) continue;
    seen.add(sourceUrl.toLowerCase());

    const title = cleanText(match[2], 180);
    if (title.length < 18) continue;
    if (/^(leer m[aá]s|ver m[aá]s|m[aá]s|inicio|contacto|rss|agenda|sede|mapa|accesibilidad|pol[ií]tica|aviso legal|buscar)$/i.test(title)) continue;

    const index = match.index || 0;
    const context = text.slice(Math.max(0, index - 900), Math.min(text.length, index + match[0].length + 900));
    const summary = cleanText(context, 700);
    const publishedAt = parseDate(context.match(/datetime\s*=\s*["']([^"']+)["']/i)?.[1] || "") ||
      parseSpanishDateFromText(summary) ||
      parseSpanishLongDateFromText(summary);

    items.push({ title, summary, sourceUrl, publishedAt });
    if (items.length >= MAX_ITEMS_PER_SOURCE * 3) break;
  }

  return items;
}

function itemIsRelevant(source: OfficialSource, item: { title: string; summary: string; sourceUrl: string }) {
  const text = `${item.title} ${item.summary} ${item.sourceUrl}`;
  if (!source.requireRelevance) return true;
  if (source.relevancePattern) return source.relevancePattern.test(text);
  return TERRITORY_RELEVANCE_PATTERN.test(text) || HIGH_IMPACT_PATTERN.test(text);
}

function titleCasePlace(value: string) {
  return value
    .replace(/\.MU\b/gi, "")
    .toLowerCase()
    .split(/\s+/)
    .map((part) => part.length <= 2 ? part.toUpperCase() : `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ")
    .trim();
}

function refineTitle(source: OfficialSource, title: string, summary: string) {
  if (source.id !== "ign-sismologia") return title;
  const match = summary.match(/terremoto\s+de\s+magnitud\s+([\d.,]+)\s+en\s+(.+?)\s+en\s+la\s+fecha/i);
  if (!match) return title;
  return cleanText(`Terremoto de magnitud ${match[1].replace(",", ".")} en ${titleCasePlace(match[2])}`, 180);
}

async function fetchSource(source: OfficialSource): Promise<Candidate[]> {
  const body = await fetchWithTimeout(source.url);
  const parsed = source.kind === "wp-json"
    ? parseWordPressItems(body, source)
    : source.kind === "html"
      ? parseHtmlItems(body, source)
      : parseRssItems(body, source);
  const seen = new Set<string>();
  const candidates: Candidate[] = [];

  for (const item of parsed) {
    if (!item.title || !item.sourceUrl || seen.has(item.sourceUrl.toLowerCase())) continue;
    seen.add(item.sourceUrl.toLowerCase());
    if (source.requireDate && !item.publishedAt) continue;
    if (!isFresh(item.publishedAt)) continue;
    if (source.skipPattern?.test(source.tags.includes("municipal") ? item.title : `${item.title} ${item.summary}`)) continue;
    if (!itemIsRelevant(source, item)) continue;

    const title = refineTitle(source, item.title, item.summary);
    const combined = `${title} ${item.summary} ${source.name}`;
    const territory = inferTerritory(combined, source.defaultTerritory || "");
    if (!territory) continue;

    const category = categoryFor(source, combined, territory.category);
    const score = Math.min(100, Math.max(source.score, territory.score));
    candidates.push({
      title,
      summary: item.summary || item.title,
      category,
      source_name: source.name,
      source_url: item.sourceUrl,
      source_published_at: item.publishedAt,
      territory: territory.territory,
      score,
      reason: `Actualizacion detectada en fuente oficial monitorizada: ${source.name}.`,
      tags: Array.from(new Set(["official-source", source.id, territory.territory, ...source.tags])),
      generation_options: {
        source: "official_monitor",
        sourceId: source.id,
        sourceName: source.name,
        sourceKind: source.kind,
        trigger: "official_source_update",
        distributionMode: "silent_first_pass",
        distributionAudit: "pending",
      },
    });
    if (candidates.length >= MAX_ITEMS_PER_SOURCE) break;
  }

  return candidates;
}

async function dispatchWorkflow(suggestionId: string) {
  const dispatchToken = Deno.env.get("GITHUB_ACTIONS_DISPATCH_TOKEN") || "";
  if (!dispatchToken) throw new Error("GITHUB_ACTIONS_DISPATCH_TOKEN nao configurado");

  const response = await fetch(
    `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/actions/workflows/${GITHUB_WORKFLOW}/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${dispatchToken}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "AS-Noticias-Official-Monitor",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        ref: GITHUB_REF,
        inputs: {
          suggestion_id: suggestionId,
        },
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`GitHub dispatch ${response.status}: ${await response.text()}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    if (!isAuthorized(req)) return json({ success: false, error: "Nao autorizado" }, 401);

    const sourceResults: Array<{ id: string; fetched: number; error?: string }> = [];
    const candidates: Candidate[] = [];
    for (const source of SOURCES) {
      try {
        const sourceCandidates = await fetchSource(source);
        console.log('official_source_checked', source.id, sourceCandidates.length);
        sourceResults.push({ id: source.id, fetched: sourceCandidates.length });
        candidates.push(...sourceCandidates);
      } catch (error) {
        console.error("official source monitor fetch error", source.id, error);
        sourceResults.push({ id: source.id, fetched: 0, error: String(error instanceof Error ? error.message : error) });
      }
    }

    const unique = new Map<string, Candidate>();
    for (const candidate of candidates) {
      unique.set(candidate.source_url.toLowerCase(), candidate);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { actionable, duplicates: existingPostDuplicates } = await filterCandidatesAlreadyCovered(supabase, Array.from(unique.values()));

    const dryRun = new URL(req.url).searchParams.get("dry_run") === "1";
    if (dryRun) {
      return json({
        success: true,
        dryRun: true,
        checkedSources: SOURCES.length,
        sourceResults,
        discoveredCandidates: unique.size,
        candidates: actionable.length,
        skippedExistingPosts: existingPostDuplicates.length,
        existingPostDuplicates: summarizeDuplicateMatches(existingPostDuplicates),
        sample: actionable.slice(0, 12).map((candidate) => ({
          title: candidate.title,
          source_name: candidate.source_name,
          territory: candidate.territory,
          source_published_at: candidate.source_published_at,
        })),
      });
    }

    const inserted: InsertedSuggestion[] = [];
    let duplicateCount = 0;
    for (const candidate of actionable) {
      const { data, error } = await supabase
        .from("editorial_suggestions")
        .insert(candidate)
        .select("id, title, source_url, territory, score")
        .single();

      if (error) {
        if (error.code === "23505") {
          duplicateCount += 1;
          continue;
        }
        throw error;
      }
      if (data?.id) inserted.push(data as InsertedSuggestion);
    }

    const dispatchTargets = [...inserted]
      .sort((a, b) => Number(b.score || 0) - Number(a.score || 0))
      .slice(0, MAX_DISPATCHES_PER_RUN);
    const dispatched: InsertedSuggestion[] = [];
    for (const suggestion of dispatchTargets) {
      await dispatchWorkflow(suggestion.id);
      dispatched.push(suggestion);
    }

    return json({
      success: true,
      checkedSources: SOURCES.length,
      sourceResults,
      discoveredCandidates: unique.size,
      candidates: actionable.length,
      skippedExistingPosts: existingPostDuplicates.length,
      existingPostDuplicates: summarizeDuplicateMatches(existingPostDuplicates),
      inserted: inserted.length,
      duplicates: duplicateCount,
      dispatched: dispatched.length,
      workflow: GITHUB_WORKFLOW,
      ref: GITHUB_REF,
    }, inserted.length ? 202 : 200);
  } catch (error) {
    console.error("monitor-official-sources error", error);
    return json({ success: false, error: "Falha ao monitorar fontes oficiais" }, 500);
  }
});
