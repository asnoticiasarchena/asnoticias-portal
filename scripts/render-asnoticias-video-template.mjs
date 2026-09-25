import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireModule = createRequire(import.meta.url);
const FFMPEG = process.env.FFMPEG_PATH || requireModule('ffmpeg-static');
const FFPROBE = process.env.FFPROBE_PATH || requireModule('ffprobe-static').path;

const WIDTH = 1080;
const HEIGHT = 1920;
const BRAND_LOGO_TOP = 270;
const BRAND_LOGO_INSET_EXTRA = 136;
const SPONSOR_FOOTER_HEIGHT = 112;
const SPONSOR_FOOTER_BOTTOM_SAFE = 238;
const SPONSOR_EDITORIAL_LIFT = 40;
const FPS = 30;
const rawOverlayFps = Number.parseFloat(process.env.ASNOTICIAS_REEL_OVERLAY_FPS || '15');
const OVERLAY_FPS = Math.min(Math.max(Number.isFinite(rawOverlayFps) ? rawOverlayFps : 15, 8), FPS);
const rawOverlayStaticAfter = Number.parseFloat(process.env.ASNOTICIAS_REEL_OVERLAY_STATIC_AFTER_SECONDS || '5.35');
const OVERLAY_STATIC_AFTER_SECONDS = Math.max(3, Number.isFinite(rawOverlayStaticAfter) ? rawOverlayStaticAfter : 5.35);
const OPENING_SECONDS = 2;
const SPONSOR_SLIDE_LOCAL_START_SECONDS = 1.78;
const SPONSOR_SLIDE_DURATION_SECONDS = 0.62;
const NARRATION_SPEED = 1.2;
const MUSIC_DUCK_VOLUME = Number.parseFloat(process.env.ASNOTICIAS_REEL_MUSIC_DUCK_VOLUME || '0.1');
const MUSIC_DUCK_FADE_SECONDS = Number.parseFloat(process.env.ASNOTICIAS_REEL_MUSIC_DUCK_FADE_SECONDS || '1.15');
const MUSIC_DUCK_PRE_SECONDS = Number.parseFloat(process.env.ASNOTICIAS_REEL_MUSIC_DUCK_PRE_SECONDS || '1.15');
const MUSIC_DUCK_RELEASE_SECONDS = Number.parseFloat(process.env.ASNOTICIAS_REEL_MUSIC_DUCK_RELEASE_SECONDS || '0.65');
const NARRATION_TAIL_SECONDS = Number.parseFloat(process.env.ASNOTICIAS_REEL_NARRATION_TAIL_SECONDS || '0.45');
const KEEP_INPUT_DURATION = /^(1|true|yes|sim)$/i.test(String(process.env.ASNOTICIAS_REEL_KEEP_INPUT_DURATION || '').trim());
const VIDEO_BITRATE = process.env.ASNOTICIAS_REEL_VIDEO_BITRATE || '5200k';
const FIRST_FRAME_THUMB_SECONDS = Number.parseFloat(
  process.env.ASNOTICIAS_REEL_FIRST_FRAME_FROM_SECONDS || String(1 + (5 / FPS)),
);
const LOGO_PATH = process.env.ASNOTICIAS_REEL_LOGO_PATH || path.join(ROOT, 'public', 'brand', 'video-template', 'as-logo-white-blue.png');
const OPENING_PATH = process.env.ASNOTICIAS_REEL_OPENING_PATH || path.join(ROOT, 'public', 'brand', 'video-template', 'abertura-videos.mov');
const MUSIC_PATH = process.env.ASNOTICIAS_REEL_MUSIC_PATH || path.join(ROOT, 'public', 'brand', 'video-template', 'fundo-news-curioso.wav');
const FONT_DIR = process.env.ASNOTICIAS_REEL_FONT_DIR || path.join(ROOT, 'public', 'fonts');
const OUTPUT_DIR = path.join(ROOT, 'outputs', 'asnoticias-video-template');
const FRAME_DIR = path.join(OUTPUT_DIR, 'overlay-frames');
const FONTCONFIG_DIR = path.join(OUTPUT_DIR, 'fontconfig');
const FONTCONFIG_FILE = path.join(FONTCONFIG_DIR, 'fonts.conf');
let logoDataUri = '';
let sponsorLogoDataUri = '';

