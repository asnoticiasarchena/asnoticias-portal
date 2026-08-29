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
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';

const { Pool } = pg;
const requireModule = createRequire(import.meta.url);

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseReadKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', 'VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const supabaseServiceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const PUBLIC_ATTACHMENT_BUCKET = 'post-images';
const PUBLIC_VIDEO_BUCKET = 'post-videos';
const RAW_ATTACHMENT_BUCKET = 'studio-attachments-raw';
const FFMPEG = readEnv('FFMPEG_PATH') || requireModule('ffmpeg-static');
const FFPROBE = readEnv('FFPROBE_PATH') || requireModule('ffprobe-static').path;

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
  if (!existing.error) return;
  const created = await storage.storage.createBucket(RAW_ATTACHMENT_BUCKET, { public: false });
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
      const referenceUrl = normalizeUrl(request.body?.referenceUrl);
      const attachmentUrl = normalizeUrl(request.body?.attachmentUrl);
      const attachmentUrls = normalizeStringArray(request.body?.attachmentUrls)
        .map(normalizeUrl)
        .filter(Boolean);
      const attachmentNames = normalizeStringArray(request.body?.attachmentNames, 12);
      const attachmentKinds = normalizeStringArray(request.body?.attachmentKinds, 12);
      const promptUrl = extractFirstUrl(request.body?.prompt);
      const firstAttachmentUrl = attachmentUrls[0] || attachmentUrl;
      const sourceUrl = referenceUrl || firstAttachmentUrl || promptUrl || `https://asnoticias.es/editorial/studio/pauta-${randomUUID()}`;
      const territory = cleanText(request.body?.territory, 80) || 'Interés general';
      const category = cleanText(request.body?.category, 60) || 'noticias';
      const attachmentKind = cleanText(request.body?.attachmentKind, 40);
      const contentKind = normalizeContentKind(request.body?.contentKind);

      if (!prompt || prompt.length < 12) {
        response.status(400).json({ error: 'Escribe un prompt claro para la pauta.' });
        return;
      }

      const summary = [
        prompt,
        attachmentUrl ? `Material adjunto para análisis editorial: ${attachmentUrl}` : '',
        attachmentUrls.length ? `Materiales adjuntos para análisis editorial:\n${attachmentUrls.map((url, index) => `${index + 1}. ${url}`).join('\n')}` : '',
        referenceUrl ? `Referencia principal: ${referenceUrl}` : '',
        !referenceUrl && !firstAttachmentUrl && promptUrl ? `Referencia detectada en el prompt: ${promptUrl}` : '',
        !firstAttachmentUrl && !referenceUrl ? 'Pauta manual enviada solo con prompt. El generador debe investigar fuentes secundarias recientes y verificar hechos antes de publicar.' : '',
      ].filter(Boolean).join('\n\n').slice(0, 4000);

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
          $9::text[],
          $10::text[],
          $11::text[]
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

    if (String(request.body?.action || '').trim().toLowerCase() === 'reject') {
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
