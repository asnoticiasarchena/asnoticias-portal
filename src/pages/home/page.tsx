import { useEffect, useState } from 'react';
import Navbar from '@/components/feature/Navbar';
import MarketTicker from './components/MarketTicker';
import HeroSection from './components/HeroSection';
import BreakingNewsSection from './components/BreakingNewsSection';
import WeatherMapSection from './components/WeatherMapSection';
import CategoryTabs from './components/CategoryTabs';
import NewsGrid from './components/NewsGrid';
import LatestNewsSidebar from './components/LatestNewsSidebar';
import MaisLidas from './components/MaisLidas';
import OpinionSection from './components/OpinionSection';
import AnalysisStudiesSection from './components/AnalysisStudiesSection';
import EditorialHighlightsSection from './components/EditorialHighlightsSection';
import Footer from './components/Footer';
import { SponsorsBand } from '@/components/feature/SponsorPlacements';
import { useSEO } from '@/hooks/useSEO';
import { JsonLd, buildOrganizationSchema, buildWebSiteSchema, buildItemListSchema } from '@/components/feature/JsonLd';
import CookieConsent from '@/components/feature/CookieConsent';
import PushPrompt from '@/components/feature/PushPrompt';
import GoogleOneTap from '@/components/feature/GoogleOneTap';
import { getNewsTimeScore } from '@/lib/timeUtils';
import { getNewsUrl } from '@/lib/newsUrls';
import { useNewsItems } from '@/hooks/useNewsItems';
import { isGeneralNewsContent } from '@/lib/premium';
import { categories } from '@/mocks/newsData';

