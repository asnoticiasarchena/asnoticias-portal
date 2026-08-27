import { createClient } from '@supabase/supabase-js';
import { readEnv } from './_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseAnonKey = readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = readEnv('SCHEDULED_POSTS_CRON_SECRET', 'PORTAL_SCHEDULED_POSTS_CRON_SECRET');

function getHeader(request: { headers: Record<string, string | string[] | undefined> }, name: string) {
  const direct = request.headers[name] || request.headers[name.toLowerCase()];
  return Array.isArray(direct) ? direct[0] : String(direct || '');
}

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const match = getHeader(request, 'authorization').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

async function isAuthorized(request: { headers: Record<string, string | string[] | undefined> }) {
  const token = getBearerToken(request);
  if (token && supabaseServiceRoleKey && token === supabaseServiceRoleKey) return true;
  if (cronSecret && getHeader(request, 'x-cron-secret') === cronSecret) return true;
  if (!token || !supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) return false;

  const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData } = await callerClient.auth.getUser();
  if (!userData.user) return false;

  const admin = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: profile } = await admin
    .from('editorial_profiles')
    .select('role, active')
    .eq('id', userData.user.id)
    .maybeSingle();

  const role = String(profile?.role || '').trim().toLowerCase();
  return profile?.active === true && ['admin', 'administrator', 'owner', 'super_admin'].includes(role);
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (request.method !== 'POST' && request.method !== 'GET') {
    response.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    response.status(503).json({ success: false, error: 'Configuração Supabase ausente.' });
    return;
  }

  try {
    if (!(await isAuthorized(request))) {
      response.status(401).json({ success: false, error: 'Não autorizado' });
      return;
    }

    const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: publishedPosts, error } = await supabase.rpc('publish_due_scheduled_posts');
    if (error) throw error;

    const postIds = (publishedPosts || [])
      .map((item: { id?: string } | string) => typeof item === 'string' ? item : item.id)
      .filter(Boolean) as string[];

    const notified: string[] = [];
    const failedNotifications: string[] = [];

    for (const postId of postIds) {
      try {
        const notification = await fetch(`${supabaseUrl}/functions/v1/notify-new-post`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${supabaseServiceRoleKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ post_id: postId }),
        });
        if (notification.ok) notified.push(postId);
        else failedNotifications.push(postId);
      } catch {
        failedNotifications.push(postId);
      }
    }

    response.status(200).json({
      success: true,
      published: postIds.length,
      notified: notified.length,
      failed_notifications: failedNotifications.length,
      post_ids: postIds,
    });
  } catch (error) {
    console.error('publish-scheduled-posts error', error);
    response.status(500).json({ success: false, error: 'Falha ao publicar posts agendados' });
  }
}
