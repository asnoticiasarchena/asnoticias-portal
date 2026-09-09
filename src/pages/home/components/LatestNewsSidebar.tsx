import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getRelativeTime } from '@/lib/timeUtils';
import { AdSenseUnit } from '@/components/feature/AdSense';
import { ADSENSE_SLOTS } from '@/lib/adsense';
import { supabase } from '@/lib/supabase';
import NewsImage from '@/components/feature/NewsImage';
import { getFormCategoryLabel } from '@/lib/brand';

interface TopPostMetric {
  id?: string;
  slug: string;
  title: string;
  category: string;
  published_at?: string;
  image_url?: string;
  image_alt?: string;
  views_count: number;
  likes_count: number;
  comments_count: number;
  score: number;
}

function StoryList({ title, stories }: { title: string; stories: TopPostMetric[] }) {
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
              key={news.id || news.slug}
              to={`/noticia/${news.slug}`}
              className="group grid min-h-[92px] grid-cols-[92px_minmax(0,1fr)] overflow-hidden rounded-md border border-background-200 bg-background-50 transition-colors hover:border-accent-300 hover:bg-background-100/60"
              title={news.title}
            >
              <span className="relative block aspect-square w-[92px] overflow-hidden bg-background-100">
                <NewsImage
                  src={news.image_url}
                  alt={news.image_alt || news.title}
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
                  {news.published_at ? ` · ${getRelativeTime(news.published_at)}` : ''}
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
  const [weekStories, setWeekStories] = useState<TopPostMetric[]>([]);
  const [weekMetricsLoaded, setWeekMetricsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadTopPosts = async () => {
      const week = await supabase.rpc('get_public_top_posts', { p_days: 7, p_limit: 10 });
      if (cancelled) return;
      setWeekMetricsLoaded(true);

      if (!week.error) {
        setWeekStories(((week.data || []) as TopPostMetric[]).filter((row) => row.slug && row.title).slice(0, 5));
      }
    };

    void loadTopPosts();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <aside className="w-full shrink-0 lg:w-[320px] xl:w-[340px]" aria-label="Noticias destacadas">
      <div className="lg:sticky lg:top-24">
        <AdSenseUnit
          slot={ADSENSE_SLOTS.homeSidebar}
          className="mb-6 text-center"
          adClassName="mx-auto"
          format={null}
          responsive={false}
          style={{ display: 'inline-block', width: 320, height: 320, minHeight: 320 }}
        />
        <StoryList title="Noticias más leídas de la semana" stories={weekMetricsLoaded ? weekStories : []} />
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
