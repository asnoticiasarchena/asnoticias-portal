import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { sameMunicipalWeatherSuspension } from './editorial-topic-policy.mjs';

const { Pool } = pg;

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

const DATABASE_URL = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const SUPABASE_URL = readEnv('SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL').replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const OPENAI_API_KEY = readEnv('OPENAI_API_KEY');
const OPENAI_CHAT_MODEL = readEnv('OPENAI_TEXT_MODEL', 'OPENAI_CHAT_MODEL') || 'gpt-6-sol';
const OPENAI_REASONING_EFFORT = ['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(readEnv('OPENAI_TEXT_REASONING_EFFORT'))
  ? readEnv('OPENAI_TEXT_REASONING_EFFORT')
  : 'low';
const GITHUB_DISPATCH_TOKEN = readEnv('GITHUB_ACTIONS_DISPATCH_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN');
const GITHUB_OWNER = readEnv('ASNOTICIAS_GITHUB_OWNER', 'GITHUB_REPOSITORY_OWNER') || 'asnoticiasarchena';
const GITHUB_REPO = readEnv('ASNOTICIAS_GITHUB_REPO') || String(process.env.GITHUB_REPOSITORY || '').split('/')[1] || 'asnoticias-portal';
const GITHUB_REF = readEnv('ASNOTICIAS_GITHUB_REF', 'GITHUB_REF_NAME') || 'main';
const GITHUB_REELS_WORKFLOW = readEnv('ASNOTICIAS_REELS_WORKFLOW', 'ASNOTICIAS_GITHUB_REELS_WORKFLOW') || 'asnoticias-portal-reels.yml';
const GENERATED_ARTICLE_MANIFEST = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal', 'latest-generated-post.json');
const PORTAL_ORIGIN = (readEnv('PORTAL_PUBLIC_URL', 'SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');

const ALL_CHANNELS = [
  'push',
  'email',
  'whatsapp_channel',
  'instagram_story',
  'instagram_feed',
  'x_twitter',
  'youtube',
  'tiktok',
  'linkedin',
  'threads',
  'facebook',
];

const SOCIAL_PLATFORM_BY_CHANNEL = {
  whatsapp_channel: 'whatsapp_channel',
  instagram_story: 'instagram_story',
  instagram_feed: 'instagram_feed',
  x_twitter: 'x_twitter',
  linkedin: 'linkedin',
  threads: 'threads',
  facebook: 'facebook',
  youtube: 'youtube_video',
  tiktok: 'tiktok_video',
};

function normalizeDatabaseUrlForPool(value) {
  if (!value || process.env.SUPABASE_FORCE_SESSION_POOLER === '1') return value;
  try {
    const url = new URL(value);
    if (/\.pooler\.supabase\.com$/i.test(url.hostname) && url.port === '5432') {
      url.port = '6543';
      return url.toString();
    }
  } catch {
    // Keep the original value.
  }
  return value;
}

function getPool() {
  if (!DATABASE_URL) throw new Error('DATABASE_URL ausente.');
  return new Pool({
    connectionString: normalizeDatabaseUrlForPool(DATABASE_URL),
    ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
    max: 1,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 5000,
    allowExitOnIdle: true,
  });
}

async function readManifest() {
  const raw = await fs.readFile(GENERATED_ARTICLE_MANIFEST, 'utf8');
  return JSON.parse(raw);
}

function emptyChannels() {
  return Object.fromEntries(ALL_CHANNELS.map((key) => [key, false]));
}

function ordinarySocialChannels() {
  return {
    ...emptyChannels(),
    push: true,
    email: true,
    whatsapp_channel: true,
    instagram_story: true,
    x_twitter: true,
    threads: true,
  };
}

function featuredSocialChannels() {
  return {
    ...ordinarySocialChannels(),
    instagram_feed: true,
    facebook: true,
    linkedin: true,
  };
}

function channelsForDecision(decision) {
  if (decision === 'basic' || decision === 'normal') return ordinarySocialChannels();
  if (decision === 'featured') return featuredSocialChannels();
  if (decision === 'breaking') {
    return {
      ...featuredSocialChannels(),
      push: true,
      email: true,
      instagram_reel: true,
      youtube: true,
      tiktok: true,
    };
  }
  return emptyChannels();
}

function text(value) {
  return String(value || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeText(value) {
  return text(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isInternalPortalUrl(value) {
  try {
    const host = new URL(String(value || ''), PORTAL_ORIGIN).hostname.replace(/^www\./i, '').toLowerCase();
    const portalHost = new URL(PORTAL_ORIGIN).hostname.replace(/^www\./i, '').toLowerCase();
    return host === portalHost || host === 'asnoticias.es';
  } catch {
    return false;
  }
}

function stripInternalPortalReferences(value) {
  let output = String(value || '');
  output = output.replace(/\[([^\]]+)]\((https?:\/\/[^)\s]+)\)/gi, (match, _label, url) => (
    isInternalPortalUrl(url) ? ' ' : match
  ));
  output = output.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>[\s\S]*?<\/a>/gi, (match, url) => (
    isInternalPortalUrl(url) ? ' ' : match
  ));
  output = output.replace(/https?:\/\/[^\s)]+/gi, (url) => (
    isInternalPortalUrl(url) ? ' ' : url
  ));
  return output;
}

function postText(post) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  return [
    post?.title,
    post?.subtitle,
    post?.summary,
    stripInternalPortalReferences(Array.isArray(post?.content) ? post.content.slice(0, 5).join(' ') : ''),
    post?.category,
    Array.isArray(post?.tags) ? post.tags.join(' ') : '',
    meta.territory,
    meta.focusKeyword,
    meta.metaDescription,
    meta.primarySource,
    meta.primaryUrl,
  ].filter(Boolean).join(' ');
}

function extractNumbers(value) {
  const normalized = normalizeText(value);
  const numbers = (normalized.match(/\b\d+(?:[,.]\d+)?\b/g) || []).map((item) => item.replace(',', '.'));
  const words = {
    un: '1',
    una: '1',
    dos: '2',
    tres: '3',
    cuatro: '4',
    cinco: '5',
    seis: '6',
    siete: '7',
    ocho: '8',
    nueve: '9',
    diez: '10',
  };
  for (const [word, number] of Object.entries(words)) {
    if (new RegExp(`\\b${word}\\b`).test(normalized)) numbers.push(number);
  }
  return [...new Set(numbers)];
}

function sharedNumberCount(left, right) {
  const leftNumbers = new Set(extractNumbers(left));
  return extractNumbers(right).filter((number) => leftNumbers.has(number)).length;
}

function planNames(value) {
  const normalized = normalizeText(value);
  const names = new Set();
  for (const match of normalized.matchAll(/\bplan\s+([a-z0-9]{4,}(?:\s+[a-z0-9]{3,}){0,2})\b/g)) {
    const name = match[1]
      .replace(/\b(de|del|la|el|los|las|para|por|con|contra|en)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (name.length >= 4) names.add(`plan ${name}`);
  }
  if (/\bclimatiza\b/.test(normalized)) names.add('plan climatiza');
  return names;
}

function hasRoutineSchoolFundingTopic(value) {
  const normalized = normalizeText(value);
  return /\b(plan|ayuda|ayudas|subvencion|subvenciones|financia|financiar|financiacion|fondos|millones|presupuesto)\b/.test(normalized)
    && /\b(colegio|colegios|instituto|institutos|centro educativo|centros educativos|educacion|escolar)\b/.test(normalized)
    && /\b(calor|climatiza|climatizacion|climatizar|climatico|climatica|temperatura|obra|obras|mejora|mejoras)\b/.test(normalized);
}

function hasMaterialUpdateSignal(value) {
  return /\b(actualiza|actualizacion|amplia|ampliacion|nueva fase|segunda fase|tercera fase|resolucion definitiva|lista definitiva|beneficiarios|adjudica|adjudicacion|plazo nuevo|abre plazo|cierra plazo|modifica|cambia|cambio confirmado|nuevos datos|dato nuevo|programa definitivo|horarios definitivos|fecha definitiva|se acerca|arranca|comienza|empieza|este fin de semana|manana|hoy|ultimos dias|ultima llamada|plazo final|inscripciones abiertas|ultima hora)\b/.test(normalizeText(value));
}

function hasUpdateAllowance(candidateText, existingText) {
  if (!hasMaterialUpdateSignal(candidateText)) return false;
  // A relative date or a different headline is not a new development.
  if (!/\b(amplia|modifica|adjudica|resolucion definitiva|lista definitiva|nuevos datos|cambio confirmado)\b/.test(normalizeText(candidateText))) return false;
  const candidateTokens = new Set(tokens(candidateText));
  const existingTokens = new Set(tokens(existingText));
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
  return newSpecificTokens.length >= 3;
}

function samePublicFundingProgram(left, right) {
  if (!hasRoutineSchoolFundingTopic(left) || !hasRoutineSchoolFundingTopic(right)) return false;
  if (hasMaterialUpdateSignal(left)) return false;
  const leftPlans = planNames(left);
  const rightPlans = planNames(right);
  const sharedPlan = [...leftPlans].some((plan) => rightPlans.has(plan));
  const bothClimatiza = normalizeText(left).includes('climatiza') && normalizeText(right).includes('climatiza');
  const sameAmount = sharedNumberCount(left, right) > 0 && /\b(millon|millones|euro|euros)\b/.test(`${normalizeText(left)} ${normalizeText(right)}`);
  return sharedPlan || bothClimatiza || sameAmount;
}

function tokens(value) {
  const stop = new Set(['sobre', 'desde', 'hasta', 'entre', 'para', 'como', 'cuando', 'donde', 'este', 'esta', 'estos', 'estas', 'ante', 'tras', 'bajo', 'contra', 'segun', 'seran', 'sera', 'son', 'con', 'por', 'del', 'las', 'los', 'una', 'unos', 'unas', 'que', 'noticia', 'noticias', 'actualidad', 'nuevo', 'nueva', 'regional', 'local', 'murcia', 'region', 'espana']);
  return normalizeText(value)
    .split(' ')
    .filter((token) => token.length >= 5 && !stop.has(token));
}

function strongDuplicate(left, right) {
  const leftNorm = normalizeText(left);
  const rightNorm = normalizeText(right);
  if (!leftNorm || !rightNorm) return false;
  if (leftNorm === rightNorm) return true;
  if (sameMunicipalWeatherSuspension(left, right)) return true;
  if (hasUpdateAllowance(left, right)) return false;
  if (samePublicFundingProgram(left, right)) return true;
  const leftTokens = [...new Set(tokens(left))];
  const rightTokens = new Set(tokens(right));
  if (leftTokens.length < 4 || rightTokens.size < 4) return false;
  const shared = leftTokens.filter((token) => rightTokens.has(token));
  const overlap = shared.length / Math.max(1, Math.min(leftTokens.length, rightTokens.size));
  const concrete = shared.some((token) => /\d/.test(token) || token.length >= 8);
  return shared.length >= 6 && overlap >= 0.68 && concrete;
}

function hasBreakingImmediateEffectSignal(value) {
  return /(última hora|ultima hora|urgente|alerta(?:\s+(?:roja|naranja|amarilla|sanitaria|meteorológica|meteorologica|climática|climatica|oficial))?|aviso urgente|emergencia|112|incendio activo|fuego activo|accidente.*(?:corta|corte|retenci[oó]n|herid|fallecid)|desaparecid|b[uú]squeda activa|busqueda activa|rescate|evacuaci[oó]n|confinamiento|cierre inmediato|suspensi[oó]n inmediata|cancelaci[oó]n urgente|corte de (?:tr[aá]fico|agua|luz|electricidad)|carretera cortada|tr[aá]fico interrumpido|temporal|gota fr[ií]a|dana|riesgo (?:extremo|importante|alto)|brote|retirada alimentaria|alerta alimentaria|alerta de salud|decisi[oó]n.*efecto inmediato)/i.test(value);
}

function hasFeaturedPublicImpactSignal(value) {
  return /(alto impacto|impacto p[uú]blico|relevancia social|gran inter[eé]s general|afecta(?:r[aá]?)?\s+(?:a\s+)?(?:todos|miles|centenares|vecinos|familias|usuarios|alumnos|pacientes|conductores)|servicio esencial|servicio p[uú]blico esencial|salud p[uú]blica|seguridad ciudadana|emergencia|alerta|evacuaci[oó]n|corte de (?:tr[aá]fico|agua|luz|electricidad)|carretera cortada|cierre (?:de|del|de la)|suspensi[oó]n inmediata|hospital|centro de salud|sanidad|vivienda|empleo|paro|presupuesto municipal|pleno extraordinario|investigaci[oó]n judicial|operaci[oó]n policial relevante|guardia civil|polic[ií]a nacional|112|fallece|fallecimiento|dana|temporal|riesgo (?:extremo|importante|alto)|evento excepcional|campeonato nacional|ascenso|t[ií]tulo nacional)/i.test(value);
}

function hasFeaturedEducationalOpportunitySignal(value) {
  const text = String(value || '');
  const education = /\b(educaci[oó]n|alumnado|estudiantes|eso|formaci[oó]n|personas adultas|adultos)\b/i.test(text);
  const opportunity = /\b(premios?|becas?|ayudas?|galardones?|reconocimientos?)\b/i.test(text);
  const concreteValue = /\b(?:[3-9]\d{2,}|[1-9]\d{3,})\s*euros\b|\b(?:diez|10|veinte|20)\s+(?:premios?|becas?|ayudas?|galardones?)\b/i.test(text);
  return education && opportunity && concreteValue;
}

function hasNormalDistributionSignal(value) {
  return /(ayuntamiento|municipal|servicio|obra|tr[aá]fico|cultura|agenda|fiesta|deporte|salud|educaci[oó]n|colegio|instituto|comercio|empleo|turismo|aviso|vecinos|familias|programa|actividad|plazo|inscripci[oó]n|convocatoria|guardia civil|polic[ií]a|seguridad ciudadana|seguridad p[uú]blica|patrulla|patrullas|vigilancia|videovigilancia|c[aá]maras|protecci[oó]n civil|moci[oó]n)/i.test(value);
}

function hasMandatoryNormalDistributionSignal(value) {
  return /(guardia civil|polic[ií]a|seguridad ciudadana|seguridad p[uú]blica|patrulla|patrullas|vigilancia|videovigilancia|c[aá]maras|protecci[oó]n civil|robos?|asaltos?|agresi[oó]n|delito|detenid|descontento vecinal|tr[aá]fico|carretera|corte de (?:tr[aá]fico|agua|luz|electricidad)|servicio p[uú]blico|centro de salud|hospital|colegio|instituto|familias|vecinos)/i.test(value);
}

function clampDecision(decision, post) {
  const value = ['archive', 'silent', 'basic', 'normal', 'featured', 'breaking'].includes(decision) ? decision : 'silent';
  const body = postText(post);
  const sourceTime = Date.parse(post.editorial_meta?.sourcePublishedAt || '');
  const age = Date.now() - sourceTime;
  if (value === 'breaking' && (!hasBreakingImmediateEffectSignal(body) || !Number.isFinite(age) || age < 0 || age > 2 * 60 * 60 * 1000)) {
    return hasFeaturedPublicImpactSignal(body) ? 'featured' : 'normal';
  }
  if (value === 'featured') {
    if (hasRoutineSchoolFundingTopic(body) && !hasBreakingImmediateEffectSignal(body)) return 'normal';
    if (!hasFeaturedPublicImpactSignal(body) && !hasFeaturedEducationalOpportunitySignal(body)) return hasNormalDistributionSignal(body) ? 'normal' : 'silent';
  }
  // Respect the editorial decision; keywords alone never upgrade reach.
  return value;
}

function heuristicDecision(post, duplicate) {
  if (duplicate) return { decision: 'archive', reason: `Tema ya cubierto por "${duplicate.title}".` };
  const body = postText(post);
  if (hasBreakingImmediateEffectSignal(body)) return { decision: 'normal', reason: 'Posible aviso de servicio; sin evaluación editorial no se eleva a última hora.' };
  if ((hasFeaturedPublicImpactSignal(body) || hasFeaturedEducationalOpportunitySignal(body)) && !(hasRoutineSchoolFundingTopic(body) && !hasBreakingImmediateEffectSignal(body))) {
    return { decision: 'normal', reason: 'Interés público; pendiente de evaluación para un alcance superior.' };
  }
  if (hasNormalDistributionSignal(body)) return { decision: 'normal', reason: 'Pauta publicable con email, push y distribución social ordinaria, sin Feed.' };
  return { decision: 'silent', reason: 'Pauta publicable, pero sin suficiente interés para amplificación automática.' };
}

async function loadPost(pool, id) {
  const { rows } = await pool.query(
    `
    select id, slug, title, subtitle, summary, content, category, tags, status, image_url, is_breaking, is_featured, published_at, created_at, deleted_at, editorial_meta
    from public.posts
    where id = $1
    limit 1
    `,
    [id],
  );
  return rows[0] || null;
}

async function findDuplicatePost(pool, post) {
  const { rows } = await pool.query(
    `
    select id, slug, title, subtitle, summary, category, tags, status, published_at, created_at, editorial_meta
    from public.posts
    where id <> $1
      and deleted_at is null
      and status in ('published'::public.post_status, 'scheduled'::public.post_status, 'pending_review'::public.post_status, 'draft'::public.post_status)
      and coalesce(published_at, created_at) >= now() - interval '21 days'
    order by coalesce(published_at, created_at) desc
    limit 120
    `,
    [post.id],
  );
  const currentText = postText(post);
  return rows.find((row) => strongDuplicate(currentText, postText(row))) || null;
}

function parseJsonObject(value) {
  const raw = String(value || '').trim();
  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return {};
    try {
      return JSON.parse(match[0]);
    } catch {
      return {};
    }
  }
}

async function askOpenAiForDecision(post) {
  if (!OPENAI_API_KEY) return null;
  const body = postText(post).slice(0, 6500);
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: OPENAI_CHAT_MODEL,
      reasoning_effort: OPENAI_REASONING_EFFORT,
      messages: [
        {
          role: 'system',
          content: 'Eres el editor de alcance de AS Noticias. Devuelve solo JSON valido. No escribas explicaciones fuera del JSON.',
        },
        {
          role: 'user',
          content: `Decide el alcance de esta noticia ya publicada desde automatización editorial.

Definiciones obligatorias:
- "featured": solo si hay alto impacto publico, relevancia social clara o gran interes general. Debe ser una excepcion, no una salida habitual.
- "breaking": solo si es un acontecimiento factual urgente de ultima hora que exige publicacion inmediata porque altera ahora la rutina o el entendimiento del publico sobre un evento en curso.
- "normal": noticia comun con email, push y distribucion social ordinaria ligera (stories, WhatsApp, X/Threads), sin Feed.
- "silent": queda publicada en el portal sin notificaciones ni redes.
- "archive": debe archivarse por duplicada, floja, fuera de cobertura, poco sustentada o no merecer publicacion.

Reglas:
- Se muy restrictivo con Feed: si dudas entre normal y featured, elige normal; si dudas entre silent y normal, elige silent.
- Excepcion a la duda silent/normal: una noticia local verificada sobre seguridad ciudadana, Guardia Civil, policia, patrullas, vigilancia, trafico, colegios, salud, servicios publicos o afectacion vecinal debe ser al menos "normal", salvo que sea duplicada, floja, antigua o fuera de cobertura.
- No uses featured para noticias rutinarias, curiosas, municipales ordinarias, subvenciones/ayudas corrientes, agenda menor, cartelera o comunicados sin consecuencia publica fuerte.
- Planes, ayudas, subvenciones o financiacion publica rutinaria para colegios/institutos/calor/climatizacion no son featured ni breaking salvo urgencia, cierre, riesgo inmediato o cambio excepcional confirmado.
- En caso de duda, baja el alcance.
- No marques breaking por importancia general: debe haber urgencia factual y efecto inmediato.
- Una fecha de publicación del portal reciente no convierte un anuncio anterior en última hora. No eleves por palabras aisladas como alerta, familias, colegio o policía.
- Una convocatoria cancelada no puede difundirse como vigente. Archívala si no contiene otra información útil actual.

Hora actual: ${new Date().toISOString()}
Fecha de la fuente: ${post.editorial_meta?.sourcePublishedAt || 'desconocida'}

Noticia:
${body}

Responde exactamente:
{"decision":"archive|silent|normal|featured|breaking","reason":"motivo editorial breve","confidence":0.0}`,
        },
      ],
      response_format: { type: 'json_object' },
    }),
  });
  if (!response.ok) return null;
  const payload = await response.json();
  const parsed = parseJsonObject(payload.choices?.[0]?.message?.content || '{}');
  return {
    decision: String(parsed.decision || '').trim().toLowerCase(),
    reason: text(parsed.reason || ''),
    confidence: Number(parsed.confidence || 0),
  };
}

