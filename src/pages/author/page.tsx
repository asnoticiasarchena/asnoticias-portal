import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '@/components/feature/Navbar';
import Footer from '@/pages/home/components/Footer';
import { supabase } from '@/lib/supabase';
import { postToNewsItem, type DatabasePost } from '@/lib/postMapper';
import type { NewsItem } from '@/mocks/newsData';
import { getNewsTimeScore } from '@/lib/timeUtils';
import { useSEO } from '@/hooks/useSEO';
import { useNewsItems } from '@/hooks/useNewsItems';
import { ProfileActivityFeed, type ProfileFeedItem } from '@/components/profile/ProfileActivityFeed';
import { BRAND } from '@/lib/brand';

interface PublicAuthorProfile {
  id: string;
  slug: string;
  display_name: string;
  avatar_url: string | null;
  job_title: string | null;
  bio: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  instagram_url: string | null;
  x_url: string | null;
  youtube_url: string | null;
  public_email: string | null;
  account_kind?: 'editorial' | 'reader';
}

interface PublicInteraction {
  interaction_type: 'comment' | 'like';
  post_slug: string;
  body: string | null;
  created_at: string;
}

function initialsFromName(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

const socialIcons: Array<[keyof PublicAuthorProfile, string, string]> = [
  ['website_url', 'Site', 'ri-global-line'],
  ['linkedin_url', 'LinkedIn', 'ri-linkedin-fill'],
  ['instagram_url', 'Instagram', 'ri-instagram-line'],
  ['x_url', 'X', 'ri-twitter-x-line'],
  ['youtube_url', 'YouTube', 'ri-youtube-line'],
  ['public_email', 'Email', 'ri-mail-line'],
];

export default function AuthorPage() {
  const params = useParams<{ slug?: string; authorHandle?: string }>();
  const rawAuthorHandle = params.slug || params.authorHandle || '';
  const slug = rawAuthorHandle.startsWith('@') ? rawAuthorHandle.slice(1) : rawAuthorHandle;
  const [profile, setProfile] = useState<PublicAuthorProfile | null>(null);
  const [posts, setPosts] = useState<NewsItem[]>([]);
  const [interactions, setInteractions] = useState<PublicInteraction[]>([]);
  const [loading, setLoading] = useState(true);
  const { newsItems } = useNewsItems();

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      const { data: accountProfileData, error: accountProfileError } = await supabase.rpc('get_public_account_profile', {
        p_slug: slug,
        p_id: null,
      });
      let nextProfile = (accountProfileData || [])[0] as PublicAuthorProfile | undefined;
      let profileError = accountProfileError;

      if (profileError || !nextProfile) {
        const fallback = await supabase.rpc('get_public_author_profile', {
          p_slug: slug,
          p_id: null,
        });
        nextProfile = (fallback.data || [])[0] as PublicAuthorProfile | undefined;
        profileError = fallback.error;
      }

      if (profileError || !nextProfile) {
        if (active) {
          setProfile(null);
          setPosts([]);
          setInteractions([]);
          setLoading(false);
        }
        return;
      }

      const { data: postData } = await supabase.rpc('get_public_author_posts', {
        p_author_id: nextProfile.id,
      });
      const { data: interactionData } = await supabase.rpc('get_public_account_interactions', {
        p_profile_id: nextProfile.id,
      });
      if (active) {
        setProfile(nextProfile);
        setPosts(((postData || []) as DatabasePost[]).map(postToNewsItem).sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b)));
        setInteractions(((interactionData || []) as PublicInteraction[]).slice(0, 30));
        setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  const newsBySlug = useMemo(() => {
    const map = new Map<string, NewsItem>();
    newsItems.forEach((item) => {
      map.set(item.slug || item.id, item);
      map.set(item.id, item);
    });
    return map;
  }, [newsItems]);
  const feedItems = useMemo<ProfileFeedItem[]>(() => {
    const publishedItems = posts.map((post) => ({
      type: 'published' as const,
      date: post.publishedAt || new Date().toISOString(),
      post,
    }));
    const interactionItems = interactions.map((interaction) => ({
      type: interaction.interaction_type,
      date: interaction.created_at,
      interaction,
      post: newsBySlug.get(interaction.post_slug),
    }));

    return [...publishedItems, ...interactionItems]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 50);
  }, [interactions, newsBySlug, posts]);

  useSEO({
    title: profile ? `${profile.display_name}` : 'Perfil AS Noticias',
    description: profile?.bio || 'Perfil público no AS Noticias.',
    canonicalUrl: `${BRAND.portalUrl}/@${slug}`,
    ogType: 'profile',
    ogTitle: profile ? `${profile.display_name} — AS Noticias` : 'Perfil AS Noticias',
    ogDescription: profile?.bio || 'Perfil público no AS Noticias.',
    ogImage: profile?.avatar_url || undefined,
  });

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-background-50">
        <Navbar />
        <main className="flex flex-1 items-center justify-center px-4 pt-16 text-center text-foreground-500">
          <div>
            <span className="mx-auto mb-4 block h-9 w-9 animate-spin rounded-full border-2 border-background-200 border-t-accent-500" />
            <p className="text-sm font-semibold">Carregando perfil...</p>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex min-h-screen flex-col bg-background-50">
        <Navbar />
        <main className="mx-auto flex w-full max-w-[900px] flex-1 items-center justify-center px-4 pt-16 text-center">
          <div>
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-background-100 text-foreground-400">
              <i className="ri-user-search-line text-2xl" />
            </div>
            <h1 className="font-heading text-3xl font-bold text-foreground-950">Perfil não encontrado</h1>
            <Link to="/" className="mt-6 inline-flex rounded-lg bg-foreground-950 px-5 py-3 text-sm font-bold text-background-50">Voltar ao portal</Link>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background-50">
      <Navbar />
      <main className="flex min-h-[calc(100vh-76px)] flex-1 flex-col">
        <section className="border-b border-background-200 bg-foreground-950 text-background-50">
          <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-8 px-4 pb-12 pt-28 md:px-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:pb-16 lg:pt-32">
            <div className="flex justify-center lg:justify-start">
              <div className="flex h-44 w-44 items-center justify-center overflow-hidden rounded-full border border-background-50/15 bg-background-50/10 text-4xl font-heading font-bold text-background-50/70">
                {profile.avatar_url ? <img src={profile.avatar_url} alt={profile.display_name} className="h-full w-full object-cover" /> : initialsFromName(profile.display_name)}
              </div>
            </div>
            <div className="text-center lg:text-left">
              <p className="text-sm font-bold uppercase tracking-[0.2em] text-accent-300">@{profile.slug}</p>
              <h1 className="mt-2 font-heading text-4xl font-bold md:text-5xl">{profile.display_name}</h1>
              {profile.job_title ? (
                <p className="mt-3 text-lg text-background-50/70">{profile.job_title}</p>
              ) : (
                <p className="mt-3 text-lg text-background-50/70">Perfil AS Noticias</p>
              )}
              {profile.bio && <p className="mt-6 max-w-3xl text-base leading-relaxed text-background-50/70">{profile.bio}</p>}
              <div className="mt-7 flex flex-wrap justify-center gap-2 lg:justify-start">
                {socialIcons.map(([key, label, icon]) => {
                  const value = profile[key];
                  if (!value) return null;
                  const href = key === 'public_email' ? `mailto:${value}` : String(value);
                  return (
                    <a key={key} href={href} target={key === 'public_email' ? undefined : '_blank'} rel="noreferrer" className="inline-flex items-center gap-2 rounded-full border border-background-50/15 px-4 py-2 text-sm font-bold text-background-50/80 hover:bg-background-50 hover:text-foreground-950">
                      <i className={icon} />
                      {label}
                    </a>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <ProfileActivityFeed profile={profile} items={feedItems} />
      </main>
      <Footer />
    </div>
  );
}
