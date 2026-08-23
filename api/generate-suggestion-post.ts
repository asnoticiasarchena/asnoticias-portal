import { createClient } from '@supabase/supabase-js';
import { readEnv } from './_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const openAiApiKey = readEnv('OPENAI_API_KEY', 'OPENAI_KEY', 'OPEN_AI_API_KEY', 'OPEN_AI_KEY');
const openAiModel = readEnv('OPENAI_CHAT_MODEL', 'OPENAI_TEXT_MODEL') || 'gpt-5-mini';

const DRAFT_IMAGE_URL = '/og/portal-share.png';
const VALID_CATEGORIES = new Set(['mercados', 'economia', 'empresas', 'geopolitica', 'opiniao', 'agro']);

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const rawHeader = request.headers.authorization || request.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function normalizeRole(value: unknown) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '_').replace(/-/g, '_');
}

function isAdminRole(value: unknown) {
  const role = normalizeRole(value);
  return role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin';
}

function safeCategory(value: unknown) {
  const category = String(value || '').trim().toLowerCase();
  return VALID_CATEGORIES.has(category) ? category : 'mercados';
}

function slugify(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110) || `noticia-${Date.now()}`;
}

function splitContent(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item || '').trim()).filter(Boolean);
  return String(value || '')
    .split(/\n{2,}/)
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function fallbackArticle(suggestion: Record<string, unknown>) {
  const title = String(suggestion.title || 'Nueva pauta local para Archena');
  const sourceName = String(suggestion.source_name || 'fuente consultada');
  const sourceUrl = String(suggestion.source_url || '');
  const summary = String(suggestion.summary || '').trim() || `AS Noticias prepara una cobertura local a partir de una actualización detectada en ${sourceName}.`;
  const content = [
    `${title}. AS Noticias ha incorporado esta pauta al radar editorial para revisar su alcance local en Archena, el Valle de Ricote y el entorno de la Región de Murcia.`,
    `${summary} La información será tratada con enfoque de servicio público, atendiendo a su posible impacto en vecinos, comercios, entidades deportivas, colectivos locales y visitantes.`,
    `La redacción debe comprobar los datos principales, contrastar el contexto y completar la noticia con fuentes municipales, institucionales o sectoriales antes de publicarla. El objetivo es ofrecer una pieza útil, clara y centrada en lo que cambia para la vida cotidiana de la zona.`,
    `Referencias: ${sourceName}${sourceUrl ? ` - ${sourceUrl}` : ''}.`,
  ];
  return { title, subtitle: '', summary, content, tags: ['Archena', 'Valle de Ricote', 'Murcia'] };
}

function parseGeneratedArticle(payload: unknown, suggestion: Record<string, unknown>) {
  const fallback = fallbackArticle(suggestion);
  if (!payload || typeof payload !== 'object') return fallback;
  const data = payload as Record<string, unknown>;
  const title = String(data.title || fallback.title).slice(0, 180);
  const summary = String(data.summary || fallback.summary).slice(0, 600);
  const content = splitContent(data.content);
  return {
    title,
    subtitle: String(data.subtitle || '').slice(0, 220),
    summary: summary.length >= 20 ? summary : fallback.summary,
    content: content.length ? content : fallback.content,
    tags: Array.isArray(data.tags) ? data.tags.map(String).slice(0, 12) : fallback.tags,
  };
}

