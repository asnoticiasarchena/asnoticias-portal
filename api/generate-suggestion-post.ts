import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { readEnv } from './_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const openAiApiKey = readEnv('OPENAI_API_KEY', 'OPENAI_KEY', 'OPEN_AI_API_KEY', 'OPEN_AI_KEY');
const openAiModel = readEnv('OPENAI_CHAT_MODEL', 'OPENAI_TEXT_MODEL') || 'gpt-5-mini';
const githubToken = readEnv('GITHUB_DISPATCH_TOKEN', 'ASNOTICIAS_GITHUB_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN');
const githubOwner = readEnv('GITHUB_OWNER') || 'asnoticiasarchena';
const githubRepo = readEnv('GITHUB_REPO') || 'asnoticias-portal';
const githubRef = readEnv('GITHUB_REF_NAME', 'GITHUB_REF') || 'main';
const githubWorkflowId = readEnv('GITHUB_EDITORIAL_WORKFLOW_ID') || 'asnoticias-portal-editorial-hourly.yml';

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

function isEditorRole(value: unknown) {
  const role = normalizeRole(value);
  return isAdminRole(role) || role === 'editor';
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

function decodeBasicEntities(value: unknown) {
  return String(value || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

function normalizePublicUrl(value: unknown, baseUrl = '') {
  const raw = decodeBasicEntities(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, baseUrl || undefined);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function extractImageUrlFromMarkup(markup: string, baseUrl: string) {
  const patterns = [
    /<meta[^>]+(?:property|name|itemprop)=["'](?:og:image(?::secure_url)?|twitter:image|image)["'][^>]+content=["']([^"']+)["'][^>]*>/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["'](?:og:image(?::secure_url)?|twitter:image|image)["'][^>]*>/i,
    /<img[^>]+(?:data-src|data-original|data-lazy-src)=["']([^"']+)["'][^>]*>/i,
    /<img[^>]+srcset=["']([^"'\s,]+)[^"']*["'][^>]*>/i,
    /<img[^>]+src=["']([^"']+)["'][^>]*>/i,
  ];
  for (const pattern of patterns) {
    const match = String(markup || '').match(pattern);
    const imageUrl = normalizePublicUrl(match?.[1], baseUrl);
    if (imageUrl) return imageUrl;
  }
  return '';
}

function isWeakImageUrl(value: string) {
  return /(placeholder|default|favicon|avatar|icone|icon|perfil|profile|author|logo|logotipo|sprite|generic|newsletter)/i.test(value);
}

async function discoverCoverImageUrl(sourceUrl: string) {
  if (!sourceUrl) return '';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const page = await fetch(sourceUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'User-Agent': 'ASNoticias/1.0 (+https://asnoticias.es)',
      },
    });
    if (!page.ok) return '';
    const imageUrl = extractImageUrlFromMarkup(await page.text(), sourceUrl);
    return imageUrl && !isWeakImageUrl(imageUrl) ? imageUrl : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timeout);
  }
}

async function normalizeCoverToSixteenByNine(buffer: Buffer) {
  const image = sharp(buffer).rotate();
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height) return null;

  const targetWidth = 1280;
  const targetHeight = 720;
  const background = await sharp(buffer)
    .rotate()
    .resize(targetWidth, targetHeight, { fit: 'cover' })
    .blur(24)
    .modulate({ brightness: 0.72, saturation: 0.82 })
    .webp({ quality: 84 })
    .toBuffer();

  return sharp(background)
    .composite([{
      input: await image
        .resize(targetWidth, targetHeight, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .webp({ quality: 88 })
        .toBuffer(),
      gravity: 'center',
    }])
    .webp({ quality: 86 })
    .toBuffer();
}

async function uploadCoverFromSource(service: any, sourceUrl: string, slug: string) {
  const imageUrl = await discoverCoverImageUrl(sourceUrl);
  if (!imageUrl) return { url: '', originalUrl: '' };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const imageResponse = await fetch(imageUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        'User-Agent': 'ASNoticias/1.0 (+https://asnoticias.es)',
      },
    });
    const contentType = String(imageResponse.headers.get('content-type') || '');
    if (!imageResponse.ok || !contentType.startsWith('image/') || /svg/i.test(contentType)) return { url: '', originalUrl: imageUrl };
    const buffer = Buffer.from(await imageResponse.arrayBuffer());
    const normalized = await normalizeCoverToSixteenByNine(buffer);
    if (!normalized) return { url: '', originalUrl: imageUrl };
    const objectPath = `manual-suggestions/${new Date().toISOString().slice(0, 10)}/${slug}-${crypto.createHash('sha1').update(imageUrl).digest('hex').slice(0, 12)}.webp`;
    const { error } = await service.storage.from('post-images').upload(objectPath, normalized, {
      contentType: 'image/webp',
      upsert: true,
    });
    if (error) return { url: '', originalUrl: imageUrl };
    const { data } = service.storage.from('post-images').getPublicUrl(objectPath);
    return { url: data.publicUrl || '', originalUrl: imageUrl };
  } catch {
    return { url: '', originalUrl: imageUrl };
  } finally {
    clearTimeout(timeout);
  }
}

