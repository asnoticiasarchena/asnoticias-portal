import type pg from 'pg';

export interface AdvertisingSponsorPlacement {
  assignmentId: string;
  campaignId: string;
  sponsorId: string;
  companyName: string;
  tagline: string;
  logoUrl: string;
  assetUrl?: string;
  squareAssetUrl?: string;
  targetUrl: string;
  disclosure: string;
  placement: string;
  campaignName: string;
  productType?: 'contextual' | 'fixed' | 'bundle';
}

export interface AdvertisingPostLike {
  id?: string;
  slug?: string;
  title?: string;
  summary?: string;
  category?: string;
  tags?: string[] | string | null;
  editorial_meta?: Record<string, unknown> | null;
  editorialMeta?: Record<string, unknown> | null;
  is_breaking?: boolean;
  isBreaking?: boolean;
}

export const ADVERTISING_CATEGORIES = [
  { slug: 'noticias', label: 'Noticias' },
  { slug: 'cultura', label: 'Cultura' },
  { slug: 'musica', label: 'Música' },
  { slug: 'deporte', label: 'Deporte' },
  { slug: 'salud', label: 'Salud' },
  { slug: 'educacion', label: 'Educación' },
  { slug: 'tecnologia', label: 'Tecnología' },
  { slug: 'comercio', label: 'Comercio' },
  { slug: 'entretenimiento', label: 'Entretenimiento' },
  { slug: 'empresas', label: 'Empresas' },
  { slug: 'economia', label: 'Economía' },
  { slug: 'agro', label: 'Agro' },
  { slug: 'juegos', label: 'Juegos' },
  { slug: 'curiosidade', label: 'Curiosidad' },
];

