import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from './_database.js';
import { readEnv } from './_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const siteUrl = readEnv('SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es';
const jwtSecret = readEnv('JWT_SECRET');
const portalCompanyUid = readEnv('PORTAL_SOCIAL_COMPANY_UID') || 'D_ABDETNpc';
const linkedinOrganizationUrnEnv = readEnv('PORTAL_SOCIAL_LINKEDIN_ORGANIZATION_URN', 'LINKEDIN_ORGANIZATION_URN');
const cronSecret = readEnv('PORTAL_SOCIAL_CRON_SECRET');

const SOCIAL_BUCKET = 'post-images';
const STORY_WIDTH = 1080;
const STORY_HEIGHT = 1920;
const STORY_MAX_RECORDS = 5;
const LINKEDIN_VERSION = '202607';
const ENCRYPTED_TOKEN_PREFIX = 'enc:v1:';

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 1,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 5000,
      allowExitOnIdle: true,
    })
  : null;

class PermanentSocialPublishError extends Error {}

function getHeader(request: { headers: Record<string, string | string[] | undefined> }, name: string) {
  const direct = request.headers[name] || request.headers[name.toLowerCase()];
  return Array.isArray(direct) ? direct[0] : String(direct || '');
}

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const match = getHeader(request, 'authorization').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function isAuthorized(request: { headers: Record<string, string | string[] | undefined> }) {
  const bearer = getBearerToken(request);
  if (supabaseServiceRoleKey && bearer === supabaseServiceRoleKey) return true;
  const receivedCronSecret = getHeader(request, 'x-cron-secret');
  return Boolean(cronSecret && receivedCronSecret && receivedCronSecret === cronSecret);
}

function parseLimit(value: unknown) {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(String(raw || STORY_MAX_RECORDS), 10);
  if (!Number.isFinite(parsed)) return STORY_MAX_RECORDS;
  return Math.max(1, Math.min(parsed, 10));
}

