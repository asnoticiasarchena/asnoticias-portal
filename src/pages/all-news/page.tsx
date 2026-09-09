import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Navbar from '@/components/feature/Navbar';
import Footer from '@/pages/home/components/Footer';
import { categories, type NewsItem } from '@/mocks/newsData';
import { getRelativeTime } from '@/lib/timeUtils';
import EditorialEditLink from '@/components/feature/EditorialEditLink';
import { getNewsAccessPath, isGeneralNewsContent } from '@/lib/premium';
import BreakingNewsBadge from '@/components/feature/BreakingNewsBadge';
import NewsImage from '@/components/feature/NewsImage';
import { getFormCategoryLabel } from '@/lib/brand';
import { postToNewsItem, type DatabasePost } from '@/lib/postMapper';

const ITEMS_PER_PAGE = 20;

export default function AllNewsPage() {
  const [searchParams] = useSearchParams();
  const [currentPage, setCurrentPage] = useState(1);
  const [pageItems, setPageItems] = useState<NewsItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const requestedCategory = searchParams.get('categoria') || '';
  const selectedCategory = categories.find((category) => category.slug === requestedCategory);
  const activeCategory = selectedCategory?.slug || 'todos';

  // Mantiene la lectura arriba al cambiar de página dentro de /noticias.
  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeCategory]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadPage() {
      setLoading(true);
      setLoadError('');
      try {
        const params = new URLSearchParams({
          limit: String(ITEMS_PER_PAGE),
          offset: String((currentPage - 1) * ITEMS_PER_PAGE),
          view: 'summary',
          fresh: String(Date.now()),
        });
        if (activeCategory !== 'todos') params.set('category', activeCategory);
        const response = await fetch(`/api/public-posts?${params.toString()}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`posts ${response.status}`);
        const payload = await response.json() as { posts?: DatabasePost[]; total?: number };
        const items = (payload.posts || []).map(postToNewsItem).filter(isGeneralNewsContent);
        setPageItems(items);
        setTotalItems(Number(payload.total || 0));
      } catch (error) {
        if (controller.signal.aborted) return;
        setPageItems([]);
        setTotalItems(0);
        setLoadError('No se pudieron cargar las noticias ahora.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadPage();
    return () => controller.abort();
  }, [activeCategory, currentPage, reloadToken]);

  const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE);
  const safeCurrentPage = Math.min(currentPage, Math.max(totalPages, 1));
  const pageTitle = selectedCategory ? `Noticias de ${getFormCategoryLabel(selectedCategory.slug)}` : 'Todas las noticias';
  const pageCountLabel = selectedCategory
    ? `${totalItems} ${totalItems === 1 ? 'noticia' : 'noticias'} de ${getFormCategoryLabel(selectedCategory.slug)}`
    : `${totalItems} noticias`;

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
      if (safeCurrentPage > 3) pages.push('dots');
      const start = Math.max(2, safeCurrentPage - 1);
      const end = Math.min(totalPages - 1, safeCurrentPage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (safeCurrentPage < totalPages - 2) pages.push('dots');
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
          <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-heading text-2xl md:text-3xl text-foreground-950">
                {pageTitle}
              </h1>
              {selectedCategory && (
                <Link
                  to="/noticias"
                  className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-foreground-500 transition-colors hover:text-accent-700"
                >
                  Ver todas las noticias
                  <i className="ri-arrow-right-line text-xs" aria-hidden="true"></i>
                </Link>
              )}
            </div>
            <span className="text-sm text-foreground-400">
              {pageCountLabel} · Página {safeCurrentPage} de {Math.max(totalPages, 1)}
            </span>
          </div>

          {/* News list */}
          {loading && (
            <div className="rounded-xl border border-background-200 bg-white px-5 py-14 text-center">
              <i className="ri-loader-4-line mx-auto block animate-spin text-2xl text-accent-700" />
              <p className="mt-3 text-sm font-semibold text-foreground-600">Cargando noticias...</p>
            </div>
          )}

          {!loading && loadError && (
            <div className="rounded-xl border border-red-100 bg-red-50 px-5 py-14 text-center">
              <p className="text-lg font-semibold text-red-700">{loadError}</p>
              <button
                type="button"
                onClick={() => setReloadToken((value) => value + 1)}
                className="mt-3 inline-flex text-sm font-bold text-red-700 hover:text-red-900"
              >
                Intentar de nuevo
              </button>
            </div>
          )}

          {!loading && !loadError && (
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
          )}

          {!loading && !loadError && pageItems.length === 0 && (
            <div className="rounded-xl border border-background-200 bg-white px-5 py-14 text-center">
              <p className="text-lg font-semibold text-foreground-700">No hay noticias en esta categoría.</p>
              <Link to="/noticias" className="mt-3 inline-flex text-sm font-bold text-accent-700 hover:text-accent-900">
                Ver todas las noticias
              </Link>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <nav className="flex items-center justify-center gap-2 mt-10" aria-label="Paginación de noticias">
              <button
                onClick={() => goToPage(safeCurrentPage - 1)}
                disabled={safeCurrentPage === 1}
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
                      page === safeCurrentPage
                        ? 'bg-accent-500 text-background-50'
                        : 'text-foreground-500 hover:bg-background-100 hover:text-foreground-900'
                    }`}
                    aria-label={`Ir a la página ${page}`}
                    aria-current={page === safeCurrentPage ? 'page' : undefined}
                  >
                    {page}
                  </button>
                )
              )}

              <button
                onClick={() => goToPage(safeCurrentPage + 1)}
                disabled={safeCurrentPage === totalPages}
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
