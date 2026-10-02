import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';

const requireModule = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FFMPEG = process.env.FFMPEG_PATH || requireModule('ffmpeg-static');
const FFPROBE = process.env.FFPROBE_PATH || requireModule('ffprobe-static').path;
const SUPABASE_URL = readEnv('SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL').replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const OPENAI_API_KEY = readEnv('OPENAI_API_KEY');
const ELEVENLABS_API_KEY = readEnv('ELEVENLABS_API_KEY', 'ASNOTICIAS_ELEVENLABS_API_KEY');
const NEWS_ELEVENLABS_VOICE_ID = readEnv('ASNOTICIAS_NEWS_ELEVENLABS_VOICE_ID') || 'EXAVITQu4vr4xnSDxMaL';
const CULTURE_ELEVENLABS_VOICE_ID = readEnv('ASNOTICIAS_CULTURE_ELEVENLABS_VOICE_ID') || 'TX3LPaxmHKxFdv7VOQHJ';
const ELEVENLABS_MODEL_ID = readEnv('ELEVENLABS_MODEL_ID') || 'eleven_multilingual_v2';
const OPENAI_TTS_MODEL = readEnv('OPENAI_TTS_MODEL') || 'gpt-4o-mini-tts';
const OPENAI_TTS_VOICE = readEnv('OPENAI_TTS_VOICE') || 'alloy';
const INSTAGRAM_PUBLISH_URL = normalizeConfiguredUrl(
  readEnv('PORTAL_INSTAGRAM_PUBLISH_URL'),
  'https://app.oformi.com.br/api/external/as-noticias/instagram/publish',
);
const INSTAGRAM_PUBLISH_TOKEN = readEnv('PORTAL_INSTAGRAM_PUBLISH_TOKEN', 'ASNOTICIAS_INSTAGRAM_PUBLISH_TOKEN');
const YOUTUBE_PUBLISH_URL = normalizeConfiguredUrl(
  readEnv('ASNOTICIAS_YOUTUBE_PUBLISH_URL', 'YOUTUBE_PUBLISH_URL'),
  'https://formi-web.onrender.com/api/external/as-noticias/youtube/publish',
);
const YOUTUBE_PUBLISH_TOKEN = readEnv('ASNOTICIAS_YOUTUBE_PUBLISH_TOKEN', 'YOUTUBE_PUBLISH_TOKEN');
const LINKEDIN_PUBLISH_URL = normalizeConfiguredUrl(
  readEnv('ASNOTICIAS_LINKEDIN_PUBLISH_URL', 'LINKEDIN_PUBLISH_URL'),
  'https://app.oformi.com.br/api/external/as-noticias/linkedin/publish',
);
const THREADS_PUBLISH_URL = normalizeConfiguredUrl(
  readEnv('ASNOTICIAS_THREADS_PUBLISH_URL', 'THREADS_PUBLISH_URL'),
  'https://app.oformi.com.br/api/external/as-noticias/threads/publish',
);
const FACEBOOK_PUBLISH_URL = normalizeConfiguredUrl(
  readEnv('ASNOTICIAS_FACEBOOK_PUBLISH_URL', 'FACEBOOK_PUBLISH_URL'),
  'https://app.oformi.com.br/api/external/as-noticias/facebook/publish',
);
const X_TWITTER_PUBLISH_URL = normalizeConfiguredUrl(
  readEnv(
    'ASNOTICIAS_X_PUBLISH_URL',
    'PORTAL_X_PUBLISH_URL',
    'ASNOTICIAS_TWITTER_PUBLISH_URL',
    'PORTAL_TWITTER_PUBLISH_URL',
  ),
  'https://app.oformi.com.br/api/external/as-noticias/x/publish',
);
const X_TWITTER_PUBLISH_TOKEN = readEnv(
  'ASNOTICIAS_X_PUBLISH_TOKEN',
  'PORTAL_X_PUBLISH_TOKEN',
  'ASNOTICIAS_TWITTER_PUBLISH_TOKEN',
  'PORTAL_TWITTER_PUBLISH_TOKEN',
);
const X_TWITTER_OAUTH1_CREDENTIALS_URL = normalizeConfiguredUrl(
  readEnv('ASNOTICIAS_X_OAUTH1_CREDENTIALS_URL', 'PORTAL_X_OAUTH1_CREDENTIALS_URL'),
  'https://app.oformi.com.br/api/external/as-noticias/x/oauth1-credentials',
);
const X_TWITTER_OAUTH1_CREDENTIALS_KEY = readEnv(
  'ASNOTICIAS_X_OAUTH1_CREDENTIALS_KEY',
  'PORTAL_X_OAUTH1_CREDENTIALS_KEY',
  'FORMI_EXTERNAL_KEY',
);
const X_TWITTER_CONSUMER_KEY = readEnv('ASNOTICIAS_X_CONSUMER_KEY', 'PORTAL_X_CONSUMER_KEY', 'TWITTER_CONSUMER_KEY');
const X_TWITTER_CONSUMER_SECRET = readEnv('ASNOTICIAS_X_CONSUMER_SECRET', 'PORTAL_X_CONSUMER_SECRET', 'TWITTER_CONSUMER_SECRET');
const X_TWITTER_OAUTH1_ACCESS_TOKEN = readEnv(
  'ASNOTICIAS_X_OAUTH1_ACCESS_TOKEN',
  'PORTAL_X_OAUTH1_ACCESS_TOKEN',
  'ASNOTICIAS_X_ACCESS_TOKEN',
  'TWITTER_ACCESS_TOKEN',
);
const X_TWITTER_OAUTH1_ACCESS_SECRET = readEnv(
  'ASNOTICIAS_X_OAUTH1_ACCESS_SECRET',
  'PORTAL_X_OAUTH1_ACCESS_SECRET',
  'TWITTER_ACCESS_TOKEN_SECRET',
);
const X_TWITTER_REQUEST_TIMEOUT_MS = Number(readEnv('ASNOTICIAS_X_REQUEST_TIMEOUT_MS', 'PORTAL_X_REQUEST_TIMEOUT_MS')) || 7000;
const STORRITO_API_BASE_URL = normalizeConfiguredUrl(
  readEnv('STORRITO_API_BASE_URL', 'ASNOTICIAS_STORRITO_API_BASE_URL'),
  'https://bac86bf2-08d4-4749-9374-cfe6791156ae.storrito.com/api/v1',
).replace(/\/+$/, '');
const STORRITO_API_TOKEN = readEnv('STORRITO_API_TOKEN', 'ASNOTICIAS_STORRITO_API_TOKEN');
const STORRITO_TIKTOK_ACCOUNT_ID = readEnv('ASNOTICIAS_STORRITO_TIKTOK_ACCOUNT_ID', 'STORRITO_TIKTOK_ACCOUNT_ID', 'ASNOTICIAS_TIKTOK_ACCOUNT_ID');
const STORRITO_TIKTOK_PUBLIC_PRIVACY = 'PUBLIC_TO_EVERYONE';
let DRY_RUN = readEnv('ASNOTICIAS_REEL_DRY_RUN') === '1';
const SUGGESTION_ID = readEnv('MANUAL_SUGGESTION_ID', 'SUGGESTION_ID');
const OUTPUT_DIR = path.join(ROOT, '.asnoticias-portal', 'reels', SUGGESTION_ID || `manual-${Date.now()}`);
const MAX_SECONDS = Number.parseInt(process.env.ASNOTICIAS_REEL_MAX_SECONDS || '60', 10);
const TARGET_SECONDS = Math.min(Math.max(20, Number.parseInt(process.env.ASNOTICIAS_REEL_TARGET_SECONDS || '44', 10)), MAX_SECONDS);
const POST_VIDEOS_BUCKET = 'post-videos';
const COMMAND_TIMEOUT_MS = Number.parseInt(process.env.ASNOTICIAS_REEL_COMMAND_TIMEOUT_MS || '720000', 10);
const REEL_FOLLOW_CTA = 'Para más noticias como esta, sigue nuestro perfil.';
const PORTAL_ORIGIN = (readEnv('PORTAL_PUBLIC_URL', 'SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');
const PORTAL_SOCIAL_COMPANY_UID = readEnv('PORTAL_SOCIAL_COMPANY_UID') || 'D_ABDETNpc';
let xOAuth1CredentialsCache = null;
let cachedStorritoTikTokAccountId = '';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

function normalizeConfiguredUrl(value, fallback = '') {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  const candidate = raw.match(/https?:\/\/[^\s\])"'<>]+/i)?.[0] || raw;
  try {
    return new URL(candidate).toString();
  } catch {
    return fallback;
  }
}

function absolutePortalUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${PORTAL_ORIGIN}${raw.startsWith('/') ? raw : `/${raw}`}`;
}

function escapeHtmlAttribute(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function run(command, args, label) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    timeout: COMMAND_TIMEOUT_MS,
  });
  if (result.error) {
    throw new Error(`${label} failed: ${result.error.message}\n${result.stdout || ''}\n${result.stderr || ''}`.slice(0, 4000));
  }
  if (result.status !== 0) {
    throw new Error(`${label} failed\n${result.stdout || ''}\n${result.stderr || ''}`.slice(0, 4000));
  }
  return result.stdout || '';
}

function slugify(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'reel-asnoticias';
}

function compactText(value, max = 5000) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function stripUrls(value) {
  return String(value || '').replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim();
}

function looksLikeRawPrompt(value) {
  const text = String(value || '');
  const normalized = normalizeText(text);
  const urlCount = (text.match(/https?:\/\//gi) || []).length;
  return urlCount > 0
    || /\b(vamos|gerar|noticia|materia|mat[eé]ria|principalmente|prompt|instagram\.com|instagra)\b/i.test(normalized);
}

function compactAtWord(value, max = 58) {
  const text = compactText(value, max + 40);
  if (text.length <= max) return text;
  const sliced = text.slice(0, max).replace(/\s+\S*$/, '').replace(/[,:;.-]+$/, '').trim();
  return sliced || text.slice(0, max).trim();
}

function shortReelHeadline(value, suggestion) {
  const text = compactText(value || suggestion?.title || '', 140);
  if (looksLikeRawPrompt(text)) return '';
  if (/archena/i.test(text) && /ceuta/i.test(text)) return 'Archena apoya a Ceuta y exige respuestas';
  if (/rechaza/i.test(text) && /migr/i.test(text)) return 'Archena rechaza el traslado de migrantes';
  return compactAtWord(text, 58);
}

function reelTemplateKind(suggestion) {
  const template = normalizeText(suggestion?.generation_options?.reelTemplate || suggestion?.generation_options?.template || '');
  if (template.includes('cultura') || template.includes('artista') || template.includes('culture') || template.includes('artist')) return 'culture';
  return 'news';
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const CORE_TERRITORIES = [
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
  'Región de Murcia',
  'España',
  'Europa',
];

const TERRITORY_COLORS = {
  archena: '#7c3aed',
  abaran: '#16a34a',
  blanca: '#16a34a',
  cieza: '#16a34a',
  ricote: '#16a34a',
  ojos: '#16a34a',
  ulea: '#16a34a',
  'villanueva del rio segura': '#16a34a',
  ceuti: '#16a34a',
  lorqui: '#16a34a',
  'molina de segura': '#16a34a',
  alguazas: '#16a34a',
  'las torres de cotillas': '#16a34a',
  murcia: '#0ea5e9',
  'region de murcia': '#0284c7',
  espana: '#2563eb',
  europa: '#1d4ed8',
};

const CATEGORY_CHIPS = [
  ['Última hora', '#ef0000', /\b(última hora|ultima hora|urgente|breaking|alerta inmediata)\b/i],
  ['Tendencia', '#db2777', /\b(tendencia|trend|viral|gen ?z|generaci[oó]n z)\b/i],
  ['Sucesos', '#b91c1c', /\b(suceso|guardia civil|polic[ií]a|detenido|incendio|rescate|accidente|emergencia)\b/i],
  ['Deporte', '#f97316', /\b(deporte|f[uú]tbol|club|campeonato|carrera|liga|torneo)\b/i],
  ['Salud', '#0ea5e9', /\b(salud|sanidad|hospital|centro de salud|farmacia)\b/i],
  ['Comercio', '#16a34a', /\b(comercio|empresa|empleo|hosteler[ií]a|turismo|mercado|factura|suministro)\b/i],
  ['Música', '#c026d3', /\b(dj|m[uú]sica|musical|concierto|grupo|banda|festival musical|sesi[oó]n|set)\b/i],
  ['Cultura', '#9333ea', /\b(cultura|fiesta|artista|cine|agenda|teatro|patrimonio)\b/i],
  ['Política', '#dc2626', /\b(pol[ií]tica|gobierno|alcald|concejal|pleno|asamblea|ministro|s[aá]nchez)\b/i],
  ['Noticia', '#087ea4', /./],
];

const TERRITORY_RULES = [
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
  ['Región de Murcia', /\b(cartagena|lorca|yecla|jumilla|[aá]guilas|alcantarilla|mazarr[oó]n|san javier|san pedro del pinatar|los alc[aá]zares|torre pacheco|fuente [aá]lamo|totana|alhama de murcia|caravaca|ceheg[ií]n|bullas|mula|pliego|albudeite|campos del r[ií]o|calasparra|moratalla|fortuna|abanilla|santomera|beniel|puerto lumbreras|la uni[oó]n|cabo de palos|mar menor|la manga)\b/i],
  ['Región de Murcia', /\bregi[oó]n de murcia\b|\bcarm\b|\basamblea regional\b|\bgobierno regional\b|\bcosta de murcia\b|\blitoral de la regi[oó]n\b/i],
  ['España', /\bespa[ñn]a\b|\bgobierno de espa[ñn]a\b|\bmallorca\b|\bvalencia\b|\bmadrid\b|\bbarcelona\b/i],
  ['Europa', /\beuropa\b|\buni[oó]n europea\b|\bbruselas\b|\bcomisi[oó]n europea\b/i],
];

function normalizeTerritoryLabel(value, context = '') {
  const raw = compactText(value, 80);
  const key = normalizeText(raw).replace(/[^a-z0-9]+/g, ' ').trim();
  if (key === 'ceuti' && /\bceuta\b|\bceut[ií]es\b/i.test(context) && !/\b(?:ayuntamiento de ceut[ií]|ceut[ií]\s*,?\s*(?:murcia|regi[oó]n de murcia)|ceutimurcia|prensaytoceuti|ceuti\.es|murcia\.com\/ceuti)\b/i.test(context)) {
    return 'España';
  }
  const exact = CORE_TERRITORIES.find((territory) => (
    normalizeText(territory).replace(/[^a-z0-9]+/g, ' ').trim() === key
  ));
  if (exact) return exact;
  const haystack = `${raw} ${context}`;
  for (const [label, pattern] of TERRITORY_RULES) {
    if (pattern.test(haystack)) return label;
  }
  return '';
}

function isTerritoryChip(label) {
  return Boolean(normalizeTerritoryLabel(label, label));
}

function categoryChipFor(suggestion, brief, prompt) {
  const text = `${suggestion?.category || ''} ${suggestion?.title || ''} ${brief?.headline || ''} ${prompt || ''}`;
  const explicitCategory = normalizeText(suggestion?.category || '');
  const categoryByName = {
    sucesos: ['Sucesos', '#b91c1c'],
    deporte: ['Deporte', '#f97316'],
    salud: ['Salud', '#0ea5e9'],
    comercio: ['Comercio', '#16a34a'],
    cultura: ['Cultura', '#9333ea'],
    entretenimiento: ['Cultura', '#9333ea'],
    politica: ['Política', '#dc2626'],
    noticias: ['Noticia', '#087ea4'],
    reels: ['Noticia', '#087ea4'],
    musica: ['Música', '#c026d3'],
    opinion: ['Opinión', '#7c2d12'],
    curiosidade: ['Curiosidad', '#7c3aed'],
    curiosidad: ['Curiosidad', '#7c3aed'],
  }[explicitCategory];
  if (categoryByName) return { label: categoryByName[0], color: categoryByName[1] };
  const match = CATEGORY_CHIPS.find(([, , pattern]) => pattern.test(text));
  return { label: match[0], color: match[1] };
}

function hasExplicitCategoryChip(suggestion) {
  const explicitCategory = normalizeText(suggestion?.category || '');
  return new Set([
    'sucesos',
    'deporte',
    'salud',
    'comercio',
    'cultura',
    'entretenimiento',
    'politica',
    'noticias',
    'reels',
    'musica',
    'opinion',
    'curiosidade',
    'curiosidad',
  ]).has(explicitCategory);
}

function sanitizeReelChips(brief, suggestion, prompt) {
  const generatedTerritory = (Array.isArray(brief?.chips) ? brief.chips : [])
    .map((chip) => normalizeTerritoryLabel(chip?.label || '', ''))
    .find(Boolean) || '';
  const territory = normalizeTerritoryLabel(suggestion?.territory || '', '') || generatedTerritory;
  const territoryKey = normalizeText(territory).replace(/[^a-z0-9]+/g, ' ').trim();
  const territoryChip = territory
    ? { label: territory, color: TERRITORY_COLORS[territoryKey] || '#2563eb' }
    : null;
  const categoryChip = categoryChipFor(suggestion, brief, prompt);
  const generatedCategory = (Array.isArray(brief?.chips) ? brief.chips : [])
    .map((chip) => ({
      label: compactText(chip?.label, 18),
      color: /^#[0-9a-f]{6}$/i.test(String(chip?.color || '')) ? chip.color : '#087ea4',
    }))
    .find((chip) => chip.label && !isTerritoryChip(chip.label) && !/^última hora$/i.test(chip.label));
  const isBreaking = Boolean(suggestion?.is_breaking)
    || /\b(última hora|ultima hora|urgente|alerta inmediata)\b/i.test(`${suggestion?.title || ''} ${prompt || ''}`);
  const chips = [];
  if (isBreaking) chips.push({ label: 'Última hora', color: '#ef0000' });
  chips.push(hasExplicitCategoryChip(suggestion) ? categoryChip : (generatedCategory || categoryChip));
  if (territoryChip) chips.push(territoryChip);
  const seen = new Set();
  return chips.filter((chip) => {
    const key = normalizeText(chip.label).replace(/[^a-z0-9]+/g, ' ').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
}

function extractPrompt(summary) {
  const text = String(summary || '').trim();
  return text.split(/\n\s*\n/)[0]?.trim() || text;
}

function extractMediaUrls(suggestion) {
  const attachmentUrls = Array.isArray(suggestion.attachment_urls) ? suggestion.attachment_urls : [];
  const directSourceUrls = [suggestion.source_url].filter((url) => (
    /\/post-videos\/|\/post-images\/|\/studio-attachments\/|\.(mp4|mov|m4v|webm|jpe?g|png|webp|avif)(\?|$)/i.test(String(url || ''))
  ));
  const urls = [
    ...attachmentUrls,
    ...directSourceUrls,
  ].map((url) => String(url || '').replace(/[),.;\]]+$/g, '').trim());
  return Array.from(new Set(urls)).filter((url) => /^https?:\/\//i.test(url));
}

function normalizeMediaUrl(value) {
  const url = String(value || '').replace(/[),.;\]]+$/g, '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
}

function isSupportedImageUrl(value) {
  const url = normalizeMediaUrl(value);
  return Boolean(url && /\/post-images\/|\/studio-attachments\/|\.(jpe?g|png|webp|avif)(\?|$)/i.test(url));
}

function extractContentImageUrls(content) {
  const blocks = Array.isArray(content) ? content.map((item) => String(item || '')) : [String(content || '')];
  const urls = [];
  for (const block of blocks) {
    for (const match of block.matchAll(/!\[[^\]]*]\((https?:\/\/[^)\s]+)\)/gi)) urls.push(match[1]);
    for (const match of block.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) urls.push(match[1]);
  }
  return urls.map(normalizeMediaUrl).filter(isSupportedImageUrl);
}

function extractGeneratedPostMediaUrls(post) {
  if (!post) return [];
  const meta = post.editorial_meta && typeof post.editorial_meta === 'object' && !Array.isArray(post.editorial_meta)
    ? post.editorial_meta
    : {};
  const urls = [
    post.image_url,
    ...(Array.isArray(meta.sourceGalleryImages) ? meta.sourceGalleryImages : []),
    ...extractContentImageUrls(post.content),
  ].map(normalizeMediaUrl).filter(isSupportedImageUrl);
  return Array.from(new Set(urls));
}

async function loadSuggestion(supabase) {
  if (!SUGGESTION_ID) throw new Error('MANUAL_SUGGESTION_ID ausente.');
  const { data, error } = await supabase
    .from('editorial_suggestions')
    .select('*')
    .eq('id', SUGGESTION_ID)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(`Pauta nao encontrada: ${SUGGESTION_ID}`);
  return data;
}

async function loadGeneratedPost(supabase, suggestion) {
  const postId = String(suggestion?.generated_post_id || '').trim();
  if (!postId) return null;
  const { data, error } = await supabase
    .from('posts')
    .select('id,title,summary,category,tags,image_url,content,is_breaking,is_featured,editorial_meta,slug,status,deleted_at,published_at')
    .eq('id', postId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

function suggestionForReel(suggestion, generatedPost) {
  if (!generatedPost) return suggestion;
  const meta = generatedPost.editorial_meta && typeof generatedPost.editorial_meta === 'object' && !Array.isArray(generatedPost.editorial_meta)
    ? generatedPost.editorial_meta
    : {};
  const attachmentUrls = Array.from(new Set([
    ...(Array.isArray(suggestion.attachment_urls) ? suggestion.attachment_urls.map(normalizeMediaUrl).filter(Boolean) : []),
    ...extractGeneratedPostMediaUrls(generatedPost),
  ]));
  return {
    ...suggestion,
    title: generatedPost.title || suggestion.title,
    summary: generatedPost.summary || suggestion.summary,
    category: generatedPost.category || suggestion.category,
    territory: meta.territory || suggestion.territory,
    tags: generatedPost.tags || suggestion.tags,
    is_breaking: Boolean(generatedPost.is_breaking),
    is_featured: Boolean(generatedPost.is_featured),
    generated_post_slug: generatedPost.slug || suggestion.generated_post_slug,
    attachment_urls: attachmentUrls,
  };
}

async function updateGeneratedPostReelUrl(supabase, generatedPost, publicUrl, brief) {
  const postId = String(generatedPost?.id || '').trim();
  if (!postId || !publicUrl) return;
  const meta = generatedPost.editorial_meta && typeof generatedPost.editorial_meta === 'object' && !Array.isArray(generatedPost.editorial_meta)
    ? generatedPost.editorial_meta
    : {};
  const nextMeta = {
    ...meta,
    generatedReelUrl: publicUrl,
    generatedReelTitle: brief?.headline || meta.generatedReelTitle || null,
    generatedReelCaption: brief?.caption || meta.generatedReelCaption || null,
    generatedReelUpdatedAt: new Date().toISOString(),
  };
  const { error } = await supabase
    .from('posts')
    .update({ editorial_meta: nextMeta })
    .eq('id', postId);
  if (error) {
    console.warn(`No se pudo actualizar generatedReelUrl del post ${postId}: ${error.message || error}`);
  }
}

async function markSuggestion(supabase, patch) {
  if (!SUGGESTION_ID) return;
  const { error } = await supabase
    .from('editorial_suggestions')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', SUGGESTION_ID);
  if (error) throw error;
}

async function downloadMedia(url, index) {
  const response = await fetch(url, { headers: { Accept: 'video/mp4,video/*,image/*,*/*' } });
  if (!response.ok) throw new Error(`No se pudo descargar el anexo ${index + 1}: ${response.status}`);
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  const isVideo = contentType.includes('video') || /\.(mp4|mov|m4v|webm|mkv|avi|mpeg|mpg|3gp)(\?|$)/i.test(url);
  const isImage = contentType.startsWith('image/') || /\.(jpe?g|png|webp|avif)(\?|$)/i.test(url);
  if (!isVideo && !isImage) {
    throw new Error(`El anexo ${index + 1} no parece imagen ni video (${contentType || 'sin content-type'}).`);
  }
  const extension = isVideo
    ? ((url.match(/\.(mp4|mov|m4v|webm|mkv|avi|mpeg|mpg|3gp)(\?|$)/i)?.[1] || 'mp4').toLowerCase())
    : (/png/i.test(contentType) || /\.png(\?|$)/i.test(url) ? 'png' : /webp/i.test(contentType) || /\.webp(\?|$)/i.test(url) ? 'webp' : 'jpg');
  const file = path.join(OUTPUT_DIR, `input-${String(index + 1).padStart(2, '0')}.${extension}`);
  await fs.writeFile(file, Buffer.from(await response.arrayBuffer()));
  return { file, kind: isVideo ? 'video' : 'image', url };
}

function probeDuration(file) {
  const out = run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nokey=1:noprint_wrappers=1', file], 'ffprobe');
  const duration = Number.parseFloat(out.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`Duracion invalida: ${file}`);
  return duration;
}

function probeVideoDimensions(file) {
  const out = run(FFPROBE, [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0:s=x',
    file,
  ], 'ffprobe dimensions');
  const [width, height] = out.trim().split('x').map((part) => Number.parseInt(part, 10));
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Dimensoes invalidas: ${file}`);
  }
  return { width, height };
}

