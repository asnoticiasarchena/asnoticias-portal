import crypto from 'node:crypto';
import pg from 'pg';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../_database.js';
import { readEnv } from '../_env.js';
import { sendPaymentConfirmationEmail } from '../_advertising-emails.js';
import {
  ADVERTISING_BLOCKED_CATEGORIES,
  ADVERTISING_CATEGORIES,
  ADVERTISING_TERRITORIES,
  normalizeAdvertisingSlug,
} from '../_advertising.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const siteUrl = (readEnv('SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');
const stripeKey = readEnv('ASNOTICIAS_STRIPE_SECRET_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_RESTRICTED_KEY');
const sendgridKey = readEnv('SENDGRID_API_KEY');
const sendgridFromEmail = readEnv('SENDGRID_FROM_EMAIL') || 'noreply@asnoticias.es';
const sendgridFromName = readEnv('SENDGRID_FROM_NAME') || 'AS Noticias';

type AdvertisingProductType = 'contextual' | 'fixed';
type AdvertisingProductMode = AdvertisingProductType | 'bundle';
type PremiumPlacement = 'home' | 'article';

const premiumPlacementOptions: Array<{ value: PremiumPlacement; label: string; priceCents: number }> = [
  { value: 'home', label: 'Home', priceCents: 14900 },
  { value: 'article', label: 'Lectura', priceCents: 12900 },
];
const durationDiscounts = new Map<number, number>([
  [7, 0],
  [30, 0],
  [90, 8],
  [180, 15],
  [365, 25],
]);
const adminAccessErrorMessage = 'No se pudieron cargar las campañas.';
const DAY_MS = 24 * 60 * 60 * 1000;
const BRAND_VISIBLE_MAX_LENGTH = 24;
const SPONSOR_PHRASE_MAX_LENGTH = 36;

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 10000,
      allowExitOnIdle: true,
    })
  : null;

type CurrentUser = {
  id: string;
  authUserId: string;
  email: string;
  role: string;
  isServiceRole?: boolean;
};

