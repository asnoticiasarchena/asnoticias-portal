// Shared Claude (Anthropic API) client for the AS Noticias editorial pipeline.
// Every text, vision and web-search call of the pipeline goes through askClaude().
import Anthropic from '@anthropic-ai/sdk';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

function readPositiveInt(name, fallback) {
  const value = Number.parseInt(readEnv(name), 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
function readEffort(name, fallback) {
  const value = readEnv(name).toLowerCase();
  return EFFORT_LEVELS.includes(value) ? value : fallback;
}

const ANTHROPIC_API_KEY = readEnv('ANTHROPIC_API_KEY');
// Main model: article writing, vision and cover QA.
export const CLAUDE_MODEL = readEnv('CLAUDE_MODEL') || 'claude-haiku-5-5';
// Light model: triage, web search for leads, search terms and the key preflight.
export const CLAUDE_LIGHT_MODEL = readEnv('CLAUDE_LIGHT_MODEL') || 'claude-haiku-5-5';
const CLAUDE_EFFORT = readEffort('CLAUDE_EFFORT', 'medium');
const CLAUDE_LIGHT_EFFORT = readEffort('CLAUDE_LIGHT_EFFORT', 'low');
const CLAUDE_REQUEST_TIMEOUT_MS = readPositiveInt('CLAUDE_REQUEST_TIMEOUT_MS', 240000);
const CLAUDE_MAX_RETRIES = readPositiveInt('CLAUDE_MAX_RETRIES', 3);
// Custo (16/12/2026): cada busca na web custa US$ 0,01; o padrão caiu de 5 para 2 buscas por chamada.
const CLAUDE_WEB_SEARCH_MAX_USES = readPositiveInt('CLAUDE_WEB_SEARCH_MAX_USES', 2);
const MAX_PAUSE_RESUMES = 4;
const MAX_STREAM_ATTEMPTS = 2;
const SERVER_FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const WEB_SEARCH_LOCATION = {
  type: 'approximate',
  city: 'Archena',
  region: 'Región de Murcia',
  country: 'ES',
  timezone: 'Europe/Madrid',
};

export function hasClaudeKey() {
  return Boolean(ANTHROPIC_API_KEY);
}

let client = null;
function getClient() {
  if (!ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY ausente.');
  if (!client) {
    client = new Anthropic({
      apiKey: ANTHROPIC_API_KEY,
      timeout: CLAUDE_REQUEST_TIMEOUT_MS,
      maxRetries: CLAUDE_MAX_RETRIES,
    });
  }
  return client;
}

// Refusal fallback is offered server-side for these models; Haiku has none.
function supportsServerFallback(model) {
  return /^claude-(opus-5|fable-5|sonnet-5-5)/.test(model);
}

export function isAiQuotaError(error) {
  return Boolean(error?.aiQuotaExhausted);
}

export function isAiAuthError(error) {
  return Boolean(error?.aiAuthFailed);
}

function wrapClaudeError(error, label) {
  if (error?.claudeWrapped) return error;
  const apiError = error instanceof Anthropic.APIError ? error : null;
  const status = apiError?.status;
  const type = apiError?.type || '';
  const code = apiError?.errorCode || '';
  const detail = code || type || error?.message || 'sem detalhe';
  // The API's own explanation and request id (never contain the key), kept short for logs.
  const apiMessage = String(apiError?.apiMessage || '').replace(/\s+/g, ' ').slice(0, 400);
  const requestId = apiError?.requestID ? ` [request_id ${apiError.requestID}]` : '';
  const wrapped = new Error(`Claude ${label} ${status || 'network'} (${detail})${apiMessage ? `: ${apiMessage}` : ''}${requestId}`);
  wrapped.claudeWrapped = true;
  wrapped.status = status;
  wrapped.cause = error;
  if (
    error instanceof Anthropic.PaymentRequiredError
    || type === 'billing_error'
    || code === 'enforced_spend_limit_reached'
  ) {
    wrapped.aiQuotaExhausted = true;
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    wrapped.aiAuthFailed = true;
  }
  return wrapped;
}

// The SDK retries failed connections and 429/5xx responses before streaming starts.
// An error in the middle of a stream is not retried by the SDK, so retry it once here.
function isMidStreamError(error) {
  if (!(error instanceof Anthropic.APIError)) return true;
  if (error instanceof Anthropic.APIUserAbortError) return false;
  return error.status === undefined && error.type !== 'billing_error' && error.errorCode !== 'enforced_spend_limit_reached';
}

/**
 * Image block from a data: URL (base64) or a public https URL.
 */
export function imageBlock(url) {
  const value = String(url || '');
  const match = /^data:(image\/(?:jpeg|jpg|png|gif|webp));base64,(.+)$/is.exec(value);
  if (match) {
    const mediaType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    return { type: 'image', source: { type: 'base64', media_type: mediaType, data: match[2].replace(/\s+/g, '') } };
  }
  return { type: 'image', source: { type: 'url', url: value } };
}

export function jpegImageBlock(buffer) {
  return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: Buffer.from(buffer).toString('base64') } };
}

/**
 * Sends one user turn to Claude and returns the final text plus every content block
 * (search results and citations included).
 *
 * @param {object} options
 * @param {string} options.label  Name used in logs and errors.
 * @param {'main'|'light'} [options.tier]  main = CLAUDE_MODEL, light = CLAUDE_LIGHT_MODEL.
 * @param {string} [options.system]
 * @param {string|Array} options.content  User message content (text or content blocks).
 * @param {number} [options.maxTokens]
 * @param {boolean} [options.webSearch]  Gives Claude the web search server tool.
 * @param {number} [options.webSearchMaxUses]
 * @param {string} [options.effort]
 * @param {object} [options.jsonSchema]  Constrains the reply to this JSON schema (structured outputs).
 */
export async function askClaudeMessage({
  label,
  tier = 'main',
  system,
  content,
  maxTokens = 16000,
  webSearch = false,
  webSearchMaxUses = CLAUDE_WEB_SEARCH_MAX_USES,
  effort,
  jsonSchema,
}) {
  const anthropic = getClient();
  const model = tier === 'light' ? CLAUDE_LIGHT_MODEL : CLAUDE_MODEL;
  const params = {
    model,
    max_tokens: maxTokens,
    output_config: {
      effort: effort || (tier === 'light' ? CLAUDE_LIGHT_EFFORT : CLAUDE_EFFORT),
      ...(jsonSchema ? { format: { type: 'json_schema', schema: jsonSchema } } : {}),
    },
    ...(system ? { system } : {}),
    ...(webSearch
      ? { tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: webSearchMaxUses, user_location: WEB_SEARCH_LOCATION }] }
      : {}),
    ...(supportsServerFallback(model) ? { betas: [SERVER_FALLBACK_BETA], fallbacks: 'default' } : {}),
  };
  const messages = [{ role: 'user', content }];
  const allContent = [];
  let containerId = '';
  let message = null;

  for (let resume = 0; resume <= MAX_PAUSE_RESUMES; resume += 1) {
    message = null;
    for (let attempt = 1; attempt <= MAX_STREAM_ATTEMPTS; attempt += 1) {
      try {
        const stream = anthropic.beta.messages.stream({
          ...params,
          ...(containerId ? { container: containerId } : {}),
          messages,
        });
        message = await stream.finalMessage();
        break;
      } catch (error) {
        if (attempt < MAX_STREAM_ATTEMPTS && isMidStreamError(error)) {
          console.warn(`Claude ${label}: stream interrompido (${error?.message || 'sem detalhe'}); tentando de novo.`);
          continue;
        }
        throw wrapClaudeError(error, label);
      }
    }
    allContent.push(...message.content);
    if (message.container?.id) containerId = message.container.id;
    // A long server-side search turn pauses; send it back unchanged so the server continues it.
    if (message.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: message.content });
  }

  if (message.stop_reason === 'refusal') {
    const error = new Error(`Claude ${label} recusou (${message.stop_details?.category || 'sem categoria'})`);
    error.aiRefusal = true;
    throw error;
  }
  if (message.stop_reason === 'pause_turn') {
    throw new Error(`Claude ${label} não terminou a busca após ${MAX_PAUSE_RESUMES} retomadas.`);
  }
  if (message.stop_reason === 'max_tokens') {
    const outputTokens = message.usage?.output_tokens;
    throw new Error(`Claude ${label} cortado em max_tokens (${maxTokens}${outputTokens ? `, ${outputTokens} tokens de saída` : ''}).`);
  }

  const text = message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();
  return { text, content: allContent, model: message.model, usage: message.usage };
}

