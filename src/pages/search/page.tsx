import { useSearchParams, Link } from 'react-router-dom';
import { useMemo } from 'react';
import Navbar from '@/components/feature/Navbar';
import Footer, { SuggestionCta } from '@/pages/home/components/Footer';
import MarketTicker from '@/pages/home/components/MarketTicker';
import { categories } from '@/mocks/newsData';
import type { NewsItem } from '@/mocks/newsData';
import { BASE_OG_IMAGE, useSEO } from '@/hooks/useSEO';
import { useNewsItems } from '@/hooks/useNewsItems';
import { JsonLd, buildBreadcrumbSchema, buildItemListSchema } from '@/components/feature/JsonLd';
import { getRelativeTime, getNewsTimeScore } from '@/lib/timeUtils';
import { getNewsUrl } from '@/lib/newsUrls';
import EditorialEditLink from '@/components/feature/EditorialEditLink';
import { getNewsAccessPath } from '@/lib/premium';
import BreakingNewsBadge from '@/components/feature/BreakingNewsBadge';
import NewsImage from '@/components/feature/NewsImage';
import { BRAND, getFormCategoryLabel } from '@/lib/brand';

const CATEGORY_BADGES: Record<string, string> = {
  noticias: 'bg-primary-100 text-primary-700',
  deporte: 'bg-secondary-100 text-secondary-700',
  salud: 'bg-accent-100 text-accent-700',
  comercio: 'bg-background-200 text-foreground-600',
  entretenimiento: 'bg-emerald-100 text-emerald-700',
  opinion: 'bg-secondary-50 text-secondary-800',
  mercados: 'bg-primary-100 text-primary-700',
  economia: 'bg-secondary-100 text-secondary-700',
  empresas: 'bg-accent-100 text-accent-700',
  geopolitica: 'bg-background-200 text-foreground-600',
  opiniao: 'bg-secondary-50 text-secondary-800',
  agro: 'bg-emerald-100 text-emerald-700',
  politica: 'bg-red-50 text-red-700',
  sucesos: 'bg-rose-50 text-rose-700',
  cultura: 'bg-violet-50 text-violet-700',
  musica: 'bg-fuchsia-50 text-fuchsia-700',
  educacion: 'bg-blue-50 text-blue-700',
  tecnologia: 'bg-teal-50 text-teal-700',
  juegos: 'bg-amber-50 text-amber-700',
  curiosidade: 'bg-cyan-50 text-cyan-700',
};

const CATEGORY_NAMES: Record<string, string> = {
  noticias: getFormCategoryLabel('noticias'),
  deporte: getFormCategoryLabel('deporte'),
  salud: getFormCategoryLabel('salud'),
  comercio: getFormCategoryLabel('comercio'),
  entretenimiento: getFormCategoryLabel('entretenimiento'),
  opinion: getFormCategoryLabel('opinion'),
  mercados: getFormCategoryLabel('mercados'),
  economia: getFormCategoryLabel('economia'),
  empresas: getFormCategoryLabel('empresas'),
  geopolitica: getFormCategoryLabel('geopolitica'),
  opiniao: getFormCategoryLabel('opiniao'),
  agro: getFormCategoryLabel('agro'),
  politica: getFormCategoryLabel('politica'),
  sucesos: getFormCategoryLabel('sucesos'),
  cultura: getFormCategoryLabel('cultura'),
  musica: getFormCategoryLabel('musica'),
  educacion: getFormCategoryLabel('educacion'),
  tecnologia: getFormCategoryLabel('tecnologia'),
  juegos: getFormCategoryLabel('juegos'),
  curiosidade: getFormCategoryLabel('curiosidade'),
};