async function notifyPublishedPost(postId: string) {
  if (!supabaseUrl || !serviceRoleKey) return null;
  return fetch(`${supabaseUrl}/functions/v1/notify-new-post`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ post_id: postId, force: true }),
  }).catch(() => null);
}

function splitContent(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item || '').trim()).filter(Boolean);
  return String(value || '')
    .split(/\n{2,}/)
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

type GeneratedArticle = {
  skip?: boolean;
  skipReason?: string;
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
  if (data.skip === true) return { ...fallback, skip: true, skipReason: String(data.skipReason || 'Pauta sin interés suficiente para la cobertura.') };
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
    territory: suggestion.territory,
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
            content: `Genera una noticia periodística original de 500 a 750 palabras a partir de esta pauta, lista para publicación. Devuelve JSON con title, subtitle, summary, focusKeyword, metaDescription, content como array de bloques Markdown, tags, visualReferences, inlineVisual e imagePrompt. No pongas "Referencias:" ni fuentes dentro del texto: las fuentes se guardarán aparte en el CMS.\n\nReglas editoriales obligatorias: escribe en castellano de España; no copies frases de la fuente; no inventes datos; explica qué cambia para el territorio indicado (${suggestion.territory || 'zona de cobertura de AS Noticias'}); evita texto genérico. La headline debe ser propia de AS Noticias: no copies ni traduzcas literalmente la manchete de la fuente y cambia estructura, enfoque y redacción. La escritura debe tener estilo periodístico 50/50: medio formal, medio natural y amigable, siempre claro y verificable. Si la pauta no tiene interés real para Archena, Valle de Ricote, Vega Media del Segura, Murcia ciudad o Región de Murcia, devuelve contenido con "skip": true.\n\nReglas SEO obligatorias: usa al menos 3 subtítulos H2 como bloques separados empezando con "## "; define una palabra clave de foco específica en español; crea metaDescription de 135 a 158 caracteres; usa palabras de señalización en español; no repitas la palabra clave de foco de forma artificial.\n\nRegla obligatoria de enlaces internos: incluye 3 hiperlinks internos de AS Noticias si hay materias internas disponibles: uno al comienzo, uno en el medio y uno al final. Usa solamente palabras clave o frases ya naturales del párrafo. No escribas "lee también", no hagas llamada editorial y no añadas sección de enlaces.\n\nReglas de mídia: decide caso a caso. La portada debe ser una imagen real o reimaginada desde una referencia real de la fuente, siempre 16:9, nunca genérica ni recortada sin sentido. Si el asunto exige ver una imagen dentro del contenido, vídeo, publicación de Instagram/X u otra referencia visual, describe esa necesidad en inlineVisual y añade visualReferences con sourceUrl, imageUrl si existe y caption factual. Si una publicación de Instagram es parte de la referencia, añade un bloque [instagram](URL) en content cerca del trecho correspondiente. No conviertas esto en fórmula: si la imagen interior no ayuda, inlineVisual.needed=false.\n\nEnlaces internos disponibles:\n${internalLinks.map((item, index) => `${index + 1}. ${item.title} - ${item.url}`).join('\n') || 'Sin enlaces internos disponibles.'}\n\n${JSON.stringify(prompt)}`,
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

async function dispatchSuggestionWorkflow(suggestionId: string) {
  if (!githubToken) throw new Error('Token de GitHub ausente para activar el generador.');
  const dispatchResponse = await fetch(`https://api.github.com/repos/${githubOwner}/${githubRepo}/actions/workflows/${githubWorkflowId}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'ASNoticias-Editorial-Dispatch',
    },
    body: JSON.stringify({
      ref: githubRef.replace(/^refs\/heads\//, ''),
      inputs: { suggestion_id: suggestionId },
    }),
  });
  if (!dispatchResponse.ok) {
    const detail = await dispatchResponse.text().catch(() => '');
    throw new Error(`No se pudo activar GitHub Actions (${dispatchResponse.status}). ${detail}`.trim());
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

  if (userError || !isEditorRole(appUser?.role)) {
    response.status(403).json({ error: 'Solo editores y administradores de AS Noticias pueden publicar desde pautas.' });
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

  if (String(request.body?.mode || '').trim().toLowerCase() === 'dispatch') {
    await dispatchSuggestionWorkflow(suggestionId);
    response.status(202).json({
      ok: true,
      suggestion_id: suggestionId,
      title: suggestion.title,
      workflow: githubWorkflowId,
      repository: `${githubOwner}/${githubRepo}`,
      message: 'Pauta enviada al generador editorial.',
    });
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
  if (article.skip) {
    await service
      .from('editorial_suggestions')
      .update({ status: 'archived', reviewed_at: new Date().toISOString(), reviewed_by: authUser.id })
      .eq('id', suggestion.id);
    response.status(422).json({ error: article.skipReason || 'La pauta no tiene interés suficiente para publicarse.' });
    return;
  }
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
  const territory = String(suggestion.territory || '').trim();
  const cover = await uploadCoverFromSource(service, sourceUrl, slug);
  if (!cover.url) {
    response.status(422).json({ error: 'No se publicó: la pauta no tiene una imagen de portada pública válida para guardar en 16:9.' });
    return;
  }

  const { data: inserted, error: insertError } = await service
    .from('posts')
    .insert({
      slug,
      title: article.title,
      subtitle: null,
      summary: article.summary,
      content: article.content,
      category: safeCategory(suggestion.category),
      tags: Array.from(new Set([...(article.tags || []), territory, 'AS Noticias'].map(String).filter(Boolean))).slice(0, 12),
      image_url: cover.url,
      image_alt: article.title,
      image_caption: '',
      author_name: 'Redacción',
      author_id: authUser.id,
      source_kind: 'automation',
      status: 'published',
      is_breaking: false,
      is_featured: true,
      published_at: new Date().toISOString(),
      deleted_at: null,
      editorial_meta: {
        generatedFromSuggestionId: suggestion.id,
        primarySource: sourceName,
        primaryUrl: sourceUrl,
        consultedSources: sourceUrl ? [{ name: sourceName, url: sourceUrl }] : [],
        visualReferences: article.visualReferences || [],
        inlineVisual: article.inlineVisual || null,
        imagePrompt: article.imagePrompt || '',
        territory,
        coverImageOriginalUrl: cover.originalUrl,
        coverPolicy: 'Portada 16:9 obligatoria. Usar imagen real de la fuente o reimaginar desde referencia real; no usar imagen genérica.',
        generationMode: 'manual_suggestion_publish',
        focusKeyword: article.focusKeyword || article.tags?.[0] || '',
        metaDescription: article.metaDescription || article.summary,
      },
    })
    .select('*')
    .single();

  if (insertError) {
    response.status(500).json({ error: insertError.message || 'No se pudo publicar la noticia.' });
    return;
  }

  await service
    .from('editorial_suggestions')
    .update({ status: 'accepted', reviewed_at: new Date().toISOString(), reviewed_by: authUser.id })
    .eq('id', suggestion.id);

  await notifyPublishedPost(inserted.id);

  response.status(200).json({ post: inserted });
}