async function decideReach(pool, post) {
  if (!post.image_url || /^generated/.test(String(post.editorial_meta?.coverImageSource || ''))) {
    return { decision: 'archive', reason: 'Portada ausente o creada con IA: requiere una fotografía real antes de distribuir.' };
  }
  const duplicate = await findDuplicatePost(pool, post);
  const heuristic = heuristicDecision(post, duplicate);
  if (duplicate) return { ...heuristic, duplicate };
  const ai = await askOpenAiForDecision(post);
  if (!ai?.decision) return { ...heuristic, duplicate: null };
  const clamped = clampDecision(ai.decision, post);
  return {
    decision: clamped,
    reason: ai.reason || heuristic.reason,
    confidence: Number.isFinite(ai.confidence) ? ai.confidence : 0,
    duplicate: null,
  };
}

function socialPlatformsForChannels(channels, post) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  const videoUrl = meta.generatedReelUrl || meta.reelUrl || meta.videoUrl || meta.publicVideoUrl || '';
  return Object.entries(SOCIAL_PLATFORM_BY_CHANNEL)
    .filter(([channel, platform]) => channels[channel] === true && (platform !== 'youtube_video' && platform !== 'tiktok_video' || videoUrl))
    .map(([, platform]) => platform);
}

async function queueSocialPublications(pool, post, channels) {
  const platforms = socialPlatformsForChannels(channels, post);
  if (!platforms.length) return 0;
  const { rowCount } = await pool.query(
    `
    insert into public.portal_social_publications (post_id, platform)
    select $1::uuid, unnest($2::text[])::text
    on conflict (post_id, platform) do nothing
    `,
    [post.id, platforms],
  );
  return rowCount || 0;
}

