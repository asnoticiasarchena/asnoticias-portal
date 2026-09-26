import fs from 'node:fs/promises';
import path from 'node:path';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

const OPENAI_API_KEY = readEnv('OPENAI_API_KEY', 'OPENAI_KEY', 'OPEN_AI_API_KEY', 'OPEN_AI_KEY');
const OPENAI_CHAT_MODEL = readEnv('OPENAI_PREFLIGHT_MODEL', 'OPENAI_TRIAGE_MODEL', 'OPENAI_CHAT_MODEL', 'OPENAI_TEXT_MODEL') || 'gpt-6-luna';
const OPENAI_REASONING_EFFORT = ['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(readEnv('OPENAI_PREFLIGHT_REASONING_EFFORT'))
  ? readEnv('OPENAI_PREFLIGHT_REASONING_EFFORT')
  : 'none';
const GENERATED_ARTICLE_MANIFEST = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal', 'latest-generated-post.json');
const PREFLIGHT_SKIP_FLAG = path.join(path.dirname(GENERATED_ARTICLE_MANIFEST), 'openai-preflight-skipped');

function isNonRetryableOpenAiLimit(errorCode = '', errorType = '', errorMessage = '') {
  const value = `${errorCode} ${errorType} ${errorMessage}`;
  return /(credit_balance_exhausted|spend_limit|usage_limit|insufficient_quota|billing|quota)/i.test(value);
}

async function readOpenAiError(response) {
  const text = await response.text().catch(() => '');
  if (!text) return { code: '', type: '', message: '' };

  try {
    const parsed = JSON.parse(text);
    const error = parsed?.error || parsed;
    return {
      code: String(error?.code || ''),
      type: String(error?.type || ''),
      message: String(error?.message || text).slice(0, 500),
    };
  } catch {
    return { code: '', type: '', message: text.slice(0, 500) };
  }
}

async function writeSkippedManifest(reason) {
  await fs.mkdir(path.dirname(GENERATED_ARTICLE_MANIFEST), { recursive: true });
  await fs.writeFile(
    GENERATED_ARTICLE_MANIFEST,
    `${JSON.stringify({
      skipped: true,
      reason,
      generatedAt: new Date().toISOString(),
    }, null, 2)}\n`,
    'utf8',
  );
  await fs.writeFile(PREFLIGHT_SKIP_FLAG, `${reason}\n`, 'utf8');
}

async function main() {
  if (!OPENAI_API_KEY) throw new Error('OPENAI_API_KEY ausente.');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  let response;
  try {
    response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_CHAT_MODEL,
        reasoning_effort: OPENAI_REASONING_EFFORT,
        messages: [
          {
            role: 'user',
            content: 'Responda somente JSON valido: {"ok":true}',
          },
        ],
        response_format: { type: 'json_object' },
        max_completion_tokens: 64,
      }),
    });
  } finally {
    clearTimeout(timeout);
  }

  if (response.ok) {
    console.log(`Chave OpenAI validada para o modelo ${OPENAI_CHAT_MODEL}.`);
    return;
  }

  const openAiError = await readOpenAiError(response);
  const detail = openAiError.code || openAiError.type || openAiError.message || 'sem detalhe';

  if (response.status === 429 && isNonRetryableOpenAiLimit(openAiError.code, openAiError.type, openAiError.message)) {
    console.warn(`OpenAI retornou limite/billing/quota no preflight (${detail}). Geracao sera pulada nesta rodada.`);
    await writeSkippedManifest('openai_quota_exhausted');
    return;
  }

  if (response.status === 401) {
    throw new Error('OPENAI_API_KEY invalida, expirada ou sem permissao.');
  }

  throw new Error(`Falha no preflight OpenAI ${response.status} (${detail}).`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