function compactText(value: unknown) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function truncateText(value: unknown, maxLength: number) {
  const text = compactText(value);
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}...`;
}

function escapeXml(value: unknown) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function parseJsonObject(value: unknown): Record<string, any> {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function absolutePortalUrl(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const storageMatch = raw.match(/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/(.+)$/i);
  if (storageMatch?.[1]) return `${siteUrl.replace(/\/+$/, '')}/storage/${storageMatch[1]}`;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return `${siteUrl.replace(/\/+$/, '')}${raw}`;
  return `${siteUrl.replace(/\/+$/, '')}/${raw}`;
}

function buildPostUrl(post: any) {
  return `${siteUrl.replace(/\/+$/, '')}/noticia/${post.slug}`;
}

function decryptPassword(stored: string) {
  try {
    const parts = stored.split(':');
    if (parts.length !== 3 || parts[0].length !== 24) return stored;
    if (!jwtSecret) throw new Error('JWT_SECRET ausente');
    const key = crypto.createHash('sha256').update(jwtSecret).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[0], 'hex'), {
      authTagLength: 16,
    });
    decipher.setAuthTag(Buffer.from(parts[1], 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(parts[2], 'hex')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

function encryptPassword(plaintext: string) {
  if (!jwtSecret) throw new Error('JWT_SECRET ausente');
  const key = crypto.createHash('sha256').update(jwtSecret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSocialToken(value: unknown) {
  const token = String(value || '').trim();
  if (!token) return '';
  if (!token.startsWith(ENCRYPTED_TOKEN_PREFIX)) return token;
  return decryptPassword(token.slice(ENCRYPTED_TOKEN_PREFIX.length)) || '';
}

function encryptSocialToken(value: string) {
  return `${ENCRYPTED_TOKEN_PREFIX}${encryptPassword(value)}`;
}

async function fetchBuffer(url: string) {
  const response = await fetch(url, {
    headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*' },
  });
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (!response.ok || !contentType.startsWith('image/')) {
    throw new Error(`Imagem indisponivel (${response.status})`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function loadLogoBuffer() {
  const localPath = path.join(process.cwd(), 'public', 'brand', 'asnoticias-logo-white.png');
  try {
    return await fs.readFile(localPath);
  } catch {
    return fetchBuffer(`${siteUrl.replace(/\/+$/, '')}/brand/asnoticias-logo-white.png`);
  }
}

async function loadStoryFontBase64() {
  const localPath = path.join(process.cwd(), 'public', 'fonts', 'InterVariable.ttf');
  try {
    return (await fs.readFile(localPath)).toString('base64');
  } catch {
    try {
      const response = await fetch(`${siteUrl.replace(/\/+$/, '')}/fonts/InterVariable.ttf`);
      if (!response.ok) return '';
      return Buffer.from(await response.arrayBuffer()).toString('base64');
    } catch {
      return '';
    }
  }
}

function wrapText(value: unknown, maxChars: number, maxLines: number) {
  const words = compactText(value).split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word;
    if (lines.length >= maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (words.length && lines.length === maxLines) {
    const joined = lines.join(' ');
    if (joined.length < compactText(value).length) {
      lines[lines.length - 1] = truncateText(lines[lines.length - 1], Math.max(8, lines[lines.length - 1].length - 1));
    }
  }
  return lines;
}

function textSpans(lines: string[], x: number, y: number, lineHeight: number) {
  return lines
    .map((line, index) => `<tspan x="${x}" y="${y + index * lineHeight}">${escapeXml(line)}</tspan>`)
    .join('');
}

async function buildStoryImage(post: any) {
  const coverUrl = absolutePortalUrl(post.image_url);
  if (!coverUrl) throw new PermanentSocialPublishError('Post sem imagem de capa para Stories.');

  const [coverBuffer, logoBuffer, storyFontBase64] = await Promise.all([
    fetchBuffer(coverUrl),
    loadLogoBuffer(),
    loadStoryFontBase64(),
  ]);
  const background = await sharp(coverBuffer)
    .resize(STORY_WIDTH, STORY_HEIGHT, { fit: 'cover', position: 'center' })
    .jpeg({ quality: 92 })
    .toBuffer();

  const title = compactText(post.title);
  const summary = truncateText(post.summary, 130);
  const postUrl = buildPostUrl(post);
  const displayUrl = postUrl.replace(/^https?:\/\//i, '');
  const titleLines = wrapText(title, title.length > 82 ? 23 : 25, 5);
  const titleSize = titleLines.length >= 5 ? 54 : titleLines.length === 4 ? 60 : 68;
  const titleLineHeight = Math.round(titleSize * 1.12);
  const summaryLines = wrapText(summary, 38, 3);
  const logoBase64 = logoBuffer.toString('base64');
  const fontStyle = storyFontBase64
    ? `@font-face{font-family:AsNoticiasStory;src:url(data:font/truetype;base64,${storyFontBase64}) format('truetype');font-weight:100 900;} .storyText{font-family:AsNoticiasStory, Arial, sans-serif;}`
    : `.storyText{font-family:Arial, sans-serif;}`;

  const overlaySvg = `
    <svg width="${STORY_WIDTH}" height="${STORY_HEIGHT}" viewBox="0 0 ${STORY_WIDTH} ${STORY_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <style>${fontStyle}</style>
        <linearGradient id="bottomFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0" />
          <stop offset="34%" stop-color="#000000" stop-opacity="0.48" />
          <stop offset="70%" stop-color="#000000" stop-opacity="0.88" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0.96" />
        </linearGradient>
        <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.58" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </linearGradient>
      </defs>
      <rect width="1080" height="1920" fill="#000" opacity="0.12" />
      <rect y="0" width="1080" height="360" fill="url(#topFade)" />
      <rect y="520" width="1080" height="1400" fill="url(#bottomFade)" />
      <image href="data:image/png;base64,${logoBase64}" x="72" y="76" width="208" height="68" preserveAspectRatio="xMinYMid meet" />
      <text class="storyText" x="72" y="1206" font-size="28" font-weight="800" letter-spacing="4" fill="#FACC15">AS NOTICIAS</text>
      <text class="storyText" x="72" y="1290" font-size="${titleSize}" font-weight="900" fill="#FFFFFF">${textSpans(titleLines, 72, 1290, titleLineHeight)}</text>
      <text class="storyText" x="72" y="${1324 + titleLines.length * titleLineHeight}" font-size="34" font-weight="500" fill="#F4F4F5">${textSpans(summaryLines, 72, 1324 + titleLines.length * titleLineHeight, 44)}</text>
      <rect x="72" y="1746" width="936" height="1.5" fill="#FFFFFF" opacity="0.38" />
      <text class="storyText" x="72" y="1810" font-size="31" font-weight="800" fill="#FFFFFF">Lee la noticia completa</text>
      <text class="storyText" x="72" y="1856" font-size="25" font-weight="600" fill="#FACC15">${escapeXml(displayUrl)}</text>
    </svg>
  `;

  return sharp(background)
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
    .jpeg({ quality: 90, progressive: true })
    .toBuffer();
}

async function uploadStoryImage(post: any) {
  if (!supabaseUrl || !supabaseServiceRoleKey) throw new Error('Supabase Storage nao configurado.');
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const storyBuffer = await buildStoryImage(post);
  const date = new Date().toISOString().slice(0, 10);
  const objectPath = `social-stories/${date}/${post.slug}-${post.id}.jpg`;
  const { error } = await supabase.storage.from(SOCIAL_BUCKET).upload(objectPath, storyBuffer, {
    contentType: 'image/jpeg',
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) throw error;
  const { data } = supabase.storage.from(SOCIAL_BUCKET).getPublicUrl(objectPath);
  return data.publicUrl;
}

async function refreshInstagramToken(client: pg.PoolClient, account: any, accessToken: string) {
  const expiresAt = account.token_expires_at ? new Date(account.token_expires_at).getTime() : 0;
  if (expiresAt && expiresAt > Date.now() + 5 * 60 * 1000) return accessToken;

  const response = await fetch(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({
    grant_type: 'ig_refresh_token',
    access_token: accessToken,
  })}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) return accessToken;

  const nextExpiresAt = data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : null;
  await client.query(
    `
    update public.company_social_accounts
    set access_token = $2,
        refresh_token = $2,
        token_expires_at = $3,
        updated_at = now()
    where uid = $1
    `,
    [account.uid, encryptSocialToken(String(data.access_token)), nextExpiresAt],
  );
  return String(data.access_token);
}

async function waitForInstagramContainer(baseUrl: string, creationId: string, token: string) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await fetch(`${baseUrl}/${creationId}?${new URLSearchParams({
      fields: 'status_code,status',
      access_token: token,
    })}`);
    const data = await response.json().catch(() => ({}));
    const status = String(data.status_code || data.status || '').toUpperCase();
    if (!response.ok) throw new Error(data?.error?.message || `Instagram status ${response.status}`);
    if (!status || status === 'FINISHED' || status === 'PUBLISHED') return;
    if (status === 'ERROR' || status === 'EXPIRED') throw new Error(`Instagram processou Stories com status ${status}.`);
    await new Promise((resolve) => setTimeout(resolve, 1500 + attempt * 500));
  }
}

async function resolveInstagramAccountId(client: pg.PoolClient, account: any, token: string) {
  const metadata = parseJsonObject(account.metadata);
  if (metadata.tokenType !== 'instagram_login') return String(account.account_id || '').trim();

  const response = await fetch('https://graph.instagram.com/v25.0/me?fields=id,username,account_type', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.id) {
    throw new Error(data?.error?.message || `Instagram me ${response.status}`);
  }

  const resolvedId = String(data.id);
  if (resolvedId && resolvedId !== String(account.account_id || '')) {
    await client.query(
      `
      update public.company_social_accounts
      set account_id = $2,
          metadata = jsonb_set(coalesce(metadata::jsonb, '{}'::jsonb), '{userId}', to_jsonb($2::text), true)::json,
          updated_at = now()
      where uid = $1
      `,
      [account.uid, resolvedId],
    );
  }
  return resolvedId;
}

async function publishInstagramStory(client: pg.PoolClient, item: any) {
  const account = item.instagram_account;
  if (!account) throw new PermanentSocialPublishError('Conta do Instagram do AS Noticias nao encontrada.');
  if (!account.account_id) throw new PermanentSocialPublishError('Conta do Instagram sem account_id.');

  let token = decryptSocialToken(account.access_token);
  if (!token) throw new PermanentSocialPublishError('Token do Instagram vazio.');
  token = await refreshInstagramToken(client, account, token);
  const instagramAccountId = await resolveInstagramAccountId(client, account, token);

  const storyImageUrl = await uploadStoryImage(item.post);
  const baseUrl = 'https://graph.instagram.com/v25.0';
  const createResponse = await fetch(`${baseUrl}/${instagramAccountId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      access_token: token,
      media_type: 'STORIES',
      image_url: storyImageUrl,
    }),
  });
  const createData = await createResponse.json().catch(() => ({}));
  if (!createResponse.ok || !createData.id) {
    throw new Error(createData?.error?.message || `Instagram create ${createResponse.status}`);
  }

  await waitForInstagramContainer(baseUrl, String(createData.id), token);

  const publishResponse = await fetch(`${baseUrl}/${account.account_id}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      access_token: token,
      creation_id: String(createData.id),
    }),
  });
  const publishData = await publishResponse.json().catch(() => ({}));
  if (!publishResponse.ok || !publishData.id) {
    throw new Error(publishData?.error?.message || `Instagram publish ${publishResponse.status}`);
  }

  return {
    providerId: String(publishData.id),
    providerUrl: '',
    assetUrl: storyImageUrl,
    message: 'Stories publicado no Instagram.',
  };
}

function resolveLinkedInOrganizationUrn(account: any) {
  const metadata = parseJsonObject(account?.metadata);
  const candidates = [
    linkedinOrganizationUrnEnv,
    metadata.organizationUrn,
    metadata.organization_urn,
    metadata.linkedinOrganizationUrn,
    metadata.linkedin_organization_urn,
    metadata.organizationId,
    metadata.organization_id,
    metadata.companyPageId,
    metadata.company_page_id,
    metadata.pageId,
    metadata.page_id,
    account?.page_id,
  ].map((value) => String(value || '').trim()).filter(Boolean);

  for (const candidate of candidates) {
    if (/^urn:li:organization:\d+$/i.test(candidate)) return candidate;
    if (/^\d+$/.test(candidate)) return `urn:li:organization:${candidate}`;
  }
  return '';
}

function linkedInText(post: any) {
  const postUrl = buildPostUrl(post);
  const parts = [
    compactText(post.title),
    truncateText(post.summary, 260),
    postUrl,
  ].filter(Boolean);
  return parts.join('\n\n');
}

async function publishLinkedInCompany(item: any) {
  const account = item.linkedin_account;
  if (!account) throw new PermanentSocialPublishError('Conta do LinkedIn do AS Noticias nao encontrada.');

  const organizationUrn = resolveLinkedInOrganizationUrn(account);
  if (!organizationUrn) {
    throw new PermanentSocialPublishError('LinkedIn conectado como perfil; falta organization URN para publicar na pagina da empresa.');
  }

  const token = decryptSocialToken(account.access_token);
  if (!token) throw new PermanentSocialPublishError('Token do LinkedIn vazio.');

  const post = item.post;
  const postUrl = buildPostUrl(post);
  const body = {
    author: organizationUrn,
    lifecycleState: 'PUBLISHED',
    specificContent: {
      'com.linkedin.ugc.ShareContent': {
        shareCommentary: { text: linkedInText(post) },
        shareMediaCategory: 'ARTICLE',
        media: [
          {
            status: 'READY',
            originalUrl: postUrl,
            title: { text: truncateText(post.title, 180) },
            description: { text: truncateText(post.summary, 250) },
          },
        ],
      },
    },
    visibility: {
      'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC',
    },
  };

  const response = await fetch('https://api.linkedin.com/v2/ugcPosts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': LINKEDIN_VERSION,
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  const urn = response.headers.get('x-restli-id') || data.id || '';
  if (!response.ok || !urn) {
    throw new Error(data?.message || data?.error?.message || `LinkedIn ${response.status}`);
  }

  return {
    providerId: String(urn),
    providerUrl: `https://www.linkedin.com/feed/update/${encodeURIComponent(String(urn))}`,
    assetUrl: '',
    message: 'Post publicado no LinkedIn da empresa.',
  };
}

