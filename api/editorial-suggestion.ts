import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from './_database.js';
import { readEnv } from './_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseReadKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', 'VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');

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

function titleFromPrompt(prompt: string) {
  const firstSentence = prompt
    .split(/\n|(?<=[.!?])\s+/)
    .map((item) => cleanText(item, 150))
    .find((item) => item.length >= 12);
  return firstSentence || 'Pauta manual';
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
      const prompt = cleanText(request.body?.prompt, 3000);
      const title = cleanText(request.body?.title, 180) || titleFromPrompt(prompt);
      const referenceUrl = normalizeUrl(request.body?.referenceUrl);
      const attachmentUrl = normalizeUrl(request.body?.attachmentUrl);
      const sourceUrl = referenceUrl || attachmentUrl;
      const territory = cleanText(request.body?.territory, 80) || 'Archena';
      const category = cleanText(request.body?.category, 60) || 'mercados';
      const attachmentKind = cleanText(request.body?.attachmentKind, 40);

      if (!prompt || prompt.length < 12) {
        response.status(400).json({ error: 'Escribe un prompt claro para la pauta.' });
        return;
      }

      if (!sourceUrl) {
        response.status(400).json({ error: 'Añade un enlace de referencia o un archivo adjunto.' });
        return;
      }

      const summary = [
        prompt,
        attachmentUrl ? `Material adjunto para análisis editorial: ${attachmentUrl}` : '',
        referenceUrl ? `Referencia principal: ${referenceUrl}` : '',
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
          generation_status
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
          'idle'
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
          ['Manual', territory, category].filter(Boolean),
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
          and status = 'new'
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
