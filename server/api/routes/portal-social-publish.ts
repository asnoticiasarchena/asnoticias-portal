import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../_database.js';
import { readEnv, readUrlEnv } from '../_env.js';
import {
  demoArtalyPlacement,
  resolveContextualSponsorForPost,
  trackAdvertisingEvent,
  type AdvertisingSponsorPlacement,
} from '../_advertising.js';

const { Pool } = pg;
const requireModule = createRequire(import.meta.url);
const TextToSVG = requireModule('text-to-svg');

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const siteUrl = readEnv('SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es';
const jwtSecret = readEnv('JWT_SECRET');
const portalCompanyUid = readEnv('PORTAL_SOCIAL_COMPANY_UID') || 'D_ABDETNpc';
const linkedinOrganizationUrnEnv = readEnv('PORTAL_SOCIAL_LINKEDIN_ORGANIZATION_URN', 'LINKEDIN_ORGANIZATION_URN');
const cronSecret = readEnv('PORTAL_SOCIAL_CRON_SECRET');
const instagramPublishUrl = readUrlEnv('PORTAL_INSTAGRAM_PUBLISH_URL')
  || 'https://app.oformi.com.br/api/external/as-noticias/instagram/publish';
const instagramPublishToken = readEnv('PORTAL_INSTAGRAM_PUBLISH_TOKEN', 'ASNOTICIAS_INSTAGRAM_PUBLISH_TOKEN');
const storritoApiBaseUrl = (readUrlEnv('STORRITO_API_BASE_URL', 'ASNOTICIAS_STORRITO_API_BASE_URL')
  || 'https://bac86bf2-08d4-4749-9374-cfe6791156ae.storrito.com/api/v1').replace(/\/+$/, '');
const storritoApiToken = readEnv('STORRITO_API_TOKEN', 'ASNOTICIAS_STORRITO_API_TOKEN');
const storritoInstagramUsername = readEnv('STORRITO_INSTAGRAM_USERNAME', 'ASNOTICIAS_STORRITO_INSTAGRAM_USERNAME')
  || 'asnoticias.es';
const storritoFacebookDestinationId = readEnv('ASNOTICIAS_STORRITO_FACEBOOK_DESTINATION_ID', 'STORRITO_FACEBOOK_DESTINATION_ID');
const whapiPublishUrl = readUrlEnv('ASNOTICIAS_WHAPI_IMAGE_URL', 'WHAPI_IMAGE_URL')
  || 'https://gate.whapi.cloud/messages/image';
const whapiPublishToken = readEnv('ASNOTICIAS_WHAPI_TOKEN', 'WHAPI_TOKEN');
const whapiChannelId = readEnv('ASNOTICIAS_WHAPI_CHANNEL_ID', 'WHAPI_CHANNEL_ID')
  || '120363430688931489@newsletter';
const youtubePublishUrl = readUrlEnv('ASNOTICIAS_YOUTUBE_PUBLISH_URL', 'YOUTUBE_PUBLISH_URL')
  || 'https://formi-web.onrender.com/api/external/as-noticias/youtube/publish';
const youtubePublishToken = readEnv('ASNOTICIAS_YOUTUBE_PUBLISH_TOKEN', 'YOUTUBE_PUBLISH_TOKEN');
const linkedInExternalPublishUrl = readUrlEnv('ASNOTICIAS_LINKEDIN_PUBLISH_URL', 'LINKEDIN_PUBLISH_URL')
  || 'https://app.oformi.com.br/api/external/as-noticias/linkedin/publish';
const threadsExternalPublishUrl = readUrlEnv('ASNOTICIAS_THREADS_PUBLISH_URL', 'THREADS_PUBLISH_URL')
  || 'https://app.oformi.com.br/api/external/as-noticias/threads/publish';
const facebookExternalPublishUrl = readUrlEnv('ASNOTICIAS_FACEBOOK_PUBLISH_URL', 'FACEBOOK_PUBLISH_URL')
  || 'https://app.oformi.com.br/api/external/as-noticias/facebook/publish';
const storritoTikTokAccountId = readEnv('ASNOTICIAS_STORRITO_TIKTOK_ACCOUNT_ID', 'STORRITO_TIKTOK_ACCOUNT_ID', 'ASNOTICIAS_TIKTOK_ACCOUNT_ID');
const xTwitterPublishUrl = readUrlEnv(
  'ASNOTICIAS_X_PUBLISH_URL',
  'PORTAL_X_PUBLISH_URL',
  'ASNOTICIAS_TWITTER_PUBLISH_URL',
  'PORTAL_TWITTER_PUBLISH_URL',
) || 'https://app.oformi.com.br/api/external/as-noticias/x/publish';
const xTwitterPublishToken = readEnv(
  'ASNOTICIAS_X_PUBLISH_TOKEN',
  'PORTAL_X_PUBLISH_TOKEN',
  'ASNOTICIAS_TWITTER_PUBLISH_TOKEN',
  'PORTAL_TWITTER_PUBLISH_TOKEN',
);
const xTwitterOauth1CredentialsUrl = readUrlEnv(
  'ASNOTICIAS_X_OAUTH1_CREDENTIALS_URL',
  'PORTAL_X_OAUTH1_CREDENTIALS_URL',
) || 'https://app.oformi.com.br/api/external/as-noticias/x/oauth1-credentials';
const xTwitterOauth1CredentialsKey = readEnv(
  'ASNOTICIAS_X_OAUTH1_CREDENTIALS_KEY',
  'PORTAL_X_OAUTH1_CREDENTIALS_KEY',
  'FORMI_EXTERNAL_KEY',
);
const xTwitterConsumerKey = readEnv('ASNOTICIAS_X_CONSUMER_KEY', 'PORTAL_X_CONSUMER_KEY', 'TWITTER_CONSUMER_KEY');
const xTwitterConsumerSecret = readEnv('ASNOTICIAS_X_CONSUMER_SECRET', 'PORTAL_X_CONSUMER_SECRET', 'TWITTER_CONSUMER_SECRET');
const xTwitterClientId = readEnv('ASNOTICIAS_X_CLIENT_ID', 'PORTAL_X_CLIENT_ID', 'TWITTER_CLIENT_ID');
const xTwitterClientSecret = readEnv('ASNOTICIAS_X_CLIENT_SECRET', 'PORTAL_X_CLIENT_SECRET', 'TWITTER_CLIENT_SECRET');
const xTwitterOauth2AccessToken = readEnv('ASNOTICIAS_X_ACCESS_TOKEN', 'PORTAL_X_ACCESS_TOKEN', 'TWITTER_OAUTH2_ACCESS_TOKEN');
const xTwitterOauth2RefreshToken = readEnv('ASNOTICIAS_X_REFRESH_TOKEN', 'PORTAL_X_REFRESH_TOKEN', 'TWITTER_REFRESH_TOKEN');
const xTwitterOauth1AccessToken = readEnv(
  'ASNOTICIAS_X_OAUTH1_ACCESS_TOKEN',
  'PORTAL_X_OAUTH1_ACCESS_TOKEN',
  'TWITTER_ACCESS_TOKEN',
);
const xTwitterOauth1AccessSecret = readEnv(
  'ASNOTICIAS_X_OAUTH1_ACCESS_SECRET',
  'PORTAL_X_OAUTH1_ACCESS_SECRET',
  'TWITTER_ACCESS_TOKEN_SECRET',
);
const xTwitterRequestTimeoutMs = Number(readEnv('ASNOTICIAS_X_REQUEST_TIMEOUT_MS', 'PORTAL_X_REQUEST_TIMEOUT_MS')) || 7000;
const xTwitterPublishTimeoutMs = Number(readEnv('ASNOTICIAS_X_PUBLISH_TIMEOUT_MS', 'PORTAL_X_PUBLISH_TIMEOUT_MS')) || 55000;
const advertisingDemoSponsor = readEnv('ASNOTICIAS_ADVERTISING_DEMO_SPONSOR', 'VITE_ASNOTICIAS_ADVERTISING_DEMO_SPONSOR');

const SOCIAL_BUCKET = 'post-images';
const FEED_WIDTH = 1080;
const FEED_HEIGHT = 1350;
const STORY_WIDTH = 1080;
const STORY_HEIGHT = 1920;
const WIDE_WIDTH = 1920;
const WIDE_HEIGHT = 1080;
const STORY_BRAND_LOGO_TOP = 270;
const STORY_BRAND_LOGO_INSET_EXTRA = 136;
const STORY_SPONSOR_FOOTER_HEIGHT = 112;
const STORY_SPONSOR_FOOTER_BOTTOM_SAFE = 378;
const STORY_SPONSOR_EDITORIAL_LIFT = 40;
const STORRITO_LINK_STICKER_LEFT = 76;
const STORRITO_LINK_STICKER_TOP = 1518;
const STORRITO_SPONSORED_LINK_STICKER_TOP = 1308 - STORY_SPONSOR_EDITORIAL_LIFT;
const STORRITO_LINK_STICKER_SCALE = 0.44;
const FEED_SPONSOR_FOOTER_HEIGHT = 110;
const FEED_SPONSOR_FOOTER_BOTTOM = 0;
const WIDE_SPONSOR_FOOTER_HEIGHT = 112;
const WIDE_SPONSOR_FOOTER_BOTTOM = 0;
const STORY_MAX_RECORDS = 5;
const LINKEDIN_VERSION = '202607';
const ENCRYPTED_TOKEN_PREFIX = 'enc:v1:';
const STORRITO_TIKTOK_PUBLIC_PRIVACY = 'PUBLIC_TO_EVERYONE';
const STORAGE_CLEANUP_DELAY_MS = 24 * 60 * 60 * 1000;
const STORAGE_CLEANUP_TARGET_BUCKETS = new Set([
  'post-videos',
  'studio-attachments-raw',
  'public-suggestion-attachments',
  'post-images',
]);
const STORAGE_ORPHAN_CLEANUP_BUCKETS = [
  'post-videos',
  'studio-attachments-raw',
  'public-suggestion-attachments',
];
const STORAGE_TERMINAL_SOCIAL_STATUSES = ['published', 'failed', 'cancelled', 'skipped'];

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

type XOAuth1Credentials = {
  consumerKey: string;
  consumerSecret: string;
  accessToken: string;
  accessTokenSecret: string;
  uploadEndpoint?: string;
};

let cachedXOAuth1Credentials: XOAuth1Credentials | null = null;
let cachedStorritoTikTokAccountId = '';
let cachedStorritoFacebookDestinationId = '';

function getSupabaseAdmin() {
  if (!supabaseUrl || !supabaseServiceRoleKey) return null;
  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getHeader(request: { headers: Record<string, string | string[] | undefined> }, name: string) {
  const direct = request.headers[name] || request.headers[name.toLowerCase()];
  return Array.isArray(direct) ? direct[0] : String(direct || '');
}

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const match = getHeader(request, 'authorization').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

async function isAuthorized(request: { headers: Record<string, string | string[] | undefined> }) {
  const bearer = getBearerToken(request);
  if (supabaseServiceRoleKey && bearer === supabaseServiceRoleKey) return true;
  const receivedCronSecret = getHeader(request, 'x-cron-secret');
  if (cronSecret && receivedCronSecret && receivedCronSecret === cronSecret) return true;
  if (!bearer || !supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) return false;

  const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${bearer}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData } = await callerClient.auth.getUser();
  if (!userData.user) return false;

  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const { data: profile } = await admin
    .from('editorial_profiles')
    .select('role, active')
    .eq('id', userData.user.id)
    .maybeSingle();
  const role = normalizeRole(profile?.role);
  return profile?.active === true && ['admin', 'administrator', 'owner', 'super_admin'].includes(role);
}

function normalizeRole(value: unknown) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '_').replace(/-/g, '_');
}

function canAccessPromotionKit(value: unknown) {
  const role = normalizeRole(value);
  return ['admin', 'administrator', 'owner', 'super_admin', 'editor', 'creative_partner'].includes(role);
}

const allowedManualSocialPlatforms = new Set(['instagram_feed', 'instagram_story', 'whatsapp_channel', 'x_twitter', 'youtube_video', 'tiktok_video', 'linkedin', 'threads', 'facebook']);
const allowedReelSocialPlatforms = new Set(['instagram_story', 'instagram_reel', 'x_twitter', 'youtube_video', 'tiktok_video', 'linkedin', 'threads', 'facebook']);
const articleReelQueueSyncPlatforms = new Set(['youtube_video', 'tiktok_video']);

function parseLimit(value: unknown) {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(String(raw || STORY_MAX_RECORDS), 10);
  if (!Number.isFinite(parsed)) return STORY_MAX_RECORDS;
  return Math.max(1, Math.min(parsed, 10));
}

function parseCleanupLimit(value: unknown) {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(String(raw || 25), 10);
  if (!Number.isFinite(parsed)) return 25;
  return Math.max(1, Math.min(parsed, 100));
}

function decodeBasicHtmlEntities(value: unknown) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/gi, "'");
}

