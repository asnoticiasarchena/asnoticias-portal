import { sameOfficialWeatherEpisode } from './editorial-policy.mjs';

type SupabaseClientLike = {
  from: (table: string) => any;
};

export type DuplicateCandidate = {
  title?: string | null;
  summary?: string | null;
  source_url?: string | null;
  sourceUrl?: string | null;
  territory?: string | null;
  category?: string | null;
  source_published_at?: string | null;
  sourcePublishedAt?: string | null;
};

type ExistingPortalPost = {
  id: string;
  title: string | null;
  subtitle?: string | null;
  summary: string | null;
  slug: string | null;
  status: string | null;
  published_at: string | null;
  created_at: string | null;
  category: string | null;
  tags: string[] | null;
  editorial_meta: Record<string, unknown> | null;
};

export type DuplicateMatch<T> = {
  candidate: T;
  post: Pick<ExistingPortalPost, "id" | "title" | "slug" | "status" | "published_at" | "created_at">;
  reason: string;
  score: number;
};

const ACTIVE_POST_STATUSES = ["published", "scheduled", "pending_review", "draft"];
const LOOKBACK_DAYS = clampInteger(Deno.env.get("ASNOTICIAS_DUPLICATE_LOOKBACK_DAYS"), 1, 90, 21);

const STOPWORDS = new Set([
  "sobre",
  "desde",
  "hasta",
  "entre",
  "para",
  "pero",
  "como",
  "cuando",
  "donde",
  "este",
  "esta",
  "estos",
  "estas",
  "esse",
  "essa",
  "isso",
  "todo",
  "toda",
  "todos",
  "todas",
  "ante",
  "tras",
  "bajo",
  "contra",
  "segun",
  "seran",
  "sera",
  "son",
  "con",
  "por",
  "del",
  "las",
  "los",
  "una",
  "unos",
  "unas",
  "que",
  "noticia",
  "noticias",
  "actualidad",
  "actualizacion",
  "ultima",
  "ultimas",
  "nuevo",
  "nueva",
  "nuevos",
  "nuevas",
  "oficial",
  "comunicado",
  "alerta",
  "alertas",
  "fuente",
  "portal",
]);

const GENERIC_SHARED_TOKENS = new Set([
  "region",
  "murcia",
  "espana",
  "europa",
  "aviso",
  "avisos",
  "riesgo",
  "emergencia",
  "seguridad",
  "publica",
  "salud",
  "sanidad",
  "gobierno",
  "ministerio",
]);

