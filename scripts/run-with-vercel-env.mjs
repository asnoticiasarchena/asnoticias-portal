import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const envPath = process.env.VERCEL_ENV_FILE || path.join(process.cwd(), '.vercel', '.env.production.local');
const [command, ...args] = process.argv.slice(2);

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};

  const values = {};
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = rawLine.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;

    let value = match[2] || '';
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    if (quoted) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    }
    values[match[1]] = value;
  }

  return values;
}

if (!command) {
  console.error('Uso: node scripts/run-with-vercel-env.mjs <comando> [...args]');
  process.exit(1);
}

const fileEnv = parseEnvFile(envPath);
const child = spawn(command, args, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...fileEnv,
    ...process.env,
  },
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
