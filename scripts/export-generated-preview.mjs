// Reads the draft written by generate-formi-portal-content.mjs and saves it as JSON
// so a preview run can ship it as an artifact without publishing anything.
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
const MANIFEST = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal', 'latest-generated-post.json');
const OUTPUT = path.join(process.cwd(), '.asnoticias-portal', 'preview', 'post.json');

async function writeOutput(payload) {
  await fs.mkdir(path.dirname(OUTPUT), { recursive: true });
  await fs.writeFile(OUTPUT, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

let manifest = null;
try {
  manifest = JSON.parse(await fs.readFile(MANIFEST, 'utf8'));
} catch {
  manifest = null;
}

if (!manifest?.id) {
  await writeOutput({ skipped: manifest?.skipped || 'no_manifest', manifest });
  console.log(`Prévia: nenhuma matéria gerada nesta rodada (${manifest?.skipped || 'sem manifesto'}).`);
  process.exit(0);
}

if (!DATABASE_URL) throw new Error('DATABASE_URL ausente.');
const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
  max: 1,
  connectionTimeoutMillis: 15000,
  allowExitOnIdle: true,
});

try {
  const { rows } = await pool.query(
    `
    select id, slug, title, subtitle, summary, content, category, tags,
           image_url, image_alt, image_caption, status, created_at, editorial_meta
    from public.posts
    where id = $1
    `,
    [manifest.id],
  );
  const post = rows[0];
  if (!post) throw new Error(`Rascunho ${manifest.id} não encontrado.`);
  if (post.status === 'published') throw new Error(`O post ${post.slug} já está publicado; a prévia não devia publicar.`);
  await writeOutput({ manifest, post });
  console.log(`Prévia salva: "${post.title}" (status ${post.status}, slug ${post.slug}).`);
} finally {
  await pool.end();
}