function compactText(value: unknown) {
  return decodeBasicHtmlEntities(value)
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripUrls(value: unknown) {
  return compactText(value).replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim();
}

function looksLikeRawReelPrompt(value: unknown) {
  const text = String(value || '');
  return /https?:\/\//i.test(text)
    || /\b(vamos|gerar|noticia|materia|mat[eé]ria|principalmente|prompt|instagram\.com|instagra)\b/i.test(text);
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

const INVALID_SPANISH_TEXT_SYMBOL_PATTERN = /[\uFFFD\u25A0-\u25A3]/u;
const LETTER_PATTERN = /\p{Letter}/u;
const LATIN_SCRIPT_LETTER_PATTERN = /\p{Script_Extensions=Latin}/u;

function findInvalidSpanishTextScript(value: unknown) {
  const text = compactText(value);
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

function findSocialPostTextIssue(post: any) {
  const fields: Array<[string, unknown]> = [
    ['title', post?.title],
    ['subtitle', post?.subtitle],
    ['summary', post?.summary],
    ['image_alt', post?.image_alt],
    ['image_caption', post?.image_caption],
  ];
  const tags = postTags(post);
  tags.forEach((tag, index) => fields.push([`tags[${index}]`, tag]));
  for (const [field, value] of fields) {
    const issue = findInvalidSpanishTextScript(value);
    if (issue) return { field, ...issue };
  }
  return null;
}

function assertSocialPostTextIsRenderable(post: any) {
  const issue = findSocialPostTextIssue(post);
  if (!issue) return;
  throw new PermanentSocialPublishError(`Texto social contem caracteres no latinos em ${issue.field}: ${issue.sample}`);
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

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeout) clearTimeout(timeout);
  });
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

async function fetchImageDataUri(url: string) {
  const response = await fetch(url, {
    headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/svg+xml,image/*,*/*' },
  });
  const contentType = String(response.headers.get('content-type') || '').toLowerCase().split(';')[0] || 'image/png';
  if (!response.ok || !contentType.startsWith('image/')) {
    throw new Error(`Imagem indisponivel (${response.status})`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  return `data:${contentType};base64,${buffer.toString('base64')}`;
}

function isWhiteBackgroundPixel(data: Buffer, offset: number) {
  const alpha = data[offset + 3];
  if (alpha < 18) return true;
  const red = data[offset];
  const green = data[offset + 1];
  const blue = data[offset + 2];
  return red > 238 && green > 238 && blue > 238 && Math.max(red, green, blue) - Math.min(red, green, blue) < 18;
}

async function cleanSponsorLogoBuffer(buffer: Buffer, maxSize = 256) {
  const { data, info } = await sharp(buffer)
    .rotate()
    .trim({ threshold: 18 })
    .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const pixels = Buffer.from(data);
  const visited = new Uint8Array(width * height);
  const stack: number[] = [];
  const pushIfBackground = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (visited[index]) return;
    visited[index] = 1;
    if (isWhiteBackgroundPixel(pixels, index * 4)) stack.push(index);
  };
  for (let x = 0; x < width; x += 1) {
    pushIfBackground(x, 0);
    pushIfBackground(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    pushIfBackground(0, y);
    pushIfBackground(width - 1, y);
  }
  while (stack.length) {
    const index = stack.pop() as number;
    pixels[index * 4 + 3] = 0;
    const x = index % width;
    const y = Math.floor(index / width);
    pushIfBackground(x + 1, y);
    pushIfBackground(x - 1, y);
    pushIfBackground(x, y + 1);
    pushIfBackground(x, y - 1);
  }
  return sharp(pixels, { raw: { width, height, channels: 4 } })
    .trim({ threshold: 8 })
    .png()
    .toBuffer();
}

async function createSocialBackground(coverBuffer: Buffer, width: number, height: number, position: string = 'center') {
  return sharp(coverBuffer)
    .resize(width, height, { fit: 'cover', position })
    .modulate({ brightness: 0.88, saturation: 0.95 })
    .jpeg({ quality: 92 })
    .toBuffer();
}

type CropRegion = { left: number; top: number; width: number; height: number };

async function cropScore(buffer: Buffer, region: CropRegion) {
  try {
    const stats = await sharp(buffer).extract(region).greyscale().stats();
    const channel = stats.channels[0];
    const entropy = Number((stats as unknown as { entropy?: number }).entropy || 0);
    return Number(channel?.stdev || 0) + entropy * 8;
  } catch {
    return 0;
  }
}

async function chooseSocialCropPosition(coverBuffer: Buffer, width: number, height: number): Promise<string> {
  try {
    const metadata = await sharp(coverBuffer).metadata();
    const sourceWidth = Number(metadata.width || 0);
    const sourceHeight = Number(metadata.height || 0);
    if (!sourceWidth || !sourceHeight) return 'center';

    const targetRatio = width / height;
    const sourceRatio = sourceWidth / sourceHeight;
    const dominanceThreshold = 1.18;

    if (sourceRatio > targetRatio) {
      const cropWidth = Math.max(1, Math.round(sourceHeight * targetRatio));
      const maxLeft = Math.max(0, sourceWidth - cropWidth);
      if (maxLeft < sourceWidth * 0.08) return 'center';

      const candidates = [
        { position: 'left' as const, region: { left: 0, top: 0, width: cropWidth, height: sourceHeight }, bias: 1 },
        { position: 'center' as const, region: { left: Math.round(maxLeft / 2), top: 0, width: cropWidth, height: sourceHeight }, bias: 1.08 },
        { position: 'right' as const, region: { left: maxLeft, top: 0, width: cropWidth, height: sourceHeight }, bias: 1 },
      ];
      const scored = await Promise.all(candidates.map(async (candidate) => ({
        position: candidate.position,
        score: (await cropScore(coverBuffer, candidate.region)) * candidate.bias,
      })));
      const centerScore = scored.find((item) => item.position === 'center')?.score || 0;
      const best = scored.sort((a, b) => b.score - a.score)[0];
      return best && best.position !== 'center' && best.score > centerScore * dominanceThreshold ? best.position : 'center';
    }

    if (sourceRatio < targetRatio) {
      const cropHeight = Math.max(1, Math.round(sourceWidth / targetRatio));
      const maxTop = Math.max(0, sourceHeight - cropHeight);
      if (maxTop < sourceHeight * 0.08) return 'center';

      const candidates = [
        { position: 'top' as const, region: { left: 0, top: 0, width: sourceWidth, height: cropHeight }, bias: 1 },
        { position: 'center' as const, region: { left: 0, top: Math.round(maxTop / 2), width: sourceWidth, height: cropHeight }, bias: 1.08 },
        { position: 'bottom' as const, region: { left: 0, top: maxTop, width: sourceWidth, height: cropHeight }, bias: 1 },
      ];
      const scored = await Promise.all(candidates.map(async (candidate) => ({
        position: candidate.position,
        score: (await cropScore(coverBuffer, candidate.region)) * candidate.bias,
      })));
      const centerScore = scored.find((item) => item.position === 'center')?.score || 0;
      const best = scored.sort((a, b) => b.score - a.score)[0];
      return best && best.position !== 'center' && best.score > centerScore * dominanceThreshold ? best.position : 'center';
    }

    return 'center';
  } catch {
    return 'center';
  }
}

async function loadLogoBuffer() {
  const localPath = path.join(process.cwd(), 'public', 'brand', 'asnoticias-logo-white.png');
  try {
    return await fs.readFile(localPath);
  } catch {
    return fetchBuffer(`${siteUrl.replace(/\/+$/, '')}/brand/asnoticias-logo-white.png`);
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

const textRendererCache = new Map<string, any>();

function fontFileForWeight(weight: 500 | 600 | 700) {
  if (weight === 700) return 'Montserrat-Bold.ttf';
  if (weight === 600) return 'Montserrat-SemiBold.ttf';
  return 'Montserrat-Medium.ttf';
}

function getTextRenderer(weight: 500 | 600 | 700) {
  const fileName = fontFileForWeight(weight);
  const cached = textRendererCache.get(fileName);
  if (cached) return cached;
  const fontPath = path.join(process.cwd(), 'public', 'fonts', fileName);
  const renderer = TextToSVG.loadSync(fontPath);
  textRendererCache.set(fileName, renderer);
  return renderer;
}

function textWidth(value: string, fontSize: number, weight: 500 | 600 | 700) {
  return getTextRenderer(weight).getMetrics(value, { fontSize }).width;
}

function wrapTextByWidth(value: unknown, maxWidth: number, fontSize: number, weight: 500 | 600 | 700) {
  const words = compactText(value).split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (!current || textWidth(next, fontSize, weight) <= maxWidth) {
      current = next;
      continue;
    }
    lines.push(current);
    current = word;
  }
  if (current) lines.push(current);
  return lines;
}

function truncateLineToWidth(value: string, maxWidth: number, fontSize: number, weight: 500 | 600 | 700) {
  let clean = compactText(value);
  if (textWidth(clean, fontSize, weight) <= maxWidth) return clean;
  while (clean.length > 8 && textWidth(`${clean}...`, fontSize, weight) > maxWidth) {
    clean = clean.slice(0, -1).trimEnd();
  }
  return `${clean}...`;
}

function fitHeadline(value: unknown, maxWidth: number, maxLines: number, initialSize: number, minSize: number) {
  for (let size = initialSize; size >= minSize; size -= 2) {
    const lines = wrapTextByWidth(value, maxWidth, size, 700);
    if (lines.length <= maxLines) {
      return {
        lines,
        size,
        lineHeight: Math.round(size * 1.2),
      };
    }
  }

  const size = minSize;
  const wrapped = wrapTextByWidth(value, maxWidth, size, 700);
  const lines = wrapped.slice(0, maxLines);
  const remaining = wrapped.slice(maxLines - 1).join(' ');
  lines[maxLines - 1] = truncateLineToWidth(remaining || lines[maxLines - 1] || '', maxWidth, size, 700);
  return {
    lines,
    size,
    lineHeight: Math.round(size * 1.2),
  };
}

function fitSingleLine(value: unknown, maxWidth: number, initialSize: number, minSize: number, weight: 500 | 600 | 700) {
  const text = compactText(value);
  for (let size = initialSize; size >= minSize; size -= 1) {
    if (textWidth(text, size, weight) <= maxWidth) {
      return { text, size };
    }
  }
  return {
    text: truncateLineToWidth(text, maxWidth, minSize, weight),
    size: minSize,
  };
}

function textPathMarkup(value: unknown, x: number, y: number, options: { size: number; weight: 500 | 600 | 700; fill?: string; opacity?: number }) {
  const text = compactText(value);
  if (!text) return '';
  const d = getTextRenderer(options.weight).getD(text, {
    x,
    y,
    fontSize: options.size,
    anchor: 'left baseline',
  });
  return `<path d="${d}" fill="${options.fill || '#ffffff'}"${options.opacity == null ? '' : ` opacity="${options.opacity}"`}/>`;
}

function trackedTextPathMarkup(value: unknown, x: number, y: number, options: { size: number; weight: 500 | 600 | 700; fill?: string; opacity?: number; tracking: number }) {
  const text = compactText(value);
  if (!text) return '';
  let cursor = x;
  return Array.from(text).map((char) => {
    const markup = textPathMarkup(char, cursor, y, options);
    cursor += textWidth(char, options.size, options.weight) + options.tracking;
    return markup;
  }).join('');
}

function textSpans(lines: string[], x: number, y: number, lineHeight: number, size: number, weight: 500 | 600 | 700) {
  return lines
    .map((line, index) => textPathMarkup(line, x, y + index * lineHeight, { size, weight }))
    .join('');
}

const CATEGORY_LABELS: Record<string, string> = {
  noticias: 'Noticias',
  deporte: 'Deporte',
  salud: 'Salud',
  comercio: 'Comercio',
  entretenimiento: 'Entretenimiento',
  opinion: 'Opinión',
  mercados: 'Noticias',
  economia: 'Deporte',
  empresas: 'Salud',
  geopolitica: 'Comercio',
  agro: 'Entretenimiento',
  opiniao: 'Opinión',
  politica: 'Política',
  sucesos: 'Sucesos',
  cultura: 'Cultura',
  musica: 'Música',
  educacion: 'Educación',
  tecnologia: 'Tecnología',
  juegos: 'Juegos',
};

const CATEGORY_CHIP_COLORS: Record<string, string> = {
  noticias: '#087ea4',
  deporte: '#f97316',
  salud: '#0ea5e9',
  comercio: '#16a34a',
  entretenimiento: '#db2777',
  opinion: '#7c3aed',
  mercados: '#087ea4',
  economia: '#f97316',
  empresas: '#0ea5e9',
  geopolitica: '#16a34a',
  agro: '#db2777',
  opiniao: '#7c3aed',
  politica: '#dc2626',
  sucesos: '#b91c1c',
  cultura: '#9333ea',
  musica: '#c026d3',
  educacion: '#2563eb',
  tecnologia: '#0f766e',
  juegos: '#ca8a04',
};

const REGION_CHIP_COLORS: Record<string, string> = {
  archena: '#7c3aed',
  'valle del segura': '#16a34a',
  'valle de ricote': '#059669',
  abarán: '#16a34a',
  blanca: '#16a34a',
  cieza: '#16a34a',
  ricote: '#16a34a',
  ojós: '#16a34a',
  ulea: '#16a34a',
  'villanueva del río segura': '#16a34a',
  ceutí: '#16a34a',
  lorquí: '#16a34a',
  'molina de segura': '#16a34a',
  alguazas: '#16a34a',
  'las torres de cotillas': '#16a34a',
  murcia: '#0ea5e9',
  'región de murcia': '#0284c7',
  españa: '#2563eb',
  europa: '#1d4ed8',
};

const COVERED_SOCIAL_TERRITORIES = [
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
  'Valle del Segura',
  'Valle de Ricote',
];

const REGIONAL_NON_COVERED_CITY_PATTERN = /\b(cartagena|lorca|yecla|jumilla|[aá]guilas|alcantarilla|mazarr[oó]n|san javier|san pedro del pinatar|los alc[aá]zares|torre pacheco|fuente [aá]lamo|totana|alhama de murcia|caravaca|ceheg[ií]n|bullas|mula|pliego|calasparra|moratalla|fortuna|abanilla|santomera|beniel|puerto lumbreras|la uni[oó]n|cabo de palos|mar menor|la manga)\b/i;

function normalizeSocialKey(value: unknown) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeSocialTerritory(value: unknown, context = '') {
  const key = normalizeSocialKey(value);
  const haystack = `${String(value || '')} ${context}`;
  const coveredCeutiPattern = /\b(?:ayuntamiento de ceut[ií]|ceut[ií]\s*,?\s*(?:murcia|regi[oó]n de murcia)|ceutimurcia|prensaytoceuti|ceuti\.es|murcia\.com\/ceuti)\b/i;
  if (key === 'ceuti' && /\bceuta\b|\bceut[ií]es\b/i.test(haystack) && !coveredCeutiPattern.test(haystack)) return 'España';
  const exact = COVERED_SOCIAL_TERRITORIES.find((territory) => normalizeSocialKey(territory) === key);
  if (exact) return exact;
  if (/\barchena\b/i.test(haystack)) return 'Archena';
  if (/\bvillanueva del r[ií]o segura\b|\bvillanueva del segura\b/i.test(haystack)) return 'Villanueva del Río Segura';
  if (/\bmolina de segura\b/i.test(haystack)) return 'Molina de Segura';
  if (/\blas torres de cotillas\b/i.test(haystack)) return 'Las Torres de Cotillas';
  if (/\babar[aá]n\b/i.test(haystack)) return 'Abarán';
  if (/\bblanca\s+(?:murcia|regi[oó]n de murcia)\b|\bmunicipio de blanca\b|\bayuntamiento de blanca\b/i.test(haystack)) return 'Blanca';
  if (/\bcieza\b/i.test(haystack)) return 'Cieza';
  if (/\boj[oó]s\b/i.test(haystack)) return 'Ojós';
  if (/\bulea\b/i.test(haystack)) return 'Ulea';
  if (/\bricote\b/i.test(haystack)) return 'Ricote';
  if (coveredCeutiPattern.test(haystack)) return 'Ceutí';
  if (/\blorqu[ií]\b/i.test(haystack)) return 'Lorquí';
  if (/\balguazas\b/i.test(haystack)) return 'Alguazas';
  if (/\bmurcia ciudad\b|\bayuntamiento de murcia\b|\bmunicipio de murcia\b/i.test(haystack)) return 'Murcia';
  if (REGIONAL_NON_COVERED_CITY_PATTERN.test(haystack) || /\bregi[oó]n de murcia\b|\bcosta de murcia\b|\blitoral de la regi[oó]n\b/i.test(haystack)) return 'Región de Murcia';
  if (/\bespa[ñn]a\b|\bgobierno de espa[ñn]a\b|\bceuta\b|\bceut[ií]es\b|\bmallorca\b|\bmadrid\b|\bbarcelona\b/i.test(haystack)) return 'España';
  if (/\beuropa\b|\buni[oó]n europea\b|\bbruselas\b|\bcomisi[oó]n europea\b/i.test(haystack)) return 'Europa';
  return '';
}

function socialCategoryChip(post: any) {
  const category = String(post.category || '').trim().toLowerCase();
  if (category && category !== 'noticias' && CATEGORY_LABELS[category]) {
    return {
      label: CATEGORY_LABELS[category],
      color: CATEGORY_CHIP_COLORS[category] || '#087ea4',
    };
  }

  const haystack = [
    compactText(post.title),
    compactText(post.summary),
    ...postTags(post),
  ].join(' ').toLowerCase();
  if (/cine de verano|cine aroca|cartelera|pel[ií]cula|peliculas|películas|proyecci[oó]n|sesi[oó]n|estreno/.test(haystack)) {
    return { label: 'Entretenimiento', color: '#087ea4' };
  }
  return {
    label: CATEGORY_LABELS[category] || 'Noticias',
    color: CATEGORY_CHIP_COLORS[category] || '#087ea4',
  };
}

function stripMarkdown(value: unknown) {
  return compactText(value)
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_>`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeHashTag(value: unknown) {
  const clean = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'y')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
  return clean ? `#${clean}` : '';
}

function postTags(post: any): string[] {
  if (Array.isArray(post.tags)) return post.tags.map((tag) => compactText(tag)).filter(Boolean);
  if (typeof post.tags === 'string') {
    try {
      const parsed = JSON.parse(post.tags);
      if (Array.isArray(parsed)) return parsed.map((tag) => compactText(tag)).filter(Boolean);
    } catch {
      return post.tags.split(',').map((tag) => compactText(tag)).filter(Boolean);
    }
  }
  return [];
}

function regionLabel(post: any) {
  return normalizeSocialTerritory(post?.editorial_meta?.territory || post?.editorialMeta?.territory || '', '') || '';
}

function chipMarkup(label: string, x: number, y: number, color: string) {
  const fontSize = 19;
  const width = Math.max(112, label.length * 14 + 40);
  const textX = x + Math.max(0, (width - textWidth(label, fontSize, 600)) / 2);
  return {
    width,
    svg: `
      <g>
        <rect x="${x}" y="${y}" width="${width}" height="42" rx="21" fill="${color}" opacity="0.96"/>
        ${textPathMarkup(label, textX, y + 28, { size: fontSize, weight: 600 })}
      </g>`,
  };
}

function buildChips(post: any) {
  const region = regionLabel(post);
  const chips: { label: string; color: string }[] = [socialCategoryChip(post)];
  if (region) {
    chips.push({ label: region, color: REGION_CHIP_COLORS[region.toLowerCase()] || '#2563eb' });
  }
  if (post.is_breaking) chips.unshift({ label: 'Última hora', color: '#e11d48' });
  const seen = new Set<string>();
  return chips.filter((chip) => {
    const key = normalizeSocialKey(chip.label);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
}

function renderSocialChips(post: any, x: number, y: number) {
  let cursor = x;
  return buildChips(post)
    .map((item) => {
      const rendered = chipMarkup(item.label, cursor, y, item.color);
      cursor += rendered.width + 14;
      return rendered.svg;
    })
    .join('');
}

function socialDescription(post: any) {
  assertSocialPostTextIsRenderable(post);
  const summary = truncateText(stripMarkdown(post.summary), 360);
  const relatedTags = postTags(post)
    .map(normalizeHashTag)
    .filter(Boolean)
    .filter((tag, index, all) => all.indexOf(tag) === index)
    .slice(0, 3);
  const fixedTags = ['#asnoticias', '#archenaseguranoticias'];
  const hashtags = [...relatedTags, ...fixedTags].filter((tag, index, all) => all.indexOf(tag) === index).slice(0, 5).join(' ');
  return [
    summary,
    'Noticia completa y más contenidos en el portal. Link en la BIO.',
    hashtags,
  ].filter(Boolean).join('\n\n');
}

function fitExternalNetworkDescription(parts: string[], maxLength = 0) {
  const cleanParts = parts.map(compactText).filter(Boolean);
  if (!maxLength) return cleanParts.join('\n\n');
  const fixedParts = cleanParts.length > 1 ? [cleanParts[0], cleanParts[cleanParts.length - 1]] : cleanParts;
  const fixedLength = fixedParts.join('\n\n').length;
  const separatorBudget = cleanParts.length > 2 ? 4 : 0;
  const middleBudget = Math.max(0, maxLength - fixedLength - separatorBudget);
  const nextParts = cleanParts.length > 2
    ? [cleanParts[0], truncateText(cleanParts.slice(1, -1).join(' '), middleBudget), cleanParts[cleanParts.length - 1]]
    : cleanParts;
  const joined = nextParts.filter(Boolean).join('\n\n');
  return joined.length <= maxLength ? joined : truncateText(joined, maxLength);
}

function externalNetworkDescription(post: any, maxLength = 0) {
  assertSocialPostTextIsRenderable(post);
  return fitExternalNetworkDescription([
    compactText(post?.title),
    truncateText(stripMarkdown(post?.summary), 320),
    buildPostUrl(post),
  ], maxLength);
}

function buildExternalMediaPayload(media: string[]) {
  const cleanMedia = media.map((item) => absolutePortalUrl(item)).filter(Boolean);
  const primaryMedia = cleanMedia[0] || '';
  const mimeType = primaryMedia ? inferMediaMimeType(primaryMedia) : '';
  const isVideo = mimeType.startsWith('video/');
  const mediaKind = isVideo ? 'video' : primaryMedia ? 'image' : '';
  const payload: Record<string, unknown> = { media: cleanMedia };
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
  return { cleanMedia, payload, mediaKind };
}

async function publishFormiExternalNetwork(endpoint: string, description: string, media: string[], label: string, extraPayload: Record<string, unknown> = {}) {
  const { cleanMedia, payload } = buildExternalMediaPayload(media);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companyUid: portalCompanyUid,
      company_uid: portalCompanyUid,
      portalCompanyUid,
      portal_company_uid: portalCompanyUid,
      source: 'asnoticias',
      description,
      ...payload,
      ...extraPayload,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false || String(data?.status || '').toLowerCase() === 'failed') {
    const message = String(data?.error || data?.message || `${label} ${response.status}`);
    if (/transient=false|does not exist|not found|forbidden|unauthorized|permission|token|inactive|inativa/i.test(message)) {
      throw new PermanentSocialPublishError(`${label}: ${message}`);
    }
    throw new Error(message);
  }
  return {
    providerId: String(data?.postId || data?.publicationId || data?.id || data?.scheduleUid || data?.urn || ''),
    providerUrl: String(data?.postUrl || data?.url || data?.providerUrl || data?.permalink || ''),
    assetUrl: cleanMedia[0] || '',
    message: `${label} publicado.`,
  };
}

async function publishLinkedInExternal(item: any) {
  const imageUrl = absolutePortalUrl(item.post?.image_url);
  if (!imageUrl) throw new PermanentSocialPublishError('Post sem imagem de capa para publicar no LinkedIn.');
  return publishFormiExternalNetwork(linkedInExternalPublishUrl, externalNetworkDescription(item.post), [imageUrl], 'LinkedIn');
}

async function publishThreadsExternal(item: any) {
  const videoUrl = item.post?.is_breaking ? getPostVideoUrl(item.post) : '';
  const imageUrl = item.post?.is_featured ? absolutePortalUrl(item.post?.image_url) : '';
  const mediaUrl = videoUrl || imageUrl;
  return publishFormiExternalNetwork(
    threadsExternalPublishUrl,
    externalNetworkDescription(item.post, 500),
    mediaUrl ? [mediaUrl] : [],
    'Threads',
  );
}

async function publishFacebookExternal(item: any) {
  const imageUrl = absolutePortalUrl(item.post?.image_url);
  return publishFormiExternalNetwork(facebookExternalPublishUrl, externalNetworkDescription(item.post), imageUrl ? [imageUrl] : [], 'Facebook');
}

function inferMediaMimeType(url: string, fallback = 'image/jpeg') {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.endsWith('.mp4') || pathname.endsWith('.m4v')) return 'video/mp4';
    if (pathname.endsWith('.mov')) return 'video/quicktime';
    if (pathname.endsWith('.webm')) return 'video/webm';
    if (pathname.endsWith('.png')) return 'image/png';
    if (pathname.endsWith('.webp')) return 'image/webp';
    if (pathname.endsWith('.avif')) return 'image/avif';
    if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) return 'image/jpeg';
  } catch {
    return fallback;
  }
  return fallback;
}

function splitSummarySentences(value: unknown) {
  return stripMarkdown(value)
    .split(/(?<=[.!?])\s+/)
    .map((item) => compactText(item))
    .filter(Boolean);
}

function truncateXText(value: string, maxLength: number) {
  const text = compactText(value);
  if (text.length <= maxLength) return text;
  const slice = text.slice(0, Math.max(0, maxLength - 1)).trimEnd();
  const wordCut = slice.replace(/\s+\S*$/, '').trimEnd();
  return `${(wordCut.length >= 40 ? wordCut : slice).replace(/[,:;.-]+$/, '')}…`;
}

function compactXTwitterText(parts: string[], maxLength = 275) {
  let text = parts.filter(Boolean).join('\n\n');
  if (text.length <= maxLength) return text;

  while (parts.length > 1 && text.length > maxLength) {
    const lastContentIndex = parts.length - 2;
    parts[lastContentIndex] = truncateXText(parts[lastContentIndex], Math.max(70, parts[lastContentIndex].length - (text.length - maxLength) - 1));
    text = parts.filter(Boolean).join('\n\n');
    if (text.length <= maxLength || parts[lastContentIndex].length <= 72) break;
  }
  return text.length <= maxLength ? text : truncateXText(text, maxLength);
}

function composeXTwitterPostText(post: any) {
  const summary = compactText(stripMarkdown(post?.summary || post?.title || 'AS Noticias'));
  const includeLink = Boolean(post?.is_featured && post?.is_breaking);
  const postUrl = includeLink ? buildPostUrl(post) : '';
  const reserved = postUrl ? postUrl.length + 2 : 0;
  return compactXTwitterText([
    truncateXText(summary, Math.max(110, 280 - reserved)),
    postUrl,
  ], 280);
}

function xTwitterPostDescription(post: any) {
  return composeXTwitterPostText(post);
}

function xTwitterReelDescription(suggestion: any) {
  return compactXTwitterText([
    buildReelCaptionFromSuggestion(suggestion).replace(/\n+\s*#asnoticias[\s\S]*$/i, ''),
    'Sigue AS Noticias para más vídeos y actualidad local.',
  ]);
}

function xTwitterMediaForPost(post: any) {
  if (!post?.is_featured) return null;
  const videoUrl = getPostVideoUrl(post);
  if (videoUrl) return { url: videoUrl, mimeType: inferMediaMimeType(videoUrl, 'video/mp4') };
  const imageUrl = absolutePortalUrl(post.image_url);
  if (imageUrl) return { url: imageUrl, mimeType: inferMediaMimeType(imageUrl, 'image/jpeg') };
  return null;
}

async function postToXTwitter(payload: Record<string, unknown>, label: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (xTwitterPublishToken) headers.Authorization = `Bearer ${xTwitterPublishToken}`;
  let response: Response;
  try {
    response = await fetch(xTwitterPublishUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(xTwitterRequestTimeoutMs),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error(`${label} no respondió a tiempo.`);
    }
    throw error;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false || String(data?.status || '').toLowerCase() === 'failed') {
    throw new Error(data?.error || data?.message || `${label} ${response.status}`);
  }
  return data;
}

function oauthPercentEncode(value: string) {
  return encodeURIComponent(value)
    .replace(/[!*()']/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function buildXOAuth1Header(method: string, url: string, bodyParams: Record<string, string> = {}, credentials?: XOAuth1Credentials) {
  const consumerKey = credentials?.consumerKey || xTwitterConsumerKey;
  const consumerSecret = credentials?.consumerSecret || xTwitterConsumerSecret;
  const accessToken = credentials?.accessToken || xTwitterOauth1AccessToken;
  const accessTokenSecret = credentials?.accessTokenSecret || xTwitterOauth1AccessSecret;
  if (!consumerKey || !consumerSecret || !accessToken || !accessTokenSecret) return '';
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: crypto.randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_token: accessToken,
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
  const signatureBase = [
    method.toUpperCase(),
    oauthPercentEncode(baseUrl),
    oauthPercentEncode(normalizedParams),
  ].join('&');
  const signingKey = `${oauthPercentEncode(consumerSecret)}&${oauthPercentEncode(accessTokenSecret)}`;
  oauthParams.oauth_signature = crypto.createHmac('sha1', signingKey).update(signatureBase).digest('base64');
  return `OAuth ${Object.entries(oauthParams)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${oauthPercentEncode(key)}="${oauthPercentEncode(value)}"`)
    .join(', ')}`;
}

async function getXOAuth1Credentials(): Promise<XOAuth1Credentials | null> {
  if (cachedXOAuth1Credentials) return cachedXOAuth1Credentials;
  if (xTwitterConsumerKey && xTwitterConsumerSecret && xTwitterOauth1AccessToken && xTwitterOauth1AccessSecret) {
    cachedXOAuth1Credentials = {
      consumerKey: xTwitterConsumerKey,
      consumerSecret: xTwitterConsumerSecret,
      accessToken: xTwitterOauth1AccessToken,
      accessTokenSecret: xTwitterOauth1AccessSecret,
    };
    return cachedXOAuth1Credentials;
  }
  if (!xTwitterOauth1CredentialsUrl || !xTwitterOauth1CredentialsKey) return null;

  const response = await fetch(xTwitterOauth1CredentialsUrl, {
    headers: {
      accept: 'application/json',
      'x-formi-external-key': xTwitterOauth1CredentialsKey,
    },
    signal: AbortSignal.timeout(Math.max(xTwitterRequestTimeoutMs, 30000)),
  });
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  const data = contentType.includes('application/json') ? await response.json().catch(() => ({})) : {};
  const oauth1 = data?.oauth1 || {};
  const credentials = {
    consumerKey: String(oauth1.consumerKey || '').trim(),
    consumerSecret: String(oauth1.consumerSecret || '').trim(),
    accessToken: String(oauth1.accessToken || '').trim(),
    accessTokenSecret: String(oauth1.accessTokenSecret || '').trim(),
    uploadEndpoint: String(data?.uploadEndpoint || '').trim(),
  };
  if (!response.ok || data?.success === false || !credentials.consumerKey || !credentials.consumerSecret || !credentials.accessToken || !credentials.accessTokenSecret) {
    throw new Error(data?.error || data?.message || `X OAuth1 credentials ${response.status}`);
  }
  cachedXOAuth1Credentials = credentials;
  return cachedXOAuth1Credentials;
}

async function requestXMediaV1(
  method: 'GET' | 'POST',
  bodyParams: Record<string, string>,
  options: { multipart?: FormData; label: string },
  credentials?: XOAuth1Credentials,
) {
  const baseUrl = 'https://upload.twitter.com/1.1/media/upload.json';
  const isGet = method === 'GET';
  const url = isGet ? `${baseUrl}?${new URLSearchParams(bodyParams).toString()}` : baseUrl;
  const signedBodyParams = options.multipart ? {} : bodyParams;
  const authorization = buildXOAuth1Header(method, url, signedBodyParams, credentials);
  if (!authorization) throw new PermanentSocialPublishError('Credenciais OAuth 1.0a do X para upload de mídia ausentes.');
  const headers: Record<string, string> = { Authorization: authorization };
  let body: BodyInit | undefined;
  if (options.multipart) {
    body = options.multipart;
  } else if (!isGet) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(bodyParams).toString();
  }
  const response = await fetch(url, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(Math.max(xTwitterRequestTimeoutMs, 30000)),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok || data?.errors?.length) {
    const message = data?.errors?.[0]?.message || data?.error || data?.message || `HTTP ${response.status}`;
    throw new Error(`X media ${options.label}: ${message}`);
  }
  return data;
}

async function uploadXMediaChunkedOAuth1(buffer: Buffer, mimeType: string) {
  const credentials = await getXOAuth1Credentials();
  if (!credentials) throw new PermanentSocialPublishError('Credenciais OAuth 1.0a do X para upload de mídia ausentes.');
  const category = mimeType.startsWith('video/') ? 'tweet_video' : 'tweet_image';
  const initData = await requestXMediaV1('POST', {
    command: 'INIT',
    media_type: mimeType,
    total_bytes: String(buffer.length),
    media_category: category,
  }, { label: 'INIT' }, credentials);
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
    await requestXMediaV1('POST', {}, { multipart: appendForm, label: 'APPEND' }, credentials);
  }

  const finalData = await requestXMediaV1('POST', {
    command: 'FINALIZE',
    media_id: mediaId,
  }, { label: 'FINALIZE' }, credentials);

  let processing = finalData?.processing_info;
  if (processing?.state && !['succeeded', 'success'].includes(String(processing.state).toLowerCase())) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, Math.max(1000, Number(processing.check_after_secs || 2) * 1000)));
      const statusData = await requestXMediaV1('GET', {
        command: 'STATUS',
        media_id: mediaId,
      }, { label: 'STATUS' }, credentials);
      processing = statusData?.processing_info || processing;
      const state = String(processing?.state || '').toLowerCase();
      if (state === 'succeeded' || state === 'success') break;
      if (state === 'failed') throw new Error(processing?.error?.message || 'X media processing failed.');
    }
  }

  return mediaId;
}

async function getXOAuth2BearerForMediaUpload() {
  if (xTwitterOauth2AccessToken) return xTwitterOauth2AccessToken;
  if (xTwitterOauth2RefreshToken && xTwitterClientId && xTwitterClientSecret) {
    const response = await fetch('https://api.x.com/2/oauth2/token', {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${xTwitterClientId}:${xTwitterClientSecret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: xTwitterOauth2RefreshToken,
      }).toString(),
      signal: AbortSignal.timeout(Math.max(xTwitterRequestTimeoutMs, 30000)),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error_description || data?.error || data?.message || `X OAuth2 refresh ${response.status}`);
    }
    const accessToken = String(data?.access_token || '').trim();
    if (accessToken) return accessToken;
  }
  return '';
}

async function uploadXMediaSimpleV2WithBearer(buffer: Buffer, mimeType: string) {
  const bearer = await getXOAuth2BearerForMediaUpload();
  if (!bearer) {
    throw new PermanentSocialPublishError('Credenciais OAuth2 do X ausentes para upload de mídia.');
  }
  const uploadUrl = 'https://api.x.com/2/media/upload';
  const form = new FormData();
  form.set('media_category', mimeType.startsWith('video/') ? 'tweet_video' : 'tweet_image');
  form.set('media', new Blob([new Uint8Array(buffer)], { type: mimeType }), mimeType.startsWith('image/png') ? 'media.png' : 'media.jpg');

  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bearer}` },
    body: form,
    signal: AbortSignal.timeout(Math.max(xTwitterRequestTimeoutMs, 30000)),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.errors?.length) {
    if (response.status === 403) {
      throw new PermanentSocialPublishError('X/Twitter rechazó el upload OAuth2. La cuenta necesita el scope media.write o credenciales OAuth 1.0a completas para subir mídia.');
    }
    const message = data?.errors?.[0]?.detail || data?.errors?.[0]?.message || data?.error || data?.message || `X media upload ${response.status}`;
    throw new Error(message);
  }
  const mediaId = String(data?.data?.id || data?.id || data?.media_id_string || data?.media_id || '');
  if (!mediaId) throw new Error('X media upload sem media_id.');
  return mediaId;
}

async function uploadXMediaSimpleV2WithOAuth1(buffer: Buffer, mimeType: string) {
  const credentials = await getXOAuth1Credentials();
  if (!credentials) throw new PermanentSocialPublishError('Credenciais OAuth 1.0a do X para upload de mídia ausentes.');
  const uploadUrl = credentials.uploadEndpoint || 'https://api.x.com/2/media/upload';
  const authorization = buildXOAuth1Header('POST', uploadUrl, {}, credentials);
  if (!authorization) {
    throw new PermanentSocialPublishError('Credenciais OAuth 1.0a do X para upload de mídia ausentes.');
  }
  const form = new FormData();
  form.set('media_category', mimeType.startsWith('video/') ? 'tweet_video' : 'tweet_image');
  form.set('media', new Blob([new Uint8Array(buffer)], { type: mimeType }), mimeType.startsWith('image/png') ? 'media.png' : 'media.jpg');

  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: { Authorization: authorization },
    body: form,
    signal: AbortSignal.timeout(Math.max(xTwitterRequestTimeoutMs, 30000)),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.errors?.length) {
    const message = data?.errors?.[0]?.detail || data?.errors?.[0]?.message || data?.error || data?.message || `X media upload ${response.status}`;
    throw new Error(`X media upload v2 OAuth1: ${message}`);
  }
  const mediaId = String(data?.data?.id || data?.id || data?.media_id_string || data?.media_id || '');
  if (!mediaId) throw new Error('X media upload sem media_id.');
  return mediaId;
}

