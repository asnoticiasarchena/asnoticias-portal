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

const apiKey = process.env.SENDGRID_API_KEY;
if (!apiKey) {
  console.error('SENDGRID_API_KEY ausente.');
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${apiKey}`,
  'Content-Type': 'application/json',
};

async function sendgrid(path, options = {}) {
  const response = await fetch(`https://api.sendgrid.com${path}`, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`${response.status} ${path}: ${text}`);
  return body;
}

async function ensureGroup(name, description) {
  const existing = await sendgrid('/v3/asm/groups');
  const match = existing.find((group) => group.name === name);
  if (match) return match;
  return sendgrid('/v3/asm/groups', {
    method: 'POST',
    body: JSON.stringify({ name, description, is_default: false }),
  });
}

const groups = [
  {
    env: 'SENDGRID_ASM_NEWSLETTER_GROUP_ID',
    name: 'Newsletter AS Noticias',
    description: 'Alertas enviados quando uma nova noticia e publicada no AS Noticias.',
  },
  {
    env: 'SENDGRID_ASM_DAILY_BRIEFING_GROUP_ID',
    name: 'Resumo editorial AS Noticias',
    description: 'Resumo editorial enviado com os principais temas acompanhados pelo AS Noticias.',
  },
  {
    env: 'SENDGRID_ASM_MARKETING_GROUP_ID',
    name: 'AS Noticias',
    description: 'Comunicacoes comerciais, campanhas e ofertas do ecossistema AS Noticias.',
  },
];

const ensured = [];
for (const group of groups) {
  const result = await ensureGroup(group.name, group.description);
  ensured.push({ ...group, id: result.id });
}

console.log('Grupos de descadastramento SendGrid:');
for (const group of ensured) {
  console.log(`${group.env}="${group.id}"`);
}
