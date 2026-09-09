import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { NewsItem } from '@/mocks/newsData';
import { getNewsTimeScore } from '@/lib/timeUtils';
import { useNewsItems } from '@/hooks/useNewsItems';
import EditorialEditLink from '@/components/feature/EditorialEditLink';
import { getNewsAccessPath, isGeneralNewsContent } from '@/lib/premium';
import BreakingNewsBadge from '@/components/feature/BreakingNewsBadge';
import NewsImage from '@/components/feature/NewsImage';
import { getFormCategoryLabel } from '@/lib/brand';
import { AdSenseUnit } from '@/components/feature/AdSense';
import { ADSENSE_LAYOUT_KEYS, ADSENSE_SLOTS } from '@/lib/adsense';
import { postToNewsItem, type DatabasePost } from '@/lib/postMapper';

interface NewsGridProps {
  activeCategory: string;
}

function getNewsLink(news: NewsItem): string {
  return getNewsAccessPath(news);
}

export default function NewsGrid({ activeCategory }: NewsGridProps) {
  const { newsItems } = useNewsItems();
  const [categoryNewsItems, setCategoryNewsItems] = useState<NewsItem[]>([]);
  const [categoryTotal, setCategoryTotal] = useState(0);
  const [categoryLoading, setCategoryLoading] = useState(false);

  useEffect(() => {
    if (activeCategory === 'todos') {
      setCategoryNewsItems([]);
      setCategoryTotal(0);
      setCategoryLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    async function loadCategoryPreview() {
      setCategoryLoading(true);
      try {
        const params = new URLSearchParams({
          category: activeCategory,
          limit: '5',
          offset: '0',
          view: 'summary',
          fresh: String(Date.now()),
        });
        const response = await fetch(`/api/public-posts?${params.toString()}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`category ${response.status}`);
        const payload = await response.json() as { posts?: DatabasePost[]; total?: number };
        setCategoryNewsItems((payload.posts || []).map(postToNewsItem).filter(isGeneralNewsContent));
        setCategoryTotal(Number(payload.total || 0));
      } catch {
        if (!controller.signal.aborted) {
          setCategoryNewsItems([]);
          setCategoryTotal(0);
        }
      } finally {
        if (!controller.signal.aborted) setCategoryLoading(false);
      }
    }
    void loadCategoryPreview();
    return () => controller.abort();
  }, [activeCategory]);

  const homeNewsItems = newsItems.filter(isGeneralNewsContent).sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b));
  const filteredNews: NewsItem[] = activeCategory === 'todos'
    ? [
        ...homeNewsItems.filter((item) => item.isFeatured),
        ...homeNewsItems.filter((item) => !item.isFeatured),
      ]
    : categoryNewsItems.length || categoryLoading
      ? categoryNewsItems
      : homeNewsItems.filter((item: NewsItem) => item.category === activeCategory).slice(0, 5);

  const limitedNews = filteredNews.slice(0, activeCategory === 'todos' ? 15 : 5);

  const gridNews = limitedNews;
  const categoryLabel = activeCategory === 'todos' ? '' : getFormCategoryLabel(activeCategory);
  const selectedCategoryHasMore = activeCategory !== 'todos'
    ? categoryTotal > gridNews.length || homeNewsItems.filter((item) => item.category === activeCategory).length > gridNews.length
    : false;

  return (
    <div className="flex-1 min-w-0">
      {/* News grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        {gridNews.map((news: NewsItem, index) => (
          <Fragment key={news.id}>
            <article className="bg-background-50 border border-background-200/70 rounded-xl overflow-hidden transition-all hover:border-background-300">
              <Link
                to={getNewsLink(news)}
                className="group block"
                title={`Leer noticia completa: ${news.title}`}
              >
                <div className="relative aspect-video">
                  <NewsImage
                    src={news.imageUrl}
                    alt={news.title}
                    title={`${news.title} — AS Noticias ${getFormCategoryLabel(news.category)}`}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    loading="lazy"
                  />
                  {news.isBreaking && <BreakingNewsBadge compact className="absolute left-3 top-3" />}
                  <EditorialEditLink news={news} />
                </div>
                <div className="p-4">
                  <h4 className="font-heading text-base font-bold md:text-lg text-foreground-950 mb-2 group-hover:text-accent-600 transition-colors leading-snug line-clamp-3">
                    {news.title}
                  </h4>
                  <p className="text-foreground-600 text-xs md:text-sm leading-relaxed line-clamp-2">{news.summary}</p>
                </div>
              </Link>
            </article>
            {activeCategory === 'todos' && index === 3 && (
              <AdSenseUnit
                slot={ADSENSE_SLOTS.homeFeed}
                className="sm:col-span-2"
                adClassName="rounded-xl"
                format="fluid"
                layoutKey={ADSENSE_LAYOUT_KEYS.inFeed}
                responsive={false}
              />
            )}
          </Fragment>
        ))}
      </div>

      {activeCategory !== 'todos' && categoryLoading && gridNews.length === 0 && (
        <div className="min-h-[260px] text-center py-16" role="status">
          <i className="ri-loader-4-line mx-auto block animate-spin text-2xl text-accent-700" />
          <p className="mt-3 text-sm font-semibold text-foreground-500">Cargando noticias...</p>
        </div>
      )}

      {!categoryLoading && filteredNews.length === 0 && (
        <div className="min-h-[360px] text-center py-20" role="status">
          <div className="w-16 h-16 mx-auto mb-4 bg-background-100 rounded-full flex items-center justify-center">
            <i className="ri-news-line text-2xl text-foreground-400"></i>
          </div>
          <p className="text-foreground-500 text-lg">No hay noticias aquí.</p>
          <p className="text-foreground-400 text-sm mt-1">Vuelve más tarde para consultar las novedades.</p>
        </div>
      )}

      {activeCategory === 'todos' && filteredNews.length > gridNews.length && (
        <div className="mt-8 flex justify-center">
          <Link
            to="/destaques"
            className="inline-flex items-center gap-2 rounded-full border border-background-300 bg-background-50 px-5 py-3 text-sm font-bold text-foreground-700 transition-colors hover:border-accent-400 hover:text-accent-700"
          >
            Ver más destacados
            <i className="ri-arrow-right-line" />
          </Link>
        </div>
      )}

      {activeCategory !== 'todos' && selectedCategoryHasMore && (
        <div className="mb-8 mt-8 flex justify-center md:mb-10 lg:mb-12">
          <Link
            to={`/noticias?categoria=${encodeURIComponent(activeCategory)}`}
            className="inline-flex items-center gap-2 rounded-full border border-background-300 bg-background-50 px-5 py-3 text-sm font-bold text-foreground-700 transition-colors hover:border-accent-400 hover:text-accent-700"
          >
            Ver más de {categoryLabel}
            <i className="ri-arrow-right-line" />
          </Link>
        </div>
      )}
    </div>
  );
}
