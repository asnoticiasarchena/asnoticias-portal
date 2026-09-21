import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');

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
  isServiceRole?: boolean;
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

function firstAdminRole(...roles: unknown[]) {
  return roles.map((role) => String(role || '').toLowerCase()).find(isAdminRole) || '';
}

async function currentUserRole(request): Promise<CurrentUser | null> {
  const token = bearerToken(request);
  if (!token || !supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) return null;
  if (token === supabaseServiceRoleKey) {
    return { role: 'admin', authUserId: 'service-role', email: 'service-role', isServiceRole: true };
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

function formatDate(value: unknown) {
  const date = new Date(String(value || ''));
  if (Number.isNaN(date.getTime())) return 'Sin fecha';
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid' }).format(date);
}

function formatCurrency(cents: unknown, currency = 'eur') {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: String(currency || 'eur').toUpperCase() }).format((Number(cents) || 0) / 100);
}

function displayContractVersion(value: unknown) {
  const raw = single(value, 120);
  if (/^asnoticias-publicidad-v\d+$/i.test(raw)) {
    return 'Condiciones publicitarias AS Noticias - septiembre 2026';
  }
  return raw || 'Condiciones publicitarias AS Noticias';
}

function pdfSafe(value: unknown) {
  return String(value || '')
    .replace(/\r/g, '')
    .replace(/\t/g, ' ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/€/g, 'EUR')
    .replace(/[^\u0009\u000a\u000d\u0020-\u00ff]/g, '?');
}

function escapePdfText(value: string) {
  return pdfSafe(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(value: string, max = 92) {
  const words = pdfSafe(value).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > max && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function buildPdf(lines: string[]) {
  const pageChunks: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    const wrapped = wrapLine(line);
    for (const item of wrapped) {
      if (current.length >= 48) {
        pageChunks.push(current);
        current = [];
      }
      current.push(item);
    }
    if (!line.trim()) current.push('');
  }
  if (current.length) pageChunks.push(current);

  const objects: Buffer[] = [];
  const addObject = (content: string | Buffer) => {
    objects.push(Buffer.isBuffer(content) ? content : Buffer.from(content, 'latin1'));
    return objects.length;
  };

  addObject('<< /Type /Catalog /Pages 2 0 R >>');
  addObject('');
  addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  const pageIds: number[] = [];
  for (const chunk of pageChunks) {
    const commands = ['BT', '/F1 11 Tf', '1 0 0 1 50 800 Tm', '14 TL'];
    chunk.forEach((line, index) => {
      if (index > 0) commands.push('T*');
      commands.push(`(${escapePdfText(line)}) Tj`);
    });
    commands.push('ET');
    const content = Buffer.from(commands.join('\n'), 'latin1');
    const contentId = addObject(Buffer.concat([
      Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'latin1'),
      content,
      Buffer.from('\nendstream', 'latin1'),
    ]));
    const pageId = addObject(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }

  objects[1] = Buffer.from(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`, 'latin1');

  const header = Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary');
  const parts: Buffer[] = [header];
  const offsets = [0];
  let offset = header.length;
  objects.forEach((object, index) => {
    offsets.push(offset);
    const prefix = Buffer.from(`${index + 1} 0 obj\n`, 'latin1');
    const suffix = Buffer.from('\nendobj\n', 'latin1');
    parts.push(prefix, object, suffix);
    offset += prefix.length + object.length + suffix.length;
  });
  const xrefOffset = offset;
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.slice(1).map((item) => `${String(item).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref',
    String(xrefOffset),
    '%%EOF',
  ].join('\n');
  parts.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(parts);
}

function fileSlug(value: unknown) {
  return String(value || 'contrato')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'contrato';
}

export default async function handler(request, response) {
  if (!pool) {
    json(response, 503, { success: false, error: 'Base de datos no configurada.' });
    return;
  }
  if (request.method !== 'GET') {
    json(response, 405, { success: false, error: 'Método no permitido.' });
    return;
  }

  const user = await currentUserRole(request);
  if (!user) {
    json(response, 401, { success: false, error: 'Inicia sesión para descargar el contrato.' });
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
        contract.*,
        campaign.name as campaign_name,
        campaign.status as campaign_status,
        campaign.payment_status,
        campaign.starts_at,
        campaign.ends_at,
        campaign.categories,
        campaign.territories,
        campaign.metadata as campaign_metadata,
        sponsor.company_name,
        sponsor.tagline,
        sponsor.target_url,
        sponsor.contact_name,
        sponsor.contact_email,
        sponsor.owner_user_id
      from public.advertising_contract_acceptances contract
      join public.advertising_campaigns campaign on campaign.id = contract.campaign_id
      join public.advertising_sponsors sponsor on sponsor.id = contract.sponsor_id
      where contract.campaign_id = $1::uuid
        and ($2::boolean or contract.owner_user_id = $3::uuid or sponsor.owner_user_id = $3::uuid)
      order by contract.accepted_at desc
      limit 1
      `,
      [campaignId, admin, user.authUserId],
    );
    const contract = rows[0];
    if (!contract) {
      json(response, 404, { success: false, error: 'Contrato no encontrado.' });
      return;
    }

    const lines = [
      'AS Noticias',
      'Contrato publicitario firmado electronicamente',
      '',
      `Campaña: ${contract.campaign_name || campaignId}`,
      `Marca: ${contract.company_name}`,
      `Razón social / titular: ${contract.legal_name}`,
      `Nombre comercial: ${contract.trade_name || contract.company_name}`,
      `ID fiscal: ${contract.tax_id}`,
      `Email: ${contract.email}`,
      `Teléfono: ${contract.phone || 'No informado'}`,
      `Dirección fiscal: ${[contract.billing_address, contract.postal_code, contract.city, contract.province, contract.country].filter(Boolean).join(', ')}`,
      '',
      `Periodo contratado: ${formatDate(contract.starts_at)} - ${formatDate(contract.ends_at)}`,
      `Importe registrado: ${formatCurrency(contract.price_cents, contract.currency)}`,
      `Categorías: ${(contract.categories || []).join(', ') || 'No aplica'}`,
      `Territorios: ${(contract.territories || []).join(', ') || 'No aplica'}`,
      '',
      'Firma electrónica',
      `Aceptado el: ${formatDate(contract.accepted_at)}`,
      `Edición contractual: ${displayContractVersion(contract.contract_version)}`,
      `Hash SHA-256 del texto aceptado: ${contract.contract_hash}`,
      `IP registrada: ${contract.accepted_ip || 'No disponible'}`,
      `Navegador registrado: ${contract.accepted_user_agent || 'No disponible'}`,
      `Idioma: ${contract.locale || 'No disponible'}`,
      '',
      'Texto del contrato aceptado',
      '',
      ...String(contract.contract_text || '').split(/\r?\n/),
    ];

    const pdf = buildPdf(lines);
    const filename = `contrato-asnoticias-${fileSlug(contract.company_name)}.pdf`;
    response.status(200);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    response.setHeader('Cache-Control', 'private, no-store, max-age=0');
    response.setHeader('Content-Length', String(pdf.length));
    response.end(pdf);
  } catch (error) {
    console.error('advertising contract pdf error', error);
    json(response, 500, { success: false, error: error instanceof Error ? error.message : 'No se pudo descargar el contrato.' });
  } finally {
    client.release();
  }
}
