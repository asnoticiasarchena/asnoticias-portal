import { collectPublishedPosts, escapeXml, PORTAL_URL, PUBLICATION_NAME, toIsoDate } from './_seo.js';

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
        <news:language>pt</news:language>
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

export default async function handler(_request, response) {
  response.setHeader('Content-Type', 'application/xml; charset=utf-8');
  response.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');

  try {
    response.status(200).send(await buildNewsSitemap());
  } catch (error) {
    console.error('news-sitemap error', error);
    response.status(503).send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"></urlset>');
  }
}