async function uploadXMediaChunked(buffer: Buffer, mimeType: string) {
  if (mimeType.startsWith('image/')) {
    try {
      return await uploadXMediaSimpleV2WithOAuth1(buffer, mimeType);
    } catch (error) {
      if (!(error instanceof PermanentSocialPublishError)) {
        throw error;
      }
    }
    return uploadXMediaSimpleV2WithBearer(buffer, mimeType);
  }
  try {
    return await uploadXMediaChunkedOAuth1(buffer, mimeType);
  } catch (error) {
    if (!(error instanceof PermanentSocialPublishError)) throw error;
  }
  throw new PermanentSocialPublishError('Falta credencial OAuth 1.0a completa do X para subir vídeo.');
}

async function uploadXMediaFromUrl(mediaUrl: string, fallbackMimeType: string) {
  const response = await fetch(mediaUrl, { signal: AbortSignal.timeout(Math.max(xTwitterRequestTimeoutMs, 30000)) });
  if (!response.ok) throw new Error(`No se pudo descargar la media para X: ${response.status}`);
  const mimeType = inferMediaMimeType(mediaUrl, response.headers.get('content-type') || fallbackMimeType);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length) throw new Error('Media vacía para X.');
  return uploadXMediaChunked(buffer, mimeType);
}

async function contextualSponsorForSocial(post: any, source = 'social_render'): Promise<AdvertisingSponsorPlacement | null> {
  if (['artaly', 'artali', '1', 'true'].includes(String(advertisingDemoSponsor || '').toLowerCase())) {
    return demoArtalyPlacement(post);
  }
  if (!pool || !post?.id) return null;
  const client = await pool.connect();
  try {
    const sponsor = await resolveContextualSponsorForPost(client, post, { assign: true });
    if (sponsor) {
      await trackAdvertisingEvent(client, {
        assignmentId: sponsor.assignmentId,
        campaignId: sponsor.campaignId,
        postId: String(post.id || ''),
        eventType: 'social_render',
        source,
      }).catch(() => undefined);
    }
    return sponsor;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error || '');
    if (/advertising_|does not exist|relation .* does not exist/i.test(message)) return null;
    console.warn('contextual sponsor unavailable for social render', { postId: post?.id, error: message });
    return null;
  } finally {
    client.release();
  }
}

async function sponsorLogoDataUri(sponsor: AdvertisingSponsorPlacement | null) {
  const logoUrl = absolutePortalUrl(sponsor?.logoUrl || '');
  if (!logoUrl) return '';
  try {
    const buffer = await fetchBuffer(logoUrl);
    const trimmed = await cleanSponsorLogoBuffer(buffer, 256);
    return `data:image/png;base64,${trimmed.toString('base64')}`;
  } catch (error) {
    console.warn('sponsor logo unavailable', { sponsor: sponsor?.companyName, error: errorMessage(error) });
    return '';
  }
}

