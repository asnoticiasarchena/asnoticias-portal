import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getRelativeTime, getNewsTimeScore } from '@/lib/timeUtils';
import { useNewsItems } from '@/hooks/useNewsItems';
import { getNewsAccessPath, isHomeHeroContent } from '@/lib/premium';
import { AdSenseUnit } from '@/components/feature/AdSense';
import { ADSENSE_SLOTS } from '@/lib/adsense';
import { supabase } from '@/lib/supabase';
import NewsImage from '@/components/feature/NewsImage';
import { getFormCategoryLabel } from '@/lib/brand';

interface TopPostMetric {
  slug: string;
  views_count: number;
  likes_count: number;
  comments_count: number;
  score: number;
}

function rankStories(newsItems, rankedSlugs: string[], limit: number) {
  return newsItems
    .filter(isHomeHeroContent)
    .slice()
    .sort((a, b) => {
      const aRank = rankedSlugs.indexOf(a.slug || a.id);
      const bRank = rankedSlugs.indexOf(b.slug || b.id);
      if (aRank !== -1 || bRank !== -1) {
        if (aRank === -1) return 1;
        if (bRank === -1) return -1;
        return aRank - bRank;
      }
      const featuredScore = Number(Boolean(b.isFeatured)) - Number(Boolean(a.isFeatured));
      if (featuredScore !== 0) return featuredScore;
      return getNewsTimeScore(a) - getNewsTimeScore(b);
    })
    .slice(0, limit);
}

function StoryList({ title, stories }: { title: string; stories: ReturnType<typeof rankStories> }) {
  return (
    <section className="mb-7" aria-label={title}>
      <div className="mb-4 flex items-center justify-between">
        <h4 className="font-heading text-base font-bold text-foreground-950">
          {title}
        </h4>
      </div>
      <nav aria-label={title}>
        <div className="space-y-2.5">
          {stories.map((news, index) => (
            <Link
              key={news.id}
              to={getNewsAccessPath(news)}
              className="group grid min-h-[92px] grid-cols-[92px_minmax(0,1fr)] overflow-hidden rounded-md border border-background-200 bg-background-50 transition-colors hover:border-accent-300 hover:bg-background-100/60"
              title={news.title}
            >
              <span className="relative block aspect-square w-[92px] overflow-hidden bg-background-100">
                <NewsImage
                  src={news.imageUrl}
                  alt={news.imageAlt || news.title}
                  className="h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
                  loading="lazy"
                />
                <span className="absolute left-0 top-0 rounded-br-md bg-accent-600 px-2 py-1 font-heading text-[10px] font-bold leading-none text-background-50 shadow-sm">
                  #{index + 1}
                </span>
              </span>
              <span className="flex min-w-0 flex-col justify-center px-3 py-2">
                <span className="line-clamp-2 block text-xs font-bold leading-snug text-foreground-950 transition-colors group-hover:text-accent-600">
                  {news.title}
                </span>
                <span className="mt-1 block text-[10px] font-semibold text-foreground-400">
                  {getFormCategoryLabel(news.category)}
                  {news.publishedAt ? ` · ${getRelativeTime(news.publishedAt)}` : ''}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </nav>
    </section>
  );
}

export default function LatestNewsSidebar() {
  const { newsItems } = useNewsItems();
  const [weekSlugs, setWeekSlugs] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;

    const loadTopPosts = async () => {
      const week = await supabase.rpc('get_public_top_posts', { p_days: 7, p_limit: 8 });
      if (cancelled) return;

      if (!week.error) {
        setWeekSlugs(((week.data || []) as TopPostMetric[]).map((row) => row.slug));
      }
    };

    void loadTopPosts();
    return () => {
      cancelled = true;
    };
  }, []);

  const weekStories = useMemo(() => rankStories(newsItems, weekSlugs, 5), [newsItems, weekSlugs]);

  return (
    <aside className="w-full shrink-0 lg:w-[320px] xl:w-[340px]" aria-label="Noticias destacadas">
      <div className="lg:sticky lg:top-24">
        <AdSenseUnit slot={ADSENSE_SLOTS.homeSidebar} className="mb-6" />
        <StoryList title="Noticias más leídas de la semana" stories={weekStories} />
        <Link
          to="/noticias"
          className="mt-3 flex items-center gap-1 py-2 text-sm font-bold text-foreground-500 transition-colors hover:text-foreground-700"
        >
          Ver todas las noticias
          <i className="ri-arrow-right-line text-xs"></i>
        </Link>
      </div>
    </aside>
  );
}
