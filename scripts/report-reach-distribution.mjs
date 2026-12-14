// Read-only report: reach decision and social delivery of the latest N posts.
// Writes .asnoticias-portal/report/reach-distribution.{json,md} and the job summary.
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
const LIMIT = Math.min(500, Math.max(1, Number.parseInt(readEnv('REPORT_LIMIT') || '100', 10) || 100));
const OUTPUT_DIR = path.join(process.cwd(), '.asnoticias-portal', 'report');

if (!DATABASE_URL) {
  console.error('DATABASE_URL ausente.');
  process.exit(1);
}

// Older posts carry the reach in editorialDistribution; newer ones in distributionAudit.
const LEGACY_REACH = {
  basic_no_feed: 'basic',
  featured_feed: 'featured',
  portal_only_no_notifications: 'silent',
};

function reachOf(row) {
  if (row.audit_status === 'pending' || row.audit_status === 'running') return 'pending';
  const decision = row.audit_decision || LEGACY_REACH[row.editorial_distribution] || row.editorial_distribution;
  if (decision) return decision;
  if (row.status === 'archived') return 'archive';
  if (row.status === 'pending_review') return 'review';
  if (row.is_breaking) return 'breaking';
  if (row.is_featured) return 'featured';
  return 'unclassified';
}

function percent(count, total) {
  return total ? `${((count / total) * 100).toFixed(1).replace('.', ',')}%` : '0%';
}

function tally(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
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
    with recent as (
      select id, slug, title, status::text as status, source_kind::text as source_kind,
             is_breaking, is_featured, published_at, created_at,
             editorial_meta->'distributionAudit'->>'decision' as audit_decision,
             editorial_meta->'distributionAudit'->>'status' as audit_status,
             editorial_meta->'distributionAudit'->>'reason' as audit_reason,
             editorial_meta->'distributionAudit'->'assessment' as assessment,
             editorial_meta->>'editorialDistribution' as editorial_distribution
      from public.posts
      where deleted_at is null
        and status::text <> 'draft'
      order by coalesce(published_at, created_at) desc
      limit $1
    )
    select recent.*,
           coalesce((
             select jsonb_object_agg(s.platform, jsonb_build_object('status', s.status::text, 'error', left(coalesce(s.last_error, ''), 300), 'attempts', s.attempts))
             from public.portal_social_publications s
             where s.post_id = recent.id
           ), '{}'::jsonb) as social
    from recent
    order by coalesce(published_at, created_at) desc
    `,
    [LIMIT],
  ));
  await client.query('commit');
} finally {
  client.release();
  await pool.end();
}

const posts = rows.map((row) => ({
  id: row.id,
  title: row.title,
  slug: row.slug,
  status: row.status,
  sourceKind: row.source_kind,
  publishedAt: row.published_at || row.created_at,
  reach: reachOf(row),
  reason: row.audit_reason || '',
  assessment: row.assessment || null,
  social: Object.fromEntries(Object.entries(row.social || {}).map(([platform, value]) => [platform, value?.status || value])),
  socialErrors: Object.fromEntries(Object.entries(row.social || {}).filter(([, value]) => value?.error).map(([platform, value]) => [platform, `${value.status} (${value.attempts} tentativa(s)): ${value.error}`])),
}));
const total = posts.length;
const first = posts.at(-1)?.publishedAt;
const last = posts[0]?.publishedAt;

const reachRows = tally(posts.map((post) => post.reach));
const statusRows = tally(posts.map((post) => post.status));
const originRows = tally(posts.map((post) => post.sourceKind));
const platforms = [...new Set(posts.flatMap((post) => Object.keys(post.social)))].sort();
const socialRows = platforms.map((platform) => {
  const states = posts.map((post) => post.social[platform]).filter(Boolean);
  const count = (state) => states.filter((value) => value === state).length;
  return { platform, published: count('published'), failed: count('failed'), skipped: count('skipped'), waiting: count('pending') + count('publishing') };
});

const table = (header, list) => [
  `| ${header} | Matérias | % |`,
  '|---|---:|---:|',
  ...list.map(([key, count]) => `| ${key} | ${count} | ${percent(count, total)} |`),
].join('\n');

const markdown = [
  `# Distribuição das últimas ${total} matérias`,
  '',
  `De ${first ? new Date(first).toISOString() : '-'} a ${last ? new Date(last).toISOString() : '-'} (rascunhos fora).`,
  '',
  '## Decisão de alcance',
  table('Alcance', reachRows),
  '',
  '## Situação no site',
  table('Status', statusRows),
  '',
  '## Origem',
  table('Origem', originRows),
  '',
  '## Redes (matérias com envio publicado, falho, pulado ou na fila)',
  '| Rede | Publicado | % das matérias | Falhou | Pulado | Na fila |',
  '|---|---:|---:|---:|---:|---:|',
  ...socialRows.map((row) => `| ${row.platform} | ${row.published} | ${percent(row.published, total)} | ${row.failed} | ${row.skipped} | ${row.waiting} |`),
  '',
  '## Envios pulados ou com falha',
  ...posts.flatMap((post) => Object.entries(post.socialErrors)
    .filter(([platform]) => ['failed', 'skipped'].includes(post.social[platform]))
    .map(([platform, detail]) => `- ${String(post.publishedAt).slice(0, 16)} | ${platform} | ${post.title} | ${detail.replace(/\s+/g, ' ')}`)),
  '',
].join('\n');

await fs.mkdir(OUTPUT_DIR, { recursive: true });
await fs.writeFile(path.join(OUTPUT_DIR, 'reach-distribution.json'), `${JSON.stringify({ total, first, last, reach: reachRows, status: statusRows, origin: originRows, social: socialRows, posts }, null, 2)}\n`, 'utf8');
await fs.writeFile(path.join(OUTPUT_DIR, 'reach-distribution.md'), markdown, 'utf8');
if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, markdown, 'utf8');
console.log(markdown);
