import { collectPublishedPosts, escapeXml, PORTAL_URL, PUBLICATION_NAME, toIsoDate } from '../server/api/_seo.js';

const STATIC_URLS: Array<[string, string, string]> = [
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

function buildSitemap() {
  return collectPublishedPosts(5000).then((items) => {
    const now = new Date().toISOString();
    const urls = STATIC_URLS.map(([loc, changefreq, priority]) => `  <url>
    <loc>${PORTAL_URL}${loc}</loc>
    <lastmod>${now}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`);

    for (const item of items) {
      urls.push(`  <url>
    <loc>${PORTAL_URL}/noticia/${escapeXml(item.slug)}</loc>
    <lastmod>${escapeXml(toIsoDate(item.updated_at || item.published_at || item.created_at))}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`);
    }

    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
  });
}

function buildNewsSitemap() {
  return collectPublishedPosts(1000).then((items) => {
    const cutoff = Date.now() - 48 * 60 * 60 * 1000;
    const recent = items
      .filter((item) => new Date(item.published_at || item.created_at || 0).getTime() >= cutoff)
      .slice(0, 1000);

    const urls = recent.map((item) => `  <url>
    <loc>${PORTAL_URL}/noticia/${escapeXml(item.slug)}</loc>
    <news:news>
      <news:publication>
        <news:name>${PUBLICATION_NAME}</news:name>
        <news:language>es</news:language>
      </news:publication>
      <news:publication_date>${escapeXml(toIsoDate(item.published_at || item.created_at))}</news:publication_date>
      <news:title>${escapeXml(item.title)}</news:title>
    </news:news>
  </url>`);

    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${urls.join('\n')}
</urlset>
`;
  });
}

function getRequestUrl(request: any) {
  const host = request?.headers?.host || 'asnoticias.es';
  return new URL(request?.url || '/', `https://${host}`);
}

export default async function handler(request, response) {
  const url = getRequestUrl(request);
  const isNewsSitemap = url.searchParams.get('type') === 'news';

  response.setHeader('Content-Type', 'application/xml; charset=utf-8');
  response.setHeader('Cache-Control', isNewsSitemap ? 's-maxage=60, stale-while-revalidate=300' : 's-maxage=300, stale-while-revalidate=1800');

  try {
    response.status(200).send(isNewsSitemap ? await buildNewsSitemap() : await buildSitemap());
  } catch (error) {
    console.error(isNewsSitemap ? 'news-sitemap error' : 'sitemap error', error);
    response.status(503).send(isNewsSitemap
      ? '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"></urlset>'
      : '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>');
  }
}
