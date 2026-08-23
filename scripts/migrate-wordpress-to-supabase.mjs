import crypto from 'node:crypto';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';

const WP_BASE_URL = (process.env.WP_BASE_URL || process.env.WORDPRESS_URL || 'https://blog.oformi.com.br').replace(/\/+$/, '');
const WP_USERNAME = process.env.WP_USERNAME || process.env.WORDPRESS_USERNAME || '';
const WP_APPLICATION_PASSWORD = process.env.WP_APPLICATION_PASSWORD || process.env.WP_APP_PASSWORD || process.env.WORDPRESS_APPLICATION_PASSWORD || '';
const DATABASE_URL = process.env.DATABASE_URL || '';
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_PUBLIC_SUPABASE_URL || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const IMPORT_LIMIT = Number.parseInt(process.env.WP_IMPORT_LIMIT || '28', 10);

const { Pool } = pg;

function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110) || 'noticia';
}

function decodeBasicEntities(value) {
  return String(value || '')
    .replace(/&#(\d+);/g, (match, code) => {
      const parsed = Number.parseInt(code, 10);
      return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : match;
    })
    .replace(/&#x([0-9a-f]+);/gi, (match, code) => {
      const parsed = Number.parseInt(code, 16);
      return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : match;
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&ndash;/g, '-')
    .replace(/&mdash;/g, '-')
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&hellip;/g, '...');
}

function stripTagsOnly(value) {
  return decodeBasicEntities(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePublicUrl(value, baseUrl = WP_BASE_URL) {
  const raw = decodeBasicEntities(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, baseUrl);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function htmlLinkToMarkdown(_match, href, label) {
  const cleanLabel = stripTagsOnly(label).replace(/[\[\]()`]/g, ' ').trim();
  const url = normalizePublicUrl(href);
  return cleanLabel && url ? `[${cleanLabel}](${url})` : cleanLabel;
}

function imageMarkdownFromHtml(html, fallbackLabel = 'Imagem do conteúdo original') {
  const src = normalizePublicUrl(String(html || '').match(/\s(?:src|data-src)=["']([^"']+)["']/i)?.[1]);
  if (!src) return '';
  const alt = stripTagsOnly(String(html || '').match(/\salt=["']([^"']*)["']/i)?.[1] || fallbackLabel).replace(/[\[\]()`]/g, ' ');
  return `![${alt || fallbackLabel}](${src})`;
}

function stripHtml(value) {
  return String(value || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, htmlLinkToMarkdown)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+\n/g, '\n')
    .replace(/\n\s+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function htmlToBlocks(value) {
  const normalized = String(value || '')
    .replace(/<figure[^>]*>([\s\S]*?)<\/figure>/gi, (_, figureHtml) => {
      const caption = stripTagsOnly(String(figureHtml).match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1] || '');
      const markdown = imageMarkdownFromHtml(figureHtml, caption || 'Imagem do conteúdo original');
      return markdown ? `\n\n${markdown}\n\n${caption ? `_${caption}_\n\n` : ''}` : '';
    })
    .replace(/<img[^>]+>/gi, (match) => {
      const markdown = imageMarkdownFromHtml(match);
      return markdown ? `\n\n${markdown}\n\n` : '';
    })
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, text) => `\n\n${stripHtml(text)}\n\n`)
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, text) => `\n\n${stripHtml(text)}\n\n`)
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, text) => `\n\n> ${stripHtml(text)}\n\n`);

  return stripHtml(normalized)
    .split(/\n{2,}/)
    .map((block) => block.trim().replace(/^#{1,6}\s+/, ''))
    .filter((block) => block.length > 24)
    .filter((block) => !/^D-\d+\s*[-–—]/i.test(block))
    .slice(0, 18);
}

function mapTopicToDbCategory(topic) {
  const normalized = String(topic || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/(brand|marca|posicion|identidade|reputacao|branding)/.test(normalized)) return 'economia';
  if (/(design|ux|ui|produto|interface|visual|tipografia)/.test(normalized)) return 'empresas';
  if (/(ia|inteligencia artificial|tech|tecnologia|plataforma|automacao|dados)/.test(normalized)) return 'geopolitica';
  if (/(criatividade|campanha|conteudo|audiovisual|cultura|creator|social)/.test(normalized)) return 'agro';
  if (/(opiniao|coluna|analise|ensaio)/.test(normalized)) return 'opiniao';
  return 'mercados';
}

function decodeTitle(value) {
  return stripHtml(value)
    .replace(/\s+/g, ' ')
    .trim();
}

function getEmbeddedMedia(post) {
  return post?._embedded?.['wp:featuredmedia']?.[0]?.source_url
    || post?._embedded?.['wp:featuredmedia']?.[0]?.media_details?.sizes?.large?.source_url
    || '';
}

function extensionFromImage(imageUrl, contentType) {
  const pathname = (() => {
    try {
      return new URL(imageUrl).pathname;
    } catch {
      return '';
    }
  })();
  const extension = pathname.match(/\.(avif|webp|png|jpe?g)$/i)?.[1]?.toLowerCase();
  if (extension) return extension === 'jpeg' ? 'jpg' : extension;
  if (/png/i.test(contentType)) return 'png';
  if (/avif/i.test(contentType)) return 'avif';
  if (/webp/i.test(contentType)) return 'webp';
  return 'jpg';
}

async function mirrorImageToSupabase(imageUrl, slug) {
  if (!imageUrl || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return imageUrl;
  if (imageUrl.startsWith(`${SUPABASE_URL}/storage/v1/object/public/post-images/`)) return imageUrl;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(imageUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        'User-Agent': 'AS Noticias WordPress migration/1.0',
      },
    });
    if (!response.ok) return imageUrl;

    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return imageUrl;

    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) return imageUrl;

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const extension = extensionFromImage(imageUrl, contentType);
    const hash = crypto.createHash('sha1').update(imageUrl).digest('hex').slice(0, 12);
    const objectPath = `wordpress/${new Date().toISOString().slice(0, 10)}/${slug}-${hash}.${extension}`;
    const { error } = await supabase.storage.from('post-images').upload(objectPath, buffer, {
      contentType,
      upsert: true,
    });
    if (error) {
      console.warn(`Imagem mantida no WordPress (${slug}): ${error.message}`);
      return imageUrl;
    }

    const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
    return data.publicUrl || imageUrl;
  } catch (error) {
    console.warn(`Imagem mantida no WordPress (${slug}): ${error.message}`);
    return imageUrl;
  } finally {
    clearTimeout(timeout);
  }
}

