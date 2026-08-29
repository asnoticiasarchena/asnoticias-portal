import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL');
const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const MAX_TEXT = 500;

const pool = databaseUrl
  ? new Pool({
    ...pgPoolConfig(databaseUrl),
    max: 2,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 8000,
  })
  : null;

function safeText(value: unknown, limit = MAX_TEXT) {
  return String(value || '').slice(0, limit);
}

async function readPayload(request) {
  if (typeof request.body === 'string') {
    try {
      return JSON.parse(request.body);
    } catch {
      return {};
    }
  }
  return request.body || {};
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (request.method !== 'POST') {
    response.status(405).json({ ok: false, error: 'Método não permitido.' });
    return;
  }

  if (!pool && (!supabaseUrl || !serviceRoleKey)) {
    response.status(503).json({ ok: false, error: 'Configuração de tracking ausente.' });
    return;
  }

  try {
    const body = await readPayload(request);
    const placement = safeText(body.placement, 80) || 'asnoticias_whatsapp';
    if (!['asnoticias_whatsapp', 'artali_energy'].includes(placement)) {
      response.status(400).json({ ok: false, error: 'Placement inválido.' });
      return;
    }

    const source = safeText(body.source, 80);
    const href = safeText(body.href);
    const pagePath = safeText(body.page_path || body.pagePath);
    const pageReferrer = safeText(body.page_referrer || body.pageReferrer);

    if (pool) {
      await pool.query(
        `
        insert into public.ad_click_events
          (placement, source, href, page_path, page_referrer, user_id)
        values
          ($1, $2, $3, $4, $5, null)
        `,
        [placement, source, href, pagePath, pageReferrer],
      );
    } else {
      const supabase = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error } = await supabase.from('ad_click_events').insert({
        placement,
        source,
        href,
        page_path: pagePath,
        page_referrer: pageReferrer,
        user_id: null,
      });
      if (error) throw error;
    }

    response.status(200).json({ ok: true });
  } catch (error) {
    console.error('ad-click tracking error', error);
    response.status(500).json({ ok: false, error: 'Falha ao registrar clique.' });
  }
}
