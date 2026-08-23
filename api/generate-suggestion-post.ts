import { createClient } from '@supabase/supabase-js';
import { readEnv } from './_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const openAiApiKey = readEnv('OPENAI_API_KEY', 'OPENAI_KEY', 'OPEN_AI_API_KEY', 'OPEN_AI_KEY');
const openAiModel = readEnv('OPENAI_CHAT_MODEL', 'OPENAI_TEXT_MODEL') || 'gpt-5-mini';

const VALID_CATEGORIES = new Set(['mercados', 'economia', 'empresas', 'geopolitica', 'agro', 'opiniao']);
const CATEGORY_ALIASES: Record<string, string> = {
  noticias: 'mercados',
  noticia: 'mercados',
  novedades: 'mercados',
  sucesos: 'mercados',
  deportes: 'economia',
  deporte: 'economia',
  salud: 'empresas',
  sanidad: 'empresas',
  comercio: 'geopolitica',
  comercios: 'geopolitica',
  empresa: 'geopolitica',
  empresas_locales: 'geopolitica',
  fiestas: 'agro',
  fiesta: 'agro',
  agenda: 'agro',
  cultura: 'agro',
  opinion: 'opiniao',
  opinión: 'opiniao',
};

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
  const aliased = CATEGORY_ALIASES[category] || category;
  if (VALID_CATEGORIES.has(aliased)) return aliased;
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

type GeneratedArticle = {
  title: string;
  subtitle: string;
  summary: string;
  content: string[];
  tags: string[];
  focusKeyword?: string;
  metaDescription?: string;
  visualReferences?: unknown[];
  inlineVisual?: unknown;
  imagePrompt?: string;
};

function fallbackArticle(suggestion: Record<string, unknown>): GeneratedArticle {
  const title = String(suggestion.title || 'Nueva pauta local para Archena');
  const sourceName = String(suggestion.source_name || 'fuente consultada');
  const sourceUrl = String(suggestion.source_url || '');
  const summary = String(suggestion.summary || '').trim() || `AS Noticias prepara una cobertura local a partir de una actualización detectada en ${sourceName}.`;
  const content = [
    `${title}. AS Noticias ha incorporado esta pauta al radar editorial para revisar su alcance local en Archena, el Valle de Ricote y el entorno de la Región de Murcia.`,
    `${summary} La información será tratada con enfoque de servicio público, atendiendo a su posible impacto en vecinos, comercios, entidades deportivas, colectivos locales y visitantes.`,
    'La redacción debe comprobar los datos principales, contrastar el contexto, añadir una imagen real de portada y completar la noticia con fuentes municipales, institucionales o sectoriales antes de publicarla. El objetivo es ofrecer una pieza útil, clara y centrada en lo que cambia para la vida cotidiana de la zona.',
  ];
  return { title, subtitle: '', summary, content, tags: ['Archena', 'Valle de Ricote', 'Murcia'] };
}

type InternalLinkCandidate = { title: string; url: string };

function countInternalLinks(blocks: string[]) {
  return blocks.reduce((total, block) => {
    const matches = block.match(/\[[^\]]+\]\((?:https:\/\/asnoticias\.es\/noticia\/|\/noticia\/)[^)]+\)/gi);
    return total + (matches ? matches.length : 0);
  }, 0);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function deriveLinkPhrases(link: InternalLinkCandidate) {
  const words = link.title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 4);
  const phrases: string[] = [];
  for (let index = 0; index < words.length - 1; index += 1) phrases.push(`${words[index]} ${words[index + 1]}`);
  return [...new Set([...phrases, ...words, 'Archena', 'Valle de Ricote', 'Región de Murcia', 'Murcia', 'deporte', 'salud', 'comercio', 'fiestas'])];
}

function linkExistingPhrase(block: string, link: InternalLinkCandidate) {
  if (/\[[^\]]+\]\([^)]+\)/.test(block)) return block;
  for (const phrase of deriveLinkPhrases(link)) {
    const pattern = new RegExp(`(${escapeRegExp(phrase)})`, 'i');
    if (pattern.test(block)) return block.replace(pattern, `[$1](${link.url})`);
  }
  return block;
}

function ensureInternalLinks(content: string[], links: InternalLinkCandidate[]) {
  let count = countInternalLinks(content);
  if (count >= 3 || !links.length) return content;
  const next = [...content];
  const slots = [0, Math.floor(next.length / 2), next.length - 1].filter((slot, index, all) => slot >= 0 && all.indexOf(slot) === index);
  let linkIndex = 0;
  for (const slot of slots) {
    if (count >= 3 || linkIndex >= links.length) break;
    const linked = linkExistingPhrase(next[slot], links[linkIndex]);
    if (linked !== next[slot]) {
      next[slot] = linked;
      count += 1;
    }
    linkIndex += 1;
  }
  return next;
}