function getTermNames(post) {
  const terms = post?._embedded?.['wp:term'] || [];
  return terms.flatMap((group) => Array.isArray(group) ? group.map((term) => String(term?.name || '').trim()).filter(Boolean) : []);
}

function buildWpHeaders() {
  const headers = { Accept: 'application/json' };
  if (WP_USERNAME && WP_APPLICATION_PASSWORD) {
    headers.Authorization = `Basic ${Buffer.from(`${WP_USERNAME}:${WP_APPLICATION_PASSWORD}`).toString('base64')}`;
  }
  return headers;
}

async function fetchWordPressPosts() {
  const url = new URL(`${WP_BASE_URL}/wp-json/wp/v2/posts`);
  url.searchParams.set('per_page', String(Math.min(Math.max(IMPORT_LIMIT, 1), 100)));
  url.searchParams.set('page', '1');
  url.searchParams.set('status', 'publish');
  url.searchParams.set('orderby', 'date');
  url.searchParams.set('order', 'desc');
  url.searchParams.set('_embed', '1');

  const response = await fetch(url, { headers: buildWpHeaders() });
  if (!response.ok) {
    throw new Error(`WordPress respondeu ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

function toPortalPost(post, index) {
  const title = decodeTitle(post.title?.rendered || post.title || '');
  const summary = decodeTitle(post.excerpt?.rendered || '').slice(0, 560) || title;
  const content = htmlToBlocks(post.content?.rendered || '');
  const tags = getTermNames(post).slice(0, 12);
  const category = mapTopicToDbCategory([title, summary, ...tags].join(' '));
  const slug = slugify(post.slug || title);
  const imageUrl = getEmbeddedMedia(post);
  const publishedAt = post.date_gmt ? `${post.date_gmt.replace(/Z$/, '')}Z` : post.date || new Date().toISOString();

  return {
    legacy_id: `wordpress-${post.id}`,
    slug,
    title,
    subtitle: '',
    summary,
    content: content.length ? content : [summary],
    category,
    tags,
    image_url: imageUrl,
    image_alt: title,
    image_caption: imageUrl ? 'Imagen del contenido original.' : '',
    author_name: 'Redacción AS Noticias',
    author_id: null,
    source_kind: 'import',
    status: 'published',
    is_breaking: false,
    is_featured: index < 6,
    published_at: new Date(publishedAt).toISOString(),
    editorial_meta: {
      importedFrom: WP_BASE_URL,
      wordpressId: post.id,
      originalLink: post.link,
      importedAt: new Date().toISOString(),
    },
  };
}

async function upsertWithPostgres(posts) {
  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
    max: 2,
  });
  const client = await pool.connect();
  try {
    await client.query('begin');
    for (const post of posts) {
      await client.query(
        `
        insert into public.posts (
          legacy_id, slug, title, subtitle, summary, content, category, tags,
          image_url, image_alt, image_caption, author_name, author_id, source_kind,
          status, is_breaking, is_featured, published_at, editorial_meta
        )
        values (
          $1, $2, $3, $4, $5, $6::jsonb, $7::post_category, $8::text[],
          $9, $10, $11, $12, $13, $14::post_source_kind,
          $15::post_status, $16, $17, $18, $19::jsonb
        )
        on conflict (slug) do update set
          legacy_id = excluded.legacy_id,
          title = excluded.title,
          subtitle = excluded.subtitle,
          summary = excluded.summary,
          content = excluded.content,
          category = excluded.category,
          tags = excluded.tags,
          image_url = excluded.image_url,
          image_alt = excluded.image_alt,
          image_caption = excluded.image_caption,
          author_name = excluded.author_name,
          source_kind = excluded.source_kind,
          status = excluded.status,
          is_featured = excluded.is_featured,
          published_at = excluded.published_at,
          editorial_meta = excluded.editorial_meta,
          updated_at = now(),
          deleted_at = null
        `,
        [
          post.legacy_id,
          post.slug,
          post.title,
          post.subtitle,
          post.summary,
          JSON.stringify(post.content),
          post.category,
          post.tags,
          post.image_url,
          post.image_alt,
          post.image_caption,
          post.author_name,
          post.author_id,
          post.source_kind,
          post.status,
          post.is_breaking,
          post.is_featured,
          post.published_at,
          JSON.stringify(post.editorial_meta),
        ],
      );
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

async function upsertWithSupabase(posts) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Configure DATABASE_URL ou SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.');
  }
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { error } = await supabase.from('posts').upsert(posts, { onConflict: 'slug' });
  if (error) throw error;
}

async function main() {
  const wpPosts = await fetchWordPressPosts();
  const posts = [];
  for (const [index, wpPost] of wpPosts.entries()) {
    const post = toPortalPost(wpPost, index);
    if (post.title && post.summary) {
      post.image_url = await mirrorImageToSupabase(post.image_url, post.slug);
      if (post.image_url?.includes('/storage/v1/object/public/post-images/')) {
        post.image_caption = 'Imagen migrada para Supabase Storage.';
      }
      posts.push(post);
    }
  }
  if (!posts.length) {
    console.log('Nenhum post encontrado para importar.');
    return;
  }

  if (DATABASE_URL) {
    await upsertWithPostgres(posts);
  } else {
    await upsertWithSupabase(posts);
  }

  console.log(`Importados/atualizados ${posts.length} posts do WordPress no Supabase.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