function HomeHeroSkeleton() {
  return (
    <section className="border-b border-background-200 bg-background-50 pt-16">
      <div className="mx-auto grid min-h-[520px] max-w-[1400px] grid-cols-1 gap-0 px-4 py-8 md:px-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="animate-pulse border-b border-background-200 pb-6 lg:border-b-0 lg:border-r lg:pr-8">
          <div className="h-[360px] rounded-lg bg-background-200" />
          <div className="mt-6 h-5 w-32 rounded bg-background-200" />
          <div className="mt-4 h-10 w-4/5 rounded bg-background-200" />
          <div className="mt-3 h-4 w-3/5 rounded bg-background-200" />
        </div>
        <div className="hidden animate-pulse space-y-4 pl-8 lg:block">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="border-b border-background-200 pb-4">
              <div className="h-4 w-24 rounded bg-background-200" />
              <div className="mt-3 h-5 w-full rounded bg-background-200" />
              <div className="mt-2 h-4 w-2/3 rounded bg-background-200" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HomeStripSkeleton() {
  return (
    <section className="border-b border-background-200 bg-background-50">
      <div className="mx-auto flex max-w-[1400px] gap-4 overflow-hidden px-4 py-5 md:px-6">
        {[0, 1, 2].map((item) => (
          <div key={item} className="h-28 min-w-[260px] flex-1 animate-pulse rounded-lg bg-background-200" />
        ))}
      </div>
    </section>
  );
}

function HomeNewsSkeleton() {
  return (
    <>
      <div className="min-w-0 flex-1 animate-pulse">
        <div className="mb-6 h-8 w-56 rounded bg-background-200" />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[0, 1, 2, 3, 4].map((item) => (
            <div key={item}>
                  <div className="aspect-video rounded-lg bg-background-200" />
              <div className="mt-4 h-5 w-5/6 rounded bg-background-200" />
              <div className="mt-2 h-4 w-2/3 rounded bg-background-200" />
            </div>
          ))}
        </div>
      </div>
      <div className="hidden lg:block w-px bg-background-300/60 self-stretch -my-10 mx-6 shrink-0 md:-my-14 xl:mx-8" aria-hidden="true"></div>
      <aside className="hidden w-[320px] shrink-0 animate-pulse space-y-4 lg:block">
        <div className="h-7 w-36 rounded bg-background-200" />
        {[0, 1, 2, 3, 4].map((item) => (
          <div key={item} className="border-b border-background-200 pb-4">
            <div className="h-4 w-full rounded bg-background-200" />
            <div className="mt-2 h-4 w-3/4 rounded bg-background-200" />
          </div>
        ))}
      </aside>
    </>
  );
}

export default function Home() {
  const { newsItems, loading } = useNewsItems();
  const [activeCategory, setActiveCategory] = useState<string>('todos');
  useEffect(() => {
    const requestedCategory = new URLSearchParams(window.location.search).get('categoria') || '';
    if (categories.some((category) => category.slug === requestedCategory)) {
      setActiveCategory(requestedCategory);
      window.requestAnimationFrame(() => {
        document.getElementById('noticias')?.scrollIntoView({ block: 'start' });
      });
    }
  }, []);
  const homeItemList = newsItems
    .slice()
    .filter(isGeneralNewsContent)
    .sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b))
    .slice(0, 10)
    .map((item) => ({
      name: item.title,
      url: getNewsUrl(item),
    }));

  useSEO({
    title: 'Noticias de Archena, Valle de Ricote y Murcia',
    description: 'Noticias de Archena, Valle de Ricote, Murcia y alrededores: actualidad municipal, sucesos, deporte, salud, comercio, fiestas, agenda y servicio público.',
    keywords: 'AS Noticias, Archena, noticias Archena, Valle de Ricote, Murcia, Ceutí, Villanueva del Río Segura, Ojós, Ulea, sucesos, deporte, salud, comercio, fiestas',
    canonicalUrl: 'https://asnoticias.es/',
    ogType: 'website',
    ogTitle: 'AS Noticias — Noticias de Archena, Valle de Ricote y Murcia',
    ogDescription: 'Actualidad local de Archena, Valle de Ricote, Murcia y alrededores.',
    ogImage: 'https://asnoticias.es/favicon.svg',
    twitterTitle: 'AS Noticias — Noticias de Archena, Valle de Ricote y Murcia',
    twitterDescription: 'Actualidad local de Archena, Valle de Ricote, Murcia y alrededores.',
  });

  return (
    <>
      <JsonLd schema={buildOrganizationSchema()} />
      <JsonLd schema={buildWebSiteSchema()} />
      <JsonLd schema={buildItemListSchema(homeItemList)} />
      <GoogleOneTap />

      <div className="min-h-screen bg-background-50">
        <header>
          <Navbar isHome />
        </header>

        <main>
          {/* 1. Hero Section */}
          {loading ? <HomeHeroSkeleton /> : <HeroSection />}

          {/* 2. Market Ticker */}
          <MarketTicker />

          {/* 3. Breaking news */}
          {loading ? <HomeStripSkeleton /> : <BreakingNewsSection />}

          {/* 4. Tiempo */}
          <WeatherMapSection />

          {/* 5. Anuncios */}
          <SponsorsBand />

          {/* 6. Category Tabs */}
          <CategoryTabs activeCategory={activeCategory} onCategoryChange={setActiveCategory} />

          {/* Section anchors */}
          <div id="mercados"></div>
          <div id="economia"></div>
          <div id="empresas"></div>
          <div id="geopolitica"></div>

          {/* 7. Últimas noticias + sidebar */}
          <section id="noticias" className="w-full scroll-mt-32 bg-background-50" aria-label="Listado de noticias">
            <div className="max-w-[1400px] mx-auto px-4 md:px-6 pt-10 md:pt-14 pb-10 md:pb-14">
              <div className="flex flex-col lg:flex-row gap-0">
                {loading ? (
                  <HomeNewsSkeleton />
                ) : (
                  <>
                    <NewsGrid activeCategory={activeCategory} />
                    <div className="hidden lg:block w-px bg-background-300/60 self-stretch -my-10 mx-6 shrink-0 md:-my-14 xl:mx-8" aria-hidden="true"></div>
                    <LatestNewsSidebar />
                  </>
                )}
              </div>
            </div>
          </section>

          {/* 8. Opinión */}
          <OpinionSection />

          {/* 9. Análisis */}
          <AnalysisStudiesSection />

          {/* 10. Dicas y artículos */}
          <EditorialHighlightsSection />

          {/* 11. Mais Lidas */}
          <MaisLidas />
        </main>

        {/* 14. Footer */}
        <Footer />
        <CookieConsent />
        <PushPrompt />
      </div>
    </>
  );
}
