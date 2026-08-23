import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';

const TARGET_WIDTH = 1536;
const TARGET_HEIGHT = 864;
const TARGET_RATIO = TARGET_WIDTH / TARGET_HEIGHT;
const RATIO_TOLERANCE = 0.02;
const MIN_WIDTH = 960;
const MIN_HEIGHT = 540;
const { Pool } = pg;

function loadEnvFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = rawLine.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2] || '';
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    if (quoted) value = value.slice(1, -1);
    if (!(match[1] in process.env)) process.env[match[1]] = value;
  }
}

loadEnvFile(process.env.FORMI_ENV_FILE);
loadEnvFile(path.join(process.cwd(), '.vercel', '.env.production.local'));
loadEnvFile(path.join(process.cwd(), '.env.local'));
loadEnvFile(path.join(process.cwd(), '.env'));

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

function normalizeDatabaseUrlForPool(value) {
  if (!value) return value;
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

function slugify(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110) || 'post';
}

function isCoverRatio(width, height) {
  const ratio = width && height ? width / height : 0;
  return width >= MIN_WIDTH && height >= MIN_HEIGHT && Math.abs(ratio - TARGET_RATIO) <= RATIO_TOLERANCE;
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function postEditorialText(post) {
  return [
    post.title,
    post.subtitle,
    post.summary,
    Array.isArray(post.tags) ? post.tags.join(' ') : '',
  ].filter(Boolean).join(' ');
}

function shouldClearImageCaption(value) {
  const text = normalizeText(value);
  return /(capa editorial reimaginada|imagem editorial gerada|imagem relacionada pendente|referencia visual publica|imagem publica relacionada|fonte consultada|foto ilustrativa|imagem ilustrativa|imagem generica|generic image|stock image)/i.test(text);
}

function hasKnownBusinessSubject(text) {
  return /(google|youtube|meta|instagram|facebook|whatsapp|tiktok|apple|microsoft|openai|amazon|netflix|spotify|nike|adidas|coca-cola|coca cola|pepsi|mcdonald|burger king|nubank|itau|bradesco|santander|xp|renner|magalu|mercado livre|ifood|uber|99|intel|nvidia|samsung|modelo|corona|life360|kantar|nielsen|gartner|forrester|ipsos|decolar|dafiti|ray-ban|ray ban|essilorluxottica|walmart|carrefour|ambev|heineken|unilever|nestle|nestle|p&g|procter|loreal|l'oreal)/i.test(text);
}

function scoreStrategicText(text) {
  const signals = [
    [/\b(ceo|cmo|diretor(?:a)? de marketing|lideran[cç]a|executivo(?:s)?|executiva(?:s)?)\b/i, 30],
    [/\b(receita|faturamento|vendas?|market share|crescimento|expans[aã]o|rentabilidade|neg[oó]cio(?:s)?|empresa(?:s)?|companhia(?:s)?|mercado|opera[cç][aã]o)\b/i, 26],
    [/\b(varejo|retail|consumo|cliente(?:s)?|consumidor(?:es)?|e-?commerce|marketplace|loja(?:s)?|shopping)\b/i, 22],
    [/\b(produto(?:s)?|servi[cç]o(?:s)?|plataforma(?:s)?|app|aplicativo|assinatura|pre[cç]o(?:s)?|embalagem|packaging|interface)\b/i, 20],
    [/\b(marca(?:s)?|brand(?:s)?|branding|reposicionamento|posicionamento|identidade|rebrand|redesign|logo|logotipo|wordmark)\b/i, 18],
    [/\b(dado(?:s)?|pesquisa|relat[oó]rio|estudo|ranking|kantar|nielsen|gartner|forrester|ipsos)\b/i, 18],
    [/\b(intelig[eê]ncia artificial| IA\b| AI\b|automa[cç][aã]o|martech|adtech|privacidade|creator economy|social commerce|streaming|m[ií]dia digital)\b/i, 16],
    [/\b(aquisi[cç][aã]o|fus[aã]o|parceria estrat[eé]gica|joint venture|reestrutura[cç][aã]o|expans[aã]o)\b/i, 18],
  ];
  let score = hasKnownBusinessSubject(text) ? 22 : 0;
  for (const [pattern, points] of signals) {
    if (pattern.test(text)) score += points;
  }
  return score;
}

function scoreAgencyText(text) {
  const signals = [
    [/\b(ag[eê]ncia|agency|holding criativa|rede criativa|shop criativo)\b/i, 26],
    [/\b(cco|ccos|chief creative officer|diretor(?:a)? de cria[cç][aã]o|comando criativo|lideran[cç]a criativa)\b/i, 34],
    [/\b(redator(?:a)?|diretor(?:a)? de arte|planner|planejamento|atendimento|conta publicit[aá]ria)\b/i, 18],
    [/\b(produtora|filme publicit[aá]rio|comercial|case|portf[oó]lio|campanha assinada|pe[cç]a publicit[aá]ria)\b/i, 16],
    [/\b(j[uú]ri|jurado(?:s)?|festival|pr[eê]mio(?:s)?|awards?|cannes lions|d&ad|effie|clio|one show)\b/i, 14],
    [/\b(contrata|nomeia|chega(?:m)?|promove|refor[cç]a|muda comando|novo comando)\b/i, 18],
  ];
  return signals.reduce((score, [pattern, points]) => score + (pattern.test(text) ? points : 0), 0);
}

function hasHotEditorialSignal(text) {
  return /(lan[cç]a|lan[cç]amento|estreia|apresenta|anuncia|revela|nova identidade|novo logo|novo logotipo|rebrand|redesign|reposiciona|campanha rec[eé]m|campanha nova|ativa[cç][aã]o|atualiza|mudan[cç]a oficial|muda (?:identidade|marca|logo|logotipo|plataforma|produto|app|aplicativo|pre[cç]o|modelo)|altera (?:identidade|marca|logo|logotipo|plataforma|produto|app|aplicativo|pre[cç]o|modelo)|remove|encerra|abre|expande|aquisi[cç][aã]o|fus[aã]o|parceria estrat[eé]gica|reestrutura[cç][aã]o)/i.test(text);
}

function hasFeaturedEditorialSignal(text) {
  return /(lan[cç]a|lan[cç]amento|estreia|apresenta|anuncia|revela|nova identidade|novo logo|novo logotipo|rebrand|redesign|reposiciona|campanha|produto|plataforma|app|interface|embalagem|packaging|aquisi[cç][aã]o|fus[aã]o|parceria estrat[eé]gica|expans[aã]o|reestrutura[cç][aã]o|relat[oó]rio|estudo|pesquisa|dados|ranking)/i.test(text);
}

function classifyAutomationFlags(post) {
  const text = postEditorialText(post);
  const strategicScore = scoreStrategicText(text);
  const agencyScore = scoreAgencyText(text);
  const agencyOnly = agencyScore >= 44 && strategicScore < 50;
  const routine = /(pr[eê]mio|premia[cç][aã]o|awards?|j[uú]ri|festival|contrata|nomeia|promove|cco|ccos|comando criativo|estudo|pesquisa|relat[oó]rio|levantamento|dados|ranking|tend[eê]ncia)/i.test(text);
  const routineCanStillBeHot = /(lan[cç]a|lan[cç]amento|estreia|nova identidade|novo logo|novo logotipo|rebrand|redesign|aquisi[cç][aã]o|fus[aã]o|parceria estrat[eé]gica)/i.test(text);
  const hasBusinessSubject = hasKnownBusinessSubject(text) || /\b[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9&.-]{2,}(?:\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9&.-]{2,}){0,2}\b/.test(post.title || '');
  const isBreaking = hasBusinessSubject
    && hasHotEditorialSignal(text)
    && !agencyOnly
    && !(routine && !routineCanStillBeHot)
    && strategicScore >= 44;
  const isFeatured = hasBusinessSubject
    && hasFeaturedEditorialSignal(text)
    && !agencyOnly
    && strategicScore >= 54
    && !(/(pr[eê]mio|premia[cç][aã]o|awards?|j[uú]ri|festival|contrata|nomeia|promove|cco|ccos|comando criativo)/i.test(text) && strategicScore < 72)
    && !(/(estudo|pesquisa|relat[oó]rio|levantamento|dados|ranking|tend[eê]ncia)/i.test(text) && strategicScore < 68);
  return { isBreaking, isFeatured };
}

async function fetchImageBuffer(url) {
  const response = await fetch(url, {
    headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('image/')) throw new Error(`content-type ${contentType || 'missing'}`);
  return Buffer.from(await response.arrayBuffer());
}

async function buildSixteenByNineCover(inputBuffer) {
  const source = sharp(inputBuffer).rotate();
  const background = await source.clone()
    .resize(TARGET_WIDTH, TARGET_HEIGHT, { fit: 'cover', position: 'entropy' })
    .blur(28)
    .modulate({ brightness: 0.72, saturation: 0.92 })
    .webp({ quality: 86, effort: 5 })
    .toBuffer();
  const foreground = await source.clone()
    .resize(TARGET_WIDTH, TARGET_HEIGHT, { fit: 'inside', withoutEnlargement: false })
    .png({ compressionLevel: 9 })
    .toBuffer();
  const foregroundMeta = await sharp(foreground).metadata();
  const left = Math.max(0, Math.round((TARGET_WIDTH - (foregroundMeta.width || TARGET_WIDTH)) / 2));
  const top = Math.max(0, Math.round((TARGET_HEIGHT - (foregroundMeta.height || TARGET_HEIGHT)) / 2));

  return sharp(background)
    .composite([{ input: foreground, left, top }])
    .webp({ quality: 90, effort: 5 })
    .toBuffer();
}

async function uploadRepairedCover(supabase, post, buffer, previousUrl) {
  const hash = crypto.createHash('sha1').update(`${post.id}:${previousUrl}:${buffer.length}`).digest('hex').slice(0, 12);
  const objectPath = `repaired-aspect/${new Date().toISOString().slice(0, 10)}/${slugify(post.slug || post.title)}-${hash}.webp`;
  const { error } = await supabase.storage.from('post-images').upload(objectPath, buffer, {
    cacheControl: '31536000',
    contentType: 'image/webp',
    upsert: false,
  });
  if (error) throw error;
  const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
  return data.publicUrl;
}

const apply = process.argv.includes('--apply');
const limitArg = process.argv.find((arg) => arg.startsWith('--limit='));
const limit = Math.max(1, Math.min(Number.parseInt(limitArg?.split('=')[1] || '5000', 10) || 5000, 10000));
const databaseUrl = normalizeDatabaseUrlForPool(readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL'));
const supabaseUrl = readEnv('SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL');
const serviceRole = readEnv('SUPABASE_SERVICE_ROLE_KEY');

if (!databaseUrl) throw new Error('DATABASE_URL/SUPABASE_DATABASE_URL ausente.');
if (apply && (!supabaseUrl || !serviceRole)) throw new Error('SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY sao obrigatorios para --apply.');

const pool = new Pool({
  connectionString: databaseUrl,
  ssl: databaseUrl.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
  max: 1,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 5000,
  allowExitOnIdle: true,
});
const supabase = apply ? createClient(supabaseUrl, serviceRole, { auth: { persistSession: false } }) : null;
const summary = { scanned: 0, ok: 0, repaired: 0, wouldRepair: 0, captionsCleared: 0, flagsUpdated: 0, failed: [] };

try {
  const { rows } = await pool.query(
    `
    select
      id, slug, title, subtitle, summary, content, category, tags, source_kind,
      status, image_url, image_caption, is_breaking, is_featured, editorial_meta
    from public.posts
    where deleted_at is null
      and image_url is not null
      and image_url <> ''
    order by coalesce(published_at, created_at) desc
    limit $1
    `,
    [limit],
  );

  for (const post of rows) {
    summary.scanned += 1;
    try {
      const previousUrl = String(post.image_url || '').trim();
      let nextUrl = previousUrl;
      let repairMeta = null;
      let imageChanged = false;
      const imageBuffer = await fetchImageBuffer(previousUrl);
      const metadata = await sharp(imageBuffer).metadata();
      const width = metadata.width || 0;
      const height = metadata.height || 0;
      if (isCoverRatio(width, height)) {
        summary.ok += 1;
      } else if (!apply) {
        summary.wouldRepair += 1;
        console.log(JSON.stringify({ action: 'would_repair', title: post.title, slug: post.slug, width, height, url: previousUrl }));
      } else {
        const coverBuffer = await buildSixteenByNineCover(imageBuffer);
        nextUrl = await uploadRepairedCover(supabase, post, coverBuffer, previousUrl);
        repairMeta = {
          previousImageUrl: previousUrl,
          previousWidth: width,
          previousHeight: height,
          repairedImageUrl: nextUrl,
          repairedWidth: TARGET_WIDTH,
          repairedHeight: TARGET_HEIGHT,
          repairedAt: new Date().toISOString(),
          method: 'contain_on_blurred_16x9_canvas',
        };
        imageChanged = true;
        summary.repaired += 1;
        console.log(JSON.stringify({ action: 'repaired', title: post.title, slug: post.slug, previousWidth: width, previousHeight: height, nextUrl }));
      }

      const captionChanged = shouldClearImageCaption(post.image_caption);
      const nextCaption = captionChanged ? '' : post.image_caption;
      const classifiedFlags = post.source_kind === 'automation'
        ? classifyAutomationFlags(post)
        : { isBreaking: post.is_breaking, isFeatured: post.is_featured };
      const nextFlags = post.source_kind === 'automation'
        ? {
          isBreaking: post.is_breaking && classifiedFlags.isBreaking,
          isFeatured: post.is_featured && classifiedFlags.isFeatured,
        }
        : classifiedFlags;
      const flagsChanged = nextFlags.isBreaking !== post.is_breaking || nextFlags.isFeatured !== post.is_featured;

      if (!apply) {
        if (captionChanged) console.log(JSON.stringify({ action: 'would_clear_caption', title: post.title, slug: post.slug, caption: post.image_caption }));
        if (flagsChanged) console.log(JSON.stringify({ action: 'would_update_flags', title: post.title, slug: post.slug, from: { isBreaking: post.is_breaking, isFeatured: post.is_featured }, to: nextFlags }));
        continue;
      }

      if (imageChanged || captionChanged || flagsChanged) {
        await pool.query(
          `
          update public.posts
          set
            image_url = $2,
            image_caption = $3,
            is_breaking = $4,
            is_featured = $5,
            updated_at = now(),
            editorial_meta = case
              when $6::jsonb is null then coalesce(editorial_meta, '{}'::jsonb)
              else coalesce(editorial_meta, '{}'::jsonb) || jsonb_build_object('coverAspectRepair', $6::jsonb)
            end
          where id = $1
          `,
          [post.id, nextUrl, nextCaption, nextFlags.isBreaking, nextFlags.isFeatured, repairMeta ? JSON.stringify(repairMeta) : null],
        );
        if (captionChanged) summary.captionsCleared += 1;
        if (flagsChanged) summary.flagsUpdated += 1;
        if (captionChanged) console.log(JSON.stringify({ action: 'caption_cleared', title: post.title, slug: post.slug }));
        if (flagsChanged) console.log(JSON.stringify({ action: 'flags_updated', title: post.title, slug: post.slug, from: { isBreaking: post.is_breaking, isFeatured: post.is_featured }, to: nextFlags }));
      }
    } catch (error) {
      summary.failed.push({ title: post.title, slug: post.slug, error: error.message });
      console.warn(JSON.stringify({ action: 'failed', title: post.title, slug: post.slug, error: error.message }));
    }
  }
} finally {
  await pool.end();
}

console.log(JSON.stringify(summary, null, 2));