async function skipQueuedSocialPublications(pool, postId, reason) {
  await pool.query(
    `
    update public.portal_social_publications
    set status = 'skipped'::public.portal_social_publication_status,
        last_error = $2,
        updated_at = now()
    where post_id = $1
      and status in ('pending'::public.portal_social_publication_status, 'failed'::public.portal_social_publication_status)
    `,
    [postId, reason.slice(0, 1000)],
  );
}

async function notifyPost(postId) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return { skipped: 'supabase_env_missing' };
  const response = await fetch(`${SUPABASE_URL}/functions/v1/notify-new-post`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ post_id: postId, force: true }),
  });
  return response.json().catch(() => ({ skipped: `notify_response_${response.status}` }));
}

function getPostTerritory(post) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  return text(meta.territory || '');
}

function reelSuggestionSourceUrl(post) {
  const slug = text(post?.slug);
  if (slug) return `${PORTAL_ORIGIN}/noticia/${slug}#breaking-reel`;
  return `${PORTAL_ORIGIN}/breaking-reel/${post.id}`;
}

async function upsertBreakingReelSuggestion(pool, post) {
  const sourceUrl = reelSuggestionSourceUrl(post);
  const channels = {
    instagram_reel: true,
    instagram_feed: false,
    youtube: true,
    tiktok: true,
    x_twitter: false,
    linkedin: false,
    threads: false,
    facebook: true,
  };
  const generationOptions = {
    mode: 'now',
    source: 'breaking_distribution_audit',
    trigger: 'breaking_reel',
    generatedFromPostId: post.id,
    articleSlug: post.slug || '',
    channels,
    reelTemplate: 'breaking',
  };
  const { rows } = await pool.query(
    `
    insert into public.editorial_suggestions
      (title, summary, category, source_name, source_url, source_published_at, territory, score, status, reason, tags, content_kind, attachment_urls, attachment_names, attachment_kinds, generation_status, generated_post_id, generation_options)
    values
      ($1, $2, $3, $4, $5, $6, $7, 100, 'accepted', $8, $9::text[], 'reels', $10::text[], $11::text[], $12::text[], 'idle', $13::uuid, $14::jsonb)
    on conflict (lower(source_url)) where source_url <> '' do update
    set title = excluded.title,
        summary = excluded.summary,
        category = excluded.category,
        source_published_at = excluded.source_published_at,
        territory = excluded.territory,
        reason = excluded.reason,
        tags = excluded.tags,
        content_kind = 'reels',
        attachment_urls = excluded.attachment_urls,
        attachment_names = excluded.attachment_names,
        attachment_kinds = excluded.attachment_kinds,
        generated_post_id = excluded.generated_post_id,
        generation_options = coalesce(public.editorial_suggestions.generation_options, '{}'::jsonb) || excluded.generation_options,
        generation_status = case
          when public.editorial_suggestions.generation_status in ('running', 'completed') then public.editorial_suggestions.generation_status
          else 'idle'
        end,
        updated_at = now()
    returning id, generation_status, generated_reel_url
    `,
    [
      post.title,
      post.summary || post.subtitle || post.title,
      post.category || 'noticias',
      'AS Noticias',
      sourceUrl,
      post.published_at || post.created_at || new Date().toISOString(),
      getPostTerritory(post),
      `Reel automático por breaking news del post ${post.id}.`,
      Array.from(new Set([...(Array.isArray(post.tags) ? post.tags : []), 'breaking', 'reels'].filter(Boolean))),
      post.image_url ? [post.image_url] : [],
      post.image_url ? ['Portada de la noticia'] : [],
      post.image_url ? ['image/jpeg'] : [],
      post.id,
      JSON.stringify(generationOptions),
    ],
  );
  return rows[0] || null;
}

