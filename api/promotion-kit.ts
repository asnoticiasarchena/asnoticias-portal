import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { readEnv } from './_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const siteUrl = readEnv('SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es';

const FEED_WIDTH = 1080;
const FEED_HEIGHT = 1350;
const WIDE_WIDTH = 1600;
const WIDE_HEIGHT = 900;

function getHeader(request: { headers: Record<string, string | string[] | undefined> }, name: string) {
  const direct = request.headers[name] || request.headers[name.toLowerCase()];
  return Array.isArray(direct) ? direct[0] : String(direct || '');
}

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const match = getHeader(request, 'authorization').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function normalizeRole(value: unknown) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '_').replace(/-/g, '_');
}

function canAccessKit(value: unknown) {
  const role = normalizeRole(value);
  return role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin' || role === 'editor' || role === 'creative_partner';
}

function compactText(value: unknown) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function truncateText(value: unknown, maxLength: number) {
  const text = compactText(value);
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}...`;
}

function escapeXml(value: unknown) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function slugify(value: unknown) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'as-noticias';
}

function absolutePortalUrl(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const storageMatch = raw.match(/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/(.+)$/i);
  if (storageMatch?.[1]) return `${siteUrl.replace(/\/+$/, '')}/storage/${storageMatch[1]}`;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return `${siteUrl.replace(/\/+$/, '')}${raw}`;
  return `${siteUrl.replace(/\/+$/, '')}/${raw}`;
}

function postUrl(post: any) {
  return `${siteUrl.replace(/\/+$/, '')}/noticia/${post.slug}`;
}

function stripMarkdown(value: unknown) {
  return compactText(value)
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_>`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeHashTag(value: unknown) {
  const clean = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'y')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
  return clean ? `#${clean}` : '';
}

function postTags(post: any): string[] {
  if (Array.isArray(post.tags)) return post.tags.map((tag) => compactText(tag)).filter(Boolean);
  if (typeof post.tags === 'string') {
    try {
      const parsed = JSON.parse(post.tags);
      if (Array.isArray(parsed)) return parsed.map((tag) => compactText(tag)).filter(Boolean);
    } catch {
      return post.tags.split(',').map((tag) => compactText(tag)).filter(Boolean);
    }
  }
  return [];
}

const CATEGORY_LABELS: Record<string, string> = {
  mercados: 'Noticias',
  economia: 'Deporte',
  empresas: 'Salud',
  geopolitica: 'Comercio',
  agro: 'Entretenimiento',
  opiniao: 'Opinión',
};

const CATEGORY_CHIP_COLORS: Record<string, string> = {
  mercados: '#087ea4',
  economia: '#f97316',
  empresas: '#0ea5e9',
  geopolitica: '#16a34a',
  agro: '#db2777',
  opiniao: '#7c3aed',
};

const REGION_CHIP_COLORS: Record<string, string> = {
  archena: '#7c3aed',
  'valle del segura': '#16a34a',
  'valle de ricote': '#059669',
  murcia: '#0ea5e9',
  españa: '#2563eb',
  europa: '#1d4ed8',
};

function regionLabel(post: any) {
  const tags = postTags(post).map((tag) => tag.toLowerCase());
  const haystack = [post.title, post.summary, ...tags].map((value) => compactText(value).toLowerCase()).join(' ');
  if (haystack.includes('archena')) return 'Archena';
  if (haystack.includes('valle de ricote')) return 'Valle de Ricote';
  if (haystack.includes('murcia')) return 'Murcia';
  if (haystack.includes('españa') || haystack.includes('espana')) return 'España';
  if (haystack.includes('europa')) return 'Europa';
  return 'Valle del Segura';
}

function socialCategoryChip(post: any) {
  const category = String(post.category || '');
  return {
    label: CATEGORY_LABELS[category] || 'Noticias',
    color: CATEGORY_CHIP_COLORS[category] || '#087ea4',
  };
}

function buildChips(post: any) {
  const region = regionLabel(post);
  const chips = [
    socialCategoryChip(post),
    { label: region, color: REGION_CHIP_COLORS[region.toLowerCase()] || '#16a34a' },
  ];
  if (post.is_breaking) chips.unshift({ label: 'Última hora', color: '#e11d48' });
  return chips.slice(0, 3);
}

function chipMarkup(label: string, x: number, y: number, color: string) {
  const width = Math.max(112, label.length * 14 + 40);
  return {
    width,
    svg: `
      <g>
        <rect x="${x}" y="${y}" width="${width}" height="42" rx="21" fill="${color}" opacity="0.96"/>
        <text x="${x + width / 2}" y="${y + 28}" text-anchor="middle" class="chip">${escapeXml(label)}</text>
      </g>`,
  };
}

