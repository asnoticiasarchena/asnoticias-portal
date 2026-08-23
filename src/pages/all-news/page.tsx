import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '@/components/feature/Navbar';
import Footer from '@/pages/home/components/Footer';
import type { NewsItem } from '@/mocks/newsData';
import { getRelativeTime, getNewsTimeScore } from '@/lib/timeUtils';
import { useNewsItems } from '@/hooks/useNewsItems';
import EditorialEditLink from '@/components/feature/EditorialEditLink';
import { getNewsAccessPath, isGeneralNewsContent } from '@/lib/premium';
import BreakingNewsBadge from '@/components/feature/BreakingNewsBadge';
import NewsImage from '@/components/feature/NewsImage';

const ITEMS_PER_PAGE = 20;

export default function AllNewsPage() {
  const { newsItems } = useNewsItems();
  const [currentPage, setCurrentPage] = useState(1);

  // Mantiene la lectura arriba al cambiar de página dentro de /noticias.
  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [currentPage]);

  const allItems = newsItems.filter(isGeneralNewsContent).sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b));
  const totalPages = Math.ceil(allItems.length / ITEMS_PER_PAGE);

  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const pageItems: NewsItem[] = allItems.slice(startIndex, endIndex);

  const goToPage = (page: number) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  const getPageNumbers = (): (number | 'dots')[] => {
    const pages: (number | 'dots')[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (currentPage > 3) pages.push('dots');
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (currentPage < totalPages - 2) pages.push('dots');
      pages.push(totalPages);
    }
    return pages;
  };

  return (
    <div className="min-h-screen bg-background-50">
      <header>
        <Navbar isHome={false} />
      </header>

      <main className="w-full">
        <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-10 md:py-14">
          {/* Page title */}
          <div className="flex items-center justify-between mb-8">
            <h1 className="font-heading text-2xl md:text-3xl text-foreground-950">
              Todas las noticias
            </h1>
            <span className="text-sm text-foreground-400">
              {allItems.length} noticias · Página {currentPage} de {totalPages}
            </span>
          </div>

          {/* News list */}
          <div className="flex flex-col divide-y divide-background-200/50">
            {pageItems.map((item: NewsItem) => (
              <article key={item.id}>
                <Link
                  to={getNewsAccessPath(item)}
                  className="group flex flex-col sm:flex-row gap-4 sm:gap-5 py-5 hover:bg-background-100/50 transition-colors -mx-2 px-2"
                  title={`Leer noticia completa: ${item.title}`}
                >
                  <div className="relative w-full sm:w-[200px] md:w-[260px] rounded-lg overflow-hidden shrink-0 aspect-video">
                    <NewsImage
                      src={item.imageUrl}
                      alt={item.title}
                      title={`${item.title} — AS Noticias`}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      loading="lazy"
                    />
                    {item.isBreaking && <BreakingNewsBadge compact className="absolute left-3 top-3" />}
                    <EditorialEditLink news={item} />
                  </div>
                  <div className="flex flex-col justify-center flex-1 min-w-0">
                    <h3 className="font-heading text-base md:text-lg text-foreground-950 leading-snug mb-2 group-hover:text-accent-600 transition-colors">
                      {item.title}
                    </h3>
                    <p className="text-foreground-500 text-sm leading-relaxed line-clamp-2">
                      {item.summary}
                    </p>
                    <div className="flex items-center gap-3 mt-3">
                      <span className="text-xs text-foreground-400 flex items-center gap-1">
                        <i className="ri-user-line"></i>
                        {item.author}
                      </span>
                      <span className="text-xs text-foreground-400 flex items-center gap-1">
                        <i className="ri-time-line"></i>
                        {item.publishedAt ? getRelativeTime(item.publishedAt) : item.time}
                      </span>
                      <EditorialEditLink news={item} variant="inline" />
                    </div>
                  </div>
                </Link>
              </article>
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <nav className="flex items-center justify-center gap-2 mt-10" aria-label="Paginación de noticias">
              <button
                onClick={() => goToPage(currentPage - 1)}
                disabled={currentPage === 1}
                className="w-10 h-10 rounded-lg flex items-center justify-center text-foreground-500 hover:bg-background-100 hover:text-foreground-900 transition-all disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Página anterior"
              >
                <i className="ri-arrow-left-s-line text-lg"></i>
              </button>

              {getPageNumbers().map((page, idx) =>
                page === 'dots' ? (
                  <span key={`dots-${idx}`} className="w-10 h-10 flex items-center justify-center text-foreground-400 text-sm">
                    ...
                  </span>
                ) : (
                  <button
                    key={page}
                    onClick={() => goToPage(page)}
                    className={`w-10 h-10 rounded-lg flex items-center justify-center text-sm font-medium transition-all cursor-pointer ${
                      page === currentPage
                        ? 'bg-accent-500 text-background-50'
                        : 'text-foreground-500 hover:bg-background-100 hover:text-foreground-900'
                    }`}
                    aria-label={`Ir a la página ${page}`}
                    aria-current={page === currentPage ? 'page' : undefined}
                  >
                    {page}
                  </button>
                )
              )}

              <button
                onClick={() => goToPage(currentPage + 1)}
                disabled={currentPage === totalPages}
                className="w-10 h-10 rounded-lg flex items-center justify-center text-foreground-500 hover:bg-background-100 hover:text-foreground-900 transition-all disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Página siguiente"
              >
                <i className="ri-arrow-right-s-line text-lg"></i>
              </button>
            </nav>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}
