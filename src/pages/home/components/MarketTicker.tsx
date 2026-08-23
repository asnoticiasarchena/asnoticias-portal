import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { getNewsTimeScore } from '@/lib/timeUtils';
import { getNewsPathById } from '@/lib/newsUrls';
import { useNewsItems } from '@/hooks/useNewsItems';
import BreakingNewsBadge from '@/components/feature/BreakingNewsBadge';

export default function MarketTicker() {
  const { newsItems, latestNewsItems } = useNewsItems();
  const newsScrollRef = useRef<HTMLDivElement>(null);
  const newsById = useMemo(() => new Map(newsItems.map((item) => [item.id, item])), [newsItems]);
  const latestNews = latestNewsItems
    .slice()
    .sort((a, b) => getNewsTimeScore(a as { publishedAt?: string; time?: string; priority?: number }) - getNewsTimeScore(b as { publishedAt?: string; time?: string; priority?: number }))
    .slice(0, 14);

  useEffect(() => {
    const container = newsScrollRef.current;
    if (!container || latestNews.length === 0) return;

    const isMobile = window.matchMedia('(max-width: 768px)').matches || 'ontouchstart' in window;
    if (isMobile) return;

    let animationId: number;
    let scrollPos = 0;
    const speed = 0.4;

    const animate = () => {
      scrollPos += speed;
      if (scrollPos >= container.scrollWidth / 2) {
        scrollPos = 0;
      }
      container.scrollLeft = scrollPos;
      animationId = requestAnimationFrame(animate);
    };

    animationId = requestAnimationFrame(animate);

    return () => cancelAnimationFrame(animationId);
  }, [latestNews.length]);

  if (latestNews.length === 0) return null;

  return (
    <div className="w-full overflow-hidden bg-black">
      <div className="relative bg-accent-500/10">
        <div className="flex items-center">
          <div className="z-10 flex shrink-0 items-center gap-1.5 bg-accent-500 px-4 py-2 text-background-50">
            <i className="ri-flashlight-line text-sm"></i>
            <span className="whitespace-nowrap text-xs font-bold uppercase tracking-wider">Últimas</span>
          </div>
          <div className="relative flex-1 overflow-hidden">
            <div
              ref={newsScrollRef}
              className="scrollbar-hide flex overflow-x-auto py-2 md:overflow-x-hidden"
            >
              <div className="flex shrink-0 gap-0">
                {[...latestNews, ...latestNews].map((news, index) => {
                  const fullNews = newsById.get(news.newsId);
                  return (
                    <Link
                      key={`${news.id}-${index}`}
                      to={getNewsPathById(newsItems, news.newsId)}
                      className="flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap px-5 text-xs text-white/90 transition-colors hover:text-white"
                      title={news.title}
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400"></span>
                      {fullNews?.isBreaking && <BreakingNewsBadge compact />}
                      {news.title}
                    </Link>
                  );
                })}
              </div>
            </div>
            <div className="pointer-events-none absolute bottom-0 left-0 top-0 w-8 bg-gradient-to-r from-black to-transparent"></div>
            <div className="pointer-events-none absolute bottom-0 right-0 top-0 w-8 bg-gradient-to-r from-transparent to-black"></div>
          </div>
        </div>
      </div>
    </div>
  );
}
