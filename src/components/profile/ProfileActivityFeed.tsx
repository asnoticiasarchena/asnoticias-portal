import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { NewsItem } from '@/mocks/newsData';
import { getNewsAccessPath } from '@/lib/premium';

export interface ProfileFeedProfile {
  slug: string;
  display_name: string;
  avatar_url: string | null;
  job_title?: string | null;
  bio?: string | null;
}

interface ProfileFeedInteraction {
  interaction_type: 'comment' | 'like';
  post_slug: string;
  body: string | null;
  created_at: string;
}

export type ProfileFeedItem =
  | {
      type: 'published';
      date: string;
      post: NewsItem;
    }
  | {
      type: ProfileFeedInteraction['interaction_type'];
      date: string;
      interaction: ProfileFeedInteraction;
      post?: NewsItem;
    };

function initialsFromName(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

export function ProfileActivityFeed({
  profile,
  items,
  className = '',
  showRail = true,
}: {
  profile: ProfileFeedProfile;
  items: ProfileFeedItem[];
  className?: string;
  showRail?: boolean;
}) {
  const [visibleCount, setVisibleCount] = useState(10);
  const profileMeta = profile.job_title || 'Perfil AS Noticias';
  const visibleItems = useMemo(() => items.slice(0, visibleCount), [items, visibleCount]);
  const hasMore = visibleCount < items.length;
  const railClassName = showRail
    ? 'before:absolute before:bottom-0 before:left-9 before:top-0 before:w-px before:bg-background-200 md:before:left-12'
    : '';

  return (
		    <section className={`relative mx-auto flex min-h-[calc(100vh-220px)] w-full max-w-[780px] flex-1 self-stretch px-4 md:min-h-[calc(100vh-180px)] md:px-6 ${railClassName} ${className}`}>
      {items.length ? (
        <div className="relative flex min-h-full w-full flex-1 flex-col py-12 md:py-16">
          {visibleItems.map((feedItem, index) => {
            const isPublished = feedItem.type === 'published';
            const interaction = isPublished ? null : feedItem.interaction;
            const item = isPublished ? feedItem.post : feedItem.post;
            const href = item ? getNewsAccessPath(item) : `/noticia/${interaction?.post_slug || ''}`;
            const actionLabel = isPublished
              ? 'Publicou uma matéria'
              : feedItem.type === 'comment'
                ? 'Comentou em uma matéria'
                : 'Curtiu uma matéria';
            const icon = isPublished ? 'ri-news-line' : feedItem.type === 'comment' ? 'ri-chat-3-line' : 'ri-heart-fill';
            const color = isPublished ? 'bg-foreground-950' : feedItem.type === 'comment' ? 'bg-accent-500' : 'bg-red-600';

            return (
              <article key={`${feedItem.type}-${item?.id || interaction?.post_slug}-${feedItem.date}-${index}`} className="relative mb-5 pl-12 last:mb-0 md:pl-14">
                <span className={`absolute left-0 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full border-4 border-background-50 ${color} text-background-50 md:left-1`}>
                  <i className={icon} />
                </span>
                <div className="overflow-hidden rounded-xl border border-background-200 bg-background-50">
                  <div className="flex items-center justify-between gap-3 border-b border-background-200 px-4 py-3">
                    <div className="group/profile relative flex min-w-0 items-center gap-3">
                      <Link to={`/@${profile.slug}`} className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-background-100 text-xs font-bold text-foreground-500 ring-1 ring-background-200 transition hover:ring-accent-500">
                        {profile.avatar_url ? <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : initialsFromName(profile.display_name)}
                      </Link>
                      <div className="min-w-0">
                        <Link to={`/@${profile.slug}`} className="block truncate text-sm font-bold text-foreground-950 hover:text-accent-700">{profile.display_name}</Link>
                        <p className="truncate text-xs text-foreground-500">
                          <span className="font-semibold">{profileMeta}</span>
                          <span className="mx-1.5 text-foreground-300">—</span>
                          <span className="font-medium">{actionLabel}</span>
                        </p>
                      </div>
                      <div className="pointer-events-none absolute left-0 top-12 z-20 hidden w-[min(320px,calc(100vw-48px))] rounded-lg border border-background-200 bg-background-50 p-3 text-left shadow-xl group-hover/profile:block">
                        <div className="flex items-center gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-background-100 text-xs font-bold text-foreground-500 ring-1 ring-background-200">
                            {profile.avatar_url ? <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : initialsFromName(profile.display_name)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-foreground-950">{profile.display_name}</p>
                            <p className="truncate text-xs text-foreground-500">@{profile.slug} · {profileMeta}</p>
                          </div>
                        </div>
                        {profile.bio && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-foreground-500">{profile.bio}</p>}
                      </div>
                    </div>
                    <time className="shrink-0 text-right text-xs text-foreground-400">{new Date(feedItem.date).toLocaleDateString('es-ES')}</time>
                  </div>
                  {interaction?.body && (
                    <blockquote className="border-b border-background-200 px-4 py-4 text-sm leading-relaxed text-foreground-700">
                      {interaction.body}
                    </blockquote>
                  )}
                  <Link to={href} className="grid gap-4 p-4 transition hover:bg-background-100 md:grid-cols-[180px_minmax(0,1fr)]">
                    {item?.imageUrl && (
                      <img src={item.imageUrl} alt="" className="aspect-video w-full rounded-lg object-cover" loading="lazy" />
                    )}
                    <span className="min-w-0">
                      <span className="block font-heading text-lg font-bold leading-snug text-foreground-950">{item?.title || interaction?.post_slug.replace(/-/g, ' ')}</span>
                      {item?.summary && <span className="mt-2 line-clamp-2 block text-sm leading-relaxed text-foreground-500">{item.summary}</span>}
                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-accent-700">
                        Abrir matéria
                        <i className="ri-arrow-right-line" />
                      </span>
                    </span>
                  </Link>
                </div>
              </article>
            );
          })}

          {hasMore && (
            <div className="flex justify-center px-4 py-5">
              <button
                type="button"
                onClick={() => setVisibleCount((current) => Math.min(current + 10, items.length))}
                className="inline-flex items-center gap-2 text-sm font-bold text-accent-700 underline-offset-4 hover:text-accent-800 hover:underline"
              >
                Ver mais
                <i className="ri-arrow-down-line" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="relative flex min-h-full w-full flex-1 items-center justify-center py-16">
          <div className="rounded-xl border border-background-200 bg-background-50 p-8 text-center text-sm text-foreground-500">
            Nenhuma atividade pública ainda.
          </div>
        </div>
      )}
    </section>
  );
}
