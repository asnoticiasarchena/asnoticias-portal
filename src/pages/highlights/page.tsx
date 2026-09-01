import { Link } from 'react-router-dom';
import Navbar from '@/components/feature/Navbar';
import Footer, { SuggestionCta } from '@/pages/home/components/Footer';
import MarketTicker from '@/pages/home/components/MarketTicker';
import type { NewsItem } from '@/mocks/newsData';
import { BASE_OG_IMAGE, useSEO } from '@/hooks/useSEO';
import { JsonLd, buildBreadcrumbSchema, buildItemListSchema, buildOrganizationSchema, buildWebSiteSchema } from '@/components/feature/JsonLd';
import { getRelativeTime, getNewsTimeScore } from '@/lib/timeUtils';
import { getNewsUrl } from '@/lib/newsUrls';
import { getNewsAccessPath, isGeneralNewsContent } from '@/lib/premium';
import { useNewsItems } from '@/hooks/useNewsItems';
import EditorialEditLink from '@/components/feature/EditorialEditLink';
import BreakingNewsBadge from '@/components/feature/BreakingNewsBadge';
import NewsImage from '@/components/feature/NewsImage';
import { BRAND, getFormCategoryLabel } from '@/lib/brand';

function getCategoryLabel(category: NewsItem['category']) {
  return getFormCategoryLabel(category);
}

export default function HighlightsPage() {
  const { newsItems } = useNewsItems();
  const allGeneralItems = newsItems
    .filter(isGeneralNewsContent)
    .sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b));
  const featuredItems = allGeneralItems.filter((item) => item.isFeatured);
  const highlightItems = featuredItems.length ? featuredItems : allGeneralItems;

  useSEO({
    title: 'Destacados',
    description: 'Las noticias principales destacadas en AS Noticias.',
    keywords: 'AS Noticias, destaques, noticias destacadas, Archena, Valle de Ricote, Murcia, actualidad local, noticias',
    canonicalUrl: `${BRAND.portalUrl}/destaques`,
    ogType: 'website',
    ogTitle: 'Destacados — AS Noticias',
    ogDescription: 'Las noticias principales destacadas en AS Noticias.',
    ogImage: BASE_OG_IMAGE,
    ogUrl: `${BRAND.portalUrl}/destaques`,
    twitterTitle: 'Destacados — AS Noticias',
    twitterDescription: 'Las noticias principales destacadas en AS Noticias.',
  });

  const itemList = highlightItems.map((item) => ({
    name: item.title,
    url: getNewsUrl(item),
  }));

  return (
    <>
      <JsonLd schema={buildOrganizationSchema()} />
      <JsonLd schema={buildWebSiteSchema()} />
      <JsonLd schema={buildBreadcrumbSchema([
        { name: 'AS Noticias', url: `${BRAND.portalUrl}/` },
        { name: 'Destacados', url: `${BRAND.portalUrl}/destaques` },
      ])} />
      <JsonLd schema={buildItemListSchema(itemList)} />

      <div className="min-h-screen bg-background-50">
        <header><Navbar /></header>

        <main>
          <section className="border-b border-background-200/70 bg-background-50 pt-20 pb-8 md:pb-10">
            <div className="mx-auto max-w-[1400px] px-4 md:px-6">
              <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-2 text-sm text-foreground-400">
                <Link to="/" className="transition-colors hover:text-foreground-600">AS Noticias</Link>
                <i className="ri-arrow-right-s-line text-xs" />
                <span className="font-medium text-foreground-700">Destacados</span>
              </nav>
              <h1 className="font-heading text-3xl font-bold text-foreground-950 md:text-4xl">Destacados</h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-foreground-500 md:text-base">
                Las noticias seleccionadas para estar en portada del portal.
              </p>
              <p className="mt-3 text-xs text-foreground-400">
                {highlightItems.length} {highlightItems.length === 1 ? 'noticia destacada' : 'noticias destacadas'}
              </p>
            </div>
          </section>

          <section className="bg-background-50" aria-label="Matérias em destaque">
            <div className="mx-auto max-w-[1400px] px-4 py-10 md:px-6 md:py-14">
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {highlightItems.map((item, index) => (
                  <Link
                    key={item.id}
                    to={getNewsAccessPath(item)}
                    className="group overflow-hidden rounded-xl border border-background-200/70 bg-background-50 transition-all hover:border-background-300"
                    title={`Leer: ${item.title}`}
                  >
                    <div className="relative aspect-video overflow-hidden">
                      <NewsImage
                        src={item.imageUrl}
                        alt={item.imageAlt || item.title}
                        title={`${item.title} — AS Noticias`}
                        className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-105"
                        loading="lazy"
                      />
                      <span className="absolute left-3 top-3 rounded-md bg-foreground-950/90 px-2.5 py-1 font-heading text-xs font-bold text-background-50 shadow-sm">
                        #{index + 1}
                      </span>
                      {item.isBreaking && <BreakingNewsBadge compact className="absolute right-3 top-3" />}
                      <EditorialEditLink news={item} />
                    </div>
                    <div className="p-4 md:p-5">
                      <div className="mb-3 flex items-center gap-2">
                        <span className="rounded-full bg-background-100 px-2 py-0.5 text-[10px] font-semibold text-foreground-500">
                          {getCategoryLabel(item.category)}
                        </span>
                        {item.publishedAt && (
                          <span className="text-xs text-foreground-400">{getRelativeTime(item.publishedAt)}</span>
                        )}
                      </div>
                      <h2 className="font-heading text-base font-bold leading-snug text-foreground-950 transition-colors group-hover:text-primary-600 md:text-lg line-clamp-3">
                        {item.title}
                      </h2>
                      <p className="mt-2 text-sm leading-relaxed text-foreground-500 line-clamp-2">
                        {item.summary}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>

              {highlightItems.length === 0 && (
                <div className="py-20 text-center" role="status">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-background-100">
                    <i className="ri-star-line text-2xl text-foreground-400" />
                  </div>
                  <p className="text-lg text-foreground-500">Todavía no hay noticias destacadas.</p>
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