function normalizeReelVideo(item, index) {
  if (item.kind !== 'video') return item;
  const output = path.join(OUTPUT_DIR, `normalized-${String(index + 1).padStart(2, '0')}.mp4`);
  const before = probeVideoDimensions(item.file);
  const extension = path.extname(item.file).replace(/^\./, '').toLowerCase();
  if (before.width === 1080 && before.height === 1920 && ['mp4', 'm4v'].includes(extension)) {
    run(FFMPEG, [
      '-y',
      '-i', item.file,
      '-map', '0:v:0',
      '-map', '0:a?',
      '-c', 'copy',
      '-movflags', '+faststart',
      output,
    ], 'ffmpeg fast normalize reel attachment');
    console.log(`Anexo de vídeo já estava em 1080x1920; remux rápido aplicado (${path.basename(item.file)})`);
    return { ...item, file: output, normalized: true };
  }
  run(FFMPEG, [
    '-y',
    '-i', item.file,
    '-map', '0:v:0',
    '-map', '0:a?',
    '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,format=yuv420p',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '20',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ar', '48000',
    '-movflags', '+faststart',
    output,
  ], 'ffmpeg normalize reel attachment');
  console.log(`Anexo de vídeo normalizado: ${before.width}x${before.height} -> 1080x1920 (${path.basename(item.file)})`);
  return { ...item, file: output, normalized: true };
}

