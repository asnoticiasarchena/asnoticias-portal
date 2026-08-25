import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { buildPortalUrl } from '@/lib/brand';

export type PortalSocialProvider = 'google' | 'facebook';

interface FormiAuthBasics {
  displayName: string;
  email: string;
  username: string;
  avatarUrl: string | null;
}

function currentPath() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}` || '/';
}

function currentAbsoluteUrl(next = currentPath()) {
  if (/^https?:\/\//i.test(next)) return next;
  return new URL(next || '/', window.location.origin).toString();
}

export async function signInWithFormiAppEmail(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw new Error('Email o contraseña no válidos.');
  return { success: true, user: data.user };
}

export async function createFormiPortalReaderWithEmail(input: {
  name: string;
  email: string;
  password: string;
  phone?: string;
  country?: string;
}) {
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: buildPortalUrl('/auth/callback'),
      data: {
        display_name: input.name,
        name: input.name,
        phone: input.phone,
        country: input.country,
        portal_role: 'reader',
      },
    },
  });
  if (error) throw new Error(error.message || 'No se pudo crear la cuenta ahora.');
  if (data.user) await ensureFormiReaderAccount(data.user);
  return { success: true, user: data.user };
}

export async function completeFormiAppGoogleOneTap(credential: string, next?: string) {
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: credential,
  });
  if (error) throw new Error('No se pudo entrar con Google ahora.');
  if (data.user) await ensureFormiReaderAccount(data.user);
  if (next) window.location.href = currentAbsoluteUrl(next);
  return { success: true, user: data.user };
}

export async function ensurePortalSupabaseSessionFromFormiApp(options: { force?: boolean } = {}) {
  const { data } = await supabase.auth.getSession();
  if (options.force && data.session?.user) await ensureFormiReaderAccount(data.session.user);
  return data.session?.user || null;
}

export async function startPortalSocialSignIn(provider: PortalSocialProvider, next?: string) {
  const redirectTo = currentAbsoluteUrl(next || '/auth/callback');
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo },
  });
  if (error) throw error;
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
  return normalized || 'leitor-asnoticias';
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

function withTimeout<T>(promise: Promise<T>, ms: number, label: string) {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      window.setTimeout(() => reject(new Error(label)), ms);
    }),
  ]);
}

export async function ensureFormiReaderAccount(user: User) {
  const { displayName, email, username, avatarUrl } = getAuthProfileBasics(user);

  let error: unknown = null;
  try {
    const result = await withTimeout(
      supabase.functions.invoke('update-formi-account-profile', {
        body: {
          source: 'auth_sync',
          display_name: displayName,
          name: displayName,
          email,
          username,
          avatar_url: avatarUrl,
        },
      }),
      3500,
      'profile_sync_timeout',
    );
    error = result.error;
  } catch (syncError) {
    error = syncError;
  }

  if (error) {
    await withTimeout(
      Promise.resolve(
        supabase.from('reader_profiles').upsert({
          id: user.id,
          email,
          display_name: displayName,
          avatar_url: avatarUrl,
        }, { onConflict: 'id' }),
      ),
      2500,
      'reader_profile_fallback_timeout',
    ).catch(() => null);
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
    cachedGoogleClientId = null;
  } catch {
    cachedGoogleClientId = null;
  }

  return cachedGoogleClientId;
}