async function dispatchReelsWorkflow(suggestionId) {
  if (!suggestionId) return { skipped: 'missing_reel_suggestion_id' };
  if (!GITHUB_DISPATCH_TOKEN) return { skipped: 'github_dispatch_token_missing' };
  const response = await fetch(
    `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/actions/workflows/${GITHUB_REELS_WORKFLOW}/dispatches`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${GITHUB_DISPATCH_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'AS-Noticias-Reach-Audit',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        ref: GITHUB_REF,
        inputs: {
          suggestion_id: suggestionId,
          dry_run: 'false',
        },
      }),
    },
  );
  if (!response.ok) {
    return { skipped: `github_dispatch_failed_${response.status}`, error: (await response.text()).slice(0, 500) };
  }
  return { dispatched: true, workflow: GITHUB_REELS_WORKFLOW, suggestionId };
}

async function ensureBreakingReel(pool, post) {
  const suggestion = await upsertBreakingReelSuggestion(pool, post);
  if (!suggestion?.id) return { skipped: 'reel_suggestion_not_created' };
  if (suggestion.generation_status === 'completed' && suggestion.generated_reel_url) {
    return { skipped: 'reel_already_completed', suggestionId: suggestion.id, reelUrl: suggestion.generated_reel_url };
  }
  if (suggestion.generation_status === 'running') {
    return { skipped: 'reel_already_running', suggestionId: suggestion.id };
  }
  return dispatchReelsWorkflow(suggestion.id);
}