async function generateArticle(suggestion: Record<string, unknown>) {
  if (!openAiApiKey) return fallbackArticle(suggestion);

  const prompt = {
    title: suggestion.title,
    summary: suggestion.summary,
    sourceName: suggestion.source_name,
    sourceUrl: suggestion.source_url,
    category: suggestion.category,
    tags: suggestion.tags,
  };

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openAiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: openAiModel,
        temperature: 0.35,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: 'Eres redactor jefe de AS Noticias, un portal local de Archena y el Valle de Ricote. Escribe en castellano de España. No inventes datos, no copies texto de terceros y termina siempre con referencias.',
          },
          {
            role: 'user',
            content: `Genera un borrador periodístico original de 500 a 750 palabras a partir de esta pauta. Devuelve JSON con title, subtitle, summary, content como array de párrafos y tags. Debe incluir un último párrafo de referencias con la fuente indicada.\n\n${JSON.stringify(prompt)}`,
          },
        ],
      }),
    });

    if (!response.ok) return fallbackArticle(suggestion);
    const data = await response.json();
    const raw = data?.choices?.[0]?.message?.content || '';
    return parseGeneratedArticle(JSON.parse(raw), suggestion);
  } catch {
    return fallbackArticle(suggestion);
  }
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (request.method !== 'POST') {
    response.status(405).json({ error: 'Método no permitido.' });
    return;
  }

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    response.status(503).json({ error: 'Configuración de Supabase ausente.' });
    return;
  }

  const token = getBearerToken(request);
  if (!token) {
    response.status(401).json({ error: 'Sesión ausente.' });
    return;
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  const authUser = authData.user;

  if (authError || !authUser) {
    response.status(401).json({ error: 'Sesión inválida.' });
    return;
  }

  const { data: appUser, error: userError } = await service
    .from('users')
    .select('uid,email,role,supabase_auth_id')
    .or(`supabase_auth_id.eq.${authUser.id},email.eq.${String(authUser.email || '').toLowerCase()}`)
    .maybeSingle();

  if (userError || !isAdminRole(appUser?.role)) {
    response.status(403).json({ error: 'Solo administradores de AS Noticias pueden generar borradores.' });
    return;
  }

  const suggestionId = String(request.body?.suggestion_id || request.body?.suggestionId || '').trim();
  if (!suggestionId) {
    response.status(400).json({ error: 'Pauta ausente.' });
    return;
  }

  const { data: suggestion, error: suggestionError } = await service
    .from('editorial_suggestions')
    .select('*')
    .eq('id', suggestionId)
    .maybeSingle();

  if (suggestionError || !suggestion) {
    response.status(404).json({ error: 'Pauta no encontrada.' });
    return;
  }

  const article = await generateArticle(suggestion);
  const baseSlug = slugify(article.title);
  let slug = baseSlug;
  for (let attempt = 2; attempt <= 12; attempt += 1) {
    const { data: existing } = await service.from('posts').select('id').eq('slug', slug).maybeSingle();
    if (!existing) break;
    const suffix = `-${attempt}`;
    slug = `${baseSlug.slice(0, Math.max(1, 110 - suffix.length))}${suffix}`;
  }

  const sourceName = String(suggestion.source_name || 'Fuente consultada');
  const sourceUrl = String(suggestion.source_url || '');
  const { data: inserted, error: insertError } = await service
    .from('posts')
    .insert({
      slug,
      title: article.title,
      subtitle: article.subtitle || null,
      summary: article.summary,
      content: article.content,
      category: safeCategory(suggestion.category),
      tags: Array.from(new Set([...(article.tags || []), 'Archena', 'Valle de Ricote'].map(String))).slice(0, 12),
      image_url: DRAFT_IMAGE_URL,
      image_alt: article.title,
      image_caption: 'Imagen provisional de AS Noticias. Revisar antes de publicar.',
      author_name: 'Redacción AS Noticias',
      author_id: authUser.id,
      source_kind: 'automation',
      status: 'draft',
      is_breaking: false,
      is_featured: true,
      published_at: null,
      deleted_at: null,
      editorial_meta: {
        generatedFromSuggestionId: suggestion.id,
        primarySource: sourceName,
        primaryUrl: sourceUrl,
        consultedSources: sourceUrl ? [{ name: sourceName, url: sourceUrl }] : [],
        generationMode: 'manual_suggestion',
      },
    })
    .select('*')
    .single();

  if (insertError) {
    response.status(500).json({ error: insertError.message || 'No se pudo guardar el borrador.' });
    return;
  }

  await service
    .from('editorial_suggestions')
    .update({ status: 'accepted', reviewed_at: new Date().toISOString(), reviewed_by: authUser.id })
    .eq('id', suggestion.id);

  response.status(200).json({ post: inserted });
}
