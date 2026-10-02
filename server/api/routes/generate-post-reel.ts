import { createClient } from '@supabase/supabase-js';
import { readEnv } from '../_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const githubToken = readEnv('GITHUB_DISPATCH_TOKEN', 'ASNOTICIAS_GITHUB_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN');
const githubOwner = readEnv('GITHUB_OWNER') || 'asnoticiasarchena';
const githubRepo = readEnv('GITHUB_REPO') || 'asnoticias-portal';
const githubRef = readEnv('GITHUB_REF_NAME', 'GITHUB_REF') || 'main';
const githubReelsWorkflowId = readEnv('GITHUB_REELS_WORKFLOW_ID') || 'asnoticias-portal-reels.yml';
const siteUrl = (readEnv('SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const rawHeader = request.headers.authorization || request.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function normalizeRole(value: unknown) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '_').replace(/-/g, '_');
}

function isEditorRole(value: unknown) {
  const role = normalizeRole(value);
  return ['admin', 'administrator', 'owner', 'super_admin', 'editor', 'partner'].includes(role);
}

function compactText(value: unknown, maxLength = 0) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return maxLength > 0 && text.length > maxLength ? text.slice(0, maxLength).trim() : text;
}

function normalizeUrl(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    return new URL(raw, siteUrl).toString();
  } catch {
    return '';
  }
}

function isImageUrl(value: unknown) {
  const url = normalizeUrl(value);
  return /^https?:\/\//i.test(url)
    && (/\/post-images\/|\/studio-attachments\/|\.(jpe?g|png|webp|avif)(\?|$)/i.test(url));
}

function extractContentImageUrls(value: unknown) {
  const blocks = Array.isArray(value) ? value.map((item) => String(item || '')) : [String(value || '')];
  const urls: string[] = [];
  for (const block of blocks) {
    for (const match of block.matchAll(/!\[[^\]]*]\((https?:\/\/[^)\s]+)\)/gi)) urls.push(match[1]);
    for (const match of block.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) urls.push(match[1]);
  }
  return urls.map(normalizeUrl).filter(isImageUrl);
}

function collectPostImageUrls(post: Record<string, any>) {
  const meta = post.editorial_meta && typeof post.editorial_meta === 'object' && !Array.isArray(post.editorial_meta)
    ? post.editorial_meta
    : {};
  const urls = [
    post.image_url,
    ...(Array.isArray(meta.sourceGalleryImages) ? meta.sourceGalleryImages : []),
    ...extractContentImageUrls(post.content),
  ].map(normalizeUrl).filter(isImageUrl);
  return Array.from(new Set(urls));
}

function readChannels(bodyChannels: unknown) {
  if (Array.isArray(bodyChannels)) {
    return bodyChannels.reduce<Record<string, boolean>>((acc, item) => {
      const key = String(item || '').trim();
      if (key) acc[key] = true;
      return acc;
    }, {});
  }
  return bodyChannels && typeof bodyChannels === 'object'
    ? bodyChannels as Record<string, unknown>
    : {};
}

function normalizeVideoChannels(post: Record<string, any>, body: Record<string, unknown>) {
  const raw = readChannels(body.channels);
  const breakingDefaults = body.includeBreakingDefaults !== false && body.include_breaking_defaults !== false && Boolean(post.is_breaking || post.is_featured);
  const channels = {
    instagram_reel: raw.instagram_reel === true || raw.reels === true || raw.instagram === true || breakingDefaults,
    youtube: raw.youtube === true || raw.youtube_video === true || breakingDefaults,
    tiktok: raw.tiktok === true || raw.tiktok_video === true || breakingDefaults,
    threads: raw.threads_video === true || breakingDefaults,
    facebook: raw.facebook_video === true || breakingDefaults,
    linkedin: raw.linkedin_video === true,
    x_twitter: raw.x_twitter_video === true,
  };
  return channels;
}

function hasAnyVideoChannel(channels: Record<string, boolean>) {
  return Object.values(channels).some(Boolean);
}