async function applyDecision(pool, post, decision) {
  const finalDecision = clampDecision(decision.decision, post);
  const channels = channelsForDecision(finalDecision);
  const nextStatus = finalDecision === 'archive' ? 'archived' : post.status;
  const nextMeta = {
    ...(post.editorial_meta || {}),
    editorialDistribution: finalDecision === 'archive' ? 'silent' : finalDecision,
    publicationChannels: channels,
    publicationClassification: {
      ...((post.editorial_meta || {}).publicationClassification || {}),
      isBreaking: finalDecision === 'breaking',
      isFeatured: finalDecision === 'featured' || finalDecision === 'breaking',
      pendingReachAudit: false,
    },
    distributionAudit: {
      ...((post.editorial_meta || {}).distributionAudit || {}),
      status: 'completed',
      decision: finalDecision,
      reason: decision.reason || '',
      confidence: Number.isFinite(decision.confidence) ? decision.confidence : null,
      auditedAt: new Date().toISOString(),
      model: OPENAI_API_KEY ? OPENAI_CHAT_MODEL : 'heuristic',
      duplicatePostId: decision.duplicate?.id || null,
      duplicatePostTitle: decision.duplicate?.title || null,
    },
  };
  const isBreaking = finalDecision === 'breaking';
  const isFeatured = finalDecision === 'featured' || finalDecision === 'breaking';

  const { rows } = await pool.query(
    `
    update public.posts
    set status = $2::public.post_status,
        is_breaking = $3,
        is_featured = $4,
        editorial_meta = $5::jsonb,
        updated_at = now()
    where id = $1
    returning id, slug, title, status, is_breaking, is_featured, editorial_meta
    `,
    [post.id, nextStatus, isBreaking, isFeatured, JSON.stringify(nextMeta)],
  );
  const updated = rows[0];
  if (finalDecision === 'archive') {
    await skipQueuedSocialPublications(pool, post.id, `Arquivado pela auditoria de alcance: ${decision.reason || finalDecision}`);
    return { updated, queued: 0, notified: { skipped: 'archived' } };
  }
  const queued = await queueSocialPublications(pool, { ...post, editorial_meta: nextMeta }, channels);
  const notified = channels.push || channels.email ? await notifyPost(post.id) : { skipped: 'notifications_not_enabled_for_reach_decision' };
  const reel = finalDecision === 'breaking' ? await ensureBreakingReel(pool, { ...post, ...updated, editorial_meta: nextMeta }) : { skipped: 'not_breaking' };
  if (finalDecision === 'breaking') {
    const patchedMeta = {
      ...nextMeta,
      distributionAudit: {
        ...nextMeta.distributionAudit,
        breakingReel: reel,
      },
    };
    const { rows: patchedRows } = await pool.query(
      `
      update public.posts
      set editorial_meta = $2::jsonb,
          updated_at = now()
      where id = $1
      returning id, slug, title, status, is_breaking, is_featured, editorial_meta
      `,
      [post.id, JSON.stringify(patchedMeta)],
    );
    return { updated: patchedRows[0] || updated, queued, notified, reel };
  }
  return { updated, queued, notified, reel };
}