function montageFilter(items) {
  const perClip = Math.max(4, TARGET_SECONDS / items.length);
  const parts = [];
  const labels = [];
  items.forEach((item, index) => {
    const length = index === items.length - 1
      ? Math.max(4, TARGET_SECONDS - (perClip * index))
      : perClip;
    if (item.kind === 'image') {
      parts.push(`[${index}:v]scale=1200:1920:force_original_aspect_ratio=increase,crop=1080:1920:x='(iw-ow)*(0.5+0.28*sin(PI*t/${length.toFixed(3)}))':y='(ih-oh)/2',trim=duration=${length.toFixed(3)},setpts=PTS-STARTPTS,setsar=1,fps=30[v${index}]`);
    } else {
      const duration = probeDuration(item.file);
      const start = Math.max(0, Math.min(Math.max(0, duration - Math.min(length, duration)), duration * 0.12));
      parts.push(`[${index}:v]trim=start=${start.toFixed(3)}:duration=${length.toFixed(3)},setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30[v${index}]`);
    }
    labels.push(`[v${index}]`);
  });
  parts.push(`${labels.join('')}concat=n=${items.length}:v=1:a=0[v]`);
  parts.push(`anullsrc=channel_layout=stereo:sample_rate=44100:d=${TARGET_SECONDS}[a]`);
  return parts.join(';');
}

