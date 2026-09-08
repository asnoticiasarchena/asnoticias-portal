import pg from 'pg';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';

const { Pool } = pg;

const PORTAL_URL = 'https://asnoticias.es';
const DEFAULT_SHARE_IMAGE = `${PORTAL_URL}/og/portal-share.png`;
const DEFAULT_DESCRIPTION = 'Noticias, actualidad y servicio local de Archena, Valle de Ricote, Murcia, sucesos, deporte, salud, comercio y fiestas.';
const DEFAULT_KEYWORDS = 'AS Noticias, Archena, Valle de Ricote, Región de Murcia, Murcia, actualidad local, sucesos, deporte, salud, comercio, fiestas, agenda cultural';
const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL');
const supabaseKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'VITE_PUBLIC_SUPABASE_ANON_KEY');

const pool = databaseUrl
  ? new Pool({
    ...pgPoolConfig(databaseUrl),
    max: 2,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 8000,
  })
  : null;

interface SharePost {
  slug: string;
  title: string;
  summary: string | null;
  category: string | null;
  tags: string[] | null;
  content: unknown;
  image_url: string | null;
  image_alt: string | null;
  author_name: string | null;
  editorial_meta: Record<string, unknown> | null;
  published_at: string | null;
  updated_at: string | null;
  created_at: string | null;
}

function firstQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function escapeHtml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttribute(value: string) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

function stripHtml(value: string) {
  return String(value || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(value: string, maxLength = 180) {
  const clean = stripHtml(value);
  if (clean.length <= maxLength) return clean;
  const sliced = clean.slice(0, maxLength);
  return sliced.slice(0, Math.max(sliced.lastIndexOf(' '), 80)).trim();
}

function renderInlineFallbackMarkdown(value: string) {
  const text = String(value || '');
  const pattern = /(?<!!)\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)/g;
  let html = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    html += escapeHtml(text.slice(lastIndex, match.index));
    const label = match[1];
    const href = cleanFallbackHref(match[2]);
    html += `<a href="${escapeAttribute(href)}" style="color:#087ea4;font-weight:700;text-decoration:underline;text-underline-offset:3px">${escapeHtml(label)}</a>`;
    lastIndex = pattern.lastIndex;
  }
  html += escapeHtml(text.slice(lastIndex));
  return html;
}

function renderFallbackMarkdownImage(value: string) {
  const imageOnly = String(value || '').match(/^!\[([^\]]*)\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)$/);
  if (!imageOnly) return '';

  const alt = imageOnly[1] || 'Imagen de la noticia';
  const src = cleanFallbackHref(imageOnly[2]);
  if (!/^https?:\/\//i.test(src) && !src.startsWith('/')) return '';

  return `<figure itemprop="articleBody" style="margin:36px 0">
    <img src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}" loading="lazy" style="width:100%;height:auto;display:block;border-radius:14px" />
    <figcaption style="font-size:14px;line-height:1.45;margin:10px 0 0;color:#737373">${escapeHtml(alt)}</figcaption>
  </figure>`;
}

function cleanFallbackHref(value: string) {
  const rawHref = String(value || '').trim();
  const nestedInternalHref = rawHref.match(/https:\/\/asnoticias\.es\/noticia\/[a-z0-9-]+/i)?.[0] || '';
  return /[\[\]()]/.test(rawHref) && nestedInternalHref ? nestedInternalHref : rawHref;
}