export default function SearchPage() {
  const { newsItems } = useNewsItems();
  const [searchParams] = useSearchParams();
  const query = (searchParams.get('q') || '').trim().toLowerCase();

  const results: NewsItem[] = useMemo(() => {
    if (!query) return [];
    return newsItems
      .filter((item) => {
        const inTitle = item.title.toLowerCase().includes(query);
        const inSummary = item.summary.toLowerCase().includes(query);
        const inContent = item.content.some((p) => p.toLowerCase().includes(query));
        const inCategory = item.category.toLowerCase().includes(query);
        return inTitle || inSummary || inContent || inCategory;
      })
      .sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b));
  }, [newsItems, query]);

  useSEO({
    title: query ? `Resultados para "${query}"` : 'Buscar',
    description: query
      ? `${results.length} resultados encontrados para "${query}" en AS Noticias.`
      : 'Busca noticias, municipios, eventos y temas en AS Noticias.',
    keywords: query
      ? `${query}, busca AS Noticias, Archena, Valle de Ricote, Murcia, actualidad local, noticias`
      : 'busca, AS Noticias, Archena, Valle de Ricote, Murcia, actualidad local, noticias',
    canonicalUrl: query ? `${BRAND.portalUrl}/busca?q=${encodeURIComponent(query)}` : `${BRAND.portalUrl}/busca`,
    ogType: 'website',
    ogTitle: query ? `Resultados para "${query}" — AS Noticias` : 'Buscar — AS Noticias',
    ogDescription: query
      ? `${results.length} resultados para "${query}" en AS Noticias.`
      : 'Busca noticias, municipios, eventos y temas en AS Noticias.',
    ogImage: BASE_OG_IMAGE,
    ogUrl: query ? `${BRAND.portalUrl}/busca?q=${encodeURIComponent(query)}` : `${BRAND.portalUrl}/busca`,
    twitterTitle: query ? `Resultados para "${query}" — AS Noticias` : 'Buscar — AS Noticias',
    twitterDescription: query
      ? `${results.length} resultados para "${query}" en AS Noticias.`
      : 'Busca noticias, municipios, eventos y temas en AS Noticias.',
  });

  const itemList = results.map((item) => ({
    name: item.title,
    url: getNewsUrl(item),
  }));

  const breadcrumbSchema = buildBreadcrumbSchema([
    { name: 'AS Noticias', url: `${BRAND.portalUrl}/` },
    { name: 'Buscar', url: `${BRAND.portalUrl}/busca` },
  ]);

  return (
    <>
      <JsonLd schema={breadcrumbSchema} />
      <JsonLd schema={buildItemListSchema(itemList)} />

      <div className="min-h-screen bg-background-50">
        <header><Navbar /></header>

        <main>
          {/* Search Header */}
          <section className="w-full bg-background-50 border-b border-background-200/70 pt-20 pb-8 md:pb-10">
            <div className="max-w-[1400px] mx-auto px-4 md:px-6">
              <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-foreground-400 mb-4">
                <Link to="/" className="hover:text-foreground-600 transition-colors" title="Portada de AS Noticias">AS Noticias</Link>
                <i className="ri-arrow-right-s-line text-xs"></i>
                <span className="text-foreground-700 font-medium">Buscar</span>
              </nav>

              <div className="flex items-center gap-4 mb-3">
                <div className="w-12 h-12 bg-primary-100 rounded-xl flex items-center justify-center">
                  <i className="ri-search-line text-xl text-primary-600"></i>
                </div>
                <div>
                  <h1 className="font-heading text-2xl md:text-3xl font-bold text-foreground-950">
                    {query ? `Resultados para "${query}"` : 'Buscar noticias'}
                  </h1>
                  {query && (
                    <p className="text-foreground-500 text-sm md:text-base mt-1">
                      {results.length} {results.length === 1 ? 'resultado encontrado' : 'resultados encontrados'}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Results or Empty */}
          <section className="w-full bg-background-50" aria-label="Resultados de búsqueda">
            <div className="max-w-[1400px] mx-auto px-4 md:px-6 py-10 md:py-14">
              {query && results.length === 0 && (
                <div className="text-center py-16">
                  <div className="w-20 h-20 mx-auto mb-6 bg-background-100 rounded-full flex items-center justify-center">
                    <i className="ri-search-line text-3xl text-foreground-400"></i>
                  </div>
                  <h2 className="font-heading text-xl font-bold text-foreground-950 mb-2">
                    No se encontraron resultados
                  </h2>
                  <p className="text-foreground-500 mb-6 max-w-md mx-auto">
                    No encontramos noticias correspondientes a "{query}". Prueba con otro término o navega por las categorías.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {categories.map((cat) => (
                      <Link
                        key={cat.slug}
                        to={`/categoria/${cat.slug}`}
                        className="px-4 py-2 rounded-full bg-background-100 text-sm font-medium text-foreground-600 hover:bg-primary-100 hover:text-primary-700 transition-colors whitespace-nowrap"
                      >
                        {cat.name}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {query && results.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {results.map((item) => (
                    <Link
                      key={item.id}
                      to={getNewsAccessPath(item)}
                      className="group bg-background-50 border border-background-200/70 rounded-xl overflow-hidden hover:border-background-300 transition-all"
                      title={`Leer: ${item.title}`}
                    >
                          <div className="relative aspect-video overflow-hidden">
                        <NewsImage
                          src={item.imageUrl}
                          alt={item.title}
                          title={`${item.title} — AS Noticias`}
                          className="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-105"
                          loading="lazy"
                        />
                        <EditorialEditLink news={item} />
                      </div>
                      <div className="p-4 md:p-5">
                        <div className="flex items-center gap-2 mb-3">
                          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${CATEGORY_BADGES[item.category] || 'bg-background-200 text-foreground-600'}`}>
                            {CATEGORY_NAMES[item.category] || item.category}
                          </span>
                          {item.isBreaking && <BreakingNewsBadge compact />}
                        </div>
                        <h2 className="font-heading text-base md:text-lg font-bold text-foreground-950 leading-snug mb-2 group-hover:text-primary-600 transition-colors line-clamp-3">
                          {item.title}
                        </h2>
                        <p className="text-sm text-foreground-500 leading-relaxed line-clamp-2 mb-4">
                          {item.summary}
                        </p>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-foreground-400">
                            {item.publishedAt ? getRelativeTime(item.publishedAt) : item.time}
                          </span>
                          <span className="text-xs text-foreground-400">{item.author}</span>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}

              {!query && (
                <div className="text-center py-16">
                  <div className="w-20 h-20 mx-auto mb-6 bg-background-100 rounded-full flex items-center justify-center">
                    <i className="ri-search-line text-3xl text-foreground-400"></i>
                  </div>
                  <h2 className="font-heading text-xl font-bold text-foreground-950 mb-2">
                    Escribe un término para buscar
                  </h2>
                  <p className="text-foreground-500 mb-6 max-w-md mx-auto">
                    Busca noticias por municipio, temas, eventos, servicios y actualidad local.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {['Archena', 'Valle de Ricote', 'Molina de Segura', 'Murcia', 'Región de Murcia', 'Deporte', 'Salud', 'Comercio', 'Entretenimiento', 'Sucesos', 'Agenda'].map((term) => (
                      <Link
                        key={term}
                        to={`/busca?q=${encodeURIComponent(term)}`}
                        className="px-4 py-2 rounded-full bg-background-100 text-sm font-medium text-foreground-600 hover:bg-primary-100 hover:text-primary-700 transition-colors whitespace-nowrap"
                      >
                        {term}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          <SuggestionCta />
          <MarketTicker />
        </main>

        <Footer />
      </div>
    </>
  );
}
