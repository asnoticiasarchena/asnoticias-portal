import crypto from 'node:crypto';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';

const DATABASE_URL = process.env.DATABASE_URL || '';
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const REPAIR_LIMIT = Number.parseInt(process.env.REPAIR_LIMIT || process.env.BACKFILL_LIMIT || '80', 10);
const { Pool } = pg;
const PORTAL_ORIGIN = (process.env.PORTAL_PUBLIC_URL || 'https://asnoticias.es').replace(/\/+$/, '');

const VISUAL_REFERENCE_PATTERN = /(novo logo|nova logo|novo logotipo|nova identidade|nova imagem|novo visual|nova sede|novo escritorio|novo escritório|logo|logotipo|redesign|rebrand|brand refresh|identidade visual|assinatura visual|visual identity|branding visual|brand identity|campanha visual|key visual|poster|cartaz|anuncio|anúncio|filme|embalagem|packaging|interface|layout|site|app|office|headquarters|sede|escritorio|escritório|loja|fachada|storefront|showroom|flagship|imagem|visual|peça|peca|outdoor|mupi)/i;

function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110) || 'noticia';
}

function decodeBasicEntities(value) {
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
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&ndash;|&#8211;|&#x2013;/gi, '-')
    .replace(/&mdash;|&#8212;|&#x2014;/gi, '-')
    .replace(/&lsquo;|&#8216;|&#x2018;/gi, "'")
    .replace(/&rsquo;|&#8217;|&#x2019;/gi, "'")
    .replace(/&ldquo;|&#8220;|&#x201c;/gi, '"')
    .replace(/&rdquo;|&#8221;|&#x201d;/gi, '"')
    .replace(/&hellip;|&#8230;|&#x2026;/gi, '...');
}

function cleanText(value, fallback = 'Fonte') {
  const text = decodeBasicEntities(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\[\]()`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (text || fallback).slice(0, 120);
}

function normalizePublicUrl(value, baseUrl = '') {
  const raw = decodeBasicEntities(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, baseUrl || undefined);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function isInstagramPermalink(value) {
  const normalizedUrl = normalizePublicUrl(value);
  if (!normalizedUrl) return false;
  try {
    const url = new URL(normalizedUrl);
    return /(^|\.)instagram\.com$/i.test(url.hostname) && /^\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function normalizeContent(content) {
  return Array.isArray(content)
    ? content
      .map((item) => decodeBasicEntities(item)
        .replace(/<[^>]+>/g, ' ')
        .replace(/^#{1,6}\s+/, '')
        .replace(/\s+/g, ' ')
        .trim())
      .filter(Boolean)
      .filter((item) => !/^D-\d+\s*[-–—]/i.test(item))
    : [];
}

function normalizeMeta(meta) {
  return meta && typeof meta === 'object' && !Array.isArray(meta) ? { ...meta } : {};
}

function hasMarkdownLink(content) {
  return content.some((block) => /\[[^\]]+\]\(https?:\/\/[^)]+\)/i.test(String(block || '')));
}

function hasMarkdownImage(content) {
  return content.some((block) => /^!\[[^\]]*\]\(https?:\/\//i.test(String(block || '').trim()));
}

function hasInstagramEmbed(content) {
  return content.some((block) => /^\[instagram\]\(https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?\)/i.test(String(block || '').trim()));
}

function hasPortalLink(content) {
  return content.some((block) => /\[[^\]]+\]\((?:https:\/\/portal\.oformi\.com\.br|\/noticia\/)[^)]+\)/i.test(String(block || '')));
}

function sourceNameFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Fonte';
  }
}

function collectSourceLinks(meta) {
  const links = [];
  const seen = new Set();
  const addLink = (name, url) => {
    const normalizedUrl = normalizePublicUrl(url);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    seen.add(normalizedUrl);
    links.push({
      name: cleanText(name, sourceNameFromUrl(normalizedUrl)),
      url: normalizedUrl,
    });
  };

  addLink(meta.primarySource, meta.primaryUrl);
  addLink('Referencia original', meta.originalLink);

  const consultedSources = Array.isArray(meta.consultedSources) ? meta.consultedSources : [];
  for (const source of consultedSources) {
    if (typeof source === 'string') {
      addLink(sourceNameFromUrl(source), source);
    } else if (source && typeof source === 'object') {
      addLink(source.name || source.title || source.sourceName, source.url || source.link);
    }
  }

  return links.slice(0, 6);
}

function appendSourceLinks(content, links) {
  return content;
}

function needsVisualReference(post) {
  return VISUAL_REFERENCE_PATTERN.test([
    post.title,
    post.summary,
    ...(normalizeContent(post.content)),
    ...(Array.isArray(post.tags) ? post.tags : []),
  ].join(' '));
}

async function fetchWithTimeout(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'text/html,image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        'User-Agent': 'AS Noticias visual reference repair/1.0',
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

function extractImageUrlFromMarkup(markup, baseUrl) {
  const patterns = [
    /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["'][^>]*>/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>/i,
    /<media:content[^>]+url=["']([^"']+)["'][^>]*>/i,
    /<media:thumbnail[^>]+url=["']([^"']+)["'][^>]*>/i,
    /<img[^>]+src=["']([^"']+)["'][^>]*>/i,
  ];
  for (const pattern of patterns) {
    const match = String(markup || '').match(pattern);
    const imageUrl = normalizePublicUrl(match?.[1], baseUrl);
    if (imageUrl) return imageUrl;
  }
  return '';
}

async function discoverVisualImage(sourceUrl) {
  const normalizedUrl = normalizePublicUrl(sourceUrl);
  if (!normalizedUrl) return '';
  try {
    const response = await fetchWithTimeout(normalizedUrl);
    if (!response.ok) return '';
    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('image/')) return normalizedUrl;
    return extractImageUrlFromMarkup(await response.text(), normalizedUrl);
  } catch {
    return '';
  }
}

function extensionFromImage(imageUrl, contentType) {
  const pathname = (() => {
    try {
      return new URL(imageUrl).pathname;
    } catch {
      return '';
    }
  })();
  const extension = pathname.match(/\.(avif|webp|png|jpe?g)$/i)?.[1]?.toLowerCase();
  if (extension) return extension === 'jpeg' ? 'jpg' : extension;
  if (/png/i.test(contentType)) return 'png';
  if (/avif/i.test(contentType)) return 'avif';
  if (/webp/i.test(contentType)) return 'webp';
  return 'jpg';
}

async function mirrorImage(imageUrl, slug) {
  if (!imageUrl || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return imageUrl;
  if (imageUrl.startsWith(`${SUPABASE_URL}/storage/v1/object/public/post-images/`)) return imageUrl;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(imageUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        'User-Agent': 'AS Noticias visual reference mirror/1.0',
      },
    });
    if (!response.ok) return imageUrl;
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return imageUrl;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) return imageUrl;

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const extension = extensionFromImage(imageUrl, contentType);
    const hash = crypto.createHash('sha1').update(imageUrl).digest('hex').slice(0, 12);
    const objectPath = `references/${new Date().toISOString().slice(0, 10)}/${slug}-${hash}.${extension}`;
    const { error } = await supabase.storage.from('post-images').upload(objectPath, buffer, {
      contentType,
      upsert: true,
    });
    if (error) return imageUrl;
    const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
    return data.publicUrl || imageUrl;
  } catch {
    return imageUrl;
  } finally {
    clearTimeout(timeout);
  }
}

async function addVisualReference(content, meta, post, links) {
  if ((hasMarkdownImage(content) || hasInstagramEmbed(content)) || !needsVisualReference(post)) return { content, meta, coverImageUrl: '' };
  const existingReferences = Array.isArray(meta.visualReferences) ? meta.visualReferences : [];
  const existingImage = normalizePublicUrl(existingReferences[0]?.imageUrl || existingReferences[0]?.image_url);
  const source = links[0];
  const sourceUrl = source?.url || normalizePublicUrl(meta.primaryUrl);
  const isInstagramReference = isInstagramPermalink(sourceUrl);
  const discoveredImage = existingImage || await discoverVisualImage(source?.url || meta.primaryUrl);
  if (!discoveredImage && !isInstagramReference) return { content, meta, coverImageUrl: '' };

  const imageUrl = discoveredImage ? await mirrorImage(discoveredImage, post.slug || slugify(post.title)) : '';
  const caption = `Referência visual pública citada pela fonte ${source?.name || cleanText(meta.primarySource, 'consultada')}.`;
  const reference = {
    label: cleanText(post.title, 'Referência visual'),
    sourceUrl,
    imageUrl,
    embedKind: isInstagramReference ? 'instagram' : 'image',
    caption,
  };
  const shouldEmbedInstagram = isInstagramReference && normalizePublicUrl(sourceUrl);
  const visualBlock = shouldEmbedInstagram ? `[instagram](${normalizePublicUrl(sourceUrl)})` : '';
  const insertAt = Math.min(2, Math.max(1, content.length));

  return {
    content: shouldEmbedInstagram
      ? [...content.slice(0, insertAt), visualBlock, ...content.slice(insertAt)]
      : content,
    meta: {
      ...meta,
      visualReferences: [reference, ...existingReferences.filter((item) => normalizePublicUrl(item?.imageUrl || item?.image_url) !== imageUrl && normalizePublicUrl(item?.sourceUrl || item?.url) !== sourceUrl)].slice(0, 3),
    },
    coverImageUrl: '',
  };
}

function shouldReplaceCover(post, coverImageUrl) {
  if (!coverImageUrl) return false;
  const currentImage = String(post.image_url || '');
  const currentCaption = String(post.image_caption || '');
  return !currentImage
    || !currentImage.includes('/storage/v1/object/public/post-images/')
    || /Elemento visual Formi|Imagem editorial gerada|gen[eé]ric/i.test(currentCaption)
    || needsVisualReference(post);
}

async function collectInternalLinks(pool, currentPost) {
  const { rows } = await pool.query(
    `
    select title, slug, category
    from public.posts
    where deleted_at is null
      and status = 'published'::public.post_status
      and slug is not null
      and id <> $1
    order by coalesce(published_at, created_at) desc
    limit 24
    `,
    [currentPost.id],
  );
  const haystack = [
    currentPost.title,
    currentPost.summary,
    ...(normalizeContent(currentPost.content)),
    ...(Array.isArray(currentPost.tags) ? currentPost.tags : []),
  ].join(' ').toLowerCase();
  return rows
    .map((row) => {
      const words = cleanText(row.title, '')
        .toLowerCase()
        .split(/[^a-z0-9áéíóúâêôãõç]+/i)
        .filter((word) => word.length > 4);
      const score = words.reduce((total, word) => total + (haystack.includes(word) ? 1 : 0), 0);
      return {
        title: cleanText(row.title, 'matéria do AS Noticias'),
        url: `${PORTAL_ORIGIN}/noticia/${row.slug}`,
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
}

function appendInternalLinks(content, links) {
  if (hasPortalLink(content) || !links.length) return content;
  const [primary, secondary] = links;
  const sentence = secondary
    ? ` No AS Noticias, esse tema também se conecta a [${primary.title}](${primary.url}) e [${secondary.title}](${secondary.url}).`
    : ` No AS Noticias, esse tema também se conecta a [${primary.title}](${primary.url}).`;
  if (!content.length) return [sentence.trim()];
  const insertAt = Math.min(1, content.length - 1);
  return content.map((block, index) => (
    index === insertAt ? String(block).replace(/\s+$/, '') + sentence : block
  ));
}

function getPool() {
  if (!DATABASE_URL) throw new Error('DATABASE_URL ausente.');
  return new Pool({
    connectionString: DATABASE_URL,
    ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
    max: 2,
  });
}

async function main() {
  const pool = getPool();
  let updated = 0;
  try {
    const { rows } = await pool.query(
      `
      select id, slug, title, summary, content, tags, image_url, image_caption, editorial_meta
      from public.posts
      where deleted_at is null
        and status in ('published'::public.post_status, 'draft'::public.post_status, 'pending_review'::public.post_status)
      order by coalesce(published_at, created_at) desc
      limit $1
      `,
      [Math.max(1, Math.min(REPAIR_LIMIT, 250))],
    );

    for (const post of rows) {
      const originalContent = normalizeContent(post.content);
      const originalMeta = normalizeMeta(post.editorial_meta);
      const links = collectSourceLinks(originalMeta);
      let nextContent = appendSourceLinks(originalContent, links);
      let nextMeta = originalMeta;
      const visualResult = await addVisualReference(nextContent, nextMeta, post, links);
      nextContent = visualResult.content;
      nextMeta = visualResult.meta;
      nextContent = appendInternalLinks(nextContent, await collectInternalLinks(pool, post));
      const nextImageUrl = shouldReplaceCover(post, visualResult.coverImageUrl)
        ? visualResult.coverImageUrl
        : post.image_url;
      const nextImageCaption = nextImageUrl !== post.image_url
        ? 'Imagem pública relacionada à pauta, espelhada no Supabase Storage.'
        : post.image_caption;

      if (
        JSON.stringify(nextContent) === JSON.stringify(originalContent)
        && JSON.stringify(nextMeta) === JSON.stringify(originalMeta)
        && nextImageUrl === post.image_url
        && nextImageCaption === post.image_caption
      ) {
        continue;
      }

      await pool.query(
        `
        update public.posts
        set content = $2::jsonb,
            editorial_meta = $3::jsonb,
            image_url = $4,
            image_caption = $5,
            updated_at = now()
        where id = $1
        `,
        [post.id, JSON.stringify(nextContent), JSON.stringify(nextMeta), nextImageUrl, nextImageCaption],
      );
      updated += 1;
      console.log(`Post atualizado: ${post.title}`);
    }

    console.log(`Correção editorial concluída. Posts atualizados: ${updated}`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