function clampInteger(value: unknown, min: number, max: number, fallback: number) {
  const parsed = Number.parseInt(String(value || ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function text(value: unknown) {
  return String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const normalizedTextCache = new Map<string, string>();

function normalizeText(value: unknown) {
  const input = String(value || '');
  const cached = normalizedTextCache.get(input);
  if (cached !== undefined) return cached;
  const normalized = text(input)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (normalizedTextCache.size >= 2048) normalizedTextCache.clear();
  normalizedTextCache.set(input, normalized);
  return normalized;
}

function candidateSourceUrl(candidate: DuplicateCandidate) {
  return String(candidate.source_url || candidate.sourceUrl || "").trim();
}

function candidatePublishedAt(candidate: DuplicateCandidate) {
  return String(candidate.source_published_at || candidate.sourcePublishedAt || "").trim();
}

function comparableUrl(value: unknown) {
  const raw = text(value).replace(/[)\].,;'"<>]+$/g, "");
  if (!/^https?:\/\//i.test(raw)) return "";
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(utm_|fbclid|gclid|mc_cid|mc_eid|igshid|ref)$/i.test(key)) url.searchParams.delete(key);
    }
    url.hash = "";
    url.searchParams.sort();
    const path = url.pathname.replace(/\/+$/g, "") || "/";
    return `${host}${path}${url.search}`;
  } catch {
    return "";
  }
}

function collectComparableUrls(value: unknown, depth = 0): Set<string> {
  const urls = new Set<string>();
  if (depth > 4 || value == null) return urls;

  if (typeof value === "string") {
    const direct = comparableUrl(value);
    if (direct) urls.add(direct);
    for (const match of value.match(/https?:\/\/[^\s<>"']+/gi) || []) {
      const normalized = comparableUrl(match);
      if (normalized) urls.add(normalized);
    }
    return urls;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      for (const url of collectComparableUrls(item, depth + 1)) urls.add(url);
    }
    return urls;
  }

  if (typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) {
      for (const url of collectComparableUrls(item, depth + 1)) urls.add(url);
    }
  }

  return urls;
}

function tokens(value: unknown, includeGeneric = false) {
  return new Set(
    normalizeText(value)
      .split(" ")
      .filter((token) => token.length >= 4)
      .filter((token) => !STOPWORDS.has(token))
      .filter((token) => includeGeneric || !GENERIC_SHARED_TOKENS.has(token)),
  );
}

function overlapScore(left: Set<string>, right: Set<string>) {
  if (!left.size || !right.size) return 0;
  const smaller = left.size <= right.size ? left : right;
  const larger = left.size <= right.size ? right : left;
  let shared = 0;
  for (const token of smaller) {
    if (larger.has(token)) shared += 1;
  }
  return shared / smaller.size;
}

function sharedTokenCount(left: Set<string>, right: Set<string>) {
  let shared = 0;
  for (const token of left) {
    if (right.has(token)) shared += 1;
  }
  return shared;
}

function sharedNumberCount(left: string, right: string) {
  const leftNumbers = new Set(extractNumbers(left));
  if (!leftNumbers.size) return 0;
  let shared = 0;
  for (const item of extractNumbers(right)) {
    if (leftNumbers.has(item)) shared += 1;
  }
  return shared;
}

function extractNumbers(value: string) {
  const normalized = normalizeText(value);
  const numbers = (normalized.match(/\b\d+(?:\s+\d+)?\b/g) || []).map((item) => item.replace(/\s+/, "."));
  const numberWords: Record<string, string> = {
    un: "1",
    una: "1",
    dos: "2",
    tres: "3",
    cuatro: "4",
    cinco: "5",
    seis: "6",
    siete: "7",
    ocho: "8",
    nueve: "9",
    diez: "10",
  };
  for (const [word, number] of Object.entries(numberWords)) {
    if (new RegExp(`\\b${word}\\b`).test(normalized)) numbers.push(number);
  }
  return Array.from(new Set(numbers));
}

function extractMagnitude(value: string) {
  const match = normalizeText(value).match(/\bmagnitud\s+(\d+(?:\s+\d+)?)\b/);
  if (!match) return null;
  const numberText = match[1].replace(/\s+/, ".");
  const valueNumber = Number.parseFloat(numberText);
  return Number.isFinite(valueNumber) ? valueNumber : null;
}

function eventFamily(value: string) {
  const normalized = normalizeText(value);
  if (/\b(terremoto|sismo|seismo|sismologia|epicentro)\b/.test(normalized)) return "earthquake";
  if (samePublicFundingProgramText(normalized)) return "public_program";
  if (/\b(aemet|dana|tormenta|lluvia|viento|granizo|calor|frio|nieve|meteorolog|inundacion|gota fria)\b/.test(normalized)) return "weather";
  if (/\b(aesan|salmonella|listeria|alergeno|gluten|retirada|alimentari)\b/.test(normalized)) return "food_health";
  if (/\b(aemps|virus|epidemi|vacuna|medicamento|hospital|sanidad|salud)\b/.test(normalized)) return "health";
  if (/\b(dgt|trafico|carretera|radar|accidente|circulacion|operacion especial)\b/.test(normalized)) return "traffic";
  if (/\b(incendio|bomberos|rescate|evacuacion|proteccion civil|112)\b/.test(normalized)) return "emergency";
  if (/\b(policia|guardia civil|detenid|investigad|delito|estafa)\b/.test(normalized)) return "police";
  if (/\b(segura|embalse|sequ[ií]a|cauce|rambla|confederacion hidrografica)\b/.test(normalized)) return "water";
  if (/\b(ciberseguridad|phishing|smishing|malware|vulnerabilidad|incibe)\b/.test(normalized)) return "cyber";
  return "";
}

function territoryAliases(value: unknown) {
  const normalized = normalizeText(value);
  if (!normalized) return [];
  if (normalized.includes("region de murcia")) return ["region de murcia", "murcia"];
  if (normalized.includes("murcia ciudad")) return ["murcia"];
  if (normalized.includes("molina de segura")) return ["molina de segura"];
  if (normalized.includes("torres de cotillas")) return ["torres de cotillas", "las torres"];
  if (normalized.includes("villanueva del rio segura")) return ["villanueva del rio segura", "villanueva"];
  return [normalized];
}

function sameTerritory(candidate: DuplicateCandidate, postText: string, post: ExistingPortalPost) {
  const candidateTerritory = normalizeText(candidate.territory);
  if (!candidateTerritory) return true;

  const metaTerritory = normalizeText(post.editorial_meta?.territory);
  if (metaTerritory && (metaTerritory === candidateTerritory || candidateTerritory.includes(metaTerritory) || metaTerritory.includes(candidateTerritory))) {
    return true;
  }

  const haystack = normalizeText(`${postText} ${post.tags?.join(" ") || ""} ${post.category || ""}`);
  return territoryAliases(candidate.territory).some((alias) => haystack.includes(alias));
}

function isRecentEnough(candidate: DuplicateCandidate, post: ExistingPortalPost) {
  const candidateTime = new Date(candidatePublishedAt(candidate)).getTime();
  const postTime = new Date(post.published_at || post.created_at || "").getTime();
  if (!Number.isFinite(candidateTime) || !Number.isFinite(postTime)) return true;
  const diffHours = Math.abs(candidateTime - postTime) / (60 * 60 * 1000);
  return diffHours <= Math.max(72, LOOKBACK_DAYS * 24);
}

function sameBreakingEventTiming(candidate: DuplicateCandidate, post: ExistingPortalPost, maxHours = 72) {
  const candidateTime = new Date(candidatePublishedAt(candidate)).getTime();
  const postTime = new Date(post.published_at || post.created_at || "").getTime();
  if (Number.isFinite(candidateTime) && Number.isFinite(postTime)) {
    return Math.abs(candidateTime - postTime) / (60 * 60 * 1000) <= maxHours;
  }
  if (Number.isFinite(postTime)) {
    return (Date.now() - postTime) / (60 * 60 * 1000) <= maxHours;
  }
  return true;
}

function sameEarthquake(candidateText: string, postText: string, candidate: DuplicateCandidate, post: ExistingPortalPost) {
  if (eventFamily(candidateText) !== "earthquake" || eventFamily(postText) !== "earthquake") return false;
  const candidateMagnitude = extractMagnitude(candidateText);
  const postMagnitude = extractMagnitude(postText);
  if (candidateMagnitude == null || postMagnitude == null) return false;
  if (Math.abs(candidateMagnitude - postMagnitude) > 0.1) return false;
  return sameTerritory(candidate, postText, post) && sameBreakingEventTiming(candidate, post);
}

function planNames(value: string) {
  const normalized = normalizeText(value);
  const names = new Set<string>();
  for (const match of normalized.matchAll(/\bplan\s+([a-z0-9]{4,}(?:\s+[a-z0-9]{3,}){0,2})\b/g)) {
    const name = match[1]
      .replace(/\b(de|del|la|el|los|las|para|por|con|contra|en)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (name.length >= 4) names.add(`plan ${name}`);
  }
  if (/\bclimatiza\b/.test(normalized)) names.add("plan climatiza");
  return names;
}

function samePublicFundingProgramText(value: string) {
  return /\b(plan|ayuda|ayudas|subvencion|subvenciones|financia|financiar|financiacion|fondos|millones|presupuesto)\b/.test(value) &&
    /\b(colegio|colegios|instituto|institutos|centro educativo|centros educativos|educacion|escolar)\b/.test(value) &&
    /\b(calor|climatiza|climatizacion|climatizar|climatico|climatica|temperatura)\b/.test(value);
}

function hasMaterialUpdateSignal(value: string) {
  return /\b(actualiza|actualizacion|amplia|ampliacion|nueva fase|segunda fase|tercera fase|resolucion definitiva|lista definitiva|beneficiarios|adjudica|adjudicacion|plazo nuevo|abre plazo|cierra plazo|modifica|cambia|cambio confirmado|nuevos datos|dato nuevo|programa definitivo|horarios definitivos|fecha definitiva|se acerca|arranca|comienza|empieza|este fin de semana|manana|hoy|ultimos dias|ultima llamada|plazo final|inscripciones abiertas|ultima hora)\b/.test(normalizeText(value));
}

function hasUpdateAllowance(candidateText: string, postText: string) {
  if (!hasMaterialUpdateSignal(candidateText)) return false;
  if (!/\b(amplia|modifica|adjudica|resolucion definitiva|lista definitiva|nuevos datos|cambio confirmado)\b/.test(normalizeText(candidateText))) return false;
  const candidateTokens = tokens(candidateText);
  const postTokens = tokens(postText);
  const updateTokens = new Set([
    "actualiza",
    "actualizacion",
    "amplia",
    "ampliacion",
    "beneficiarios",
    "adjudica",
    "adjudicacion",
    "definitiva",
    "definitivo",
    "horarios",
    "fecha",
    "acerca",
    "arranca",
    "comienza",
    "empieza",
    "manana",
    "ultimos",
    "plazo",
    "inscripciones",
  ]);
  const newSpecificTokens = Array.from(candidateTokens)
    .filter((token) => !postTokens.has(token))
    .filter((token) => !updateTokens.has(token));
  return newSpecificTokens.length >= 3;
}

function samePublicFundingProgram(candidateText: string, postText: string, candidate: DuplicateCandidate, post: ExistingPortalPost) {
  const candidateNormalized = normalizeText(candidateText);
  const postNormalized = normalizeText(postText);
  if (!samePublicFundingProgramText(candidateNormalized) || !samePublicFundingProgramText(postNormalized)) return false;
  if (hasMaterialUpdateSignal(candidateText)) return false;

  const candidatePlans = planNames(candidateNormalized);
  const postPlans = planNames(postNormalized);
  const sharedPlan = Array.from(candidatePlans).some((name) => postPlans.has(name));
  const sharedNumbers = sharedNumberCount(candidateText, postText);
  const bothHaveClimatiza = candidateNormalized.includes("climatiza") && postNormalized.includes("climatiza");
  const sameFundingAmount = sharedNumbers > 0 && /\b(millon|millones|euro|euros)\b/.test(candidateNormalized + " " + postNormalized);

  return isRecentEnough(candidate, post) && (sharedPlan || bothHaveClimatiza || sameFundingAmount);
}

const postSourceUrls = new WeakMap<ExistingPortalPost, Set<string>>();
const candidateSourceUrls = new WeakMap<DuplicateCandidate, string>();

function sourceUrlAlreadyUsed(candidate: DuplicateCandidate, post: ExistingPortalPost) {
  let candidateUrl = candidateSourceUrls.get(candidate);
  if (candidateUrl === undefined) {
    candidateUrl = comparableUrl(candidateSourceUrl(candidate));
    candidateSourceUrls.set(candidate, candidateUrl);
  }
  if (!candidateUrl) return false;
  let urls = postSourceUrls.get(post);
  if (!urls) {
    const meta = post.editorial_meta || {};
    urls = collectComparableUrls([meta.primaryUrl, meta.consultedSources]);
    postSourceUrls.set(post, urls);
  }
  return urls.has(candidateUrl);
}

function postSubjectText(post: ExistingPortalPost) {
  const meta = post.editorial_meta || {};
  return [
    post.title,
    post.subtitle,
    post.summary,
    post.category,
    post.tags?.join(" "),
    meta.territory,
    meta.focusKeyword,
    meta.focus_keyword,
    meta.seoTitle,
    meta.seo_title,
    meta.metaDescription,
    meta.meta_description,
  ].filter(Boolean).join(" ");
}

function duplicateReason(candidate: DuplicateCandidate, post: ExistingPortalPost) {
  const candidateTitle = text(candidate.title);
  const candidateText = `${candidate.title || ""} ${candidate.summary || ""} ${candidate.territory || ""} ${candidate.category || ""}`;
  const postText = postSubjectText(post);

  if (sourceUrlAlreadyUsed(candidate, post)) return { reason: "source_url_already_used", score: 1 };
  if (sameOfficialWeatherEpisode(candidate, post)) return { reason: 'same_official_weather_episode', score: 1 };
  if (normalizeText(candidateTitle).length > 20 && normalizeText(candidateTitle) === normalizeText(post.title)) {
    return { reason: "same_normalized_headline", score: 1 };
  }
  // Reject unrelated territories before the expensive event/token comparison.
  const territoryMatches = sameTerritory(candidate, postText, post);
  if (!territoryMatches) return null;
  if (hasUpdateAllowance(candidateText, postText)) return null;
  if (sameEarthquake(candidateText, postText, candidate, post)) return { reason: "same_earthquake_event", score: 0.96 };
  if (samePublicFundingProgram(candidateText, postText, candidate, post)) return { reason: "same_public_funding_program", score: 0.94 };

  const candidateTokens = tokens(candidateText);
  const postTokens = tokens(postText);
  const candidateTitleTokens = tokens(candidate.title);
  const postTitleTokens = tokens(post.title);
  const overlap = overlapScore(candidateTokens, postTokens);
  const titleOverlap = overlapScore(candidateTitleTokens, postTitleTokens);
  const shared = sharedTokenCount(candidateTokens, postTokens);
  const family = eventFamily(candidateText);
  const sameFamily = family && family === eventFamily(postText);
  const numbersShared = sharedNumberCount(candidateText, postText);

  if (titleOverlap >= 0.72 && shared >= 2 && territoryMatches && isRecentEnough(candidate, post)) {
    return { reason: "same_subject_headline_overlap", score: titleOverlap };
  }

  if (overlap >= 0.64 && shared >= 3 && territoryMatches && isRecentEnough(candidate, post)) {
    return { reason: "same_subject_text_overlap", score: overlap };
  }

  if (sameFamily && overlap >= 0.52 && shared >= 2 && territoryMatches && (numbersShared > 0 || titleOverlap >= 0.6) && isRecentEnough(candidate, post)) {
    return { reason: "same_event_family_overlap", score: Math.max(overlap, titleOverlap) };
  }

  return null;
}

async function loadExistingPosts(supabase: SupabaseClientLike): Promise<ExistingPortalPost[]> {
  const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from("posts")
    .select("id,title,subtitle,summary,slug,status,published_at,created_at,category,tags,editorial_meta")
    .is("deleted_at", null)
    .in("status", ACTIVE_POST_STATUSES)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(160);

  if (error) throw new Error(`duplicate post lookup failed: ${error.message || String(error)}`);
  return (data || []) as ExistingPortalPost[];
}

export async function findExistingPostForCandidate<T extends DuplicateCandidate>(
  supabase: SupabaseClientLike,
  candidate: T,
  existingPosts?: ExistingPortalPost[],
): Promise<DuplicateMatch<T> | null> {
  for (const post of existingPosts || await loadExistingPosts(supabase)) {
    const duplicate = duplicateReason(candidate, post);
    if (duplicate) {
      return {
        candidate,
        post: {
          id: post.id,
          title: post.title,
          slug: post.slug,
          status: post.status,
          published_at: post.published_at,
          created_at: post.created_at,
        },
        reason: duplicate.reason,
        score: duplicate.score,
      };
    }
  }

  return null;
}

export async function filterCandidatesAlreadyCovered<T extends DuplicateCandidate>(
  supabase: SupabaseClientLike,
  candidates: T[],
) {
  const actionable: T[] = [];
  const duplicates: DuplicateMatch<T>[] = [];
  if (!candidates.length) return { actionable, duplicates };
  const existingPosts = await loadExistingPosts(supabase);

  for (const candidate of candidates) {
    const duplicate = await findExistingPostForCandidate(supabase, candidate, existingPosts);
    if (duplicate) duplicates.push(duplicate);
    else actionable.push(candidate);
  }

  return { actionable, duplicates };
}

export function summarizeDuplicateMatches<T extends DuplicateCandidate>(matches: DuplicateMatch<T>[], limit = 8) {
  return matches.slice(0, limit).map((match) => ({
    title: match.candidate.title || "",
    source_url: candidateSourceUrl(match.candidate),
    post_id: match.post.id,
    post_title: match.post.title || "",
    post_slug: match.post.slug || "",
    reason: match.reason,
    score: Number(match.score.toFixed(2)),
  }));
}