async function createMontage(items) {
  const output = path.join(OUTPUT_DIR, 'montage-muted.mp4');
  const inputArgs = items.flatMap((item) => (
    item.kind === 'image'
      ? ['-loop', '1', '-t', String(Math.max(4, TARGET_SECONDS / items.length)), '-i', item.file]
      : ['-stream_loop', '-1', '-i', item.file]
  ));
  const args = ['-y', ...inputArgs, '-filter_complex', montageFilter(items), '-map', '[v]', '-map', '[a]', '-t', String(TARGET_SECONDS), '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', '30', '-b:v', '7000k', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', output];
  run(FFMPEG, args, 'ffmpeg montage');
  return output;
}

function selectMediaItemsForMontage(items) {
  const videos = items.filter((item) => item.kind === 'video');
  const images = items.filter((item) => item.kind === 'image');
  if (!videos.length) return images.slice(0, 8);
  const videoDuration = videos.reduce((total, item) => {
    try {
      return total + probeDuration(item.file);
    } catch {
      return total;
    }
  }, 0);
  if (videoDuration >= TARGET_SECONDS - 0.5) return videos.slice(0, 8);
  return [...videos, ...images].slice(0, 8);
}

async function generateReelBrief(suggestion, prompt) {
  const fallbackHeadline = compactText(stripUrls(suggestion.title), 72) || 'Una noticia con impacto local';
  const generationOptions = suggestion?.generation_options && typeof suggestion.generation_options === 'object'
    ? suggestion.generation_options
    : {};
  const narrationOverride = compactText(generationOptions.reelNarrationOverride || '', 1800);
  const existingHeadline = shortReelHeadline(generationOptions.reelTitle || generationOptions.videoTitle || '', suggestion);
  const existingCaption = compactText(generationOptions.reelCaption || generationOptions.videoCaption || '', 2200);
  const isCulture = reelTemplateKind(suggestion) === 'culture';
  const selectedTerritory = normalizeTerritoryLabel(suggestion?.territory || '', '');
  const narrationLengthRule = TARGET_SECONDS >= 55 || isCulture
    ? 'Narracion de 195 a 215 palabras, pensada para unos 52 a 55 segundos reales despues de acelerar y limpiar pausas.'
    : 'Narracion de 120 a 140 palabras, pensada para al menos 30 segundos reales despues de acelerar y limpiar pausas.';
  const fallback = {
    headline: fallbackHeadline,
    chips: [{ label: 'Tendencia', color: '#db2777' }, { label: 'España', color: '#2563eb' }],
    narration: '',
    caption: '',
  };
  if (narrationOverride && existingHeadline && existingCaption) {
    const brief = {
      headline: existingHeadline,
      chips: fallback.chips,
      narration: narrationOverride,
      caption: normalizeCaption(existingCaption),
    };
    brief.chips = sanitizeReelChips(brief, suggestion, prompt);
    return brief;
  }
  if (!OPENAI_API_KEY) {
    throw new Error('reel_brief_missing_openai');
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: readEnv('OPENAI_TEXT_MODEL', 'OPENAI_CHAT_MODEL') || 'gpt-6-sol',
      reasoning_effort: readEnv('OPENAI_TEXT_REASONING_EFFORT') || 'low',
      messages: [
        {
          role: 'system',
          content: 'No incluyas nombres de fotografos, creditos fotograficos ni proveedores como Pexels en la locucion o el caption. La procedencia visual se conserva solo en los metadatos internos.',
        },
        {
          role: 'system',
          content: `Eres editor de AS Noticias. Devuelve solo JSON valido. Escribe en castellano de España. Para reels: tono periodistico, natural, directo, algo polemico si el tema lo pide, sin inventar fuentes ni datos concretos no dados. Headline: 6 a 9 palabras, maximo 58 caracteres, no copiar titulos largos, no cortar palabras ni fechas. Chips: incluye un chip de tema y, si el material lo sustenta claramente, un chip de territorio real; no uses "Interés general" como chip. ${narrationLengthRule} Regla master de locucion: la narracion debe cerrar siempre con un CTA claro para seguir el perfil, por ejemplo "${REEL_FOLLOW_CTA}". Puede sonar natural, pero debe estar al final y no puede omitirse. Caption: un parrafo, linea en blanco, CTA para seguir, linea en blanco, exactamente 5 hashtags incluyendo #asnoticias y #archenaseguranoticias.`,
        },
        {
          role: 'user',
          content: `Pauta de reel:\nTitulo: ${suggestion.title}\nTerritorio seleccionado: ${selectedTerritory || 'sin territorio seleccionado'}\nCategoria: ${suggestion.category || 'tendencia'}\nPrompt: ${prompt}\n\nDevuelve JSON con headline, chips[{label,color}], narration, caption.`,
        },
      ],
      response_format: { type: 'json_object' },
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`OpenAI reel brief falhou (${response.status}). ${JSON.stringify(data).slice(0, 500)}`);
  const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{}');
  const rawCaption = compactText(parsed.caption, 2200);
  const narration = narrationOverride || compactText(parsed.narration, 1800);
  const caption = normalizeCaption(rawCaption);
  const headline = shortReelHeadline(parsed.headline || '', suggestion);
  if (!headline || looksLikeRawPrompt(headline)) {
    throw new Error('reel_brief_invalid_headline');
  }
  if (!rawCaption || !narration || (!narrationOverride && looksLikeRawPrompt(narration)) || looksLikeRawPrompt(caption)) {
    throw new Error('reel_brief_invalid_raw_prompt_leak');
  }
  const brief = {
    headline,
    chips: Array.isArray(parsed.chips) && parsed.chips.length ? parsed.chips.slice(0, 3).map((chip) => ({
      label: compactText(chip.label, 18),
      color: /^#[0-9a-f]{6}$/i.test(String(chip.color || '')) ? chip.color : '#087ea4',
    })) : fallback.chips,
    narration,
    caption,
  };
  brief.chips = sanitizeReelChips(brief, suggestion, prompt);
  return brief;
}

function normalizeCaption(value) {
  const text = String(value || '').replace(/\r/g, '').trim();
  const parts = text.split(/\n{2,}/).map((part) => stripCaptionBoilerplate(part)).filter(Boolean);
  const body = parts.find((part) => !/^#/.test(part)) || 'Nueva noticia de AS Noticias con impacto local.';
  const cta = REEL_FOLLOW_CTA;
  const detectedTags = Array.from(new Set((text.match(/#[\p{L}\p{N}_]+/gu) || [])
    .map((tag) => tag.toLowerCase())));
  const hashtags = uniqueHashtags([
    '#asnoticias',
    '#archenaseguranoticias',
    ...detectedTags,
    ...captionFallbackHashtags(`${text} ${body}`),
  ]).slice(0, 5);
  return `${body}\n\n${cta}\n\n${hashtags.join(' ')}`;
}

function stripCaptionBoilerplate(value) {
  return String(value || '')
    // Photo provenance belongs in internal image metadata, not social copy.
    .replace(/(?:^|(?<=[.!?])\s+|\n+)(?:fotograf[ií]a(?:\s+real)?(?:\s+de\s+recurso)?|foto|imagen(?:\s+de\s+recurso)?|cr[eé]dito(?:s)?(?:\s+fotogr[aá]fico(?:s)?)?)\s*:\s*[^\n.!?]+\.?/giu, ' ')
    .replace(/#[\p{L}\p{N}_]+/gu, ' ')
    .replace(/\bpara\s+m[aá]s\s+noticias[^.!?\n]*(?:sigue|s[ií]guenos)[^.!?\n]*[.!?]?/giu, ' ')
    .replace(/\bsigue\s+a\s+AS\s+Noticias[^.!?\n]*[.!?]?/giu, ' ')
    .replace(/\bsigue\s+nuestro\s+perfil[.!?]?/giu, ' ')
    .replace(/\bs[ií]guenos\s+para[^.!?\n]*[.!?]?/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/^[,.!?;:\s]+/g, '')
    .replace(/[\s,;:]+$/g, '');
}

function uniqueHashtags(tags) {
  const seen = new Set();
  return tags
    .map((tag) => String(tag || '').trim().toLowerCase())
    .filter((tag) => /^#[\p{L}\p{N}_]+$/u.test(tag))
    .filter((tag) => {
      if (seen.has(tag)) return false;
      seen.add(tag);
      return true;
    });
}

function captionFallbackHashtags(value) {
  const text = normalizeText(value);
  const tags = [];
  if (/\barchena\b/.test(text)) tags.push('#archena');
  if (/\bmurcia\b/.test(text)) tags.push('#murcia');
  if (/\bferia|fiesta|cultura|concierto|musica|dj\b/.test(text)) tags.push('#cultura');
  if (/\bdeporte|liga|partido|club\b/.test(text)) tags.push('#deporte');
  if (/\bsucesos|policia|guardia civil|detenido|estafa\b/.test(text)) tags.push('#sucesos');
  if (/\btendencia|viral|gen z|jovenes\b/.test(text)) tags.push('#tendencia');
  return [...tags, '#actualidad', '#españa'];
}

function narrationVoiceIdFor(suggestion) {
  if (reelTemplateKind(suggestion) === 'culture') return CULTURE_ELEVENLABS_VOICE_ID;
  return NEWS_ELEVENLABS_VOICE_ID;
}

async function generateNarration(text, suggestion) {
  if (!ELEVENLABS_API_KEY) throw new Error('ELEVENLABS_API_KEY ausente.');
  const voiceId = narrationVoiceIdFor(suggestion);
  console.log(`ElevenLabs voice preset: ${reelTemplateKind(suggestion)}:${voiceId}`);
  if (!voiceId) {
    throw new Error(reelTemplateKind(suggestion) === 'culture'
      ? 'ASNOTICIAS_CULTURE_ELEVENLABS_VOICE_ID ausente.'
      : 'ASNOTICIAS_NEWS_ELEVENLABS_VOICE_ID ausente.');
  }
  const output = path.join(OUTPUT_DIR, 'narration.mp3');
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: {
      'xi-api-key': ELEVENLABS_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: ELEVENLABS_MODEL_ID,
      voice_settings: {
        stability: 0.48,
        similarity_boost: 0.76,
        style: 0.18,
        use_speaker_boost: true,
      },
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`ElevenLabs falhou (${response.status}). ${detail.slice(0, 500)}`);
  }
  await fs.writeFile(output, Buffer.from(await response.arrayBuffer()));
  return output;
}

async function generateOpenAiNarration(text, output) {
  const response = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: OPENAI_TTS_MODEL,
      voice: OPENAI_TTS_VOICE,
      input: text,
      format: 'mp3',
      instructions: 'Voz informativa en castellano de España, natural, clara, con ritmo de reel periodístico.',
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`OpenAI TTS falhou (${response.status}). ${detail.slice(0, 500)}`);
  }
  await fs.writeFile(output, Buffer.from(await response.arrayBuffer()));
  console.log('ElevenLabs sem quota suficiente; narracao gerada com fallback OpenAI TTS.');
  return output;
}

async function renderTemplate(montage, narration, brief) {
  const output = path.join(OUTPUT_DIR, `${slugify(brief.headline)}.mp4`);
  process.env.ASNOTICIAS_REEL_HEADLINE = brief.headline;
  process.env.ASNOTICIAS_REEL_CHIPS_JSON = JSON.stringify(brief.chips);
  process.env.ASNOTICIAS_REEL_NARRATION_TAIL_SECONDS = '2';
  if (brief.sponsor) {
    process.env.ASNOTICIAS_REEL_SPONSOR_JSON = JSON.stringify({
      ...brief.sponsor,
      logoUrl: absolutePortalUrl(brief.sponsor.logoUrl),
    });
  } else {
    delete process.env.ASNOTICIAS_REEL_SPONSOR_JSON;
  }
  run(process.execPath, [
    path.join(ROOT, 'scripts', 'render-asnoticias-video-template.mjs'),
    montage,
    output,
    narration,
  ], 'render AS Noticias reel');
  return output;
}

async function loadReelSponsor(suggestion) {
  const postId = String(suggestion?.generated_post_id || '').trim();
  const slug = String(suggestion?.generated_post_slug || '').trim();
  if (!postId && !slug) return null;
  const url = new URL('/api/advertising-placement', PORTAL_ORIGIN);
  if (postId) url.searchParams.set('post_id', postId);
  if (slug) url.searchParams.set('slug', slug);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.sponsor) return null;
    return data.sponsor;
  } catch (error) {
    console.warn(`Patrocinio de reel indisponible: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

async function ensureVideoBucket(supabase) {
  const { data: buckets, error } = await supabase.storage.listBuckets();
  if (error) throw error;
  if (buckets?.some((bucket) => bucket.name === POST_VIDEOS_BUCKET)) return;
  const created = await supabase.storage.createBucket(POST_VIDEOS_BUCKET, {
    public: true,
    allowedMimeTypes: ['video/mp4'],
  });
  if (created.error && !/already exists/i.test(created.error.message || '')) throw created.error;
}

async function uploadVideo(supabase, file, title) {
  await ensureVideoBucket(supabase);
  const date = new Date().toISOString().slice(0, 10);
  const objectPath = `social-instagram/reels/${date}/${slugify(title)}-${Date.now()}.mp4`;
  const { error } = await supabase.storage.from(POST_VIDEOS_BUCKET).upload(objectPath, await fs.readFile(file), {
    contentType: 'video/mp4',
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) throw error;
  const { data } = supabase.storage.from(POST_VIDEOS_BUCKET).getPublicUrl(objectPath);
  return data.publicUrl;
}

async function publishInstagram(mediaUrl, caption) {
  if (DRY_RUN) {
    return { success: true, status: 'dry_run', mediaUrl, caption };
  }
  const headers = { 'Content-Type': 'application/json' };
  if (INSTAGRAM_PUBLISH_TOKEN) headers.Authorization = `Bearer ${INSTAGRAM_PUBLISH_TOKEN}`;
  const response = await fetch(INSTAGRAM_PUBLISH_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ description: caption, media: mediaUrl, contentType: 'reels' }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false) {
    throw new Error(data?.error || data?.message || `Instagram reels ${response.status}`);
  }
  return data;
}

function composeXTwitterText(brief, suggestion) {
  const slug = String(suggestion?.generated_post_slug || '').trim();
  const url = slug ? `https://asnoticias.es/noticia/${encodeURIComponent(slug)}` : 'https://asnoticias.es';
  const caption = String(brief?.caption || suggestion?.summary || suggestion?.title || 'AS Noticias').replace(/\s+/g, ' ').trim();
  const fullText = [caption, url].filter(Boolean).join('\n\n');
  if (fullText.length <= 275) return fullText;
  const slice = caption.slice(0, Math.max(80, 277 - url.length)).trimEnd();
  const wordCut = slice.replace(/\s+\S*$/, '').trimEnd();
  return [`${(wordCut.length >= 40 ? wordCut : slice).replace(/[,:;.-]+$/, '')}…`, url].filter(Boolean).join('\n\n');
}

function inferMediaMimeType(mediaUrl, fallback = 'video/mp4') {
  const value = String(mediaUrl || '').toLowerCase().split('?')[0];
  if (value.endsWith('.png')) return 'image/png';
  if (value.endsWith('.webp')) return 'image/webp';
  if (value.endsWith('.gif')) return 'image/gif';
  if (value.endsWith('.jpg') || value.endsWith('.jpeg')) return 'image/jpeg';
  if (value.endsWith('.mov')) return 'video/quicktime';
  if (value.endsWith('.m4v')) return 'video/mp4';
  if (value.endsWith('.mp4')) return 'video/mp4';
  const header = String(fallback || '').split(';')[0].trim().toLowerCase();
  return header || 'video/mp4';
}

function absolutePortalMediaUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const portalOrigin = PORTAL_ORIGIN.replace(/\/+$/, '');
  try {
    const url = new URL(raw, portalOrigin || 'https://asnoticias.es');
    const storageMatch = url.pathname.match(/\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
    if (storageMatch?.[1] && /\.supabase\.co$/i.test(url.hostname)) {
      return `${portalOrigin}/storage/${decodeURIComponent(storageMatch[1])}/${storageMatch[2]}`;
    }
    if (url.pathname.startsWith('/storage/')) return `${portalOrigin}${url.pathname}${url.search}`;
    return /^https?:\/\//i.test(raw) ? raw : `${portalOrigin}/${raw.replace(/^\/+/, '')}`;
  } catch {
    return /^https?:\/\//i.test(raw) ? raw : `${portalOrigin}/${raw.replace(/^\/+/, '')}`;
  }
}

function oauthPercentEncode(value) {
  return encodeURIComponent(value)
    .replace(/[!*()']/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

async function getXOAuth1Credentials() {
  if (xOAuth1CredentialsCache) return xOAuth1CredentialsCache;
  if (X_TWITTER_CONSUMER_KEY && X_TWITTER_CONSUMER_SECRET && X_TWITTER_OAUTH1_ACCESS_TOKEN && X_TWITTER_OAUTH1_ACCESS_SECRET) {
    xOAuth1CredentialsCache = {
      consumerKey: X_TWITTER_CONSUMER_KEY,
      consumerSecret: X_TWITTER_CONSUMER_SECRET,
      accessToken: X_TWITTER_OAUTH1_ACCESS_TOKEN,
      accessTokenSecret: X_TWITTER_OAUTH1_ACCESS_SECRET,
    };
    return xOAuth1CredentialsCache;
  }
  if (!X_TWITTER_OAUTH1_CREDENTIALS_KEY) return null;
  const response = await fetch(X_TWITTER_OAUTH1_CREDENTIALS_URL, {
    headers: { 'x-formi-external-key': X_TWITTER_OAUTH1_CREDENTIALS_KEY },
    signal: AbortSignal.timeout(Math.max(X_TWITTER_REQUEST_TIMEOUT_MS, 30000)),
  });
  const data = await response.json().catch(() => ({}));
  const oauth1 = data?.oauth1 || {};
  if (!response.ok || data?.success === false || !oauth1.consumerKey || !oauth1.consumerSecret || !oauth1.accessToken || !oauth1.accessTokenSecret) {
    throw new Error(data?.error || data?.message || `X OAuth1 credentials ${response.status}`);
  }
  xOAuth1CredentialsCache = {
    consumerKey: String(oauth1.consumerKey),
    consumerSecret: String(oauth1.consumerSecret),
    accessToken: String(oauth1.accessToken),
    accessTokenSecret: String(oauth1.accessTokenSecret),
  };
  return xOAuth1CredentialsCache;
}

function buildXOAuth1Header(method, url, bodyParams = {}, credentials) {
  if (!credentials?.consumerKey || !credentials?.consumerSecret || !credentials?.accessToken || !credentials?.accessTokenSecret) return '';
  const oauthParams = {
    oauth_consumer_key: credentials.consumerKey,
    oauth_nonce: crypto.randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_token: credentials.accessToken,
    oauth_version: '1.0',
  };
  const parsedUrl = new URL(url);
  const signatureParams = new URLSearchParams(parsedUrl.search);
  for (const [key, value] of Object.entries(bodyParams)) signatureParams.append(key, value);
  for (const [key, value] of Object.entries(oauthParams)) signatureParams.append(key, value);
  const normalizedParams = Array.from(signatureParams.entries())
    .sort(([aKey, aValue], [bKey, bValue]) => aKey.localeCompare(bKey) || aValue.localeCompare(bValue))
    .map(([key, value]) => `${oauthPercentEncode(key)}=${oauthPercentEncode(value)}`)
    .join('&');
  const baseUrl = `${parsedUrl.origin}${parsedUrl.pathname}`;
  const signatureBase = [method.toUpperCase(), oauthPercentEncode(baseUrl), oauthPercentEncode(normalizedParams)].join('&');
  const signingKey = `${oauthPercentEncode(credentials.consumerSecret)}&${oauthPercentEncode(credentials.accessTokenSecret)}`;
  oauthParams.oauth_signature = crypto.createHmac('sha1', signingKey).update(signatureBase).digest('base64');
  return `OAuth ${Object.entries(oauthParams)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${oauthPercentEncode(key)}="${oauthPercentEncode(value)}"`)
    .join(', ')}`;
}

async function requestXMediaUpload(method, bodyParams, { multipart, label }) {
  const baseUrl = 'https://upload.twitter.com/1.1/media/upload.json';
  const isGet = method === 'GET';
  const url = isGet ? `${baseUrl}?${new URLSearchParams(bodyParams).toString()}` : baseUrl;
  const credentials = await getXOAuth1Credentials();
  const authorization = buildXOAuth1Header(method, url, multipart ? {} : bodyParams, credentials);
  if (!authorization) throw new Error('Falta o Access Token Secret OAuth 1.0a do X para assinar o upload de mídia.');
  const headers = { Authorization: authorization };
  let body;
  if (multipart) {
    body = multipart;
  } else if (!isGet) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(bodyParams).toString();
  }
  const response = await fetch(url, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(Math.max(X_TWITTER_REQUEST_TIMEOUT_MS, 30000)),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok || data?.errors?.length) {
    throw new Error(data?.errors?.[0]?.message || data?.error || data?.message || `X media ${label} ${response.status}`);
  }
  return data;
}

async function uploadXMediaChunked(buffer, mimeType) {
  const mediaCategory = mimeType.startsWith('video/') ? 'tweet_video' : 'tweet_image';
  const initData = await requestXMediaUpload('POST', {
    command: 'INIT',
    media_type: mimeType,
    total_bytes: String(buffer.length),
    media_category: mediaCategory,
  }, { label: 'INIT' });
  const mediaId = String(initData?.media_id_string || initData?.media_id || '');
  if (!mediaId) throw new Error('X media INIT sem media_id.');

  const chunkSize = 4 * 1024 * 1024;
  for (let offset = 0, segment = 0; offset < buffer.length; offset += chunkSize, segment += 1) {
    const chunk = buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
    const appendForm = new FormData();
    appendForm.set('command', 'APPEND');
    appendForm.set('media_id', mediaId);
    appendForm.set('segment_index', String(segment));
    appendForm.set('media', new Blob([new Uint8Array(chunk)], { type: mimeType }), `media-${segment}`);
    await requestXMediaUpload('POST', {}, { multipart: appendForm, label: 'APPEND' });
  }

  const finalData = await requestXMediaUpload('POST', {
    command: 'FINALIZE',
    media_id: mediaId,
  }, { label: 'FINALIZE' });
  let processing = finalData?.processing_info;
  if (processing?.state && !['succeeded', 'success'].includes(String(processing.state).toLowerCase())) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, Math.max(1000, Number(processing.check_after_secs || 2) * 1000)));
      const statusData = await requestXMediaUpload('GET', {
        command: 'STATUS',
        media_id: mediaId,
      }, { label: 'STATUS' });
      processing = statusData?.processing_info || processing;
      const state = String(processing?.state || '').toLowerCase();
      if (state === 'succeeded' || state === 'success') break;
      if (state === 'failed') throw new Error(processing?.error?.message || 'X media processing failed.');
    }
  }

  return mediaId;
}

async function uploadXMediaFromUrl(mediaUrl, fallbackMimeType = 'video/mp4') {
  const response = await fetch(mediaUrl, { signal: AbortSignal.timeout(Math.max(X_TWITTER_REQUEST_TIMEOUT_MS, 30000)) });
  if (!response.ok) throw new Error(`No se pudo descargar la media para X: ${response.status}`);
  const mimeType = inferMediaMimeType(mediaUrl, response.headers.get('content-type') || fallbackMimeType);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length) throw new Error('Media vacía para X.');
  return uploadXMediaChunked(buffer, mimeType);
}

async function publishXTwitter(mediaUrl, brief, suggestion) {
  if (DRY_RUN) return { success: true, status: 'dry_run', mediaUrl };
  const mediaIds = [await uploadXMediaFromUrl(mediaUrl, 'video/mp4')];
  const headers = { 'Content-Type': 'application/json' };
  if (X_TWITTER_PUBLISH_TOKEN) headers.Authorization = `Bearer ${X_TWITTER_PUBLISH_TOKEN}`;
  const response = await fetch(X_TWITTER_PUBLISH_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      description: composeXTwitterText(brief, suggestion),
      mediaIds,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false || String(data?.status || '').toLowerCase() === 'failed') {
    throw new Error(data?.error || data?.message || `X/Twitter reels ${response.status}`);
  }
  return data;
}

function getSuggestionChannels(suggestion) {
  const options = suggestion?.generation_options && typeof suggestion.generation_options === 'object'
    ? suggestion.generation_options
    : {};
  if (String(options.mode || '').trim().toLowerCase() === 'review') {
    return {
      instagram: false,
      xTwitter: false,
      youtube: false,
      tiktok: false,
      linkedin: false,
      threads: false,
      facebook: false,
    };
  }
  const channels = options.channels && typeof options.channels === 'object' && !Array.isArray(options.channels)
    ? options.channels
    : {};
  return {
    instagram: channels.instagram_reel === true || channels.instagram_feed === true,
    xTwitter: channels.x_twitter === true,
    youtube: channels.youtube === true,
    tiktok: channels.tiktok === true,
    linkedin: channels.linkedin === true,
    threads: channels.threads === true,
    facebook: channels.facebook === true,
  };
}

async function publishYouTube(mediaUrl, brief) {
  if (DRY_RUN) return { success: true, status: 'dry_run', mediaUrl };
  const headers = { 'Content-Type': 'application/json' };
  if (YOUTUBE_PUBLISH_TOKEN) headers.Authorization = `Bearer ${YOUTUBE_PUBLISH_TOKEN}`;
  const response = await fetch(YOUTUBE_PUBLISH_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      description: brief.caption,
      media: mediaUrl,
      title: String(brief.headline || 'AS Noticias').slice(0, 95),
      visibility: 'public',
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false) {
    throw new Error(data?.error || data?.message || `YouTube reels ${response.status}`);
  }
  return data;
}

function buildExternalMediaPayload(mediaUrl) {
  const media = [absolutePortalMediaUrl(mediaUrl)].filter(Boolean);
  const primaryMedia = media[0] || '';
  const mimeType = primaryMedia ? inferMediaMimeType(primaryMedia) : '';
  const isVideo = mimeType.startsWith('video/');
  const mediaKind = isVideo ? 'video' : primaryMedia ? 'image' : '';
  const payload = { media };
  if (primaryMedia) {
    payload.mediaUrl = primaryMedia;
    payload.media_url = primaryMedia;
    payload.contentType = mediaKind;
    payload.content_type = mediaKind;
    payload.mediaType = mediaKind;
    payload.media_type = isVideo ? 'VIDEO' : 'IMAGE';
    payload.mimeType = mimeType;
    payload.mime_type = mimeType;
    if (isVideo) {
      payload.videoUrl = primaryMedia;
      payload.video_url = primaryMedia;
    } else {
      payload.imageUrl = primaryMedia;
      payload.image_url = primaryMedia;
    }
  }
  return payload;
}

async function publishFormiExternalNetwork(endpoint, mediaUrl, brief, label) {
  if (DRY_RUN) return { success: true, status: 'dry_run', mediaUrl };
  const mediaPayload = buildExternalMediaPayload(mediaUrl);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companyUid: PORTAL_SOCIAL_COMPANY_UID,
      company_uid: PORTAL_SOCIAL_COMPANY_UID,
      portalCompanyUid: PORTAL_SOCIAL_COMPANY_UID,
      portal_company_uid: PORTAL_SOCIAL_COMPANY_UID,
      source: 'asnoticias',
      description: brief.caption,
      ...mediaPayload,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false || String(data?.status || '').toLowerCase() === 'failed') {
    throw new Error(data?.error || data?.message || `${label} ${response.status}`);
  }
  return data;
}

async function storritoRpc(procedure, params) {
  if (!STORRITO_API_TOKEN) throw new Error('Token Storrito ausente.');
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await fetch(`${STORRITO_API_BASE_URL}/${procedure}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${STORRITO_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    const text = await response.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { message: text.slice(0, 500) };
    }
    if ([429, 502, 503, 504].includes(response.status) && attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 2000 + Math.floor(Math.random() * 1000)));
      continue;
    }
    if (!response.ok) {
      throw new Error(data?.errorMessage || data?.message || `Storrito ${procedure} ${response.status}`);
    }
    return data;
  }
  throw new Error(`Storrito ${procedure} falhou apos ${maxAttempts} tentativas.`);
}

function collectArrays(value, arrays = []) {
  if (Array.isArray(value)) {
    arrays.push(value);
    for (const item of value) collectArrays(item, arrays);
    return arrays;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectArrays(item, arrays);
  }
  return arrays;
}

function extractStorritoTikTokAccountId(payload) {
  const explicit = compactText(STORRITO_TIKTOK_ACCOUNT_ID);
  if (explicit) return explicit;

  const arrays = collectArrays(payload);
  for (const accounts of arrays) {
    for (const account of accounts) {
      if (!account || typeof account !== 'object') continue;
      const id = compactText(account.tiktokAccountId || account.accountId || account.openId || account.id || account.uuid);
      if (!id) continue;
      const status = compactText(account.status || account.state || account.connectionStatus).toLowerCase();
      if (['failed', 'error', 'disconnected', 'disabled', 'revoked'].includes(status)) continue;
      if (account.connected === false || account.active === false) continue;
      return id;
    }
  }
  return '';
}

async function getStorritoTikTokAccountId() {
  const explicit = compactText(STORRITO_TIKTOK_ACCOUNT_ID);
  if (explicit) return explicit;
  if (cachedStorritoTikTokAccountId) return cachedStorritoTikTokAccountId;

  const data = await storritoRpc('list-tiktok-accounts', {});
  const accountId = extractStorritoTikTokAccountId(data);
  if (!accountId) throw new Error('Conta TikTok Storrito ausente.');
  cachedStorritoTikTokAccountId = accountId;
  return accountId;
}

function getStorritoTikTokStatus(value) {
  const data = value && typeof value === 'object' ? value : {};
  return compactText(
    data.status
      || data.state
      || data.tiktokStatus
      || data.postStatus
      || data.result?.status
      || data.result?.state
      || data.data?.status
      || data.data?.state,
  ).toLowerCase();
}

async function waitForStorritoTikTokExecution(tiktokPostUuid) {
  let lastStatus = '';
  let lastPayload = null;
  const terminalSuccess = new Set(['executed', 'published', 'success', 'succeeded']);
  const terminalFailures = new Set(['failed', 'failure', 'error', 'canceled', 'cancelled', 'rejected']);

  for (let attempt = 1; attempt <= 18; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 2500 : 5000));
    lastPayload = await storritoRpc('status-tiktok-post', { tiktokPostUuid });
    lastStatus = getStorritoTikTokStatus(lastPayload);
    if (terminalSuccess.has(lastStatus)) return lastPayload;
    if (terminalFailures.has(lastStatus)) {
      throw new Error(lastPayload?.errorMessage || lastPayload?.message || `Storrito TikTok ${lastStatus}`);
    }
  }

  throw new Error(`Storrito TikTok pendente apos aguardar execucao: ${tiktokPostUuid}${lastStatus ? ` (${lastStatus})` : ''}`);
}

