import crypto from 'node:crypto';
import pg from 'pg';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const SITE_URL = (readEnv('SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');
const unsubscribeSecret = readEnv('NEWSLETTER_UNSUBSCRIBE_SECRET', 'SUPABASE_SERVICE_ROLE_KEY', 'SENDGRID_API_KEY') || 'asnoticias-newsletter-unsubscribe';

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 8000,
    })
  : null;

const allowedTypes = new Set(['newsletter', 'daily_briefing', 'marketing']);

function normalizeEmail(value: unknown) {
  return String(value || '').trim().toLowerCase();
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function firstValue(value: unknown) {
  if (Array.isArray(value)) return String(value[0] || '').trim();
  return String(value || '').trim();
}

function createToken(email: string, type: string) {
  return crypto
    .createHmac('sha256', unsubscribeSecret)
    .update(`${normalizeEmail(email)}:${type}`)
    .digest('hex');
}

function safeCompareHex(a: string, b: string) {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function page(title: string, message: string, status = 200) {
  return {
    status,
    html: `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${title} | AS Noticias</title>
    <style>
      :root { color-scheme: light; font-family: Inter, Arial, Helvetica, sans-serif; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f4f7f8; color: #111827; }
      main { width: min(92vw, 520px); padding: 34px 28px; border: 1px solid #e4ecef; border-radius: 18px; background: #fff; box-shadow: 0 18px 44px rgba(17,24,39,.08); }
      p.kicker { margin: 0 0 12px; color: #087ea4; font-size: 12px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
      h1 { margin: 0 0 12px; font-size: clamp(28px, 6vw, 38px); line-height: 1.06; letter-spacing: 0; }
      p { margin: 0; color: #52616b; font-size: 16px; line-height: 1.58; }
      a { display: inline-flex; margin-top: 22px; color: #087ea4; font-weight: 800; text-decoration: none; }
      a:hover { text-decoration: underline; }
    </style>
  </head>
  <body>
    <main>
      <p class="kicker">AS Noticias</p>
      <h1>${title}</h1>
      <p>${message}</p>
      <a href="${SITE_URL}/">Volver al portal</a>
    </main>
  </body>
</html>`,
  };
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, max-age=0');

  if (!['GET', 'POST'].includes(request.method || '')) {
    const result = page('Método no permitido', 'Este enlace no admite esa operación.', 405);
    response.status(result.status).send(result.html);
    return;
  }

  const body = request.body && typeof request.body === 'object' ? request.body : {};
  const email = normalizeEmail(body.email || firstValue(request.query?.email));
  const rawType = firstValue(body.type || request.query?.type || 'newsletter');
  const type = allowedTypes.has(rawType) ? rawType : 'newsletter';
  const token = firstValue(body.token || request.query?.token);

  if (!isValidEmail(email) || !safeCompareHex(token, createToken(email, type))) {
    const result = page(
      'Enlace no válido',
      'No hemos podido validar este enlace de baja. Puedes escribir a support@asnoticias.es y lo revisamos manualmente.',
      400,
    );
    response.status(result.status).send(result.html);
    return;
  }

  if (!pool) {
    const result = page(
      'Baja no disponible',
      'No hemos podido completar la baja en este momento. Inténtalo de nuevo más tarde.',
      503,
    );
    response.status(result.status).send(result.html);
    return;
  }

  try {
    await pool.query(
      `
      update public.newsletter_subscribers
      set subscription_types = array_remove(coalesce(subscription_types, '{}'::text[]), $2::text),
          status = case
            when cardinality(array_remove(coalesce(subscription_types, '{}'::text[]), $2::text)) = 0 then 'unsubscribed'
            else 'active'
          end,
          unsubscribed_at = now()
      where lower(email) = lower($1)
      `,
      [email, type],
    );

    const result = page(
      'Suscripción cancelada',
      'La baja se ha procesado correctamente. Ya no recibirás esta newsletter de AS Noticias en este email.',
    );
    response.status(result.status).send(result.html);
  } catch (error) {
    console.error('newsletter-unsubscribe error', error);
    const result = page(
      'No se pudo completar la baja',
      'Ha ocurrido un problema al procesar la baja. Inténtalo de nuevo más tarde o escribe a support@asnoticias.es.',
      500,
    );
    response.status(result.status).send(result.html);
  }
}