export async function askClaude(options) {
  const { text } = await askClaudeMessage(options);
  return text;
}

function extractFirstJsonObjectText(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{');
  if (start < 0) return '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < raw.length; index += 1) {
    const char = raw[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return raw.slice(start, index + 1);
    }
  }
  return '';
}

/**
 * Parses the JSON object in a Claude reply. Accepts a bare object, a ```json fence
 * or prose around the object. Throws when there is no valid object.
 */
export function parseClaudeJson(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    return JSON.parse(raw);
  } catch {
    const objectText = extractFirstJsonObjectText(raw);
    if (!objectText) throw new Error('Claude não devolveu JSON.');
    return JSON.parse(objectText);
  }
}

export async function askClaudeJson(options) {
  const text = await askClaude(options);
  return parseClaudeJson(text);
}

/** URLs Claude saw in web search results or cited in its answer. */
export function claudeSearchUrls(content = []) {
  const urls = [];
  for (const block of content) {
    if (block?.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      for (const result of block.content) if (result?.url) urls.push(result.url);
    }
    if (block?.type === 'text' && Array.isArray(block.citations)) {
      for (const citation of block.citations) if (citation?.url) urls.push(citation.url);
    }
  }
  return urls;
}

export function claudeUsedWebSearch(content = []) {
  return content.some((block) => block?.type === 'server_tool_use' && block.name === 'web_search');
}
