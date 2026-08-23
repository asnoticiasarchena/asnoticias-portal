export function normalizeDatabaseUrlForPool(value: string) {
  if (!value || process.env.SUPABASE_FORCE_SESSION_POOLER === '1') return value;
  try {
    const url = new URL(value);
    if (/\.pooler\.supabase\.com$/i.test(url.hostname) && url.port === '5432') {
      url.port = '6543';
      return url.toString();
    }
  } catch {
    // Keep the original value if it is not URL-like.
  }
  return value;
}

export function pgPoolConfig(databaseUrl: string) {
  const normalized = normalizeDatabaseUrlForPool(databaseUrl);
  const ssl = normalized.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false };

  try {
    const url = new URL(normalized);
    return {
      host: url.hostname,
      port: Number(url.port || 5432),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.replace(/^\/+/, '')),
      ssl,
    };
  } catch {
    return {
      connectionString: normalized,
      ssl,
    };
  }
}