function renderFallbackGallery(value: string, post: SharePost) {
  const isSourceGallery = String(value || '').trim() === '::gallery source';
  const match = String(value || '').match(/^::gallery\s+(.+)$/s);
  if (!isSourceGallery && !match?.[1]) return '';

  try {
    const meta = post.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
    const parsed = isSourceGallery
      ? {
        title: meta.sourceGalleryTitle ? String(meta.sourceGalleryTitle) : 'Galería de fotos',
        credit: meta.primarySource ? `Fotos: ${String(meta.primarySource)}` : '',
        images: Array.isArray(meta.sourceGalleryImages)
          ? meta.sourceGalleryImages.map((url, index) => ({
            url,
            alt: `${post.title} - foto ${index + 1}`,
          }))
          : [],
      }
      : JSON.parse(match?.[1] || '{}');
    const images = Array.isArray(parsed.images)
      ? parsed.images
          .filter((image) => image?.url && /^https:\/\//i.test(String(image.url)))
          .map((image) => ({
            url: String(image.url),
            alt: String(image.alt || parsed.title || 'Foto de la noticia'),
          }))
      : [];
    if (!images.length) return '';

    const title = String(parsed.title || 'Galería de fotos');
    const credit = String(parsed.credit || '');
    const preview = images.slice(0, 4);
    const remaining = Math.max(images.length - preview.length, 0);
    const items = preview.map((image, index) => {
      const overlay = index === preview.length - 1 && remaining > 0
        ? `<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.52);color:#fff;font-size:38px;font-weight:800">+${remaining}</span>`
        : '';
      return `<div style="position:relative;display:block;aspect-ratio:4/3;overflow:hidden;background:#f4f4f5">
        <img src="${escapeAttribute(image.url)}" alt="${escapeAttribute(image.alt)}" loading="${index === 0 ? 'eager' : 'lazy'}" style="width:100%;height:100%;object-fit:cover" />
        ${overlay}
      </div>`;
    }).join('');

    return `<section itemprop="articleBody" style="margin:42px 0">
      <div style="display:flex;align-items:end;justify-content:space-between;gap:16px;margin:0 0 14px">
        <div>
          <h2 style="font-size:28px;line-height:1.18;margin:0 0 4px">${escapeHtml(title)}</h2>
          ${credit ? `<p style="font-size:14px;line-height:1.45;margin:0;color:#737373">${escapeHtml(credit)}</p>` : ''}
        </div>
        <span style="font-size:14px;font-weight:700;color:#087ea4;white-space:nowrap">${images.length} fotos</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;overflow:hidden;border-radius:14px">${items}</div>
    </section>`;
  } catch {
    return '';
  }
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
    .replace(/&ndash;|&mdash;/g, '-')
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&hellip;/g, '...');
}

function normalizeContent(content: unknown) {
  if (!Array.isArray(content)) return [];
  return content
    .map((item) => decodeHtmlEntities(item)
      .replace(/\r\n?/g, '\n')
      .replace(/\s+/g, ' ')
      .trim())
    .filter((item) => item.length > 0)
    .filter((item) => !/^D-\d+\s*[-–—]/i.test(item))
    .slice(0, 24);
}

function toIsoDate(value: unknown) {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function toAbsoluteUrl(value: string | null | undefined, fallback = DEFAULT_SHARE_IMAGE) {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  try {
    return new URL(raw, PORTAL_URL).toString();
  } catch {
    return fallback;
  }
}

function toPortalImageUrl(value: string | null | undefined, fallback = '') {
  const raw = String(value || '').trim();
  if (!raw) return fallback;

  try {
    const url = new URL(raw, PORTAL_URL);
    const marker = '/storage/v1/object/public/post-images/';
    const markerIndex = url.pathname.indexOf(marker);
    if (/\.supabase\.co$/i.test(url.hostname) && markerIndex >= 0) {
      const objectPath = url.pathname.slice(markerIndex + marker.length).replace(/^\/+/, '');
      return `${PORTAL_URL}/storage/post-images/${objectPath}`;
    }
    if (url.origin === PORTAL_URL && url.pathname.startsWith('/storage/post-images/')) {
      return `${PORTAL_URL}${url.pathname}`;
    }
    return url.toString();
  } catch {
    return raw.startsWith('/storage/post-images/') ? `${PORTAL_URL}${raw}` : raw;
  }
}

function toShareImageUrl(value: string | null | undefined) {
  return toAbsoluteUrl(toPortalImageUrl(value, ''), DEFAULT_SHARE_IMAGE);
}

function removeHeadTag(html: string, attr: 'name' | 'property' | 'rel', value: string) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagName = attr === 'rel' ? 'link' : 'meta';
  const pattern = new RegExp(`<${tagName}\\b[^>]*\\s${attr}=["']${escaped}["'][^>]*>\\s*`, 'gi');
  return html.replace(pattern, '');
}