async function claimDueItems(client: pg.PoolClient, limit: number, postId?: string) {
  await client.query(
    `
    update public.portal_social_publications
    set status = 'failed'::public.portal_social_publication_status,
        next_attempt_at = now(),
        last_error = coalesce(last_error, 'Execucao anterior ficou presa em publishing.'),
        updated_at = now()
    where status = 'publishing'::public.portal_social_publication_status
      and updated_at < now() - interval '20 minutes'
    `,
  );

  const params: unknown[] = [limit];
  let postFilter = '';
  if (postId) {
    params.push(postId);
    postFilter = `and social.post_id = $${params.length}`;
  }

  const { rows } = await client.query(
    `
    with due as (
      select social.id
      from public.portal_social_publications social
      join public.posts post on post.id = social.post_id
      where social.status in ('pending'::public.portal_social_publication_status, 'failed'::public.portal_social_publication_status)
        and social.next_attempt_at <= now()
        and social.attempts < social.max_attempts
        and post.status = 'published'::public.post_status
        and post.deleted_at is null
        ${postFilter}
      order by social.created_at asc
      limit $1
      for update skip locked
    )
    update public.portal_social_publications social
    set status = 'publishing'::public.portal_social_publication_status,
        attempts = attempts + 1,
        last_error = null,
        updated_at = now()
    from due
    where social.id = due.id
    returning social.*
    `,
    params,
  );
  return rows;
}

