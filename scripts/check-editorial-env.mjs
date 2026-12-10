function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

const missing = [
  ['ANTHROPIC_API_KEY'],
  ['DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL', 'SUPABASE_ACCESS_TOKEN'],
  ['SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL'],
  ['SUPABASE_SERVICE_ROLE_KEY'],
  ['PEXELS_API_KEY', 'PEXELS_KEY'],
].filter((names) => !readEnv(...names)).map((names) => names.join(' ou '));

if (missing.length) {
  console.error(`Configuracao ausente no GitHub Actions: ${missing.join(', ')}`);
  process.exit(1);
}

console.log('Configuracao obrigatoria encontrada.');