function injectHead(html: string, tags: string[], title: string) {
  const removableMetaNames = ['title', 'description', 'keywords', 'author', 'robots', 'googlebot', 'googlebot-news', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'];
  const removableProperties = [
    'og:type',
    'og:url',
    'og:title',
    'og:description',
    'og:image',
    'og:image:secure_url',
    'og:image:width',
    'og:image:height',
    'og:image:alt',
    'og:site_name',
    'og:locale',
    'article:published_time',
    'article:modified_time',
    'article:author',
    'article:section',
  ];
  let nextHtml = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  for (const name of removableMetaNames) nextHtml = removeHeadTag(nextHtml, 'name', name);
  for (const property of removableProperties) nextHtml = removeHeadTag(nextHtml, 'property', property);
  nextHtml = removeHeadTag(nextHtml, 'rel', 'canonical');
  return nextHtml.replace('</head>', `    ${tags.join('\n    ')}\n  </head>`);
}

function injectRoot(html: string, body: string) {
  return html.replace('<div id="root"></div>', `<div id="root">${body}</div>`);
}

async function fetchIndexHtml(request) {
  const host = request.headers.host || new URL(PORTAL_URL).host;
  const protocol = request.headers['x-forwarded-proto'] || 'https';
  const origin = `${protocol}://${host}`;
  const indexResponse = await fetch(`${origin}/index.html`, {
    headers: { Accept: 'text/html' },
  });
  if (!indexResponse.ok) throw new Error(`index.html ${indexResponse.status}`);
  return indexResponse.text();
}

async function fetchPost(slug: string): Promise<SharePost | null> {
  if (!slug) return null;
  let supabaseRestError: unknown = null;

  if (supabaseUrl && supabaseKey) {
    try {
      const url = new URL('/rest/v1/posts', supabaseUrl);
      url.searchParams.set('select', 'slug,title,summary,category,tags,content,image_url,image_alt,author_name,editorial_meta,published_at,updated_at,created_at');
      url.searchParams.set('slug', `eq.${slug}`);
      url.searchParams.set('status', 'eq.published');
      url.searchParams.set('deleted_at', 'is.null');
      url.searchParams.set('limit', '1');
      const result = await fetch(url.toString(), {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Accept: 'application/json',
        },
      });
      if (!result.ok) throw new Error(`Supabase REST ${result.status}: ${await result.text()}`);
      const rows = await result.json();
      return Array.isArray(rows) ? rows[0] || null : null;
    } catch (error) {
      supabaseRestError = error;
      console.error('news-page supabase rest error', error);
    }
  }

  if (!pool) {
    if (supabaseRestError) throw supabaseRestError;
    return null;
  }
  try {
    const { rows } = await pool.query(
      `
      select
        slug,
        title,
        summary,
        category,
        tags,
        content,
        image_url,
        image_alt,
        author_name,
        editorial_meta,
        published_at,
        updated_at,
        created_at
      from public.posts
      where slug = $1
        and status = 'published'::public.post_status
        and deleted_at is null
        and (published_at is null or published_at <= now())
      limit 1
      `,
      [slug],
    );
    return rows[0] || null;
  } catch (error) {
    console.error('news-page postgres fallback error', error);
    if (supabaseRestError) throw supabaseRestError;
    throw error;
  }
}

function buildArticleJsonLd(post: SharePost, canonicalUrl: string, imageUrl: string, description: string) {
  const publishedAt = toIsoDate(post.published_at || post.created_at) || new Date().toISOString();
  const modifiedAt = toIsoDate(post.updated_at || post.published_at || post.created_at) || publishedAt;
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: post.title,
    description,
    image: [imageUrl],
    datePublished: publishedAt,
    dateModified: modifiedAt,
    author: {
      '@type': 'Person',
      name: post.author_name || 'Redacción',
    },
    publisher: {
      '@type': 'NewsMediaOrganization',
      name: 'AS Noticias',
      url: PORTAL_URL,
      logo: {
        '@type': 'ImageObject',
        url: `${PORTAL_URL}/brand/asnoticias-logo-positive.png`,
      },
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': canonicalUrl,
    },
    url: canonicalUrl,
    articleSection: post.category || 'AS Noticias',
    keywords: post.tags || [],
    inLanguage: 'es-ES',
    isAccessibleForFree: true,
    thumbnailUrl: imageUrl,
    copyrightHolder: {
      '@type': 'Organization',
      name: 'AS Noticias',
    },
  };
}