function hasRenderableSponsor(sponsor: AdvertisingSponsorPlacement | null, logoDataUri: string): sponsor is AdvertisingSponsorPlacement {
  return Boolean(sponsor && logoDataUri && compactText(sponsor.companyName) && compactText(sponsor.tagline));
}

function sponsorFooterTop(height: number, isStory: boolean) {
  return height - (isStory ? STORY_SPONSOR_FOOTER_BOTTOM_SAFE + STORY_SPONSOR_FOOTER_HEIGHT : FEED_SPONSOR_FOOTER_BOTTOM + FEED_SPONSOR_FOOTER_HEIGHT);
}

function sponsorSocialMarkup(sponsor: AdvertisingSponsorPlacement | null, logoDataUri: string, width: number, height: number, margin: number, isStory: boolean) {
  if (!hasRenderableSponsor(sponsor, logoDataUri)) return '';
  const footerHeight = isStory ? STORY_SPONSOR_FOOTER_HEIGHT : FEED_SPONSOR_FOOTER_HEIGHT;
  const y = sponsorFooterTop(height, isStory);
  if (!isStory) {
    const label = 'OFRECIMIENTO';
    const labelSize = 14;
    const logoBox = 78;
    const logoX = width - margin - logoBox - 10;
    const logoY = y + Math.round((footerHeight - logoBox) / 2);
    const textMaxWidth = 420;
    const copyRightX = logoX - 28;
    let sponsorTextSize = 20;
    while (
      sponsorTextSize > 15
      && (
        textWidth(compactText(sponsor.companyName), sponsorTextSize, 700) > textMaxWidth
        || textWidth(compactText(sponsor.tagline), sponsorTextSize, 500) > textMaxWidth
      )
    ) {
      sponsorTextSize -= 1;
    }
    const name = truncateLineToWidth(compactText(sponsor.companyName), textMaxWidth, sponsorTextSize, 700);
    const tagline = truncateLineToWidth(compactText(sponsor.tagline), textMaxWidth, sponsorTextSize, 500);
    const nameX = copyRightX - textWidth(name, sponsorTextSize, 700);
    const taglineX = copyRightX - textWidth(tagline, sponsorTextSize, 500);
    return `
      <g>
        <rect x="0" y="${y}" width="${width}" height="${footerHeight}" fill="#6f7378"/>
        ${trackedTextPathMarkup(label, margin, y + 63, { size: labelSize, weight: 600, fill: '#e5e7eb', tracking: 2.4 })}
        <image href="${logoDataUri}" x="${logoX}" y="${logoY}" width="${logoBox}" height="${logoBox}" preserveAspectRatio="xMidYMid meet"/>
        ${textPathMarkup(name, nameX, y + 45, { size: sponsorTextSize, weight: 700, fill: '#ffffff' })}
        ${textPathMarkup(tagline, taglineX, y + 75, { size: sponsorTextSize, weight: 500, fill: '#e5e7eb' })}
      </g>
    `;
  }
  const logoBox = isStory ? 86 : 68;
  const logoX = width - margin - logoBox;
  const logoY = y + Math.round((footerHeight - logoBox) / 2);
  const label = 'OFRECIMIENTO';
  const labelSize = 15;
  const copyRightX = logoX - 28;
  const textMaxWidth = Math.min(500, Math.max(300, copyRightX - margin - 270));
  let sponsorTextSize = 21;
  while (
    sponsorTextSize > 16
    && (
      textWidth(compactText(sponsor.companyName), sponsorTextSize, 700) > textMaxWidth
      || textWidth(compactText(sponsor.tagline), sponsorTextSize, 500) > textMaxWidth
    )
  ) {
    sponsorTextSize -= 1;
  }
  const name = truncateLineToWidth(compactText(sponsor.companyName), textMaxWidth, sponsorTextSize, 700);
  const tagline = truncateLineToWidth(compactText(sponsor.tagline), textMaxWidth, sponsorTextSize, 500);
  const nameX = copyRightX - textWidth(name, sponsorTextSize, 700);
  const taglineX = copyRightX - textWidth(tagline, sponsorTextSize, 500);
  return `
    <g>
      <rect x="0" y="${y}" width="${width}" height="${height - y}" fill="#6f7378"/>
      ${trackedTextPathMarkup(label, margin, y + 64, { size: labelSize, weight: 600, fill: '#e5e7eb', tracking: 2.4 })}
      ${textPathMarkup(name, nameX, y + 45, { size: sponsorTextSize, weight: 700, fill: '#ffffff' })}
      ${textPathMarkup(tagline, taglineX, y + 75, { size: sponsorTextSize, weight: 500, fill: '#e5e7eb' })}
      <image href="${logoDataUri}" x="${logoX}" y="${logoY}" width="${logoBox}" height="${logoBox}" preserveAspectRatio="xMidYMid meet"/>
    </g>
  `;
}

function sponsorDisclosureLabel(value: unknown) {
  const clean = String(value || '').trim();
  if (!clean || /^con el apoyo de$/i.test(clean) || /^patrocinado por$/i.test(clean)) return 'Patrocinado';
  return clean;
}

function sponsorWideBadgeMarkup(sponsor: AdvertisingSponsorPlacement | null, logoDataUri: string) {
  if (!hasRenderableSponsor(sponsor, logoDataUri)) return '';
  const margin = 92;
  const y = WIDE_HEIGHT - WIDE_SPONSOR_FOOTER_BOTTOM - WIDE_SPONSOR_FOOTER_HEIGHT;
  const logoSize = 82;
  const logoX = WIDE_WIDTH - margin - logoSize;
  const logoY = y + Math.round((WIDE_SPONSOR_FOOTER_HEIGHT - logoSize) / 2);
  const label = 'OFRECIMIENTO';
  const labelSize = 14;
  const copyRightX = logoX - 30;
  const textMaxWidth = 540;
  let sponsorTextSize = 22;
  while (
    sponsorTextSize > 16
    && (
      textWidth(compactText(sponsor.companyName), sponsorTextSize, 700) > textMaxWidth
      || textWidth(compactText(sponsor.tagline), sponsorTextSize, 500) > textMaxWidth
    )
  ) {
    sponsorTextSize -= 1;
  }
  const name = truncateLineToWidth(compactText(sponsor.companyName), textMaxWidth, sponsorTextSize, 700);
  const tagline = truncateLineToWidth(compactText(sponsor.tagline), textMaxWidth, sponsorTextSize, 500);
  const nameX = copyRightX - textWidth(name, sponsorTextSize, 700);
  const taglineX = copyRightX - textWidth(tagline, sponsorTextSize, 500);
  return `
    <g>
      <rect x="0" y="${y}" width="${WIDE_WIDTH}" height="${WIDE_SPONSOR_FOOTER_HEIGHT}" fill="#6f7378"/>
      ${trackedTextPathMarkup(label, margin, y + 65, { size: labelSize, weight: 600, fill: '#e5e7eb', tracking: 2.4 })}
      ${textPathMarkup(name, nameX, y + 46, { size: sponsorTextSize, weight: 700, fill: '#ffffff' })}
      ${textPathMarkup(tagline, taglineX, y + 76, { size: sponsorTextSize, weight: 500, fill: '#e5e7eb' })}
      <image href="${logoDataUri}" x="${logoX}" y="${logoY}" width="${logoSize}" height="${logoSize}" preserveAspectRatio="xMidYMid meet"/>
    </g>
  `;
}

async function buildWideSocialCreative(post: any, source: string) {
  const coverUrl = absolutePortalUrl(post.image_url);
  if (!coverUrl) throw new PermanentSocialPublishError('Post sem imagem de capa para 16:9.');

  const sponsor = await contextualSponsorForSocial(post, source);
  const [coverBuffer, sponsorLogo] = await Promise.all([
    fetchBuffer(coverUrl),
    sponsorLogoDataUri(sponsor),
  ]);
  const cropPosition = await chooseSocialCropPosition(coverBuffer, WIDE_WIDTH, WIDE_HEIGHT);
  const base = await sharp(coverBuffer)
    .resize(WIDE_WIDTH, WIDE_HEIGHT, { fit: 'cover', position: cropPosition })
    .jpeg({ quality: 92, progressive: true })
    .toBuffer();

  const badge = sponsorWideBadgeMarkup(sponsor, sponsorLogo);
  if (!badge) return base;
  const overlay = `<svg width="${WIDE_WIDTH}" height="${WIDE_HEIGHT}" viewBox="0 0 ${WIDE_WIDTH} ${WIDE_HEIGHT}" xmlns="http://www.w3.org/2000/svg">${badge}</svg>`;
  return sharp(base)
    .composite([{ input: Buffer.from(overlay), left: 0, top: 0 }])
    .jpeg({ quality: 92, progressive: true })
    .toBuffer();
}

async function buildInstagramCreativeRender(post: any, placement: 'instagram_feed' | 'instagram_story', options: { includeCta?: boolean } = {}) {
  assertSocialPostTextIsRenderable(post);
  const coverUrl = absolutePortalUrl(post.image_url);
  if (!coverUrl) throw new PermanentSocialPublishError('Post sem imagem de capa para Instagram.');

  const isStory = placement === 'instagram_story';
  const [coverBuffer, logoBuffer, sponsor] = await Promise.all([
    fetchBuffer(coverUrl),
    loadLogoBuffer(),
    contextualSponsorForSocial(post, `instagram_${isStory ? 'story' : 'feed'}_render`),
  ]);
  const sponsorLogo = await sponsorLogoDataUri(sponsor);
  const includeCta = options.includeCta !== false;
  const width = isStory ? STORY_WIDTH : FEED_WIDTH;
  const height = isStory ? STORY_HEIGHT : FEED_HEIGHT;
  const margin = isStory ? 76 : 68;
  const logoWidth = isStory ? 100 : 96;
  const headlineSize = isStory ? 62 : 58;
  const headlineLineHeight = isStory ? 76 : 70;
  const titleLines = wrapText(post.title, isStory ? 22 : 24, 5);
  const ctaY = height - (isStory ? 112 : 92);
  const sponsorMarkup = sponsorSocialMarkup(sponsor, sponsorLogo, width, height, margin, isStory);
  const sponsorTop = sponsorMarkup ? sponsorFooterTop(height, isStory) : 0;
  const externalStoryStickerTop = isStory && sponsorMarkup && !includeCta ? STORRITO_SPONSORED_LINK_STICKER_TOP : 0;
  const externalStoryStickerAnchorY = externalStoryStickerTop ? externalStoryStickerTop + 50 : 0;
  const sponsorCtaLift = sponsorMarkup ? (isStory ? 26 + STORY_SPONSOR_EDITORIAL_LIFT : 24) : 0;
  const headlineCtaGap = sponsorMarkup ? (isStory ? 28 : 18) : (isStory ? 54 : 42);
  const adjustedCtaY = externalStoryStickerAnchorY || (sponsorMarkup ? sponsorTop - (isStory ? 46 : 32) - sponsorCtaLift : ctaY - (isStory ? 238 : 30));
  const headlineHeight = titleLines.length * headlineLineHeight;
  const headlineY = adjustedCtaY - headlineHeight - headlineCtaGap;
  const chipY = headlineY - 118;
  const watermarkWidth = isStory ? 780 : 690;

  const cropPosition = await chooseSocialCropPosition(coverBuffer, width, height);
  const background = await createSocialBackground(coverBuffer, width, height, cropPosition);

  const logoBase64 = logoBuffer.toString('base64');
  const ctaPrefix = 'Saber más en ';
  const ctaSize = isStory ? 28 : 25;
  const ctaDomainX = margin + textWidth(ctaPrefix, ctaSize, 500) + 6;
  const brandLogoX = isStory ? width - margin - logoWidth - STORY_BRAND_LOGO_INSET_EXTRA : width - margin - logoWidth - 56;
  const brandLogoY = isStory ? STORY_BRAND_LOGO_TOP : 104;
  const overlaySvg = `
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0" />
          <stop offset="46%" stop-color="#000000" stop-opacity="0.18" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0.88" />
        </linearGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="#000" opacity="0.10" />
      <rect width="${width}" height="${height}" fill="url(#shade)" />
      <image href="data:image/png;base64,${logoBase64}" x="${brandLogoX}" y="${brandLogoY}" width="${logoWidth}" height="${logoWidth}" preserveAspectRatio="xMidYMid meet"/>
      <image href="data:image/png;base64,${logoBase64}" x="${isStory ? -36 : -28}" y="${headlineY - (isStory ? 160 : 145)}" width="${watermarkWidth}" height="${watermarkWidth}" opacity="0.105" transform="rotate(25 ${isStory ? 354 : 317} ${headlineY + (isStory ? 190 : 170)})" preserveAspectRatio="xMidYMid meet"/>
      ${renderSocialChips(post, margin, chipY)}
      ${textSpans(titleLines, margin, headlineY, headlineLineHeight, headlineSize, 700)}
      ${includeCta ? textPathMarkup(ctaPrefix, margin, adjustedCtaY, { size: ctaSize, weight: 500 }) : ''}
      ${includeCta ? textPathMarkup('asnoticias.es', ctaDomainX, adjustedCtaY, { size: ctaSize, weight: 700 }) : ''}
      ${sponsorMarkup}
    </svg>
  `;

  const buffer = await sharp(background)
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
    .jpeg({ quality: 90, progressive: true })
    .toBuffer();
  return { buffer, hasSponsor: Boolean(sponsorMarkup) };
}

async function buildInstagramCreative(post: any, placement: 'instagram_feed' | 'instagram_story', options: { includeCta?: boolean } = {}) {
  return (await buildInstagramCreativeRender(post, placement, options)).buffer;
}

function whatsappPromotionDescription(post: any) {
  assertSocialPostTextIsRenderable(post);
  return [
    `🗞️ ${compactText(post.title)}`,
    truncateText(stripMarkdown(post.summary), 420),
    `Leer noticia completa: ${buildPostUrl(post)}`,
  ].filter(Boolean).join('\n\n');
}

async function publishWhatsAppChannel(item: any) {
  if (!whapiPublishToken) throw new PermanentSocialPublishError('Token Whapi do canal AS Noticias ausente.');
  const mediaUrl = await uploadInstagramCreative(item.post, 'instagram_feed');
  const response = await fetch(whapiPublishUrl, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${whapiPublishToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      to: whapiChannelId,
      media: mediaUrl,
      caption: whatsappPromotionDescription(item.post),
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || data?.error || data?.message || `Whapi ${response.status}`);
  }
  return {
    providerId: String(data?.id || data?.message?.id || data?.sent || ''),
    providerUrl: '',
    assetUrl: mediaUrl,
    message: 'Imagem enviada ao canal do WhatsApp.',
  };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error || '');
}

function isXMediaAuthenticationError(error: unknown) {
  const message = errorMessage(error).toLowerCase();
  return /could not authenticate|invalid or expired token|bad authentication data|oauth|unauthorized|not authorized|\b32\b|\b89\b/.test(message);
}

async function resolveXArticleMediaIds(item: any) {
  const media = xTwitterMediaForPost(item.post);
  if (!media?.url) return { mediaIds: [] as string[], assetUrl: '' };

  try {
    return {
      mediaIds: [await uploadXMediaFromUrl(media.url, media.mimeType)],
      assetUrl: media.url,
    };
  } catch (error) {
    if (!isXMediaAuthenticationError(error)) throw error;

    const coverUrl = absolutePortalUrl(item.post?.image_url);
    const canTryCover = media.mimeType.startsWith('video/') && coverUrl && coverUrl !== media.url;
    if (canTryCover) {
      try {
        return {
          mediaIds: [await uploadXMediaFromUrl(coverUrl, inferMediaMimeType(coverUrl, 'image/jpeg'))],
          assetUrl: coverUrl,
        };
      } catch (coverError) {
        if (!isXMediaAuthenticationError(coverError)) throw coverError;
      }
    }

    console.warn('x twitter media upload auth failed; publishing text only', {
      postId: item.post?.id,
      mediaType: media.mimeType,
    });
    return { mediaIds: [] as string[], assetUrl: '' };
  }
}

async function publishXTwitterArticle(item: any) {
  const { mediaIds, assetUrl } = await resolveXArticleMediaIds(item);
  const payload: Record<string, unknown> = {
    description: xTwitterPostDescription(item.post),
  };
  if (mediaIds.length) {
    payload.mediaIds = mediaIds;
  }
  const data = await postToXTwitter(payload, 'X/Twitter');
  return {
    providerId: String(data?.tweetId || data?.postId || data?.id || data?.publicationId || ''),
    providerUrl: String(data?.tweetUrl || data?.postUrl || data?.url || data?.permalink || ''),
    assetUrl,
    message: 'Post publicado en X/Twitter.',
  };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let crc = index;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
    table[index] = crc >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosTime, dosDate };
}

function createZip(files: Array<{ name: string; data: Buffer }>) {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  const { dosTime, dosDate } = dosDateTime();
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const data = file.data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralOffset = offset;
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function slugifyFileName(value: unknown) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'as-noticias';
}

async function getPromotionKitUser(request: { headers: Record<string, string | string[] | undefined> }) {
  if (!supabaseAnonKey || !supabaseServiceRoleKey) return null;
  const token = getBearerToken(request);
  if (!token) return null;
  if (token === supabaseServiceRoleKey) return { role: 'admin', email: 'service-role' };
  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const service = getSupabaseAdmin();
  if (!service) return null;
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return null;
  const { data: user } = await service
    .from('users')
    .select('role,supabase_auth_id,email')
    .or(`supabase_auth_id.eq.${authData.user.id},email.eq.${String(authData.user.email || '').toLowerCase()}`)
    .maybeSingle();
  return canAccessPromotionKit(user?.role) ? user : null;
}