function renderChips(post: any, x: number, y: number) {
  let cursor = x;
  return buildChips(post).map((item) => {
    const rendered = chipMarkup(item.label, cursor, y, item.color);
    cursor += rendered.width + 14;
    return rendered.svg;
  }).join('');
}

function wrapText(value: unknown, maxChars: number, maxLines: number) {
  const words = compactText(value).split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word;
    if (lines.length >= maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (words.length && lines.length === maxLines) {
    const joined = lines.join(' ');
    if (joined.length < compactText(value).length) lines[lines.length - 1] = truncateText(lines[lines.length - 1], Math.max(8, lines[lines.length - 1].length - 1));
  }
  return lines;
}

function textSpans(lines: string[], x: number, y: number, lineHeight: number) {
  return lines.map((line, index) => `<tspan x="${x}" y="${y + index * lineHeight}">${escapeXml(line)}</tspan>`).join('');
}

async function fetchBuffer(url: string) {
  const response = await fetch(url, { headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*' } });
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (!response.ok || !contentType.startsWith('image/')) throw new Error(`Imagem indisponível (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

async function readAsset(filePath: string, fallbackUrl: string) {
  try {
    return await fs.readFile(filePath);
  } catch {
    return fetchBuffer(fallbackUrl);
  }
}

async function fontBase64(fileName: string) {
  const localPath = path.join(process.cwd(), 'public', 'fonts', fileName);
  try {
    return (await fs.readFile(localPath)).toString('base64');
  } catch {
    const response = await fetch(`${siteUrl.replace(/\/+$/, '')}/fonts/${fileName}`);
    if (!response.ok) return '';
    return Buffer.from(await response.arrayBuffer()).toString('base64');
  }
}

async function buildCreative(post: any, format: 'feed' | 'wide') {
  const isWide = format === 'wide';
  const width = isWide ? WIDE_WIDTH : FEED_WIDTH;
  const height = isWide ? WIDE_HEIGHT : FEED_HEIGHT;
  const margin = isWide ? 84 : 68;
  const logoWidth = isWide ? 92 : 96;
  const headlineSize = isWide ? 62 : 58;
  const headlineLineHeight = isWide ? 74 : 70;
  const titleLines = wrapText(post.title, isWide ? 34 : 24, isWide ? 4 : 5);
  const ctaY = height - (isWide ? 76 : 92);
  const adjustedCtaY = ctaY - (isWide ? 0 : 30);
  const headlineHeight = titleLines.length * headlineLineHeight;
  const headlineY = adjustedCtaY - headlineHeight - (isWide ? 42 : 42);
  const chipY = headlineY - 118;
  const watermarkWidth = isWide ? 520 : 690;

  const coverUrl = absolutePortalUrl(post.image_url);
  if (!coverUrl) throw new Error('Post sem imagem de capa.');
  const [coverBuffer, logoBuffer, semiBoldFontBase64, mediumFontBase64, boldFontBase64] = await Promise.all([
    fetchBuffer(coverUrl),
    readAsset(path.join(process.cwd(), 'public', 'brand', 'asnoticias-logo-white.png'), `${siteUrl.replace(/\/+$/, '')}/brand/asnoticias-logo-white.png`),
    fontBase64('Montserrat-SemiBold.ttf'),
    fontBase64('Montserrat-Medium.ttf'),
    fontBase64('Montserrat-Bold.ttf'),
  ]);

  const background = await sharp(coverBuffer)
    .resize(width, height, { fit: 'cover', position: sharp.strategy.attention })
    .modulate({ brightness: 0.88, saturation: 0.95 })
    .jpeg({ quality: 92 })
    .toBuffer();

  const logoBase64 = logoBuffer.toString('base64');
  const fontStyle = `
    ${semiBoldFontBase64 ? `@font-face{font-family:Montserrat;src:url(data:font/truetype;base64,${semiBoldFontBase64}) format('truetype');font-weight:600;}` : ''}
    ${mediumFontBase64 ? `@font-face{font-family:Montserrat;src:url(data:font/truetype;base64,${mediumFontBase64}) format('truetype');font-weight:500;}` : ''}
    ${boldFontBase64 ? `@font-face{font-family:Montserrat;src:url(data:font/truetype;base64,${boldFontBase64}) format('truetype');font-weight:700;}` : ''}
    .headline{font-family:Montserrat,Arial,sans-serif;font-size:${headlineSize}px;font-weight:700;fill:#fff;}
    .chip{font-family:Montserrat,Arial,sans-serif;font-size:19px;font-weight:600;fill:#fff;}
    .cta{font-family:Montserrat,Arial,sans-serif;font-size:${isWide ? 24 : 25}px;font-weight:500;fill:#fff;}
    .domain{font-weight:700;fill:#fff;}
  `;
  const overlaySvg = `
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <style>${fontStyle}</style>
        <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0" />
          <stop offset="46%" stop-color="#000000" stop-opacity="0.18" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0.88" />
        </linearGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="#000" opacity="0.10" />
      <rect width="${width}" height="${height}" fill="url(#shade)" />
      <image href="data:image/png;base64,${logoBase64}" x="${width - margin - logoWidth - (isWide ? 20 : 56)}" y="${isWide ? 62 : 104}" width="${logoWidth}" height="${logoWidth}" preserveAspectRatio="xMidYMid meet"/>
      <image href="data:image/png;base64,${logoBase64}" x="${isWide ? -10 : -28}" y="${headlineY - (isWide ? 96 : 145)}" width="${watermarkWidth}" height="${watermarkWidth}" opacity="0.105" transform="rotate(25 ${isWide ? 250 : 317} ${headlineY + (isWide ? 150 : 170)})" preserveAspectRatio="xMidYMid meet"/>
      ${renderChips(post, margin, chipY)}
      <text x="${margin}" y="${headlineY}" class="headline">${textSpans(titleLines, margin, headlineY, headlineLineHeight)}</text>
      <text x="${margin}" y="${adjustedCtaY}" class="cta">Saber más en <tspan class="domain">asnoticias.es</tspan></text>
    </svg>
  `;

  return sharp(background)
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
    .jpeg({ quality: 90, progressive: true })
    .toBuffer();
}

function hashtags(post: any) {
  const relatedTags = postTags(post)
    .map(normalizeHashTag)
    .filter(Boolean)
    .filter((tag, index, all) => all.indexOf(tag) === index)
    .slice(0, 3);
  const fixedTags = ['#asnoticias', '#archenaseguranoticias'];
  return [...relatedTags, ...fixedTags].filter((tag, index, all) => all.indexOf(tag) === index).slice(0, 5);
}

function instagramCaption(post: any) {
  return [
    truncateText(stripMarkdown(post.summary), 360),
    'Noticia completa y más contenidos en el portal. Link en la BIO.',
    hashtags(post).join(' '),
  ].filter(Boolean).join('\n\n');
}

function whatsappCaption(post: any) {
  return [
    `🗞️ ${compactText(post.title)}`,
    truncateText(stripMarkdown(post.summary), 420),
    `Leer noticia completa: ${postUrl(post)}`,
  ].filter(Boolean).join('\n\n');
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let crc = index;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
    table[index] = crc >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosTime, dosDate };
}

function createZip(files: Array<{ name: string; data: Buffer }>) {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  const { dosTime, dosDate } = dosDateTime();

  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const data = file.data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }

  const centralOffset = offset;
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');

  if (request.method !== 'GET') {
    response.status(405).send('Método no permitido.');
    return;
  }
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    response.status(503).send('Configuración ausente.');
    return;
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const token = getBearerToken(request);
  const { data: authData, error: authError } = token ? await authClient.auth.getUser(token) : { data: { user: null }, error: null };
  if (authError || !authData.user) {
    response.status(401).send('Sesión inválida.');
    return;
  }

  const { data: user } = await service
    .from('users')
    .select('role,supabase_auth_id,email')
    .or(`supabase_auth_id.eq.${authData.user.id},email.eq.${String(authData.user.email || '').toLowerCase()}`)
    .maybeSingle();
  if (!canAccessKit(user?.role)) {
    response.status(403).send('Sin acceso al kit de divulgación.');
    return;
  }

  const postId = String(request.query?.post_id || request.query?.postId || '').trim();
  const slug = String(request.query?.slug || '').trim();
  if (!postId && !slug) {
    response.status(400).send('Post ausente.');
    return;
  }

  let query = service
    .from('posts')
    .select('id,slug,title,summary,category,tags,image_url,is_breaking,status,deleted_at')
    .is('deleted_at', null)
    .limit(1);
  query = postId ? query.eq('id', postId) : query.eq('slug', slug);
  const { data: posts, error } = await query;
  const post = posts?.[0];
  if (error || !post) {
    response.status(404).send('Post no encontrado.');
    return;
  }

  const safeSlug = slugify(post.slug || post.title);
  const feed = await buildCreative(post, 'feed');
  const wide = await buildCreative(post, 'wide');
  const zip = createZip([
    { name: `${safeSlug}/instagram-feed-4x5.jpg`, data: feed },
    { name: `${safeSlug}/divulgacion-16x9.jpg`, data: wide },
    { name: `${safeSlug}/legenda-instagram.txt`, data: Buffer.from(instagramCaption(post), 'utf8') },
    { name: `${safeSlug}/legenda-whatsapp.txt`, data: Buffer.from(whatsappCaption(post), 'utf8') },
  ]);

  response.setHeader('Content-Type', 'application/zip');
  response.setHeader('Content-Disposition', `attachment; filename="kit-divulgacion-${safeSlug}.zip"`);
  response.setHeader('Content-Length', String(zip.length));
  response.status(200).send(zip);
}