function buildShareTags(post: SharePost | null, slug: string) {
  const canonicalUrl = post ? `${PORTAL_URL}/noticia/${post.slug}` : `${PORTAL_URL}/noticias`;
  const title = post ? `${post.title} — AS Noticias` : 'Cargando noticia — AS Noticias';
  const description = post ? truncate(post.summary || post.title) : 'Estamos buscando la noticia solicitada en AS Noticias.';
  const imageUrl = toShareImageUrl(post?.image_url);
  const imageWidth = post?.image_url ? '1536' : '1200';
  const imageHeight = post?.image_url ? '864' : '630';
  const imageAlt = post?.image_alt || post?.title || 'AS Noticias';
  const publishedAt = toIsoDate(post?.published_at || post?.created_at);
  const modifiedAt = toIsoDate(post?.updated_at || post?.published_at || post?.created_at) || publishedAt;
  const tags = [
    `<meta name="title" content="${escapeHtml(title)}" />`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<meta name="keywords" content="${escapeHtml(post?.tags?.join(', ') || DEFAULT_KEYWORDS)}" />`,
    `<meta name="author" content="${escapeHtml(post?.author_name || 'AS Noticias')}" />`,
    post
      ? '<meta name="robots" content="index, follow, max-image-preview:large" />'
      : '<meta name="robots" content="noindex, follow" />',
    post
      ? '<meta name="googlebot" content="index, follow, max-image-preview:large" />'
      : '<meta name="googlebot" content="noindex, follow" />',
    post
      ? '<meta name="googlebot-news" content="index, follow, max-image-preview:large" />'
      : '<meta name="googlebot-news" content="noindex, follow" />',
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:type" content="${post ? 'article' : 'website'}" />`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${escapeHtml(imageUrl)}" />`,
    `<meta property="og:image:secure_url" content="${escapeHtml(imageUrl)}" />`,
    `<meta property="og:image:width" content="${imageWidth}" />`,
    `<meta property="og:image:height" content="${imageHeight}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />`,
    '<meta property="og:site_name" content="AS Noticias" />',
    '<meta property="og:locale" content="es_ES" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeHtml(post?.title || 'AS Noticias')}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(imageUrl)}" />`,
    '<link rel="alternate" type="application/rss+xml" title="AS Noticias" href="https://asnoticias.es/feed.xml" />',
  ];

  if (post) {
    if (publishedAt) tags.push(`<meta property="article:published_time" content="${escapeHtml(publishedAt)}" />`);
    if (modifiedAt) tags.push(`<meta property="article:modified_time" content="${escapeHtml(modifiedAt)}" />`);
    tags.push(`<meta property="article:author" content="${escapeHtml(post.author_name || 'Redacción')}" />`);
    if (post.category) tags.push(`<meta property="article:section" content="${escapeHtml(post.category)}" />`);
    tags.push(`<script type="application/ld+json">${JSON.stringify(buildArticleJsonLd(post, canonicalUrl, imageUrl, description))}</script>`);
  }

  return { tags, title };
}