const inputVideo = process.argv[2] || '/Users/formi/Downloads/Persecución por vía aérea y marítima.mp4';
const outputVideo = process.argv[3] || path.join(OUTPUT_DIR, 'persecucion-aerea-maritima-stories-template.mp4');
const narrationAudio = process.argv[4] || path.join(OUTPUT_DIR, 'narracion-persecucion.mp3');

function readStoryChips() {
  const raw = process.env.ASNOTICIAS_REEL_CHIPS_JSON;
  if (!raw) {
    return [
      { label: 'Noticia', color: '#087ea4' },
      { label: 'España', color: '#2563eb' },
    ];
  }

  const chips = JSON.parse(raw);
  if (!Array.isArray(chips) || chips.length === 0) throw new Error('ASNOTICIAS_REEL_CHIPS_JSON invalido.');
  return chips.map((chip) => ({
    label: String(chip.label || '').trim(),
    color: String(chip.color || '#087ea4').trim(),
  })).filter((chip) => chip.label);
}

function readSponsor() {
  const raw = process.env.ASNOTICIAS_REEL_SPONSOR_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const companyName = String(parsed.companyName || parsed.company_name || '').trim();
    const tagline = String(parsed.tagline || '').trim();
    const logoUrl = String(parsed.logoUrl || parsed.logo_url || '').trim();
    if (!companyName || !tagline || !logoUrl) return null;
    return {
      companyName,
      tagline,
      disclosure: sponsorDisclosureLabel(parsed.disclosure),
      logoUrl,
    };
  } catch {
    return null;
  }
}

function sponsorDisclosureLabel(value) {
  const clean = String(value || '').trim();
  if (!clean || /^con el apoyo de$/i.test(clean) || /^patrocinado por$/i.test(clean)) return 'Patrocinado';
  return clean;
}

function truncate(value, max) {
  const clean = String(value || '').trim();
  return clean.length > max ? `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…` : clean;
}

function isWhiteBackgroundPixel(data, offset) {
  const alpha = data[offset + 3];
  if (alpha < 18) return true;
  const red = data[offset];
  const green = data[offset + 1];
  const blue = data[offset + 2];
  return red > 238 && green > 238 && blue > 238 && Math.max(red, green, blue) - Math.min(red, green, blue) < 18;
}

async function cleanSponsorLogoBuffer(buffer, maxSize = 256) {
  const { data, info } = await sharp(buffer)
    .rotate()
    .trim({ threshold: 18 })
    .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const pixels = Buffer.from(data);
  const visited = new Uint8Array(width * height);
  const stack = [];
  const pushIfBackground = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (visited[index]) return;
    visited[index] = 1;
    if (isWhiteBackgroundPixel(pixels, index * 4)) stack.push(index);
  };
  for (let x = 0; x < width; x += 1) {
    pushIfBackground(x, 0);
    pushIfBackground(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    pushIfBackground(0, y);
    pushIfBackground(width - 1, y);
  }
  while (stack.length) {
    const index = stack.pop();
    pixels[index * 4 + 3] = 0;
    const x = index % width;
    const y = Math.floor(index / width);
    pushIfBackground(x + 1, y);
    pushIfBackground(x - 1, y);
    pushIfBackground(x, y + 1);
    pushIfBackground(x, y - 1);
  }
  return sharp(pixels, { raw: { width, height, channels: 4 } })
    .trim({ threshold: 8 })
    .png()
    .toBuffer();
}

