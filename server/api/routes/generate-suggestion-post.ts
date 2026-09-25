import { createClient } from '@supabase/supabase-js';
import { readEnv } from '../_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const githubToken = readEnv('GITHUB_DISPATCH_TOKEN', 'ASNOTICIAS_GITHUB_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN');
const githubOwner = readEnv('GITHUB_OWNER') || 'asnoticiasarchena';
const githubRepo = readEnv('GITHUB_REPO') || 'asnoticias-portal';
const githubRef = readEnv('GITHUB_REF_NAME', 'GITHUB_REF') || 'main';
const githubWorkflowId = readEnv('GITHUB_EDITORIAL_WORKFLOW_ID') || 'asnoticias-portal-editorial-hourly.yml';
const githubReelsWorkflowId = readEnv('GITHUB_REELS_WORKFLOW_ID') || 'asnoticias-portal-reels.yml';
const githubArticleReelsWorkflowId = readEnv('GITHUB_ARTICLE_REELS_WORKFLOW_ID') || 'asnoticias-portal-article-reels.yml';
const allowedPublicationModes = new Set(['now', 'scheduled', 'review']);
const ruleBasedPublicationChannels: Record<string, boolean> = {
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

function normalizeBooleanOption(value: unknown, fallback = false) {
  if (value === true || value === 'true' || value === '1' || value === 1) return true;
  if (value === false || value === 'false' || value === '0' || value === 0) return false;
  return fallback;
}

function buildPublicationChannelsForClassification(isFeatured: boolean, isBreaking: boolean) {
  return {
    ...ruleBasedPublicationChannels,
    instagram_feed: isFeatured,
    facebook: isFeatured,
    linkedin: isFeatured,
    instagram_reel: isBreaking,
    youtube: isBreaking,
    tiktok: isBreaking,
  };
}

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const rawHeader = request.headers.authorization || request.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function normalizeRole(value: unknown) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '_').replace(/-/g, '_');
}

function isAdminRole(value: unknown) {
  const role = normalizeRole(value);
  return role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin';
}

function isEditorRole(value: unknown) {
  const role = normalizeRole(value);
  return isAdminRole(role) || role === 'editor' || role === 'partner';
}

function normalizePublicationOptions(body: Record<string, unknown>) {
  const rawMode = String(body.publicationMode || body.publication_mode || 'now').trim().toLowerCase();
  const mode = allowedPublicationModes.has(rawMode) ? rawMode : 'now';
  const isFeatured = normalizeBooleanOption(body.isFeatured ?? body.is_featured ?? body.featured ?? body.destacado, false);
  const isBreaking = normalizeBooleanOption(body.isBreaking ?? body.is_breaking ?? body.breaking, false);
  const channels = buildPublicationChannelsForClassification(isFeatured, isBreaking);
  if (mode === 'review') {
    return {
      mode,
      scheduledAt: '',
      channels,
      isFeatured,
      isBreaking,
    };
  }
  const scheduledAt = String(body.scheduledAt || body.scheduled_at || '').trim();
  const scheduledTime = new Date(scheduledAt).getTime();
  const validScheduledAt = Number.isFinite(scheduledTime) && scheduledTime > Date.now() + 60_000
    ? new Date(scheduledTime).toISOString()
    : '';

  return {
    mode: mode === 'scheduled' && !validScheduledAt ? 'now' : mode,
    scheduledAt: mode === 'scheduled' ? validScheduledAt : '',
    channels,
    isFeatured,
    isBreaking,
  };
}

