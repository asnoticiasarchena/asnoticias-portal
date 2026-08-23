import { createClient } from '@supabase/supabase-js';

const FALLBACK_SUPABASE_URL = 'https://edakwmhqsmsantjulhkd.supabase.co';
const rawSupabaseUrl = import.meta.env.VITE_PUBLIC_SUPABASE_URL as string | undefined;
const rawSupabaseAnonKey = import.meta.env.VITE_PUBLIC_SUPABASE_ANON_KEY as string | undefined;
const localFunctionsUrl = import.meta.env.VITE_PUBLIC_SUPABASE_FUNCTIONS_URL as string | undefined;

function isValidHttpUrl(value: string | undefined) {
  if (!value || value === '[SENSITIVE]') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const supabaseUrl = isValidHttpUrl(rawSupabaseUrl) ? rawSupabaseUrl : FALLBACK_SUPABASE_URL;
const supabaseAnonKey = rawSupabaseAnonKey && rawSupabaseAnonKey !== '[SENSITIVE]' ? rawSupabaseAnonKey : '';

function buildFetchWithLocalFunctions() {
  if (!localFunctionsUrl) return undefined;
  const remoteFunctionsBase = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/`;
  const localFunctionsBase = `${localFunctionsUrl.replace(/\/$/, '')}/`;

  return (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const rawUrl = typeof input === 'string' || input instanceof URL
      ? String(input)
      : input.url;
    if (!rawUrl.startsWith(remoteFunctionsBase)) return fetch(input, init);

    const localUrl = `${localFunctionsBase}${rawUrl.slice(remoteFunctionsBase.length)}`;
    if (typeof input === 'string' || input instanceof URL) return fetch(localUrl, init);
    return fetch(new Request(localUrl, input), init);
  };
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    storage: localStorage,
    detectSessionInUrl: true,
    lock: async (_name, _acquireTimeout, fn) => await fn(),
  },
  global: {
    fetch: buildFetchWithLocalFunctions(),
  },
});
