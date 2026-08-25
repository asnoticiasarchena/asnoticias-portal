import { createClient } from '@supabase/supabase-js';
import { readEnv } from './_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const rawHeader = request.headers.authorization || request.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function mapPortalRole(value: unknown) {
  const role = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');

  if (role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin') return 'admin';
  if (['editor', 'editorial_editor', 'redactor', 'redator', 'periodista', 'jornalista', 'guest_editor', 'editor_convidado'].includes(role)) return 'editor';
  if (['creative_partner', 'parceiro_criativo', 'parceiro', 'partner', 'partner_editorial', 'parceiro_editorial'].includes(role)) return 'partner';
  return 'reader';
}

function cleanSlug(value: unknown) {
  return String(value || '').trim().replace(/^\/+|\/+$/g, '').slice(0, 180);
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, max-age=0');

  if (request.method !== 'GET') {
    response.status(405).json({ post: null, error: 'Método no permitido.' });
    return;
  }

  if (!supabaseUrl || !supabaseKey) {
    response.status(503).json({ post: null, error: 'Configuração de preview ausente.' });
    return;
  }

  const token = getBearerToken(request);
  if (!token) {
    response.status(401).json({ post: null, error: 'Inicia sesión para ver la vista previa.' });
    return;
  }

  const slug = cleanSlug(request.query?.slug || request.query?.id);
  if (!slug) {
    response.status(400).json({ post: null, error: 'Post ausente.' });
    return;
  }

  const service = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await service.auth.getUser(token);
  const authUser = authData.user;

  if (authError || !authUser) {
    response.status(401).json({ post: null, error: 'Sesión inválida.' });
    return;
  }

  try {
    const email = String(authUser.email || '').toLowerCase();
    const { data: user } = await service
      .from('users')
      .select('uid,email,name,role,supabase_auth_id')
      .or(`supabase_auth_id.eq.${authUser.id},email.eq.${email}`)
      .order('updated_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    const role = mapPortalRole(user?.role || authUser.app_metadata?.formi_role || authUser.app_metadata?.portal_role);

    if (!role || role === 'reader') {
      response.status(403).json({ post: null, error: 'No tienes acceso editorial para ver esta vista previa.' });
      return;
    }

    let query = service
      .from('posts')
      .select('id, legacy_id, slug, title, subtitle, summary, content, category, tags, image_url, image_alt, image_caption, author_name, author_id, source_kind, status, is_breaking, is_featured, published_at, created_at, updated_at, deleted_at, editorial_meta')
      .is('deleted_at', null)
      .limit(1);

    query = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(slug)
      ? query.eq('id', slug)
      : query.eq('slug', slug);

    const { data: posts, error: postError } = await query;
    if (postError) throw postError;
    const post = posts?.[0];

    if (!post) {
      response.status(404).json({ post: null, error: 'Post no encontrado.' });
      return;
    }

    if (role === 'partner' && post.author_id && post.author_id !== authUser.id && post.author_id !== user?.uid) {
      response.status(403).json({ post: null, error: 'No tienes acceso a la vista previa de este post.' });
      return;
    }

    response.status(200).json({ post, preview: true });
  } catch (error) {
    console.error('preview-post error', error);
    response.status(500).json({ post: null, error: 'No se pudo cargar la vista previa.' });
  }
}
