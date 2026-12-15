// Saves a hand-written special (JSON file in the repo) as a DRAFT for editor review.
// Never publishes: inserts or updates only a post whose status is 'draft'.
// The draft is marked silent (editorialDistribution 'silent', every channel off), so even when an
// editor later publishes it from the panel, the database triggers queue no social post, push or email.
//
// DRAFT_FILE: path to the JSON (slug, title, subtitle, summary, category, tags, imageUrl, coverPosition,
// imageAlt, imageCaption, authorName, territory, references [{name,url}], markdown).
// Every photo in the markdown, and the cover, is copied to the post-images bucket as WebP, so the post
// never depends on another site's server. The cover is one photo cut to 1600x900 (16:9); coverPosition
// (a sharp position such as 'top' or 'attention', the default) picks which part of the photo is kept.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

const DATABASE_URL = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const DRAFT_FILE = readEnv('DRAFT_FILE');
if (!DATABASE_URL) throw new Error('DATABASE_URL ausente.');
if (!DRAFT_FILE) throw new Error('DRAFT_FILE ausente.');

const draft = JSON.parse(await fs.readFile(path.resolve(DRAFT_FILE), 'utf8'));

const SUPABASE_URL = readEnv('SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL').replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const STORAGE_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/post-images/`;
const storageFolder = `manual/${draft.storageDate || new Date().toISOString().slice(0, 10)}/${draft.slug}`;
let storage = null;

async function downloadImage(url) {
  const response = await fetch(url, {
    headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8', 'User-Agent': 'AS Noticias editorial/1.0' },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Foto indisponível (${response.status}): ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length) throw new Error(`Foto vazia: ${url}`);
  return buffer;
}

async function upload(buffer, name) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error('SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY ausente para subir as fotos.');
  storage ||= createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const objectPath = `${storageFolder}/${name}`;
  const { error } = await storage.storage.from('post-images').upload(objectPath, buffer, { contentType: 'image/webp', upsert: true });
  if (error) throw new Error(`Falha ao subir ${objectPath}: ${error.message}`);
  return storage.storage.from('post-images').getPublicUrl(objectPath).data.publicUrl;
}

// A photo URL may end in #crop=left,top,width,height (fractions of the photo) to keep only part of it,
// for example to leave out someone standing beside the person the block is about.
async function mirrorImage(url) {
  if (!url || url.startsWith(STORAGE_PREFIX)) return url;
  const [address, fragment = ''] = url.split('#');
  const crop = fragment.match(/^crop=([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/);
  let image = sharp(await sharp(await downloadImage(address)).rotate().toBuffer());
  let resize = { width: 1600, withoutEnlargement: true };
  let enlarged = false;
  if (crop) {
    const { width, height } = await image.metadata();
    const [left, top, cropWidth, cropHeight] = crop.slice(1).map(Number);
    const box = {
      left: Math.round(width * left),
      top: Math.round(height * top),
      width: Math.min(Math.round(width * cropWidth), width - Math.round(width * left)),
      height: Math.min(Math.round(height * cropHeight), height - Math.round(height * top)),
    };
    const cropped = await image.extract(box).toBuffer();
    // A small cut-out is enlarged up to twice its size, so it does not look tiny next to the other photos.
    const target = Math.min(1000, box.width * 2);
    image = sharp(cropped);
    if (box.width < target) {
      resize = { width: target, kernel: 'lanczos3' };
      enlarged = true;
    }
  }
  image = image.resize(resize);
  if (enlarged) image = image.sharpen({ sigma: 0.6 });
  const webp = await image.webp({ quality: 84 }).toBuffer();
  const hash = crypto.createHash('sha1').update(url).digest('hex').slice(0, 12);
  return upload(webp, `${hash}.webp`);
}

async function buildCover(url, position) {
  if (!url) throw new Error('imageUrl vazio.');
  const webp = await sharp(await downloadImage(url)).rotate()
    .resize(1600, 900, { fit: 'cover', position: position || sharp.strategy.attention })
    .webp({ quality: 84 }).toBuffer();
  const hash = crypto.createHash('sha1').update(`${url}|${position || ''}`).digest('hex').slice(0, 12);
  return upload(webp, `cover-${hash}.webp`);
}

const imagePattern = /^(\s*!\[[^\]]*\]\()([^)\s]+)(\)\s*)$/;
const markdownLines = [];
for (const line of String(draft.markdown || '').split('\n')) {
  const match = line.match(imagePattern);
  markdownLines.push(match ? `${match[1]}${await mirrorImage(match[2])}${match[3]}` : line);
}
draft.markdown = markdownLines.join('\n');
draft.imageUrl = await buildCover(draft.imageUrl, draft.coverPosition);

// Same block rules as the editorial panel (markdownToContentBlocks).
function markdownToBlocks(markdown) {
  const blocks = [];
  let paragraph = [];
  let list = [];
  let quote = [];
  const flush = () => {
    const text = paragraph.join(' ').replace(/\s+/g, ' ').trim();
    if (text) blocks.push(text);
    if (list.length) blocks.push(list.join('\n'));
    if (quote.length) blocks.push(quote.join('\n'));
    paragraph = [];
    list = [];
    quote = [];
  };
  for (const rawLine of String(markdown || '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) { flush(); continue; }
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(line) || /^#{2,3}\s+/.test(line)) { flush(); blocks.push(line); continue; }
    if (/^-\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      const text = paragraph.join(' ').replace(/\s+/g, ' ').trim();
      if (text) blocks.push(text);
      paragraph = [];
      list.push(line.replace(/^\d+\.\s+/, '- '));
      continue;
    }
    if (/^>\s+/.test(line)) { quote.push(line); continue; }
    if (list.length || quote.length) {
      if (list.length) blocks.push(list.join('\n'));
      if (quote.length) blocks.push(quote.join('\n'));
      list = [];
      quote = [];
    }
    paragraph.push(line);
  }
  flush();
  return blocks.filter(Boolean);
}

const content = markdownToBlocks(draft.markdown);
const required = { slug: draft.slug, title: draft.title, summary: draft.summary, imageUrl: draft.imageUrl };
for (const [key, value] of Object.entries(required)) {
  if (!String(value || '').trim()) throw new Error(`Campo obrigatório vazio no rascunho: ${key}`);
}
if (draft.title.length < 8 || draft.title.length > 180) throw new Error('Título precisa ter entre 8 e 180 caracteres.');
if (draft.summary.length < 20 || draft.summary.length > 600) throw new Error('Resumo precisa ter entre 20 e 600 caracteres.');
if (!content.length) throw new Error('Texto vazio.');

const silentChannels = Object.fromEntries([
  'push', 'email', 'instagram_feed', 'instagram_story', 'instagram_reel', 'whatsapp_channel', 'x_twitter',
  'threads', 'facebook', 'linkedin', 'youtube', 'tiktok',
].map((key) => [key, false]));

const meta = {
  territory: draft.territory || 'Archena',
  editorialDistribution: 'silent',
  manualPublicationMode: 'portal_only_immediate',
  publicationChannels: silentChannels,
  consultedSources: (draft.references || []).map((ref) => ({ name: String(ref.name || ''), url: String(ref.url || '') })),
  // A compilation has no single primary source. Leaving primaryUrl empty keeps the duplicate-topic
  // trigger from matching this draft to an older post that used the same source URL.
  primarySource: draft.primarySource || null,
  primaryUrl: draft.primaryUrl || null,
  specialReport: draft.specialReport || null,
  reviewNote: draft.reviewNote || 'Especial escrito a mano: revisar y aprobar antes de publicar.',
};

const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
  max: 1,
});
const client = await pool.connect();
try {
  await client.query('begin');
  const { rows: existing } = await client.query(
    'select id, status::text as status from public.posts where slug = $1 for update',
    [draft.slug],
  );
  const values = [
    draft.slug, draft.title, draft.subtitle || null, draft.summary, JSON.stringify(content),
    draft.category || 'noticias', draft.tags || [], draft.imageUrl, draft.imageAlt || draft.title,
    draft.imageCaption || null, draft.authorName || 'Redacción', JSON.stringify(meta),
  ];
  let id;
  if (existing[0]) {
    if (existing[0].status !== 'draft') {
      throw new Error(`O post ${draft.slug} já existe com status ${existing[0].status}; só rascunhos são alterados.`);
    }
    ({ rows: [{ id }] } = await client.query(
      `update public.posts
          set slug = $1, title = $2, subtitle = $3, summary = $4, content = $5::jsonb,
              category = $6::public.post_category, tags = $7, image_url = $8, image_alt = $9,
              image_caption = $10, author_name = $11, editorial_meta = editorial_meta || $12::jsonb,
              is_featured = false, is_breaking = false, published_at = null, updated_at = now()
        where id = $13 and status = 'draft'::public.post_status
        returning id`,
      [...values, existing[0].id],
    ));
    console.log(`Rascunho atualizado: ${id}`);
  } else {
    ({ rows: [{ id }] } = await client.query(
      `insert into public.posts
         (slug, title, subtitle, summary, content, category, tags, image_url, image_alt, image_caption,
          author_name, editorial_meta, source_kind, status, is_featured, is_breaking, published_at)
       values ($1, $2, $3, $4, $5::jsonb, $6::public.post_category, $7, $8, $9, $10, $11, $12::jsonb,
               'manual', 'draft', false, false, null)
       returning id`,
      values,
    ));
    console.log(`Rascunho criado: ${id}`);
  }
  const { rows: [check] } = await client.query(
    `select p.status::text as status, p.editorial_meta->>'editorialDistribution' as distribution,
            p.editorial_meta->'publicationChannels' as channels,
            (select count(*) from public.portal_social_publications s where s.post_id = p.id)::int as social_queue
       from public.posts p where p.id = $1`,
    [id],
  );
  if (check.status !== 'draft' || check.social_queue !== 0) {
    throw new Error(`Verificação falhou: ${JSON.stringify(check)}`);
  }
  await client.query('commit');
  const summary = [
    '# Rascunho salvo (não publicado)',
    '',
    `- id: \`${id}\``,
    `- slug: \`${draft.slug}\``,
    `- status: ${check.status}`,
    `- distribuição: ${check.distribution} (sem redes, push ou e-mail)`,
    `- blocos de texto: ${content.length}`,
    `- fila de redes: ${check.social_queue}`,
    '',
  ].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  const { rows: [saved] } = await client.query(
    `select id, slug, title, subtitle, summary, content, category, tags, image_url, image_alt, image_caption,
            status, created_at, editorial_meta from public.posts where id = $1`,
    [id],
  );
  const previewFile = path.join(process.cwd(), '.asnoticias-portal', 'preview', 'post.json');
  await fs.mkdir(path.dirname(previewFile), { recursive: true });
  await fs.writeFile(previewFile, `${JSON.stringify({ post: saved }, null, 2)}\n`, 'utf8');
} catch (error) {
  await client.query('rollback');
  throw error;
} finally {
  client.release();
  await pool.end();
}
