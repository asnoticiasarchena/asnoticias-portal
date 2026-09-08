import type { NewsItem, LatestNewsItem, NewsSourceLink } from '@/mocks/newsData';
import { getRelativeTime } from '@/lib/timeUtils';

export interface DatabasePost {
  id: string;
  legacy_id: string | null;
  slug: string;
  title: string;
  subtitle: string | null;
  summary: string;
  content: string[] | unknown;
  category: NewsItem['category'] | string;
  tags: string[] | null;
  image_url: string | null;
  image_alt: string | null;
  image_caption: string | null;
  author_name: string | null;
  author_id: string | null;
  source_kind: 'manual' | 'automation' | 'import';
  status: 'draft' | 'pending_review' | 'published' | 'scheduled' | 'rejected' | 'archived' | 'cancelled';
  is_breaking: boolean;
  is_featured: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  editorial_meta?: unknown;
  is_premium_locked?: boolean | null;
  has_opinion_access?: boolean | null;
}

function displayDate(value?: string | null) {
  if (!value) return 'Sin fecha';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';
  return getRelativeTime(date);
}

function decodeHtmlEntities(value: unknown): string {
  return String(value || '')
    .replace(/&#(\d+);/g, (match, code) => {
      const parsed = Number.parseInt(code, 10);
      return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : match;
    })
    .replace(/&#x([0-9a-f]+);/gi, (match, code) => {
      const parsed = Number.parseInt(code, 16);
      return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : match;
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&ndash;/g, '-')
    .replace(/&mdash;/g, '-')
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&hellip;/g, '...');
}

function normalizeContent(content: DatabasePost['content']): string[] {
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        const value = decodeHtmlEntities(item)
          .replace(/\r\n?/g, '\n')
          .trim();
        const isStructuredBlock = /^(?:!\[[^\]]*\]\([^)]+\)|\[(?:video|instagram|embed)\]\([^)]+\)|::gallery|#{1,6}\s|>\s|-+\s)/i.test(value);
        return (isStructuredBlock
          ? value.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
          : value.replace(/\s+/g, ' ')
        ).trim();
      })
      .filter((item) => item.length > 0)
      .filter((item) => !/^D-\d+\s*[-–—]/i.test(item));
  }
  return [];
}

function normalizeEditorialMeta(meta: DatabasePost['editorial_meta']): NewsItem['editorialMeta'] | undefined {
  if (!meta || typeof meta !== 'object') return undefined;
  const candidate = meta as Partial<NonNullable<NewsItem['editorialMeta']>>;
  return {
    territory: String(candidate.territory || '').trim() || undefined,
    country: String(candidate.country || 'España'),
    publicationDate: String(candidate.publicationDate || ''),
    publicationTime: String(candidate.publicationTime || ''),
    primarySource: String(candidate.primarySource || ''),
    consultedSources: Array.isArray(candidate.consultedSources) ? candidate.consultedSources.map(String) : [],
    impactedAssets: Array.isArray(candidate.impactedAssets) ? candidate.impactedAssets.map(String) : [],
    impactLevel: candidate.impactLevel || 'Moderado',
    relevance: candidate.relevance || 'Média',
    expectedImpact: String(candidate.expectedImpact || ''),
    affectedMarkets: Array.isArray(candidate.affectedMarkets) ? candidate.affectedMarkets.map(String) : [],
    whyItMatters: String(candidate.whyItMatters || ''),
    impactProbability: String(candidate.impactProbability || ''),
    shortTerm: String(candidate.shortTerm || ''),
    mediumTerm: String(candidate.mediumTerm || ''),
    longTerm: String(candidate.longTerm || ''),
    focusKeyword: String(candidate.focusKeyword || candidate.seoFocusKeyword || '').trim() || undefined,
    metaDescription: String(candidate.metaDescription || '').trim() || undefined,
    seoTitle: String(candidate.seoTitle || '').trim() || undefined,
    sourceGalleryTitle: String(candidate.sourceGalleryTitle || '').trim() || undefined,
    sourceGalleryImages: Array.isArray(candidate.sourceGalleryImages) ? candidate.sourceGalleryImages.map(String).filter(Boolean) : undefined,
    sourceGalleryUrl: String(candidate.sourceGalleryUrl || '').trim() || undefined,
    sourceGalleryImageCount: Number.isFinite(Number(candidate.sourceGalleryImageCount)) ? Number(candidate.sourceGalleryImageCount) : undefined,
    visualReferences: Array.isArray(candidate.visualReferences)
      ? candidate.visualReferences
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const source = item as Record<string, unknown>;
          return {
            label: String(source.label || '').trim() || undefined,
            caption: String(source.caption || '').trim() || undefined,
            sourceUrl: String(source.sourceUrl || '').trim() || undefined,
            imageUrl: String(source.imageUrl || '').trim() || undefined,
            embedKind: String(source.embedKind || '').trim() || undefined,
          };
        })
        .filter(Boolean) as NonNullable<NewsItem['editorialMeta']>['visualReferences']
      : undefined,
  };
}