function buildFallbackArticle(post: SharePost | null, slug: string) {
  if (!post) {
    return `<main class="seo-fallback" aria-busy="true" aria-label="Cargando noticia" style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fbfaf7;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#171717">
      <div style="display:flex;flex-direction:column;align-items:center;gap:20px;padding:32px;text-align:center">
        <img src="/brand/asnoticias-logo-dark.png" alt="AS Noticias" style="height:56px;width:auto;max-width:180px;object-fit:contain" />
        <span aria-hidden="true" style="display:block;width:32px;height:32px;border-radius:999px;border:2px solid #e6e0d7;border-top-color:#087ea4;animation:asnoticias-spin .8s linear infinite"></span>
        <p style="margin:0;font-size:15px;font-weight:700;color:#6b6258">Cargando noticia...</p>
      </div>
      <style>@keyframes asnoticias-spin{to{transform:rotate(360deg)}}</style>
      <span hidden>${escapeHtml(slug)}</span>
    </main>`;
  }

  const canonicalUrl = `${PORTAL_URL}/noticia/${post.slug}`;
  const imageUrl = toShareImageUrl(post.image_url);
  const description = truncate(post.summary || post.title, 220);
  const paragraphs = normalizeContent(post.content);
  const publishedAt = toIsoDate(post.published_at || post.created_at);
  const articleBody = paragraphs.length
    ? paragraphs.map((paragraph) => {
      const gallery = renderFallbackGallery(paragraph, post);
      if (gallery) return gallery;
      const image = renderFallbackMarkdownImage(paragraph);
      if (image) return image;
      if (paragraph.startsWith('## ')) {
        return `<h2 itemprop="articleBody" style="font-size:28px;line-height:1.18;margin:42px 0 16px">${escapeHtml(paragraph.slice(3).trim())}</h2>`;
      }
      if (paragraph.startsWith('### ')) {
        return `<h3 itemprop="articleBody" style="font-size:23px;line-height:1.22;margin:34px 0 12px">${escapeHtml(paragraph.slice(4).trim())}</h3>`;
      }
      return `<p itemprop="articleBody" style="font-size:18px;line-height:1.72;margin:0 0 22px">${renderInlineFallbackMarkdown(paragraph)}</p>`;
    }).join('\n')
    : `<p itemprop="articleBody" style="font-size:18px;line-height:1.72;margin:0 0 22px">${escapeHtml(description)}</p>`;

  return `<main class="seo-fallback" style="max-width:900px;margin:48px auto;padding:0 20px;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#171717">
    <article itemscope itemtype="https://schema.org/NewsArticle">
      <meta itemprop="mainEntityOfPage" content="${escapeHtml(canonicalUrl)}" />
      <meta itemprop="datePublished" content="${escapeHtml(publishedAt)}" />
      <meta itemprop="dateModified" content="${escapeHtml(toIsoDate(post.updated_at || post.published_at || post.created_at))}" />
      <p style="margin:0 0 12px;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#0f766e">${escapeHtml(post.category || 'AS Noticias')}</p>
      <h1 itemprop="headline" style="font-size:clamp(36px,6vw,64px);line-height:.98;margin:0 0 18px;letter-spacing:-.03em">${escapeHtml(post.title)}</h1>
      <p itemprop="description" style="font-size:20px;line-height:1.55;margin:0 0 26px;color:#525252">${escapeHtml(description)}</p>
      ${imageUrl ? `<img itemprop="image" src="${escapeHtml(imageUrl)}" alt="${escapeHtml(post.image_alt || post.title)}" style="display:block;width:100%;aspect-ratio:16/9;object-fit:cover;margin:0 0 28px" />` : ''}
      <div>
        ${articleBody}
      </div>
    </article>
  </main>`;
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0, s-maxage=0');

  const slug = String(firstQueryValue(request.query?.slug) || '').trim();

  try {
    const [indexHtml, post] = await Promise.all([
      fetchIndexHtml(request),
      fetchPost(slug),
    ]);
    const { tags, title } = buildShareTags(post, slug);
    const htmlWithHead = injectHead(indexHtml, tags, title);
    response.status(post ? 200 : 404).send(injectRoot(htmlWithHead, buildFallbackArticle(post, slug)));
  } catch (error) {
    console.error('news-page meta error', error);
    try {
      const indexHtml = await fetchIndexHtml(request);
      const { tags, title } = buildShareTags(null, slug);
      const htmlWithHead = injectHead(indexHtml, tags, title);
      response.status(200).send(injectRoot(htmlWithHead, buildFallbackArticle(null, slug)));
    } catch (fallbackError) {
      console.error('news-page app shell fallback error', fallbackError);
      const fallback = `<!doctype html><html lang="es-ES"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Cargando noticia — AS Noticias</title><meta name="robots" content="noindex, follow" /><meta name="googlebot" content="noindex, follow" /><meta name="googlebot-news" content="noindex, follow" /><meta property="og:image" content="${DEFAULT_SHARE_IMAGE}" /><meta name="twitter:card" content="summary_large_image" /><meta name="twitter:image" content="${DEFAULT_SHARE_IMAGE}" /></head><body>${buildFallbackArticle(null, slug)}</body></html>`;
      response.status(503).send(fallback);
    }
  }
}
