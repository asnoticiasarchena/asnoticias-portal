const INVALID_IMAGE_HINTS = [
  'captura-de-pantalla',
  'captura%20de%20pantalla',
  'captura de pantalla',
  'codex-clipboard',
  'screenshot',
  'screen-shot',
  'screen_shot',
  'print-da-tela',
  'print%20da%20tela',
];

export function hasUsableNewsImage(src?: string | null) {
  const clean = String(src || '').trim();
  if (!clean) return false;
  if (clean.startsWith('formi://')) return false;
  const normalized = clean.toLowerCase();
  return !INVALID_IMAGE_HINTS.some((hint) => normalized.includes(hint));
}