async function publishTikTokWithStorrito(mediaUrl, brief) {
  if (DRY_RUN) return { success: true, status: 'dry_run', mediaUrl };
  if (!mediaUrl) throw new Error('Vídeo público ausente para TikTok.');
  const tiktokAccountId = await getStorritoTikTokAccountId();
  const title = compactText(brief.headline || 'AS Noticias', 2200);
  const tiktokPostUuid = deterministicUuid(`asnoticias-storrito-tiktok:${mediaUrl}`);
  const html = `<insta-story src="${escapeHtmlAttribute(mediaUrl)}"></insta-story>`;
  await storritoRpc('schedule-tiktok-post', {
    html,
    tiktokAccountId,
    tiktokPostUuid,
    title,
    description: compactText(brief.caption || title, 2200),
    privacyLevel: STORRITO_TIKTOK_PUBLIC_PRIVACY,
    videoCoverTimestampMs: 1000,
  });
  const data = await waitForStorritoTikTokExecution(tiktokPostUuid);
  const post = data?.post || data?.tiktokPost || data?.result?.post || data?.data?.post || data?.data || data;
  return {
    success: true,
    postId: String(post?.tiktokPostUuid || post?.uuid || post?._id || post?.id || post?.postId || tiktokPostUuid),
    postUrl: String(post?.url || post?.postUrl || post?.providerUrl || post?.permalink || ''),
    assetUrl: mediaUrl,
  };
}

