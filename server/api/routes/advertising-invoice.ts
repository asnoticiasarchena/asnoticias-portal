import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../_database.js';
import { readEnv } from '../_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const stripeKey = readEnv('ASNOTICIAS_STRIPE_SECRET_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_RESTRICTED_KEY');

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 10000,
      allowExitOnIdle: true,
    })
  : null;

type CurrentUser = {
  authUserId: string;
  email: string;
  role: string;
};

function single(value: unknown, limit = 1000) {
  return String(Array.isArray(value) ? value[0] : value || '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function bearerToken(request) {
  const header = single(request.headers?.authorization || request.headers?.Authorization, 3000);
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

function isAdminRole(role: string) {
  return ['admin', 'administrator', 'owner', 'super_admin'].includes(String(role || '').toLowerCase());
}

function isComplimentaryCampaign(metadata: unknown) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false;
  const value = (metadata as Record<string, unknown>).complimentary;
  return value === true || value === 'true' || value === 1 || value === '1';
}

function firstAdminRole(...roles: unknown[]) {
  return roles.map((role) => String(role || '').toLowerCase()).find(isAdminRole) || '';
}

async function currentUserRole(request): Promise<CurrentUser | null> {
  const token = bearerToken(request);
  if (!token || !supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) return null;
  if (token === supabaseServiceRoleKey) {
    return { role: 'admin', authUserId: 'service-role', email: 'service-role' };
  }
  const authClient = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const service = createClient(supabaseUrl, supabaseServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return null;
  const authEmail = String(authData.user.email || '').toLowerCase();
  const { data: user } = await service
    .from('users')
    .select('email,role,supabase_auth_id')
    .or(`supabase_auth_id.eq.${authData.user.id},email.eq.${authEmail}`)
    .maybeSingle();
  const { data: editorialProfile } = await service
    .from('editorial_profiles')
    .select('email,role,active')
    .or(`id.eq.${authData.user.id},email.eq.${authEmail}`)
    .maybeSingle();
  const metadataRole = authData.user.app_metadata?.portal_role
    || authData.user.user_metadata?.portal_role;
  const role = firstAdminRole(
    user?.role,
    editorialProfile?.active === false ? '' : editorialProfile?.role,
    metadataRole,
  ) || String(user?.role || editorialProfile?.role || metadataRole || 'user');
  return {
    authUserId: authData.user.id,
    email: String(user?.email || editorialProfile?.email || authEmail || ''),
    role,
  };
}

function json(response, status: number, body: Record<string, unknown>) {
  response.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, max-age=0');
  response.json(body);
}

async function stripeGet(path: string) {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    headers: { Authorization: `Bearer ${stripeKey}` },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error?.message || `Stripe ${response.status}`);
  }
  return payload;
}

async function resolveInvoiceUrl(row: Record<string, unknown>) {
  const sessionId = single(row.stripe_checkout_session_id, 200);
  const paymentIntentId = single(row.stripe_payment_intent_id, 200);

  if (sessionId) {
    const session = await stripeGet(`checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=invoice`);
    const invoice = session?.invoice;
    if (invoice && typeof invoice === 'object') {
      return String(invoice.hosted_invoice_url || invoice.invoice_pdf || '');
    }
    if (typeof invoice === 'string' && invoice) {
      const invoiceData = await stripeGet(`invoices/${encodeURIComponent(invoice)}`);
      return String(invoiceData.hosted_invoice_url || invoiceData.invoice_pdf || '');
    }
  }

  if (paymentIntentId) {
    const paymentIntent = await stripeGet(`payment_intents/${encodeURIComponent(paymentIntentId)}?expand[]=latest_charge`);
    const latestCharge = paymentIntent?.latest_charge;
    if (latestCharge && typeof latestCharge === 'object') {
      return String(latestCharge.receipt_url || '');
    }
  }

  return '';
}

export default async function handler(request, response) {
  if (!pool) {
    json(response, 503, { success: false, error: 'Base de datos no configurada.' });
    return;
  }
  if (!stripeKey) {
    json(response, 503, { success: false, error: 'Stripe no está configurado.' });
    return;
  }
  if (request.method !== 'GET') {
    json(response, 405, { success: false, error: 'Método no permitido.' });
    return;
  }

  const user = await currentUserRole(request);
  if (!user) {
    json(response, 401, { success: false, error: 'Inicia sesión para ver la factura.' });
    return;
  }

  const campaignId = single(request.query?.campaignId || request.query?.campaign_id || request.query?.id, 80);
  if (!campaignId) {
    json(response, 400, { success: false, error: 'Campaña no informada.' });
    return;
  }

  const client = await pool.connect();
  try {
    const admin = isAdminRole(user.role);
    const { rows } = await client.query(
      `
      select
        campaign.id,
        campaign.payment_status,
        campaign.stripe_checkout_session_id,
        campaign.stripe_payment_intent_id,
        campaign.metadata,
        sponsor.owner_user_id
      from public.advertising_campaigns campaign
      join public.advertising_sponsors sponsor on sponsor.id = campaign.sponsor_id
      where campaign.id = $1::uuid
        and ($2::boolean or sponsor.owner_user_id = $3::uuid)
      limit 1
      `,
      [campaignId, admin, user.authUserId],
    );
    const campaign = rows[0];
    if (!campaign) {
      json(response, 404, { success: false, error: 'Campaña no encontrada.' });
      return;
    }
    if (isComplimentaryCampaign(campaign.metadata)) {
      json(response, 409, { success: false, error: 'Las campañas de cortesía no generan factura.' });
      return;
    }
    if (!['paid', 'manual'].includes(String(campaign.payment_status))) {
      json(response, 409, { success: false, error: 'La factura estará disponible cuando el pago esté confirmado.' });
      return;
    }
    const invoiceUrl = await resolveInvoiceUrl(campaign);
    if (!invoiceUrl) {
      json(response, 404, { success: false, error: 'Factura no disponible para esta campaña.' });
      return;
    }
    json(response, 200, { success: true, invoiceUrl });
  } catch (error) {
    console.error('advertising invoice error', error);
    json(response, 500, { success: false, error: error instanceof Error ? error.message : 'No se pudo abrir la factura.' });
  } finally {
    client.release();
  }
}
