import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';

function loadLocalEnv() {
  if (!fs.existsSync('env')) return;
  const lines = fs.readFileSync('env', 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^([A-Z0-9_]+)="?([^"]*)"?$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}

loadLocalEnv();

const supabaseUrl = process.env.VITE_PUBLIC_SUPABASE_URL;
const anonKey = process.env.VITE_PUBLIC_SUPABASE_ANON_KEY;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.env.EDITORIAL_EMAIL;
const displayName = process.env.EDITORIAL_DISPLAY_NAME || 'Admin AS Noticias';
const tempPassword = process.env.EDITORIAL_TEMP_PASSWORD || `AS Noticias-${crypto.randomUUID().slice(0, 8)}!`;

if (!supabaseUrl || !anonKey || !serviceRole || !email) {
  console.error('VITE_PUBLIC_SUPABASE_URL, VITE_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY e EDITORIAL_EMAIL são obrigatórios.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRole, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let userId = '';
const { data: created, error: createError } = await supabase.auth.admin.createUser({
  email,
  password: tempPassword,
  email_confirm: true,
  user_metadata: { display_name: displayName },
});

if (createError && !createError.message.toLowerCase().includes('already')) {
  console.error(createError);
  process.exit(1);
}

if (created?.user?.id) {
  userId = created.user.id;
} else {
  const { data: users, error: listError } = await supabase.auth.admin.listUsers();
  if (listError) {
    console.error(listError);
    process.exit(1);
  }
  const existing = users.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
  if (!existing) {
    console.error('Usuário não encontrado após tentativa de criação.');
    process.exit(1);
  }
  userId = existing.id;
}

const { error: profileError } = await supabase
  .from('editorial_profiles')
  .upsert({
    id: userId,
    email,
    display_name: displayName,
    role: 'admin',
    active: true,
  }, { onConflict: 'id' });

if (profileError) {
  console.error(profileError);
  process.exit(1);
}

const resetResponse = await fetch(`${supabaseUrl}/functions/v1/request-password-reset`, {
  method: 'POST',
  headers: {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ email, purpose: 'first_access' }),
});

if (!resetResponse.ok) {
  console.warn('Usuário criado, mas o email de primeiro acesso não foi enviado:', await resetResponse.text());
  console.log(`Senha temporária gerada: ${tempPassword}`);
} else {
  console.log(`Usuário editorial ativo para ${email}. Email de primeiro acesso enviado pelo template AS Noticias.`);
}