async function dispatchReelWorkflow(suggestionId: string) {
  if (!githubToken) throw new Error('Token de GitHub ausente para activar el generador de vídeo.');
  const dispatchResponse = await fetch(`https://api.github.com/repos/${githubOwner}/${githubRepo}/actions/workflows/${githubReelsWorkflowId}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'ASNoticias-Article-Reel-Dispatch',
    },
    body: JSON.stringify({
      ref: githubRef.replace(/^refs\/heads\//, ''),
      inputs: { suggestion_id: suggestionId, dry_run: 'false' },
    }),
  });
  if (!dispatchResponse.ok) {
    const detail = await dispatchResponse.text().catch(() => '');
    throw new Error(`No se pudo activar GitHub Actions (${dispatchResponse.status}). ${detail}`.trim());
  }
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  try {
    if (request.method !== 'POST') {
      response.status(405).json({ success: false, error: 'Método no permitido.' });
      return;
    }
    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      response.status(503).json({ success: false, error: 'Configuración de Supabase ausente.' });
      return;
    }

    const token = getBearerToken(request);
    if (!token) {
      response.status(401).json({ success: false, error: 'Sesión ausente.' });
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
      response.status(401).json({ success: false, error: 'Sesión inválida.' });
      return;
    }

    const { data: appUser, error: userError } = await service
      .from('users')
      .select('uid,email,role,supabase_auth_id')
      .or(`supabase_auth_id.eq.${authUser.id},email.eq.${String(authUser.email || '').toLowerCase()}`)
      .maybeSingle();

    if (userError || !isEditorRole(appUser?.role)) {
      response.status(403).json({ success: false, error: 'Solo editores pueden generar vídeo de artículo.' });
      return;
    }

    const postId = String(request.body?.post_id || request.body?.postId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(postId)) {
      response.status(400).json({ success: false, error: 'Post inválido.' });
      return;
    }

    const { data: post, error: postError } = await service
      .from('posts')
      .select('id,slug,title,summary,category,tags,image_url,image_alt,image_caption,content,is_breaking,is_featured,status,deleted_at,published_at,editorial_meta')
      .eq('id', postId)
      .maybeSingle();

    if (postError) throw postError;
    if (!post || post.deleted_at || !['published', 'scheduled'].includes(post.status)) {
      response.status(404).json({ success: false, error: 'Post publicado o programado no encontrado.' });
      return;
    }

    if (post.is_breaking || post.is_featured) {
      const { data: suggestionId, error } = await service.rpc('ensure_priority_article_video', { post_id: post.id });
      if (error) throw error;
      response.status(202).json({ success: true, suggestion_id: suggestionId, workflow: githubReelsWorkflowId, automatic: true });
      return;
    }

    const channels = normalizeVideoChannels(post, request.body || {});
    if (!hasAnyVideoChannel(channels)) {
      response.status(200).json({ success: true, skipped: true, reason: 'no_video_channels' });
      return;
    }

    const attachmentUrls = collectPostImageUrls(post);
    if (!attachmentUrls.length) {
      response.status(400).json({ success: false, error: 'El artículo no tiene imágenes válidas para generar vídeo.' });
      return;
    }

    const meta = post.editorial_meta && typeof post.editorial_meta === 'object' && !Array.isArray(post.editorial_meta)
      ? post.editorial_meta as Record<string, unknown>
      : {};
    const postUrl = `${siteUrl}/noticia/${post.slug}`;
    const sourceUrl = `${postUrl}#video`;
    const now = new Date().toISOString();
    const generationOptions = {
      mode: 'now',
      channels,
      articleVideo: true,
      source: 'article-video-channels',
      articleUrl: postUrl,
      requestedBy: appUser?.uid || appUser?.email || authUser.id,
      requestedAt: now,
    };
    const suggestionPayload = {
      title: compactText(post.title, 180) || 'Vídeo AS Noticias',
      summary: compactText(post.summary || post.title, 4000),
      category: post.category || 'noticias',
      source_name: 'AS Noticias',
      source_url: sourceUrl,
      source_published_at: post.published_at || now,
      territory: compactText(meta.territory || 'Interés general', 120),
      score: 100,
      status: 'accepted',
      reason: 'Vídeo generado desde artículo publicado.',
      tags: ['Artículo', 'Vídeo', post.category, meta.territory].filter(Boolean),
      is_favorite: true,
      generation_status: 'running',
      generation_started_at: now,
      generation_finished_at: null,
      generation_error: null,
      content_kind: 'reels',
      generated_post_id: post.id,
      generated_reel_url: null,
      generated_reel_provider_url: null,
      generated_reel_provider_id: null,
      generation_options: generationOptions,
      attachment_urls: attachmentUrls,
      attachment_names: attachmentUrls.map((_, index) => index === 0 ? 'Portada del artículo' : `Imagen ${index + 1}`),
      attachment_kinds: attachmentUrls.map(() => 'image'),
    };

    const { data: existing, error: existingError } = await service
      .from('editorial_suggestions')
      .select('id')
      .eq('source_url', sourceUrl)
      .maybeSingle();
    if (existingError) throw existingError;

    const saveResult = existing?.id
      ? await service
        .from('editorial_suggestions')
        .update(suggestionPayload)
        .eq('id', existing.id)
        .select('id,title')
        .single()
      : await service
        .from('editorial_suggestions')
        .insert(suggestionPayload)
        .select('id,title')
        .single();

    if (saveResult.error || !saveResult.data?.id) throw saveResult.error || new Error('No se pudo crear la pauta de vídeo.');

    try {
      await dispatchReelWorkflow(saveResult.data.id);
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : 'No se pudo activar GitHub Actions.';
      await service
        .from('editorial_suggestions')
        .update({
          generation_status: 'failed',
          generation_finished_at: new Date().toISOString(),
          generation_error: message,
        })
        .eq('id', saveResult.data.id);
      response.status(502).json({ success: false, error: message, suggestion_id: saveResult.data.id });
      return;
    }

    response.status(202).json({
      success: true,
      suggestion_id: saveResult.data.id,
      workflow: githubReelsWorkflowId,
      channels,
      attachment_count: attachmentUrls.length,
    });
  } catch (error) {
    console.error('generate-post-reel error', error);
    response.status(500).json({
      success: false,
      error: error instanceof Error ? error.message.slice(0, 500) : 'No se pudo generar el vídeo del artículo.',
    });
  }
}