async function loadPublishContext(client: pg.PoolClient, item: any) {
  const { rows } = await client.query(
    `
    select
      to_jsonb(post.*) as post,
      (
        select to_jsonb(account.*)
        from public.company_social_accounts account
        where account.company_uid = $2
          and account.platform = 'instagram'::public.social_platform
          and account.active = true
        order by account.updated_at desc
        limit 1
      ) as instagram_account,
      (
        select to_jsonb(account.*)
        from public.company_social_accounts account
        where account.company_uid = $2
          and account.platform = 'linkedin'::public.social_platform
          and account.active = true
        order by account.updated_at desc
        limit 1
      ) as linkedin_account
    from public.posts post
    where post.id = $1
    limit 1
    `,
    [item.post_id, portalCompanyUid],
  );
  return { ...item, ...(rows[0] || {}) };
}

async function markPublished(client: pg.PoolClient, item: any, result: any) {
  await client.query(
    `
    update public.portal_social_publications
    set status = 'published'::public.portal_social_publication_status,
        provider_id = $2,
        provider_url = nullif($3, ''),
        asset_url = nullif($4, ''),
        last_error = null,
        published_at = now(),
        updated_at = now()
    where id = $1
    `,
    [item.id, result.providerId, result.providerUrl || '', result.assetUrl || ''],
  );
}

