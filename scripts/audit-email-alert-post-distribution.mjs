import fs from 'node:fs/promises';
import { relatedCoverage, assessCoverageReview, COVERAGE_REVIEW_INSTRUCTIONS } from '../supabase/functions/_shared/editorial-policy.mjs';
import path from 'node:path';
import pg from 'pg';
import { sameMunicipalWeatherSuspension } from './editorial-topic-policy.mjs';
import { askClaude, hasClaudeKey, CLAUDE_MODEL } from './lib/claude-ai.mjs';
import { EDITORIAL_POLICY, channelsForReach, classifyEditorialReach, REACH_RUBRIC } from '../supabase/functions/_shared/editorial-policy.mjs';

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
const GITHUB_DISPATCH_TOKEN = readEnv('GITHUB_ACTIONS_DISPATCH_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN');
const GITHUB_OWNER = readEnv('ASNOTICIAS_GITHUB_OWNER', 'GITHUB_REPOSITORY_OWNER') || 'asnoticiasarchena';
const GITHUB_REPO = readEnv('ASNOTICIAS_GITHUB_REPO') || String(process.env.GITHUB_REPOSITORY || '').split('/')[1] || 'asnoticias-portal';
const GITHUB_REF = readEnv('ASNOTICIAS_GITHUB_REF', 'GITHUB_REF_NAME') || 'main';
const GITHUB_REELS_WORKFLOW = readEnv('ASNOTICIAS_REELS_WORKFLOW', 'ASNOTICIAS_GITHUB_REELS_WORKFLOW') || 'asnoticias-portal-reels.yml';
const GENERATED_ARTICLE_MANIFEST = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal', 'latest-generated-post.json');
const PORTAL_ORIGIN = (readEnv('PORTAL_PUBLIC_URL', 'SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');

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
  return channelsForReach('silent');
}