function parseGeneratedArticle(payload: unknown, suggestion: Record<string, unknown>, internalLinks: InternalLinkCandidate[] = []): GeneratedArticle {
  const fallback = fallbackArticle(suggestion);
  if (!payload || typeof payload !== 'object') return fallback;
  const data = payload as Record<string, unknown>;
  const title = String(data.title || fallback.title).slice(0, 180);
  const summary = String(data.summary || fallback.summary).slice(0, 600);
  const content = ensureInternalLinks(splitContent(data.content), internalLinks);
  return {
    title,
    subtitle: String(data.subtitle || '').slice(0, 220),
    summary: summary.length >= 20 ? summary : fallback.summary,
    content: content.length ? content : fallback.content,
    tags: Array.isArray(data.tags) ? data.tags.map(String).slice(0, 12) : fallback.tags,
    focusKeyword: String(data.focusKeyword || data.seoFocusKeyword || '').slice(0, 120),
    metaDescription: String(data.metaDescription || '').slice(0, 180),
    visualReferences: Array.isArray(data.visualReferences) ? data.visualReferences.slice(0, 4) : [],
    inlineVisual: data.inlineVisual && typeof data.inlineVisual === 'object' ? data.inlineVisual : undefined,
    imagePrompt: String(data.imagePrompt || '').slice(0, 1200),
  };
}

async function generateArticle(suggestion: Record<string, unknown>, internalLinks: InternalLinkCandidate[] = []): Promise<GeneratedArticle> {
  if (!openAiApiKey) {
    const fallback = fallbackArticle(suggestion);
    return { ...fallback, content: ensureInternalLinks(fallback.content, internalLinks) };
  }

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
            content: 'Eres redactor jefe de AS Noticias, un portal local de Archena y el Valle de Ricote. Escribe en castellano de España. No inventes datos, no copies texto de terceros y no incluyas un párrafo final de referencias dentro del cuerpo.',
          },
          {
            role: 'user',
            content: `Genera un borrador periodístico original de 500 a 750 palabras a partir de esta pauta. Devuelve JSON con title, subtitle, summary, focusKeyword, metaDescription, content como array de bloques Markdown, tags, visualReferences, inlineVisual e imagePrompt. No pongas "Referencias:" ni fuentes dentro del texto: las fuentes se guardarán aparte en el CMS.\n\nReglas editoriales obligatorias: escribe en castellano de España; no copies frases de la fuente; no inventes datos; explica qué cambia para Archena, Valle de Ricote, Murcia o el territorio indicado; evita texto genérico.\n\nReglas SEO obligatorias: usa al menos 3 subtítulos H2 como bloques separados empezando con "## "; define una palabra clave de foco específica en español; crea metaDescription de 135 a 158 caracteres; usa palabras de señalización en español; no repitas la palabra clave de foco de forma artificial.\n\nRegla obligatoria de enlaces internos: incluye 3 hiperlinks internos de AS Noticias si hay materias internas disponibles: uno al comienzo, uno en el medio y uno al final. Usa solamente palabras clave o frases ya naturales del párrafo. No escribas "lee también", no hagas llamada editorial y no añadas sección de enlaces.\n\nReglas de mídia: decide caso a caso. La portada debe ser una imagen real o reimaginada desde una referencia real de la fuente, siempre 16:9, nunca genérica ni recortada sin sentido. Si el asunto exige ver una imagen dentro del contenido, vídeo, publicación de Instagram/X u otra referencia visual, describe esa necesidad en inlineVisual y añade visualReferences con sourceUrl, imageUrl si existe y caption factual. Si una publicación de Instagram es parte de la referencia, añade un bloque [instagram](URL) en content cerca del trecho correspondiente. No conviertas esto en fórmula: si la imagen interior no ayuda, inlineVisual.needed=false.\n\nEnlaces internos disponibles:\n${internalLinks.map((item, index) => `${index + 1}. ${item.title} - ${item.url}`).join('\n') || 'Sin enlaces internos disponibles.'}\n\n${JSON.stringify(prompt)}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      const fallback = fallbackArticle(suggestion);
      return { ...fallback, content: ensureInternalLinks(fallback.content, internalLinks) };
    }
    const data = await response.json();
    const raw = data?.choices?.[0]?.message?.content || '';
    return parseGeneratedArticle(JSON.parse(raw), suggestion, internalLinks);
  } catch {
    const fallback = fallbackArticle(suggestion);
    return { ...fallback, content: ensureInternalLinks(fallback.content, internalLinks) };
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

  const { data: internalRows } = await service
    .from('posts')
    .select('title,slug')
    .eq('status', 'published')
    .is('deleted_at', null)
    .order('published_at', { ascending: false })
    .limit(8);
  const internalLinks = (internalRows || [])
    .filter((item) => item.slug && item.title)
    .map((item) => ({
      title: String(item.title),
      url: `https://asnoticias.es/noticia/${item.slug}`,
    }));

  const article = await generateArticle(suggestion, internalLinks);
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
      subtitle: null,
      summary: article.summary,
      content: article.content,
      category: safeCategory(suggestion.category),
      tags: Array.from(new Set([...(article.tags || []), 'Archena', 'Valle de Ricote'].map(String))).slice(0, 12),
      image_url: null,
      image_alt: article.title,
      image_caption: 'Añadir imagen real antes de publicar.',
      author_name: 'Redacción',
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
        visualReferences: article.visualReferences || [],
        inlineVisual: article.inlineVisual || null,
        imagePrompt: article.imagePrompt || '',
        coverPolicy: 'Portada 16:9 obligatoria. Usar imagen real de la fuente o reimaginar desde referencia real; no usar imagen genérica ni recorte automático.',
        generationMode: 'manual_suggestion',
        focusKeyword: article.focusKeyword || article.tags?.[0] || '',
        metaDescription: article.metaDescription || article.summary,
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
