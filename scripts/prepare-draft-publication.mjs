// Points the normal publish step at a reviewed automation draft (PUBLISH_DRAFT_ID),
// optionally applying small text fixes first (DRAFT_TEXT_FIXES, JSON):
//   {"replace":[{"find":"...","replace":"..."}],"dropSourceUrls":["https://..."]}
// Every "find" must match at least once, or nothing is changed.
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
const DRAFT_ID = readEnv('PUBLISH_DRAFT_ID');
const FIXES_RAW = String(process.env.DRAFT_TEXT_FIXES || '').trim();
const MANIFEST = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal', 'latest-generated-post.json');

if (!/^[0-9a-f-]{36}$/i.test(DRAFT_ID)) throw new Error('PUBLISH_DRAFT_ID precisa ser o id (uuid) do rascunho.');
if (!DATABASE_URL) throw new Error('DATABASE_URL ausente.');

let fixes = { replace: [], dropSourceUrls: [] };
if (FIXES_RAW) {
  const parsed = JSON.parse(FIXES_RAW);
  fixes = {
    replace: Array.isArray(parsed.replace) ? parsed.replace : [],
    dropSourceUrls: Array.isArray(parsed.dropSourceUrls) ? parsed.dropSourceUrls.map(String) : [],
  };
}

const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
  max: 1,
  connectionTimeoutMillis: 15000,
  allowExitOnIdle: true,
});

try {
  const { rows } = await pool.query(
    `select id, slug, title, content, status, source_kind, editorial_meta
       from public.posts where id = $1 and deleted_at is null`,
    [DRAFT_ID],
  );
  const post = rows[0];
  if (!post) throw new Error(`Rascunho ${DRAFT_ID} não encontrado.`);
  if (post.status !== 'draft') throw new Error(`O post ${post.slug} está com status ${post.status}, não draft.`);
  if (post.source_kind !== 'automation') throw new Error(`O post ${post.slug} não é da automação.`);

  let content = Array.isArray(post.content) ? [...post.content] : [];
  for (const fix of fixes.replace) {
    const find = String(fix?.find || '');
    const replace = String(fix?.replace ?? '');
    if (!find) throw new Error('Correção sem "find".');
    const hits = content.filter((block) => typeof block === 'string' && block.includes(find)).length;
    if (!hits) throw new Error(`Correção não encontrada no texto: ${JSON.stringify(find.slice(0, 80))}`);
    content = content.map((block) => (typeof block === 'string' ? block.split(find).join(replace) : block));
    console.log(`Correção aplicada em ${hits} bloco(s): ${JSON.stringify(find.slice(0, 60))}`);
  }

  const meta = post.editorial_meta || {};
  const sources = Array.isArray(meta.consultedSources) ? meta.consultedSources : [];
  const keptSources = sources.filter((source) => !fixes.dropSourceUrls.includes(String(source?.url || source || '')));
  if (sources.length - keptSources.length !== fixes.dropSourceUrls.length) {
    throw new Error('Alguma fonte a remover não está entre as fontes consultadas.');
  }

  if (fixes.replace.length || fixes.dropSourceUrls.length) {
    await pool.query(
      `update public.posts
          set content = $2::jsonb,
              editorial_meta = $3::jsonb,
              updated_at = now()
        where id = $1 and status = 'draft'::public.post_status`,
      [post.id, JSON.stringify(content), JSON.stringify({ ...meta, consultedSources: keptSources })],
    );
  }

  await fs.mkdir(path.dirname(MANIFEST), { recursive: true });
  await fs.writeFile(MANIFEST, `${JSON.stringify({
    id: post.id,
    slug: post.slug,
    title: post.title,
    suggestionId: meta.generatedFromSuggestionId || '',
    generatedAt: meta.generatedAt || new Date().toISOString(),
    reviewedDraft: true,
  }, null, 2)}\n`, 'utf8');
  console.log(`Rascunho revisado pronto para publicar: "${post.title}" (${post.slug}).`);
} finally {
  await pool.end();
}