const story = {
  chips: readStoryChips(),
  headline: process.env.ASNOTICIAS_REEL_HEADLINE || 'Detenido tras una persecución aérea y marítima por una lancha de lujo en Mallorca',
  ctaPrefix: process.env.ASNOTICIAS_REEL_CTA_PREFIX || 'Saber más en',
  ctaBold: process.env.ASNOTICIAS_REEL_CTA_BOLD || 'asnoticias.es',
  sponsor: readSponsor(),
};

function run(command, args, label) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${label} failed\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

function probeDuration(videoPath) {
  const stdout = run(FFPROBE, [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=nokey=1:noprint_wrappers=1',
    videoPath,
  ], 'ffprobe');
  const duration = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Could not read video duration.');
  return duration;
}

function hasAudioStream(filePath) {
  const stdout = run(FFPROBE, [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream=index',
    '-of', 'csv=p=0',
    filePath,
  ], 'ffprobe audio');
  return Boolean(stdout.trim());
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function configureFonts() {
  if (process.env.FONTCONFIG_FILE) return;
  if (!await fileExists(FONT_DIR)) return;
  await fs.mkdir(path.join(FONTCONFIG_DIR, 'cache'), { recursive: true });
  await fs.writeFile(FONTCONFIG_FILE, `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>${FONT_DIR}</dir>
  <cachedir>${path.join(FONTCONFIG_DIR, 'cache')}</cachedir>
</fontconfig>
`);
  process.env.FONTCONFIG_FILE = FONTCONFIG_FILE;
  process.env.FONTCONFIG_PATH = FONTCONFIG_DIR;
}

function fontFaceStyle() {
  const faces = [
    ['500', 'Montserrat-Medium.ttf'],
    ['600', 'Montserrat-SemiBold.ttf'],
    ['700', 'Montserrat-Bold.ttf'],
    ['800', 'Montserrat-Bold.ttf'],
  ].map(([weight, fileName]) => {
    const url = pathToFileURL(path.join(FONT_DIR, fileName)).href;
    return `@font-face{font-family:Montserrat;src:url('${url}') format('truetype');font-weight:${weight};font-style:normal;}`;
  }).join('');
  return `<style type="text/css"><![CDATA[${faces} text{font-family:Montserrat,Arial,Helvetica,sans-serif;}]]></style>`;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function easeOutBack(x) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeOutCubic(x) {
  return 1 - Math.pow(1 - x, 3);
}

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function measureText(value, fontSize, weight = 700) {
  const wide = [...String(value)].reduce((sum, char) => {
    if (/[A-ZÁÉÍÓÚÑÜ]/.test(char)) return sum + 0.68;
    if (/[il.,:;!|]/.test(char)) return sum + 0.28;
    if (/\s/.test(char)) return sum + 0.32;
    return sum + 0.56;
  }, 0);
  return wide * fontSize * (weight >= 700 ? 1.03 : 1);
}

function wrapText(text, maxWidth, fontSize, maxLines = 5) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measureText(candidate, fontSize) <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

function wrapTextByChars(value, maxChars, maxLines = 5) {
  const words = String(value).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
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
  return lines.slice(0, maxLines);
}

function chipSvg({ label, color, x, y, opacity, scale }) {
  const width = Math.max(112, label.length * 14 + 40);
  const height = 42;
  const cx = x + width / 2;
  const cy = y + height / 2;
  return `
    <g opacity="${opacity.toFixed(3)}" transform="translate(${cx} ${cy}) scale(${scale.toFixed(3)}) translate(${-cx} ${-cy})">
      <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="25" fill="${color}"/>
      <text x="${x + width / 2}" y="${y + 28}" text-anchor="middle"
        font-family="Montserrat, Arial, Helvetica, sans-serif" font-size="19" font-weight="600"
        letter-spacing="0" fill="#fff">${esc(label)}</text>
    </g>`;
}

function watermarkSvg({ opacity, headlineY }) {
  return `
    <image href="${logoDataUri}" x="-36" y="${headlineY - 160}" width="780" height="780"
      opacity="${opacity.toFixed(3)}"
      transform="rotate(25 354 ${headlineY + 190})" preserveAspectRatio="xMidYMid meet"/>`;
}

function sponsorSvg({ progress }) {
  if (!story.sponsor || !sponsorLogoDataUri) return '';
  const x = 76;
  const y = HEIGHT - SPONSOR_FOOTER_BOTTOM_SAFE - SPONSOR_FOOTER_HEIGHT;
  const height = SPONSOR_FOOTER_HEIGHT;
  const blockHeight = HEIGHT - y;
  const offsetY = Math.round(blockHeight * (1 - clamp(progress, 0, 1)));
  const logoBox = 86;
  const sponsorContentRightInset = 176;
  const logoX = WIDTH - sponsorContentRightInset - logoBox;
  const logoY = y + Math.round((height - logoBox) / 2);
  const copyRightX = logoX - 28;
  const name = truncate(story.sponsor.companyName, 28);
  const tagline = truncate(story.sponsor.tagline, 42);
  return `
    <g transform="translate(0 ${offsetY})">
      <rect x="0" y="${y}" width="${WIDTH}" height="${HEIGHT - y}" fill="#6f7378"/>
      <text x="${x}" y="${y + 64}" font-family="Montserrat, Arial, Helvetica, sans-serif" font-size="15" font-weight="600" fill="#e5e7eb" letter-spacing="2.4">OFRECIMIENTO</text>
      <text x="${copyRightX}" y="${y + 45}" text-anchor="end" font-family="Montserrat, Arial, Helvetica, sans-serif" font-size="21" font-weight="800" fill="#fff" letter-spacing="0">${esc(name)}</text>
      <text x="${copyRightX}" y="${y + 75}" text-anchor="end" font-family="Montserrat, Arial, Helvetica, sans-serif" font-size="21" font-weight="500" fill="#e5e7eb" letter-spacing="0">${esc(tagline)}</text>
      <image href="${sponsorLogoDataUri}" x="${logoX}" y="${logoY}" width="${logoBox}" height="${logoBox}" preserveAspectRatio="xMidYMid meet"/>
    </g>`;
}

function visibleLines(lines, progress) {
  let remaining = Math.floor(lines.join('\n').length * clamp(progress, 0, 1));
  return lines.map((line, index) => {
    const lineLength = line.length + (index < lines.length - 1 ? 1 : 0);
    const visible = line.slice(0, Math.max(0, Math.min(line.length, remaining)));
    remaining -= lineLength;
    return visible;
  });
}

function mainOverlaySvg(t) {
  const local = Math.max(0, t - OPENING_SECONDS);
  const logoIn = clamp((local - 0.08) / 0.62, 0, 1);
  const chipIn = clamp((local - 0.42) / 0.42, 0, 1);
  const headlineIn = clamp((local - 0.72) / 1.35, 0, 1);
  const ctaIn = clamp((local - SPONSOR_SLIDE_LOCAL_START_SECONDS) / SPONSOR_SLIDE_DURATION_SECONDS, 0, 1);

  const logoScale = 0.72 + easeOutBack(logoIn) * 0.28;
  const logoOpacity = logoIn ? 1 : 0;
  const chipScale = 0.82 + easeOutBack(chipIn) * 0.18;
  const chipOpacity = easeOutCubic(chipIn);
  const headlineOpacity = easeOutCubic(clamp((local - 0.68) / 0.35, 0, 1));
  const ctaOpacity = easeOutCubic(ctaIn);
  const shadeOpacity = easeOutCubic(clamp(local / 0.72, 0, 1));
  const watermarkOpacity = 0.105 * easeOutCubic(clamp((local - 0.18) / 0.72, 0, 1));

  const margin = 76;
  const logoWidth = 100;
  const headlineFont = 62;
  const headlineLineHeight = 76;
  const sponsorTop = story.sponsor && sponsorLogoDataUri ? HEIGHT - SPONSOR_FOOTER_BOTTOM_SAFE - SPONSOR_FOOTER_HEIGHT : 0;
  const sponsorCtaLift = sponsorTop ? 26 + SPONSOR_EDITORIAL_LIFT : 0;
  const headlineCtaGap = sponsorTop ? 28 : 54;
  const adjustedCtaY = sponsorTop ? sponsorTop - 46 - sponsorCtaLift : HEIGHT - 112 - 238;
  const headlineLines = wrapTextByChars(story.headline, 22, 5);
  const headlineY = adjustedCtaY - (headlineLines.length * headlineLineHeight) - headlineCtaGap;
  const chipY = headlineY - 118;
  const lines = visibleLines(headlineLines, headlineIn);
  const ctaFullText = `${story.ctaPrefix} ${story.ctaBold}`;
  const ctaVisible = ctaFullText.slice(0, Math.floor(ctaFullText.length * ctaIn));
  const ctaText = ctaVisible.replace(story.ctaBold, `<tspan font-weight="800">${story.ctaBold}</tspan>`);

  let chipX = margin;
  const chips = story.chips.map((chip) => {
    const svg = chipSvg({ ...chip, x: chipX, y: chipY, opacity: chipOpacity, scale: chipScale });
    chipX += Math.max(112, chip.label.length * 14 + 40) + 14;
    return svg;
  }).join('\n');

  return `
  <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      ${fontFaceStyle()}
      <linearGradient id="bottomFade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#000" stop-opacity="0"/>
        <stop offset="0.45" stop-color="#000" stop-opacity="0.45"/>
        <stop offset="1" stop-color="#000" stop-opacity="0.94"/>
      </linearGradient>
      <linearGradient id="topTint" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#022835" stop-opacity="0.42"/>
        <stop offset="1" stop-color="#022835" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <g opacity="${shadeOpacity.toFixed(3)}">
      <rect x="0" y="0" width="${WIDTH}" height="500" fill="url(#topTint)"/>
      <rect x="0" y="760" width="${WIDTH}" height="1160" fill="url(#bottomFade)"/>
    </g>
    ${watermarkSvg({ opacity: watermarkOpacity, headlineY })}
    <image href="${logoDataUri}" x="${WIDTH - margin - logoWidth - BRAND_LOGO_INSET_EXTRA}" y="${BRAND_LOGO_TOP}" width="${logoWidth}" height="${logoWidth}"
      opacity="${logoOpacity.toFixed(3)}"
      transform="translate(${WIDTH - margin - BRAND_LOGO_INSET_EXTRA - logoWidth / 2} ${BRAND_LOGO_TOP + logoWidth / 2}) scale(${logoScale.toFixed(3)}) translate(${-WIDTH + margin + BRAND_LOGO_INSET_EXTRA + logoWidth / 2} ${-BRAND_LOGO_TOP - logoWidth / 2})" preserveAspectRatio="xMidYMid meet"/>
    ${chips}
    <g opacity="${headlineOpacity.toFixed(3)}">
      ${lines.map((line, index) => `
        <text x="${margin}" y="${headlineY + index * headlineLineHeight}" font-family="Montserrat, Arial, Helvetica, sans-serif"
          font-size="${headlineFont}" font-weight="800" fill="#fff" letter-spacing="0">${esc(line)}</text>`).join('')}
    </g>
    <text x="${margin}" y="${adjustedCtaY}" opacity="${ctaOpacity.toFixed(3)}"
      font-family="Montserrat, Arial, Helvetica, sans-serif" font-size="28" font-weight="500"
      fill="#fff" letter-spacing="0">${ctaText}</text>
    ${sponsorSvg({ progress: ctaOpacity })}
  </svg>`;
}

function emptyOverlaySvg() {
  return `
  <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  </svg>`;
}

async function renderOverlayFrames(duration) {
  await fs.rm(FRAME_DIR, { recursive: true, force: true });
  await fs.mkdir(FRAME_DIR, { recursive: true });
  const overlayDuration = Math.min(duration, OVERLAY_STATIC_AFTER_SECONDS);
  const totalFrames = Math.max(1, Math.ceil(overlayDuration * OVERLAY_FPS) + 1);
  for (let frame = 0; frame < totalFrames; frame += 1) {
    const t = Math.min(duration, frame / OVERLAY_FPS);
    const svg = t < OPENING_SECONDS ? emptyOverlaySvg() : mainOverlaySvg(t);
    const file = path.join(FRAME_DIR, `${String(frame).padStart(5, '0')}.png`);
    await sharp(Buffer.from(svg)).png().toFile(file);
  }
  console.log(`Overlay frames: ${totalFrames} at ${OVERLAY_FPS}fps for ${overlayDuration.toFixed(2)}s`);
  return totalFrames;
}

function renderPathWithSuffix(filePath, suffix) {
  const ext = path.extname(filePath);
  const base = ext ? filePath.slice(0, -ext.length) : filePath;
  return `${base}${suffix}${ext || '.mp4'}`;
}

function processedNarrationPath(filePath) {
  const hash = Buffer.from(path.resolve(filePath)).toString('base64url').slice(0, 12);
  return path.join(OUTPUT_DIR, `processed-narration-${hash}.m4a`);
}

function duckVolumeExpression({ duration, narrationStart, narrationEnd }) {
  const fadeSeconds = clamp(MUSIC_DUCK_FADE_SECONDS, 0.2, 2.5);
  const preDuckSeconds = clamp(MUSIC_DUCK_PRE_SECONDS, 0, 2.5);
  const releaseSeconds = clamp(MUSIC_DUCK_RELEASE_SECONDS, 0.2, 2.5);
  const duckVolume = clamp(MUSIC_DUCK_VOLUME, 0.02, 1);
  const fadeOutStart = Math.max(0, narrationStart - preDuckSeconds);
  const fadeOutEnd = Math.min(narrationStart, fadeOutStart + fadeSeconds);
  const fadeInStart = Math.min(duration, narrationEnd);
  const fadeInEnd = Math.min(duration, narrationEnd + releaseSeconds);
  return [
    `if(lt(t,${fadeOutStart.toFixed(2)}),1`,
    `if(lt(t,${fadeOutEnd.toFixed(2)}),1-((t-${fadeOutStart.toFixed(2)})/${Math.max(0.001, fadeOutEnd - fadeOutStart).toFixed(3)})*(1-${duckVolume})`,
    `if(lt(t,${fadeInStart.toFixed(2)}),${duckVolume}`,
    `if(lt(t,${fadeInEnd.toFixed(2)}),${duckVolume}+((t-${fadeInStart.toFixed(2)})/${Math.max(0.001, fadeInEnd - fadeInStart).toFixed(3)})*(1-${duckVolume}),1))))`,
  ].join(',');
}

async function main() {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await configureFonts();
  const logoBuffer = await fs.readFile(LOGO_PATH);
  logoDataUri = `data:image/png;base64,${logoBuffer.toString('base64')}`;
  if (story.sponsor?.logoUrl) {
    try {
      const response = await fetch(story.sponsor.logoUrl);
      if (response.ok && String(response.headers.get('content-type') || '').startsWith('image/')) {
        const buffer = Buffer.from(await response.arrayBuffer());
        const trimmed = await cleanSponsorLogoBuffer(buffer, 256);
        sponsorLogoDataUri = `data:image/png;base64,${trimmed.toString('base64')}`;
      }
    } catch {
      sponsorLogoDataUri = '';
    }
  }
  const inputDuration = probeDuration(inputVideo);
  const inputHasAudio = hasAudioStream(inputVideo);
  const hasNarration = await fileExists(narrationAudio);
  const hasMusic = await fileExists(MUSIC_PATH);
  const processedNarration = hasNarration ? processedNarrationPath(narrationAudio) : '';
  if (hasNarration) {
    run(FFMPEG, [
      '-y',
      '-i', narrationAudio,
      '-af', `silenceremove=start_periods=1:start_duration=0.05:start_threshold=-46dB:stop_periods=-1:stop_duration=0.32:stop_threshold=-46dB,atempo=${NARRATION_SPEED},volume=1.2`,
      '-c:a', 'aac',
      '-b:a', '160k',
      processedNarration,
    ], 'ffmpeg processed narration');
  }
  const effectiveNarrationDuration = hasNarration ? probeDuration(processedNarration) : 0;
  const musicInputIndex = hasNarration ? 3 : 2;
  const openingInputIndex = musicInputIndex + (hasMusic ? 1 : 0);
  const narrationTail = clamp(Number.isFinite(NARRATION_TAIL_SECONDS) ? NARRATION_TAIL_SECONDS : 0.45, 0.25, 2);
  const narrationBasedDuration = hasNarration ? OPENING_SECONDS + effectiveNarrationDuration + narrationTail : 0;
  const durationBase = hasNarration && !KEEP_INPUT_DURATION ? narrationBasedDuration : Math.max(inputDuration, narrationBasedDuration);
  const duration = Math.max(0.1, durationBase - (2 / FPS));
  const renderOutput = Number.isFinite(FIRST_FRAME_THUMB_SECONDS) && FIRST_FRAME_THUMB_SECONDS > 0
    ? renderPathWithSuffix(outputVideo, '.render-tmp')
    : outputVideo;
  const sponsorFooterTop = story.sponsor && sponsorLogoDataUri ? HEIGHT - SPONSOR_FOOTER_BOTTOM_SAFE - SPONSOR_FOOTER_HEIGHT : HEIGHT;
  const backgroundLift = Math.round((HEIGHT - sponsorFooterTop) / 2);
  const sponsorSlideStart = OPENING_SECONDS + SPONSOR_SLIDE_LOCAL_START_SECONDS;
  const sponsorSlideEnd = sponsorSlideStart + SPONSOR_SLIDE_DURATION_SECONDS;
  // Keep this entrance on the same visual take: the sponsor bar and background lift slide together.
  const backgroundLiftExpression = backgroundLift
    ? `if(lt(t\\,${sponsorSlideStart.toFixed(3)})\\,0\\,if(gt(t\\,${sponsorSlideEnd.toFixed(3)})\\,-${backgroundLift}\\,-${backgroundLift}*(t-${sponsorSlideStart.toFixed(3)})/${SPONSOR_SLIDE_DURATION_SECONDS.toFixed(3)}))`
    : '0';
  await renderOverlayFrames(duration);

  const audioFilter = [];
  if (hasNarration) {
    const narrationStart = OPENING_SECONDS;
    const narrationEnd = Math.min(duration, OPENING_SECONDS + effectiveNarrationDuration);
    const duckExpression = duckVolumeExpression({ duration, narrationStart, narrationEnd });
    audioFilter.push(inputHasAudio
      ? `[0:a]volume=eval=frame:volume='${duckExpression}'[orig]`
      : `anullsrc=channel_layout=stereo:sample_rate=44100:d=${duration.toFixed(3)}[orig]`);
    audioFilter.push(
      `[2:a]adelay=${Math.round(OPENING_SECONDS * 1000)}|${Math.round(OPENING_SECONDS * 1000)}[narr]`,
    );
  } else {
    audioFilter.push(inputHasAudio
      ? `[0:a]apad=pad_dur=${OPENING_SECONDS.toFixed(2)}[orig]`
      : `anullsrc=channel_layout=stereo:sample_rate=44100:d=${duration.toFixed(3)}[orig]`);
  }

  if (hasMusic) {
    if (hasNarration) {
      const narrationStart = OPENING_SECONDS;
      const narrationEnd = Math.min(duration, OPENING_SECONDS + effectiveNarrationDuration);
      const musicVolumeExpression = duckVolumeExpression({ duration, narrationStart, narrationEnd });
      audioFilter.push(
        `[${musicInputIndex}:a]atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS,volume=eval=frame:volume='${musicVolumeExpression}'[music]`,
      );
    } else {
      audioFilter.push(`[${musicInputIndex}:a]atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS,volume=1[music]`);
    }
  }

  const mixInputs = ['[orig]'];
  if (hasNarration) mixInputs.push('[narr]');
  if (hasMusic) mixInputs.push('[music]');
  audioFilter.push(`${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=longest:dropout_transition=0,alimiter=limit=0.96[a]`);

  const filter = [
    `color=c=black:s=${WIDTH}x${HEIGHT}:d=${duration.toFixed(3)}[base]`,
    `[0:v]trim=duration=${duration.toFixed(3)},setpts=PTS-STARTPTS,scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase,crop=${WIDTH}:${HEIGHT},setsar=1[vid]`,
    `[${openingInputIndex}:v]scale=${WIDTH}:${HEIGHT},format=rgba[opening]`,
    `[base][vid]overlay=0:${backgroundLiftExpression}:eof_action=repeat[bg]`,
    `[bg][opening]overlay=0:0:format=auto:eof_action=pass[with_opening]`,
    `[with_opening][1:v]overlay=0:0:format=auto:eof_action=repeat:repeatlast=1[v]`,
    ...audioFilter,
  ].join(';');

  const ffmpegInputs = [
    '-y',
    '-stream_loop', '-1', '-i', inputVideo,
    '-framerate', String(OVERLAY_FPS),
    '-i', path.join(FRAME_DIR, '%05d.png'),
  ];
  if (hasNarration) ffmpegInputs.push('-i', processedNarration);
  if (hasMusic) ffmpegInputs.push('-stream_loop', '-1', '-i', MUSIC_PATH);
  ffmpegInputs.push('-i', OPENING_PATH);

  run(FFMPEG, [
    ...ffmpegInputs,
    '-filter_complex', filter,
    '-map', '[v]',
    '-map', '[a]',
    '-t', duration.toFixed(3),
    '-c:v', 'libx264',
    '-profile:v', 'high',
    '-pix_fmt', 'yuv420p',
    '-r', String(FPS),
    '-b:v', VIDEO_BITRATE,
    '-c:a', 'aac',
    '-b:a', '160k',
    '-movflags', '+faststart',
    renderOutput,
  ], 'ffmpeg render');

  if (renderOutput !== outputVideo) {
    const thumbAt = clamp(FIRST_FRAME_THUMB_SECONDS, 0, Math.max(0, duration - (1 / FPS)));
    run(FFMPEG, [
      '-y',
      '-i', renderOutput,
      '-filter_complex',
      [
        `[0:v]trim=start=${thumbAt.toFixed(6)}:duration=${(1 / FPS).toFixed(6)},setpts=PTS-STARTPTS[thumb]`,
        `[0:v]trim=start=${(1 / FPS).toFixed(6)},setpts=PTS-STARTPTS[rest]`,
        `[thumb][rest]concat=n=2:v=1:a=0[v]`,
      ].join(';'),
      '-map', '[v]',
      '-map', '0:a?',
      '-t', duration.toFixed(3),
      '-c:v', 'libx264',
      '-profile:v', 'high',
      '-pix_fmt', 'yuv420p',
      '-r', String(FPS),
      '-b:v', VIDEO_BITRATE,
      '-c:a', 'copy',
      '-movflags', '+faststart',
      outputVideo,
    ], 'ffmpeg first-frame thumbnail');
    await fs.rm(renderOutput, { force: true });
  }

  console.log(outputVideo);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
