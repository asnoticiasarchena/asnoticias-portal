import fs from 'node:fs/promises';
import path from 'node:path';
import { askClaudeJson, hasClaudeKey, isAiAuthError, isAiQuotaError, CLAUDE_LIGHT_MODEL } from './lib/claude-ai.mjs';

const GENERATED_ARTICLE_MANIFEST = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal', 'latest-generated-post.json');
const PREFLIGHT_SKIP_FLAG = path.join(path.dirname(GENERATED_ARTICLE_MANIFEST), 'ai-preflight-skipped');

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
  if (!hasClaudeKey()) throw new Error('ANTHROPIC_API_KEY ausente. Cadastre o secret ANTHROPIC_API_KEY no GitHub.');

  try {
    const result = await askClaudeJson({
      label: 'preflight da chave',
      tier: 'light',
      content: 'Responde solo este JSON, sin markdown: {"ok":true}',
      maxTokens: 2000,
    });
    if (result?.ok !== true) throw new Error('resposta inesperada do preflight');
    console.log(`Chave da Claude validada para o modelo ${CLAUDE_LIGHT_MODEL}.`);
  } catch (error) {
    if (isAiQuotaError(error)) {
      console.warn(`Claude sem saldo ou no limite de gasto no preflight (${error.message}). Geracao sera pulada nesta rodada.`);
      await writeSkippedManifest('ai_quota_exhausted');
      return;
    }
    if (isAiAuthError(error)) {
      throw new Error(`ANTHROPIC_API_KEY invalida, revogada ou sem permissao (${error.message}).`);
    }
    throw new Error(`Falha no preflight da Claude: ${error.message}`);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