function deterministicUuid(value) {
  const hex = crypto.createHash('sha256').update(String(value)).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function reelChannelAction(previous, retryAllowed) {
  if (previous?.status === 'published') return 'skip';
  if (previous?.status === 'publishing') return 'reconcile';
  if (previous?.status === 'failed' && !retryAllowed) return 'reconcile';
  return 'publish';
}

function articleVideoPublicationState(post, priority, now = Date.now()) {
  if (!post || post.deleted_at || !['published', 'scheduled'].includes(post.status)
    || (priority && !post.is_breaking)
    || post.editorial_meta?.editorialDistribution === 'silent'
    || post.editorial_meta?.distributionAudit?.status === 'pending') return 'cancelled';
  const publishedAt = Date.parse(post.published_at || '');
  return post.status === 'published' && Number.isFinite(publishedAt) && publishedAt <= now ? 'due' : 'scheduled';
}

async function holdArticleVideo(supabase, suggestion, post) {
  const options = { ...suggestion.generation_options,
    priorityVideoPublicationStatus: 'scheduled', priorityVideoPublishAt: post.published_at || null,
  };
  delete options.priorityVideoReleaseDispatchedAt;
  delete options.priorityVideoReleaseRequestId;
  suggestion.generation_options = options;
  await markSuggestion(supabase, {
    generation_status: 'completed', generation_finished_at: new Date().toISOString(), generation_error: null,
    generation_options: updateReelProgressOptions(suggestion, {
      stage: 'scheduled', label: 'Vídeo listo; esperando publicación del artículo', percent: 100, status: 'completed',
    }),
  });
}

async function distributeReel(supabase, suggestion, publicUrl, brief) {
  const channels = getSuggestionChannels(suggestion);
  const targets = [
    ['publish', 'instagram_reel', channels.instagram, () => publishInstagram(publicUrl, brief.caption)],
    ['youtube', 'youtube_video', channels.youtube, () => publishYouTube(publicUrl, brief)],
    ['tiktok', 'tiktok_video', channels.tiktok, () => publishTikTokWithStorrito(publicUrl, brief)],
    ['xTwitter', 'x_twitter', channels.xTwitter, () => publishXTwitter(publicUrl, brief, suggestion)],
    ['linkedIn', 'linkedin', channels.linkedin, () => publishFormiExternalNetwork(LINKEDIN_PUBLISH_URL, publicUrl, brief, 'LinkedIn')],
    ['threads', 'threads', channels.threads, () => publishFormiExternalNetwork(THREADS_PUBLISH_URL, publicUrl, brief, 'Threads')],
    ['facebook', 'facebook', channels.facebook, () => publishFormiExternalNetwork(FACEBOOK_PUBLISH_URL, publicUrl, brief, 'Facebook')],
  ];
  const results = {};
  for (const [key, platform, enabled, publish] of targets) {
    if (DRY_RUN || !enabled) {
      results[key] = { skipped: DRY_RUN ? 'review_mode' : `${platform}_disabled` };
      continue;
    }
    // Read the current article before every channel, including resumed/re-scheduled videos.
    if (suggestion.generation_options?.priorityVideo || suggestion.generation_options?.articleVideo) {
      const latest = await loadGeneratedPost(supabase, suggestion);
      const state = articleVideoPublicationState(latest, suggestion.generation_options?.priorityVideo === true);
      if (state === 'cancelled') throw new Error('priority_video_cancelled_article_no_longer_eligible');
      if (state === 'scheduled') {
        await holdArticleVideo(supabase, suggestion, latest);
        return { ...results, deferred: { skipped: 'article_scheduled' } };
      }
    }
    const options = suggestion.generation_options || {};
    const previous = options.reelSocial?.[platform];
    const retryAllowed = Array.isArray(options.retryReelChannels) && options.retryReelChannels.includes(platform);
    const action = reelChannelAction(previous, retryAllowed);
    if (action === 'skip') {
      results[key] = { success: true, postUrl: previous.providerUrl, postId: previous.providerId, alreadyPublished: true };
      continue;
    }
    if (action === 'reconcile') {
      results[key] = { status: 'failed', error: previous.lastError || `${platform}_outcome_requires_reconciliation` };
      continue;
    }
    // Persist before each side effect; interrupted publishes must be reconciled, never blindly repeated.
    suggestion.generation_options = {
      ...options,
      retryReelChannels: (options.retryReelChannels || []).filter(value => value !== platform),
      reelSocial: { ...options.reelSocial, [platform]: { status: 'publishing', assetUrl: publicUrl, startedAt: new Date().toISOString() } },
    };
    await markSuggestion(supabase, { generation_options: suggestion.generation_options });
    results[key] = await publishReelChannel(platform, publish);
    suggestion.generation_options = withReelSocialStatus(suggestion, { [platform]: { ...results[key], mediaUrl: publicUrl } });
    await markSuggestion(supabase, { generation_options: suggestion.generation_options });
  }
  return results;
}

async function resumePriorityVideo(supabase, suggestion) {
  const options = suggestion.generation_options || {};
  if (!options.reelSocial) throw new Error('rendered_video_delivery_state_unknown_reconcile_before_retry');
  if (options.mode === 'review') return;
  if (!options.reelCaption) throw new Error('rendered_video_missing_saved_caption');
  const brief = { headline: options.reelTitle || suggestion.title, caption: normalizeCaption(options.reelCaption), sponsor: options.reelSponsor || null };
  const results = await distributeReel(supabase, suggestion, suggestion.generated_reel_url, brief);
  if (results.deferred) return;
  const errors = Object.values(results).filter(item => item.status === 'failed').map(item => item.error).join(' | ');
  suggestion.generation_options.priorityVideoPublicationStatus = errors ? 'partial' : 'published';
  await markSuggestion(supabase, {
    generation_status: errors ? 'failed' : 'completed',
    generation_finished_at: new Date().toISOString(),
    generation_error: errors || null,
    generation_options: updateReelProgressOptions(suggestion, {
      stage: errors ? 'delivery_failed' : 'completed', label: errors ? 'Publicación parcial: revisar canales' : 'Vídeo publicado',
      percent: 100, status: errors ? 'failed' : 'completed',
    }),
  });
  console.log(JSON.stringify({ resumed: true, suggestionId: suggestion.id, results }, null, 2));
  if (errors) throw new Error(errors);
}

function providerUrlFromSocialResult(result) {
  return String(result?.tweetUrl || result?.postUrl || result?.url || result?.videoUrl || result?.permalink || '');
}

function providerIdFromSocialResult(result) {
  return String(result?.tweetId || result?.postId || result?.videoId || result?.scheduleUid || result?.id || result?.publicationId || '');
}

function updateReelProgressOptions(suggestion, progress) {
  const generationOptions = suggestion?.generation_options && typeof suggestion.generation_options === 'object' && !Array.isArray(suggestion.generation_options)
    ? { ...suggestion.generation_options }
    : {};
  generationOptions.reelProgress = {
    stage: progress.stage,
    label: progress.label,
    percent: Math.max(0, Math.min(100, Number(progress.percent || 0))),
    status: progress.status || 'running',
    updatedAt: new Date().toISOString(),
  };
  if (suggestion) suggestion.generation_options = generationOptions;
  return generationOptions;
}

async function markReelProgress(supabase, suggestion, stage, label, percent, status = 'running') {
  if (!suggestion) return;
  await markSuggestion(supabase, {
    generation_options: updateReelProgressOptions(suggestion, { stage, label, percent, status }),
  });
}

function withReelSocialStatus(suggestion, statuses) {
  const generationOptions = suggestion?.generation_options && typeof suggestion.generation_options === 'object' && !Array.isArray(suggestion.generation_options)
    ? { ...suggestion.generation_options }
    : {};
  const reelSocial = generationOptions.reelSocial && typeof generationOptions.reelSocial === 'object' && !Array.isArray(generationOptions.reelSocial)
    ? { ...generationOptions.reelSocial }
    : {};
  const publishedAt = new Date().toISOString();
  for (const [platform, result] of Object.entries(statuses)) {
    if (!result || result.skipped) continue;
    const failed = result.status === 'failed' || result.success === false;
    reelSocial[platform] = {
      status: failed ? 'failed' : 'published',
      publishedAt,
      providerUrl: providerUrlFromSocialResult(result),
      providerId: providerIdFromSocialResult(result),
      assetUrl: String(result.mediaUrl || result.assetUrl || ''),
      lastError: failed ? String(result.error || `${platform}_failed`).slice(0, 500) : '',
    };
  }
  generationOptions.reelSocial = reelSocial;
  return generationOptions;
}

async function publishReelChannel(label, callback) {
  try {
    return await callback();
  } catch (error) {
    return {
      success: false,
      status: 'failed',
      error: error instanceof Error ? error.message.slice(0, 500) : `${label}_failed`,
    };
  }
}

async function main() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error('Supabase env ausente.');
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let suggestion = null;
  try {
    suggestion = await loadSuggestion(supabase);
    if (suggestion.generation_options?.priorityVideo === true) {
      const post = await loadGeneratedPost(supabase, suggestion);
      if (articleVideoPublicationState(post, true) === 'cancelled') {
        throw new Error('priority_video_cancelled_article_no_longer_eligible');
      }
    }
    if ((suggestion.generation_options?.priorityVideo || suggestion.generation_options?.articleVideo) && suggestion.generated_reel_url) {
      await resumePriorityVideo(supabase, suggestion);
      return;
    }
    const originalGenerationError = String(suggestion?.generation_error || '').trim();
    await markSuggestion(supabase, {
      generation_status: 'running',
      generation_started_at: new Date().toISOString(),
      generation_finished_at: null,
      generation_error: String(suggestion?.content_kind || '').trim() === 'article_reels' && !suggestion?.generated_post_id && originalGenerationError
        ? originalGenerationError
        : null,
    });
    const generatedPost = await loadGeneratedPost(supabase, suggestion);
    const articleReelsWithoutArticle = String(suggestion?.content_kind || '').trim() === 'article_reels' && !generatedPost;
    suggestion = suggestionForReel(suggestion, generatedPost);
    if (String(suggestion?.generation_options?.mode || '').trim().toLowerCase() === 'review' || articleReelsWithoutArticle) {
      DRY_RUN = true;
    }
    await markReelProgress(supabase, suggestion, 'preparing', 'Preparando vídeo', 5);
    const prompt = extractPrompt(suggestion.summary || suggestion.title);
    const mediaUrls = extractMediaUrls(suggestion).filter((url) => /\/post-videos\/|\/post-images\/|\/studio-attachments\/|\.(mp4|mov|m4v|webm|jpe?g|png|webp|avif)(\?|$)/i.test(url));
    if (!mediaUrls.length) throw new Error('reel_missing_video_attachments');
    await markReelProgress(supabase, suggestion, 'downloading_media', 'Descargando anexos', 12);
    const mediaItems = [];
    for (let index = 0; index < mediaUrls.length; index += 1) {
      try {
        mediaItems.push(await downloadMedia(mediaUrls[index], index));
      } catch (error) {
        console.warn(error instanceof Error ? error.message : String(error));
      }
    }
    if (!mediaItems.length) throw new Error('reel_missing_valid_video_attachments');
    await markReelProgress(supabase, suggestion, 'brief', 'Escribiendo guion', 26);
    const brief = await generateReelBrief(suggestion, prompt);
    brief.sponsor = await loadReelSponsor(suggestion);
    await markReelProgress(supabase, suggestion, 'montage', 'Montando escenas', 42);
    const selectedMediaItems = selectMediaItemsForMontage(mediaItems);
    if (!selectedMediaItems.length) throw new Error('reel_missing_valid_video_attachments');
    const normalizedMediaItems = selectedMediaItems.map((item, index) => normalizeReelVideo(item, index));
    const montage = await createMontage(normalizedMediaItems);
    await markReelProgress(supabase, suggestion, 'narration', 'Generando narración', 58);
    const narration = await generateNarration(brief.narration, suggestion);
    await markReelProgress(supabase, suggestion, 'rendering', 'Renderizando vídeo', 74);
    const rendered = await renderTemplate(montage, narration, brief);
    await markReelProgress(supabase, suggestion, 'uploading', 'Subiendo vídeo', 88);
    const publicUrl = await uploadVideo(supabase, rendered, brief.headline);
    await updateGeneratedPostReelUrl(supabase, generatedPost, publicUrl, brief);
    const articleMissingError = articleReelsWithoutArticle
      ? (originalGenerationError || 'article_reels_missing_article')
      : '';
    const finalReelStatus = articleReelsWithoutArticle ? 'failed' : 'completed';
    suggestion.generation_options = {
      ...suggestion.generation_options,
      reelTitle: brief.headline,
      reelCaption: brief.caption,
      reelSponsor: brief.sponsor || null,
      reelSocial: suggestion.generation_options?.reelSocial || {},
    };
    await markSuggestion(supabase, {
      status: 'accepted',
      generation_status: DRY_RUN ? finalReelStatus : 'running',
      generation_finished_at: DRY_RUN ? new Date().toISOString() : null,
      generation_error: articleMissingError || null,
      generated_reel_url: String(publicUrl || ''),
      generated_reel_provider_url: null,
      generated_reel_provider_id: null,
      generation_options: updateReelProgressOptions(suggestion, {
        stage: DRY_RUN ? 'completed' : 'publishing',
        label: DRY_RUN ? 'Vídeo listo para revisar' : 'Publicando en canales',
        percent: DRY_RUN ? 100 : 94,
        status: DRY_RUN ? 'completed' : 'running',
      }),
    });
    if (!DRY_RUN) await markReelProgress(supabase, suggestion, 'publishing', 'Publicando en canales', 94);
    const delivery = await distributeReel(supabase, suggestion, publicUrl, brief);
    if (delivery.deferred) {
      console.log(JSON.stringify({ ready: true, published: false, waitingForArticleSchedule: true, reelUrl: publicUrl }));
      return;
    }
    const { publish, youtube, tiktok, xTwitter, linkedIn, threads, facebook } = delivery;
    const socialGenerationError = [publish, youtube, tiktok, xTwitter, linkedIn, threads, facebook]
      .filter((item) => item?.status === 'failed')
      .map((item) => item.error)
      .filter(Boolean)
      .join(' | ');
    const generationOptions = { ...suggestion.generation_options };
    generationOptions.priorityVideoPublicationStatus = DRY_RUN ? 'review' : socialGenerationError ? 'partial' : 'published';
    generationOptions.reelTitle = brief.headline;
    generationOptions.reelCaption = brief.caption;
    generationOptions.reelSponsor = brief.sponsor || null;

    await markSuggestion(supabase, {
      status: 'accepted',
      generation_status: socialGenerationError ? 'failed' : finalReelStatus,
      generation_finished_at: new Date().toISOString(),
      generation_error: [articleMissingError, socialGenerationError].filter(Boolean).join(' | ') || null,
      generated_reel_url: String(publicUrl || ''),
      generated_reel_provider_url: String(publish?.postUrl || publish?.url || ''),
      generated_reel_provider_id: String(publish?.postId || publish?.scheduleUid || publish?.id || ''),
      generation_options: updateReelProgressOptions({ generation_options: generationOptions }, {
        stage: socialGenerationError ? 'delivery_failed' : 'completed',
        label: socialGenerationError ? 'Publicación parcial: revisar canales' : 'Vídeo listo',
        percent: 100,
        status: socialGenerationError ? 'failed' : 'completed',
      }),
    });
    console.log(JSON.stringify({
      ok: true,
      reelUrl: publicUrl,
      postUrl: publish?.postUrl || '',
      youtubeUrl: youtube?.postUrl || youtube?.url || youtube?.videoUrl || '',
      xTwitterUrl: xTwitter?.tweetUrl || xTwitter?.postUrl || xTwitter?.url || '',
      linkedInUrl: linkedIn?.postUrl || linkedIn?.url || linkedIn?.providerUrl || '',
      threadsUrl: threads?.postUrl || threads?.url || threads?.providerUrl || '',
      facebookUrl: facebook?.postUrl || facebook?.url || facebook?.providerUrl || '',
      title: brief.headline,
    }, null, 2));
    if (socialGenerationError) throw new Error(socialGenerationError);
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 700) : 'reel_generation_failed';
    const failedOptions = suggestion
      ? updateReelProgressOptions(suggestion, {
          stage: 'failed',
          label: 'Vídeo con error',
          percent: Number(suggestion?.generation_options?.reelProgress?.percent || 0),
          status: 'failed',
        })
      : undefined;
    await markSuggestion(supabase, {
      generation_status: 'failed',
      generation_finished_at: new Date().toISOString(),
      generation_error: message,
      ...(failedOptions ? { generation_options: failedOptions } : {}),
    }).catch(() => null);
    throw error;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