async function main() {
  const manifest = await readManifest().catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });

  const pool = getPool();
  try {
    // Recover today's pending audits even if generation stopped before writing its manifest.
    const { rows: pending } = await pool.query(`
      select id from public.posts
      where status = 'published' and deleted_at is null
        and editorial_meta->'distributionAudit'->>'status' = 'pending'
        and (published_at at time zone 'Europe/Madrid')::date = (now() at time zone 'Europe/Madrid')::date
      order by published_at asc limit 5
    `);
    const ids = [...new Set([...(manifest?.id && !manifest.skipped ? [manifest.id] : []), ...pending.map(row => row.id)])];
    for (const id of ids) {
    const post = await loadPost(pool, id);
    if (!post || post.deleted_at || post.status !== 'published') {
      console.log('Auditoria de alcance ignorada: post nao publicado ou removido.');
      continue;
    }
    const audit = post.editorial_meta?.distributionAudit;
    if (!audit || audit.status !== 'pending') {
      console.log('Auditoria de alcance ignorada: post nao esta pendente de auditoria.');
      continue;
    }
    const decision = await decideReach(pool, post);
    const result = await applyDecision(pool, post, decision);
    console.log(JSON.stringify({
      postId: post.id,
      title: post.title,
      decision: result.updated?.editorial_meta?.distributionAudit?.decision,
      reason: result.updated?.editorial_meta?.distributionAudit?.reason,
      queuedSocialPublications: result.queued,
      notification: result.notified?.skipped || { sent: result.notified?.sent || 0, pushSent: result.notified?.pushSent || 0 },
      breakingReel: result.reel,
    }, null, 2));
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
