import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import heicConvert from 'heic-convert';
import sharp from 'sharp';
import Anthropic from '@anthropic-ai/sdk';
import { pgPoolConfig } from '../_database.js';
import { readEnv } from '../_env.js';

const { Pool } = pg;
const requireModule = createRequire(import.meta.url);

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseReadKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', 'VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const supabaseServiceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const PUBLIC_ATTACHMENT_BUCKET = 'post-images';
const PUBLIC_VIDEO_BUCKET = 'post-videos';
const RAW_ATTACHMENT_BUCKET = 'studio-attachments-raw';
const PUBLIC_SUGGESTION_ATTACHMENT_BUCKET = 'public-suggestion-attachments';
const FFMPEG = readEnv('FFMPEG_PATH') || requireModule('ffmpeg-static');
const FFPROBE = readEnv('FFPROBE_PATH') || requireModule('ffprobe-static').path;
const SITE_URL = 'https://asnoticias.es';
const SENDGRID_API_KEY = readEnv('SENDGRID_API_KEY');
const SENDGRID_FROM_EMAIL = readEnv('SENDGRID_FROM_EMAIL') || 'news@asnoticias.es';
const SENDGRID_FROM_NAME = readEnv('SENDGRID_FROM_NAME') || 'AS Noticias';
const PUBLIC_SUGGESTION_NOTIFY_EMAIL = readEnv('PUBLIC_SUGGESTION_NOTIFY_EMAIL') || 'support@asnoticias.es';
const ANTHROPIC_API_KEY = readEnv('ANTHROPIC_API_KEY');
// This runs inside a web request with a 10 s budget, so it uses the fast model at low effort.
const CLAUDE_CLASSIFICATION_MODEL = readEnv('CLAUDE_LIGHT_MODEL') || 'claude-haiku-5-5';
let anthropicClient: Anthropic | null = null;

function getAnthropicClient() {
  if (!anthropicClient) {
    anthropicClient = new Anthropic({ apiKey: ANTHROPIC_API_KEY, timeout: 10000, maxRetries: 0 });
  }
  return anthropicClient;
}

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '50mb',
    },
  },
};

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 8000,
    })
  : null;

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const rawHeader = request.headers.authorization || request.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function normalizeRole(value: unknown) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '_').replace(/-/g, '_');
}

function hasEditorialRole(value: unknown) {
  return ['admin', 'administrator', 'owner', 'super_admin', 'editor', 'partner', 'redactor', 'redator', 'periodista', 'jornalista'].includes(normalizeRole(value));
}

function isAdminRole(value: unknown) {
  return ['admin', 'administrator', 'owner', 'super_admin'].includes(normalizeRole(value));
}

function cleanText(value: unknown, maxLength: number) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function cleanMultilineText(value: unknown, maxLength: number) {
  return String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
    .slice(0, maxLength);
}

