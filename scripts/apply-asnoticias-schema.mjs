import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;
const ROOT = process.cwd();

function readEnvFile(file) {
  const values = {};
  try {
    const raw = fs.readFile(file, 'utf8');
    return raw.then((text) => {
      for (const line of text.split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
        if (match) values[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, '');
      }
      return values;
    });
  } catch {
    return values;
  }
}

function normalizeSql(sql) {
  return sql
    .replace(/portal\.oformi\.com\.br/g, 'asnoticias.es')
    .replace(/Portal Formi/g, 'AS Noticias')
    .replace(/Redação Formi/g, 'Redacción AS Noticias')
    .replace(/Formi/g, 'AS Noticias')
    .replace(/asnoticias_portal/g, 'asnoticias_portal')
    .replace(/portal-formi/g, 'asnoticias')
    .replace(/dispatch-asnoticias-portal-editorial/g, 'dispatch-asnoticias-editorial')
    .replace(/formiagenciacriativa\/asnoticias-portal/g, 'asnoticiasarchena/asnoticias-portal')
    .replace(/asnoticias_portal_github_dispatch_token/g, 'asnoticias_github_dispatch_token')
    .replace(/https:\/\/api\.github\.com\/repos\/formiagenciacriativa\/asnoticias-portal\/actions\/workflows\/asnoticias-portal-editorial-half-hourly\.yml\/dispatches/g, 'https://api.github.com/repos/asnoticiasarchena/asnoticias-portal/actions/workflows/asnoticias-editorial-hourly.yml/dispatches');
}

function shouldSkip(fileName, sql) {
  if (/queue_portal_social|pause_portal_social|social_publications/i.test(fileName)) return true;
  if (/cron\.schedule|cron\.unschedule|vault\.decrypted_secrets|net\.http_post/i.test(sql)) return true;
  return false;
}

const env = {
  ...process.env,
  ...(await readEnvFile(path.join(ROOT, '.env.local'))),
};

const databaseUrl = env.DATABASE_URL || env.SUPABASE_DATABASE_URL || env.SUPABASE_DB_URL;
if (!databaseUrl) throw new Error('DATABASE_URL/SUPABASE_DATABASE_URL ausente.');

const pool = new Pool({
  connectionString: databaseUrl,
  ssl: databaseUrl.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
  max: 1,
  connectionTimeoutMillis: 20000,
  idleTimeoutMillis: 5000,
  allowExitOnIdle: true,
});

const migrationsDir = path.join(ROOT, 'supabase', 'migrations');
const files = (await fs.readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();

try {
  await pool.query('create table if not exists public.asnoticias_schema_migrations (name text primary key, applied_at timestamptz not null default now())');

  for (const file of files) {
    const raw = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    if (shouldSkip(file, raw)) {
      console.log(`skip ${file}`);
      continue;
    }

    const already = await pool.query('select 1 from public.asnoticias_schema_migrations where name = $1', [file]);
    if (already.rowCount) {
      console.log(`done ${file}`);
      continue;
    }

    console.log(`apply ${file}`);
    await pool.query('begin');
    try {
      await pool.query(normalizeSql(raw));
      await pool.query('insert into public.asnoticias_schema_migrations (name) values ($1)', [file]);
      await pool.query('commit');
    } catch (error) {
      await pool.query('rollback');
      throw new Error(`${file}: ${error.message}`);
    }
  }
} finally {
  await pool.end();
}
