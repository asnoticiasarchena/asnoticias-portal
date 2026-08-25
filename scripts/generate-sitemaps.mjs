import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';

const ROOT = process.cwd();
const BASE_URL = 'https://asnoticias.es';
const PUBLICATION_NAME = 'AS Noticias';

function escapeXml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function loadEnvFile(relativePath) {
  try {
    const source = await fs.readFile(path.join(ROOT, relativePath), 'utf8');
    for (const line of source.split(/\r?\n/)) {
      const clean = line.trim();
      if (!clean || clean.startsWith('#')) continue;
      const match = clean.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/i);
      if (!match) continue;
      const [, key, rawValue] = match;
      if (process.env[key]) continue;
      process.env[key] = rawValue.trim().replace(/^['"]|['"]$/g, '');
    }
  } catch {
    // Local env files are optional during CI.
  }
}

function isValidHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeDatabaseUrlForPool(value) {
  try {
    const url = new URL(value);
    if (/\.pooler\.supabase\.com$/i.test(url.hostname) && url.port === '5432') {
      url.port = '6543';
      return url.toString();
    }
  } catch {
    // Keep the original value if it is not URL-like.
  }
  return value;
}

function slugify(value = '') {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110) || 'noticia';
}

function toIsoDate(value) {
  const date = new Date(value || Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

async function collectFromPostgres() {
  const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL;
  if (!databaseUrl) return [];
  const client = new pg.Client({ connectionString: normalizeDatabaseUrlForPool(databaseUrl), ssl: { rejectUnauthorized: false } });
  try {
    await client.connect();
    const { rows } = await client.query(`
      select id, title, slug, summary, content, category, image_url, published_at, created_at
      from public.posts
      where status = 'published'
      order by coalesce(published_at, created_at) desc
      limit 5000
    `);
    return rows.map((post) => ({
      id: post.id,
      title: post.title,
      slug: post.slug || slugify(post.title),
      summary: post.summary || '',
      content: post.content || [],
      category: post.category || 'noticias',
      image_url: post.image_url || '',
      publishedAt: toIsoDate(post.published_at || post.created_at),
    }));
  } finally {
    await client.end().catch(() => {});
  }
}

async function collectFromPublicApi() {
  const response = await fetch(`${BASE_URL}/api/public-posts?limit=5000`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Portal API ${response.status}`);
  const payload = await response.json();
  return (payload.posts || [])
    .filter((post) => post.slug && post.title)
    .map((post) => ({
      id: post.id,
      title: post.title,
      slug: post.slug || slugify(post.title),
      summary: post.summary || '',
      content: post.content || [],
      category: post.category || 'noticias',
      image_url: post.image_url || '',
      publishedAt: toIsoDate(post.published_at || post.created_at),
    }));
}

async function collectFromSupabaseRpc() {
  const supabaseUrl = process.env.VITE_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey = process.env.VITE_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!isValidHttpUrl(supabaseUrl) || !supabaseKey) return [];

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc('get_published_posts_feed');
  if (error) throw error;
  return (data || [])
    .filter((post) => post.slug && post.title)
    .map((post) => ({
      id: post.id,
      title: post.title,
      slug: post.slug || slugify(post.title),
      summary: post.summary || '',
      content: post.content || [],
      category: post.category || 'noticias',
      image_url: post.image_url || '',
      publishedAt: toIsoDate(post.published_at || post.created_at),
    }));
}

async function collectNewsItems() {
  await Promise.all([
    loadEnvFile('.env'),
    loadEnvFile('.env.local'),
    loadEnvFile('.env.production.local'),
    loadEnvFile('env'),
  ]);

  try {
    const rows = await collectFromPostgres();
    if (rows.length) return rows;
  } catch (error) {
    console.warn(`Sitemap Postgres indisponivel: ${error.message || error}`);
  }

  try {
    const rows = await collectFromSupabaseRpc();
    if (rows.length) return rows;
  } catch (error) {
    console.warn(`Sitemap Supabase indisponivel: ${error.message || error}`);
  }

  try {
    return await collectFromPublicApi();
  } catch (error) {
    console.warn(`Sitemap API publica indisponivel: ${error.message || error}`);
    return [];
  }
}

function buildSitemap(items) {
  const staticUrls = [
    ['/', 'hourly', '1.0'],
    ['/noticias', 'hourly', '0.9'],
    ['/destaques', 'hourly', '0.9'],
    ['/busca', 'daily', '0.7'],
    ['/terms-and-conditions', 'monthly', '0.5'],
    ['/privacy-policy', 'monthly', '0.5'],
    ['/cookie-policy', 'monthly', '0.5'],
    ['/conta', 'daily', '0.5'],
    ['/categoria/noticias', 'hourly', '0.9'],
    ['/categoria/deporte', 'hourly', '0.9'],
    ['/categoria/salud', 'hourly', '0.9'],
    ['/categoria/comercio', 'hourly', '0.9'],
    ['/categoria/opinion', 'daily', '0.8'],
    ['/categoria/entretenimiento', 'daily', '0.8'],
    ['/categoria/politica', 'hourly', '0.9'],
    ['/categoria/sucesos', 'hourly', '0.9'],
    ['/categoria/cultura', 'daily', '0.8'],
    ['/categoria/educacion', 'daily', '0.8'],
    ['/categoria/tecnologia', 'daily', '0.7'],
    ['/categoria/juegos', 'daily', '0.7'],
  ];
  const now = new Date().toISOString();
  const urls = staticUrls.map(([loc, changefreq, priority]) => `  <url>
    <loc>${BASE_URL}${loc}</loc>
    <lastmod>${now}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`);

  for (const item of items) {
    urls.push(`  <url>
    <loc>${BASE_URL}/noticia/${escapeXml(item.slug)}</loc>
    <lastmod>${escapeXml(item.publishedAt || now)}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

function buildNewsSitemap(items) {
  const cutoff = Date.now() - 48 * 60 * 60 * 1000;
  const recent = items
    .filter((item) => item.publishedAt && new Date(item.publishedAt).getTime() >= cutoff)
    .slice(0, 1000);
  const urls = recent.map((item) => `  <url>
    <loc>${BASE_URL}/noticia/${escapeXml(item.slug)}</loc>
    <news:news>
      <news:publication>
        <news:name>${PUBLICATION_NAME}</news:name>
        <news:language>es</news:language>
      </news:publication>
      <news:publication_date>${escapeXml(item.publishedAt)}</news:publication_date>
      <news:title>${escapeXml(item.title)}</news:title>
    </news:news>
  </url>`);

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${urls.join('\n')}
</urlset>
`;
}

function contentText(content) {
  if (!Array.isArray(content)) return '';
  return content
    .map((item) => String(item || '').replace(/^#{1,4}\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(' ');
}

function stripHtml(value = '') {
  return String(value)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(value = '', maxLength = 240) {
  const clean = stripHtml(value);
  if (clean.length <= maxLength) return clean;
  const sliced = clean.slice(0, maxLength);
  return `${sliced.slice(0, Math.max(sliced.lastIndexOf(' '), 120)).trim()}...`;
}

function categoryLabel(category) {
  const labels = {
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
    educacion: 'Educación',
    tecnologia: 'Tecnología',
    juegos: 'Juegos',
  };
  return labels[String(category || '')] || 'Noticias';
}

function toAbsoluteImageUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, BASE_URL);
    const marker = '/storage/v1/object/public/post-images/';
    const markerIndex = url.pathname.indexOf(marker);
    if (/\.supabase\.co$/i.test(url.hostname) && markerIndex >= 0) {
      const objectPath = url.pathname.slice(markerIndex + marker.length).replace(/^\/+/, '');
      return `${BASE_URL}/storage/post-images/${objectPath}`;
    }
    return url.toString();
  } catch {
    return '';
  }
}

function buildRss(items) {
  const posts = items.slice(0, 50);
  const now = new Date().toUTCString();
  const rssItems = posts.map((item) => {
    const link = `${BASE_URL}/noticia/${item.slug}`;
    const description = truncate(item.summary || contentText(item.content) || item.title);
    const imageUrl = toAbsoluteImageUrl(item.image_url || item.imageUrl);
    const enclosure = imageUrl ? `\n      <enclosure url="${escapeXml(imageUrl)}" type="image/webp" />` : '';
    return `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <description>${escapeXml(description)}</description>
      <category>${escapeXml(categoryLabel(item.category))}</category>
      <pubDate>${new Date(item.publishedAt || Date.now()).toUTCString()}</pubDate>${enclosure}
    </item>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${PUBLICATION_NAME}</title>
    <link>${BASE_URL}</link>
    <atom:link href="${BASE_URL}/feed.xml" rel="self" type="application/rss+xml" />
    <description>Noticias de Archena, Valle de Ricote, Murcia y alrededores.</description>
    <language>es-ES</language>
    <lastBuildDate>${now}</lastBuildDate>
    <ttl>15</ttl>
${rssItems.join('\n')}
  </channel>
</rss>
`;
}

async function writeBoth(name, content) {
  const shouldWriteStatic = process.env.WRITE_STATIC_SITEMAPS === '1' || process.env.UPDATE_PUBLIC_SEO_ARTIFACTS === '1';
  if (!shouldWriteStatic) return;

  if (process.env.UPDATE_PUBLIC_SEO_ARTIFACTS === '1') {
    await fs.writeFile(path.join(ROOT, 'public', name), content, 'utf8');
  }
  await fs.mkdir(path.join(ROOT, 'out'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'out', name), content, 'utf8');
}

async function writeStaticOut(name, content) {
  await fs.mkdir(path.join(ROOT, 'out'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'out', name), content, 'utf8');
}

const items = await collectNewsItems();
await writeBoth('sitemap.xml', buildSitemap(items));
await writeBoth('news-sitemap.xml', buildNewsSitemap(items));
await writeStaticOut('feed.xml', buildRss(items));
await writeStaticOut('rss.xml', buildRss(items));
console.log(`Sitemaps e RSS AS Noticias validados com ${items.length} noticias publicadas. A producao usa /api/sitemap e /api/news-sitemap dinamicos.`);