async function markFailed(client: pg.PoolClient, item: any, error: unknown) {
  const message = error instanceof Error ? error.message : String(error || 'Falha desconhecida');
  const permanent = error instanceof PermanentSocialPublishError;
  const nextStatus = permanent || item.attempts >= item.max_attempts
    ? 'skipped'
    : 'failed';
  const delayMinutes = Math.min(60, Math.max(3, 2 ** Math.max(1, Number(item.attempts || 1))));
  await client.query(
    `
    update public.portal_social_publications
    set status = $2::public.portal_social_publication_status,
        last_error = $3,
        next_attempt_at = case
          when $2 = 'failed' then now() + ($4::text || ' minutes')::interval
          else next_attempt_at
        end,
        updated_at = now()
    where id = $1
    `,
    [item.id, nextStatus, message.slice(0, 1000), delayMinutes],
  );
  return { status: nextStatus, error: message };
}

async function processItem(client: pg.PoolClient, claimedItem: any) {
  const item = await loadPublishContext(client, claimedItem);
  if (!item.post) throw new PermanentSocialPublishError('Post publicado nao encontrado.');

  if (item.platform === 'instagram_story') {
    const result = await publishInstagramStory(client, item);
    await markPublished(client, item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, assetUrl: result.assetUrl };
  }
  if (item.platform === 'linkedin') {
    const result = await publishLinkedInCompany(item);
    await markPublished(client, item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl };
  }

  throw new PermanentSocialPublishError(`Plataforma social desconhecida: ${item.platform}`);
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (request.method !== 'POST' && request.method !== 'GET') {
    response.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }
  if (!pool || !supabaseUrl || !supabaseServiceRoleKey) {
    response.status(503).json({ success: false, error: 'Configuracao social ausente.' });
    return;
  }
  if (!isAuthorized(request)) {
    response.status(401).json({ success: false, error: 'Nao autorizado.' });
    return;
  }

  const limit = parseLimit(request.query?.limit);
  const body = request.method === 'POST' ? (request.body || {}) : {};
  const postId = String(body.post_id || body.postId || request.query?.post_id || '').trim();

  const client = await pool.connect();
  try {
    const claimed = await claimDueItems(client, limit, postId || undefined);
    const results: any[] = [];
    for (const item of claimed) {
      try {
        results.push(await processItem(client, item));
      } catch (error) {
        const failed = await markFailed(client, item, error);
        results.push({ id: item.id, platform: item.platform, ...failed });
      }
    }
    response.status(200).json({
      success: true,
      processed: results.length,
      results,
    });
  } catch (error) {
    console.error('portal-social-publish error', error);
    response.status(500).json({ success: false, error: 'Falha ao publicar nas redes sociais.' });
  } finally {
    client.release();
  }
}
