import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

const DATABASE_URL = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const SUPABASE_URL = readEnv('SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL').replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const GENERATED_ARTICLE_MANIFEST = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal', 'latest-generated-post.json');
const COVER_TARGET_ASPECT = 16 / 9;
const COVER_MIN_WIDTH = 960;
const COVER_MIN_HEIGHT = 540;
const COVER_ASPECT_TOLERANCE = 0.002;
const { Pool } = pg;

function normalizeDatabaseUrlForPool(value) {
  if (!value || process.env.SUPABASE_FORCE_SESSION_POOLER === '1') return value;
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

function getPool() {
  if (!DATABASE_URL) throw new Error('DATABASE_URL ausente.');
  return new Pool({
    connectionString: normalizeDatabaseUrlForPool(DATABASE_URL),
    ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
    max: 1,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 5000,
    allowExitOnIdle: true,
  });
}

async function readManifest() {
  const raw = await fs.readFile(GENERATED_ARTICLE_MANIFEST, 'utf8');
  const parsed = JSON.parse(raw);
  if (parsed?.skipped) return parsed;
  if (!parsed?.id) throw new Error('Manifesto sem id do post gerado.');
  return parsed;
}

function isSupabasePostImage(url) {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/post-images\/\S+$/i.test(String(url || '').trim());
}

async function imageLoads(url) {
  for (const method of ['HEAD', 'GET']) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url, {
        method,
        signal: controller.signal,
        headers: {
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*',
          ...(method === 'GET' ? { Range: 'bytes=0-4095' } : {}),
        },
      });
      const contentType = String(response.headers.get('content-type') || '').toLowerCase();
      if (response.ok && contentType.startsWith('image/')) return true;
    } catch {
      // Try the next method.
    } finally {
      clearTimeout(timeout);
    }
  }
  return false;
}

async function isImageCoverIn16by9(url) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*',
        },
      });
      if (!response.ok) return false;
      const buffer = Buffer.from(await response.arrayBuffer());
      const metadata = await sharp(buffer).metadata();
      if (!metadata.width || !metadata.height) return false;
      const ratio = metadata.width / metadata.height;
      return metadata.width >= COVER_MIN_WIDTH
        && metadata.height >= COVER_MIN_HEIGHT
        && Math.abs(ratio - COVER_TARGET_ASPECT) <= COVER_ASPECT_TOLERANCE;
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return false;
  }
}

async function loadPost(pool, id) {
  const { rows } = await pool.query(
    `
    select id, slug, title, status, image_url, image_alt, image_caption, published_at, deleted_at
    from public.posts
    where id = $1
    limit 1
    `,
    [id],
  );
  return rows[0] || null;
}

async function validatePost(pool, post) {
  if (!post) throw new Error('Post gerado nao encontrado.');
  if (post.deleted_at) throw new Error('Post gerado foi removido.');
  if (!['draft', 'scheduled', 'pending_review'].includes(post.status)) throw new Error(`Status inesperado no post gerado: ${post.status}`);
  if (!isSupabasePostImage(post.image_url)) {
    throw new Error('Imagem principal precisa estar no Supabase Storage em post-images.');
  }
  if (!(await imageLoads(post.image_url))) {
    throw new Error('Imagem principal nao carregou como imagem publica.');
  }
  if (!(await isImageCoverIn16by9(post.image_url))) {
    throw new Error('Imagem principal não está em proporção 16:9 real, com mínimo de 960x540 (imagem de capa inválida).');
  }

  const { rows } = await pool.query(
    `
    select id, title, status
    from public.posts
    where id <> $1
      and deleted_at is null
      and status in ('published'::public.post_status, 'scheduled'::public.post_status, 'pending_review'::public.post_status)
      and image_url = $2
    limit 1
    `,
    [post.id, post.image_url],
  );
  if (rows[0]) throw new Error(`Imagem ja usada por outro post: ${rows[0].title}`);
}

async function publishPost(pool, post) {
  if (post.status === 'scheduled' || post.status === 'pending_review') {
    return {
      id: post.id,
      slug: post.slug,
      title: post.title,
      status: post.status,
      published_at: post.published_at,
      skippedPublish: post.status,
    };
  }
  const { rows } = await pool.query(
    `
    update public.posts
    set
      status = 'published'::public.post_status,
      published_at = coalesce(published_at, now()),
      updated_at = now()
    where id = $1
      and status = 'draft'::public.post_status
      and deleted_at is null
    returning id, slug, title, published_at
    `,
    [post.id],
  );
  if (!rows[0]) throw new Error('Nao foi possivel publicar o post gerado.');
  return rows[0];
}

async function notifyPost(postId) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return { skipped: 'supabase_env_missing' };
  const response = await fetch(`${SUPABASE_URL}/functions/v1/notify-new-post`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ post_id: postId, force: true }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false) {
    return { skipped: `notify_failed_${response.status}` };
  }
  return data;
}

async function markSuggestionPublished(pool, manifest, post) {
  const suggestionId = String(manifest?.suggestionId || '').trim();
  if (!suggestionId) return;
  const message = post.status === 'scheduled'
    ? `Generada y agendada como ${post.slug}.`
    : post.status === 'pending_review'
      ? `Generada para revisión como ${post.slug}.`
      : `Publicada y validada como ${post.slug}.`;
  await pool.query(
    `
    update public.editorial_suggestions
    set status = 'accepted',
        generation_status = 'completed',
        generated_post_id = $3,
        generation_finished_at = now(),
        generation_error = null,
        reviewed_at = now(),
        reason = concat(coalesce(reason, ''), case when coalesce(reason, '') = '' then '' else E'\n' end, $2::text)
    where id = $1
    `,
    [suggestionId, message, post.id],
  );
}

async function main() {
  const manifest = await readManifest();
  if (manifest?.skipped) {
    console.log(`Publicacao ignorada: geracao pulada (${manifest.reason || 'sem motivo informado'}).`);
    return;
  }
  const pool = getPool();
  try {
    const post = await loadPost(pool, manifest.id);
    await validatePost(pool, post);
    const published = await publishPost(pool, post);
    await markSuggestionPublished(pool, manifest, published);
    if (published.skippedPublish) {
      console.log(`Post validado sem publicar agora (${published.skippedPublish}): ${published.title} (${published.slug})`);
    } else {
      const notify = await notifyPost(published.id);
      console.log(`Post publicado apos validacao: ${published.title} (${published.slug})`);
      if (notify?.skipped) console.log(`Notificacao: ${notify.skipped}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
