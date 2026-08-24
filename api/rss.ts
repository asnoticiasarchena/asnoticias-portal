import { collectPublishedPosts, escapeXml, PORTAL_URL, PUBLICATION_NAME, toIsoDate, toPortalImageUrl } from './_seo.js';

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

function normalizeContentText(content: unknown) {
  if (!Array.isArray(content)) return '';
  return content
    .map((item) => String(item || '').replace(/^#{1,4}\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(' ');
}

function categoryLabel(category: string | null) {
  const labels: Record<string, string> = {
    mercados: 'Noticias',
    economia: 'Deporte',
    empresas: 'Salud',
    geopolitica: 'Comercio',
    agro: 'Entretenimiento',
    opiniao: 'Opinión',
  };
  return labels[String(category || '')] || 'Noticias';
}

function buildRss() {
  return collectPublishedPosts(50).then((posts) => {
    const now = new Date().toUTCString();
    const items = posts.map((post) => {
      const link = `${PORTAL_URL}/noticia/${post.slug}`;
      const description = truncate(post.summary || normalizeContentText(post.content) || post.title);
      const imageUrl = toPortalImageUrl(post.image_url, '');
      const enclosure = imageUrl
        ? `\n      <enclosure url="${escapeXml(imageUrl)}" type="image/webp" />`
        : '';

      return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <description>${escapeXml(description)}</description>
      <category>${escapeXml(categoryLabel(post.category))}</category>
      <pubDate>${new Date(toIsoDate(post.published_at || post.created_at)).toUTCString()}</pubDate>${enclosure}
    </item>`;
    });

    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${PUBLICATION_NAME}</title>
    <link>${PORTAL_URL}</link>
    <atom:link href="${PORTAL_URL}/feed.xml" rel="self" type="application/rss+xml" />
    <description>Noticias de Archena, Valle de Ricote, Murcia y alrededores.</description>
    <language>es-ES</language>
    <lastBuildDate>${now}</lastBuildDate>
    <ttl>15</ttl>
${items.join('\n')}
  </channel>
</rss>
`;
  });
}

export default async function handler(_request, response) {
  response.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
  response.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=1800');

  try {
    response.status(200).send(await buildRss());
  } catch (error) {
    console.error('rss error', error);
    response.status(503).send(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${PUBLICATION_NAME}</title><link>${PORTAL_URL}</link></channel></rss>`);
  }
}