async function dispatchSuggestionWorkflow(suggestionId: string, workflowId = githubWorkflowId, inputs: Record<string, string> = {}) {
  if (!githubToken) throw new Error('Token de GitHub ausente para activar el generador.');

  const dispatchResponse = await fetch(`https://api.github.com/repos/${githubOwner}/${githubRepo}/actions/workflows/${workflowId}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'ASNoticias-Editorial-Dispatch',
    },
    body: JSON.stringify({
      ref: githubRef.replace(/^refs\/heads\//, ''),
      inputs: { suggestion_id: suggestionId, ...inputs },
    }),
  });

  if (!dispatchResponse.ok) {
    const detail = await dispatchResponse.text().catch(() => '');
    throw new Error(`No se pudo activar GitHub Actions (${dispatchResponse.status}). ${detail}`.trim());
  }
}

function shouldGenerateReelOnly(body: Record<string, unknown>) {
  return body.reelOnly === true
    || body.reel_only === true
    || String(body.action || '').trim().toLowerCase() === 'reel_only';
}

function shouldGenerateArticleOnly(body: Record<string, unknown>) {
  return body.articleOnly === true
    || body.article_only === true
    || String(body.action || '').trim().toLowerCase() === 'article_only';
}

function preserveGenerationTemplateOptions(options: Record<string, unknown>) {
  const preserved: Record<string, unknown> = {};
  for (const key of ['reelTemplate', 'template', 'publicSuggestionId', 'reelNarrationOverride', 'reelTitle', 'reelCaption', 'reelSocial', 'reelProgress']) {
    const value = options[key];
    if (typeof value === 'string' && value.trim()) preserved[key] = value;
    else if (value && typeof value === 'object' && !Array.isArray(value)) preserved[key] = value;
  }
  return preserved;
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  try {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'Método no permitido.' });
      return;
    }

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      response.status(503).json({ error: 'Configuración de Supabase ausente.' });
      return;
    }

    const token = getBearerToken(request);
    if (!token) {
      response.status(401).json({ error: 'Sesión ausente.' });
      return;
    }

    const service = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    const authUser = authData.user;
    if (authError || !authUser) {
      response.status(401).json({ error: 'Sesión inválida.' });
      return;
    }

    const { data: appUser, error: userError } = await service
      .from('users')
      .select('uid,email,role,supabase_auth_id')
      .or(`supabase_auth_id.eq.${authUser.id},email.eq.${String(authUser.email || '').toLowerCase()}`)
      .maybeSingle();

    if (userError || !isEditorRole(appUser?.role)) {
      response.status(403).json({ error: 'Solo editores y administradores de AS Noticias pueden publicar desde pautas.' });
      return;
    }

    const suggestionId = String(request.body?.suggestion_id || request.body?.suggestionId || '').trim();
    if (!suggestionId) {
      response.status(400).json({ error: 'Pauta ausente.' });
      return;
    }

    const { data: suggestion, error: suggestionError } = await service
      .from('editorial_suggestions')
      .select('id,title,content_kind,generation_status,generation_error,generation_options')
      .eq('id', suggestionId)
      .maybeSingle();

    if (suggestionError || !suggestion) {
      response.status(404).json({ error: 'Pauta no encontrada.' });
      return;
    }

    if (String(request.body?.mode || '').trim().toLowerCase() !== 'dispatch') {
      response.status(400).json({ error: 'Usa el generador editorial de GitHub Actions para publicar esta pauta.' });
      return;
    }

    const body = request.body || {};
    const savedGenerationOptions = suggestion.generation_options && typeof suggestion.generation_options === 'object' && !Array.isArray(suggestion.generation_options)
      ? suggestion.generation_options as Record<string, unknown>
      : {};
    const savedMode = String(savedGenerationOptions.mode || '').trim().toLowerCase();
    const publicationOptions = normalizePublicationOptions({
      ...savedGenerationOptions,
      ...body,
      publicationMode: savedMode === 'review' ? 'review' : (body.publicationMode || body.publication_mode || savedGenerationOptions.mode),
    });
    const reelOnly = shouldGenerateReelOnly(body);
    const articleOnly = shouldGenerateArticleOnly(body);
    const { error: markError } = await service
      .from('editorial_suggestions')
      .update({
        generation_status: 'running',
        generation_started_at: new Date().toISOString(),
        generation_finished_at: null,
        generation_error: null,
        generation_options: {
          ...preserveGenerationTemplateOptions(savedGenerationOptions),
          ...publicationOptions,
          reelOnly,
          articleOnly,
          forceGenerate: true,
          previousGenerationStatus: suggestion.generation_status || null,
          previousGenerationError: suggestion.generation_error || null,
          requestedBy: appUser.uid || appUser.email || authUser.id,
          requestedAt: new Date().toISOString(),
        },
      })
      .eq('id', suggestionId);

    if (markError) {
      response.status(500).json({ error: 'No se pudo preparar la pauta para el generador.' });
      return;
    }

    const contentKind = String(suggestion.content_kind || 'article').trim().toLowerCase();
    const workflow = articleOnly
      ? githubWorkflowId
      : reelOnly
      ? githubReelsWorkflowId
      : contentKind === 'reels'
      ? githubReelsWorkflowId
      : contentKind === 'article_reels'
        ? githubArticleReelsWorkflowId
        : githubWorkflowId;
    const workflowInputs: Record<string, string> = {};
    if (workflow === githubReelsWorkflowId || workflow === githubArticleReelsWorkflowId) {
      workflowInputs.dry_run = publicationOptions.mode === 'review' ? 'true' : 'false';
    }

    try {
      await dispatchSuggestionWorkflow(suggestionId, workflow, workflowInputs);
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : 'No se pudo activar GitHub Actions.';
      await service
        .from('editorial_suggestions')
        .update({
          generation_status: 'failed',
          generation_finished_at: new Date().toISOString(),
          generation_error: message,
        })
        .eq('id', suggestionId);
      response.status(502).json({ error: message });
      return;
    }

    response.status(202).json({
      ok: true,
      suggestion_id: suggestionId,
      title: suggestion.title,
      workflow,
      repository: `${githubOwner}/${githubRepo}`,
      message: 'Pauta enviada al generador editorial.',
    });
  } catch (error) {
    console.error('generate-suggestion-post error', error);
    response.status(500).json({
      error: error instanceof Error ? error.message.slice(0, 500) : 'No se pudo enviar la pauta al generador.',
    });
  }
}
