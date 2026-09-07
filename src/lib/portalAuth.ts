import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

interface FormiAuthBasics {
  displayName: string;
  email: string;
  username: string;
  avatarUrl: string | null;
}

export async function signInWithFormiAppEmail(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw new Error('Email o contraseña no válidos.');
  return { success: true, user: data.user };
}

async function getFunctionErrorMessage(error: unknown, fallback: string) {
  const candidate = error as { message?: string; context?: unknown } | null;
  const context = candidate?.context;
  if (typeof Response !== 'undefined' && context instanceof Response) {
    try {
      const payload = await context.clone().json();
      if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error.trim();
      if (typeof payload?.message === 'string' && payload.message.trim()) return payload.message.trim();
    } catch {
      // Fall back to the SDK message below.
    }
  }
  return candidate?.message || fallback;
}

export async function createFormiPortalReaderWithEmail(input: {
  name: string;
  email: string;
  password: string;
  phoneCountryCode?: string;
  phoneCountryName?: string;
  phoneCountryIso?: string;
  phoneNumber?: string;
  phoneAreaCode?: string;
}) {
  const { data, error } = await supabase.functions.invoke('create-reader-account', {
    body: {
      name: input.name,
      email: input.email,
      password: input.password,
      phone_country_code: input.phoneCountryCode,
      phone_country_name: input.phoneCountryName,
      phone_country_iso: input.phoneCountryIso,
      phone_number: input.phoneNumber,
      phone_area_code: input.phoneAreaCode,
    },
  });
  if (error) throw new Error(await getFunctionErrorMessage(error, 'No se pudo crear la cuenta ahora.'));
  if (data?.success === false) throw new Error(data.error || 'No se pudo crear la cuenta ahora.');
  return { success: true };
}

export async function ensurePortalSupabaseSessionFromFormiApp(options: { force?: boolean } = {}) {
  const { data } = await supabase.auth.getSession();
  if (options.force && data.session?.user) await ensureFormiReaderAccount(data.session.user);
  return data.session?.user || null;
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
