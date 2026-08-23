import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useNewsItems } from '@/hooks/useNewsItems';
import { getNewsAccessPath } from '@/lib/premium';
import { getNewsTimeScore } from '@/lib/timeUtils';
import { supabase } from '@/lib/supabase';
import { getFormCategoryLabel } from '@/lib/brand';

interface DailyTopPostMetric {
  slug: string;
  views_count: number;
  likes_count: number;
  comments_count: number;
  score: number;
}

export default function MaisLidas() {
  const { newsItems } = useNewsItems();
  const [dailyMetricSlugs, setDailyMetricSlugs] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;

    const loadDailyTopPosts = async () => {
      const { data, error } = await supabase.rpc('get_public_top_posts', { p_days: 1, p_limit: 10 });
      if (cancelled || error) return;

      const rows = (data || []) as DailyTopPostMetric[];
      setDailyMetricSlugs(rows.map((row) => row.slug));
    };

    void loadDailyTopPosts();
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleItems = useMemo(() => newsItems
    .filter((item) => item.category !== 'opiniao')
    .slice()
    .sort((a, b) => {
      const aRank = dailyMetricSlugs.indexOf(a.slug || a.id);
      const bRank = dailyMetricSlugs.indexOf(b.slug || b.id);
      if (aRank !== -1 || bRank !== -1) {
        if (aRank === -1) return 1;
        if (bRank === -1) return -1;
        return aRank - bRank;
      }
      return getNewsTimeScore(a) - getNewsTimeScore(b);
    })
    .slice(0, 10), [dailyMetricSlugs, newsItems]);
  const columns = [visibleItems.slice(0, 5), visibleItems.slice(5, 10)];

  return (
    <section className="w-full bg-background-50" aria-label="Notícias mais lidas">
      <div className="max-w-[1400px] mx-auto px-4 md:px-6 py-12 md:py-16">
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 flex items-center justify-center rounded-full bg-secondary-100 text-secondary-700">
              <i className="ri-fire-line text-lg"></i>
            </div>
            <div>
              <h2 className="font-heading text-xl md:text-2xl font-bold text-foreground-950">
                Mais lidas do dia
              </h2>
              <p className="text-foreground-500 text-sm">As matérias com maior leitura hoje</p>
            </div>
          </div>
          <Link
            to="/noticias"
            className="hidden md:flex items-center gap-1.5 text-sm font-semibold text-foreground-600 hover:text-accent-600 transition-colors whitespace-nowrap cursor-pointer"
          >
            Ver todas
            <i className="ri-arrow-right-line"></i>
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-5">
          {columns.map((column, columnIndex) => (
            <div key={columnIndex} className="grid grid-cols-1 gap-3">
              {column.map((item, itemIndex) => {
                const position = columnIndex * 5 + itemIndex + 1;

                return (
                  <Link
                    key={item.id}
                    to={getNewsAccessPath(item)}
                    className="group flex items-start gap-4 p-4 rounded-lg bg-background-50 border border-background-200/70 hover:border-accent-300/50 hover:bg-background-100/80 transition-all cursor-pointer"
                  >
                    <span className={`font-heading text-2xl md:text-3xl font-bold tabular-nums shrink-0 w-9 text-right ${
                      position <= 3 ? 'text-accent-500' : 'text-foreground-300'
                    }`}>
                      {String(position).padStart(2, '0')}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-[10px] font-semibold text-secondary-600 bg-secondary-100 px-2 py-0.5 rounded-full whitespace-nowrap">
                          {getFormCategoryLabel(item.category)}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-foreground-900 group-hover:text-accent-600 transition-colors leading-snug line-clamp-2">
                        {item.title}
                      </h3>
                    </div>
                  </Link>
                );
              })}
            </div>
          ))}
        </div>

        <div className="mt-6 text-center md:hidden">
          <Link
            to="/noticias"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground-600 hover:text-accent-600 transition-colors whitespace-nowrap cursor-pointer"
          >
            Ver todas as notícias
            <i className="ri-arrow-right-line"></i>
          </Link>
        </div>
      </div>
    </section>
  );
}
