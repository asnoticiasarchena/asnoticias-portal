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
const PORTAL_PUBLIC_URL = readEnv('PORTAL_PUBLIC_URL', 'SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es';
const SENDGRID_API_KEY = readEnv('SENDGRID_API_KEY');
const SENDGRID_FROM_EMAIL = readEnv('SENDGRID_FROM_EMAIL') || 'news@asnoticias.es';
const SENDGRID_FROM_NAME = readEnv('SENDGRID_FROM_NAME') || 'AS Noticias';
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

const INVALID_SPANISH_TEXT_SYMBOL_PATTERN = /[\uFFFD\u25A0-\u25A3]/u;
const LETTER_PATTERN = /\p{Letter}/u;
const LATIN_SCRIPT_LETTER_PATTERN = /\p{Script_Extensions=Latin}/u;

function findInvalidSpanishTextScript(value) {
  const text = String(value || '');
  for (let index = 0; index < text.length;) {
    const codePoint = text.codePointAt(index);
    const char = String.fromCodePoint(codePoint || text.charCodeAt(index));
    const invalidSymbol = INVALID_SPANISH_TEXT_SYMBOL_PATTERN.test(char);
    const invalidLetter = LETTER_PATTERN.test(char) && !LATIN_SCRIPT_LETTER_PATTERN.test(char);
    if (invalidSymbol || invalidLetter) {
      const start = Math.max(0, index - 38);
      const end = Math.min(text.length, index + 39);
      return {
        char,
        sample: text.slice(start, end).replace(/\s+/g, ' ').trim(),
      };
    }
    index += char.length;
  }
  return null;
}

function findPostSpanishTextScriptIssue(post) {
  const fields = [
    ['title', post?.title],
    ['subtitle', post?.subtitle],
    ['summary', post?.summary],
    ['image_alt', post?.image_alt],
    ['image_caption', post?.image_caption],
  ];
  if (Array.isArray(post?.tags)) {
    post.tags.forEach((tag, index) => fields.push([`tags[${index}]`, tag]));
  } else {
    fields.push(['tags', post?.tags]);
  }
  if (Array.isArray(post?.content)) {
    post.content.forEach((block, index) => fields.push([`content[${index}]`, block]));
  } else {
    fields.push(['content', post?.content]);
  }
  for (const [field, value] of fields) {
    const issue = findInvalidSpanishTextScript(value);
    if (issue) return { field, ...issue };
  }
  return null;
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
    select id, slug, title, subtitle, summary, content, category, tags, status, image_url, image_alt, image_caption, published_at, deleted_at, editorial_meta
    from public.posts
    where id = $1
    limit 1
    `,
    [id],
  );
  return rows[0] || null;
}

function normalizeTopicText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9ñ\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TOPIC_STOP_WORDS = new Set([
  'actualidad', 'agenda', 'abaran', 'archena', 'articulo', 'ayuntamiento', 'blanca', 'cieza', 'cotillas',
  'cultura', 'desde', 'esta', 'este', 'estos', 'estas', 'fuente', 'general', 'local', 'lorqui', 'manana',
  'miercoles', 'municipal', 'municipio', 'murcia', 'noticia', 'noticias', 'nueva', 'nuevo', 'para', 'publicado',
  'region', 'regional', 'ricote', 'segun', 'servicio', 'servicios', 'sobre', 'torres', 'valle', 'vecinos',
  'viernes', 'martes', 'jueves', 'sabado', 'domingo', 'lunes', 'enero', 'febrero', 'marzo', 'abril', 'mayo',
  'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]);

const TOPIC_ANCHOR_TOKENS = new Set([
  'asamblea', 'balneario', 'bienestar', 'campeonato', 'certamen', 'congreso', 'deportiva', 'deportivo',
  'encuentro', 'festival', 'foro', 'jornada', 'jornadas', 'recuperacion', 'salud', 'termales', 'termalismo',
  'termatalia', 'tratamientos', 'turismo', 'villas',
]);

function getTopicTokens(value) {
  return [...new Set(normalizeTopicText(value)
    .split(/\s+/)
    .map((token) => token.replace(/^-+|-+$/g, ''))
    .filter((token) => token.length >= 5 && !TOPIC_STOP_WORDS.has(token) && !/^\d+$/.test(token)))];
}

function postTopicText(post) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta : {};
  return [
    post?.title,
    post?.subtitle,
    post?.summary,
    Array.isArray(post?.tags) ? post.tags.join(' ') : '',
    Array.isArray(post?.content) ? post.content.join(' ') : '',
    meta.primaryUrl,
    meta.primarySource,
    ...(Array.isArray(meta.consultedSources) ? meta.consultedSources.flatMap((source) => [source?.name, source?.url]) : []),
  ].filter(Boolean).join(' ');
}

function isNearDuplicateTopic(candidateText, existingText) {
  const candidateTokens = getTopicTokens(candidateText);
  const existingTokens = getTopicTokens(existingText);
  if (candidateTokens.length < 4 || existingTokens.length < 4) return false;
  const existingSet = new Set(existingTokens);
  const sharedTokens = candidateTokens.filter((token) => existingSet.has(token));
  const overlapRatio = sharedTokens.length / Math.max(1, Math.min(candidateTokens.length, existingTokens.length));
  const anchorCount = sharedTokens.filter((token) => TOPIC_ANCHOR_TOKENS.has(token)).length;
  if (sharedTokens.length >= 9 && overlapRatio >= 0.5) return true;
  if (sharedTokens.length >= 7 && overlapRatio >= 0.38 && anchorCount >= 4) return true;
  return false;
}

async function findExistingTopicDuplicate(pool, post) {
  if (post.status === 'published') return null;
  const candidateText = postTopicText(post);
  if (!candidateText.trim()) return null;
  const { rows } = await pool.query(
    `
    select id, title, summary, category, tags, content, editorial_meta
    from public.posts
    where id <> $1
      and deleted_at is null
      and status in ('published'::public.post_status, 'scheduled'::public.post_status, 'pending_review'::public.post_status)
      and coalesce(published_at, created_at) >= now() - interval '180 days'
    order by coalesce(published_at, created_at) desc
    limit 350
    `,
    [post.id],
  );
  return rows.find((row) => isNearDuplicateTopic(candidateText, postTopicText(row))) || null;
}

function findPostTextQualityIssue(post) {
  const fields = [
    ['title', post?.title],
    ['subtitle', post?.subtitle],
    ['summary', post?.summary],
    ['image_caption', post?.image_caption],
  ];
  if (Array.isArray(post?.content)) {
    post.content.forEach((block, index) => fields.push([`content[${index}]`, block]));
  }
  for (const [field, value] of fields) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (/\b(de|del|en|con|por|para)\s+\1\b/i.test(text)) {
      return { field, reason: 'repeated_preposition', sample: text.slice(0, 180) };
    }
    if (/\b(?:de|del|en|con|por|para)\s*[.;:!?](?:\s|$)/i.test(text)) {
      return { field, reason: 'dangling_preposition', sample: text.slice(0, 180) };
    }
  }
  return null;
}

async function validatePost(pool, post) {
  if (!post) throw new Error('Post gerado nao encontrado.');
  if (post.deleted_at) throw new Error('Post gerado foi removido.');
  if (!['draft', 'scheduled', 'pending_review', 'published'].includes(post.status)) throw new Error(`Status inesperado no post gerado: ${post.status}`);
  const scriptIssue = findPostSpanishTextScriptIssue(post);
  if (scriptIssue) {
    throw new Error(`Texto editorial contem caracteres no latinos em ${scriptIssue.field}: ${scriptIssue.sample}`);
  }
  if (!isSupabasePostImage(post.image_url)) {
    throw new Error('Imagem principal precisa estar no Supabase Storage em post-images.');
  }
  if (!(await imageLoads(post.image_url))) {
    throw new Error('Imagem principal nao carregou como imagem publica.');
  }
  if (!(await isImageCoverIn16by9(post.image_url))) {
    throw new Error('Imagem principal não está em proporção 16:9 real, com mínimo de 960x540 (imagem de capa inválida).');
  }
  const textQualityIssue = findPostTextQualityIssue(post);
  if (textQualityIssue) {
    throw new Error(`Texto editorial com frase quebrada em ${textQualityIssue.field}: ${textQualityIssue.sample}`);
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

  const duplicate = await findExistingTopicDuplicate(pool, post);
  if (duplicate) throw new Error(`Assunto ja coberto no portal: ${duplicate.title}`);
}

async function publishPost(pool, post) {
  const pendingDistributionAudit = post.editorial_meta?.distributionAudit?.status === 'pending';
  if (post.status === 'published') {
    return {
      id: post.id,
      slug: post.slug,
      title: post.title,
      status: post.status,
      published_at: post.published_at,
      pendingDistributionAudit,
      alreadyPublished: true,
    };
  }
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
  return { ...rows[0], pendingDistributionAudit };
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

async function processPostSocialQueue(postId) {
  if (!SUPABASE_SERVICE_ROLE_KEY) return { skipped: 'service_role_missing' };
  const endpoint = new URL('/api/portal-social-publish', PORTAL_PUBLIC_URL.replace(/\/+$/, ''));
  endpoint.searchParams.set('post_id', postId);
  endpoint.searchParams.set('limit', '10');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false) {
    return { skipped: `social_publish_failed_${response.status}`, error: data?.error || '' };
  }
  return data;
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function sendPublicSuggestionPublishedEmail(publicSuggestion, post) {
  const email = normalizeEmail(publicSuggestion?.contact);
  if (!SENDGRID_API_KEY || !isValidEmail(email) || post.status !== 'published') return { skipped: true };
  const postUrl = `https://asnoticias.es/noticia/${post.slug}`;
  const name = publicSuggestion.name ? `, ${publicSuggestion.name}` : '';
  const html = `<!doctype html>
<html><body style="margin:0;background:#f5f7f8;font-family:Arial,Helvetica,sans-serif;color:#172126">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f7f8;padding:28px 14px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e6ecef">
        <tr><td style="padding:28px 28px 8px">
          <p style="margin:0 0 10px;color:#087ea4;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase">AS Noticias</p>
          <h1 style="margin:0;font-size:26px;line-height:1.18;color:#111827">Tu sugerencia ya está publicada</h1>
        </td></tr>
        <tr><td style="padding:12px 28px 8px;font-size:16px;line-height:1.62;color:#34444c">
          <p style="margin:0 0 14px">Hola${escapeHtml(name)}.</p>
          <p style="margin:0 0 14px">Gracias por ayudar a contar lo que pasa cerca. La redacción aceptó tu pauta y ya está publicada en AS Noticias.</p>
          <p style="margin:0"><strong>${escapeHtml(post.title)}</strong></p>
        </td></tr>
        <tr><td style="padding:16px 28px 28px"><a href="${escapeHtml(postUrl)}" style="display:inline-block;background:#087ea4;color:#ffffff;text-decoration:none;border-radius:8px;padding:12px 18px;font-weight:700">Leer la noticia</a></td></tr>
        <tr><td style="padding:18px 28px;background:#f8fafb;color:#7a878d;font-size:12px;line-height:1.5">Recibes este mensaje porque enviaste una sugerencia de pauta a AS Noticias.</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SENDGRID_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email }] }],
      from: { email: SENDGRID_FROM_EMAIL, name: SENDGRID_FROM_NAME },
      subject: 'Tu sugerencia ya está publicada en AS Noticias',
      content: [
        { type: 'text/plain', value: `Hola${name}.\n\nLa redacción aceptó tu pauta y ya está publicada en AS Noticias.\n\n${post.title}\n${postUrl}` },
        { type: 'text/html', value: html },
      ],
      tracking_settings: {
        click_tracking: { enable: false, enable_text: false },
        open_tracking: { enable: false },
      },
    }),
  });
  if (!response.ok) throw new Error(`SendGrid ${response.status}: ${await response.text()}`);
  return { messageId: response.headers.get('x-message-id') || '' };
}

async function markSuggestionPublished(pool, manifest, post) {
  const suggestionId = String(manifest?.suggestionId || '').trim();
  if (!suggestionId) return;
  const message = post.status === 'scheduled'
    ? `Generada y agendada como ${post.slug}.`
    : post.status === 'pending_review'
      ? `Generada para revisión como ${post.slug}.`
      : `Publicada y validada como ${post.slug}.`;
  const { rows } = await pool.query(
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
    returning id, generation_options
    `,
    [suggestionId, message, post.id],
  );

  const publicSuggestionId = String(rows[0]?.generation_options?.publicSuggestionId || '').trim();
  if (!publicSuggestionId) return;
  const { rows: publicRows } = await pool.query(
    `
    update public.public_news_suggestions
    set status = case when $3::text = 'published' then 'published' else status end,
        published_post_id = $2,
        updated_at = now()
    where id = $1
    returning id, name, contact, status, notified_published_at
    `,
    [publicSuggestionId, post.id, post.status || 'published'],
  );
  const publicSuggestion = publicRows[0];
  if (publicSuggestion && post.status === 'published' && !publicSuggestion.notified_published_at) {
    try {
      await sendPublicSuggestionPublishedEmail(publicSuggestion, post);
      await pool.query(
        `update public.public_news_suggestions set notified_published_at = now(), updated_at = now() where id = $1`,
        [publicSuggestionId],
      );
    } catch (error) {
      console.warn(`Email de pauta publicada no enviado: ${error.message || error}`);
    }
  }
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
    } else if (published.alreadyPublished) {
      if (published.pendingDistributionAudit) {
        console.log(`Post já estava publicado sem alcance; auditoria de distribuição decidirá canais: ${published.title} (${published.slug})`);
        return;
      }
      const social = await processPostSocialQueue(published.id);
      console.log(`Post já estava publicado; fila social conferida imediatamente: ${published.title} (${published.slug})`);
      if (social?.skipped) console.log(`Social: ${social.skipped}${social.error ? ` (${social.error})` : ''}`);
      else console.log(`Social processado imediatamente: ${social.processed || 0}`);
    } else {
      if (published.pendingDistributionAudit) {
        console.log(`Post publicado sem alcance; auditoria de distribuição decidirá canais: ${published.title} (${published.slug})`);
        return;
      }
      const notify = await notifyPost(published.id);
      const social = await processPostSocialQueue(published.id);
      console.log(`Post publicado apos validacao: ${published.title} (${published.slug})`);
      if (notify?.skipped) console.log(`Notificacao: ${notify.skipped}`);
      if (social?.skipped) console.log(`Social: ${social.skipped}${social.error ? ` (${social.error})` : ''}`);
      else console.log(`Social processado imediatamente: ${social.processed || 0}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