function normalizeEmail(value: unknown) {
  return String(value || '').trim().toLowerCase();
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function escapeHtml(value: unknown) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function sendSendGridEmail(to: string, subject: string, html: string, text: string) {
  if (!SENDGRID_API_KEY || !isValidEmail(to)) return { skipped: true };
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SENDGRID_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: SENDGRID_FROM_EMAIL, name: SENDGRID_FROM_NAME },
      subject,
      content: [
        { type: 'text/plain', value: text },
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

function baseEmailHtml(title: string, body: string, cta?: { label: string; url: string }) {
  return `<!doctype html>
<html><body style="margin:0;background:#f5f7f8;font-family:Arial,Helvetica,sans-serif;color:#172126">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f7f8;padding:28px 14px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e6ecef">
        <tr><td style="padding:28px 28px 8px">
          <p style="margin:0 0 10px;color:#087ea4;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase">AS Noticias</p>
          <h1 style="margin:0;font-size:26px;line-height:1.18;color:#111827">${escapeHtml(title)}</h1>
        </td></tr>
        <tr><td style="padding:12px 28px 8px;font-size:16px;line-height:1.62;color:#34444c">${body}</td></tr>
        ${cta ? `<tr><td style="padding:16px 28px 28px"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#087ea4;color:#ffffff;text-decoration:none;border-radius:8px;padding:12px 18px;font-weight:700">${escapeHtml(cta.label)}</a></td></tr>` : ''}
        <tr><td style="padding:18px 28px;background:#f8fafb;color:#7a878d;font-size:12px;line-height:1.5">Recibes este mensaje porque enviaste una sugerencia de pauta a AS Noticias.</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

async function sendPublicSuggestionThanks(suggestion: { contact: string; name: string }) {
  const email = normalizeEmail(suggestion.contact);
  if (!isValidEmail(email)) return;
  const name = suggestion.name ? `, ${suggestion.name}` : '';
  await sendSendGridEmail(
    email,
    'Hemos recibido tu sugerencia en AS Noticias',
    baseEmailHtml(
      'Gracias por tu sugerencia',
      `<p style="margin:0 0 14px">Hola${escapeHtml(name)}.</p><p style="margin:0">La redacción ha recibido tu pauta y la revisará. Si la información se acepta y termina publicada, te avisaremos con el enlace de la noticia.</p>`,
    ),
    `Hola${name}.\n\nLa redacción ha recibido tu pauta y la revisará. Si la información se acepta y termina publicada, te avisaremos con el enlace de la noticia.`,
  );
}

async function notifyPublicSuggestionInbox(suggestion: { name: string; contact: string; reference_url: string; message: string; attachment_urls?: string[]; is_anonymous?: boolean }) {
  if (!isValidEmail(PUBLIC_SUGGESTION_NOTIFY_EMAIL)) return;
  const attachments = Array.isArray(suggestion.attachment_urls) ? suggestion.attachment_urls.filter(Boolean) : [];
  const displayName = suggestion.is_anonymous ? 'Sugerencia anónima' : suggestion.name || 'Sin nombre';
  const displayContact = suggestion.is_anonymous ? 'Oculto por anonimato' : suggestion.contact || 'Sin contacto';
  await sendSendGridEmail(
    PUBLIC_SUGGESTION_NOTIFY_EMAIL,
    'Nueva sugerencia de pauta en AS Noticias',
    baseEmailHtml(
      'Nueva sugerencia de pauta',
      `<p style="margin:0 0 10px"><strong>Nombre:</strong> ${escapeHtml(displayName)}</p>
       <p style="margin:0 0 10px"><strong>Contacto:</strong> ${escapeHtml(displayContact)}</p>
       ${suggestion.reference_url ? `<p style="margin:0 0 10px"><strong>Referencia:</strong> <a href="${escapeHtml(suggestion.reference_url)}">${escapeHtml(suggestion.reference_url)}</a></p>` : ''}
       ${attachments.length ? `<p style="margin:0 0 10px"><strong>Anexos:</strong></p><ul style="margin:0 0 12px 18px;padding:0">${attachments.map((url, index) => `<li><a href="${escapeHtml(url)}">${escapeHtml(`Anexo ${index + 1}`)}</a></li>`).join('')}</ul>` : ''}
       <p style="margin:16px 0 0;white-space:pre-wrap">${escapeHtml(suggestion.message)}</p>`,
      { label: 'Abrir Studio', url: `${SITE_URL}/conta?tab=studio` },
    ),
    `Nueva sugerencia de pauta\n\nNombre: ${displayName}\nContacto: ${displayContact}\nReferencia: ${suggestion.reference_url || '-'}\nAnexos: ${attachments.join(', ') || '-'}\n\n${suggestion.message}`,
  );
}

function normalizeUrl(value: unknown) {
  const raw = cleanText(value, 1000);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function extractFirstUrl(value: unknown) {
  const raw = String(value || '');
  const match = raw.match(/https?:\/\/[^\s<>"')]+/i);
  return normalizeUrl(match?.[0] || '');
}

function extractPromptUrls(value: unknown) {
  const raw = String(value || '');
  const matches = raw.match(/https?:\/\/[^\s<>"')]+/gi) || [];
  return Array.from(new Set(matches.map(normalizeUrl).filter(Boolean)));
}

function promptSourceUrlScore(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();
    const pathName = `${url.pathname}${url.search}`.toLowerCase();
    let score = 40;
    if (/asnoticias\.es$|supabase\.co$/.test(host)) score -= 80;
    if (/\.(mp4|mov|m4v|webm|jpe?g|png|webp|avif|gif|pdf)(?:[?#]|$)/i.test(pathName)) score -= 20;
    if (/(instagram|facebook|x\.com|twitter|tiktok|youtube|youtu\.be)/i.test(host)) score -= 10;
    if (/(gob\.es|boe\.es|carm\.es|regiondemurcia\.es|murciasalud\.es|112rmurcia|guardia.?civil|policia|interior|ayuntamiento|sede)/i.test(`${host} ${pathName}`)) score += 80;
    if (/(europapress|efe|laverdad|la7tv|cope|larazon|elpais|elmundo|rtve|orm|murciaplaza)/i.test(host)) score += 35;
    return score;
  } catch {
    return 0;
  }
}

function extractBestPromptSourceUrl(value: unknown) {
  const urls = extractPromptUrls(value);
  if (!urls.length) return extractFirstUrl(value);
  return urls.sort((a, b) => promptSourceUrlScore(b) - promptSourceUrlScore(a))[0] || '';
}

function titleFromPrompt(prompt: string) {
  const firstSentence = prompt
    .split(/\n|(?<=[.!?])\s+/)
    .map((item) => cleanText(item, 150))
    .find((item) => item.length >= 12);
  return firstSentence || 'Pauta manual';
}

function safeAttachmentName(value: unknown) {
  return cleanText(value, 180)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '')
    .trim() || 'anexo';
}

function safeAttachmentExtension(fileName: string, contentType: string) {
  const fromName = fileName.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
  if (fromName && fromName.length <= 8) return fromName;
  if (contentType.startsWith('image/')) return contentType.split('/')[1]?.replace(/[^a-z0-9]/g, '') || 'jpg';
  if (contentType.startsWith('video/')) return contentType.split('/')[1]?.replace(/[^a-z0-9]/g, '') || 'mp4';
  if (contentType === 'application/pdf') return 'pdf';
  return 'bin';
}

function manualAttachmentPath(fileName: string, contentType: string) {
  const withoutExtension = safeAttachmentName(fileName).replace(/\.[^.]+$/, '') || 'anexo';
  const baseName = withoutExtension
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'anexo';
  const extension = safeAttachmentExtension(fileName, contentType);
  return `manual-suggestions/${new Date().toISOString().slice(0, 10)}/${randomUUID()}-${baseName}.${extension}`;
}

function isVideoContentType(value: unknown) {
  return String(value || '').toLowerCase().startsWith('video/');
}

function isVideoFileName(value: unknown) {
  return /\.(mp4|mov|m4v|webm|mkv|avi|mpeg|mpg|3gp)$/i.test(String(value || '').split('?')[0]);
}

async function ensurePublicVideoBucket(storage: any) {
  const existing = await storage.storage.getBucket(PUBLIC_VIDEO_BUCKET);
  if (!existing.error) {
    await storage.storage.updateBucket(PUBLIC_VIDEO_BUCKET, {
      public: true,
      fileSizeLimit: null,
      allowedMimeTypes: ['video/mp4', 'video/quicktime', 'video/x-m4v'],
    }).catch(() => null);
    return;
  }
  const created = await storage.storage.createBucket(PUBLIC_VIDEO_BUCKET, {
    public: true,
    fileSizeLimit: null,
    allowedMimeTypes: ['video/mp4', 'video/quicktime', 'video/x-m4v'],
  });
  if (created.error && !/already exists/i.test(created.error.message || '')) throw created.error;
}

function normalizeContentKind(value: unknown) {
  const kind = String(value || 'article').trim().toLowerCase().replace(/-/g, '_');
  if (['reel', 'reels', 'video'].includes(kind)) return 'reels';
  if (['article_reels', 'article_reel', 'materia_reels', 'noticia_reels'].includes(kind)) return 'article_reels';
  return 'article';
}

const allowedPublicationModes = new Set(['now', 'scheduled', 'review']);
const ruleBasedPublicationChannels: Record<string, boolean> = {
  push: true,
  email: true,
  whatsapp_channel: true,
  instagram_story: true,
  instagram_feed: false,
  instagram_reel: false,
  x_twitter: true,
  youtube: false,
  tiktok: false,
  linkedin: false,
  threads: true,
  facebook: false,
};

const manualCategoryOptions = [
  'noticias',
  'deporte',
  'salud',
  'comercio',
  'entretenimiento',
  'opinion',
  'politica',
  'sucesos',
  'cultura',
  'musica',
  'educacion',
  'tecnologia',
  'juegos',
  'curiosidade',
];

const manualTerritoryOptions = [
  'Europa',
  'España',
  'Región de Murcia',
  'Murcia',
  'Archena',
  'Abarán',
  'Blanca',
  'Cieza',
  'Ricote',
  'Ojós',
  'Ulea',
  'Villanueva del Río Segura',
  'Ceutí',
  'Lorquí',
  'Molina de Segura',
  'Alguazas',
  'Las Torres de Cotillas',
  'Interés general',
];

function normalizedChoiceKey(value: unknown) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const categoryChoiceMap = new Map([
  ...manualCategoryOptions.map((category) => [normalizedChoiceKey(category), category] as const),
  ['musica', 'musica'],
  ['música', 'musica'],
  ['music', 'musica'],
  ['actualidad', 'noticias'],
  ['noticia', 'noticias'],
  ['política', 'politica'],
  ['educación', 'educacion'],
  ['tecnología', 'tecnologia'],
  ['suceso', 'sucesos'],
  ['curiosidad', 'curiosidade'],
  ['curiosidade', 'curiosidade'],
  ['curiosidades', 'curiosidade'],
  ['curioso', 'curiosidade'],
]);

const territoryChoiceMap = new Map(manualTerritoryOptions.map((territory) => [normalizedChoiceKey(territory), territory] as const));

function normalizeManualCategory(value: unknown) {
  return categoryChoiceMap.get(normalizedChoiceKey(value)) || '';
}

function normalizeManualTerritory(value: unknown) {
  return territoryChoiceMap.get(normalizedChoiceKey(value)) || '';
}

async function classifyManualSuggestion(value: {
  title: string;
  prompt: string;
  referenceUrl: string;
  attachmentNames: string[];
  contentKind: string;
}) {
  if (!ANTHROPIC_API_KEY) return {};
  try {
    const message = await getAnthropicClient().messages.create({
      model: CLAUDE_CLASSIFICATION_MODEL,
      max_tokens: 2000,
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: {
              territory: { type: 'string', enum: manualTerritoryOptions },
              category: { type: 'string', enum: manualCategoryOptions },
              confidence: { type: 'number' },
            },
            required: ['territory', 'category', 'confidence'],
            additionalProperties: false,
          },
        },
      },
      system: [
        'Eres editor de AS Noticias. Clasifica una pauta manual sin inventar datos.',
        `Territorio: responde exactamente uno de estos valores: ${manualTerritoryOptions.join(', ')}.`,
        'Si el tema es de un pueblo cubierto, usa ese pueblo. Si es de otra ciudad de la Región de Murcia, usa Región de Murcia. Si es de España fuera de Murcia, usa España. Si es europeo, usa Europa. Si no hay base clara, usa Interés general.',
        `Categoría: responde exactamente uno de estos slugs: ${manualCategoryOptions.join(', ')}.`,
        'Usa musica para DJs, artistas musicales, conciertos, grupos, bandas, festivales musicales o escena musical. Usa cultura para agenda cultural no musical, patrimonio, teatro, cine o fiestas.',
        'Devuelve solo JSON con territory, category y confidence de 0 a 1.',
      ].join(' '),
      messages: [
        {
          role: 'user',
          content: [
            `Tipo: ${value.contentKind}`,
            `Título: ${value.title}`,
            `Prompt: ${value.prompt}`,
            value.referenceUrl ? `Referencia: ${value.referenceUrl}` : '',
            value.attachmentNames.length ? `Archivos: ${value.attachmentNames.join(', ')}` : '',
          ].filter(Boolean).join('\n'),
        },
      ],
    });
    if (message.stop_reason !== 'end_turn') return {};
    const text = message.content
      .filter((block): block is Anthropic.TextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('');
    const parsed = JSON.parse(text || '{}');
    const confidence = Number(parsed.confidence || 0);
    return {
      territory: confidence >= 0.45 ? normalizeManualTerritory(parsed.territory) : '',
      category: confidence >= 0.45 ? normalizeManualCategory(parsed.category) : '',
    };
  } catch {
    return {};
  }
}

function emptyPublicationChannels() {
  return Object.fromEntries(Object.keys(ruleBasedPublicationChannels).map((key) => [key, false]));
}

function normalizeBooleanOption(value: unknown, fallback = false) {
  if (value === true || value === 'true' || value === '1' || value === 1) return true;
  if (value === false || value === 'false' || value === '0' || value === 0) return false;
  return fallback;
}

function buildPublicationChannelsForClassification(isFeatured: boolean, isBreaking: boolean) {
  return {
    ...ruleBasedPublicationChannels,
    instagram_feed: isFeatured,
    facebook: isFeatured,
    linkedin: isFeatured,
    instagram_reel: isBreaking,
    youtube: isBreaking,
    tiktok: isBreaking,
  };
}

function normalizePublicationOptions(value: Record<string, unknown>) {
  const rawMode = String(value.publicationMode || value.publication_mode || 'now').trim().toLowerCase();
  const mode = allowedPublicationModes.has(rawMode) ? rawMode : 'now';
  const isFeatured = normalizeBooleanOption(value.isFeatured ?? value.is_featured ?? value.featured ?? value.destacado, false);
  const isBreaking = normalizeBooleanOption(value.isBreaking ?? value.is_breaking ?? value.breaking, false);
  const channels = buildPublicationChannelsForClassification(isFeatured, isBreaking);
  const scheduledAt = String(value.scheduledAt || value.scheduled_at || '').trim();
  if (mode === 'review') {
    return {
      mode,
      scheduledAt: '',
      channels,
      isFeatured,
      isBreaking,
    };
  }
  return { mode, scheduledAt, channels, isFeatured, isBreaking };
}

function normalizeStringArray(value: unknown, maxItems = 12) {
  const source = Array.isArray(value) ? value : value ? [value] : [];
  return source.map((item) => cleanText(item, 1000)).filter(Boolean).slice(0, maxItems);
}

function manualRawAttachmentPath(fileName: string) {
  const withoutExtension = safeAttachmentName(fileName).replace(/\.[^.]+$/, '') || 'anexo';
  const baseName = withoutExtension
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'anexo';
  const extension = safeAttachmentExtension(fileName, 'application/octet-stream');
  return `manual-suggestions/${new Date().toISOString().slice(0, 10)}/${randomUUID()}-${baseName}.${extension}`;
}

function publicSuggestionAttachmentPath(fileName: string, contentType: string) {
  const withoutExtension = safeAttachmentName(fileName).replace(/\.[^.]+$/, '') || 'anexo';
  const baseName = withoutExtension
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'anexo';
  const extension = safeAttachmentExtension(fileName, contentType);
  return `public-suggestions/${new Date().toISOString().slice(0, 10)}/${randomUUID()}-${baseName}.${extension}`;
}

async function ensurePublicSuggestionAttachmentBucket(storage: any) {
  const existing = await storage.storage.getBucket(PUBLIC_SUGGESTION_ATTACHMENT_BUCKET);
  if (!existing.error) {
    await storage.storage.updateBucket(PUBLIC_SUGGESTION_ATTACHMENT_BUCKET, {
      public: true,
      fileSizeLimit: null,
      allowedMimeTypes: null,
    }).catch(() => null);
    return;
  }
  const created = await storage.storage.createBucket(PUBLIC_SUGGESTION_ATTACHMENT_BUCKET, {
    public: true,
    fileSizeLimit: null,
    allowedMimeTypes: null,
  });
  if (created.error && !/already exists/i.test(created.error.message || '')) throw created.error;
}

function decodeBase64Payload(value: unknown) {
  const raw = String(value || '').trim();
  const cleaned = raw.includes(',') ? raw.split(',').pop() || '' : raw;
  if (!cleaned || !/^[a-zA-Z0-9+/=\s]+$/.test(cleaned)) return null;
  return Buffer.from(cleaned.replace(/\s+/g, ''), 'base64');
}

function isHeicLike(fileName: string, contentType: string) {
  return /^image\/hei[cf]$/i.test(contentType) || /\.(hei[cf])$/i.test(fileName);
}

async function ensureRawAttachmentBucket(storage: any) {
  const existing = await storage.storage.getBucket(RAW_ATTACHMENT_BUCKET);
  if (!existing.error) {
    await storage.storage.updateBucket(RAW_ATTACHMENT_BUCKET, {
      public: false,
      fileSizeLimit: null,
      allowedMimeTypes: null,
    }).catch(() => null);
    return;
  }
  const created = await storage.storage.createBucket(RAW_ATTACHMENT_BUCKET, {
    public: false,
    fileSizeLimit: null,
    allowedMimeTypes: null,
  });
  if (created.error && !/already exists/i.test(created.error.message || '')) throw created.error;
}

function assertManualRawPath(value: unknown) {
  const path = String(value || '').trim();
  if (!/^manual-suggestions\/\d{4}-\d{2}-\d{2}\/[a-z0-9-]+-[a-z0-9-]+\.[a-z0-9]+$/i.test(path)) {
    throw new Error('Ruta de anexo inválida.');
  }
  return path;
}

function resolveManualAttachmentObject(value: unknown) {
  const raw = normalizeUrl(value);
  if (!raw || !supabaseUrl) throw new Error('Anexo inválido.');
  const url = new URL(raw);
  const expected = new URL(supabaseUrl);
  if (url.hostname !== expected.hostname) throw new Error('El anexo no pertenece al almacenamiento del portal.');
  const match = url.pathname.match(/\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
  if (!match) throw new Error('Ruta de anexo inválida.');
  const bucket = decodeURIComponent(match[1]);
  const objectPath = decodeURIComponent(match[2]);
  if (![PUBLIC_ATTACHMENT_BUCKET, PUBLIC_VIDEO_BUCKET].includes(bucket)) throw new Error('Bucket de anexo inválido.');
  if (!/^manual-suggestions\/\d{4}-\d{2}-\d{2}\//i.test(objectPath)) throw new Error('Solo se pueden borrar anexos manuales.');
  return { bucket, objectPath };
}

function resolvePublicSuggestionAttachmentObject(value: unknown) {
  const raw = normalizeUrl(value);
  if (!raw || !supabaseUrl) throw new Error('Anexo inválido.');
  const url = new URL(raw);
  const expected = new URL(supabaseUrl);
  if (url.hostname !== expected.hostname) throw new Error('El anexo no pertenece al almacenamiento del portal.');
  const match = url.pathname.match(/\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
  if (!match) throw new Error('Ruta de anexo inválida.');
  const bucket = decodeURIComponent(match[1]);
  const objectPath = decodeURIComponent(match[2]);
  if (bucket !== PUBLIC_SUGGESTION_ATTACHMENT_BUCKET) throw new Error('Bucket de anexo inválido.');
  if (!/^public-suggestions\/\d{4}-\d{2}-\d{2}\//i.test(objectPath)) throw new Error('Solo se pueden borrar anexos de sugerencias públicas.');
  return { bucket, objectPath };
}

function resolveGeneratedReelObject(value: unknown) {
  const raw = normalizeUrl(value);
  if (!raw || !supabaseUrl) return null;
  try {
    const url = new URL(raw);
    const expected = new URL(supabaseUrl);
    if (url.hostname !== expected.hostname) return null;
    const match = url.pathname.match(/\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
    if (!match) return null;
    const bucket = decodeURIComponent(match[1]);
    const objectPath = decodeURIComponent(match[2]);
    if (bucket !== PUBLIC_VIDEO_BUCKET) return null;
    if (!/^social-instagram\/reels\/\d{4}-\d{2}-\d{2}\//i.test(objectPath)) return null;
    return { bucket, objectPath };
  } catch {
    return null;
  }
}

function runMediaCommand(command: string, args: string[], label: string) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    timeout: 180000,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`${label} falló. ${(result.error?.message || result.stderr || result.stdout || '').slice(0, 800)}`);
  }
  return result.stdout || '';
}

function probeVideoDimensions(filePath: string) {
  const stdout = runMediaCommand(FFPROBE, [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0:s=x',
    filePath,
  ], 'ffprobe');
  const [width, height] = stdout.trim().split('x').map((part) => Number.parseInt(part, 10));
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('No se pudo leer la proporción del vídeo.');
  }
  return { width, height };
}

async function normalizeManualVideoAttachment(inputBuffer: Buffer, fileName: string, target: string) {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'asnoticias-video-'));
  const inputExtension = safeAttachmentExtension(fileName, 'application/octet-stream') || 'bin';
  const inputPath = path.join(tempDir, `input.${inputExtension}`);
  const outputPath = path.join(tempDir, 'normalized.mp4');
  try {
    await writeFile(inputPath, inputBuffer);
    const source = probeVideoDimensions(inputPath);
    const forcedTarget = String(target || '').toLowerCase();
    const vertical = forcedTarget === 'vertical' || (forcedTarget !== 'horizontal' && source.height >= source.width);
    const width = vertical ? 1080 : 1920;
    const height = vertical ? 1920 : 1080;
    const sourceIsTargetSize = source.width === width && source.height === height;
    const sourceIsMp4 = /^(mp4|m4v)$/i.test(inputExtension);
    if (sourceIsTargetSize && sourceIsMp4) {
      try {
        runMediaCommand(FFMPEG, [
          '-y',
          '-i', inputPath,
          '-map', '0:v:0',
          '-map', '0:a?',
          '-c', 'copy',
          '-movflags', '+faststart',
          outputPath,
        ], 'ffmpeg');
        return {
          buffer: await readFile(outputPath),
          width,
          height,
          sourceWidth: source.width,
          sourceHeight: source.height,
          mode: 'copy',
        };
      } catch {
        // If stream-copy is not possible, keep the original normalization path.
      }
    }
    runMediaCommand(FFMPEG, [
      '-y',
      '-i', inputPath,
      '-map', '0:v:0',
      '-map', '0:a?',
      '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30,format=yuv420p`,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '20',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '48000',
      '-movflags', '+faststart',
      outputPath,
    ], 'ffmpeg');
    return {
      buffer: await readFile(outputPath),
      width,
      height,
      sourceWidth: source.width,
      sourceHeight: source.height,
      mode: 'transcode',
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => null);
  }
}

async function getAuthUser(request) {
  if (!supabaseUrl || !supabaseReadKey) return { errorStatus: 503, error: 'Configuración de autenticación ausente.' };
  const token = getBearerToken(request);
  if (!token) return { errorStatus: 401, error: 'Sesión ausente.' };

  const supabase = createClient(supabaseUrl, supabaseReadKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return { errorStatus: 401, error: 'Sesión inválida.' };
  return { authUser: data.user };
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (!pool) {
    response.status(503).json({ error: 'Configuración editorial ausente.' });
    return;
  }

  if (!['PATCH', 'POST'].includes(request.method || '')) {
    response.status(405).json({ error: 'Método no permitido.' });
    return;
  }

  if (request.method === 'POST' && String(request.body?.action || '').trim().toLowerCase() === 'create_public_suggestion_upload') {
    if (!supabaseUrl || !supabaseServiceKey) {
      response.status(503).json({ error: 'Configuración de almacenamiento ausente.' });
      return;
    }
    const fileName = safeAttachmentName(request.body?.fileName);
    const contentType = cleanText(request.body?.contentType, 120) || 'application/octet-stream';
    const isMedia = isVideoContentType(contentType) || String(contentType).toLowerCase().startsWith('image/') || /\.(mp4|mov|m4v|webm|mkv|avi|mpeg|mpg|3gp|jpe?g|png|webp|avif|gif|heic|heif|tiff?)$/i.test(fileName);
    if (!isMedia) {
      response.status(400).json({ ok: false, error: 'Solo se aceptan imágenes o vídeos.' });
      return;
    }
    const storage = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    await ensurePublicSuggestionAttachmentBucket(storage);
    const objectPath = publicSuggestionAttachmentPath(fileName, contentType);
    const { data, error } = await storage.storage.from(PUBLIC_SUGGESTION_ATTACHMENT_BUCKET).createSignedUploadUrl(objectPath);
    if (error || !data?.token) throw error || new Error('No se pudo preparar el upload.');
    const { data: publicData } = storage.storage.from(PUBLIC_SUGGESTION_ATTACHMENT_BUCKET).getPublicUrl(objectPath);
    response.status(200).json({
      ok: true,
      bucket: PUBLIC_SUGGESTION_ATTACHMENT_BUCKET,
      path: objectPath,
      signedUrl: data.signedUrl,
      token: data.token,
      publicUrl: publicData.publicUrl,
    });
    return;
  }

  if (request.method === 'POST' && String(request.body?.action || '').trim().toLowerCase() === 'delete_public_suggestion_upload') {
    if (!supabaseUrl || !supabaseServiceKey) {
      response.status(503).json({ error: 'Configuración de almacenamiento ausente.' });
      return;
    }
    const attachment = resolvePublicSuggestionAttachmentObject(request.body?.url);
    const storage = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await storage.storage.from(attachment.bucket).remove([attachment.objectPath]);
    if (error) throw error;
    response.status(200).json({ ok: true });
    return;
  }

  if (request.method === 'POST' && String(request.body?.action || '').trim().toLowerCase() === 'public_suggestion') {
    const name = cleanText(request.body?.name, 120);
    const contact = cleanText(request.body?.contact, 180);
    const referenceUrl = normalizeUrl(request.body?.referenceUrl || request.body?.reference_url);
    const message = cleanMultilineText(request.body?.message, 5000);
    const isAnonymous = request.body?.isAnonymous === true || request.body?.is_anonymous === true;
    const attachmentUrls = normalizeStringArray(request.body?.attachmentUrls, 80).map(normalizeUrl).filter(Boolean);
    const attachmentNames = normalizeStringArray(request.body?.attachmentNames, 80);
    const attachmentKinds = normalizeStringArray(request.body?.attachmentKinds, 80);

    if (message.length < 12) {
      response.status(400).json({ ok: false, error: 'Cuéntanos un poco más para poder revisar la pauta.' });
      return;
    }

    const { rows } = await pool.query(
      `
      insert into public.public_news_suggestions (name, contact, reference_url, message, status, attachment_urls, attachment_names, attachment_kinds, is_anonymous)
      values ($1, $2, $3, $4, 'new', $5::text[], $6::text[], $7::text[], $8)
      returning id, name, contact, reference_url, message, status, attachment_urls, attachment_names, attachment_kinds, is_anonymous, created_at
      `,
      [isAnonymous ? null : name || null, isAnonymous ? null : contact || null, referenceUrl || null, message, attachmentUrls, attachmentNames, attachmentKinds, isAnonymous],
    );
    const suggestion = rows[0];
    const emailResults = await Promise.allSettled([
      isAnonymous ? Promise.resolve({ skipped: true }) : sendPublicSuggestionThanks({ contact, name }),
      notifyPublicSuggestionInbox({ name, contact, reference_url: referenceUrl, message, attachment_urls: attachmentUrls, is_anonymous: isAnonymous }),
    ]);
    if (emailResults.some((item) => item.status === 'fulfilled')) {
      await pool.query(
        `update public.public_news_suggestions set notified_received_at = now(), updated_at = now() where id = $1`,
        [suggestion.id],
      );
    }
    response.status(201).json({ ok: true, suggestion: { id: suggestion.id, status: suggestion.status } });
    return;
  }

  const auth = await getAuthUser(request);
  if (!auth.authUser) {
    response.status(auth.errorStatus || 401).json({ error: auth.error || 'Sesión inválida.' });
    return;
  }

  try {
    const email = String(auth.authUser.email || '').toLowerCase();
    const { rows: userRows } = await pool.query(
      `
      select role
      from public.users
      where supabase_auth_id = $1
         or lower(coalesce(email, '')) = $2
      order by case when supabase_auth_id = $1 then 0 else 1 end
      limit 1
      `,
      [auth.authUser.id, email],
    );

    if (!hasEditorialRole(userRows[0]?.role)) {
      response.status(403).json({ error: 'Sin acceso editorial.' });
      return;
    }

    if (request.method === 'POST') {
      if (!isAdminRole(userRows[0]?.role)) {
        response.status(403).json({ error: 'Solo un administrador puede usar Studio.' });
        return;
      }

      const action = String(request.body?.action || '').trim().toLowerCase();
      if (action === 'create_raw_upload') {
        if (!supabaseUrl || !supabaseServiceKey) {
          response.status(503).json({ error: 'Configuración de almacenamiento ausente.' });
          return;
        }

        const fileName = safeAttachmentName(request.body?.fileName);
        const storage = createClient(supabaseUrl, supabaseServiceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        await ensureRawAttachmentBucket(storage);
        const path = manualRawAttachmentPath(fileName);
        const { data, error } = await storage.storage.from(RAW_ATTACHMENT_BUCKET).createSignedUploadUrl(path);
        if (error || !data?.token) throw error || new Error('No se pudo preparar el upload.');

        response.status(200).json({
          ok: true,
          bucket: RAW_ATTACHMENT_BUCKET,
          path,
          signedUrl: data.signedUrl,
          token: data.token,
        });
        return;
      }

      if (action === 'convert_uploaded_image') {
        if (!supabaseUrl || !supabaseServiceKey) {
          response.status(503).json({ error: 'Configuración de almacenamiento ausente.' });
          return;
        }

        const fileName = safeAttachmentName(request.body?.fileName);
        const contentType = cleanText(request.body?.contentType, 120) || 'application/octet-stream';
        const rawPath = assertManualRawPath(request.body?.path);
        const storage = createClient(supabaseUrl, supabaseServiceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const downloaded = await storage.storage.from(RAW_ATTACHMENT_BUCKET).download(rawPath);
        if (downloaded.error || !downloaded.data) throw downloaded.error || new Error('No se pudo leer el anexo.');
        const inputBuffer = Buffer.from(await downloaded.data.arrayBuffer());
        const outputBuffer = isHeicLike(fileName, contentType)
          ? Buffer.from(await heicConvert({
              buffer: inputBuffer,
              format: 'JPEG',
              quality: 0.92,
            }))
          : await sharp(inputBuffer)
              .rotate()
              .jpeg({ quality: 92, mozjpeg: true })
              .toBuffer();
        const path = manualAttachmentPath(`${fileName.replace(/\.[^.]+$/, '')}.jpg`, 'image/jpeg');
        const { error } = await storage.storage.from(PUBLIC_ATTACHMENT_BUCKET).upload(path, outputBuffer, {
          cacheControl: '31536000',
          contentType: 'image/jpeg',
          upsert: false,
        });
        if (error) throw error;
        await storage.storage.from(RAW_ATTACHMENT_BUCKET).remove([rawPath]).catch(() => null);
        const { data: publicData } = storage.storage.from(PUBLIC_ATTACHMENT_BUCKET).getPublicUrl(path);

        response.status(200).json({
          ok: true,
          path,
          publicUrl: publicData.publicUrl,
          contentType: 'image/jpeg',
          fileName: `${fileName.replace(/\.[^.]+$/, '')}.jpg`,
        });
        return;
      }

      if (action === 'convert_uploaded_video') {
        if (!supabaseUrl || !supabaseServiceKey) {
          response.status(503).json({ error: 'Configuración de almacenamiento ausente.' });
          return;
        }

        const fileName = safeAttachmentName(request.body?.fileName);
        const rawPath = assertManualRawPath(request.body?.path);
        const target = cleanText(request.body?.target, 20) || 'auto';
        const storage = createClient(supabaseUrl, supabaseServiceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        await ensurePublicVideoBucket(storage);
        const downloaded = await storage.storage.from(RAW_ATTACHMENT_BUCKET).download(rawPath);
        if (downloaded.error || !downloaded.data) throw downloaded.error || new Error('No se pudo leer el vídeo.');
        const inputBuffer = Buffer.from(await downloaded.data.arrayBuffer());
        const normalized = await normalizeManualVideoAttachment(inputBuffer, fileName, target);
        const videoPath = manualAttachmentPath(`${fileName.replace(/\.[^.]+$/, '')}.mp4`, 'video/mp4');
        const { error } = await storage.storage.from(PUBLIC_VIDEO_BUCKET).upload(videoPath, normalized.buffer, {
          cacheControl: '31536000',
          contentType: 'video/mp4',
          upsert: false,
        });
        if (error) throw error;
        await storage.storage.from(RAW_ATTACHMENT_BUCKET).remove([rawPath]).catch(() => null);
        const { data: publicData } = storage.storage.from(PUBLIC_VIDEO_BUCKET).getPublicUrl(videoPath);

        response.status(200).json({
          ok: true,
          path: videoPath,
          publicUrl: publicData.publicUrl,
          contentType: 'video/mp4',
          fileName: `${fileName.replace(/\.[^.]+$/, '')}.mp4`,
          width: normalized.width,
          height: normalized.height,
          sourceWidth: normalized.sourceWidth,
          sourceHeight: normalized.sourceHeight,
          mode: normalized.mode,
        });
        return;
      }

      if (action === 'upload_inline_image') {
        if (!supabaseUrl || !supabaseServiceKey) {
          response.status(503).json({ error: 'Configuración de almacenamiento ausente.' });
          return;
        }

        const fileName = safeAttachmentName(request.body?.fileName);
        const inputBuffer = decodeBase64Payload(request.body?.dataBase64);
        if (!inputBuffer?.length) {
          response.status(400).json({ error: 'Imagen inválida.' });
          return;
        }

        const contentType = cleanText(request.body?.contentType, 120) || '';
        const outputBuffer = isHeicLike(fileName, contentType)
          ? Buffer.from(await heicConvert({
              buffer: inputBuffer,
              format: 'JPEG',
              quality: 0.92,
            }))
          : await sharp(inputBuffer)
              .rotate()
              .jpeg({ quality: 92, mozjpeg: true })
              .toBuffer();
        const path = manualAttachmentPath(`${fileName.replace(/\.[^.]+$/, '')}.jpg`, 'image/jpeg');
        const storage = createClient(supabaseUrl, supabaseServiceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { error } = await storage.storage.from(PUBLIC_ATTACHMENT_BUCKET).upload(path, outputBuffer, {
          cacheControl: '31536000',
          contentType: 'image/jpeg',
          upsert: false,
        });
        if (error) throw error;
        const { data: publicData } = storage.storage.from(PUBLIC_ATTACHMENT_BUCKET).getPublicUrl(path);

        response.status(200).json({
          ok: true,
          path,
          publicUrl: publicData.publicUrl,
          contentType: 'image/jpeg',
          fileName: `${fileName.replace(/\.[^.]+$/, '')}.jpg`,
        });
        return;
      }

      if (action === 'create_upload') {
        if (!supabaseUrl || !supabaseServiceKey) {
          response.status(503).json({ error: 'Configuración de almacenamiento ausente.' });
          return;
        }

        const fileName = safeAttachmentName(request.body?.fileName);
        const contentType = cleanText(request.body?.contentType, 120) || 'application/octet-stream';
        const bucket = isVideoContentType(contentType) || isVideoFileName(fileName) ? PUBLIC_VIDEO_BUCKET : PUBLIC_ATTACHMENT_BUCKET;
        const path = manualAttachmentPath(fileName, contentType);
        const storage = createClient(supabaseUrl, supabaseServiceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        if (bucket === PUBLIC_VIDEO_BUCKET) await ensurePublicVideoBucket(storage);
        const { data, error } = await storage.storage.from(bucket).createSignedUploadUrl(path);
        if (error || !data?.token) throw error || new Error('No se pudo preparar el upload.');
        const { data: publicData } = storage.storage.from(bucket).getPublicUrl(path);

        response.status(200).json({
          ok: true,
          bucket,
          path,
          signedUrl: data.signedUrl,
          token: data.token,
          publicUrl: publicData.publicUrl,
        });
        return;
      }

      if (action === 'delete_attachment') {
        if (!supabaseUrl || !supabaseServiceKey) {
          response.status(503).json({ error: 'Configuración de almacenamiento ausente.' });
          return;
        }

        const attachment = resolveManualAttachmentObject(request.body?.url);
        const storage = createClient(supabaseUrl, supabaseServiceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { error } = await storage.storage.from(attachment.bucket).remove([attachment.objectPath]);
        if (error) throw error;
        response.status(200).json({ ok: true });
        return;
      }

      const prompt = cleanText(request.body?.prompt, 3000);
      const title = cleanText(request.body?.title, 180) || titleFromPrompt(prompt);
      const referenceUrl = normalizeUrl(request.body?.referenceUrl || request.body?.reference_url);
      const attachmentUrl = normalizeUrl(request.body?.attachmentUrl);
      const attachmentUrls = normalizeStringArray(request.body?.attachmentUrls)
        .map(normalizeUrl)
        .filter(Boolean);
      const attachmentNames = normalizeStringArray(request.body?.attachmentNames, 12);
      const attachmentKinds = normalizeStringArray(request.body?.attachmentKinds, 12);
      const promptUrl = extractBestPromptSourceUrl(request.body?.prompt);
      const firstAttachmentUrl = attachmentUrls[0] || attachmentUrl;
      const sourceUrl = referenceUrl || promptUrl || firstAttachmentUrl || `https://asnoticias.es/editorial/studio/pauta-${randomUUID()}`;
      const attachmentKind = cleanText(request.body?.attachmentKind, 40);
      const contentKind = normalizeContentKind(request.body?.contentKind);
      const publicationOptions = normalizePublicationOptions(request.body || {});
      const requestedTerritory = normalizeManualTerritory(request.body?.territory);
      const requestedCategory = normalizeManualCategory(request.body?.category);
      const inferredEditorial = (!requestedTerritory || !requestedCategory)
        ? await classifyManualSuggestion({ title, prompt, referenceUrl, attachmentNames, contentKind })
        : {};
      const territory = requestedTerritory || inferredEditorial.territory || 'Interés general';
      const category = requestedCategory || inferredEditorial.category || 'noticias';

      if (!prompt || prompt.length < 12) {
        response.status(400).json({ error: 'Escribe un prompt claro para la pauta.' });
        return;
      }

      const summary = prompt.slice(0, 4000);
      const manualContext = {
        userPrompt: prompt,
        referenceUrl: referenceUrl || '',
        detectedReferenceUrl: !referenceUrl && promptUrl ? promptUrl : '',
        attachmentUrl: attachmentUrl || '',
        attachmentUrls,
        attachmentNames,
        attachmentKinds,
        attachmentDirective: attachmentUrls.length
          ? 'Si el prompt pide usar una imagen como portada/capa, esa imagen debe usarse solo como portada del artículo, no como imagen dentro del cuerpo. Solo crear galería o insertar fotos dentro del artículo cuando el prompt lo pida explícitamente; incluso en ese caso, no repetir en el cuerpo la imagen elegida como portada. Los anexos no son fuente pública en las referencias.'
          : '',
        requiresSecondaryResearch: !firstAttachmentUrl && !referenceUrl,
      };

      const { rows } = await pool.query(
        `
        insert into public.editorial_suggestions (
          title,
          summary,
          category,
          source_name,
          source_url,
          source_published_at,
          territory,
          score,
          reason,
          tags,
          is_favorite,
          generation_status,
          content_kind,
          generation_options,
          attachment_urls,
          attachment_names,
          attachment_kinds
        )
        values (
          $1,
          $2,
          $3,
          'Pauta manual',
          $4,
          now(),
          $5,
          100,
          $6,
          $7::text[],
          true,
          'idle',
          $8,
          $9::jsonb,
          $10::text[],
          $11::text[],
          $12::text[]
        )
        returning *
        `,
        [
          title,
          summary,
          category,
          sourceUrl,
          territory,
          `Pauta manual enviada desde el panel editorial.${attachmentKind ? ` Anexo: ${attachmentKind}.` : ''}`,
          ['Manual', contentKind, territory, category].filter(Boolean),
          contentKind,
          JSON.stringify({
            ...publicationOptions,
            manualContext,
          }),
          attachmentUrls.length ? attachmentUrls : (attachmentUrl ? [attachmentUrl] : []),
          attachmentNames.length ? attachmentNames : (request.body?.attachmentName ? [cleanText(request.body.attachmentName, 180)] : []),
          attachmentKinds.length ? attachmentKinds : (attachmentKind ? [attachmentKind] : []),
        ],
      );

      response.status(201).json({ ok: true, suggestion: rows[0] });
      return;
    }

    const id = String(request.body?.id || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      response.status(400).json({ error: 'Pauta inválida.' });
      return;
    }

    const patchAction = String(request.body?.action || '').trim().toLowerCase();

    if (patchAction === 'delete_reel') {
      if (!isAdminRole(userRows[0]?.role)) {
        response.status(403).json({ error: 'Solo administradores pueden eliminar vídeos.' });
        return;
      }

      const { rows: reelRows } = await pool.query(
        `
        select id, content_kind, generated_post_id, generated_reel_url, generation_options
        from public.editorial_suggestions
        where id = $1
        limit 1
        `,
        [id],
      );
      const reelSuggestion = reelRows[0];
      if (!reelSuggestion) {
        response.status(404).json({ error: 'Vídeo no encontrado.' });
        return;
      }

      const storageObject = resolveGeneratedReelObject(reelSuggestion.generated_reel_url);
      if (storageObject && supabaseUrl && supabaseServiceKey) {
        const storage = createClient(supabaseUrl, supabaseServiceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { error } = await storage.storage.from(storageObject.bucket).remove([storageObject.objectPath]);
        if (error) throw error;
      }

      const hasGeneratedArticle = Boolean(reelSuggestion.generated_post_id);
      if (hasGeneratedArticle) {
        const generationOptions = reelSuggestion.generation_options && typeof reelSuggestion.generation_options === 'object'
          ? { ...reelSuggestion.generation_options }
          : {};
        delete generationOptions.reelSocial;
        delete generationOptions.reelTitle;
        delete generationOptions.reelCaption;
        delete generationOptions.reelSubtitle;
        delete generationOptions.reelTemplate;
        delete generationOptions.reelScenePlan;

        const { rows: updatedRows } = await pool.query(
          `
          update public.editorial_suggestions
          set content_kind = 'article',
              generated_reel_url = null,
              generated_reel_provider_url = null,
              generated_reel_provider_id = null,
              generation_options = $2::jsonb,
              updated_at = now()
          where id = $1
          returning *
          `,
          [id, JSON.stringify(generationOptions)],
        );

        response.status(200).json({ ok: true, deleted: false, suggestion: updatedRows[0] });
        return;
      }

      await pool.query(
        `
        delete from public.editorial_suggestions
        where id = $1
        `,
        [id],
      );
      response.status(200).json({ ok: true, deleted: true, id });
      return;
    }

    if (patchAction === 'accept_public_suggestion') {
      if (!isAdminRole(userRows[0]?.role)) {
        response.status(403).json({ error: 'Solo administradores pueden aceptar sugerencias públicas.' });
        return;
      }

      const { rows: publicRows } = await pool.query(
        `
        select id, name, contact, reference_url, message, status, attachment_urls, attachment_names, attachment_kinds, is_anonymous
        from public.public_news_suggestions
        where id = $1
          and coalesce(status, 'new') <> 'rejected'
        limit 1
        `,
        [id],
      );
      const publicSuggestion = publicRows[0];
      if (!publicSuggestion) {
        response.status(404).json({ error: 'Sugerencia pública no encontrada.' });
        return;
      }

      const title = titleFromPrompt(publicSuggestion.message);
      const sourceUrl = publicSuggestion.reference_url || `https://asnoticias.es/sugerir-pauta/${publicSuggestion.id}`;
      const { rows: editorialRows } = await pool.query(
        `
        insert into public.editorial_suggestions (
          title,
          summary,
          category,
          source_name,
          source_url,
          source_published_at,
          territory,
          score,
          reason,
          tags,
          is_favorite,
          generation_status,
          content_kind,
          generation_options,
          attachment_urls,
          attachment_names,
          attachment_kinds
        )
        values (
          $1,
          $2,
          'noticias',
          'Sugerencia pública',
          $3,
          now(),
          'Interés general',
          100,
          $4,
          $5::text[],
          true,
          'idle',
          'article',
          jsonb_build_object('publicSuggestionId', $6::text),
          $7::text[],
          $8::text[],
          $9::text[]
        )
        returning *
        `,
        [
          title,
          cleanMultilineText(publicSuggestion.message, 4000),
          sourceUrl,
          publicSuggestion.is_anonymous ? 'Sugerencia anónima enviada por lector.' : `Sugerencia enviada por lector${publicSuggestion.name ? `: ${publicSuggestion.name}` : ''}.`,
          ['Público', 'Sugerencia', 'Manual'],
          publicSuggestion.id,
          Array.isArray(publicSuggestion.attachment_urls) ? publicSuggestion.attachment_urls : [],
          Array.isArray(publicSuggestion.attachment_names) ? publicSuggestion.attachment_names : [],
          Array.isArray(publicSuggestion.attachment_kinds) ? publicSuggestion.attachment_kinds : [],
        ],
      );

      const editorialSuggestion = editorialRows[0];
      await pool.query(
        `
        update public.public_news_suggestions
        set status = 'accepted',
            editorial_suggestion_id = $2,
            reviewed_at = now(),
            updated_at = now()
        where id = $1
        `,
        [id, editorialSuggestion.id],
      );

      response.status(200).json({ ok: true, suggestion: editorialSuggestion });
      return;
    }

    if (patchAction === 'reject_public_suggestion') {
      if (!isAdminRole(userRows[0]?.role)) {
        response.status(403).json({ error: 'Solo administradores pueden rechazar sugerencias públicas.' });
        return;
      }
      const { rows } = await pool.query(
        `
        update public.public_news_suggestions
        set status = 'rejected',
            reviewed_at = now(),
            updated_at = now()
        where id = $1
        returning id, status
        `,
        [id],
      );
      if (!rows[0]) {
        response.status(404).json({ error: 'Sugerencia pública no encontrada.' });
        return;
      }
      response.status(200).json({ ok: true, suggestion: rows[0] });
      return;
    }

    if (patchAction === 'delete_public_suggestion') {
      if (!isAdminRole(userRows[0]?.role)) {
        response.status(403).json({ error: 'Solo administradores pueden eliminar sugerencias públicas.' });
        return;
      }
      const { rows: publicRows } = await pool.query(
        `
        select id, attachment_urls
        from public.public_news_suggestions
        where id = $1
        limit 1
        `,
        [id],
      );
      const publicSuggestion = publicRows[0];
      if (!publicSuggestion) {
        response.status(404).json({ error: 'Sugerencia pública no encontrada.' });
        return;
      }

      if (supabaseUrl && supabaseServiceKey && Array.isArray(publicSuggestion.attachment_urls) && publicSuggestion.attachment_urls.length) {
        const storage = createClient(supabaseUrl, supabaseServiceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const paths = publicSuggestion.attachment_urls
          .map((url: unknown) => {
            try {
              return resolvePublicSuggestionAttachmentObject(url).objectPath;
            } catch {
              return '';
            }
          })
          .filter(Boolean);
        if (paths.length) {
          const { error } = await storage.storage.from(PUBLIC_SUGGESTION_ATTACHMENT_BUCKET).remove(paths);
          if (error) throw error;
        }
      }

      await pool.query(
        `
        delete from public.public_news_suggestions
        where id = $1
        `,
        [id],
      );
      response.status(200).json({ ok: true, deleted: true, id });
      return;
    }

    if (patchAction === 'reject') {
      const { rows } = await pool.query(
        `
        update public.editorial_suggestions
        set
          status = 'rejected',
          generation_status = case
            when generation_status in ('running', 'draft_ready', 'completed') then generation_status
            else 'failed'
          end,
          generation_error = coalesce(generation_error, 'Rechazada manualmente desde el panel editorial.'),
          updated_at = now()
        where id = $1
          and status <> 'archived'
        returning id, status, generation_status
        `,
        [id],
      );

      if (!rows[0]) {
        response.status(404).json({ error: 'Pauta no encontrada.' });
        return;
      }

      response.status(200).json({ ok: true, suggestion: rows[0] });
      return;
    }

    if (typeof request.body?.is_favorite !== 'boolean') {
      response.status(400).json({ error: 'Favorito inválido.' });
      return;
    }

    const { rows } = await pool.query(
      `
      update public.editorial_suggestions
      set is_favorite = $2, updated_at = now()
      where id = $1
        and status = 'new'
      returning id, coalesce(is_favorite, false) as is_favorite
      `,
      [id, request.body.is_favorite],
    );

    if (!rows[0]) {
      response.status(404).json({ error: 'Pauta no encontrada.' });
      return;
    }

    response.status(200).json({ ok: true, suggestion: rows[0] });
  } catch (error) {
    console.error('editorial-suggestion error', error);
    response.status(500).json({ error: 'No se pudo actualizar la pauta.' });
  }
}
