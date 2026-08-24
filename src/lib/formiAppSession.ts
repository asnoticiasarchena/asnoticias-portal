import { BRAND } from '@/lib/brand';

export type FormiPortalRole = 'admin' | 'partner' | 'editor' | 'reader';

export interface FormiAppSessionUser extends Record<string, unknown> {
  uid?: string;
  email?: string;
  name?: string;
  username?: string;
  role?: string;
  avatarUrl?: string | null;
  profession?: string | null;
  bio?: string | null;
  websiteUrl?: string | null;
  linkedinUrl?: string | null;
  instagramUrl?: string | null;
  xUrl?: string | null;
  youtubeUrl?: string | null;
  publicEmail?: string | null;
}

const formiAppTrpcUrl = String(
  (import.meta.env.VITE_FORMI_APP_TRPC_URL as string | undefined)
  || `${BRAND.appUrl.replace(/\/+$/, '')}/api/trpc`,
).replace(/\/+$/, '');
const FORMI_APP_SESSION_TIMEOUT_MS = 2500;

function normalizeRoleValue(value: unknown) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');
}

export function mapFormiAppRoleToPortalRole(value: unknown): FormiPortalRole | null {
  const role = normalizeRoleValue(value);

  if (!role) return null;
  if (role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin') return 'admin';
  if (
    role === 'creative_partner'
    || role === 'parceiro_criativo'
    || role === 'parceiro'
    || role === 'partner'
    || role === 'partner_editorial'
    || role === 'parceiro_editorial'
  ) return 'partner';
  if (
    role === 'editor'
    || role === 'editorial_editor'
    || role === 'redactor'
    || role === 'redator'
    || role === 'periodista'
    || role === 'jornalista'
    || role === 'guest_editor'
    || role === 'editor_convidado'
  ) return 'editor';
  if (
    role === 'collaborator'
    || role === 'creative_director'
    || role === 'reader'
    || role === 'user'
    || role === 'cliente'
    || role === 'client'
    || role === 'ondemand'
    || role === 'on_demand'
    || role === 'on_demand_user'
    || role === 'customer'
    || role === 'consumer'
    || role === 'investor'
  ) {
    return 'reader';
  }

  return null;
}

function buildTrpcUrl(procedure: 'account.getProfile' | 'auth.me') {
  const url = new URL(`${formiAppTrpcUrl}/${procedure}`);
  url.searchParams.set('batch', '1');
  url.searchParams.set('input', JSON.stringify({ 0: { json: null, meta: { values: ['undefined'] } } }));
  return url.toString();
}

function unwrapTrpcJson(payload: unknown): unknown {
  const first = Array.isArray(payload) ? payload[0] : payload;
  if (!first || typeof first !== 'object') return null;

  const record = first as Record<string, unknown>;
  const result = record.result && typeof record.result === 'object'
    ? record.result as Record<string, unknown>
    : null;
  const data = result?.data ?? record.data ?? result ?? record;

  if (!data || typeof data !== 'object') return null;
  const dataRecord = data as Record<string, unknown>;
  if ('json' in dataRecord) return dataRecord.json;
  return dataRecord;
}

function normalizeSessionUser(value: unknown): FormiAppSessionUser | null {
  if (!value || typeof value !== 'object') return null;
  const payload = value as Record<string, unknown>;
  const record = (
    payload.user && typeof payload.user === 'object'
      ? payload.user
      : payload.profile && typeof payload.profile === 'object'
        ? payload.profile
        : payload
  ) as FormiAppSessionUser;
  if (!record.uid && !record.email && !record.role) return null;
  if (!mapFormiAppRoleToPortalRole(record.role)) return null;
  return record;
}

export async function fetchFormiAppSessionUser(): Promise<FormiAppSessionUser | null> {
  if (typeof window === 'undefined') return null;

  for (const procedure of ['account.getProfile', 'auth.me'] as const) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), FORMI_APP_SESSION_TIMEOUT_MS);

    try {
      const response = await fetch(buildTrpcUrl(procedure), {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        continue;
      }
      const payload = await response.json();
      const sessionUser = normalizeSessionUser(unwrapTrpcJson(payload));
      if (sessionUser) return sessionUser;
    } catch {
      // Local preview can be blocked by production CORS until the app deploy catches up.
    } finally {
      window.clearTimeout(timeout);
    }
  }

  return null;
}