async function handlePromotionKit(request, response) {
  const user = await getPromotionKitUser(request);
  if (!user) {
    response.status(401).json({ success: false, error: 'Sem acesso ao kit de divulgação.' });
    return;
  }
  const service = getSupabaseAdmin();
  const postId = String(request.query?.post_id || request.query?.postId || '').trim();
  const slug = String(request.query?.slug || '').trim();
  if (!service || (!postId && !slug)) {
    response.status(400).json({ success: false, error: 'Post ausente.' });
    return;
  }
  let query = service
    .from('posts')
    .select('id,slug,title,summary,category,tags,image_url,is_breaking,status,deleted_at,editorial_meta')
    .is('deleted_at', null)
    .limit(1);
  query = postId ? query.eq('id', postId) : query.eq('slug', slug);
  const { data: posts, error } = await query;
  const post = posts?.[0];
  if (error || !post) {
    response.status(404).json({ success: false, error: 'Post não encontrado.' });
    return;
  }
  const safeSlug = slugifyFileName(post.slug || post.title);
  const zip = createZip([
    { name: `${safeSlug}/instagram-feed-4x5.jpg`, data: await buildInstagramCreative(post, 'instagram_feed') },
    { name: `${safeSlug}/instagram-stories-9x16.jpg`, data: await buildInstagramCreative(post, 'instagram_story') },
    { name: `${safeSlug}/legenda-instagram.txt`, data: Buffer.from(socialDescription(post), 'utf8') },
    { name: `${safeSlug}/legenda-whatsapp.txt`, data: Buffer.from(whatsappPromotionDescription(post), 'utf8') },
  ]);
  response.setHeader('Content-Type', 'application/zip');
  response.setHeader('Content-Disposition', `attachment; filename="kit-divulgacion-${safeSlug}.zip"`);
  response.setHeader('Content-Length', String(zip.length));
  response.status(200).send(zip);
}

