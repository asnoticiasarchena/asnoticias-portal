import crypto from 'node:crypto';
import pg from 'pg';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';
import { sendPaymentConfirmationEmail } from '../server/api/_advertising-emails.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const webhookSecret = readEnv('ASNOTICIAS_STRIPE_WEBHOOK_SECRET', 'STRIPE_WEBHOOK_SECRET');
const siteUrl = (readEnv('SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 1,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 10000,
      allowExitOnIdle: true,
    })
  : null;

function timingSafeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function rawBody(request) {
  if (typeof request.body === 'string') return request.body;
  if (Buffer.isBuffer(request.body)) return request.body.toString('utf8');
  if (request.body && typeof request.body === 'object') return JSON.stringify(request.body);
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function verifyStripeSignature(body: string, signatureHeader: string) {
  if (!webhookSecret) return true;
  const pieces = Object.fromEntries(signatureHeader.split(',').map((part) => {
    const [key, value] = part.split('=');
    return [key, value];
  }));
  const timestamp = pieces.t;
  const signature = pieces.v1;
  if (!timestamp || !signature) return false;
  const expected = crypto.createHmac('sha256', webhookSecret).update(`${timestamp}.${body}`).digest('hex');
  return timingSafeEqual(signature, expected);
}

function campaignCodeFromId(id: unknown) {
  const compact = String(id || '').replace(/[^a-f0-9]/gi, '').toUpperCase();
  return `AD-${compact.slice(0, 8)}`;
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.status(405).json({ success: false, error: 'Método no permitido.' });
    return;
  }
  if (!pool) {
    response.status(503).json({ success: false, error: 'Base de datos no configurada.' });
    return;
  }

  const body = await rawBody(request);
  const signature = String(request.headers?.['stripe-signature'] || '');
  if (!verifyStripeSignature(body, signature)) {
    response.status(400).json({ success: false, error: 'Firma Stripe inválida.' });
    return;
  }

  const event = JSON.parse(body || '{}');
  const session = event?.data?.object || {};
  const campaignId = String(session?.metadata?.campaign_id || '').trim();
  if (!campaignId) {
    response.status(200).json({ success: true, ignored: true });
    return;
  }

  const isPaid = event.type === 'checkout.session.completed'
    || event.type === 'checkout.session.async_payment_succeeded'
    || String(session.payment_status || '').toLowerCase() === 'paid';

  if (!isPaid) {
    response.status(200).json({ success: true, ignored: true });
    return;
  }

  const client = await pool.connect();
  let confirmationEmail: null | {
    email: string;
    companyName: string;
    campaignCode: string;
    priceCents: number;
    currency: string;
  } = null;
  try {
    await client.query('begin');
    const { rows } = await client.query(
      `
      with updated as (
      update public.advertising_campaigns
      set payment_status = 'paid',
          status = case
            when ends_at <= now() then 'expired'
            when status in ('pending_payment', 'pending_review') then 'active'
            else status
          end,
          stripe_checkout_session_id = coalesce(nullif($2, ''), stripe_checkout_session_id),
          stripe_customer_id = coalesce(nullif($3, ''), stripe_customer_id),
          stripe_payment_intent_id = coalesce(nullif($4, ''), stripe_payment_intent_id),
          metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{lastStripeWebhookAt}', to_jsonb(now()::text), true),
          updated_at = now()
      where id = $1::uuid
      returning *
      )
      select
        updated.id,
        updated.sponsor_id,
        updated.price_cents,
        updated.currency,
        updated.metadata,
        coalesce(updated.metadata->>'campaignCode', 'AD-' || upper(substr(replace(updated.id::text, '-', ''), 1, 8))) as campaign_code,
        sponsor.company_name,
        sponsor.contact_email
      from updated
      join public.advertising_sponsors sponsor on sponsor.id = updated.sponsor_id
      `,
      [
        campaignId,
        String(session.id || ''),
        String(session.customer || ''),
        String(session.payment_intent || ''),
      ],
    );
    if (rows[0]?.sponsor_id) {
      await client.query(
        `
        update public.advertising_sponsors
        set status = case when status = 'rejected' then status else 'active' end,
            updated_at = now()
        where id = $1::uuid
        `,
        [rows[0].sponsor_id],
      );
      if (!String(rows[0].metadata?.paymentConfirmationEmailSentAt || '')) {
        confirmationEmail = {
          email: String(rows[0].contact_email || ''),
          companyName: String(rows[0].company_name || ''),
          campaignCode: String(rows[0].campaign_code || campaignCodeFromId(campaignId)),
          priceCents: Number(rows[0].price_cents || 0),
          currency: String(rows[0].currency || 'eur'),
        };
      }
    }
    await client.query('commit');
    if (confirmationEmail?.email) {
      sendPaymentConfirmationEmail({
        ...confirmationEmail,
        paidAt: new Date().toISOString(),
        panelUrl: `${siteUrl}/conta/publicidad`,
      })
        .then(async () => {
          const updateClient = await pool?.connect();
          try {
            await updateClient?.query(
              `
              update public.advertising_campaigns
              set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{paymentConfirmationEmailSentAt}', to_jsonb(now()::text), true),
                  updated_at = now()
              where id = $1::uuid
              `,
              [campaignId],
            );
          } finally {
            updateClient?.release();
          }
        })
        .catch((error) => console.error('advertising payment confirmation email error', error));
    }
    response.status(200).json({ success: true });
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    console.error('advertising stripe webhook error', error);
    response.status(500).json({ success: false, error: 'No se pudo procesar el pago.' });
  } finally {
    client.release();
  }
}
