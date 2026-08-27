export function readEnv(...names: string[]) {
  for (const name of names) {
    const raw = process.env[name];
    if (raw == null) continue;
    const value = String(raw).trim();
    if (!value) continue;
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    return quoted ? value.slice(1, -1) : value;
  }
  return '';
}

export function readUrlEnv(...names: string[]) {
  const raw = readEnv(...names);
  if (!raw) return '';
  const candidate = raw.match(/https?:\/\/[^\s\])"'<>]+/i)?.[0] || raw;
  try {
    return new URL(candidate).toString();
  } catch {
    return '';
  }
}