async function handleSocialStatus(request, response) {
  const user = await getPromotionKitUser(request);
  if (!user) {
    response.status(401).json({ success: false, error: 'Sin acceso para ver publicaciones sociales.' });
    return;
  }

  const service = getSupabaseAdmin();
  const postId = String(request.query?.post_id || request.query?.postId || '').trim();
  if (!service || !postId) {
    response.status(400).json({ success: false, error: 'Post ausente.' });
    return;
  }

  await service
    .from('portal_social_publications')
    .update({
      status: 'failed',
      last_error: 'La publicación anterior quedó sin respuesta. Reintenta manualmente.',
      next_attempt_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('post_id', postId)
    .in('platform', Array.from(allowedManualSocialPlatforms))
    .eq('status', 'publishing')
    .lt('updated_at', new Date(Date.now() - 90 * 1000).toISOString());

  const { data, error } = await service
    .from('portal_social_publications')
    .select('id,post_id,platform,status,published_at,provider_url,asset_url,last_error,attempts,next_attempt_at,created_at,updated_at')
    .eq('post_id', postId)
    .in('platform', Array.from(allowedManualSocialPlatforms))
    .order('created_at', { ascending: true });

  if (error) {
    response.status(500).json({ success: false, error: 'No se pudo cargar el estado social.' });
    return;
  }

  response.status(200).json({ success: true, items: data || [] });
}

async function uploadInstagramCreativeWithInfo(post: any, placement: 'instagram_feed' | 'instagram_story', options: { includeCta?: boolean; suffix?: string } = {}) {
  if (!supabaseUrl || !supabaseServiceRoleKey) throw new Error('Supabase Storage nao configurado.');
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const render = await buildInstagramCreativeRender(post, placement, { includeCta: options.includeCta });
  const date = new Date().toISOString().slice(0, 10);
  const suffix = options.suffix ? `-${options.suffix.replace(/[^a-z0-9-]/gi, '')}` : '';
  const objectPath = `social-instagram/${placement}/${date}/${post.slug}-${post.id}${suffix}.jpg`;
  const { error } = await supabase.storage.from(SOCIAL_BUCKET).upload(objectPath, render.buffer, {
    contentType: 'image/jpeg',
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) throw error;
  const { data } = supabase.storage.from(SOCIAL_BUCKET).getPublicUrl(objectPath);
  return { publicUrl: data.publicUrl, hasSponsor: render.hasSponsor };
}

async function uploadInstagramCreative(post: any, placement: 'instagram_feed' | 'instagram_story', options: { includeCta?: boolean; suffix?: string } = {}) {
  return (await uploadInstagramCreativeWithInfo(post, placement, options)).publicUrl;
}

async function uploadWideSocialCreative(post: any, suffix: string) {
  if (!supabaseUrl || !supabaseServiceRoleKey) throw new Error('Supabase Storage nao configurado.');
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const imageBuffer = await buildWideSocialCreative(post, `social_wide_${suffix}`);
  const date = new Date().toISOString().slice(0, 10);
  const safeSuffix = suffix.replace(/[^a-z0-9-]/gi, '') || 'wide';
  const objectPath = `social-wide/16x9/${date}/${post.slug}-${post.id}-${safeSuffix}.jpg`;
  const { error } = await supabase.storage.from(SOCIAL_BUCKET).upload(objectPath, imageBuffer, {
    contentType: 'image/jpeg',
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) throw error;
  const { data } = supabase.storage.from(SOCIAL_BUCKET).getPublicUrl(objectPath);
  return data.publicUrl;
}

async function publishInstagramExternal(item: any, placement: 'instagram_feed' | 'instagram_story') {
  if (!instagramPublishToken) throw new PermanentSocialPublishError('Token da API externa do Instagram ausente.');
  const mediaUrl = await uploadInstagramCreative(item.post, placement);
  const contentType = placement === 'instagram_story' ? 'story' : 'feed';
  const description = socialDescription(item.post);
  const response = await fetch(instagramPublishUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${instagramPublishToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      description,
      caption: description,
      media: mediaUrl,
      contentType,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false || String(data?.status || '').toLowerCase() === 'failed') {
    throw new Error(data?.error || data?.message || `Instagram externo ${response.status}`);
  }
  return {
    providerId: String(data?.scheduleUid || data?.postId || data?.id || data?.publicationId || data?.mediaId || ''),
    providerUrl: String(data?.postUrl || data?.url || data?.permalink || ''),
    assetUrl: mediaUrl,
    message: `${placement === 'instagram_story' ? 'Stories' : 'Feed'} enviado para Instagram.`,
  };
}

function deterministicUuid(value: unknown) {
  const hash = crypto.createHash('sha256').update(String(value || crypto.randomUUID())).digest();
  hash[6] = (hash[6] & 0x0f) | 0x40;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function escapeHtmlAttribute(value: unknown) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function hasGeneratedReelSponsor(suggestion: any) {
  const generationOptions = parseJsonObject(suggestion?.generation_options);
  const sponsor = parseJsonObject(generationOptions.reelSponsor);
  return Boolean(compactText(sponsor.companyName || sponsor.company_name) && compactText(sponsor.tagline) && compactText(sponsor.logoUrl || sponsor.logo_url));
}

function storritoLinkStickerMarkup(url: string, options: { hasSponsor?: boolean } = {}) {
  const top = options.hasSponsor ? STORRITO_SPONSORED_LINK_STICKER_TOP : STORRITO_LINK_STICKER_TOP;
  return `<insta-link url="${escapeHtmlAttribute(url)}" text="SABER MÁS" design="black" style="position:absolute;left:${STORRITO_LINK_STICKER_LEFT}px;top:${top}px;transform:scale(${STORRITO_LINK_STICKER_SCALE}) rotate(0deg);transform-origin:top left;text-transform:none"></insta-link>`;
}

async function storritoRpc(procedure: string, params: Record<string, unknown>) {
  if (!storritoApiToken) throw new PermanentSocialPublishError('Token Storrito ausente.');
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await fetch(`${storritoApiBaseUrl}/${procedure}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${storritoApiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    const text = await response.text();
    let data: any = {};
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

function collectArrays(value: unknown, arrays: unknown[][] = []) {
  if (Array.isArray(value)) {
    arrays.push(value);
    for (const item of value) collectArrays(item, arrays);
    return arrays;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) collectArrays(item, arrays);
  }
  return arrays;
}

function extractStorritoTikTokAccountId(payload: unknown) {
  const explicit = compactText(storritoTikTokAccountId);
  if (explicit) return explicit;

  const arrays = collectArrays(payload);
  for (const accounts of arrays) {
    for (const account of accounts) {
      if (!account || typeof account !== 'object') continue;
      const item = account as Record<string, unknown>;
      const id = compactText(item.tiktokAccountId || item.accountId || item.openId || item.id || item.uuid);
      if (!id) continue;
      const status = compactText(item.status || item.state || item.connectionStatus).toLowerCase();
      if (['failed', 'error', 'disconnected', 'disabled', 'revoked'].includes(status)) continue;
      if (item.connected === false || item.active === false) continue;
      return id;
    }
  }
  return '';
}

async function getStorritoTikTokAccountId() {
  const explicit = compactText(storritoTikTokAccountId);
  if (explicit) return explicit;
  if (cachedStorritoTikTokAccountId) return cachedStorritoTikTokAccountId;

  const data = await storritoRpc('list-tiktok-accounts', {});
  const accountId = extractStorritoTikTokAccountId(data);
  if (!accountId) throw new PermanentSocialPublishError('Conta TikTok Storrito ausente.');
  cachedStorritoTikTokAccountId = accountId;
  return accountId;
}

function extractStorritoFacebookDestinationId(payload: unknown) {
  const explicit = compactText(storritoFacebookDestinationId);
  if (explicit) return explicit;

  const data = parseJsonObject(payload);
  const users = Array.isArray(data.instagramUsers) ? data.instagramUsers : [];
  const targetUsername = compactText(storritoInstagramUsername).toLowerCase();
  for (const user of users) {
    const item = parseJsonObject(user);
    const username = compactText(item.instagramUsername || item.username).toLowerCase();
    if (targetUsername && username && username !== targetUsername) continue;
    const destinations = Array.isArray(item.facebookDestinations) ? item.facebookDestinations : [];
    for (const destination of destinations) {
      const destinationItem = parseJsonObject(destination);
      const id = compactText(destinationItem.facebookDestinationId || destinationItem.id);
      if (id) return id;
    }
  }
  return '';
}

async function getStorritoFacebookDestinationId() {
  const explicit = compactText(storritoFacebookDestinationId);
  if (explicit) return explicit;
  if (cachedStorritoFacebookDestinationId) return cachedStorritoFacebookDestinationId;

  const data = await storritoRpc('list-instagram-users', {});
  const destinationId = extractStorritoFacebookDestinationId(data);
  if (!destinationId) throw new PermanentSocialPublishError('Destino Facebook Storrito ausente para Stories.');
  cachedStorritoFacebookDestinationId = destinationId;
  return destinationId;
}

function getStorritoStoryStatus(value: unknown) {
  const data = parseJsonObject(value);
  return compactText(
    data.status
      || data.state
      || data.storyStatus
      || data.postStatus
      || data.result?.status
      || data.result?.state
      || data.data?.status
      || data.data?.state
  ).toLowerCase();
}

function getStorritoTikTokStatus(value: unknown) {
  const data = parseJsonObject(value);
  return compactText(
    data.status
      || data.state
      || data.tiktokStatus
      || data.postStatus
      || data.result?.status
      || data.result?.state
      || data.data?.status
      || data.data?.state
  ).toLowerCase();
}

async function waitForStorritoTikTokExecution(tiktokPostUuid: string) {
  let lastStatus = '';
  let lastPayload: any = null;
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

async function waitForStorritoStoryExecution(storyPostUuid: string) {
  let lastStatus = '';
  let lastPayload: any = null;
  const terminalFailures = new Set(['failed', 'failure', 'error', 'canceled', 'cancelled', 'rejected']);

  for (let attempt = 1; attempt <= 18; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 2500 : 5000));
    lastPayload = await storritoRpc('status-instagram-story', { storyPostUuid });
    lastStatus = getStorritoStoryStatus(lastPayload);
    if (lastStatus === 'executed' || lastStatus === 'published') return lastPayload;
    if (terminalFailures.has(lastStatus)) {
      throw new Error(lastPayload?.errorMessage || lastPayload?.message || `Storrito story ${lastStatus}`);
    }
  }

  throw new Error(`Storrito story pendente apos aguardar execucao: ${storyPostUuid}${lastStatus ? ` (${lastStatus})` : ''}`);
}

async function publishInstagramStoryWithStorrito(item: any, retryIndex = 0) {
  const storyAsset = await uploadInstagramCreativeWithInfo(item.post, 'instagram_story', { includeCta: false, suffix: 'link-sticker' });
  const mediaUrl = storyAsset.publicUrl;
  const postUrl = buildPostUrl(item.post);
  const storyPostUuid = deterministicUuid(`asnoticias-storrito-story:${item.id}:${item.post_id}:${item.attempts || 0}:${retryIndex}:${Date.now()}`);
  const facebookDestinationId = await getStorritoFacebookDestinationId();
  const html = `<insta-story>
    <img src="${escapeHtmlAttribute(mediaUrl)}" style="position:absolute;inset:0;width:1080px;height:1920px;object-fit:cover" />
    ${storritoLinkStickerMarkup(postUrl, { hasSponsor: storyAsset.hasSponsor })}
  </insta-story>`;
  await storritoRpc('schedule-instagram-story', {
    html,
    instagramUsername: storritoInstagramUsername,
    storyPostUuid,
    shareToFacebook: true,
    facebookDestinationId,
  });
  const data = await waitForStorritoStoryExecution(storyPostUuid);
  return {
    providerId: String(data?.storyPostUuid || storyPostUuid),
    providerUrl: '',
    assetUrl: mediaUrl,
    message: 'Stories enviado por Storrito com sticker de link.',
  };
}

async function publishInstagramStoryWithLinkFallback(item: any) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await publishInstagramStoryWithStorrito(item, attempt);
    } catch (error) {
      lastError = error;
      console.warn(`Storrito falhou na tentativa ${attempt + 1}/2 para stories: ${error instanceof Error ? error.message : String(error)}`);
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }
  if (lastError instanceof PermanentSocialPublishError) throw lastError;
  const detail = lastError instanceof Error ? lastError.message : String(lastError || 'falha desconhecida');
  throw new Error(`Stories precisam sair com sticker de link via Storrito; fallback sem sticker bloqueado. Ultimo erro: ${detail}`);
}

function getPostVideoUrl(post: any) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  return compactText(
    meta.generatedReelUrl
      || meta.reelUrl
      || meta.videoUrl
      || meta.publicVideoUrl
      || post?.video_url
  );
}

async function publishYouTubeVideo(item: any) {
  const mediaUrl = getPostVideoUrl(item.post);
  if (!mediaUrl) throw new PermanentSocialPublishError('Este post todavía no tiene reel público para publicar en YouTube.');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (youtubePublishToken) headers.Authorization = `Bearer ${youtubePublishToken}`;
  const response = await fetch(youtubePublishUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      description: socialDescription(item.post),
      media: mediaUrl,
      title: truncateText(item.post?.title || 'AS Noticias', 95),
      visibility: 'public',
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false) {
    throw new Error(data?.error || data?.message || `YouTube ${response.status}`);
  }
  return {
    providerId: String(data?.videoId || data?.postId || data?.id || data?.scheduleUid || ''),
    providerUrl: String(data?.url || data?.postUrl || data?.videoUrl || ''),
    assetUrl: mediaUrl,
    message: 'Reel publicado en YouTube.',
  };
}

async function publishTikTokVideoWithStorrito(mediaUrl: string, content: string, title: string) {
  if (!mediaUrl) throw new PermanentSocialPublishError('Vídeo público ausente para TikTok.');

  const tiktokAccountId = await getStorritoTikTokAccountId();
  const tiktokPostUuid = deterministicUuid(`asnoticias-storrito-tiktok:${mediaUrl}:${title}:${Date.now()}`);
  const html = `<insta-story src="${escapeHtmlAttribute(mediaUrl)}"></insta-story>`;
  await storritoRpc('schedule-tiktok-post', {
    html,
    tiktokAccountId,
    tiktokPostUuid,
    title: truncateText(title || 'AS Noticias', 2200),
    description: truncateText(content, 2200),
    privacyLevel: STORRITO_TIKTOK_PUBLIC_PRIVACY,
    videoCoverTimestampMs: 1000,
  });
  const data = await waitForStorritoTikTokExecution(tiktokPostUuid);
  const post = data?.post || data?.tiktokPost || data?.result?.post || data?.data?.post || data?.data || data;
  return {
    providerId: String(post?.tiktokPostUuid || post?.uuid || post?._id || post?.id || post?.postId || tiktokPostUuid),
    providerUrl: String(post?.url || post?.postUrl || post?.providerUrl || post?.permalink || ''),
    assetUrl: mediaUrl,
    message: 'Reel publicado en TikTok por Storrito.',
  };
}

async function publishTikTokVideo(item: any) {
  const mediaUrl = getPostVideoUrl(item.post);
  if (!mediaUrl) throw new PermanentSocialPublishError('Este post todavía no tiene reel público para publicar en TikTok.');
  return publishTikTokVideoWithStorrito(
    mediaUrl,
    socialDescription(item.post),
    item.post?.title || 'AS Noticias',
  );
}

function buildReelCaptionFromSuggestion(suggestion: any) {
  const generationOptions = parseJsonObject(suggestion?.generation_options);
  const savedCaption = compactText(generationOptions.reelCaption);
  if (savedCaption && !looksLikeRawReelPrompt(savedCaption)) return savedCaption;
  const savedTitle = compactText(generationOptions.reelTitle);
  const titleCandidate = [suggestion?.generated_post_title, savedTitle, suggestion?.title]
    .map((value) => stripUrls(compactText(value)))
    .find((value) => value && !looksLikeRawReelPrompt(value)) || 'AS Noticias';
  const summaryCandidate = compactText(titleCandidate);
  const summary = truncateText(summaryCandidate, 260);
  const title = truncateText(titleCandidate, 120);
  const base = summary && summary !== title ? summary : title;
  return `${base}\n\nPara más noticias como esta, sigue nuestro perfil.\n\n#asnoticias #archenaseguranoticias #archena #murcia #reels`;
}

function resolveReelCaption(suggestion: any, override?: unknown) {
  const custom = compactText(override);
  return custom && !looksLikeRawReelPrompt(custom) ? custom : buildReelCaptionFromSuggestion(suggestion);
}

function resolveReelTitle(suggestion: any) {
  const generationOptions = parseJsonObject(suggestion?.generation_options);
  return [suggestion?.generated_post_title, generationOptions.reelTitle, suggestion?.title]
    .map((value) => stripUrls(compactText(value)))
    .find((value) => value && !looksLikeRawReelPrompt(value)) || 'AS Noticias';
}

function buildSuggestionPostUrl(suggestion: any) {
  const slug = compactText(suggestion?.generated_post_slug);
  return slug ? `${siteUrl.replace(/\/+$/, '')}/noticia/${encodeURIComponent(slug)}` : siteUrl.replace(/\/+$/, '');
}

async function publishGeneratedReelToInstagramApi(suggestion: any, contentType: 'reels' | 'story', captionOverride?: unknown) {
  const mediaUrl = compactText(suggestion?.generated_reel_url);
  if (!mediaUrl) throw new PermanentSocialPublishError('Este reel todavía no tiene archivo público para publicar.');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (instagramPublishToken) headers.Authorization = `Bearer ${instagramPublishToken}`;
  const response = await fetch(instagramPublishUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      description: resolveReelCaption(suggestion, captionOverride),
      media: mediaUrl,
      contentType,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false) {
    throw new Error(data?.error || data?.message || `Instagram ${contentType} ${response.status}`);
  }
  return {
    providerId: String(data?.postId || data?.scheduleUid || data?.id || ''),
    providerUrl: String(data?.postUrl || data?.url || ''),
    assetUrl: mediaUrl,
  };
}

async function publishGeneratedReelStoryWithStorrito(suggestion: any, retryIndex = 0) {
  const mediaUrl = compactText(suggestion?.generated_reel_url);
  if (!mediaUrl) throw new PermanentSocialPublishError('Este reel todavía no tiene archivo público para publicar en Stories.');
  const storyPostUuid = deterministicUuid(`asnoticias-storrito-reel-story:${suggestion.id}:${retryIndex}:${Date.now()}`);
  const html = `<insta-story>
    <video src="${escapeHtmlAttribute(mediaUrl)}" autoplay muted loop playsinline style="position:absolute;inset:0;width:1080px;height:1920px;object-fit:cover"></video>
    ${storritoLinkStickerMarkup(buildSuggestionPostUrl(suggestion), { hasSponsor: hasGeneratedReelSponsor(suggestion) })}
  </insta-story>`;
  await storritoRpc('schedule-instagram-story', {
    html,
    instagramUsername: storritoInstagramUsername,
    storyPostUuid,
  });
  const data = await waitForStorritoStoryExecution(storyPostUuid);
  return {
    providerId: String(data?.storyPostUuid || storyPostUuid),
    providerUrl: '',
    assetUrl: mediaUrl,
  };
}

async function publishGeneratedReelStory(suggestion: any) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await publishGeneratedReelStoryWithStorrito(suggestion, attempt);
    } catch (error) {
      lastError = error;
      console.warn(`Storrito falhou na tentativa ${attempt + 1}/2 para reel stories: ${error instanceof Error ? error.message : String(error)}`);
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }
  if (lastError instanceof PermanentSocialPublishError) throw lastError;
  const detail = lastError instanceof Error ? lastError.message : String(lastError || 'falha desconhecida');
  throw new Error(`Stories de reel precisam sair com sticker de link via Storrito; fallback sem sticker bloqueado. Ultimo erro: ${detail}`);
}

async function publishGeneratedReelToYouTube(suggestion: any, captionOverride?: unknown) {
  const mediaUrl = compactText(suggestion?.generated_reel_url);
  if (!mediaUrl) throw new PermanentSocialPublishError('Este reel todavía no tiene archivo público para publicar en YouTube.');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (youtubePublishToken) headers.Authorization = `Bearer ${youtubePublishToken}`;
  const response = await fetch(youtubePublishUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      description: resolveReelCaption(suggestion, captionOverride),
      media: mediaUrl,
      title: truncateText(resolveReelTitle(suggestion), 95),
      visibility: 'public',
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false || data?.ok === false) {
    throw new Error(data?.error || data?.message || `YouTube reels ${response.status}`);
  }
  return {
    providerId: String(data?.videoId || data?.postId || data?.id || data?.scheduleUid || ''),
    providerUrl: String(data?.url || data?.postUrl || data?.videoUrl || ''),
    assetUrl: mediaUrl,
  };
}

async function publishGeneratedReelToXTwitter(suggestion: any, captionOverride?: unknown) {
  const mediaUrl = compactText(suggestion?.generated_reel_url);
  if (!mediaUrl) throw new PermanentSocialPublishError('Este reel todavía no tiene archivo público para publicar en X/Twitter.');
  let assetUrl = mediaUrl;
  let mediaIds: string[] = [];
  try {
    mediaIds = [await uploadXMediaFromUrl(mediaUrl, 'video/mp4')];
  } catch (error) {
    if (!isXMediaAuthenticationError(error)) throw error;
    console.warn('x twitter reel video upload auth failed; publishing text only', {
      suggestionId: suggestion?.id,
      error: errorMessage(error).slice(0, 160),
    });
    assetUrl = '';
  }
  const payload: Record<string, unknown> = { description: compactXTwitterText([resolveReelCaption(suggestion, captionOverride).replace(/\n+\s*#asnoticias[\s\S]*$/i, ''), 'Sigue AS Noticias para más vídeos y actualidad local.']) };
  if (mediaIds.length) {
    payload.mediaIds = mediaIds;
  }
  const data = await postToXTwitter(payload, 'X/Twitter reels');
  return {
    providerId: String(data?.tweetId || data?.postId || data?.id || data?.publicationId || ''),
    providerUrl: String(data?.tweetUrl || data?.postUrl || data?.url || data?.permalink || ''),
    assetUrl,
  };
}

async function publishGeneratedReelToTikTok(suggestion: any, captionOverride?: unknown) {
  const mediaUrl = compactText(suggestion?.generated_reel_url);
  if (!mediaUrl) throw new PermanentSocialPublishError('Este reel todavía no tiene archivo público para publicar en TikTok.');
  return publishTikTokVideoWithStorrito(
    mediaUrl,
    resolveReelCaption(suggestion, captionOverride),
    resolveReelTitle(suggestion),
  );
}

async function publishGeneratedReelToExternalNetwork(suggestion: any, endpoint: string, label: string, captionOverride?: unknown) {
  const mediaUrl = compactText(suggestion?.generated_reel_url);
  if (!mediaUrl) throw new PermanentSocialPublishError(`Este reel todavía no tiene archivo público para publicar en ${label}.`);
  const caption = label === 'Threads'
    ? fitExternalNetworkDescription([resolveReelCaption(suggestion, captionOverride)], 500)
    : resolveReelCaption(suggestion, captionOverride);
  return publishFormiExternalNetwork(endpoint, caption, [mediaUrl], label);
}

async function publishGeneratedReelToPlatform(suggestion: any, platform: string, captionOverride?: unknown) {
  if (platform === 'instagram_story') return publishGeneratedReelStory(suggestion);
  if (platform === 'instagram_reel') return publishGeneratedReelToInstagramApi(suggestion, 'reels', captionOverride);
  if (platform === 'x_twitter') return publishGeneratedReelToXTwitter(suggestion, captionOverride);
  if (platform === 'youtube_video') return publishGeneratedReelToYouTube(suggestion, captionOverride);
  if (platform === 'tiktok_video') return publishGeneratedReelToTikTok(suggestion, captionOverride);
  if (platform === 'linkedin') return publishGeneratedReelToExternalNetwork(suggestion, linkedInExternalPublishUrl, 'LinkedIn', captionOverride);
  if (platform === 'threads') return publishGeneratedReelToExternalNetwork(suggestion, threadsExternalPublishUrl, 'Threads', captionOverride);
  if (platform === 'facebook') return publishGeneratedReelToExternalNetwork(suggestion, facebookExternalPublishUrl, 'Facebook', captionOverride);
  throw new PermanentSocialPublishError(`Plataforma de reel desconhecida: ${platform}`);
}

async function syncArticleVideoQueueForGeneratedReel(suggestion: any, platform: string, result: any) {
  if (!articleReelQueueSyncPlatforms.has(platform)) return;
  const postId = compactText(suggestion?.generated_post_id || suggestion?.generatedPostId);
  if (!postId) return;
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  const now = new Date().toISOString();
  const payload = {
    post_id: postId,
    platform,
    status: 'published',
    attempts: 0,
    provider_id: compactText(result?.providerId) || null,
    provider_url: compactText(result?.providerUrl) || null,
    asset_url: compactText(result?.assetUrl || suggestion?.generated_reel_url) || null,
    published_at: now,
    last_error: null,
    next_attempt_at: now,
    updated_at: now,
  };

  const { data: existing, error: existingError } = await supabase
    .from('portal_social_publications')
    .select('id')
    .eq('post_id', postId)
    .eq('platform', platform)
    .maybeSingle();
  if (existingError) {
    console.warn('sync article video queue lookup failed', { postId, platform, error: existingError.message });
    return;
  }

  const { error } = existing?.id
    ? await supabase.from('portal_social_publications').update(payload).eq('id', existing.id)
    : await supabase.from('portal_social_publications').insert(payload);
  if (error) {
    console.warn('sync article video queue failed', { postId, platform, error: error.message });
  }
}

async function handleRepublishReel(request, response) {
  const user = await getPromotionKitUser(request);
  if (!user) {
    response.status(401).json({ success: false, error: 'Sin acceso para republicar reels.' });
    return;
  }
  const suggestionId = String(request.body?.suggestion_id || request.body?.suggestionId || '').trim();
  if (!suggestionId) {
    response.status(400).json({ success: false, error: 'Reel ausente.' });
    return;
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) throw new Error('Supabase admin nao configurado.');
  const { data: suggestion, error } = await supabase
    .from('editorial_suggestions')
    .select('*')
    .eq('id', suggestionId)
    .maybeSingle();
  if (error) throw error;
  if (!suggestion) {
    response.status(404).json({ success: false, error: 'Reel no encontrado.' });
    return;
  }
  const platform = String(request.body?.platform || 'instagram_reel').trim();
  if (!allowedReelSocialPlatforms.has(platform)) {
    response.status(400).json({ success: false, error: 'Canal de reels ausente.' });
    return;
  }
  const captionOverride = compactText(request.body?.caption).slice(0, 2200);
  const generationOptions = parseJsonObject(suggestion.generation_options);
  const reelSocial = parseJsonObject(generationOptions.reelSocial);
  if (captionOverride) generationOptions.reelCaption = captionOverride;
  let result: any = null;
  try {
    result = await publishGeneratedReelToPlatform({ ...suggestion, generation_options: generationOptions }, platform, captionOverride);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo publicar el reel.';
    reelSocial[platform] = {
      status: 'failed',
      publishedAt: new Date().toISOString(),
      providerUrl: '',
      providerId: '',
      assetUrl: suggestion.generated_reel_url || '',
      lastError: message,
    };
    generationOptions.reelSocial = reelSocial;
    const { data: failedUpdate } = await supabase
      .from('editorial_suggestions')
      .update({
        generation_options: generationOptions,
        generation_error: `${platform}: ${message}`,
        generation_finished_at: new Date().toISOString(),
      })
      .eq('id', suggestionId)
      .select('*')
      .maybeSingle();
    response.status(200).json({
      success: false,
      error: message,
      platform,
      suggestion: failedUpdate || suggestion,
    });
    return;
  }
  reelSocial[platform] = {
    status: 'published',
    publishedAt: new Date().toISOString(),
    providerUrl: result.providerUrl || '',
    providerId: result.providerId || '',
    assetUrl: result.assetUrl || '',
  };
  generationOptions.reelSocial = reelSocial;
  const previousGenerationError = compactText(suggestion.generation_error);
  const generationError = previousGenerationError.startsWith(`${platform}:`) ? null : suggestion.generation_error || null;
  const { data: updated, error: updateError } = await supabase
    .from('editorial_suggestions')
    .update({
      generated_reel_provider_url: platform === 'instagram_reel' ? result.providerUrl || suggestion.generated_reel_provider_url || null : suggestion.generated_reel_provider_url || null,
      generated_reel_provider_id: platform === 'instagram_reel' ? result.providerId || suggestion.generated_reel_provider_id || null : suggestion.generated_reel_provider_id || null,
      generation_options: generationOptions,
      generation_error: generationError,
      generation_finished_at: new Date().toISOString(),
    })
    .eq('id', suggestionId)
    .select('*')
    .maybeSingle();
  if (updateError) throw updateError;
  await syncArticleVideoQueueForGeneratedReel(updated || suggestion, platform, result);
  response.status(200).json({
    success: true,
    result,
    suggestion: updated || suggestion,
  });
}

function normalizeReelSocialPlatforms(value: unknown) {
  const requested = Array.isArray(value) ? value : [value];
  return Array.from(new Set(requested
    .map((item) => String(item || '').trim())
    .filter((platform) => allowedReelSocialPlatforms.has(platform))));
}

function normalizeFutureScheduleIso(value: unknown) {
  const date = new Date(String(value || ''));
  if (Number.isNaN(date.getTime())) return '';
  const minimum = Date.now() + 60 * 1000;
  return new Date(Math.max(date.getTime(), minimum)).toISOString();
}

async function handleScheduleReelSocial(request, response) {
  const user = await getPromotionKitUser(request);
  if (!user) {
    response.status(401).json({ success: false, error: 'Sin acceso para agendar reels.' });
    return;
  }
  const suggestionId = String(request.body?.suggestion_id || request.body?.suggestionId || '').trim();
  const platforms = normalizeReelSocialPlatforms(request.body?.platforms || request.body?.platform);
  const scheduledAt = normalizeFutureScheduleIso(request.body?.scheduledAt || request.body?.scheduled_at);
  if (!suggestionId || !platforms.length || !scheduledAt) {
    response.status(400).json({ success: false, error: 'Vídeo, canal o fecha ausente.' });
    return;
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) throw new Error('Supabase admin nao configurado.');
  const { data: suggestion, error } = await supabase
    .from('editorial_suggestions')
    .select('*')
    .eq('id', suggestionId)
    .maybeSingle();
  if (error) throw error;
  if (!suggestion) {
    response.status(404).json({ success: false, error: 'Reel no encontrado.' });
    return;
  }
  if (!compactText(suggestion.generated_reel_url)) {
    response.status(400).json({ success: false, error: 'Este reel todavía no tiene archivo público para agendar.' });
    return;
  }

  const generationOptions = parseJsonObject(suggestion.generation_options);
  const reelSocial = parseJsonObject(generationOptions.reelSocial);
  const captionOverride = compactText(request.body?.caption).slice(0, 2200);
  if (captionOverride) generationOptions.reelCaption = captionOverride;
  for (const platform of platforms) {
    reelSocial[platform] = {
      status: 'scheduled',
      scheduledAt,
      publishedAt: '',
      providerUrl: '',
      providerId: '',
      assetUrl: suggestion.generated_reel_url || '',
      lastError: '',
      caption: captionOverride || compactText(generationOptions.reelCaption),
      updatedAt: new Date().toISOString(),
    };
  }
  generationOptions.reelSocial = reelSocial;

  const { data: updated, error: updateError } = await supabase
    .from('editorial_suggestions')
    .update({
      generation_options: generationOptions,
      generation_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', suggestionId)
    .select('*')
    .maybeSingle();
  if (updateError) throw updateError;

  response.status(200).json({
    success: true,
    scheduledAt,
    platforms,
    suggestion: updated || suggestion,
  });
}

async function persistReelSocialState(supabase: ReturnType<typeof getSupabaseAdmin>, suggestionId: string, generationOptions: Record<string, any>, updates: Record<string, unknown> = {}) {
  if (!supabase) throw new Error('Supabase admin nao configurado.');
  const { data, error } = await supabase
    .from('editorial_suggestions')
    .update({
      generation_options: generationOptions,
      generation_finished_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...updates,
    })
    .eq('id', suggestionId)
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function processDueScheduledReelsSupabase(limit = 5) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { processed: 0, published: 0, failed: 0, results: [] as any[] };
  const { data: suggestions, error } = await supabase
    .from('editorial_suggestions')
    .select('*')
    .not('generated_reel_url', 'is', null)
    .order('updated_at', { ascending: true })
    .limit(200);
  if (error) throw error;

  const results: any[] = [];
  const now = Date.now();
  for (const suggestion of suggestions || []) {
    if (results.length >= limit) break;
    const generationOptions = parseJsonObject(suggestion.generation_options);
    const reelSocial = parseJsonObject(generationOptions.reelSocial);
    for (const platform of Object.keys(reelSocial)) {
      if (results.length >= limit) break;
      if (!allowedReelSocialPlatforms.has(platform)) continue;
      const current = parseJsonObject(reelSocial[platform]);
      if (current.status !== 'scheduled') continue;
      const scheduledAt = Date.parse(String(current.scheduledAt || ''));
      if (!Number.isFinite(scheduledAt) || scheduledAt > now) continue;

      const captionOverride = compactText(current.caption || generationOptions.reelCaption).slice(0, 2200);
      reelSocial[platform] = {
        ...current,
        status: 'publishing',
        assetUrl: suggestion.generated_reel_url || '',
        lastError: '',
        updatedAt: new Date().toISOString(),
      };
      generationOptions.reelSocial = reelSocial;
      await persistReelSocialState(supabase, String(suggestion.id), generationOptions);

      try {
        const result = await publishGeneratedReelToPlatform({ ...suggestion, generation_options: generationOptions }, platform, captionOverride);
        reelSocial[platform] = {
          status: 'published',
          scheduledAt: current.scheduledAt || '',
          publishedAt: new Date().toISOString(),
          providerUrl: result.providerUrl || '',
          providerId: result.providerId || '',
          assetUrl: result.assetUrl || suggestion.generated_reel_url || '',
          lastError: '',
          caption: captionOverride,
          updatedAt: new Date().toISOString(),
        };
        generationOptions.reelSocial = reelSocial;
        const providerUpdates = platform === 'instagram_reel'
          ? {
              generated_reel_provider_url: result.providerUrl || suggestion.generated_reel_provider_url || null,
              generated_reel_provider_id: result.providerId || suggestion.generated_reel_provider_id || null,
            }
          : {};
        await persistReelSocialState(supabase, String(suggestion.id), generationOptions, {
          generation_error: null,
          ...providerUpdates,
        });
        await syncArticleVideoQueueForGeneratedReel(suggestion, platform, result);
        results.push({ suggestionId: suggestion.id, platform, status: 'published', providerUrl: result.providerUrl || '', providerId: result.providerId || '' });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'No se pudo publicar el reel agendado.';
        reelSocial[platform] = {
          ...current,
          status: 'failed',
          publishedAt: new Date().toISOString(),
          providerUrl: '',
          providerId: '',
          assetUrl: suggestion.generated_reel_url || '',
          lastError: message,
          caption: captionOverride,
          updatedAt: new Date().toISOString(),
        };
        generationOptions.reelSocial = reelSocial;
        await persistReelSocialState(supabase, String(suggestion.id), generationOptions, {
          generation_error: `${platform}: ${message}`.slice(0, 1000),
        });
        results.push({ suggestionId: suggestion.id, platform, status: 'failed', error: message });
      }
    }
  }

  return {
    processed: results.length,
    published: results.filter((item) => item.status === 'published').length,
    failed: results.filter((item) => item.status === 'failed').length,
    results,
  };
}


function storageObjectFromUrl(value: unknown) {
  const raw = compactText(value);
  if (!raw) return null;
  try {
    const url = new URL(raw, siteUrl.replace(/\/+$/, '') || 'https://asnoticias.es');
    const supabasePublicMatch = url.pathname.match(/\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
    if (supabasePublicMatch) {
      return { bucket: decodeURIComponent(supabasePublicMatch[1]), path: decodeURIComponent(supabasePublicMatch[2]) };
    }
    const portalStorageMatch = url.pathname.match(/^\/storage\/([^/]+)\/(.+)$/);
    if (portalStorageMatch) {
      return { bucket: decodeURIComponent(portalStorageMatch[1]), path: decodeURIComponent(portalStorageMatch[2]) };
    }
  } catch {
    return null;
  }
  return null;
}

function normalizeUrlList(value: unknown) {
  return Array.isArray(value)
    ? value.map((item) => compactText(item)).filter(Boolean)
    : [];
}

function timestampMs(value: unknown) {
  const ms = new Date(String(value || '')).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function isPastStorageCleanupDelay(value: unknown) {
  const ms = timestampMs(value);
  return Boolean(ms && Date.now() - ms >= STORAGE_CLEANUP_DELAY_MS);
}

function suggestionIsTerminalForCleanup(suggestion: any) {
  const status = compactText(suggestion?.generation_status || suggestion?.status);
  return ['failed', 'archived', 'rejected', 'discarded'].includes(status)
    && isPastStorageCleanupDelay(suggestion?.generation_finished_at || suggestion?.updated_at || suggestion?.created_at);
}

function postIsReadyForStorageCleanup(post: any) {
  return Boolean(
    post
      && compactText(post.status) === 'published'
      && !post.deleted_at
      && isPastStorageCleanupDelay(post.published_at || post.updated_at || post.created_at),
  );
}

async function loadCleanupCandidateSuggestions(client: pg.PoolClient | null, limit: number) {
  if (!client) return [];
  const { rows } = await client.query(
    `
    select
      id,
      generated_reel_url,
      attachment_urls,
      generation_options,
      generation_finished_at,
      updated_at,
      created_at,
      generated_reel_provider_url,
      generated_reel_provider_id,
      status,
      generation_status,
      generated_post_id
    from public.editorial_suggestions
    where nullif(btrim(coalesce(generated_reel_url, '')), '') is not null
       or coalesce(cardinality(attachment_urls), 0) > 0
    order by coalesce(updated_at, created_at) asc
    limit $1
    `,
    [limit],
  );
  return rows;
}

async function loadGeneratedPostsForCleanup(client: pg.PoolClient | null, suggestions: any[]) {
  if (!client) return new Map<string, any>();
  const ids = Array.from(new Set(
    suggestions
      .map((suggestion) => compactText(suggestion.generated_post_id))
      .filter((id) => /^[0-9a-f-]{36}$/i.test(id)),
  ));
  if (!ids.length) return new Map<string, any>();
  const { rows } = await client.query(
    `
    select id, status, published_at, updated_at, created_at, deleted_at
    from public.posts
    where id = any($1::uuid[])
    `,
    [ids],
  );
  return new Map(rows.map((row) => [String(row.id), row]));
}

function hasPublishedReelSocialState(generationOptions: Record<string, any>, suggestion: any) {
  const reelSocial = parseJsonObject(generationOptions.reelSocial);
  const states = Object.values(reelSocial).map((value) => parseJsonObject(value));
  if (states.some((state) => compactText(state.status) === 'published' || compactText(state.providerUrl))) return true;
  return Boolean(compactText(suggestion?.generated_reel_provider_url) || compactText(suggestion?.generated_reel_provider_id));
}

function hasOpenReelSocialState(generationOptions: Record<string, any>) {
  const reelSocial = parseJsonObject(generationOptions.reelSocial);
  return Object.values(reelSocial).some((value) => {
    const status = compactText(parseJsonObject(value).status);
    return ['pending', 'scheduled', 'publishing'].includes(status);
  });
}

function storageUrlMatchesObject(value: unknown, objectPath: string) {
  const text = compactText(value);
  return Boolean(text && objectPath && text.includes(objectPath));
}

function removeGeneratedReelMetaReferences(meta: Record<string, any>, objectPath: string) {
  const nextMeta = { ...meta };
  let removed = false;
  for (const key of [
    'generatedReelUrl',
    'generatedReelTitle',
    'generatedReelCaption',
    'generatedReelUpdatedAt',
    'generatedReelSuggestionId',
  ]) {
    if (key in nextMeta) {
      delete nextMeta[key];
      removed = true;
    }
  }
  for (const key of ['reelUrl', 'publicVideoUrl']) {
    if (storageUrlMatchesObject(nextMeta[key], objectPath)) {
      delete nextMeta[key];
      removed = true;
    }
  }
  return { nextMeta, removed };
}

async function releaseGeneratedReelStorageReferences(
  client: pg.PoolClient | null,
  url: string,
  currentSuggestionId?: string,
) {
  if (!client) return { socialReferences: 0, postMetaReferences: 0 };
  const object = storageObjectFromUrl(url);
  if (!object) return { socialReferences: 0, postMetaReferences: 0 };
  const objectNeedle = `%${object.path.replace(/[%_]/g, '\\$&')}%`;
  const terminalSocial = await client.query(
    `
    update public.portal_social_publications
    set asset_url = null,
        updated_at = now()
    where coalesce(asset_url, '') ilike $1 escape '\\'
      and status::text in ('published', 'failed', 'cancelled', 'skipped')
    `,
    [objectNeedle],
  );

  const { rows } = await client.query(
    `
    select id, editorial_meta
    from public.posts
    where editorial_meta::text ilike $1 escape '\\'
    `,
    [objectNeedle],
  );
  let postMetaReferences = 0;
  for (const row of rows) {
    const meta = parseJsonObject(row.editorial_meta);
    const suggestionMatches = !currentSuggestionId
      || compactText(meta.generatedReelSuggestionId) === currentSuggestionId
      || storageUrlMatchesObject(meta.reelUrl, object.path)
      || storageUrlMatchesObject(meta.publicVideoUrl, object.path)
      || storageUrlMatchesObject(meta.generatedReelUrl, object.path);
    if (!suggestionMatches) continue;
    const generatedReelMatches = storageUrlMatchesObject(meta.generatedReelUrl, object.path)
      || storageUrlMatchesObject(meta.reelUrl, object.path)
      || storageUrlMatchesObject(meta.publicVideoUrl, object.path);
    if (!generatedReelMatches) continue;
    const { nextMeta, removed: removedMetaReference } = removeGeneratedReelMetaReferences(meta, object.path);
    if (!removedMetaReference) continue;
    await client.query(
      `
      update public.posts
      set editorial_meta = $2::jsonb,
          updated_at = now()
      where id = $1::uuid
      `,
      [row.id, JSON.stringify(nextMeta)],
    );
    postMetaReferences += 1;
  }

  return {
    socialReferences: terminalSocial.rowCount || 0,
    postMetaReferences,
  };
}

async function isStorageObjectReferenced(client: pg.PoolClient | null, objectPath: string, currentSuggestionId?: string) {
  if (!client || !objectPath) return true;
  const objectNeedle = `%${objectPath.replace(/[%_]/g, '\\$&')}%`;
  const params: unknown[] = [objectNeedle];
  let suggestionFilter = '';
  if (currentSuggestionId) {
    params.push(currentSuggestionId);
    suggestionFilter = `and id <> $${params.length}::uuid`;
  }
  const { rows } = await client.query(
    `
    select exists (
      select 1
      from public.posts
      where deleted_at is null
        and (
          coalesce(image_url, '') ilike $1 escape '\\'
          or coalesce(content::text, '') ilike $1 escape '\\'
          or coalesce(editorial_meta::text, '') ilike $1 escape '\\'
        )
    ) as in_posts,
    exists (
      select 1
      from public.portal_social_publications
      where coalesce(asset_url, '') ilike $1 escape '\\'
    ) as in_social_publications,
    exists (
      select 1
      from public.editorial_suggestions
      where (
          coalesce(generated_reel_url, '') ilike $1 escape '\\'
          or coalesce(attachment_urls::text, '') ilike $1 escape '\\'
          or coalesce(generation_options::text, '') ilike $1 escape '\\'
        )
        ${suggestionFilter}
    ) as in_other_suggestions
    `,
    params,
  );
  const row = rows[0] || {};
  return Boolean(row.in_posts || row.in_social_publications || row.in_other_suggestions);
}

async function releaseTerminalSocialAssetReferences(client: pg.PoolClient | null, objectPath: string) {
  if (!client || !objectPath) return 0;
  const objectNeedle = `%${objectPath.replace(/[%_]/g, '\\$&')}%`;
  const { rowCount } = await client.query(
    `
    update public.portal_social_publications
    set asset_url = null,
        updated_at = now()
    where coalesce(asset_url, '') ilike $1 escape '\\'
      and status::text = any($2::text[])
    `,
    [objectNeedle, STORAGE_TERMINAL_SOCIAL_STATUSES],
  );
  return rowCount || 0;
}

async function removeStorageObjectIfUnreferenced(supabase: ReturnType<typeof getSupabaseAdmin>, client: pg.PoolClient | null, url: string, currentSuggestionId?: string) {
  if (!supabase) return { removed: false, reason: 'supabase_admin_missing' };
  const object = storageObjectFromUrl(url);
  if (!object) return { removed: false, reason: 'not_storage_url' };
  if (!STORAGE_CLEANUP_TARGET_BUCKETS.has(object.bucket)) {
    return { removed: false, reason: 'bucket_not_cleanup_target', bucket: object.bucket, path: object.path };
  }
  const referenced = await isStorageObjectReferenced(client, object.path, currentSuggestionId);
  if (referenced) return { removed: false, reason: 'still_referenced', bucket: object.bucket, path: object.path };
  const { error } = await supabase.storage.from(object.bucket).remove([object.path]);
  if (error) return { removed: false, reason: error.message, bucket: object.bucket, path: object.path };
  return { removed: true, bucket: object.bucket, path: object.path };
}

async function listStorageObjectsRecursive(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  bucket: string,
  prefix = '',
  objects: any[] = [],
) {
  const { data, error } = await supabase.storage
    .from(bucket)
    .list(prefix, { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw error;

  for (const item of data || []) {
    const objectPath = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.id || item.metadata) {
      objects.push({
        bucket,
        path: objectPath,
        createdAt: item.created_at,
        updatedAt: item.updated_at,
        size: Number(item.metadata?.size || 0),
      });
    } else {
      await listStorageObjectsRecursive(supabase, bucket, objectPath, objects);
    }
  }

  return objects;
}

async function cleanupOrphanStorageObjects(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  client: pg.PoolClient | null,
  limit: number,
) {
  const removed: any[] = [];
  const skipped: any[] = [];
  const maxRemoved = Math.max(1, Math.min(limit, 100));

  for (const bucket of STORAGE_ORPHAN_CLEANUP_BUCKETS) {
    const objects = await listStorageObjectsRecursive(supabase, bucket);
    for (const object of objects) {
      if (removed.length >= maxRemoved) break;
      const ageDate = object.updatedAt || object.createdAt;
      if (!isPastStorageCleanupDelay(ageDate)) {
        skipped.push({ kind: 'orphan_storage', bucket, path: object.path, reason: 'too_new' });
        continue;
      }

      const releasedSocialReferences = await releaseTerminalSocialAssetReferences(client, object.path);
      const referenced = await isStorageObjectReferenced(client, object.path);
      if (referenced) {
        skipped.push({
          kind: 'orphan_storage',
          bucket,
          path: object.path,
          releasedSocialReferences,
          reason: 'still_referenced',
        });
        continue;
      }

      const { error } = await supabase.storage.from(bucket).remove([object.path]);
      if (error) {
        skipped.push({ kind: 'orphan_storage', bucket, path: object.path, releasedSocialReferences, reason: error.message });
        continue;
      }
      removed.push({ kind: 'orphan_storage', bucket, path: object.path, releasedSocialReferences, size: object.size });
    }
  }

  return { removed, skipped };
}

async function cleanupPublishedEditorialAssets(limit = 25) {
  const supabase = getSupabaseAdmin();
  if (!supabase) throw new Error('Supabase admin nao configurado.');
  const client = pool ? await pool.connect() : null;
  const removed: any[] = [];
  const skipped: any[] = [];
  const updatedSuggestions: string[] = [];
  let candidates: any[] = [];
  try {
    candidates = await loadCleanupCandidateSuggestions(client, limit);
    const generatedPostsById = await loadGeneratedPostsForCleanup(client, candidates);

    for (const suggestion of candidates) {
      const generationOptions = parseJsonObject(suggestion.generation_options);
      const cleanup = parseJsonObject(generationOptions.storageCleanup);
      const generatedPost = generatedPostsById.get(compactText(suggestion.generated_post_id));
      const generatedPostReady = postIsReadyForStorageCleanup(generatedPost);
      const openReelState = hasOpenReelSocialState(generationOptions);
      const suggestionReady = isPastStorageCleanupDelay(suggestion.generation_finished_at || suggestion.updated_at || suggestion.created_at);
      const shouldCleanPublishedReel = compactText(suggestion.generated_reel_url)
        && (hasPublishedReelSocialState(generationOptions, suggestion) || generatedPostReady)
        && !openReelState
        && suggestionReady
        && !cleanup.generatedReelCleanedAt;
      const shouldCleanUnusedAttachments = normalizeUrlList(suggestion.attachment_urls).length > 0
        && !openReelState
        && (
          shouldCleanPublishedReel
          || suggestionIsTerminalForCleanup(suggestion)
          || generatedPostReady
        );

      if (!shouldCleanPublishedReel && !shouldCleanUnusedAttachments) continue;

      const cleanedUrls: string[] = [];
      if (shouldCleanPublishedReel) {
        const reelUrl = compactText(suggestion.generated_reel_url);
        const releasedReferences = await releaseGeneratedReelStorageReferences(client, reelUrl, String(suggestion.id));
        const result = await removeStorageObjectIfUnreferenced(supabase, client, reelUrl, String(suggestion.id));
        if (result.removed) {
          removed.push({ suggestionId: suggestion.id, kind: 'generated_reel', releasedReferences, ...result });
          cleanedUrls.push(reelUrl);
          generationOptions.storageCleanup = {
            ...cleanup,
            generatedReelUrl: reelUrl,
            generatedReelCleanedAt: new Date().toISOString(),
          };
        } else {
          skipped.push({ suggestionId: suggestion.id, kind: 'generated_reel', url: reelUrl, releasedReferences, ...result });
        }
      }

      const attachmentUrls = normalizeUrlList(suggestion.attachment_urls);
      const remainingAttachments: string[] = [];
      for (const attachmentUrl of shouldCleanUnusedAttachments ? attachmentUrls : []) {
        if (cleanedUrls.includes(attachmentUrl)) continue;
        const result = await removeStorageObjectIfUnreferenced(supabase, client, attachmentUrl, String(suggestion.id));
        if (result.removed) {
          removed.push({ suggestionId: suggestion.id, kind: 'attachment', ...result });
          cleanedUrls.push(attachmentUrl);
        } else {
          remainingAttachments.push(attachmentUrl);
          skipped.push({ suggestionId: suggestion.id, kind: 'attachment', url: attachmentUrl, ...result });
        }
      }

      if (cleanedUrls.length) {
        const previousCleaned = Array.isArray(cleanup.cleanedAttachmentUrls) ? cleanup.cleanedAttachmentUrls : [];
        generationOptions.storageCleanup = {
          ...parseJsonObject(generationOptions.storageCleanup),
          cleanedAttachmentUrls: Array.from(new Set([...previousCleaned, ...cleanedUrls])),
          updatedAt: new Date().toISOString(),
        };
        const updatePayload: Record<string, unknown> = {
          generation_options: generationOptions,
          updated_at: new Date().toISOString(),
        };
        if (shouldCleanPublishedReel && cleanedUrls.includes(compactText(suggestion.generated_reel_url))) {
          updatePayload.generated_reel_url = null;
        }
        if (shouldCleanUnusedAttachments) updatePayload.attachment_urls = remainingAttachments;
        const { error: updateError } = await supabase
          .from('editorial_suggestions')
          .update(updatePayload)
          .eq('id', suggestion.id);
        if (updateError) throw updateError;
        updatedSuggestions.push(String(suggestion.id));
      }
    }
    const orphanCleanup = await cleanupOrphanStorageObjects(supabase, client, limit);
    removed.push(...orphanCleanup.removed);
    skipped.push(...orphanCleanup.skipped);
  } finally {
    client?.release();
  }

  return {
    scanned: candidates.length,
    removed: removed.length,
    skipped: skipped.length,
    updatedSuggestions: updatedSuggestions.length,
    removedItems: removed.slice(0, 50),
    skippedItems: skipped.slice(0, 50),
  };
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

  const storyImageUrl = await uploadInstagramCreative(item.post, 'instagram_story');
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
  assertSocialPostTextIsRenderable(post);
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

async function claimDueItemsSupabase(limit: number, postId?: string, platform?: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) throw new Error('Supabase admin nao configurado.');

  await supabase
    .from('portal_social_publications')
    .update({
      status: 'failed',
      next_attempt_at: new Date().toISOString(),
      last_error: 'Execucao anterior ficou presa em publishing.',
      updated_at: new Date().toISOString(),
    })
    .eq('status', 'publishing')
    .lt('updated_at', new Date(Date.now() - 20 * 60 * 1000).toISOString());

  let query = supabase
    .from('portal_social_publications')
    .select('*, post:posts!inner(*)')
    .in('status', ['pending', 'failed'])
    .lte('next_attempt_at', new Date().toISOString())
    .lt('attempts', 4)
    .eq('post.status', 'published')
    .is('post.deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(limit);

  if (postId) query = query.eq('post_id', postId);
  if (platform) query = query.eq('platform', platform);

  const { data, error } = await query;
  if (error) throw error;

  const claimed: any[] = [];
  for (const item of data || []) {
    const attempts = Number(item.attempts || 0) + 1;
    const { data: updated, error: updateError } = await supabase
      .from('portal_social_publications')
      .update({
        status: 'publishing',
        attempts,
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', item.id)
      .in('status', ['pending', 'failed'])
      .select('*, post:posts!inner(*)')
      .single();
    if (!updateError && updated) claimed.push(updated);
  }

  return claimed;
}

async function enqueueManualSocialPublication(postId: string, platform: string, options: { force?: boolean } = {}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) throw new Error('Supabase admin nao configurado.');
  if (!allowedManualSocialPlatforms.has(platform)) throw new Error('Canal social no válido.');

  const { data: post, error: postError } = await supabase
    .from('posts')
    .select('id,status,deleted_at,is_featured')
    .eq('id', postId)
    .maybeSingle();
  if (postError) throw postError;
  if (!post || post.deleted_at || post.status !== 'published') throw new Error('Post publicado no encontrado.');
  if (['instagram_feed', 'facebook', 'linkedin'].includes(platform) && !post.is_featured) {
    throw new Error('Instagram Feed, Facebook Feed y LinkedIn solo están disponibles para noticias destacadas.');
  }

  const { data: existing, error: existingError } = await supabase
    .from('portal_social_publications')
    .select('id,platform,status,published_at,provider_id,provider_url,asset_url,updated_at')
    .eq('post_id', postId)
    .eq('platform', platform)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing?.status === 'publishing' || (!options.force && existing?.status === 'published')) {
    return { item: existing, status: existing.status, alreadyHandled: true };
  }

  const payload = {
    post_id: postId,
    platform,
    status: 'pending',
    attempts: 0,
    provider_id: null,
    provider_url: null,
    asset_url: null,
    published_at: null,
    last_error: null,
    next_attempt_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    const { data, error } = await supabase
      .from('portal_social_publications')
      .update(payload)
      .eq('id', existing.id)
      .select('id,platform,status,published_at,provider_id,provider_url,asset_url,updated_at')
      .maybeSingle();
    if (error) throw error;
    return { item: data, status: data?.status || 'pending', alreadyHandled: false };
  }

  const { data, error } = await supabase
    .from('portal_social_publications')
    .insert(payload)
    .select('id,platform,status,published_at,provider_id,provider_url,asset_url,updated_at')
    .maybeSingle();
  if (error) throw error;
  return { item: data, status: data?.status || 'pending', alreadyHandled: false };
}

async function markPublishedSupabase(item: any, result: any) {
  const supabase = getSupabaseAdmin();
  if (!supabase) throw new Error('Supabase admin nao configurado.');
  const { error } = await supabase
    .from('portal_social_publications')
    .update({
      status: 'published',
      provider_id: result.providerId || null,
      provider_url: result.providerUrl || null,
      asset_url: result.assetUrl || null,
      last_error: null,
      published_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', item.id);
  if (error) throw error;
}

async function syncGeneratedReelStateFromArticleVideo(item: any, result: any) {
  const platform = compactText(item?.platform);
  if (!articleReelQueueSyncPlatforms.has(platform)) return;
  const postId = compactText(item?.post_id || item?.post?.id);
  const postVideoUrl = compactText(getPostVideoUrl(item?.post));
  const assetUrl = compactText(result?.assetUrl);
  if (!postId || !postVideoUrl || assetUrl !== postVideoUrl) return;

  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  const { data: suggestions, error } = await supabase
    .from('editorial_suggestions')
    .select('id,generation_options,generated_reel_url,generated_reel_provider_url,generated_reel_provider_id')
    .eq('generated_post_id', postId)
    .not('generated_reel_url', 'is', null)
    .limit(10);
  if (error) {
    console.warn('sync generated reel state lookup failed', { postId, platform, error: error.message });
    return;
  }

  for (const suggestion of suggestions || []) {
    const suggestionReelUrl = compactText(suggestion.generated_reel_url);
    if (suggestionReelUrl && suggestionReelUrl !== postVideoUrl) continue;
    const generationOptions = parseJsonObject(suggestion.generation_options);
    const reelSocial = parseJsonObject(generationOptions.reelSocial);
    const previous = parseJsonObject(reelSocial[platform]);
    const now = new Date().toISOString();
    reelSocial[platform] = {
      ...previous,
      status: 'published',
      publishedAt: now,
      providerUrl: compactText(result?.providerUrl),
      providerId: compactText(result?.providerId),
      assetUrl: assetUrl || postVideoUrl,
      lastError: '',
      updatedAt: now,
    };
    generationOptions.reelSocial = reelSocial;
    const { error: updateError } = await supabase
      .from('editorial_suggestions')
      .update({
        generation_options: generationOptions,
        generation_error: null,
        generation_finished_at: now,
        updated_at: now,
      })
      .eq('id', suggestion.id);
    if (updateError) {
      console.warn('sync generated reel state failed', { suggestionId: suggestion.id, platform, error: updateError.message });
    }
  }
}

async function markFailedSupabase(item: any, error: unknown) {
  const supabase = getSupabaseAdmin();
  if (!supabase) throw new Error('Supabase admin nao configurado.');
  const message = error instanceof Error ? error.message : String(error || 'Falha desconhecida');
  const permanent = error instanceof PermanentSocialPublishError;
  const nextStatus = permanent || Number(item.attempts || 0) >= Number(item.max_attempts || 4)
    ? 'skipped'
    : 'failed';
  const delayMinutes = Math.min(60, Math.max(3, 2 ** Math.max(1, Number(item.attempts || 1))));
  const { error: updateError } = await supabase
    .from('portal_social_publications')
    .update({
      status: nextStatus,
      last_error: message.slice(0, 1000),
      next_attempt_at: nextStatus === 'failed'
        ? new Date(Date.now() + delayMinutes * 60 * 1000).toISOString()
        : item.next_attempt_at,
      updated_at: new Date().toISOString(),
    })
    .eq('id', item.id);
  if (updateError) throw updateError;
  return { status: nextStatus, error: message };
}

async function publishDueScheduledPostsSupabase() {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { published: 0, notified: 0, failedNotifications: 0, postIds: [] as string[] };

  const { data: publishedPosts, error } = await supabase.rpc('publish_due_scheduled_posts');
  if (error) throw error;

  const postIds = (publishedPosts || [])
    .map((item: { id?: string } | string) => typeof item === 'string' ? item : item.id)
    .filter(Boolean) as string[];
  const failedNotifications: string[] = [];
  const notified: string[] = [];

  for (const postId of postIds) {
    try {
      const response = await fetch(`${supabaseUrl}/functions/v1/notify-new-post`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${supabaseServiceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ post_id: postId }),
      });
      if (response.ok) notified.push(postId);
      else failedNotifications.push(postId);
    } catch {
      failedNotifications.push(postId);
    }
  }

  return {
    published: postIds.length,
    notified: notified.length,
    failedNotifications: failedNotifications.length,
    postIds,
  };
}

async function processItem(client: pg.PoolClient, claimedItem: any) {
  const item = await loadPublishContext(client, claimedItem);
  if (!item.post) throw new PermanentSocialPublishError('Post publicado nao encontrado.');

  if (item.platform === 'instagram_story') {
    const result = await publishInstagramStoryWithLinkFallback(item);
    await markPublished(client, item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, assetUrl: result.assetUrl };
  }
  if (item.platform === 'instagram_feed') {
    const result = await publishInstagramExternal(item, 'instagram_feed');
    await markPublished(client, item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, assetUrl: result.assetUrl };
  }
  if (item.platform === 'whatsapp_channel') {
    const result = await publishWhatsAppChannel(item);
    await markPublished(client, item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, assetUrl: result.assetUrl };
  }
  if (item.platform === 'x_twitter') {
    const result = await publishXTwitterArticle(item);
    await markPublished(client, item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl, assetUrl: result.assetUrl };
  }
  if (item.platform === 'youtube_video') {
    const result = await publishYouTubeVideo(item);
    await markPublished(client, item, result);
    await syncGeneratedReelStateFromArticleVideo(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl };
  }
  if (item.platform === 'tiktok_video') {
    const result = await publishTikTokVideo(item);
    await markPublished(client, item, result);
    await syncGeneratedReelStateFromArticleVideo(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl };
  }
  if (item.platform === 'linkedin') {
    const result = await publishLinkedInExternal(item);
    await markPublished(client, item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl };
  }
  if (item.platform === 'threads') {
    const result = await publishThreadsExternal(item);
    await markPublished(client, item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl };
  }
  if (item.platform === 'facebook') {
    const result = await publishFacebookExternal(item);
    await markPublished(client, item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl, assetUrl: result.assetUrl };
  }

  throw new PermanentSocialPublishError(`Plataforma social desconhecida: ${item.platform}`);
}

async function processItemSupabase(item: any) {
  if (!item.post) throw new PermanentSocialPublishError('Post publicado nao encontrado.');

  if (item.platform === 'instagram_story') {
    const result = await publishInstagramStoryWithLinkFallback(item);
    await markPublishedSupabase(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, assetUrl: result.assetUrl };
  }
  if (item.platform === 'instagram_feed') {
    const result = await publishInstagramExternal(item, 'instagram_feed');
    await markPublishedSupabase(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, assetUrl: result.assetUrl };
  }
  if (item.platform === 'whatsapp_channel') {
    const result = await publishWhatsAppChannel(item);
    await markPublishedSupabase(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, assetUrl: result.assetUrl };
  }
  if (item.platform === 'x_twitter') {
    const result = await publishXTwitterArticle(item);
    await markPublishedSupabase(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl, assetUrl: result.assetUrl };
  }
  if (item.platform === 'youtube_video') {
    const result = await publishYouTubeVideo(item);
    await markPublishedSupabase(item, result);
    await syncGeneratedReelStateFromArticleVideo(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl };
  }
  if (item.platform === 'tiktok_video') {
    const result = await publishTikTokVideo(item);
    await markPublishedSupabase(item, result);
    await syncGeneratedReelStateFromArticleVideo(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl };
  }
  if (item.platform === 'linkedin') {
    const result = await publishLinkedInExternal(item);
    await markPublishedSupabase(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl };
  }
  if (item.platform === 'threads') {
    const result = await publishThreadsExternal(item);
    await markPublishedSupabase(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl };
  }
  if (item.platform === 'facebook') {
    const result = await publishFacebookExternal(item);
    await markPublishedSupabase(item, result);
    return { id: item.id, platform: item.platform, status: 'published', providerId: result.providerId, providerUrl: result.providerUrl, assetUrl: result.assetUrl };
  }

  throw new PermanentSocialPublishError(`Plataforma social desconhecida: ${item.platform}`);
}

function processItemSupabaseWithManualTimeout(item: any) {
  if (item.platform !== 'x_twitter') return processItemSupabase(item);
  return withTimeout(
    processItemSupabase(item),
    xTwitterPublishTimeoutMs,
    'X/Twitter no respondió a tiempo.',
  );
}

async function processDueSocialQueue(limit: number, postId?: string, platform?: string) {
  const claimed = await claimDueItemsSupabase(limit, postId, platform);
  const results: any[] = [];
  for (const item of claimed) {
    try {
      results.push(await processItemSupabaseWithManualTimeout(item));
    } catch (error) {
      const failed = await markFailedSupabase(item, error);
      results.push({ id: item.id, platform: item.platform, ...failed });
    }
  }
  return results;
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (request.method !== 'POST' && request.method !== 'GET') {
    response.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    response.status(503).json({ success: false, error: 'Configuracao social ausente.' });
    return;
  }
  if (request.method === 'GET' && String(request.query?.action || '') === 'promotion-kit') {
    await handlePromotionKit(request, response);
    return;
  }
  if (request.method === 'GET' && String(request.query?.action || '') === 'social-status') {
    await handleSocialStatus(request, response);
    return;
  }

  const limit = parseLimit(request.query?.limit);
  const body = request.method === 'POST' ? (request.body || {}) : {};
  const postId = String(body.post_id || body.postId || request.query?.post_id || '').trim();
  const action = String(body.action || request.query?.action || '').trim();

  try {
    if (action === 'republish') {
      const user = await getPromotionKitUser(request);
      if (!user) {
        response.status(401).json({ success: false, error: 'Sin acceso para republicar contenido.' });
        return;
      }
      const platform = String(body.platform || '').trim();
      if (!postId || !allowedManualSocialPlatforms.has(platform)) {
        response.status(400).json({ success: false, error: 'Post o canal ausente.' });
        return;
      }
      const enqueued = await enqueueManualSocialPublication(postId, platform, { force: true });
      if (enqueued.alreadyHandled) {
        response.status(200).json({
          success: true,
          processed: 0,
          results: [{
            id: enqueued.item?.id || null,
            platform,
            status: enqueued.status,
            alreadyHandled: true,
          }],
        });
        return;
      }
      const results = await processDueSocialQueue(1, postId, platform);
      response.status(200).json({ success: true, processed: results.length, results });
      return;
    }
    if (action === 'enqueue-republish') {
      const user = await getPromotionKitUser(request);
      if (!user) {
        response.status(401).json({ success: false, error: 'Sin acceso para publicar contenido.' });
        return;
      }
      const requestedPlatforms = Array.isArray(body.platforms)
        ? body.platforms
        : [body.platform];
      const platforms: string[] = Array.from(new Set(requestedPlatforms.map((item) => String(item || '').trim()).filter(Boolean)));
      if (!postId || !platforms.length || platforms.some((platform) => !allowedManualSocialPlatforms.has(platform))) {
        response.status(400).json({ success: false, error: 'Post o canal ausente.' });
        return;
      }
      const results = [];
      const force = body.force === true || body.force === 'true';
      for (const platform of platforms) {
        const enqueued = await enqueueManualSocialPublication(postId, platform, { force });
        results.push({
          id: enqueued.item?.id || null,
          platform,
          status: enqueued.status,
          alreadyHandled: enqueued.alreadyHandled,
        });
      }
      const processNow = body.processNow !== false && body.process_now !== false;
      const processed = processNow
        ? await processDueSocialQueue(Math.max(1, Math.min(platforms.length, 10)), postId)
        : [];
      response.status(processNow ? 200 : 202).json({ success: true, enqueued: results.length, processed: processed.length, results, processedResults: processed });
      return;
    }
    if (action === 'republish-reel') {
      await handleRepublishReel(request, response);
      return;
    }
    if (action === 'schedule-reel-social') {
      await handleScheduleReelSocial(request, response);
      return;
    }
    if (!(await isAuthorized(request))) {
      response.status(401).json({ success: false, error: 'Nao autorizado.' });
      return;
    }
    if (action === 'publish-due-scheduled') {
      const scheduled = await publishDueScheduledPostsSupabase();
      const scheduledReels = await processDueScheduledReelsSupabase(limit);
      response.status(200).json({
        success: true,
        scheduled,
        scheduledReels,
        processed: 0,
        results: [],
      });
      return;
    }
    if (action === 'cleanup-published-video-assets' || action === 'cleanup-published-assets' || action === 'cleanup-published-editorial-assets') {
      const cleanup = await cleanupPublishedEditorialAssets(parseCleanupLimit(body.limit || request.query?.limit));
      response.status(200).json({ success: true, cleanup });
      return;
    }

    const scheduled = postId
      ? { published: 0, notified: 0, failedNotifications: 0, postIds: [] as string[] }
      : await publishDueScheduledPostsSupabase();
    const scheduledReels = postId
      ? { processed: 0, published: 0, failed: 0, results: [] as any[] }
      : await processDueScheduledReelsSupabase(limit);
    const results = await processDueSocialQueue(limit, postId || undefined);
    response.status(200).json({
      success: true,
      scheduled,
      scheduledReels,
      processed: results.length,
      results,
    });
  } catch (error) {
    console.error('portal-social-publish error', error);
    const message = error instanceof Error && error.message
      ? error.message
      : 'Falha ao publicar nas redes sociais.';
    response.status(500).json({ success: false, error: message });
  }
}