function normalizeSourceUrl(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function toPortalStorageImageUrl(value: string | null) {
  const raw = String(value || '').trim();
  if (!raw) return '';

  try {
    const url = new URL(raw, 'https://asnoticias.es');
    const marker = '/storage/v1/object/public/post-images/';
    const markerIndex = url.pathname.indexOf(marker);
    if (/\.supabase\.co$/i.test(url.hostname) && markerIndex >= 0) {
      const objectPath = url.pathname.slice(markerIndex + marker.length).replace(/^\/+/, '');
      return `/storage/post-images/${objectPath}`;
    }
    if (url.pathname.startsWith('/storage/post-images/')) {
      return `${url.pathname}${url.search}`;
    }
    return raw;
  } catch {
    return raw;
  }
}

function normalizeSourceName(value: unknown, fallbackUrl: string) {
  const name = decodeHtmlEntities(value).replace(/\s+/g, ' ').trim();
  if (name) return name.slice(0, 80);
  try {
    return new URL(fallbackUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'Fonte';
  }
}

function isInternalEditorialAssetUrl(value: string) {
  try {
    const url = new URL(value);
    return /(?:^|\.)supabase\.co$/i.test(url.hostname)
      && /\/storage\/v1\/object\/public\/(?:post-videos|studio-attachments|studio-attachments-raw|post-images\/manual-suggestions)\//i.test(url.pathname);
  } catch {
    return false;
  }
}

function isNewsGoogleUrl(value: string) {
  try {
    return /(?:^|\.)news\.google\.com$/i.test(new URL(value).hostname);
  } catch {
    return false;
  }
}

function sourceHostname(value: string) {
  try {
    return new URL(value).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

function isPublicReferenceLabel(value: unknown) {
  const label = decodeHtmlEntities(value).replace(/\s+/g, ' ').trim();
  if (!label) return false;
  if (/^material\s+(?:audiovisual|adjunto|remitido|enviado)|anexo|archivo|attachment/i.test(label)) return false;
  if (/^b[uú]squeda\s+(?:secundaria|de contraste)/i.test(label)) return false;
  return true;
}

function normalizeMarkerText(value: unknown) {
  return decodeHtmlEntities(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function booleanLike(value: unknown) {
  if (value === true) return true;
  const normalized = normalizeMarkerText(value);
  return normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'si';
}

function hasReaderContributionMarker(post: DatabasePost) {
  const tagMarksReader = (post.tags || []).some((tag) => {
    const normalized = normalizeMarkerText(tag);
    return normalized === 'del lector'
      || normalized === 'lector'
      || normalized === 'voz vecinal'
      || normalized.includes('sugerencia del lector')
      || normalized.includes('sugerido por lector')
      || normalized.includes('sugerido por lectores');
  });
  if (tagMarksReader) return true;

  if (!post.editorial_meta || typeof post.editorial_meta !== 'object') return false;
  const meta = post.editorial_meta as Record<string, unknown>;
  if (
    booleanLike(meta.suggestedByAudience)
    || Boolean(meta.publicSuggestionId || meta.public_suggestion_id || meta.public_news_suggestion_id || meta.sourcePublicSuggestionId)
  ) {
    return true;
  }

  return [
    meta.audienceSuggestionChip,
    meta.audienceSuggestionText,
    meta.sourceLabel,
    meta.source_label,
    meta.origin,
    meta.source,
  ].some((value) => {
    const normalized = normalizeMarkerText(value);
    return normalized === 'del lector'
      || normalized === 'voz vecinal'
      || normalized.includes('sugerencia enviada por lector')
      || normalized.includes('sugerido por lector')
      || normalized.includes('sugerido por lectores');
  });
}

function extractSourceLinks(meta: DatabasePost['editorial_meta']): NewsSourceLink[] {
  if (!meta || typeof meta !== 'object') return [];
  const candidate = meta as Record<string, unknown>;
  const links: NewsSourceLink[] = [];
  const seen = new Set<string>();
  const seenHosts = new Set<string>();

  const addLink = (name: unknown, url: unknown) => {
    const normalizedUrl = normalizeSourceUrl(url);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    const host = sourceHostname(normalizedUrl);
    if (!host || seenHosts.has(host)) return;
    if (isInternalEditorialAssetUrl(normalizedUrl)) return;
    if (isNewsGoogleUrl(normalizedUrl)) return;
    if (!isPublicReferenceLabel(name)) return;
    seen.add(normalizedUrl);
    seenHosts.add(host);
    links.push({
      name: normalizeSourceName(name, normalizedUrl),
      url: normalizedUrl,
    });
  };

  addLink(candidate.primarySource, candidate.primaryUrl);
  addLink('Referencia original', candidate.originalLink);

  const consultedSources = Array.isArray(candidate.consultedSources) ? candidate.consultedSources : [];
  for (const source of consultedSources) {
    if (typeof source === 'string') {
      addLink(source, source);
    } else if (source && typeof source === 'object') {
      const sourceObject = source as Record<string, unknown>;
      addLink(sourceObject.name || sourceObject.title || sourceObject.sourceName, sourceObject.url || sourceObject.link);
    }
  }

  return links.slice(0, 8);
}

export function postToNewsItem(post: DatabasePost): NewsItem {
  return {
    id: post.legacy_id || post.id,
    slug: post.slug,
    title: decodeHtmlEntities(post.title),
    subtitle: post.subtitle || undefined,
    summary: decodeHtmlEntities(post.summary),
    content: normalizeContent(post.content),
    category: post.category as NewsItem['category'],
    imageUrl: toPortalStorageImageUrl(post.image_url),
    imageAlt: post.image_alt || undefined,
    imageCaption: post.image_caption || undefined,
    time: displayDate(post.published_at || post.created_at),
    publishedAt: post.published_at || post.created_at,
    author: post.author_name || 'Redacción',
    authorId: post.author_id || undefined,
    sourceKind: post.source_kind,
    status: post.status,
    tags: post.tags || [],
    isBreaking: post.is_breaking,
    isFeatured: post.is_featured,
    isReaderContribution: hasReaderContributionMarker(post),
    isPremiumLocked: Boolean(post.is_premium_locked),
    hasOpinionAccess: Boolean(post.has_opinion_access),
    inlineImages: {},
    sourceLinks: extractSourceLinks(post.editorial_meta),
    editorialMeta: normalizeEditorialMeta(post.editorial_meta),
  };
}

export function newsToLatestItems(items: NewsItem[]): LatestNewsItem[] {
  return items.slice(0, 80).map((item, index) => ({
    id: `ln-db-${index}-${item.id}`,
    newsId: item.id,
    title: item.title,
    publishedAt: item.publishedAt,
  }));
}
