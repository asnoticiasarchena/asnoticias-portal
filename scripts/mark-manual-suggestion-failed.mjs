import pg from 'pg';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

function normalizeDatabaseUrlForPool(value) {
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

const suggestionId = readEnv('MANUAL_SUGGESTION_ID', 'EDITORIAL_SUGGESTION_ID', 'SUGGESTION_ID');
const reason = readEnv('GENERATION_FAILURE_REASON') || process.argv.slice(2).join(' ') || 'generation_failed';
const DATABASE_URL = normalizeDatabaseUrlForPool(readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL'));

if (!suggestionId) {
  console.log('Nenhuma pauta manual informada para marcar como falha.');
  process.exit(0);
}

if (!DATABASE_URL) {
  throw new Error('DATABASE_URL ausente para atualizar pauta manual.');
}

const { Pool } = pg;
const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 1,
});

try {
  const failure = String(reason || 'generation_failed').slice(0, 500);
  const retryableQuotaFailure = failure === 'ai_quota_exhausted' || failure === 'openai_quota_exhausted';
  const { rowCount } = await pool.query(
    `
    update public.editorial_suggestions
    set generation_status = 'failed',
        generation_finished_at = now(),
        generation_error = $2,
        reason = concat(
          coalesce(reason, ''),
          case when coalesce(reason, '') = '' then '' else E'\n' end,
          $3::text
        ),
        updated_at = now()
    where id = $1
      and generated_post_id is null
      and status = 'new'
      and coalesce(generation_status, 'idle') in ('idle', 'running')
    `,
    [
      suggestionId,
      failure,
      retryableQuotaFailure
        ? 'Generación detenida temporalmente por falta de saldo en OpenAI; se reintentará automáticamente cuando la API vuelva a estar disponible.'
        : `Generación detenida automáticamente: ${failure}.`,
    ],
  );

  console.log(rowCount
    ? `Pauta manual ${suggestionId} marcada como failed (${failure}).`
    : `Pauta manual ${suggestionId} no estaba en estado running pendiente.`);
} finally {
  await pool.end();
}
