import pg from 'pg';

const DATABASE_URL = process.env.DATABASE_URL || '';
const PORTAL_ORIGIN = (process.env.PORTAL_PUBLIC_URL || 'https://asnoticias.es').replace(/\/+$/, '');
const { Pool } = pg;

const INSTAGRAM_POST_URL = 'https://www.instagram.com/p/Db-x8_oRDAN/';
const INSTAGRAM_PROFILE_URL = 'https://www.instagram.com/instagram/';
const MOSSERI_PROFILE_URL = 'https://www.instagram.com/mosseri/';
const TARGET_SLUGS = [
  'novo-logo-do-instagram-mostra-que-ate-plataformas-precisam-parecer-mais-humanas-0a5bf4',
  'instagram-muda-assinatura-visual-e-lembra-marcas-que-identidade-tambem-e-conversa-ff4b23',
];

function cleanText(value, fallback = 'matéria do AS Noticias') {
  const text = String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\[\]()`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (text || fallback).slice(0, 120);
}

function normalizeContent(content) {
  return Array.isArray(content)
    ? content.map((item) => String(item || '').trim()).filter(Boolean)
    : [];
}

function normalizeMeta(meta) {
  return meta && typeof meta === 'object' && !Array.isArray(meta) ? { ...meta } : {};
}

function hasLinkTo(content, url) {
  return content.some((block) => String(block || '').includes(url));
}

function hasInstagramEmbed(content) {
  return content.some((block) => /^\[instagram\]\(https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?\)/i.test(String(block || '').trim()));
}

function hasPortalLink(content) {
  return content.some((block) => /\[[^\]]+\]\((?:https:\/\/portal\.oformi\.com\.br|\/noticia\/)[^)]+\)/i.test(String(block || '')));
}

function ensureInstagramSourceLinks(content) {
  const sourceSentence = ` A mudança foi apresentada em [publicação pública de Adam Mosseri](${INSTAGRAM_POST_URL}) e reforça como o [Instagram](${INSTAGRAM_PROFILE_URL}) vem tratando identidade visual como parte da experiência da plataforma.`;
  const mosseriSentence = ` O contexto também aparece no perfil de [Adam Mosseri](${MOSSERI_PROFILE_URL}), hoje uma das principais fontes públicas para mudanças do Instagram.`;
  const nextContent = [...content];
  if (!hasLinkTo(nextContent, INSTAGRAM_POST_URL) && nextContent.length) {
    nextContent[0] = String(nextContent[0]).replace(/\s+$/, '') + sourceSentence;
  }
  if (!hasLinkTo(nextContent, MOSSERI_PROFILE_URL) && nextContent.length > 1) {
    nextContent[1] = String(nextContent[1]).replace(/\s+$/, '') + mosseriSentence;
  }
  return nextContent.length ? nextContent : [sourceSentence.trim(), mosseriSentence.trim()];
}

function ensureInstagramEmbed(content) {
  if (hasInstagramEmbed(content)) return content;
  const insertAt = Math.min(2, Math.max(1, content.length));
  return [...content.slice(0, insertAt), `[instagram](${INSTAGRAM_POST_URL})`, ...content.slice(insertAt)];
}

async function collectRelatedLinks(pool, currentPost) {
  const { rows } = await pool.query(
    `
    select title, slug
    from public.posts
    where deleted_at is null
      and status = 'published'::public.post_status
      and slug is not null
      and id <> $1
    order by coalesce(published_at, created_at) desc
    limit 16
    `,
    [currentPost.id],
  );

  const haystack = [
    currentPost.title,
    currentPost.summary,
    ...(normalizeContent(currentPost.content)),
    ...(Array.isArray(currentPost.tags) ? currentPost.tags : []),
  ].join(' ').toLowerCase();

  return rows
    .map((row) => {
      const words = cleanText(row.title, '')
        .toLowerCase()
        .split(/[^a-z0-9áéíóúâêôãõç]+/i)
        .filter((word) => word.length > 4);
      const score = words.reduce((total, word) => total + (haystack.includes(word) ? 1 : 0), 0);
      return {
        title: cleanText(row.title),
        url: `${PORTAL_ORIGIN}/noticia/${row.slug}`,
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
}

function ensureInternalLinks(content, links) {
  if (hasPortalLink(content) || !links.length) return content;
  const [primary, secondary] = links;
  const sentence = secondary
    ? ` No AS Noticias, a leitura se completa com [${primary.title}](${primary.url}) e [${secondary.title}](${secondary.url}).`
    : ` No AS Noticias, a leitura se completa com [${primary.title}](${primary.url}).`;
  const insertAt = Math.min(1, content.length - 1);
  return content.map((block, index) => (
    index === insertAt ? String(block).replace(/\s+$/, '') + sentence : block
  ));
}

function ensureMeta(meta) {
  const consultedSources = Array.isArray(meta.consultedSources) ? [...meta.consultedSources] : [];
  const sourceAlreadyPresent = consultedSources.some((source) => String(source?.url || source?.link || source).includes(INSTAGRAM_POST_URL));
  if (!sourceAlreadyPresent) {
    consultedSources.unshift({ name: 'Adam Mosseri no Instagram', url: INSTAGRAM_POST_URL });
  }

  const visualReferences = Array.isArray(meta.visualReferences) ? [...meta.visualReferences] : [];
  const visualAlreadyPresent = visualReferences.some((reference) => String(reference?.sourceUrl || reference?.url || '').includes(INSTAGRAM_POST_URL));
  if (!visualAlreadyPresent) {
    visualReferences.unshift({
      label: 'Nova assinatura visual do Instagram',
      sourceUrl: INSTAGRAM_POST_URL,
      imageUrl: '',
      embedKind: 'instagram',
      caption: 'Publicação pública de Adam Mosseri com a atualização da assinatura visual do Instagram.',
    });
  }

  return {
    ...meta,
    primarySource: meta.primarySource || 'Adam Mosseri no Instagram',
    primaryUrl: meta.primaryUrl || INSTAGRAM_POST_URL,
    consultedSources: consultedSources.slice(0, 8),
    visualReferences: visualReferences.slice(0, 4),
  };
}

function getPool() {
  if (!DATABASE_URL) throw new Error('DATABASE_URL ausente.');
  return new Pool({
    connectionString: DATABASE_URL,
    ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
    max: 2,
  });
}

async function main() {
  const pool = getPool();
  let updated = 0;
  try {
    const { rows } = await pool.query(
      `
      select id, slug, title, summary, content, tags, editorial_meta
      from public.posts
      where deleted_at is null
        and slug = any($1::text[])
      order by coalesce(published_at, created_at) desc
      `,
      [TARGET_SLUGS],
    );

    for (const post of rows) {
      const originalContent = normalizeContent(post.content);
      const originalMeta = normalizeMeta(post.editorial_meta);
      let nextContent = ensureInstagramSourceLinks(originalContent);
      nextContent = ensureInstagramEmbed(nextContent);
      nextContent = ensureInternalLinks(nextContent, await collectRelatedLinks(pool, post));
      const nextMeta = ensureMeta(originalMeta);

      if (
        JSON.stringify(nextContent) === JSON.stringify(originalContent)
        && JSON.stringify(nextMeta) === JSON.stringify(originalMeta)
      ) {
        continue;
      }

      await pool.query(
        `
        update public.posts
        set content = $2::jsonb,
            editorial_meta = $3::jsonb,
            updated_at = now()
        where id = $1
        `,
        [post.id, JSON.stringify(nextContent), JSON.stringify(nextMeta)],
      );
      updated += 1;
      console.log(`Instagram atualizado: ${post.title}`);
    }

    console.log(`Correção das matérias do Instagram concluída. Posts atualizados: ${updated}`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
