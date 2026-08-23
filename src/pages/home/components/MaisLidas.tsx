import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useNewsItems } from '@/hooks/useNewsItems';
import { getNewsAccessPath } from '@/lib/premium';
import { getNewsTimeScore } from '@/lib/timeUtils';
import { supabase } from '@/lib/supabase';
import { getFormCategoryLabel } from '@/lib/brand';

interface WeeklyTopPostMetric {
  slug: string;
  views_count: number;
  likes_count: number;
  comments_count: number;
  score: number;
}

export default function MaisLidas() {
  const { newsItems } = useNewsItems();
  const [weeklyMetricSlugs, setWeeklyMetricSlugs] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;

    const loadWeeklyTopPosts = async () => {
      const { data, error } = await supabase.rpc('get_public_top_posts', { p_days: 7, p_limit: 10 });
      if (cancelled || error) return;

      const rows = (data || []) as WeeklyTopPostMetric[];
      setWeeklyMetricSlugs(rows.map((row) => row.slug));
    };

    void loadWeeklyTopPosts();
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleItems = useMemo(() => newsItems
    .filter((item) => item.category !== 'opiniao')
    .slice()
    .sort((a, b) => {
      const aRank = weeklyMetricSlugs.indexOf(a.slug || a.id);
      const bRank = weeklyMetricSlugs.indexOf(b.slug || b.id);
      if (aRank !== -1 || bRank !== -1) {
        if (aRank === -1) return 1;
        if (bRank === -1) return -1;
        return aRank - bRank;
      }
      return getNewsTimeScore(a) - getNewsTimeScore(b);
    })
    .slice(0, 10), [weeklyMetricSlugs, newsItems]);
  return (
    <section className="w-full border-y border-background-200 bg-background-50" aria-label="Noticias más leídas de la semana">
      <div className="py-12 md:py-16">
        <div className="mx-auto max-w-[1400px] px-4 md:px-6">
          <div className="mb-5 flex items-end justify-between gap-4">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="font-heading text-xl md:text-2xl font-bold text-foreground-950">
                Noticias más leídas de la semana
              </h2>
              <p className="mt-1 text-sm text-foreground-500">Lecturas destacadas de los últimos siete días</p>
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
        </div>

        <div className="w-full border-t border-background-200" aria-hidden="true"></div>

        <div className="mx-auto max-w-[1400px] px-4 pt-5 md:px-6">
          <div className="grid overflow-hidden border-x border-background-200/70 md:grid-cols-2">
            {[visibleItems.slice(0, 5), visibleItems.slice(5, 10)].filter((columnItems) => columnItems.length > 0).map((columnItems, columnIndex) => (
              <div key={columnIndex} className={columnIndex === 0 ? 'md:border-r md:border-background-200/70' : ''}>
                {columnItems.map((item, itemIndex) => {
                  const position = columnIndex * 5 + itemIndex + 1;
                  const highlighted = position <= 3;

                  return (
                    <Link
                      key={item.id}
                      to={getNewsAccessPath(item)}
                      className="group flex min-h-[112px] items-start gap-3 border-b border-background-200/70 bg-background-50 p-3 transition-colors hover:bg-background-100/70 md:min-h-[104px] md:gap-4 md:p-4"
                    >
                      <span className={`shrink-0 font-heading text-xl font-bold leading-none tabular-nums transition-colors md:text-2xl ${
                        highlighted ? 'text-[#087ea4]' : 'text-foreground-300 group-hover:text-[#087ea4]'
                      }`}>
                        {String(position).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold leading-snug text-foreground-950 transition-colors group-hover:text-accent-700 md:text-[15px]">
                          {item.title}
                        </h3>
                        <p className="mt-2 text-xs font-semibold text-foreground-400">
                          {getFormCategoryLabel(item.category)}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="mt-6 text-center md:hidden">
          <Link
            to="/noticias"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground-600 hover:text-accent-600 transition-colors whitespace-nowrap cursor-pointer"
          >
          Ver todas las noticias
            <i className="ri-arrow-right-line"></i>
          </Link>
        </div>
      </div>
    </section>
  );
}
