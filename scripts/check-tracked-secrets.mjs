import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const binaryExtensions = new Set([
  '.avif',
  '.gif',
  '.ico',
  '.jpeg',
  '.jpg',
  '.png',
  '.webp',
  '.woff',
  '.woff2',
]);

const checks = [
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g],
  ['OpenAI API key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/g],
  ['Supabase access token', /\bsbp_[A-Za-z0-9_]{20,}\b/g],
  ['SendGrid API key', /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/g],
  ['Stripe secret key', /\bsk_(?:live|test)_[A-Za-z0-9]{20,}\b/g],
  ['Vercel token', /\bvercel_[A-Za-z0-9]{20,}\b/g],
  ['Messaging bot token', /\b[0-9]{8,10}:AA[A-Za-z0-9_-]{30,}\b/g],
  ['Google OAuth token', /\bya29\.[A-Za-z0-9_-]{20,}\b/g],
];

function trackedFiles() {
  const output = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
  });
  return output.split('\0').filter(Boolean);
}

function extensionOf(file) {
  const index = file.lastIndexOf('.');
  return index === -1 ? '' : file.slice(index).toLowerCase();
}

const findings = [];

for (const file of trackedFiles()) {
  if (binaryExtensions.has(extensionOf(file))) continue;

  let source = '';
  try {
    source = fs.readFileSync(file, 'utf8');
  } catch {
    continue;
  }

  for (const [label, pattern] of checks) {
    pattern.lastIndex = 0;
    if (pattern.test(source)) {
      findings.push(`${file}: ${label}`);
    }
  }
}

if (findings.length) {
  console.error('Possíveis segredos encontrados em arquivos versionados:');
  for (const finding of findings) console.error(`- ${finding}`);
  process.exit(1);
}

console.log('Nenhum token conhecido encontrado em arquivos versionados.');
