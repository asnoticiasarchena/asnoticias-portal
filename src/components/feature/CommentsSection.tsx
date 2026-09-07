import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { Link } from 'react-router-dom';
import type { NewsItem } from '@/mocks/newsData';
import { supabase } from '@/lib/supabase';
import ReaderAuthModal from '@/components/feature/ReaderAuthModal';
import { ensureFormiReaderAccount, ensurePortalSupabaseSessionFromFormiApp, getAuthProfileBasics } from '@/lib/portalAuth';

interface CommentRow {
  id: string;
  post_slug: string;
  user_id: string;
  parent_id: string | null;
  body: string;
  created_at: string;
}

interface ProfileRow {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
}

interface PostLikeState {
  likes_count: number | string | null;
  liked_by_me: boolean | null;
}

interface CommentLikeState {
  comment_id: string;
  likes_count: number | string | null;
  liked_by_me: boolean | null;
}

interface CommentsSectionProps {
  news: NewsItem;
}

function profileName(profile?: ProfileRow) {
  return profile?.display_name || 'Lector AS Noticias';
}

async function ensureReaderProfile(user: User) {
  await ensureFormiReaderAccount(user);

  const basics = getAuthProfileBasics(user);
  const { data: currentProfile } = await supabase
    .from('reader_profiles')
    .select('avatar_url')
    .eq('id', user.id)
    .maybeSingle();

  await supabase.from('reader_profiles').upsert({
    id: user.id,
    email: basics.email,
    display_name: basics.displayName,
    avatar_url: currentProfile?.avatar_url || basics.avatarUrl,
  }, { onConflict: 'id' });
}

