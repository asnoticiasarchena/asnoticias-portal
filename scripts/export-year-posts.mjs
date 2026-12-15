// Read-only export: every published post of one year (title, date, text, tags, sources, views).
// Used for year-end specials (e.g. "Personalidades de Archena").
// Writes .asnoticias-portal/report/posts-<year>.{json,md} and the job summary.
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

const DATABASE_URL = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const YEAR = Number.parseInt(readEnv('EXPORT_YEAR') || String(new Date().getUTCFullYear()), 10);
const OUTPUT_DIR = path.join(process.cwd(), '.asnoticias-portal', 'report');

if (!DATABASE_URL) {
  console.error('DATABASE_URL ausente.');
  process.exit(1);
}
if (!Number.isInteger(YEAR) || YEAR < 2000 || YEAR > 2100) {
  console.error(`Ano inválido: ${YEAR}`);
  process.exit(1);
}

function blockText(block) {
  if (typeof block === 'string') return block;
  if (!block || typeof block !== 'object') return '';
  return [block.text, block.content, block.title, block.caption, Array.isArray(block.items) ? block.items.join('\n') : '']
    .filter((value) => typeof value === 'string' && value.trim())
    .join('\n');
}

function sourceList(meta) {
  const sources = [
    ...(Array.isArray(meta?.consultedSources) ? meta.consultedSources : []),
    ...(Array.isArray(meta?.sources) ? meta.sources : []),
  ];
  const urls = sources
    .map((source) => (typeof source === 'string' ? source : source?.url || source?.link || ''))
    .map((url) => String(url || '').trim())
    .filter((url) => /^https?:\/\//.test(url));
  for (const key of ['sourceUrl', 'source_url', 'originalUrl']) {
    if (typeof meta?.[key] === 'string' && /^https?:\/\//.test(meta[key])) urls.push(meta[key]);
  }
  return [...new Set(urls)];
}

const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
});
const client = await pool.connect();
let rows;
try {
  await client.query('begin transaction read only');
  ({ rows } = await client.query(
    `
    select id, slug, title, subtitle, summary, content, category::text as category, tags,
           source_kind::text as source_kind, published_at, view_count, editorial_meta
      from public.posts
     where deleted_at is null
       and status::text = 'published'
       and published_at >= make_timestamptz($1, 1, 1, 0, 0, 0, 'Europe/Madrid')
       and published_at <  make_timestamptz($1 + 1, 1, 1, 0, 0, 0, 'Europe/Madrid')
     order by published_at asc
    `,
    [YEAR],
  ));
  await client.query('commit');
} finally {
  client.release();
  await pool.end();
}

const posts = rows.map((row) => ({
  id: row.id,
  slug: row.slug,
  url: `https://asnoticias.es/noticia/${row.slug}`,
  publishedAt: row.published_at,
  title: row.title,
  subtitle: row.subtitle || '',
  summary: row.summary,
  category: row.category,
  tags: row.tags || [],
  sourceKind: row.source_kind,
  views: row.view_count || 0,
  sources: sourceList(row.editorial_meta || {}),
  text: (Array.isArray(row.content) ? row.content : []).map(blockText).filter(Boolean).join('\n\n'),
}));

const byMonth = new Map();
for (const post of posts) {
  const month = new Date(post.publishedAt).toISOString().slice(0, 7);
  byMonth.set(month, (byMonth.get(month) || 0) + 1);
}

const markdown = [
  `# Matérias publicadas em ${YEAR}: ${posts.length}`,
  '',
  '| Mês | Matérias |',
  '|---|---:|',
  ...[...byMonth.entries()].map(([month, count]) => `| ${month} | ${count} |`),
  '',
  '## Índice',
  ...posts.map((post) => `- ${new Date(post.publishedAt).toISOString().slice(0, 10)} | ${post.category} | ${post.views} | ${post.title.replace(/\|/g, '/')} | ${post.slug}`),
  '',
].join('\n');

await fs.mkdir(OUTPUT_DIR, { recursive: true });
await fs.writeFile(path.join(OUTPUT_DIR, `posts-${YEAR}.json`), `${JSON.stringify(posts, null, 2)}\n`);
await fs.writeFile(path.join(OUTPUT_DIR, `posts-${YEAR}.md`), markdown);
if (process.env.GITHUB_STEP_SUMMARY) {
  const summary = [`# Matérias publicadas em ${YEAR}: ${posts.length}`, '', '| Mês | Matérias |', '|---|---:|', ...[...byMonth.entries()].map(([m, c]) => `| ${m} | ${c} |`), ''].join('\n');
  await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
}
console.log(`Exportadas ${posts.length} matérias de ${YEAR}.`);
