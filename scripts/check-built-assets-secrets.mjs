import fs from 'node:fs';
import path from 'node:path';

const root = path.join(process.cwd(), 'out');
const checks = [
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g],
  ['OpenAI API key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/g],
  ['Supabase service/access token', /\bsbp_[A-Za-z0-9_]{20,}\b/g],
  ['SendGrid API key', /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/g],
  ['Stripe secret key', /\bsk_(?:live|test)_[A-Za-z0-9]{20,}\b/g],
  ['Vercel token', /\bvercel_[A-Za-z0-9]{20,}\b/g],
  ['Messaging bot token', /\b[0-9]{8,10}:AA[A-Za-z0-9_-]{30,}\b/g],
  ['Google OAuth token', /\bya29\.[A-Za-z0-9_-]{20,}\b/g],
];

const binaryExtensions = new Set(['.avif', '.gif', '.ico', '.jpeg', '.jpg', '.png', '.webp', '.woff', '.woff2']);
const findings = [];

function walk(directory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }
    if (!entry.isFile() || binaryExtensions.has(path.extname(entry.name).toLowerCase())) continue;
    const source = fs.readFileSync(fullPath, 'utf8');
    for (const [label, pattern] of checks) {
      pattern.lastIndex = 0;
      if (pattern.test(source)) findings.push(`${path.relative(process.cwd(), fullPath)}: ${label}`);
    }
  }
}

walk(root);

if (findings.length) {
  console.error('Possíveis segredos encontrados no build público:');
  for (const finding of findings) console.error(`- ${finding}`);
  process.exit(1);
}

console.log('Nenhum token conhecido encontrado no build público.');
