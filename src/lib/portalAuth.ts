import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { BRAND } from '@/lib/brand';
import { mapFormiAppRoleToPortalRole } from '@/lib/formiAppSession';

export type PortalSocialProvider = 'google' | 'facebook';

interface FormiAuthBasics {
  displayName: string;
  email: string;
  username: string;
  avatarUrl: string | null;
}

interface FormiAppTrpcErrorPayload {
  error?: {
    message?: string;
    json?: {
      message?: string;
    };
  };
}

const formiAppTrpcUrl = String(
  (import.meta.env.VITE_FORMI_APP_TRPC_URL as string | undefined)
  || `${BRAND.appUrl.replace(/\/+$/, '')}/api/trpc`,
).replace(/\/+$/, '');

function currentPath() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}` || '/';
}

function currentAbsoluteUrl(next = currentPath()) {
  if (/^https?:\/\//i.test(next)) return next;
  return new URL(next || '/', window.location.origin).toString();
}

function unwrapFormiAppTrpcJson(payload: unknown): unknown {
  const first = Array.isArray(payload) ? payload[0] : payload;
  if (!first || typeof first !== 'object') return null;
  const record = first as Record<string, unknown>;
  const result = record.result && typeof record.result === 'object'
    ? record.result as Record<string, unknown>
    : null;
  const data = result?.data ?? record.data ?? result ?? record;
  if (!data || typeof data !== 'object') return null;
  const dataRecord = data as Record<string, unknown>;
  return 'json' in dataRecord ? dataRecord.json : dataRecord;
}

function formiAppErrorMessage(payload: unknown, fallback: string) {
  const first = Array.isArray(payload) ? payload[0] : payload;
  const record = first && typeof first === 'object' ? first as FormiAppTrpcErrorPayload : null;
  return record?.error?.json?.message || record?.error?.message || fallback;
}

function buildFormiAppQueryUrl(procedure: string, input: Record<string, unknown>) {
  const url = new URL(`${formiAppTrpcUrl}/${procedure}`);
  url.searchParams.set('batch', '1');
  url.searchParams.set('input', JSON.stringify({ 0: { json: input } }));
  return url.toString();
}

async function callFormiAppMutation<T>(procedure: string, input: Record<string, unknown>, fallback: string): Promise<T> {
  const response = await fetch(`${formiAppTrpcUrl}/${procedure}?batch=1`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ 0: { json: input } }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(formiAppErrorMessage(payload, fallback));
  return unwrapFormiAppTrpcJson(payload) as T;
}

async function getFormiAppSocialAuthUrl(provider: PortalSocialProvider, redirectTo: string) {
  const procedure = provider === 'google' ? 'socialAuth.getGoogleAuthUrl' : 'socialAuth.getFacebookAuthUrl';
  const response = await fetch(buildFormiAppQueryUrl(procedure, {
    origin: BRAND.appUrl,
    webRedirectURL: redirectTo,
  }), {
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(formiAppErrorMessage(payload, 'Não foi possível iniciar o login social.'));
  const data = unwrapFormiAppTrpcJson(payload) as { url?: string } | null;
  if (!data?.url) throw new Error('Não foi possível iniciar o login social.');
  return data.url;
}

export async function signInWithFormiAppEmail(email: string, password: string) {
  return callFormiAppMutation<{ success: boolean; user?: unknown }>('emailAuth.login', {
    email,
    password,
  }, 'Email ou senha inválidos.');
}

export async function createFormiPortalReaderWithEmail(input: {
  name: string;
  email: string;
  password: string;
  phone?: string;
  country?: string;
}) {
  return callFormiAppMutation<{ success: boolean; user?: unknown }>('emailAuth.registerPortalReader', {
    ...input,
    preferredLanguage: 'es-ES',
  }, 'Não foi possível criar a conta agora.');
}

export async function completeFormiAppGoogleOneTap(credential: string, next?: string) {
  return callFormiAppMutation<{ success: boolean; user?: unknown }>('socialAuth.googleOneTap', {
    credential,
    webRedirectURL: currentAbsoluteUrl(next),
  }, 'Não foi possível entrar com Google agora.');
}

export async function ensurePortalSupabaseSessionFromFormiApp(options: { force?: boolean } = {}) {
  if (!options.force) {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user) return data.session.user;
  }

  try {
    const data = await callFormiAppMutation<{
      success: boolean;
      user?: {
        role?: string | null;
      };
      session?: {
        access_token?: string;
        refresh_token?: string;
      };
    }>('auth.issueSupabaseSession', {}, 'Não foi possível sincronizar a sessão do portal.');

    const accessToken = data.session?.access_token;
    const refreshToken = data.session?.refresh_token;
    if (!accessToken || !refreshToken) return null;

    const { data: sessionData, error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error || !sessionData.user) return null;

    const portalRole = mapFormiAppRoleToPortalRole(
      data.user?.role
      || sessionData.user.app_metadata?.formi_role
      || sessionData.user.app_metadata?.portal_role
      || sessionData.user.user_metadata?.formi_role
      || sessionData.user.user_metadata?.role,
    );

    if (portalRole && portalRole !== 'reader') {
      await syncFormiAccountProfile(sessionData.user);
    } else {
      await ensureFormiReaderAccount(sessionData.user);
    }

    return sessionData.user;
  } catch {
    return null;
  }
}

export async function startPortalSocialSignIn(provider: PortalSocialProvider, next?: string) {
  const redirectTo = currentAbsoluteUrl(next);
  try {
    const appAuthUrl = await getFormiAppSocialAuthUrl(provider, redirectTo);
    window.location.href = appAuthUrl;
    return;
  } catch {
    window.location.href = `${BRAND.appUrl.replace(/\/+$/, '')}/login?redirect=${encodeURIComponent(redirectTo)}`;
    return;
  }
}

function metadataValue(metadata: User['user_metadata'], keys: string[]) {
  for (const key of keys) {
    const value = metadata?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function normalizeUsername(value: string) {
  const normalized = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return normalized || 'leitor-formi';
}

export function getAuthProfileBasics(user: User): FormiAuthBasics {
  const email = String(user.email || metadataValue(user.user_metadata, ['email']) || '').trim().toLowerCase();
  const displayName = String(
    metadataValue(user.user_metadata, ['display_name', 'full_name', 'name', 'given_name', 'preferred_username', 'user_name', 'username'])
    || email.split('@')[0]
    || 'Lector AS Noticias',
  ).trim();
  const avatarUrl = String(
    metadataValue(user.user_metadata, ['avatar_url', 'picture', 'photo_url', 'photoURL', 'profile_image_url', 'image'])
    || '',
  ) || null;
  const username = normalizeUsername(
    metadataValue(user.user_metadata, ['preferred_username', 'user_name', 'username'])
    || displayName
    || email.split('@')[0]
    || user.id,
  );

  return { displayName, email, username, avatarUrl };
}

export async function ensureFormiReaderAccount(user: User) {
  const { displayName, email, username, avatarUrl } = getAuthProfileBasics(user);

  const { error } = await supabase.functions.invoke('update-formi-account-profile', {
    body: {
      source: 'auth_sync',
      display_name: displayName,
      name: displayName,
      email,
      username,
      avatar_url: avatarUrl,
    },
  });

  if (error) {
    await supabase.from('reader_profiles').upsert({
      id: user.id,
      email,
      display_name: displayName,
      avatar_url: avatarUrl,
    }, { onConflict: 'id' });
  }
}

async function syncFormiAccountProfile(user: User) {
  const { displayName, email, username, avatarUrl } = getAuthProfileBasics(user);

  await supabase.functions.invoke('update-formi-account-profile', {
    body: {
      source: 'auth_sync',
      display_name: displayName,
      name: displayName,
      email,
      username,
      avatar_url: avatarUrl,
    },
  }).catch(() => null);
}

let cachedGoogleClientId: string | null | undefined;

export async function getGoogleClientId() {
  if (cachedGoogleClientId !== undefined) return cachedGoogleClientId;

  const fromEnv = String(
    import.meta.env.VITE_GOOGLE_CLIENT_ID
    || import.meta.env.VITE_PUBLIC_GOOGLE_CLIENT_ID
    || '',
  ).trim();
  if (fromEnv) {
    cachedGoogleClientId = fromEnv;
    return cachedGoogleClientId;
  }

  try {
    const url = new URL(`${formiAppTrpcUrl}/socialAuth.getPublicConfig`);
    url.searchParams.set('batch', '1');
    url.searchParams.set('input', JSON.stringify({ 0: { json: null } }));
    const response = await fetch(url.toString(), {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null);
    const data = response.ok ? unwrapFormiAppTrpcJson(payload) as { googleClientId?: string } | null : null;
    cachedGoogleClientId = String(data?.googleClientId || '').trim() || null;
  } catch {
    cachedGoogleClientId = null;
  }

  return cachedGoogleClientId;
}