function single(value: unknown, limit = 1000) {
  return String(Array.isArray(value) ? value[0] : value || '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function bool(value: unknown) {
  return value === true || value === 'true' || value === '1' || value === 1;
}

function isComplimentaryCampaign(metadata: unknown) {
  return bool(recordFromJson(metadata).complimentary);
}

function multiline(value: unknown, limit = 40000) {
  return String(value || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().slice(0, limit);
}

function campaignCodeFromId(id: unknown) {
  const compact = String(id || '').replace(/[^a-f0-9]/gi, '').toUpperCase();
  return `AD-${compact.slice(0, 8) || crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function displayContractVersion(value: unknown) {
  const raw = single(value, 120);
  if (/^asnoticias-publicidad-v\d+$/i.test(raw)) {
    return 'Condiciones publicitarias AS Noticias - septiembre 2026';
  }
  return raw || 'Condiciones publicitarias AS Noticias';
}

function asArray(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => single(item, 80)).filter(Boolean);
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((item) => single(item, 80)).filter(Boolean);
    } catch {
      return value.split(',').map((item) => single(item, 80)).filter(Boolean);
    }
  }
  return [];
}

function uniqueAllowedCategories(value: unknown) {
  const allowed = new Set(ADVERTISING_CATEGORIES.map((item) => item.slug));
  return Array.from(new Set(asArray(value).map(normalizeAdvertisingSlug).filter((item) => allowed.has(item))));
}

function uniqueAllowedTerritories(value: unknown) {
  const allowed = new Map(ADVERTISING_TERRITORIES.map((item) => [normalizeAdvertisingSlug(item), item]));
  return Array.from(new Set(asArray(value).map((item) => allowed.get(normalizeAdvertisingSlug(item))).filter(Boolean))) as string[];
}

function uniqueAllowedPremiumPlacements(value: unknown) {
  const allowed = new Set(premiumPlacementOptions.map((item) => item.value));
  return Array.from(new Set(asArray(value).map((item) => normalizeAdvertisingSlug(item)).filter((item) => allowed.has(item as PremiumPlacement)))) as PremiumPlacement[];
}

function normalizeProductTypes(value: unknown, fallback?: unknown): AdvertisingProductType[] {
  const fromArray = asArray(value)
    .map(normalizeAdvertisingSlug)
    .flatMap((item) => item === 'bundle' ? ['contextual', 'fixed'] : [item])
    .filter((item) => item === 'contextual' || item === 'fixed') as AdvertisingProductType[];
  if (fromArray.length) return Array.from(new Set(fromArray));
  const single = normalizeAdvertisingSlug(value);
  if (single === 'bundle') return ['contextual', 'fixed'];
  if (single === 'fixed') return ['fixed'];
  if (single === 'contextual') return ['contextual'];
  if (fallback !== undefined) return normalizeProductTypes(fallback);
  return ['contextual'];
}

function productMode(productTypes: AdvertisingProductType[]): AdvertisingProductMode {
  const unique = Array.from(new Set(productTypes));
  if (unique.includes('contextual') && unique.includes('fixed')) return 'bundle';
  return unique.includes('fixed') ? 'fixed' : 'contextual';
}

function durationDiscountPct(days: number) {
  if (days >= 365) return durationDiscounts.get(365) || 25;
  if (days >= 180) return durationDiscounts.get(180) || 15;
  if (days >= 90) return durationDiscounts.get(90) || 8;
  return 0;
}

function durationMultiplier(days: number) {
  const discountPct = durationDiscountPct(days);
  const periodFactor = Math.max(7 / 30, days / 30);
  return periodFactor * (1 - discountPct / 100);
}

function calculatePriceCents(
  categories: string[],
  territories: string[],
  days: number,
  productTypes: AdvertisingProductType[] = ['contextual'],
  premiumPlacements: PremiumPlacement[] = [],
) {
  let monthlyTotal = 0;
  if (productTypes.includes('fixed')) {
    const selected = premiumPlacementOptions.filter((item) => premiumPlacements.includes(item.value));
    const base = selected.reduce((total, item) => total + item.priceCents, 0);
    const comboDiscount = premiumPlacements.length > 1 ? 3900 : 0;
    monthlyTotal += Math.max(9900, base - comboDiscount);
  }
  if (productTypes.includes('contextual')) {
    const categoryUnits = Math.max(1, categories.length);
    const territoryUnits = Math.max(1, territories.length);
    const base = 8900;
    const categoryExtra = Math.max(0, categoryUnits - 1) * 3200;
    const territoryExtra = Math.max(0, territoryUnits - 1) * 3900;
    const comboPremium = categoryUnits > 0 && territoryUnits > 0 ? 2100 : 0;
    monthlyTotal += base + categoryExtra + territoryExtra + comboPremium;
  }
  return Math.round(monthlyTotal * durationMultiplier(days));
}

function intValue(value: unknown) {
  const number = Number(value || 0);
  return Number.isFinite(number) ? number : 0;
}

async function loadAudienceBenchmarks(client: pg.PoolClient) {
  try {
    const [overview, categories, territories] = await Promise.all([
      client.query(`
        with visible_posts as (
          select post.id, post.slug
          from public.posts post
          where post.status = 'published'
            and post.deleted_at is null
            and (post.published_at is null or post.published_at <= now())
        )
        select
          count(distinct visible_posts.id)::integer as posts,
          coalesce(sum(view_daily.view_count), 0)::bigint as views
        from visible_posts
        left join public.post_view_daily view_daily
          on (view_daily.post_id = visible_posts.id or view_daily.post_slug = visible_posts.slug)
         and view_daily.viewed_on >= ((now() at time zone 'Europe/Madrid')::date - 29)
      `),
      client.query(`
        with visible_posts as (
          select post.id, post.slug, post.category::text as category
          from public.posts post
          where post.status = 'published'
            and post.deleted_at is null
            and (post.published_at is null or post.published_at <= now())
        )
        select
          visible_posts.category as key,
          visible_posts.category as label,
          count(distinct visible_posts.id)::integer as posts,
          coalesce(sum(view_daily.view_count), 0)::bigint as views
        from visible_posts
        left join public.post_view_daily view_daily
          on (view_daily.post_id = visible_posts.id or view_daily.post_slug = visible_posts.slug)
         and view_daily.viewed_on >= ((now() at time zone 'Europe/Madrid')::date - 29)
        group by visible_posts.category
        order by views desc, posts desc, visible_posts.category asc
      `),
      client.query(`
        with visible_posts as (
          select
            post.id,
            post.slug,
            nullif(trim(coalesce(post.editorial_meta->>'territory', post.editorial_meta->>'region', post.editorial_meta->>'municipality', '')), '') as territory
          from public.posts post
          where post.status = 'published'
            and post.deleted_at is null
            and (post.published_at is null or post.published_at <= now())
        )
        select
          visible_posts.territory as key,
          visible_posts.territory as label,
          count(distinct visible_posts.id)::integer as posts,
          coalesce(sum(view_daily.view_count), 0)::bigint as views
        from visible_posts
        left join public.post_view_daily view_daily
          on (view_daily.post_id = visible_posts.id or view_daily.post_slug = visible_posts.slug)
         and view_daily.viewed_on >= ((now() at time zone 'Europe/Madrid')::date - 29)
        where visible_posts.territory is not null
        group by visible_posts.territory
        order by views desc, posts desc, visible_posts.territory asc
      `),
    ]);

    return {
      windowDays: 30,
      totalPosts: intValue(overview.rows[0]?.posts),
      totalViews: intValue(overview.rows[0]?.views),
      categories: categories.rows.map((row) => ({
        key: single(row.key, 80),
        label: single(row.label, 120),
        posts: intValue(row.posts),
        views: intValue(row.views),
      })),
      territories: territories.rows.map((row) => ({
        key: single(row.key, 120),
        label: single(row.label, 120),
        posts: intValue(row.posts),
        views: intValue(row.views),
      })),
    };
  } catch (error) {
    console.error('advertising audience benchmarks error', error);
    return {
      windowDays: 30,
      totalPosts: 0,
      totalViews: 0,
      categories: [],
      territories: [],
    };
  }
}

function json(response, status: number, body: Record<string, unknown>) {
  response.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, max-age=0');
  response.json(body);
}

async function ensureContractAcceptancesTable(client: pg.PoolClient) {
  await client.query(`
    create table if not exists public.advertising_contract_acceptances (
      id uuid primary key default gen_random_uuid(),
      campaign_id uuid references public.advertising_campaigns(id) on delete cascade,
      sponsor_id uuid references public.advertising_sponsors(id) on delete cascade,
      owner_user_id uuid references auth.users(id) on delete set null,
      contract_version text not null,
      contract_hash text not null,
      contract_text text not null,
      legal_name text not null,
      trade_name text,
      tax_id text not null,
      email text not null,
      phone text,
      billing_address text,
      city text,
      province text,
      postal_code text,
      country text,
      buyer_type text,
      price_cents integer not null default 0,
      currency text not null default 'eur',
      accepted_at timestamptz not null default now(),
      accepted_ip text,
      accepted_user_agent text,
      locale text,
      metadata jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    )
  `);
  await client.query('create index if not exists advertising_contract_acceptances_campaign_idx on public.advertising_contract_acceptances(campaign_id, accepted_at desc)');
  await client.query('create index if not exists advertising_contract_acceptances_owner_idx on public.advertising_contract_acceptances(owner_user_id, accepted_at desc)');
}

function bearerToken(request) {
  const header = single(request.headers?.authorization || request.headers?.Authorization, 3000);
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

function requestIp(request) {
  const forwarded = single(request.headers?.['x-forwarded-for'] || request.headers?.['X-Forwarded-For'], 400);
  return (forwarded.split(',')[0] || single(request.headers?.['x-real-ip'] || request.headers?.['X-Real-IP'], 120)).trim();
}

function requestUserAgent(request) {
  return single(request.headers?.['user-agent'] || request.headers?.['User-Agent'], 800);
}

function sha256Hex(value: string) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function escapeHtml(value: unknown) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isAdminRole(role: string) {
  return ['admin', 'administrator', 'owner', 'super_admin'].includes(String(role || '').toLowerCase());
}

function firstAdminRole(...roles: unknown[]) {
  return roles.map((role) => String(role || '').toLowerCase()).find(isAdminRole) || '';
}

async function currentUserRole(request): Promise<CurrentUser | null> {
  const token = bearerToken(request);
  if (!token || !supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) return null;
  if (token === supabaseServiceRoleKey) {
    return { role: 'admin', id: 'service-role', authUserId: 'service-role', email: 'service-role', isServiceRole: true };
  }
  const authClient = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const service = createClient(supabaseUrl, supabaseServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return null;
  const authEmail = String(authData.user.email || '').toLowerCase();
  const { data: user } = await service
    .from('users')
    .select('id,email,role,supabase_auth_id')
    .or(`supabase_auth_id.eq.${authData.user.id},email.eq.${authEmail}`)
    .maybeSingle();

  const { data: editorialProfile } = await service
    .from('editorial_profiles')
    .select('id,email,role,active')
    .or(`id.eq.${authData.user.id},email.eq.${authEmail}`)
    .maybeSingle();

  const metadataRole = authData.user.app_metadata?.portal_role
    || authData.user.user_metadata?.portal_role;
  const role = firstAdminRole(
    user?.role,
    editorialProfile?.active === false ? '' : editorialProfile?.role,
    metadataRole,
  ) || String(user?.role || editorialProfile?.role || metadataRole || 'user');

  return {
    id: String(user?.id || editorialProfile?.id || authData.user.id),
    authUserId: authData.user.id,
    email: String(user?.email || editorialProfile?.email || authEmail || ''),
    role,
  };
}

async function requireAdmin(request) {
  const user = await currentUserRole(request);
  return user && isAdminRole(user.role) ? user : null;
}

function parseDataUrl(value: unknown) {
  const raw = String(value || '');
  const match = raw.match(/^data:(image\/(?:png|jpe?g|webp|avif|svg\+xml));base64,([a-z0-9+/=]+)$/i);
  if (!match) return null;
  return {
    contentType: match[1].toLowerCase(),
    buffer: Buffer.from(match[2], 'base64'),
  };
}

function isWhiteBackgroundPixel(data: Buffer, offset: number) {
  const alpha = data[offset + 3];
  if (alpha < 18) return true;
  const red = data[offset];
  const green = data[offset + 1];
  const blue = data[offset + 2];
  return red > 238 && green > 238 && blue > 238 && Math.max(red, green, blue) - Math.min(red, green, blue) < 18;
}

async function cleanSponsorLogoBuffer(buffer: Buffer, maxSize = 512) {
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

async function uploadSponsorLogo(payload: Record<string, unknown>, companyName: string) {
  const parsed = parseDataUrl(payload.logoDataUrl || payload.logo_data_url);
  const existing = single(payload.logoUrl || payload.logo_url, 900);
  if (!parsed && existing) return existing;
  if (!parsed) return '';
  if (!supabaseUrl || !supabaseServiceRoleKey) throw new Error('Storage no configurado para subir logo.');
  if (parsed.buffer.length > 8 * 1024 * 1024) throw new Error('El logo supera 8 MB.');
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const slug = normalizeAdvertisingSlug(companyName || 'patrocinador') || 'patrocinador';
  const objectPath = `sponsors/${slug}/${crypto.randomUUID()}.webp`;
  const cleanedLogo = await cleanSponsorLogoBuffer(parsed.buffer, 512);
  const image = await sharp(cleanedLogo)
    .webp({ quality: 90, alphaQuality: 90 })
    .toBuffer();
  const { error } = await supabase.storage.from('post-images').upload(objectPath, image, {
    contentType: 'image/webp',
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw error;
  const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
  return data.publicUrl;
}

async function uploadSponsorAdImage(
  payload: Record<string, unknown>,
  companyName: string,
  current: { adImageUrl?: string; adSquareImageUrl?: string; adHomeImageUrl?: string; adArticleImageUrl?: string } = {},
) {
  const existingHome = single(
    payload.homeAdImageUrl || payload.home_ad_image_url || payload.adHomeImageUrl || payload.ad_home_image_url || current.adHomeImageUrl || current.adImageUrl,
    900,
  );
  const existingArticle = single(
    payload.articleAdImageUrl || payload.article_ad_image_url || payload.adArticleImageUrl || payload.ad_article_image_url || current.adArticleImageUrl || current.adSquareImageUrl,
    900,
  );
  const legacyExisting = single(payload.adImageUrl || payload.ad_image_url || current.adImageUrl, 900);
  const legacySquareExisting = single(payload.adSquareImageUrl || payload.ad_square_image_url || current.adSquareImageUrl, 900);
  const homeParsed = parseDataUrl(payload.homeAdImageDataUrl || payload.home_ad_image_data_url || payload.adHomeImageDataUrl || payload.ad_home_image_data_url || payload.adImageDataUrl || payload.ad_image_data_url);
  const articleParsed = parseDataUrl(payload.articleAdImageDataUrl || payload.article_ad_image_data_url || payload.adArticleImageDataUrl || payload.ad_article_image_data_url || (!homeParsed ? payload.adImageDataUrl || payload.ad_image_data_url : ''));
  if (!homeParsed && !articleParsed) {
    const homeUrl = existingHome || legacyExisting || existingArticle || legacySquareExisting;
    const articleUrl = existingArticle || legacySquareExisting || existingHome || legacyExisting;
    return {
      adImageUrl: homeUrl || articleUrl || '',
      adSquareImageUrl: articleUrl || homeUrl || '',
      adHomeImageUrl: homeUrl || '',
      adArticleImageUrl: articleUrl || '',
    };
  }
  if (!supabaseUrl || !supabaseServiceRoleKey) throw new Error('Storage no configurado para subir anuncio.');
  if (homeParsed && homeParsed.buffer.length > 30 * 1024 * 1024) throw new Error('La imagen Home supera 30 MB.');
  if (articleParsed && articleParsed.buffer.length > 30 * 1024 * 1024) throw new Error('La imagen de lectura supera 30 MB.');
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const slug = normalizeAdvertisingSlug(companyName || 'patrocinador') || 'patrocinador';
  const id = crypto.randomUUID();
  let homeUrl = existingHome || legacyExisting || '';
  let articleUrl = existingArticle || legacySquareExisting || '';
  if (homeParsed) {
    const horizontalPath = `sponsors/${slug}/ads/${id}-home-1340x470.webp`;
    const horizontal = await sharp(homeParsed.buffer)
      .rotate()
      .resize(1340, 470, { fit: 'cover', position: 'attention' })
      .webp({ quality: 86 })
      .toBuffer();
    const horizontalUpload = await supabase.storage.from('post-images').upload(horizontalPath, horizontal, {
      contentType: 'image/webp',
      cacheControl: '31536000',
      upsert: false,
    });
    if (horizontalUpload.error) throw horizontalUpload.error;
    homeUrl = supabase.storage.from('post-images').getPublicUrl(horizontalPath).data.publicUrl;
  }
  if (articleParsed) {
    const articlePath = `sponsors/${slug}/ads/${id}-article-1000x1000.webp`;
    const article = await sharp(articleParsed.buffer)
      .rotate()
      .resize(1000, 1000, { fit: 'cover', position: 'attention' })
      .webp({ quality: 86 })
      .toBuffer();
    const articleUpload = await supabase.storage.from('post-images').upload(articlePath, article, {
      contentType: 'image/webp',
      cacheControl: '31536000',
      upsert: false,
    });
    if (articleUpload.error) throw articleUpload.error;
    articleUrl = supabase.storage.from('post-images').getPublicUrl(articlePath).data.publicUrl;
  }
  return {
    adImageUrl: homeUrl || articleUrl,
    adSquareImageUrl: articleUrl || homeUrl,
    adHomeImageUrl: homeUrl,
    adArticleImageUrl: articleUrl,
  };
}

async function createStripeCheckoutSession(params: {
  campaignId: string;
  campaignName: string;
  amountCents: number;
  email: string;
  description?: string;
  successUrl: string;
  cancelUrl: string;
}) {
  if (!stripeKey) return null;
  const body = new URLSearchParams();
  body.set('mode', 'payment');
  body.set('success_url', params.successUrl);
  body.set('cancel_url', params.cancelUrl);
  body.set('customer_email', params.email);
  body.set('metadata[campaign_id]', params.campaignId);
  body.set('client_reference_id', params.campaignId);
  body.set('payment_intent_data[metadata][campaign_id]', params.campaignId);
  body.set('invoice_creation[enabled]', 'true');
  body.set('invoice_creation[invoice_data][metadata][campaign_id]', params.campaignId);
  body.set('line_items[0][quantity]', '1');
  body.set('line_items[0][price_data][currency]', 'eur');
  body.set('line_items[0][price_data][unit_amount]', String(params.amountCents));
  body.set('line_items[0][price_data][product_data][name]', params.campaignName);
  body.set('line_items[0][price_data][product_data][description]', params.description || 'Publicidad AS Noticias');

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${stripeKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || `Stripe ${response.status}`);
  }
  return {
    id: String(data.id || ''),
    url: String(data.url || ''),
    customerId: String(data.customer || ''),
    paymentIntentId: String(data.payment_intent || ''),
  };
}

async function retrieveStripeCheckoutSession(sessionId: string) {
  if (!stripeKey || !sessionId) return null;
  const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=payment_intent`, {
    headers: { Authorization: `Bearer ${stripeKey}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || `Stripe ${response.status}`);
  return data;
}

async function syncPendingStripePayments(client: pg.PoolClient, options: { ownerAuthId?: string } = {}) {
  if (!stripeKey) return 0;
  const ownerFilter = options.ownerAuthId ? 'and sponsor.owner_user_id = $1::uuid' : '';
  const params = options.ownerAuthId ? [options.ownerAuthId] : [];
  const { rows } = await client.query(
    `
    select
      campaign.id,
      campaign.sponsor_id,
      campaign.stripe_checkout_session_id,
      campaign.price_cents,
      campaign.currency,
      campaign.metadata,
      coalesce(campaign.metadata->>'campaignCode', 'AD-' || upper(substr(replace(campaign.id::text, '-', ''), 1, 8))) as campaign_code,
      sponsor.company_name,
      sponsor.contact_email
    from public.advertising_campaigns campaign
    join public.advertising_sponsors sponsor on sponsor.id = campaign.sponsor_id
    where campaign.payment_status in ('pending', 'failed')
      and nullif(campaign.stripe_checkout_session_id, '') is not null
      ${ownerFilter}
    order by campaign.updated_at desc
    limit 20
    `,
    params,
  );
  let synced = 0;
  for (const row of rows) {
    const session = await retrieveStripeCheckoutSession(String(row.stripe_checkout_session_id || '')).catch(() => null);
    const paymentIntent = session && typeof session.payment_intent === 'object'
      ? session.payment_intent
      : null;
    const paid = session
      && String(session.status || '').toLowerCase() === 'complete'
      && String(session.payment_status || '').toLowerCase() === 'paid'
      && (!paymentIntent || String(paymentIntent.status || '').toLowerCase() === 'succeeded');
    if (!paid) continue;
    await client.query(
      `
      update public.advertising_campaigns
      set payment_status = 'paid',
          status = case
            when ends_at <= now() then 'expired'
            when status in ('pending_payment', 'pending_review') then 'active'
            else status
          end,
          stripe_customer_id = coalesce(nullif($2, ''), stripe_customer_id),
          stripe_payment_intent_id = coalesce(nullif($3, ''), stripe_payment_intent_id),
          metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{lastPaymentSyncAt}', to_jsonb(now()::text), true),
          updated_at = now()
      where id = $1::uuid
      `,
      [
        row.id,
        String(session.customer || ''),
        typeof session.payment_intent === 'string' ? session.payment_intent : String(paymentIntent?.id || ''),
      ],
    );
    await client.query(
      `
      update public.advertising_sponsors
      set status = case when status = 'rejected' then status else 'active' end,
          updated_at = now()
      where id = $1::uuid
      `,
      [row.sponsor_id],
    );
    synced += 1;
    if (!String(row.metadata?.paymentConfirmationEmailSentAt || '') && row.contact_email) {
      try {
        await sendPaymentConfirmationEmail({
          email: String(row.contact_email),
          companyName: String(row.company_name || ''),
          campaignCode: String(row.campaign_code || campaignCodeFromId(row.id)),
          priceCents: Number(row.price_cents || 0),
          currency: String(row.currency || 'eur'),
          paidAt: new Date().toISOString(),
          panelUrl: `${siteUrl}/conta/publicidad`,
        });
        await client.query(
          `
          update public.advertising_campaigns
          set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{paymentConfirmationEmailSentAt}', to_jsonb(now()::text), true),
              updated_at = now()
          where id = $1::uuid
          `,
          [row.id],
        );
      } catch (error) {
        console.error('advertising payment confirmation email error', error);
      }
    }
  }
  return synced;
}

async function normalizeCampaignLifecycle(client: pg.PoolClient) {
  await client.query(
    `
    update public.advertising_campaigns
    set status = 'expired',
        updated_at = now()
    where status in ('pending_payment', 'pending_review', 'active', 'paused')
      and ends_at <= now()
    `,
  );
  await client.query(
    `
    update public.advertising_campaigns
    set status = 'active',
        updated_at = now()
    where status in ('pending_payment', 'pending_review')
      and payment_status in ('paid', 'manual')
      and ends_at > now()
    `,
  );
}

function calculateProratedRefundCents(campaign: Record<string, unknown>) {
  const priceCents = Math.max(0, Math.round(Number(campaign.price_cents || 0)));
  const startsAt = new Date(String(campaign.starts_at || ''));
  const endsAt = new Date(String(campaign.ends_at || ''));
  const now = new Date();
  const startMs = startsAt.getTime();
  const endMs = endsAt.getTime();
  if (!priceCents || Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return {
      amountCents: 0,
      elapsedRatio: 1,
      unusedRatio: 0,
      reason: 'invalid_period',
    };
  }
  if (now.getTime() <= startMs) {
    return {
      amountCents: priceCents,
      elapsedRatio: 0,
      unusedRatio: 1,
      reason: 'not_started',
    };
  }
  if (now.getTime() >= endMs) {
    return {
      amountCents: 0,
      elapsedRatio: 1,
      unusedRatio: 0,
      reason: 'period_finished',
    };
  }
  const totalMs = endMs - startMs;
  const unusedMs = endMs - now.getTime();
  const unusedRatio = Math.max(0, Math.min(1, unusedMs / totalMs));
  return {
    amountCents: Math.max(0, Math.min(priceCents, Math.floor(priceCents * unusedRatio))),
    elapsedRatio: 1 - unusedRatio,
    unusedRatio,
    reason: 'prorated_unused_period',
  };
}

async function createStripeRefund(paymentIntentId: string, campaignId: string, amountCents?: number) {
  if (!stripeKey) throw new Error('Stripe no está configurado para estornos.');
  if (!paymentIntentId) throw new Error('La campaña no tiene PaymentIntent de Stripe registrado.');
  const body = new URLSearchParams();
  body.set('payment_intent', paymentIntentId);
  body.set('reason', 'requested_by_customer');
  body.set('metadata[campaign_id]', campaignId);
  if (amountCents !== undefined) body.set('amount', String(Math.max(0, Math.round(amountCents))));
  const response = await fetch('https://api.stripe.com/v1/refunds', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${stripeKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || `Stripe refund ${response.status}`);
  return {
    id: String(data.id || ''),
    status: String(data.status || ''),
    amount: Number(data.amount || 0),
  };
}

async function sendContractEmail(params: {
  email: string;
  companyName: string;
  campaignId: string;
  contractVersion: string;
  contractHash: string;
  contractText: string;
  acceptedAt: string;
  priceCents: number;
}) {
  if (!sendgridKey || !params.email) return false;
  const escapedContract = escapeHtml(params.contractText)
    .replace(/\n/g, '<br>');
  const safeCompanyName = escapeHtml(params.companyName);
  const safeCampaignId = escapeHtml(params.campaignId);
  const safeVersion = escapeHtml(displayContractVersion(params.contractVersion));
  const safeAcceptedAt = escapeHtml(params.acceptedAt);
  const safeHash = escapeHtml(params.contractHash);
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sendgridKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{
        to: [{ email: params.email }],
        subject: `Contrato publicitario AS Noticias - ${params.companyName}`,
      }],
      from: { email: sendgridFromEmail, name: sendgridFromName },
      subject: `Contrato publicitario AS Noticias - ${params.companyName}`,
      content: [
        {
          type: 'text/plain',
          value: [
            `Contrato publicitario AS Noticias`,
            `Marca: ${params.companyName}`,
            `Campaña: ${params.campaignId}`,
            `Edición contractual: ${displayContractVersion(params.contractVersion)}`,
            `Aceptado: ${params.acceptedAt}`,
            `Importe: ${(params.priceCents / 100).toFixed(2)} EUR`,
            `Hash: ${params.contractHash}`,
            '',
            params.contractText,
          ].join('\n'),
        },
        {
          type: 'text/html',
          value: `
            <div style="font-family:Arial,sans-serif;color:#111827;line-height:1.6;max-width:760px;margin:0 auto;padding:24px;">
              <h1 style="font-size:24px;margin:0 0 12px;">Contrato publicitario AS Noticias</h1>
              <p style="margin:0 0 16px;color:#4b5563;">Copia transaccional del contrato aceptado antes del pago.</p>
              <table style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:14px;">
                <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Marca</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${safeCompanyName}</td></tr>
                <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Campaña</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${safeCampaignId}</td></tr>
                <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Edición contractual</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${safeVersion}</td></tr>
                <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Aceptado</strong></td><td style="padding:8px;border:1px solid #e5e7eb;">${safeAcceptedAt}</td></tr>
                <tr><td style="padding:8px;border:1px solid #e5e7eb;"><strong>Hash</strong></td><td style="padding:8px;border:1px solid #e5e7eb;word-break:break-all;">${safeHash}</td></tr>
              </table>
              <div style="font-size:14px;color:#374151;">${escapedContract}</div>
            </div>
          `,
        },
      ],
      tracking_settings: {
        click_tracking: { enable: false, enable_text: false },
        open_tracking: { enable: false },
      },
    }),
  });
  if (!response.ok) throw new Error(`SendGrid contrato ${response.status}: ${await response.text()}`);
  return true;
}

async function listCampaigns(client: pg.PoolClient, options: { ownerAuthId?: string; limit?: number } = {}) {
  const ownerFilter = options.ownerAuthId ? 'where sponsor.owner_user_id = $1::uuid' : '';
  const params = options.ownerAuthId ? [options.ownerAuthId] : [];
  const { rows } = await client.query(
    `
    select
      campaign.*,
      sponsor.company_name,
      sponsor.contact_name,
      sponsor.contact_email,
      sponsor.logo_url,
      sponsor.tagline,
      sponsor.target_url,
      sponsor.status as sponsor_status,
      sponsor.owner_user_id,
      sponsor.metadata as sponsor_metadata,
      coalesce(campaign.metadata->>'campaignCode', 'AD-' || upper(substr(replace(campaign.id::text, '-', ''), 1, 8))) as public_reference,
      (
        coalesce(campaign.metadata->>'complimentary', 'false') not in ('true', '1')
        and
        campaign.payment_status = 'paid'
        and (
          nullif(campaign.stripe_payment_intent_id, '') is not null
          or nullif(campaign.stripe_checkout_session_id, '') is not null
        )
      ) as invoice_available,
      contract.accepted_at as contract_accepted_at,
      contract.contract_version as contract_version,
      contract.contract_hash as contract_hash,
      contract.email as contract_email,
      coalesce(assignments.sponsored_posts, '[]'::jsonb) as sponsored_posts,
      greatest(campaign.delivered_impressions, coalesce(event_metrics.tracked_impressions, 0)) as impressions,
      greatest(campaign.delivered_clicks, coalesce(event_metrics.tracked_clicks, 0) + coalesce(legacy_metrics.legacy_clicks, 0)) as clicks
    from public.advertising_campaigns campaign
    join public.advertising_sponsors sponsor on sponsor.id = campaign.sponsor_id
    left join lateral (
      select accepted_at, contract_version, contract_hash, email
      from public.advertising_contract_acceptances
      where campaign_id = campaign.id
      order by accepted_at desc
      limit 1
    ) contract on true
    left join lateral (
      select jsonb_agg(
        jsonb_build_object(
          'id', post.id,
          'title', post.title,
          'slug', post.slug,
          'category', post.category,
          'publishedAt', post.published_at,
          'assignedAt', assignment.assigned_at,
          'placement', assignment.placement
        )
        order by assignment.assigned_at desc
      ) as sponsored_posts
      from (
        select *
        from public.advertising_post_assignments
        where campaign_id = campaign.id
        order by assigned_at desc
        limit 30
      ) assignment
      join public.posts post on post.id = assignment.post_id
    ) assignments on true
    left join lateral (
      select
        count(*) filter (where event.event_type = 'impression')::integer as tracked_impressions,
        count(*) filter (where event.event_type = 'click')::integer as tracked_clicks
      from public.advertising_events event
      where event.campaign_id = campaign.id
    ) event_metrics on true
    left join lateral (
      select count(*)::integer as legacy_clicks
      from public.ad_click_events legacy
      where exists (
        select 1
        from jsonb_array_elements_text(coalesce(campaign.metadata->'legacyClickPlacements', '[]'::jsonb)) placement(value)
        where placement.value = legacy.placement
      )
    ) legacy_metrics on true
    ${ownerFilter}
    order by campaign.created_at desc
    limit ${Math.max(20, Math.min(500, options.limit || 200))}
    `,
    params,
  );
  return rows;
}

async function loadCampaignForAccess(client: pg.PoolClient, campaignId: string) {
  const { rows } = await client.query(
    `
    select
      campaign.*,
      sponsor.id as sponsor_id,
      sponsor.owner_user_id,
      sponsor.company_name,
      sponsor.contact_name,
      sponsor.contact_email,
      sponsor.logo_url,
      sponsor.tagline,
      sponsor.target_url,
      sponsor.status as sponsor_status,
      sponsor.metadata as sponsor_metadata
    from public.advertising_campaigns campaign
    join public.advertising_sponsors sponsor on sponsor.id = campaign.sponsor_id
    where campaign.id = $1::uuid
    limit 1
    `,
    [campaignId],
  );
  return rows[0] || null;
}

function assertCampaignAccess(row: Record<string, unknown> | null, user: CurrentUser | null, adminOnly = false) {
  if (!row) throw new Error('Campaña no encontrada.');
  if (!user) {
    const error = new Error('Inicia sesión para gestionar campañas.');
    (error as Error & { status?: number }).status = 401;
    throw error;
  }
  if (isAdminRole(user.role)) return;
  if (adminOnly) {
    const error = new Error('Solo un administrador puede realizar esta acción.');
    (error as Error & { status?: number }).status = 403;
    throw error;
  }
  if (String(row.owner_user_id || '') !== user.authUserId) {
    const error = new Error('No tienes acceso a esta campaña.');
    (error as Error & { status?: number }).status = 403;
    throw error;
  }
}

function requireUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function recordFromJson(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

function parseCampaignDate(value: unknown) {
  const raw = single(value, 40);
  if (!raw) return null;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00.000Z`)
    : new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function resolveCampaignPeriod(
  payload: Record<string, unknown>,
  fallback?: { startsAt?: unknown; endsAt?: unknown },
) {
  const fallbackStart = parseCampaignDate(fallback?.startsAt) || new Date();
  const fallbackDays = Math.ceil(((parseCampaignDate(fallback?.endsAt)?.getTime() || 0) - fallbackStart.getTime()) / DAY_MS);
  const requestedDays = Number.parseInt(String(payload.days || ''), 10);
  const starts = parseCampaignDate(payload.startsAt || payload.startDate || payload.start_date) || fallbackStart;
  const requestedEnd = parseCampaignDate(payload.endsAt || payload.endDate || payload.end_date);
  const rawDays = requestedEnd
    ? Math.ceil((requestedEnd.getTime() - starts.getTime()) / DAY_MS)
    : (Number.isFinite(requestedDays) && requestedDays > 0 ? requestedDays : fallbackDays || 30);
  if (!Number.isFinite(rawDays) || rawDays <= 0) throw new Error('Selecciona una fecha de salida posterior a la entrada.');
  const days = Math.max(7, Math.min(365, rawDays));
  const startsAt = starts.toISOString();
  const endsAt = new Date(starts.getTime() + days * DAY_MS).toISOString();
  return { startsAt, endsAt, days };
}

function legalMetadata(payload: Record<string, unknown>, user: CurrentUser, request) {
  const personType = single(payload.personType || payload.person_type, 32) === 'individual' ? 'individual' : 'company';
  const contractText = multiline(payload.contractText || payload.contract_text);
  const acceptedContract = bool(payload.acceptedContract || payload.accepted_contract)
    || (
      bool(payload.acceptedTerms || payload.accepted_terms)
      && bool(payload.acceptedEditorialPolicy || payload.accepted_editorial_policy)
      && bool(payload.acceptedMaterialRights || payload.accepted_material_rights)
      && bool(payload.acceptedPrivacy || payload.accepted_privacy)
    );
  const acceptedAt = new Date().toISOString();
  return {
    submittedFrom: 'public_advertising_checkout',
    accountUserId: user.id,
    authUserId: user.authUserId,
    buyerType: personType,
    legalName: single(payload.legalName || payload.legal_name, 180),
    tradeName: single(payload.tradeName || payload.trade_name || payload.companyName || payload.company_name, 180),
    taxId: single(payload.taxId || payload.tax_id, 40).toUpperCase(),
    billingEmail: single(payload.billingEmail || payload.billing_email || payload.contactEmail || payload.contact_email || user.email, 180).toLowerCase(),
    phone: single(payload.phone, 60),
    billingAddress: single(payload.billingAddress || payload.billing_address, 240),
    city: single(payload.city, 120),
    province: single(payload.province, 120),
    postalCode: single(payload.postalCode || payload.postal_code, 24),
    country: single(payload.country, 80) || 'España',
    contractVersion: displayContractVersion(payload.contractVersion || payload.contract_version),
    contractText,
    contractHash: contractText ? sha256Hex(contractText) : '',
    acceptedContract,
    acceptedAt,
    acceptedIp: requestIp(request),
    acceptedUserAgent: requestUserAgent(request),
    acceptedLocale: single(payload.contractLocale || payload.contract_locale || request.headers?.['accept-language'], 80),
  };
}

function validateLegal(payload: Record<string, unknown>, user: CurrentUser, request) {
  const metadata = legalMetadata(payload, user, request);
  if (!metadata.legalName || !metadata.taxId || !metadata.billingEmail || !metadata.phone || !metadata.billingAddress || !metadata.city || !metadata.postalCode) {
    throw new Error('Completa los datos fiscales antes de continuar.');
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(metadata.billingEmail)) {
    throw new Error('Introduce un email de facturación válido.');
  }
  if (!metadata.acceptedContract || !metadata.contractText || !metadata.contractHash) {
    throw new Error('Debes aceptar el contrato completo antes de pagar.');
  }
  return metadata;
}

export default async function handler(request, response) {
  if (!pool) {
    json(response, 503, { success: false, error: 'Base de datos no configurada.' });
    return;
  }

  if (request.method === 'GET') {
	    const admin = single(request.query?.admin) === '1';
	    const mine = single(request.query?.mine) === '1';
	    if (!admin && !mine) {
	      const client = await pool.connect();
	      try {
	        const audienceBenchmarks = await loadAudienceBenchmarks(client);
	        json(response, 200, {
	          success: true,
	          categories: ADVERTISING_CATEGORIES,
	          territories: ADVERTISING_TERRITORIES,
	          blockedCategories: ADVERTISING_BLOCKED_CATEGORIES,
	          basePriceCents: calculatePriceCents(['noticias'], ['Archena'], 30, ['contextual']),
	          premiumPlacements: premiumPlacementOptions,
	          fixedBasePriceCents: calculatePriceCents([], [], 30, ['fixed'], ['home', 'article']),
	          audienceBenchmarks,
	          currency: 'eur',
	        });
	      } finally {
	        client.release();
	      }
	      return;
	    }

    const user = admin ? await requireAdmin(request) : await currentUserRole(request);
    if (!user) {
      json(response, admin ? 401 : 403, { success: false, error: admin ? adminAccessErrorMessage : 'Inicia sesión para ver tus campañas.' });
      return;
    }
    const client = await pool.connect();
    try {
      await ensureContractAcceptancesTable(client);
      await syncPendingStripePayments(client, { ownerAuthId: mine && !admin ? user.authUserId : undefined });
      await normalizeCampaignLifecycle(client);
      const campaigns = await listCampaigns(client, { ownerAuthId: mine && !admin ? user.authUserId : undefined });
      json(response, 200, { success: true, campaigns, role: user.role });
    } finally {
      client.release();
    }
    return;
  }

  if (request.method !== 'POST') {
    json(response, 405, { success: false, error: 'Método no permitido.' });
    return;
  }

  const action = single(request.body?.action);
  const client = await pool.connect();
  try {
    if (action === 'update-status') {
      const user = await requireAdmin(request);
      if (!user) {
        json(response, 401, { success: false, error: adminAccessErrorMessage });
        return;
      }
      const campaignId = single(request.body?.campaignId || request.body?.campaign_id);
      const nextStatus = single(request.body?.status);
      if (!campaignId || !['pending_payment', 'pending_review', 'active', 'paused', 'expired', 'rejected', 'archived'].includes(nextStatus)) {
        json(response, 400, { success: false, error: 'Estado inválido.' });
        return;
      }
      const current = await loadCampaignForAccess(client, campaignId);
      if (!current) {
        json(response, 404, { success: false, error: 'Campaña no encontrada.' });
        return;
      }
      const sponsorStatus = nextStatus === 'active'
        ? 'active'
        : nextStatus === 'rejected'
          ? 'rejected'
          : ['archived', 'expired'].includes(nextStatus)
            ? 'archived'
            : 'pending_review';
      await client.query('begin');
      const { rows } = await client.query(
        `
        update public.advertising_campaigns
        set status = $2,
            payment_status = case when $2 = 'active' and payment_status = 'pending' then 'manual' else payment_status end,
            updated_at = now()
        where id = $1::uuid
        returning sponsor_id
        `,
        [campaignId, nextStatus],
      );
      if (rows[0]?.sponsor_id) {
        await client.query('update public.advertising_sponsors set status = $2, updated_at = now() where id = $1::uuid', [rows[0].sponsor_id, sponsorStatus]);
      }
      await client.query('commit');
      json(response, 200, { success: true });
      return;
    }

    if (action === 'delete-campaign') {
      const user = await requireAdmin(request);
      if (!user) {
        json(response, 401, { success: false, error: adminAccessErrorMessage });
        return;
      }
      const campaignId = single(request.body?.campaignId || request.body?.campaign_id);
      if (!campaignId || !bool(request.body?.confirmDelete || request.body?.confirm_delete)) {
        json(response, 400, { success: false, error: 'Confirma la eliminación definitiva.' });
        return;
      }
      await client.query('begin');
      const current = await loadCampaignForAccess(client, campaignId);
      if (!current) {
        json(response, 404, { success: false, error: 'Campaña no encontrada.' });
        return;
      }
      await client.query('delete from public.advertising_campaigns where id = $1::uuid', [campaignId]);
      const remaining = await client.query('select 1 from public.advertising_campaigns where sponsor_id = $1::uuid limit 1', [current.sponsor_id]);
      if (!remaining.rowCount) {
        await client.query('delete from public.advertising_sponsors where id = $1::uuid', [current.sponsor_id]);
      }
      await client.query('commit');
      json(response, 200, { success: true });
      return;
    }

    if (action === 'refund-campaign') {
      const user = await requireAdmin(request);
      if (!user) {
        json(response, 401, { success: false, error: adminAccessErrorMessage });
        return;
      }
      const campaignId = single(request.body?.campaignId || request.body?.campaign_id);
      const current = await loadCampaignForAccess(client, campaignId);
      if (!current) {
        json(response, 404, { success: false, error: 'Campaña no encontrada.' });
        return;
      }
      if (String(current.payment_status) === 'refunded') {
        json(response, 409, { success: false, error: 'La campaña ya figura como estornada.' });
        return;
      }
      if (String(current.payment_status) !== 'paid') {
        json(response, 409, { success: false, error: 'Solo se puede estornar una campaña con pago confirmado.' });
        return;
      }
      const refundCalculation = calculateProratedRefundCents(current);
      if (refundCalculation.amountCents <= 0) {
        json(response, 409, { success: false, error: 'No queda periodo no utilizado para estorno automático.' });
        return;
      }
      const fullRefund = refundCalculation.amountCents >= Math.max(0, Number(current.price_cents || 0));
      const refund = await createStripeRefund(String(current.stripe_payment_intent_id || ''), campaignId, refundCalculation.amountCents);
      await client.query(
        `
        update public.advertising_campaigns
        set payment_status = $3,
            status = 'archived',
            metadata = metadata || $2::jsonb,
            updated_at = now()
        where id = $1::uuid
        `,
        [
          campaignId,
          JSON.stringify({
            refund,
            refundCalculation,
            refundedAt: new Date().toISOString(),
            refundedBy: user.email,
            refundMode: fullRefund ? 'full_before_start' : 'prorated_unused_period',
          }),
          fullRefund ? 'refunded' : 'partially_refunded',
        ],
      );
      await client.query('update public.advertising_sponsors set status = $2, updated_at = now() where id = $1::uuid', [current.sponsor_id, 'archived']);
      json(response, 200, { success: true, refund, refundCalculation });
      return;
    }

    if (action === 'cancel-campaign') {
      const user = await currentUserRole(request);
      const campaignId = single(request.body?.campaignId || request.body?.campaign_id);
      const current = await loadCampaignForAccess(client, campaignId);
      assertCampaignAccess(current, user);
      const admin = user ? isAdminRole(user.role) : false;
      const paid = String(current.payment_status) === 'paid';
      const nextStatus = paid && !admin ? 'paused' : 'archived';
      const nextPaymentStatus = String(current.payment_status) === 'pending' ? 'canceled' : String(current.payment_status);
      await client.query(
        `
        update public.advertising_campaigns
        set status = $2,
            payment_status = $3,
            metadata = metadata || $4::jsonb,
            updated_at = now()
        where id = $1::uuid
        `,
        [
          campaignId,
          nextStatus,
          nextPaymentStatus,
          JSON.stringify({
            cancellationRequestedAt: new Date().toISOString(),
            cancellationRequestedBy: user?.email,
            requiresAdminRefund: paid && !admin,
          }),
        ],
      );
      json(response, 200, { success: true });
      return;
    }

    if (action === 'create-checkout') {
      const user = await currentUserRole(request);
      const campaignId = single(request.body?.campaignId || request.body?.campaign_id);
      const current = await loadCampaignForAccess(client, campaignId);
      assertCampaignAccess(current, user);
      if (isComplimentaryCampaign(current.metadata)) {
        json(response, 409, { success: false, error: 'Esta campaña es de cortesía y no requiere pago.' });
        return;
      }
      if (!['pending', 'failed', 'canceled'].includes(String(current.payment_status || ''))) {
        json(response, 409, { success: false, error: 'Esta campaña no tiene pago pendiente.' });
        return;
      }
      const checkout = await createStripeCheckoutSession({
        campaignId,
        campaignName: String(current.name || 'Cota AS Noticias'),
        amountCents: Number(current.price_cents || 0),
        email: String(current.contact_email || user?.email || ''),
        description: (() => {
          const types = normalizeProductTypes(recordFromJson(current.metadata).productTypes, recordFromJson(current.metadata).productType);
          if (types.includes('contextual') && types.includes('fixed')) return 'Cota contextual y espacio fijo AS Noticias';
          return types.includes('fixed') ? 'Espacio publicitario fijo AS Noticias' : 'Cota contextual AS Noticias';
        })(),
        successUrl: `${siteUrl}/conta/publicidad?success=1&campaign=${campaignId}`,
        cancelUrl: `${siteUrl}/conta/publicidad?cancelled=1&campaign=${campaignId}`,
      });
      if (checkout?.id) {
        await client.query(
          `
          update public.advertising_campaigns
          set stripe_checkout_session_id = $2,
              stripe_customer_id = nullif($3, ''),
              stripe_payment_intent_id = coalesce(nullif($4, ''), stripe_payment_intent_id),
              payment_status = 'pending',
              updated_at = now()
          where id = $1::uuid
          `,
          [campaignId, checkout.id, checkout.customerId, checkout.paymentIntentId],
        );
      }
      json(response, 200, { success: true, checkoutUrl: checkout?.url || '', stripeConfigured: Boolean(checkout?.url) });
      return;
    }

    if (action === 'update-campaign') {
      const user = await currentUserRole(request);
      const campaignId = single(request.body?.campaignId || request.body?.campaign_id);
      const current = await loadCampaignForAccess(client, campaignId);
      assertCampaignAccess(current, user);
      const admin = user ? isAdminRole(user.role) : false;
      if (!admin && !['pending_payment', 'pending_review', 'paused'].includes(String(current.status))) {
        json(response, 409, { success: false, error: 'Pide al equipo de AS Noticias cualquier cambio en campañas activas.' });
        return;
      }
      const payload = request.body || {};
      const currentMetadata = recordFromJson(current.metadata);
      const companyName = single(payload.companyName || payload.company_name || current.company_name, BRAND_VISIBLE_MAX_LENGTH);
      const contactName = single(payload.contactName || payload.contact_name || current.contact_name, 140);
      const contactEmail = single(payload.contactEmail || payload.contact_email || current.contact_email, 180).toLowerCase();
      const tagline = single(payload.tagline || current.tagline, SPONSOR_PHRASE_MAX_LENGTH);
      const targetUrl = single(payload.targetUrl || payload.target_url || current.target_url, 900);
      const productTypes = normalizeProductTypes(
        payload.productTypes || payload.product_types || payload.productType || payload.product_type,
        currentMetadata.productTypes || currentMetadata.productType,
      );
      const mode = productMode(productTypes);
      const hasContextualProduct = productTypes.includes('contextual');
      const hasFixedProduct = productTypes.includes('fixed');
      const categories = uniqueAllowedCategories(payload.categories || current.categories);
      const territories = uniqueAllowedTerritories(payload.territories || current.territories);
      const requestedPremiumPlacements = uniqueAllowedPremiumPlacements(payload.premiumPlacements || payload.premium_placements || currentMetadata.premiumPlacements);
      const premiumPlacements = hasFixedProduct ? requestedPremiumPlacements : [];
      const { startsAt, endsAt, days } = resolveCampaignPeriod(payload, {
        startsAt: current.starts_at,
        endsAt: current.ends_at,
      });
      if (!companyName || !contactEmail || !tagline || !targetUrl || !requireUrl(targetUrl)) throw new Error('Datos comerciales incompletos.');
      if (hasContextualProduct && !categories.length && !territories.length) throw new Error('Elige al menos una categoría o territorio.');
      if (hasFixedProduct && !premiumPlacements.length) throw new Error('Elige al menos un espacio premium.');
      const logoUrl = await uploadSponsorLogo(payload, companyName) || String(current.logo_url || '');
      const adImages = hasFixedProduct
        ? await uploadSponsorAdImage(payload, companyName, {
            adImageUrl: single(currentMetadata.adImageUrl, 900),
            adSquareImageUrl: single(currentMetadata.adSquareImageUrl, 900),
            adHomeImageUrl: single(currentMetadata.adHomeImageUrl, 900),
            adArticleImageUrl: single(currentMetadata.adArticleImageUrl, 900),
          })
        : { adImageUrl: '', adSquareImageUrl: '', adHomeImageUrl: '', adArticleImageUrl: '' };
      if (hasFixedProduct && premiumPlacements.includes('home') && !adImages.adHomeImageUrl) throw new Error('Sube la imagen horizontal para el espacio Home.');
      if (hasFixedProduct && premiumPlacements.includes('article') && !adImages.adArticleImageUrl) throw new Error('Sube la imagen para la página de lectura.');
      const priceCents = isComplimentaryCampaign(currentMetadata)
        ? 0
        : calculatePriceCents(categories, territories, days, productTypes, premiumPlacements);
      const guaranteedPosts = hasContextualProduct ? Math.max(10, Math.floor(days / 7) * 10) : 0;
      const estimatedReach = intValue(payload.estimatedReach || payload.estimated_reach);
      const campaignName = mode === 'fixed'
        ? `Espacio premium ${companyName} · ${premiumPlacements.map((item) => item === 'home' ? 'Home' : 'Lectura').join(' + ')}`
        : mode === 'bundle'
          ? `Campaña ${companyName} · Contextual + espacio premium`
          : `Cota ${companyName}`;
      await client.query('begin');
      await client.query(
        `
        update public.advertising_sponsors
        set company_name = $2,
            contact_name = $3,
            contact_email = $4,
            logo_url = $5,
            tagline = $6,
            target_url = $7,
            metadata = metadata || $8::jsonb,
            updated_at = now()
        where id = $1::uuid
        `,
        [
          current.sponsor_id,
          companyName,
          contactName,
          contactEmail,
          logoUrl,
          tagline,
          targetUrl,
          JSON.stringify({ lastEditedAt: new Date().toISOString(), lastEditedBy: user?.email, productType: mode, productTypes }),
        ],
      );
      await client.query(
        `
        update public.advertising_campaigns
        set name = $2,
            categories = $3::text[],
            territories = $4::text[],
            starts_at = $5,
            ends_at = $6,
            price_cents = $7,
            metadata = metadata || $8::jsonb,
            updated_at = now()
        where id = $1::uuid
        `,
        [
          campaignId,
          campaignName,
          hasContextualProduct ? categories : [],
          hasContextualProduct ? territories : [],
          startsAt,
          endsAt,
          priceCents,
          JSON.stringify({
            editedByClient: !admin,
            days,
            productType: mode,
            productTypes,
            premiumPlacements,
            guaranteedPosts,
            estimatedReach,
            ...(adImages.adImageUrl ? adImages : {}),
            disclosure: 'Patrocinado',
          }),
        ],
      );
      await client.query('commit');
      json(response, 200, { success: true, priceCents });
      return;
    }

    const user = await currentUserRole(request);
    if (!user) {
      json(response, 401, { success: false, error: 'Inicia sesión o crea una cuenta para contratar una cota.' });
      return;
    }

    const payload = request.body || {};
    const legal = validateLegal(payload, user, request);
    const companyName = single(payload.companyName || payload.company_name || legal.tradeName || legal.legalName, BRAND_VISIBLE_MAX_LENGTH);
    const contactName = single(payload.contactName || payload.contact_name, 140);
    const contactEmail = single(payload.contactEmail || payload.contact_email || legal.billingEmail || user.email, 180).toLowerCase();
    const tagline = single(payload.tagline, SPONSOR_PHRASE_MAX_LENGTH);
    const targetUrl = single(payload.targetUrl || payload.target_url, 900);
    const productTypes = normalizeProductTypes(payload.productTypes || payload.product_types || payload.productType || payload.product_type);
    const mode = productMode(productTypes);
    const hasContextualProduct = productTypes.includes('contextual');
    const hasFixedProduct = productTypes.includes('fixed');
    const categories = uniqueAllowedCategories(payload.categories);
    const territories = uniqueAllowedTerritories(payload.territories);
    const requestedPremiumPlacements = uniqueAllowedPremiumPlacements(payload.premiumPlacements || payload.premium_placements);
    const premiumPlacements = hasFixedProduct ? requestedPremiumPlacements : [];
    const { startsAt, endsAt, days } = resolveCampaignPeriod(payload);

    if (!companyName || !contactEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contactEmail) || !tagline || !targetUrl || !requireUrl(targetUrl)) {
      json(response, 400, { success: false, error: 'Empresa, email, frase y enlace válido son obligatorios.' });
      return;
    }
    if (hasContextualProduct && !categories.length && !territories.length) {
      json(response, 400, { success: false, error: 'Elige al menos una categoría o territorio.' });
      return;
    }
    if (hasFixedProduct && !premiumPlacements.length) {
      json(response, 400, { success: false, error: 'Elige al menos un espacio premium.' });
      return;
    }

    const logoUrl = await uploadSponsorLogo(payload, companyName);
    if (!logoUrl) {
      json(response, 400, { success: false, error: 'Logo obligatorio.' });
      return;
    }
    const adImages = hasFixedProduct
      ? await uploadSponsorAdImage(payload, companyName)
      : { adImageUrl: '', adSquareImageUrl: '', adHomeImageUrl: '', adArticleImageUrl: '' };
    if (hasFixedProduct && premiumPlacements.includes('home') && !adImages.adHomeImageUrl) {
      json(response, 400, { success: false, error: 'Sube la imagen horizontal para el espacio Home.' });
      return;
    }
    if (hasFixedProduct && premiumPlacements.includes('article') && !adImages.adArticleImageUrl) {
      json(response, 400, { success: false, error: 'Sube la imagen para la página de lectura.' });
      return;
    }

    const priceCents = calculatePriceCents(categories, territories, days, productTypes, premiumPlacements);
    const guaranteedPosts = hasContextualProduct ? Math.max(10, Math.floor(days / 7) * 10) : 0;
    const estimatedReach = intValue(payload.estimatedReach || payload.estimated_reach);
    const campaignName = mode === 'fixed'
      ? `Espacio premium ${companyName} · ${premiumPlacements.map((item) => item === 'home' ? 'Home' : 'Lectura').join(' + ')}`
      : mode === 'bundle'
        ? `Campaña ${companyName} · Contextual + espacio premium`
        : `Cota ${companyName} ${categories.length ? categories.join(', ') : 'general'}${territories.length ? ` · ${territories.join(', ')}` : ''}`;

    await client.query('begin');
    const sponsor = await client.query(
      `
      insert into public.advertising_sponsors (
        owner_user_id, company_name, contact_name, contact_email, logo_url, tagline, target_url, status, metadata
      )
      values ($1::uuid, $2, $3, $4, $5, $6, $7, 'pending_review', $8::jsonb)
      returning id
      `,
      [
        user.authUserId,
        companyName,
        contactName,
        contactEmail,
        logoUrl,
        tagline,
        targetUrl,
        JSON.stringify({ ...legal, productType: mode, productTypes }),
      ],
    );
    const campaign = await client.query(
      `
      insert into public.advertising_campaigns (
        sponsor_id, name, status, payment_status, categories, territories, excluded_categories,
        starts_at, ends_at, price_cents, currency, metadata
      )
      values ($1::uuid, $2, 'pending_payment', 'pending', $3::text[], $4::text[], $5::text[], $6, $7, $8, 'eur', $9::jsonb)
      returning id
      `,
      [
        sponsor.rows[0].id,
        campaignName,
        hasContextualProduct ? categories : [],
        hasContextualProduct ? territories : [],
        ADVERTISING_BLOCKED_CATEGORIES,
        startsAt,
        endsAt,
        priceCents,
        JSON.stringify({
          disclosure: 'Patrocinado',
          days,
          contractVersion: legal.contractVersion,
          productType: mode,
          productTypes,
          premiumPlacements,
          guaranteedPosts,
          estimatedReach,
          ...(adImages.adImageUrl ? adImages : {}),
        }),
      ],
    );
    const campaignId = campaign.rows[0].id;
    const campaignCode = campaignCodeFromId(campaignId);
    await client.query(
      `
      update public.advertising_campaigns
      set metadata = jsonb_set(metadata, '{campaignCode}', to_jsonb($2::text), true)
      where id = $1::uuid
      `,
      [campaignId, campaignCode],
    );
    await ensureContractAcceptancesTable(client);
    await client.query(
      `
      insert into public.advertising_contract_acceptances (
        campaign_id, sponsor_id, owner_user_id, contract_version, contract_hash, contract_text,
        legal_name, trade_name, tax_id, email, phone, billing_address, city, province, postal_code,
        country, buyer_type, price_cents, currency, accepted_at, accepted_ip, accepted_user_agent,
        locale, metadata
      )
      values (
        $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
        $14, $15, $16, $17, $18, 'eur', $19, $20, $21, $22, $23::jsonb
      )
      `,
      [
        campaignId,
        sponsor.rows[0].id,
        user.authUserId,
        legal.contractVersion,
        legal.contractHash,
        legal.contractText,
        legal.legalName,
        legal.tradeName,
        legal.taxId,
        legal.billingEmail,
        legal.phone,
        legal.billingAddress,
        legal.city,
        legal.province,
        legal.postalCode,
        legal.country,
        legal.buyerType,
        priceCents,
        legal.acceptedAt,
        legal.acceptedIp,
        legal.acceptedUserAgent,
        legal.acceptedLocale,
        JSON.stringify({
          categories,
          territories,
          productType: mode,
          productTypes,
          premiumPlacements,
          guaranteedPosts,
          estimatedReach,
          ...(adImages.adImageUrl ? adImages : {}),
          days,
          source: legal.submittedFrom,
          accountUserId: legal.accountUserId,
          authUserId: legal.authUserId,
        }),
      ],
    );
    const checkout = await createStripeCheckoutSession({
      campaignId,
      campaignName,
      amountCents: priceCents,
      email: contactEmail,
      description: mode === 'bundle'
        ? 'Cota contextual y espacio fijo AS Noticias'
        : mode === 'fixed'
          ? 'Espacio publicitario fijo AS Noticias'
          : 'Cota contextual AS Noticias',
      successUrl: `${siteUrl}/conta/publicidad?success=1&campaign=${campaignId}`,
      cancelUrl: `${siteUrl}/conta/publicidad?cancelled=1&campaign=${campaignId}`,
    });
    if (checkout?.id) {
      await client.query(
        `
        update public.advertising_campaigns
        set stripe_checkout_session_id = $2,
            stripe_customer_id = nullif($3, ''),
            stripe_payment_intent_id = nullif($4, ''),
            stripe_mode = 'payment',
            updated_at = now()
        where id = $1::uuid
        `,
        [campaignId, checkout.id, checkout.customerId, checkout.paymentIntentId],
      );
    }
    await client.query('commit');
    sendContractEmail({
      email: legal.billingEmail,
      companyName,
      campaignId,
      contractVersion: legal.contractVersion,
      contractHash: legal.contractHash,
      contractText: legal.contractText,
      acceptedAt: legal.acceptedAt,
      priceCents,
    }).catch((error) => console.error('advertising contract email error', error));
    json(response, 200, {
      success: true,
      campaignId,
      priceCents,
      currency: 'eur',
      stripeConfigured: Boolean(checkout?.url),
      checkoutUrl: checkout?.url || '',
    });
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    console.error('advertising campaigns error', error);
    const status = Number((error as Error & { status?: number })?.status || 500);
    json(response, status >= 400 && status < 600 ? status : 500, { success: false, error: error instanceof Error ? error.message : 'No se pudo crear la campaña.' });
  } finally {
    client.release();
  }
}