export default function CommentsSection({ news }: CommentsSectionProps) {
  const postSlug = news.slug || news.id;
  const [user, setUser] = useState<User | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup'>('login');
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, ProfileRow>>({});
  const [commentLikes, setCommentLikes] = useState<Record<string, number>>({});
  const [myCommentLikes, setMyCommentLikes] = useState<Set<string>>(new Set());
  const [postLikes, setPostLikes] = useState(0);
  const [likedPost, setLikedPost] = useState(false);
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      const currentUser = data.session?.user || await ensurePortalSupabaseSessionFromFormiApp();
      if (currentUser) await ensureReaderProfile(currentUser);
      if (active) setUser(currentUser);
    });
    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (session?.user) await ensureReaderProfile(session.user);
      setUser(session?.user || null);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadEngagement = useCallback(async () => {
    if (!user) return;
    setLoading(true);

    const [{ data: commentRows }, postLikeStateResult] = await Promise.all([
      supabase.from('post_comments').select('id, post_slug, user_id, parent_id, body, created_at').eq('post_slug', postSlug).order('created_at'),
      supabase.rpc('get_post_like_state', { p_post_slug: postSlug }).maybeSingle(),
    ]);

    const postLikeState = postLikeStateResult.data as PostLikeState | null;
    const rows = (commentRows || []) as CommentRow[];
    setComments(rows);
    setPostLikes(Number(postLikeState?.likes_count || 0));
    setLikedPost(Boolean(postLikeState?.liked_by_me));

    const userIds = [...new Set(rows.map((comment) => comment.user_id))];
    if (userIds.length) {
      const { data: profileRows } = await supabase.rpc('get_public_comment_profiles', { p_user_ids: userIds });
      const byId = Object.fromEntries(((profileRows || []) as ProfileRow[]).map((profile) => [profile.id, profile]));
      setProfiles(byId);
    } else {
      setProfiles({});
    }

    const commentIds = rows.map((comment) => comment.id);
    if (commentIds.length) {
      const { data: likeRows } = await supabase.rpc('get_comment_like_state', { p_comment_ids: commentIds });
      const counts: Record<string, number> = {};
      const own = new Set<string>();
      for (const like of (likeRows || []) as CommentLikeState[]) {
        counts[like.comment_id] = Number(like.likes_count || 0);
        if (like.liked_by_me) own.add(like.comment_id);
      }
      setCommentLikes(counts);
      setMyCommentLikes(own);
    } else {
      setCommentLikes({});
      setMyCommentLikes(new Set());
    }

    setLoading(false);
  }, [postSlug, user]);

  useEffect(() => {
    loadEngagement();
  }, [loadEngagement]);

  const rootComments = useMemo(() => comments.filter((comment) => !comment.parent_id), [comments]);
  const repliesByParent = useMemo(() => {
    const grouped: Record<string, CommentRow[]> = {};
    comments.filter((comment) => comment.parent_id).forEach((comment) => {
      if (!comment.parent_id) return;
      grouped[comment.parent_id] = [...(grouped[comment.parent_id] || []), comment];
    });
    return grouped;
  }, [comments]);

  const openAuth = (mode: 'login' | 'signup' = 'login') => {
    setAuthInitialMode(mode);
    setAuthOpen(true);
  };

  const submitComment = async (parentId: string | null, text: string) => {
    if (!user) {
      openAuth();
      return;
    }
    const clean = text.trim();
    if (clean.length < 2) return;
    await ensureReaderProfile(user);
    await supabase.from('post_comments').insert({
      post_slug: postSlug,
      user_id: user.id,
      parent_id: parentId,
      body: clean,
    });
    setBody('');
    setReplyBody('');
    setReplyTo(null);
    await loadEngagement();
  };

  const togglePostLike = async () => {
    if (!user) {
      openAuth();
      return;
    }
    await ensureReaderProfile(user);
    if (likedPost) {
      await supabase.from('post_likes').delete().eq('post_slug', postSlug).eq('user_id', user.id);
    } else {
      await supabase.from('post_likes').insert({ post_slug: postSlug, user_id: user.id });
    }
    await loadEngagement();
  };

  const toggleCommentLike = async (commentId: string) => {
    if (!user) {
      openAuth();
      return;
    }
    await ensureReaderProfile(user);
    if (myCommentLikes.has(commentId)) {
      await supabase.from('post_comment_likes').delete().eq('comment_id', commentId).eq('user_id', user.id);
    } else {
      await supabase.from('post_comment_likes').insert({ comment_id: commentId, user_id: user.id });
    }
    await loadEngagement();
  };

  const renderComment = (comment: CommentRow, isReply = false) => {
    const profile = profiles[comment.user_id];
    return (
      <div key={comment.id} className={`${isReply ? 'ml-8 mt-3' : 'mt-4'} rounded-lg border border-background-200 bg-background-50 p-4`}>
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-background-200 overflow-hidden flex items-center justify-center shrink-0">
            {profile?.avatar_url ? <img src={profile.avatar_url} alt="" className="w-full h-full object-cover" /> : <i className="ri-user-line text-foreground-400" />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-foreground-950">{profileName(profile)}</span>
              <span className="text-xs text-foreground-400">{new Date(comment.created_at).toLocaleString('es-ES')}</span>
            </div>
            <p className="text-sm text-foreground-600 leading-relaxed mt-2 whitespace-pre-wrap">{comment.body}</p>
            <div className="flex items-center gap-4 mt-3">
              <button onClick={() => toggleCommentLike(comment.id)} className="text-xs font-semibold text-foreground-500 hover:text-accent-700 inline-flex items-center gap-1">
                <i className={myCommentLikes.has(comment.id) ? 'ri-heart-fill text-red-500' : 'ri-heart-line'} />
                {commentLikes[comment.id] || 0}
              </button>
              {!isReply && (
                <button onClick={() => setReplyTo(replyTo === comment.id ? null : comment.id)} className="text-xs font-semibold text-foreground-500 hover:text-accent-700">
                  Responder
                </button>
              )}
            </div>
            {replyTo === comment.id && (
              <div className="mt-3">
                <textarea value={replyBody} onChange={(event) => setReplyBody(event.target.value)} className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm" rows={3} placeholder="Escribe tu respuesta" />
                <button onClick={() => submitComment(comment.id, replyBody)} className="mt-2 rounded-lg bg-foreground-950 text-background-50 px-4 py-2 text-xs font-bold">
                  Responder
                </button>
              </div>
            )}
          </div>
        </div>
        {(repliesByParent[comment.id] || []).map((reply) => renderComment(reply, true))}
      </div>
    );
  };

  if (!user) {
    return (
      <section className="mt-12 border-t border-background-200/70 pt-8 lg:-mx-6 lg:px-6">
        <h2 className="font-heading text-2xl font-bold text-foreground-950">Comentarios</h2>
        <div className="mt-4 rounded-xl border border-background-200 bg-background-100 p-6 text-center">
          <i className="ri-chat-3-line text-3xl text-accent-600" />
          <p className="text-foreground-600 mt-3">Crea tu cuenta gratuita para ver comentarios, comentar, responder y dar me gusta a esta noticia.</p>
          <button onClick={() => openAuth('signup')} className="mt-4 rounded-lg bg-foreground-950 text-background-50 px-5 py-3 text-sm font-bold">
            Crear cuenta gratuita
          </button>
        </div>
        <ReaderAuthModal open={authOpen} onClose={() => setAuthOpen(false)} initialMode={authInitialMode} onAuthenticated={(nextUser) => setUser(nextUser)} />
      </section>
    );
  }

  return (
    <section className="mt-12 border-t border-background-200/70 pt-8 lg:-mx-6 lg:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-2xl font-bold text-foreground-950">Comentarios</h2>
          <p className="text-sm text-foreground-400">{comments.length} comentarios en esta noticia</p>
        </div>
        <div className="flex items-center gap-3">
          <Link to="/conta" className="text-sm font-semibold text-foreground-500 hover:text-accent-700">Mi perfil</Link>
          <button onClick={togglePostLike} className="rounded-lg border border-background-200 px-4 py-2 text-sm font-bold inline-flex items-center gap-2 hover:border-accent-500">
            <i className={likedPost ? 'ri-heart-fill text-red-500' : 'ri-heart-line'} />
            {postLikes}
          </button>
        </div>
      </div>

      <div className="mt-5">
        <textarea value={body} onChange={(event) => setBody(event.target.value)} className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm" rows={4} placeholder="Deja tu comentario" />
        <button onClick={() => submitComment(null, body)} className="mt-2 rounded-lg bg-foreground-950 text-background-50 px-5 py-2.5 text-sm font-bold">
          Comentar
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-foreground-400 mt-6">Cargando comentarios...</p>
      ) : rootComments.length ? (
        <div>{rootComments.map((comment) => renderComment(comment))}</div>
      ) : (
        <p className="text-sm text-foreground-400 mt-6">Sé el primero en comentar.</p>
      )}
      <ReaderAuthModal open={authOpen} onClose={() => setAuthOpen(false)} initialMode={authInitialMode} onAuthenticated={(nextUser) => setUser(nextUser)} />
    </section>
  );
}
