import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { filterCandidatesAlreadyCovered, summarizeDuplicateMatches } from "../_shared/duplicate-posts.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-google-alert-secret",
};

const GITHUB_OWNER = Deno.env.get("ASNOTICIAS_GITHUB_OWNER") || Deno.env.get("FORMI_PORTAL_GITHUB_OWNER") || "asnoticiasarchena";
const GITHUB_REPO = Deno.env.get("ASNOTICIAS_GITHUB_REPO") || Deno.env.get("FORMI_PORTAL_GITHUB_REPO") || "asnoticias-portal";
const GITHUB_WORKFLOW = Deno.env.get("ASNOTICIAS_GITHUB_WORKFLOW") || Deno.env.get("FORMI_PORTAL_GITHUB_WORKFLOW") || "asnoticias-portal-editorial-hourly.yml";
const GITHUB_REF = Deno.env.get("ASNOTICIAS_GITHUB_REF") || Deno.env.get("FORMI_PORTAL_GITHUB_REF") || "main";
const DEFAULT_ALERT_SCORE = clampInteger(Deno.env.get("GOOGLE_ALERT_DEFAULT_SCORE"), 35, 100, 88);
const MIN_ALERT_QUALIFICATION_SCORE = clampInteger(Deno.env.get("GOOGLE_ALERT_MIN_QUALIFICATION_SCORE"), 0, 100, 50);
const FORWARD_CONFIRMATION_TO = Deno.env.get("GOOGLE_ALERT_FORWARD_CONFIRMATION_TO") || "";
const AUTO_CONFIRM_SUBSCRIPTIONS = (Deno.env.get("GOOGLE_ALERT_AUTO_CONFIRM_SUBSCRIPTIONS") || "true").toLowerCase() !== "false";
const DEFAULT_CONFIRMATION_DOMAINS = [
  "aemet.es",
  "aesan.gob.es",
  "aemps.gob.es",
  "boe.es",
  "borm.es",
  "carm.es",
  "chsegura.es",
  "dgt.es",
  "guardiacivil.es",
  "ign.es",
  "incibe.es",
  "interior.gob.es",
  "murciasalud.es",
  "policia.es",
  "proteccioncivil.org",
  "revista.dgt.es",
  "sanidad.gob.es",
];
const CONFIRMATION_ALLOWED_DOMAINS = (Deno.env.get("GOOGLE_ALERT_CONFIRMATION_ALLOWED_DOMAINS") || DEFAULT_CONFIRMATION_DOMAINS.join(","))
  .split(",")
  .map((item) => item.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").toLowerCase())
  .filter(Boolean);
const SILENT_PUBLICATION_CHANNELS = {
  push: false,
  email: false,
  whatsapp_channel: false,
  instagram_story: false,
  instagram_feed: false,
  x_twitter: false,
  youtube: false,
  tiktok: false,
  linkedin: false,
  threads: false,
  facebook: false,
};

type EmailSourceProfile = {
  source: string;
  label: string;
  reason: string;
  tags: string[];
};

type AlertItem = {
  title: string;
  summary: string;
  sourceUrl: string;
  sourceName: string;
  sourcePublishedAt: string | null;
  territory: string;
  category: string;
  score: number;
  tags: string[];
};

type InsertedSuggestion = {
  id: string;
  title: string;
  source_url: string;
  territory: string;
  category?: string;
  score?: number;
  source_published_at?: string | null;
};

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

function cleanText(value: unknown, limit = 240) {
  const text = String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 3)).trimEnd()}...`;
}

function normalizeText(value: unknown) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function decodeHtmlEntities(value: unknown) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16) || 32));
}

function stripHtml(value: unknown) {
  return decodeHtmlEntities(value)
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>|<\/div>|<\/li>|<\/tr>/gi, " ")
    .replace(/<[^>]+>/g, " ");
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function parseJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function base64UrlDecode(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  return atob(padded);
}

async function readPayload(req: Request) {
  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return await req.json().catch(() => ({}));
  }
  if (contentType.includes("multipart/form-data") || contentType.includes("application/x-www-form-urlencoded")) {
    const form = await req.formData();
    const body: Record<string, unknown> = {};
    for (const [key, value] of form.entries()) {
      if (typeof value === "string") body[key] = value;
    }
    return body;
  }
  const text = await req.text();
  return parseJsonObject(text) || { text };
}

function unwrapPubSubPayload(payload: Record<string, unknown>) {
  const message = parseJsonObject(payload.message);
  const data = typeof message.data === "string" ? message.data : "";
  if (!data) return payload;
  const decoded = base64UrlDecode(data);
  const parsed = parseJsonObject(decoded);
  return Object.keys(parsed).length ? parsed : { ...payload, text: decoded };
}

function isAuthorized(req: Request) {
  const authHeader = req.headers.get("Authorization") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (serviceKey && authHeader === `Bearer ${serviceKey}`) return true;

  const expectedSecret = Deno.env.get("GOOGLE_ALERT_INGEST_SECRET") || "";
  const providedSecret = req.headers.get("x-google-alert-secret") || "";
  const urlSecret = new URL(req.url).searchParams.get("secret") || "";
  return Boolean(expectedSecret && (providedSecret === expectedSecret || urlSecret === expectedSecret));
}

function normalizeUrl(raw: unknown): string {
  let value = decodeHtmlEntities(raw).trim();
  value = value.replace(/[)\].,;'"<>]+$/g, "");
  if (!/^https?:\/\//i.test(value)) return "";

  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();
    if (host.endsWith("google.com") || host.endsWith("google.es") || host === "news.google.com") {
      for (const key of ["url", "q", "u"]) {
        const redirected = url.searchParams.get(key);
        if (redirected && /^https?:\/\//i.test(redirected)) return normalizeUrl(redirected);
      }
    }
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(utm_|fbclid|gclid|mc_cid|mc_eid|igshid|ref)$/i.test(key)) url.searchParams.delete(key);
    }
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

function hostnameLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

function isUsableSourceUrl(url: string) {
  if (!url) return false;
  const host = hostnameLabel(url).toLowerCase();
  if (!host) return false;
  if (/(^|\.)google\./i.test(host)) return false;
  if (["schema.org", "www.schema.org", "w3.org", "www.w3.org", "ogp.me", "purl.org", "xmlns.com"].includes(host)) return false;
  if (["accounts.youtube.com", "myaccount.google.com", "support.google.com"].includes(host)) return false;
  if (/mail\.google\.com|googleusercontent\.com|gstatic\.com|doubleclick\.net/i.test(host)) return false;
  try {
    const parsed = new URL(url);
    if (/\.(?:avif|gif|jpe?g|png|svg|webp)(?:$|[?#])/i.test(parsed.pathname)) return false;
  } catch {
    return false;
  }
  return true;
}

function extractUrlsFromText(value: unknown) {
  const text = decodeHtmlEntities(value);
  const matches = text.match(/https?:\/\/[^\s<>"']+/gi) || [];
  return matches.map(normalizeUrl).filter(isUsableSourceUrl);
}

function extractAnchorItems(html: unknown) {
  const source = String(html || "");
  const items: Array<{ title: string; summary: string; sourceUrl: string; sourceName: string }> = [];
  const anchorPattern = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of source.matchAll(anchorPattern)) {
    const sourceUrl = normalizeUrl(match[1]);
    if (!isUsableSourceUrl(sourceUrl)) continue;
    const title = cleanText(stripHtml(match[2]), 180);
    if (title.length < 8) continue;
    if (/^(ver|manage|unsubscribe|cancelar|recibir|configurar|view|read more)\b/i.test(title)) continue;
    items.push({
      title,
      summary: "",
      sourceUrl,
      sourceName: hostnameLabel(sourceUrl),
    });
  }
  return items;
}

function extractAnchorLinks(html: unknown) {
  const source = String(html || "");
  const links: Array<{ href: string; label: string }> = [];
  const anchorPattern = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of source.matchAll(anchorPattern)) {
    const href = normalizeUrl(match[1]);
    if (!href) continue;
    links.push({
      href,
      label: cleanText(stripHtml(match[2]), 220),
    });
  }
  return links;
}

function payloadArray(value: unknown): unknown[] {
  return parseJsonArray(value);
}

function subjectWithoutGooglePrefix(subject: string) {
  return cleanText(
    subject
      .replace(/^\s*(google\s+alert|alerta\s+de\s+google)\s*[-:]\s*/i, "")
      .replace(/^\s*\[[^\]]+\]\s*/, ""),
    180,
  );
}

function extractMessageId(payload: Record<string, unknown>) {
  const direct = cleanText(payload.messageId || payload.message_id || payload.emailMessageId || payload["Message-ID"], 180);
  if (direct) return direct;
  const headers = String(payload.headers || payload.Headers || "");
  const match = headers.match(/^message-id:\s*(.+)$/im);
  return cleanText(match?.[1] || "", 180);
}

function payloadHeader(payload: Record<string, unknown>, name: string) {
  const direct = cleanText(payload[name] || payload[name.toLowerCase()] || "", 500);
  if (direct) return direct;
  const headers = String(payload.headers || payload.Headers || "");
  const match = headers.match(new RegExp(`^${name}:\\s*(.+)$`, "im"));
  return cleanText(match?.[1] || "", 500);
}

function inferEmailSourceProfile(payload: Record<string, unknown>): EmailSourceProfile {
  const from = payloadHeader(payload, "from");
  const subject = cleanText(payload.subject || payload.Subject || "", 240);
  const text = `${from} ${subject} ${payload.to || payload.To || ""}`.toLowerCase();

  if (/googlealerts-noreply@google\.com|google alert|alerta de google/.test(text)) {
    return {
      source: "google_alert_email",
      label: "Google Alerts",
      reason: "Pauta recebida por email do Google Alerts.",
      tags: ["google-alert", "email-alert"],
    };
  }

  if (/aemet|meteoalerta|agencia estatal de meteorolog/i.test(text)) {
    return {
      source: "official_email_aemet",
      label: "AEMET",
      reason: "Pauta recebida por email ou alerta oficial da AEMET.",
      tags: ["official-source", "weather-alert", "aemet"],
    };
  }

  if (/ign\.es|instituto geogr[aá]fico nacional|terremoto|sismolog/i.test(text)) {
    return {
      source: "official_email_ign",
      label: "Instituto Geografico Nacional",
      reason: "Pauta recebida por email ou alerta oficial do Instituto Geografico Nacional.",
      tags: ["official-source", "earthquake-alert", "ign"],
    };
  }

  if (/112|emergencias|protecci[oó]n civil|carm|regiondemurcia|regi[oó]n de murcia/i.test(text)) {
    return {
      source: "official_email_emergency",
      label: "Canal oficial de emergencias",
      reason: "Pauta recebida por email de canal oficial de emergencias ou governo.",
      tags: ["official-source", "emergency-alert"],
    };
  }

  if (/policia|guardia civil|interior\.gob|dgt\.es|boe\.es|borm\.es|ayuntamiento|sede/i.test(text)) {
    return {
      source: "official_email_institutional",
      label: "Canal oficial institucional",
      reason: "Pauta recebida por email de canal oficial institucional.",
      tags: ["official-source", "institutional-alert"],
    };
  }

  return {
    source: "email_alert",
    label: "Email alert",
    reason: "Pauta recebida por email monitorado pelo AS Noticias.",
    tags: ["email-alert"],
  };
}

function inferPublishedAt(payload: Record<string, unknown>, item: Record<string, unknown>) {
  const value = item.publishedAt || item.published_at || item.date || item.pubDate || item.updatedAt || item.updated_at;
  const date = new Date(String(value || ""));
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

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
  { territory: "Murcia ciudad", category: "murcia", score: 78, pattern: /murcia\s+ciudad|ayuntamiento\s+de\s+murcia|municipio\s+de\s+murcia/i },
  { territory: "Región de Murcia", category: "murcia", score: 72, pattern: /regi[oó]n\s+de\s+murcia|\bcarm\b|112\s+regi[oó]n/i },
  { territory: "España", category: "noticias", score: 58, pattern: /\bespa[ñn]a\b|\bmadrid\b|\bboe\b|gobierno\s+de\s+espa[ñn]a/i },
  { territory: "Europa", category: "noticias", score: 52, pattern: /\beuropa\b|uni[oó]n\s+europea|bruselas|comisi[oó]n\s+europea/i },
];

function inferTerritory(value: unknown) {
  const text = cleanText(value, 4000);
  const exact = TERRITORY_RULES.find((rule) => rule.territory.toLowerCase() === text.toLowerCase());
  if (exact) return exact;
  return TERRITORY_RULES.find((rule) => rule.pattern.test(text)) || null;
}

function normalizeScoreText(value: unknown) {
  return cleanText(value, 5000)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function isOfficialSourceUrl(url: string, sourceName = "") {
  const host = hostnameLabel(url).toLowerCase();
  const text = `${host} ${sourceName}`.toLowerCase();
  return /\.(gob|gov)\.|\.gob\.es$|\.es$/.test(host) &&
    /(aemet|aesan|aemps|boe|borm|carm|chsegura|dgt|guardiacivil|ign|incibe|interior|murciasalud|policia|proteccioncivil|ayuntamiento|sede|ministerio|sanidad)/i.test(text);
}

function isTrustedLocalOrRegionalSource(host: string, sourceName = "") {
  return /(murcia\.com|la verdad|laverdad|laopiniondemurcia|la opini[oó]n de murcia|ondacero|onda cero|orm\.es|onda regional|cope|cadena ser|europa press|efe|murcia plaza|murciaplaza|murciaeconomia|murcia econom[ií]a|murciadiario|murcia diario|murciaactualidad|murcia actualidad|ciezaenlared|cieza en la red|abarandiaadia|abar[aá]n d[ií]a a d[ií]a|infomolina|info molina|radioabaran|radio abar[aá]n)/i.test(`${host} ${sourceName}`);
}

function hasConcreteLocalEditorialSignal(value: string) {
  return /(guardia civil|polic[ií]a|seguridad ciudadana|patrulla|patrullas|vigilancia|videovigilancia|c[aá]maras|descontento vecinal|muerte|fallece|fallecid[oa]|accidente|incendio|112|coronaci[oó]n|coronad[ao]|virgen|procesi[oó]n|centenario|teatro|cervantes|concierto|festival|programaci[oó]n cultural|pol[ií]gono|planta|industrial|industriales|residuos|restos industriales|econom[ií]a circular|inversi[oó]n|empresa|empleo|sostenibilidad|ciudades [aá]rboles|arbolado|bosque urbano|reuni[oó]n europea|congreso|jornada|encuentro)/i.test(value);
}

function isRoutineWeatherNonAlert(value: string) {
  const severeWeather = /(aviso|alerta|riesgo|emergencia|112|proteccion civil|dana|temporal|gota fria|inundacion|lluvia intensa|tormenta fuerte|granizo|nevada|ola de calor|temperaturas extremas|aviso amarillo|aviso naranja|aviso rojo|nivel amarillo|nivel naranja|nivel rojo)/i.test(value);
  if (severeWeather) return false;
  return /(prevision meteorologica|observacion meteorologica|observacion - agencia estatal de meteorologia|ultimosdatos|eltiempo\/observacion|datos=det|resumen-[a-z]+-\d+\.xls|cielos con intervalos|nubes bajas|nuboso|temperaturas maximas|temperaturas minimas|maximas en descenso|minimas en ascenso)/i.test(value);
}

function scoreAlertCandidate(input: {
  title: string;
  summary: string;
  sourceUrl: string;
  sourceName: string;
  territoryRule: typeof TERRITORY_RULES[number];
  context: string;
}) {
  const combined = normalizeScoreText(`${input.title} ${input.summary} ${input.sourceName} ${input.sourceUrl}`);
  const context = normalizeScoreText(input.context);
  const host = hostnameLabel(input.sourceUrl).toLowerCase();
  const fullText = `${combined} ${context}`;
  let score = Math.max(0, input.territoryRule.score - 36);

  if (isOfficialSourceUrl(input.sourceUrl, input.sourceName)) score += 14;
  if (/(112|aemet|ign|dgt|policia|guardia civil|proteccion civil|murciasalud|sanidad|aesan|aemps)/i.test(fullText)) score += 16;
  if (/(ultima hora|urgente|alerta|aviso|emergencia|incendio|accidente|rescate|evacuacion|desaparecid|corte de trafico|carretera cortada|riesgo|temporal|dana|terremoto|brote|retirada alimentaria)/i.test(combined)) score += 24;
  if (/(ayuntamiento|municipal|pleno|obra|servicio publico|trafico|transporte|salud|sanidad|hospital|deporte|club|campeonato|fiesta|feria|cultura|agenda|evento|concierto|cine|cartelera|educacion|colegio|instituto|comercio|empleo|turismo|ayuda|subvencion|convocatoria|presupuesto|inversion|policia|guardia civil|112)/i.test(combined)) score += 14;
  if (/(afecta|vecinos|familias|usuarios|alumnos|pacientes|conductores|servicio esencial|seguridad|salud publica|vivienda|empleo|plazo|inscripcion|abre|cierra|arranca|comienza|suspende|cancela)/i.test(combined)) score += 8;
  const trustedLocalSource = isTrustedLocalOrRegionalSource(host, input.sourceName);
  const concreteLocalSignal = hasConcreteLocalEditorialSignal(combined);
  if (trustedLocalSource) score += 6;
  if (concreteLocalSignal) score += 10;

  if (/^(alerta do google|alerta de google|google alert)/i.test(input.title) && input.summary.length < 120) score -= 14;
  if (input.title.length < 24 && input.summary.length < 80) score -= 10;
  if (/(opinion|columna|podcast|newsletter|publicidad|cookie|login|subscribe|galeria|fotos|horoscopo|sorteo|promocion)/i.test(combined)) score -= 28;
  if (["España", "Europa"].includes(input.territoryRule.territory) && !/(urgente|alerta|emergencia|salud|seguridad|dgt|boe|aemet|sanidad|gobierno|union europea)/i.test(combined)) score -= 12;
  if (isRoutineWeatherNonAlert(fullText)) score = Math.min(score, 45);
  if (!["España", "Europa", "Región de Murcia", "Murcia ciudad"].includes(input.territoryRule.territory) && trustedLocalSource && concreteLocalSignal) {
    score = Math.max(score, MIN_ALERT_QUALIFICATION_SCORE + 1);
  }

  const explicitDefault = Number.isFinite(DEFAULT_ALERT_SCORE) ? DEFAULT_ALERT_SCORE : 65;
  if (!combined.trim()) score = explicitDefault;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function extractExplicitItems(payload: Record<string, unknown>) {
  const rawItems = [
    ...payloadArray(payload.items),
    ...payloadArray(payload.alerts),
    ...payloadArray(payload.entries),
  ];
  return rawItems.flatMap((raw) => {
    const item = parseJsonObject(raw);
    const sourceUrl = normalizeUrl(item.source_url || item.sourceUrl || item.url || item.link || item.href);
    if (!isUsableSourceUrl(sourceUrl)) return [];
    return [{
      title: cleanText(item.title || item.headline || item.name, 180),
      summary: cleanText(item.summary || item.snippet || item.description, 500),
      sourceUrl,
      sourceName: cleanText(item.source_name || item.sourceName || item.publisher || hostnameLabel(sourceUrl), 120),
      raw: item,
    }];
  });
}

function buildAlertItems(payload: Record<string, unknown>) {
  const subject = cleanText(payload.subject || payload.Subject || payload.email_subject || "", 220);
  const html = String(payload.html || payload.HtmlBody || payload.bodyHtml || "");
  const text = String(payload.text || payload.TextBody || payload.body || payload.plain || "");
  const fallbackTitle = subjectWithoutGooglePrefix(subject) || "Alerta de Google";
  const explicitLinks = [
    ...payloadArray(payload.links),
    ...payloadArray(payload.urls),
  ].map(normalizeUrl).filter(isUsableSourceUrl);

  const rawItems = [
    ...extractExplicitItems(payload),
    ...extractAnchorItems(html),
    ...explicitLinks.map((sourceUrl) => ({
      title: fallbackTitle,
      summary: "",
      sourceUrl,
      sourceName: hostnameLabel(sourceUrl),
      raw: {},
    })),
    ...extractUrlsFromText(`${html}\n${text}`).map((sourceUrl) => ({
      title: fallbackTitle,
      summary: "",
      sourceUrl,
      sourceName: hostnameLabel(sourceUrl),
      raw: {},
    })),
  ];

  const seen = new Set<string>();
  const context = `${subject} ${stripHtml(html)} ${text}`;
  const explicitTerritory = inferTerritory(payload.territory || payload.territorio || "");
  const subjectTerritory = inferTerritory(subjectWithoutGooglePrefix(subject));

  return rawItems.flatMap((raw): AlertItem[] => {
    const sourceUrl = normalizeUrl(raw.sourceUrl);
    if (!isUsableSourceUrl(sourceUrl)) return [];
    const key = sourceUrl.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);

    const title = cleanText(raw.title || fallbackTitle, 180);
    // A Google Alert groups several links under one territorial subject. Never
    // let that shared email body override a municipality named in one link.
    const itemSummary = cleanText(raw.summary || "", 500);
    const summary = itemSummary || title;
    const territoryRule = explicitTerritory
      || inferTerritory(title)
      || inferTerritory(itemSummary)
      || subjectTerritory
      || inferTerritory(context);
    if (!territoryRule) return [];

    const itemRaw = parseJsonObject((raw as { raw?: unknown }).raw);
    const heuristicScore = scoreAlertCandidate({
      title,
      summary,
      sourceUrl,
      sourceName: String(raw.sourceName || ""),
      territoryRule,
      context: `${subject} ${title} ${itemSummary}`,
    });
    const explicitScore = Number.parseInt(String(itemRaw.score || payload.score || ""), 10);
    const score = Number.isFinite(explicitScore)
      ? Math.max(0, Math.min(100, explicitScore))
      : heuristicScore;
    return [{
      title,
      summary,
      sourceUrl,
      sourceName: cleanText(raw.sourceName || hostnameLabel(sourceUrl), 120),
      sourcePublishedAt: inferPublishedAt(payload, itemRaw),
      territory: territoryRule.territory,
      category: cleanText(itemRaw.category || payload.category || territoryRule.category, 60) || "noticias",
      score,
      tags: [territoryRule.territory],
    }];
  });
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
        "User-Agent": "AS-Noticias-Google-Alerts-Ingest",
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

function hostname(value: unknown) {
  try {
    return new URL(String(value || "")).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function dispatchPriority(suggestion: InsertedSuggestion) {
  const text = normalizeText([
    suggestion.title,
    suggestion.territory,
    suggestion.category,
    suggestion.source_url,
  ].join(" "));
  let priority = Number.isFinite(Number(suggestion.score)) ? Number(suggestion.score) : 0;

  if (/\b(muere|muerte|fallece|fallecid[oa]|muert[ao]|sin vida|cadaver|cadáver)\b/.test(text)) priority += 55;
  if (/\b(herid[oa]\s+grave|grave(?:mente)?\s+herid[oa]|accidente|atropello|colision|colisión|incendio|explosion|explosión)\b/.test(text)) priority += 35;
  if (/\b(112|emergencia|evacuacion|evacuación|alerta roja|alerta naranja|dana|temporal|inundacion|inundación|riesgo extremo)\b/.test(text)) priority += 35;
  if (/\b(detiene|detenido|policia|policía|guardia civil|homicidio|agresion|agresión|violencia)\b/.test(text)) priority += 20;
  if (/\b(terremoto|temblor|sismo|magnitud)\b/.test(text)) priority += 20;

  const host = hostname(suggestion.source_url);
  if (/^(alerta do google|alerta de google|google alert)\b/.test(text)) priority -= 60;
  if (/^(img|images|lh\d+)\./.test(host) || /\.(?:jpg|jpeg|png|webp|gif)$/i.test(String(suggestion.source_url || ""))) priority -= 35;
  if (host === "schema.org") priority -= 45;

  if (suggestion.source_published_at) {
    const ageHours = (Date.now() - new Date(suggestion.source_published_at).getTime()) / 3_600_000;
    if (Number.isFinite(ageHours) && ageHours >= 0 && ageHours <= 8) priority += 8;
  }

  return priority;
}

function looksLikeForwardingConfirmation(payload: Record<string, unknown>) {
  const subject = cleanText(payload.subject || payload.Subject || "", 500);
  const from = payloadHeader(payload, "from");
  const text = `${subject}\n${from}\n${stripHtml(payload.html || "")}\n${payload.text || ""}`;

  return (
    /google|gmail|newsletter|suscripci[oó]n|subscription|confirm|confirma|verifica|activate|activar|alta/i.test(from + text) &&
    (
      /forwarding confirmation|confirma[cç][aã]o.*encaminhamento/i.test(text) ||
      /confirmation code|c[oó]digo de confirma[cç][aã]o/i.test(text) ||
      /automatically forward mail|encaminhar.*email/i.test(text) ||
      /confirm(ar|e|aci[oó]n)|verific(ar|a|aci[oó]n)|activate|activar|subscription|suscripci[oó]n|newsletter|alta/i.test(text)
    )
  );
}

function hostMatchesAllowedDomain(host: string, domain: string) {
  const normalizedHost = host.replace(/^www\./i, "").toLowerCase();
  const normalizedDomain = domain.replace(/^www\./i, "").toLowerCase();
  return normalizedHost === normalizedDomain || normalizedHost.endsWith(`.${normalizedDomain}`);
}

function isAllowedConfirmationUrl(url: string, label = "") {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    if (!CONFIRMATION_ALLOWED_DOMAINS.some((domain) => hostMatchesAllowedDomain(host, domain))) return false;

    const text = decodeURIComponent(`${parsed.pathname} ${parsed.search} ${label}`).toLowerCase();
    if (/unsubscribe|cancel|baja|remove|delete|eliminar|desuscrib|unsuscrib|optout|opt-out/.test(text)) return false;
    return /confirm|verif|activ|alta|subscribe|subscription|suscrip|bolet[ií]n|newsletter|simplenews|token|hash|code|codigo|c[oó]digo/.test(text);
  } catch {
    return false;
  }
}

function extractConfirmationUrls(payload: Record<string, unknown>) {
  const html = String(payload.html || payload.HtmlBody || payload.bodyHtml || "");
  const text = String(payload.text || payload.TextBody || payload.body || payload.plain || "");
  const links = [
    ...extractAnchorLinks(html),
    ...extractUrlsFromText(text).map((href) => ({ href, label: "" })),
  ];

  const seen = new Set<string>();
  return links
    .filter((link) => isAllowedConfirmationUrl(link.href, link.label))
    .filter((link) => {
      const key = link.href.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3);
}

async function autoConfirmSubscription(payload: Record<string, unknown>) {
  if (!AUTO_CONFIRM_SUBSCRIPTIONS) return { autoConfirmed: false, reason: "auto_confirm_disabled" };

  const candidates = extractConfirmationUrls(payload);
  if (!candidates.length) return { autoConfirmed: false, reason: "no_allowed_confirmation_link" };

  const attempts = [];
  for (const candidate of candidates) {
    const response = await fetch(candidate.href, {
      method: "GET",
      redirect: "follow",
      headers: {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "User-Agent": "AS-Noticias-Official-Alerts-Subscription/1.0 (+https://asnoticias.es/)",
      },
    });
    attempts.push({
      url: candidate.href,
      status: response.status,
      ok: response.ok,
    });
    if (response.ok || (response.status >= 300 && response.status < 400)) {
      return { autoConfirmed: true, attempts };
    }
  }

  return { autoConfirmed: false, reason: "confirmation_fetch_failed", attempts };
}

async function forwardConfirmationEmail(payload: Record<string, unknown>) {
  const apiKey = Deno.env.get("SENDGRID_API_KEY") || "";
  const fromEmail = Deno.env.get("SENDGRID_FROM_EMAIL") || "";
  if (!apiKey || !fromEmail || !FORWARD_CONFIRMATION_TO) {
    return { forwarded: false, reason: "forwarding_not_configured" };
  }

  const subject = cleanText(payload.subject || payload.Subject || "Confirmacao de encaminhamento Gmail", 200);
  const from = payloadHeader(payload, "from");
  const html = String(payload.html || "");
  const text = cleanText(payload.text || stripHtml(html), 4000);
  const body = [
    "Email de confirmacao recebido pelo parser de alertas oficiais do AS Noticias.",
    "",
    from ? `From: ${from}` : "",
    `Subject: ${subject}`,
    "",
    text,
  ].filter(Boolean).join("\n");

  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: FORWARD_CONFIRMATION_TO }] }],
      from: { email: fromEmail, name: "AS Noticias Alerts" },
      subject: `[AS Noticias] ${subject}`,
      content: [{ type: "text/plain", value: body }],
    }),
  });

  if (!response.ok) {
    throw new Error(`SendGrid confirmation forward ${response.status}: ${await response.text()}`);
  }

  return { forwarded: true, to: FORWARD_CONFIRMATION_TO };
}

async function handleConfirmationEmail(payload: Record<string, unknown>) {
  const autoConfirmation = await autoConfirmSubscription(payload);
  if (autoConfirmation.autoConfirmed) return { ...autoConfirmation, forwarded: false };

  const forwarded = await forwardConfirmationEmail(payload);
  return { ...autoConfirmation, ...forwarded };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    if (!isAuthorized(req)) return json({ success: false, error: "Nao autorizado" }, 401);

    const payload = unwrapPubSubPayload(parseJsonObject(await readPayload(req)));
    const sourceProfile = inferEmailSourceProfile(payload);
    const alertItems = buildAlertItems(payload);
    const dryRun = new URL(req.url).searchParams.get("dry_run") === "1";
    if (!alertItems.length) {
      const confirmation = looksLikeForwardingConfirmation(payload)
        ? await handleConfirmationEmail(payload)
        : null;
      return json({
        success: true,
        inserted: 0,
        dispatched: 0,
        reason: "no_supported_alert_items",
        confirmation,
      }, 202);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const messageId = extractMessageId(payload);
    const { actionable, duplicates: existingPostDuplicates } = await filterCandidatesAlreadyCovered(supabase, alertItems);
    const qualified = actionable.filter((item) => item.score > MIN_ALERT_QUALIFICATION_SCORE);
    const lowScoreItems = actionable.filter((item) => item.score <= MIN_ALERT_QUALIFICATION_SCORE);
    if (dryRun) {
      return json({
        success: true,
        dryRun: true,
        receivedItems: alertItems.length,
        candidateItems: actionable.length,
        actionableItems: qualified.length,
        qualifiedItems: qualified.length,
        skippedLowScore: lowScoreItems.length,
        minQualificationScore: MIN_ALERT_QUALIFICATION_SCORE,
        skippedExistingPosts: existingPostDuplicates.length,
        existingPostDuplicates: summarizeDuplicateMatches(existingPostDuplicates),
      });
    }

    const inserted: InsertedSuggestion[] = [];
    const dispatchable: InsertedSuggestion[] = [];
    let duplicateCount = 0;

    for (const item of actionable) {
      const lowScoreReason = item.score <= MIN_ALERT_QUALIFICATION_SCORE
        ? `low_editorial_score:${item.score}<=${MIN_ALERT_QUALIFICATION_SCORE}`
        : "";
      const { data, error } = await supabase
        .from("editorial_suggestions")
        .insert({
          title: item.title,
          summary: item.summary || item.title,
          category: item.category,
          source_name: item.sourceName || sourceProfile.label,
          source_url: item.sourceUrl,
          source_published_at: item.sourcePublishedAt,
          territory: item.territory,
          score: item.score,
          reason: [
            sourceProfile.reason,
            `Qualificacao editorial: ${item.score}/100 (minimo ${MIN_ALERT_QUALIFICATION_SCORE}).`,
            lowScoreReason ? "Pauta registrada, mas nao acionada por baixa qualificacao." : "",
            messageId ? `Message-ID: ${messageId}` : "",
          ].filter(Boolean).join(" "),
          tags: Array.from(new Set([...sourceProfile.tags, ...item.tags])),
          generation_status: lowScoreReason ? "failed" : "idle",
          generation_finished_at: lowScoreReason ? new Date().toISOString() : null,
          generation_error: lowScoreReason || null,
          generation_options: {
            mode: "now",
            channels: SILENT_PUBLICATION_CHANNELS,
            source: sourceProfile.source,
            sourceLabel: sourceProfile.label,
            emailMessageId: messageId || null,
            trigger: "email_arrival",
            qualificationScore: item.score,
            minQualificationScore: MIN_ALERT_QUALIFICATION_SCORE,
            distributionMode: "silent_first_pass",
            distributionAudit: "pending",
          },
        })
        .select("id, title, source_url, territory, category, score, source_published_at")
        .single();

      if (error) {
        if (error.code === "23505") {
          duplicateCount += 1;
          continue;
        }
        throw error;
      }
      if (data?.id) {
        inserted.push(data as InsertedSuggestion);
        if (!lowScoreReason) dispatchable.push(data as InsertedSuggestion);
      }
    }

    const dispatchTargets = [...dispatchable]
      .sort((a, b) => dispatchPriority(b) - dispatchPriority(a));
    const dispatched: InsertedSuggestion[] = [];
    for (const suggestion of dispatchTargets) {
      await dispatchWorkflow(suggestion.id);
      dispatched.push(suggestion);
    }

    return json({
      success: true,
      receivedItems: alertItems.length,
      candidateItems: actionable.length,
      actionableItems: qualified.length,
      qualifiedItems: qualified.length,
      skippedLowScore: lowScoreItems.length,
      minQualificationScore: MIN_ALERT_QUALIFICATION_SCORE,
      skippedExistingPosts: existingPostDuplicates.length,
      existingPostDuplicates: summarizeDuplicateMatches(existingPostDuplicates),
      inserted: inserted.length,
      duplicates: duplicateCount,
      dispatched: dispatched.length,
      suggestions: inserted,
      workflow: GITHUB_WORKFLOW,
      ref: GITHUB_REF,
    }, inserted.length ? 202 : 200);
  } catch (error) {
    console.error("ingest-google-alert-email error", error);
    return json({ success: false, error: "Falha ao ingerir Google Alert" }, 500);
  }
});