export const ADVERTISING_TERRITORIES = [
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

export const ADVERTISING_BLOCKED_CATEGORIES = ['sucesos', 'politica', 'opinion', 'opiniao'];

const SENSITIVE_AD_PATTERN = /\b(muere|muerte|fallece|fallecido|cad[aá]ver|accidente|atropello|herid[oa]s?|detenid[oa]s?|arrestad[oa]s?|agresi[oó]n|violencia|maltrato|violaci[oó]n|robo|atraco|incendio|desaparecid[oa]|emergencia|112|guardia civil|polic[ií]a|tribunal|juzgado|condena|denuncia|alerta (?:roja|naranja)|DANA|temporal)\b/i;
const SPONSOR_COMPANY_NAME_MAX_LENGTH = 24;
const SPONSOR_TAGLINE_MAX_LENGTH = 36;

function compactText(value: unknown, maxLength = 500) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function normalizeAdvertisingKey(value: unknown) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeAdvertisingSlug(value: unknown) {
  return normalizeAdvertisingKey(value).replace(/\s+/g, '-').slice(0, 80);
}

export function advertisingPostTags(post: AdvertisingPostLike): string[] {
  if (Array.isArray(post.tags)) return post.tags.map((tag) => compactText(tag, 80)).filter(Boolean);
  if (typeof post.tags === 'string') {
    try {
      const parsed = JSON.parse(post.tags);
      if (Array.isArray(parsed)) return parsed.map((tag) => compactText(tag, 80)).filter(Boolean);
    } catch {
      return post.tags.split(',').map((tag) => compactText(tag, 80)).filter(Boolean);
    }
  }
  return [];
}

export function advertisingPostTerritory(post: AdvertisingPostLike) {
  const meta = (post.editorial_meta || post.editorialMeta || {}) as Record<string, unknown>;
  return compactText(meta.territory, 80);
}

export function isSensitiveForAdvertising(post: AdvertisingPostLike) {
  const category = normalizeAdvertisingSlug(post.category);
  if (ADVERTISING_BLOCKED_CATEGORIES.includes(category)) return true;
  if (post.is_breaking || post.isBreaking) return true;
  const haystack = [
    post.title,
    post.summary,
    post.category,
    ...advertisingPostTags(post),
  ].map((item) => compactText(item, 1000)).join(' ');
  return SENSITIVE_AD_PATTERN.test(haystack);
}

export function demoArtalyPlacement(post?: AdvertisingPostLike): AdvertisingSponsorPlacement | null {
  if (post && isSensitiveForAdvertising(post)) return null;
  return {
    assignmentId: 'demo-artaly-assignment',
    campaignId: 'demo-artaly-campaign',
    sponsorId: 'demo-artaly-sponsor',
    companyName: 'Artaly Energy',
    tagline: 'Paga menos en tus suministros',
    logoUrl: '/sponsors/artali-energy.png',
    assetUrl: '/storage/post-images/sponsors/artali-energy/ad-horizontal-20260825-v2.jpg',
    squareAssetUrl: '/storage/post-images/sponsors/artali-energy/ad-square-20260825-v2.jpg',
    targetUrl: 'https://api.whatsapp.com/send/?phone=34656985900&text=Hola%2C+vengo+del+portal+AS+Noticias.+Me+pongo+en+contacto+en+respuesta+al+anuncio+de+Artaly+Energy.+Me+gustar%C3%ADa+que+revisaran+mis+facturas+de+suministros+para+saber+si+puedo+ahorrar.+%C2%BFPodr%C3%ADan+darme+m%C3%A1s+informaci%C3%B3n%3F&type=phone_number&app_absent=0',
    disclosure: 'Patrocinado',
    placement: 'article_context',
    campaignName: 'Cota contextual Artaly',
    productType: 'fixed',
  };
}

function rowToPlacement(row: Record<string, unknown>): AdvertisingSponsorPlacement {
  return {
    assignmentId: String(row.assignment_id || row.id || ''),
    campaignId: String(row.campaign_id || ''),
    sponsorId: String(row.sponsor_id || ''),
    companyName: compactText(row.company_name, SPONSOR_COMPANY_NAME_MAX_LENGTH),
    tagline: compactText(row.tagline, SPONSOR_TAGLINE_MAX_LENGTH),
    logoUrl: compactText(row.logo_url, 800),
    assetUrl: compactText(row.asset_url, 900) || undefined,
    squareAssetUrl: compactText(row.square_asset_url, 900) || undefined,
    targetUrl: compactText(row.target_url, 900),
    disclosure: advertisingDisclosure(row.disclosure),
    placement: compactText(row.placement, 80) || 'article_context',
    campaignName: compactText(row.campaign_name, 160),
    productType: compactText(row.product_type, 20) === 'fixed'
      ? 'fixed'
      : compactText(row.product_type, 20) === 'bundle'
        ? 'bundle'
        : 'contextual',
  };
}

function advertisingDisclosure(value: unknown) {
  const clean = compactText(value, 80);
  if (!clean || /^con el apoyo de$/i.test(clean) || /^patrocinado por$/i.test(clean)) return 'Patrocinado';
  return clean;
}

export async function resolveFixedSponsorPlacements(
  client: pg.PoolClient,
  placement: 'home' | 'article',
  limit = 12,
) {
  const safeLimit = Math.max(1, Math.min(24, Math.floor(limit)));
  const { rows } = await client.query(
    `
    select
      '' as assignment_id,
      $1 as placement,
      campaign.id as campaign_id,
      campaign.name as campaign_name,
      sponsor.id as sponsor_id,
      sponsor.company_name,
      sponsor.logo_url,
      sponsor.tagline,
      sponsor.target_url,
      coalesce(campaign.metadata->>'disclosure', 'Publicidad') as disclosure,
      case
        when $1 = 'article' then coalesce(campaign.metadata->>'adArticleImageUrl', campaign.metadata->>'adSquareImageUrl', campaign.metadata->>'adImageUrl', '')
        else coalesce(campaign.metadata->>'adHomeImageUrl', campaign.metadata->>'adImageUrl', campaign.metadata->>'adArticleImageUrl', campaign.metadata->>'adSquareImageUrl', '')
      end as asset_url,
      case
        when $1 = 'article' then coalesce(campaign.metadata->>'adArticleImageUrl', campaign.metadata->>'adSquareImageUrl', campaign.metadata->>'adImageUrl', '')
        else coalesce(campaign.metadata->>'adHomeImageUrl', campaign.metadata->>'adImageUrl', campaign.metadata->>'adArticleImageUrl', campaign.metadata->>'adSquareImageUrl', '')
      end as square_asset_url,
      case
        when coalesce(campaign.metadata->>'productType', '') in ('fixed', 'bundle') then campaign.metadata->>'productType'
        when coalesce(campaign.metadata->'productTypes', '[]'::jsonb) ? 'fixed' then 'fixed'
        when coalesce(campaign.metadata->>'productType', '') = ''
          and case
            when jsonb_typeof(coalesce(campaign.metadata->'productTypes', '[]'::jsonb)) = 'array'
              then jsonb_array_length(coalesce(campaign.metadata->'productTypes', '[]'::jsonb))
            else 0
          end = 0
          and coalesce(campaign.metadata->'premiumPlacements', '[]'::jsonb) ? $1
          then 'fixed'
        else 'contextual'
      end as product_type,
      campaign.priority,
      campaign.last_served_at
    from public.advertising_campaigns campaign
    join public.advertising_sponsors sponsor on sponsor.id = campaign.sponsor_id
    where campaign.status = 'active'
      and campaign.payment_status in ('paid', 'manual')
      and sponsor.status = 'active'
      and now() between campaign.starts_at and campaign.ends_at
      and (
        coalesce(campaign.metadata->>'productType', '') in ('fixed', 'bundle')
        or coalesce(campaign.metadata->'productTypes', '[]'::jsonb) ? 'fixed'
        or (
          coalesce(campaign.metadata->>'productType', '') = ''
          and case
            when jsonb_typeof(coalesce(campaign.metadata->'productTypes', '[]'::jsonb)) = 'array'
              then jsonb_array_length(coalesce(campaign.metadata->'productTypes', '[]'::jsonb))
            else 0
          end = 0
          and coalesce(campaign.metadata->'premiumPlacements', '[]'::jsonb) ? $1
        )
      )
      and coalesce(campaign.metadata->'premiumPlacements', '[]'::jsonb) ? $1
    order by
      campaign.priority desc,
      campaign.last_served_at asc nulls first,
      campaign.created_at asc
    limit $2::int
    `,
    [placement, safeLimit],
  );
  return rows.map(rowToPlacement);
}

export async function resolveFixedSponsorPlacement(
  client: pg.PoolClient,
  placement: 'home' | 'article',
) {
  const placements = await resolveFixedSponsorPlacements(client, placement, 1);
  return placements[0] || null;
}

async function existingAssignment(client: pg.PoolClient, postId: string, placement: string) {
  const { rows } = await client.query(
    `
    select
      assignment.id as assignment_id,
      assignment.placement,
      campaign.id as campaign_id,
      campaign.name as campaign_name,
      sponsor.id as sponsor_id,
      sponsor.company_name,
      sponsor.logo_url,
      sponsor.tagline,
      sponsor.target_url,
      coalesce(campaign.metadata->>'disclosure', 'Patrocinado') as disclosure
    from public.advertising_post_assignments assignment
    join public.advertising_campaigns campaign on campaign.id = assignment.campaign_id
    join public.advertising_sponsors sponsor on sponsor.id = campaign.sponsor_id
    where assignment.post_id = $1::uuid
      and assignment.placement = $2
      and campaign.status = 'active'
      and campaign.payment_status in ('paid', 'manual')
      and sponsor.status = 'active'
      and now() between campaign.starts_at and campaign.ends_at
    limit 1
    `,
    [postId, placement],
  );
  return rows[0] ? rowToPlacement(rows[0]) : null;
}

export async function resolveContextualSponsorForPost(
  client: pg.PoolClient,
  post: AdvertisingPostLike,
  options: { assign?: boolean; placement?: string } = {},
) {
  const postId = compactText(post.id, 80);
  if (!postId || isSensitiveForAdvertising(post)) return null;
  const placement = options.placement || 'article_context';
  const already = await existingAssignment(client, postId, placement);
  if (already || options.assign === false) return already;

  const category = normalizeAdvertisingSlug(post.category || 'noticias');
  const territory = advertisingPostTerritory(post);
  const territoryKey = normalizeAdvertisingKey(territory);

  const { rows } = await client.query(
    `
    select
      campaign.id as campaign_id,
      campaign.name as campaign_name,
      sponsor.id as sponsor_id,
      sponsor.company_name,
      sponsor.logo_url,
      sponsor.tagline,
      sponsor.target_url,
      coalesce(campaign.metadata->>'disclosure', 'Patrocinado') as disclosure,
      campaign.priority,
      campaign.weight,
      campaign.delivered_posts,
      campaign.last_served_at
    from public.advertising_campaigns campaign
    join public.advertising_sponsors sponsor on sponsor.id = campaign.sponsor_id
    where campaign.status = 'active'
      and campaign.payment_status in ('paid', 'manual')
      and sponsor.status = 'active'
      and now() between campaign.starts_at and campaign.ends_at
      and (
        coalesce(campaign.metadata->>'productType', '') in ('contextual', 'bundle')
        or coalesce(campaign.metadata->'productTypes', '[]'::jsonb) ? 'contextual'
        or (
          coalesce(campaign.metadata->>'productType', '') = ''
          and case
            when jsonb_typeof(coalesce(campaign.metadata->'productTypes', '[]'::jsonb)) = 'array'
              then jsonb_array_length(coalesce(campaign.metadata->'productTypes', '[]'::jsonb))
            else 0
          end = 0
          and not (coalesce(campaign.metadata->'premiumPlacements', '[]'::jsonb) ?| array['home', 'article'])
          and nullif(campaign.metadata->>'adImageUrl', '') is null
          and nullif(campaign.metadata->>'adHomeImageUrl', '') is null
          and nullif(campaign.metadata->>'adArticleImageUrl', '') is null
          and nullif(campaign.metadata->>'adSquareImageUrl', '') is null
        )
      )
      and not ($1 = any(campaign.excluded_categories))
      and (campaign.max_posts is null or campaign.delivered_posts < campaign.max_posts)
      and (cardinality(campaign.categories) = 0 or $1 = any(campaign.categories))
      and (
        cardinality(campaign.territories) = 0
        or $2 = any(campaign.territories)
        or $3 = any(campaign.territories)
      )
      and (
        campaign.block_sensitive = false
        or not public.asnoticias_post_is_sensitive_for_ads($1, $4, $5, $6::text[])
      )
    order by
      campaign.priority desc,
      ((campaign.delivered_posts + 1)::numeric / greatest(campaign.weight, 1)) asc,
      campaign.last_served_at asc nulls first,
      campaign.created_at asc
    limit 1
    `,
    [
      category,
      territory,
      territoryKey,
      compactText(post.title, 500),
      compactText(post.summary, 1000),
      advertisingPostTags(post),
    ],
  );

  const candidate = rows[0];
  if (!candidate) return null;

  const inserted = await client.query(
    `
    insert into public.advertising_post_assignments (post_id, campaign_id, placement)
    values ($1::uuid, $2::uuid, $3)
    on conflict (post_id, placement) do nothing
    returning id
    `,
    [postId, candidate.campaign_id, placement],
  );

  if (!inserted.rows[0]) return existingAssignment(client, postId, placement);

  await client.query(
    `
    update public.advertising_campaigns
    set delivered_posts = delivered_posts + 1,
        last_served_at = now(),
        updated_at = now()
    where id = $1::uuid
    `,
    [candidate.campaign_id],
  );

  return rowToPlacement({
    ...candidate,
    assignment_id: inserted.rows[0].id,
    placement,
  });
}

export async function trackAdvertisingEvent(
  client: pg.PoolClient,
  event: {
    assignmentId?: string;
    campaignId?: string;
    postId?: string;
    eventType: 'impression' | 'click' | 'social_render' | 'reel_render';
    source?: string;
    href?: string;
    pagePath?: string;
    metadata?: Record<string, unknown>;
  },
) {
  await client.query(
    `
    insert into public.advertising_events (
      assignment_id, campaign_id, post_id, event_type, source, href, page_path, metadata
    )
    values (
      nullif($1, '')::uuid,
      nullif($2, '')::uuid,
      nullif($3, '')::uuid,
      $4,
      nullif($5, ''),
      nullif($6, ''),
      nullif($7, ''),
      $8::jsonb
    )
    `,
    [
      event.assignmentId || '',
      event.campaignId || '',
      event.postId || '',
      event.eventType,
      compactText(event.source, 100),
      compactText(event.href, 900),
      compactText(event.pagePath, 500),
      JSON.stringify(event.metadata || {}),
    ],
  );
  if (event.campaignId && event.eventType === 'impression') {
    await client.query('update public.advertising_campaigns set delivered_impressions = delivered_impressions + 1 where id = $1::uuid', [event.campaignId]);
  }
  if (event.campaignId && event.eventType === 'click') {
    await client.query('update public.advertising_campaigns set delivered_clicks = delivered_clicks + 1 where id = $1::uuid', [event.campaignId]);
  }
}