function channelsForDecision(decision) {
  return channelsForReach(decision);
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

// Money amounts only ("450.000 euros", "105 millones"): years, counts and words such as
// "una" or "dos" appear in almost any two articles and made unrelated stories look alike.
function moneyAmounts(value) {
  const raw = text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const amounts = new Set();
  // "450.000" and "450000" are the same amount; "millon" and "millones" the same unit.
  const add = (number, unit = '') => amounts.add(`${number.replace(/\./g, '')}${unit ? (unit === 'mil' ? ' mil' : ' millones') : ''}`);
  for (const match of raw.matchAll(/(\d+(?:[.,]\d+)*)\s*(millones|millon|mil)\s*(?:de\s+)?(?:euros|€)/g)) add(match[1], match[2]);
  for (const match of raw.matchAll(/(\d+(?:[.,]\d+)*)\s*(?:euros|€)/g)) add(match[1]);
  for (const match of raw.matchAll(/(\d+(?:[.,]\d+)*)\s*(millones|millon)\b/g)) add(match[1], match[2]);
  return amounts;
}

function sharedMoneyAmountCount(left, right) {
  const leftAmounts = moneyAmounts(left);
  return [...moneyAmounts(right)].filter((amount) => leftAmounts.has(amount)).length;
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
  const sameAmount = sharedMoneyAmountCount(left, right) > 0;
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

async function loadCoverageHistory(pool, post) {
  const { rows } = await pool.query(
    `
    select id, slug, title, subtitle, summary, content, category, tags, status, published_at, created_at, editorial_meta
    from public.posts
    where id <> $1
      and deleted_at is null
      and status in ('published'::public.post_status, 'scheduled'::public.post_status, 'pending_review'::public.post_status, 'draft'::public.post_status, 'archived'::public.post_status)
      and coalesce(published_at, created_at) >= now() - interval '90 days'
    order by coalesce(published_at, created_at) desc
    `,
    [post.id],
  );
  return rows;
}

async function findDuplicatePost(pool, post, history) {
  const rows = history || await loadCoverageHistory(pool, post);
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

async function askClaudeForDecision(post, history = [], now = new Date()) {
  if (!hasClaudeKey()) return null;
  const body = postText(post).slice(0, 6500);
  const text = await askClaude({
    label: 'classificação de alcance',
    system: 'Eres el editor de alcance de AS Noticias. Devuelve solo JSON valido. No escribas explicaciones fuera del JSON.',
    maxTokens: 16000,
    content: `${REACH_RUBRIC}
${COVERAGE_REVIEW_INSTRUCTIONS}

Hora actual: ${now.toISOString()}
Fecha de la fuente: ${post.editorial_meta?.sourcePublishedAt || 'desconocida'}

Noticia:
${body}

Territorio: ${post.editorial_meta?.territory || ''}
Fuentes verificadas: ${JSON.stringify(post.editorial_meta?.sourceSupport || {})}
Antecedentes relacionados: ${JSON.stringify(history)}
Devuelve la ficha JSON de alcance con coverageReview. Valora novelty comparando estos antecedentes; no basta con que la fuente esté fechada hoy.`,
  });
  return parseJsonObject(text || '{}');
}

// A related post in the shape relatedCoverage() gives, so Claude can compare against it.
function coverageAntecedent(row) {
  const meta = row?.editorial_meta && typeof row.editorial_meta === 'object' ? row.editorial_meta : {};
  return {
    id: row.id,
    title: row.title || '',
    summary: row.summary || '',
    territory: meta.territory || '',
    publishedAt: row.published_at || row.created_at || '',
    sourceUrl: meta.primaryUrl || '',
    excerpt: (Array.isArray(row.content) ? row.content.slice(0, 6).join('\n') : '').slice(0, 3200),
    score: null,
  };
}

async function decideReach(pool, post) {
  if (!post.image_url || /^generated/.test(String(post.editorial_meta?.coverImageSource || ''))) {
    return { decision: 'archive', reason: 'Portada ausente o creada con IA: requiere una fotografía real antes de distribuir.' };
  }
  const history = await loadCoverageHistory(pool, post);
  // The word-overlap rule only points at a possible duplicate. It archived unrelated stories on
  // its own (a footbridge as "the same topic" as police funding), so outside identical text it
  // never archives: Claude must compare the two posts and name that same post as the duplicate.
  const textMatch = await findDuplicatePost(pool, post, history);
  if (textMatch && normalizeText(postText(post)) === normalizeText(postText(textMatch))) {
    return {decision: 'archive', reason: `Texto idéntico a "${textMatch.title}".`, duplicate: textMatch};
  }
  const related = relatedCoverage(post, history);
  if (textMatch && !related.some(row => row.id === textMatch.id)) related.unshift(coverageAntecedent(textMatch));
  let assessment;
  try {
    assessment = await askClaudeForDecision(post, related);
  } catch (error) {
    console.warn(`Classificação de alcance indisponível: ${error.message}`);
  }
  const coverage = assessCoverageReview(assessment?.coverageReview, related);
  const antecedent = history.find(row => row.id === coverage.relatedPostId) || null;
  if (coverage.kind === 'duplicate') {
    // Archive only when both checks name the same post; one alone goes to an editor instead.
    return textMatch?.id === coverage.relatedPostId
      ? {decision: 'archive', reason: `Duplicata confirmada de "${antecedent?.title}": ${coverage.evidence}`, duplicate: antecedent, coverageReview: coverage}
      : {decision: 'review', reason: `Possível duplicata de "${antecedent?.title}", sem confirmação da comparação de texto: ${coverage.evidence}`, duplicate: antecedent, coverageReview: coverage};
  }
  if (!coverage.allowNew) return {
    decision: coverage.kind === 'update' ? 'review' : 'defer', reason: coverage.evidence,
    duplicate: antecedent, coverageReview: coverage,
  };
  if (textMatch) console.log(`Comparação de texto apontou "${textMatch.title}", mas a revisão de cobertura concluiu que é notícia nova: ${coverage.evidence}`);
  return {...classifyEditorialReach(assessment, post), duplicate: null, coverageReview: coverage};
}

function socialPlatformsForChannels(channels, post) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  const videoUrl = meta.generatedReelUrl || meta.reelUrl || meta.videoUrl || meta.publicVideoUrl || '';
  return Object.entries(SOCIAL_PLATFORM_BY_CHANNEL)
    .filter(([, platform]) => meta.editorialDistribution !== 'breaking' || !['instagram_feed', 'facebook', 'youtube_video', 'tiktok_video'].includes(platform))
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

async function ensurePriorityReel(pool, post) {
  const { rows } = await pool.query('select public.ensure_priority_article_video($1) as id', [post.id]);
  return rows[0]?.id ? { suggestionId: rows[0].id, automatic: true } : { skipped: 'not_eligible' };
}

// Featured means feed art, Facebook, LinkedIn, push and email. A busy day (budget day, strikes)
// can rate many posts impact 2, so automatic featured is capped per day; the rest go out as normal.
const FEATURED_DAILY_MAX = Math.max(0, Number.parseInt(process.env.EDITORIAL_FEATURED_DAILY_MAX || '3', 10) || 0);

function applyFeaturedDailyCap(decision, featuredToday, max) {
  return decision === 'featured' && featuredToday >= max ? 'normal' : decision;
}

async function countAutomaticFeaturedToday(pool, postId) {
  const { rows } = await pool.query(`
    select count(*)::int as total
    from public.posts
    where id <> $1
      and deleted_at is null
      and editorial_meta->'distributionAudit'->>'decision' = 'featured'
      and (editorial_meta->'distributionAudit'->>'auditedAt')::timestamptz
        >= (date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid')
  `, [postId]);
  return rows[0]?.total || 0;
}

async function applyDecision(pool, post, decision) {
  if (decision.decision === 'defer') {
    return {updated: post, queued: 0, notified: {skipped: 'coverage_comparison_pending'}};
  }
  const classified = decision.assessment
    ? classifyEditorialReach(decision.assessment, post).decision
    : decision.decision;
  const finalDecision = classified === 'featured'
    ? applyFeaturedDailyCap(classified, await countAutomaticFeaturedToday(pool, post.id), FEATURED_DAILY_MAX)
    : classified;
  if (finalDecision !== classified) {
    console.log(`Destaque automático: limite de ${FEATURED_DAILY_MAX} por dia atingido; matéria sai como normal.`);
  }
  const channels = channelsForDecision(finalDecision);
  const nextStatus = finalDecision === 'archive' ? 'archived' : finalDecision === 'review' ? 'pending_review' : post.status;
  const nextMeta = {
    ...(post.editorial_meta || {}),
    editorialDistribution: finalDecision === 'archive' || finalDecision === 'review' ? 'silent' : finalDecision,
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
      ...(finalDecision !== classified ? { downgradedFrom: classified } : {}),
      reason: decision.reason || '',
      confidence: Number.isFinite(decision.confidence) ? decision.confidence : null,
      assessment: decision.assessment || null,
      coverageReview: decision.coverageReview || null,
      degraded: decision.degraded === true,
      policyVersion: EDITORIAL_POLICY.version,
      auditedAt: new Date().toISOString(),
      model: hasClaudeKey() ? CLAUDE_MODEL : 'heuristic',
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
  if (['archive', 'review'].includes(finalDecision)) {
    await skipQueuedSocialPublications(pool, post.id, `Arquivado pela auditoria de alcance: ${decision.reason || finalDecision}`);
    return { updated, queued: 0, notified: { skipped: nextStatus } };
  }
  const queued = await queueSocialPublications(pool, { ...post, editorial_meta: nextMeta }, channels);
  const notified = channels.push || channels.email ? await notifyPost(post.id) : { skipped: 'notifications_not_enabled_for_reach_decision' };
  const reel = finalDecision === 'breaking' ? await ensurePriorityReel(pool, { ...post, ...updated, editorial_meta: nextMeta }) : { skipped: 'not_breaking' };
  if (finalDecision === 'breaking') {
    const patchedMeta = {
      ...nextMeta,
      distributionAudit: {
        ...nextMeta.distributionAudit,
        priorityReel: reel,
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

// Read-only check of the reach rubric on posts already published: scores each one as if it
// were being audited at its publication time (only earlier posts count as antecedents) and
// writes nothing. REACH_AUDIT_DRY_RUN_IDS picks posts; REACH_AUDIT_DRY_RUN_LIMIT takes the latest N.
async function evaluateWithoutWriting({ ids = [], limit = 0 }) {
  const pool = getPool();
  const client = await pool.connect();
  let posts = [];
  let history = [];
  try {
    await client.query('begin read only');
    const columns = 'id, slug, title, subtitle, summary, content, category, tags, status, image_url, is_breaking, is_featured, published_at, created_at, deleted_at, editorial_meta';
    posts = ids.length
      ? (await client.query(`select ${columns} from public.posts where id = any($1::uuid[])`, [ids])).rows
      : (await client.query(`select ${columns} from public.posts
          where status = 'published'::public.post_status and deleted_at is null
          order by published_at desc limit $1`, [Math.min(500, Math.max(1, limit))])).rows;
    const earliest = posts.reduce((min, post) => Math.min(min, Date.parse(post.published_at || post.created_at)), Date.now());
    history = (await client.query(`select ${columns} from public.posts
      where deleted_at is null
        and status in ('published'::public.post_status, 'scheduled'::public.post_status, 'pending_review'::public.post_status, 'archived'::public.post_status)
        and coalesce(published_at, created_at) >= $1::timestamptz - interval '30 days'`, [new Date(earliest).toISOString()])).rows;
  } finally {
    await client.query('rollback').catch(() => {});
    client.release();
    await pool.end();
  }

  const results = [];
  let next = 0;
  const concurrency = Math.max(1, Number.parseInt(process.env.REACH_AUDIT_DRY_RUN_CONCURRENCY || '4', 10) || 4);
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < posts.length) {
      const post = posts[next++];
      const at = new Date(post.published_at || post.created_at);
      const earlier = history.filter(row => row.id !== post.id && Date.parse(row.published_at || row.created_at) < at.getTime());
      const assessment = await askClaudeForDecision(post, relatedCoverage(post, earlier), at).catch((error) => {
        console.log(`Avaliação falhou: ${post.title}: ${error.message || error}`);
        return null;
      });
      if (!assessment) continue;
      const result = {
        id: post.id,
        title: post.title,
        publishedAt: at.toISOString(),
        day: at.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }),
        territory: post.editorial_meta?.territory || '',
        before: post.editorial_meta?.distributionAudit?.decision || '-',
        now: classifyEditorialReach(assessment, post, at.getTime()).decision,
        scores: `${assessment.utility}/${assessment.impact}/${assessment.novelty}/${assessment.urgency}${assessment.immediateEffect === true ? ' efeito imediato' : ''}`,
        area: assessment.area || '',
      };
      results.push(result);
      console.log(`${result.before} -> ${result.now} | ${result.scores} | ${result.area} | ${result.title}`);
    }
  }));
  results.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));

  // The daily featured cap applies at publication time; replay it in publication order.
  const featuredPerDay = {};
  for (const row of results) {
    if (row.now !== 'featured') continue;
    featuredPerDay[row.day] = (featuredPerDay[row.day] || 0) + 1;
    row.afterCap = applyFeaturedDailyCap('featured', featuredPerDay[row.day] - 1, FEATURED_DAILY_MAX);
  }
  const count = key => results.reduce((acc, row) => ({ ...acc, [row[key]]: (acc[row[key]] || 0) + 1 }), {});
  const cell = value => String(value).replace(/\|/g, '/');
  const days = new Set(results.map(row => row.day)).size;
  const urgent = results.filter(row => row.now === 'breaking');
  const featured = results.filter(row => row.now === 'featured');
  const featuredKept = featured.filter(row => row.afterCap === 'featured');
  const md = [
    '## Avaliação da regra de alcance (sem gravar nada)', '',
    `${results.length} de ${posts.length} matérias avaliadas, ${days} dias (${results[0]?.day || '-'} a ${results.at(-1)?.day || '-'}).`, '',
    `Antes: ${JSON.stringify(count('before'))}`, '',
    `Agora: ${JSON.stringify(count('now'))}`, '',
    `Destaque: ${featured.length}; com o limite de ${FEATURED_DAILY_MAX} por dia ficam ${featuredKept.length}. Urgente: ${urgent.length}.`, '',
    `### Urgente (${urgent.length})`, '', '| Dia | Território | Notas | Área | Matéria |', '|---|---|---|---|---|',
    ...urgent.map(row => `| ${row.day} | ${cell(row.territory)} | ${row.scores} | ${row.area} | ${cell(row.title)} |`), '',
    `### Destaque (${featured.length})`, '', '| Dia | Fica com o limite? | Notas | Matéria |', '|---|---|---|---|',
    ...featured.map(row => `| ${row.day} | ${row.afterCap === 'featured' ? 'sim' : 'não, vira normal'} | ${row.scores} | ${cell(row.title)} |`), '',
  ].join('\n');
  const outDir = path.join(process.cwd(), '.asnoticias-portal', 'report');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'reach-eval.json'), JSON.stringify(results, null, 2));
  await fs.writeFile(path.join(outDir, 'reach-eval.md'), md);
  if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, md);
  console.log(md);
}

async function main() {
  const dryRunIds = String(process.env.REACH_AUDIT_DRY_RUN_IDS || '').split(/[\s,]+/).filter(Boolean);
  const dryRunLimit = Number.parseInt(process.env.REACH_AUDIT_DRY_RUN_LIMIT || '0', 10) || 0;
  if (dryRunIds.length || dryRunLimit > 0) return evaluateWithoutWriting({ ids: dryRunIds, limit: dryRunLimit });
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
