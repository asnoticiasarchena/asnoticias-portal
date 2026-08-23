import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { getRelativeTime, getNewsTimeScore } from '@/lib/timeUtils';
import { useNewsItems } from '@/hooks/useNewsItems';
import EditorialEditLink from '@/components/feature/EditorialEditLink';
import { getNewsAccessPath, isHomeHeroContent } from '@/lib/premium';
import NewsImage from '@/components/feature/NewsImage';
import { getFormCategoryLabel } from '@/lib/brand';

export default function HeroSection() {
  const { newsItems } = useNewsItems();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const featuredItems = newsItems
    .slice()
    .filter(isHomeHeroContent)
    .sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b))
    .slice(0, 5);

  const goNext = useCallback(() => {
    setCurrentIndex((prev) => (prev + 1) % featuredItems.length);
  }, [featuredItems.length]);

  useEffect(() => {
    setCurrentIndex(0);
  }, [featuredItems.length]);

  useEffect(() => {
    if (featuredItems.length <= 1) return;
    if (isPaused) return;
    const interval = setInterval(goNext, 10000);
    return () => clearInterval(interval);
  }, [featuredItems.length, isPaused, goNext]);

  const currentItem = featuredItems[currentIndex];
  if (!currentItem) return null;

  return (
    <section
      className="google-anno-skip relative flex h-[580px] w-full items-center overflow-hidden md:h-[640px]"
      aria-label="Destaque principal"
      google-side-rail-overlap="false"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <div
        key={currentItem.id}
        className="absolute inset-0 transition-opacity duration-700 ease-in-out"
      >
        <NewsImage
          src={currentItem.imageUrl}
          alt={currentItem.title}
          title={`${currentItem.title} — AS Noticias`}
          className="w-full h-full object-cover object-top"
          fallbackClassName="bg-foreground-950 text-background-50/45"
          iconClassName="text-5xl"
          loading="eager"
        />
        <EditorialEditLink news={currentItem} />
        <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/40 to-black/80" aria-hidden="true"></div>
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_rgba(0,0,0,0.25)_0%,_rgba(0,0,0,0.55)_100%)]" aria-hidden="true"></div>
        <div className="absolute bottom-0 left-0 right-0 h-20 bg-gradient-to-t from-black/70 to-transparent" aria-hidden="true"></div>
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-[1400px] justify-start px-4 pb-16 pt-20 md:px-6 md:pb-20 md:pt-24">
        <article className="relative min-h-[300px] w-full max-w-3xl text-left">
          <div className="transition-opacity duration-700 ease-in-out absolute inset-0">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              {currentItem.isBreaking ? (
                <span className="bg-red-600 text-background-50 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shadow-sm">
                  Breaking
                </span>
              ) : (
                <span className="bg-primary-500 text-background-50 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shadow-sm">
                  {getFormCategoryLabel(currentItem.category)}
                </span>
              )}
              <span className="text-background-50/80 text-sm drop-shadow">{currentItem.publishedAt ? getRelativeTime(currentItem.publishedAt) : currentItem.time}</span>
              <EditorialEditLink news={currentItem} variant="inline" />
            </div>
            <h2 className="font-heading text-2xl md:text-4xl lg:text-5xl font-bold text-background-50 leading-tight mb-3 drop-shadow-lg line-clamp-4">
              {currentItem.title}
            </h2>
            <p className="mb-5 max-w-2xl text-sm leading-relaxed text-background-50/90 drop-shadow-md line-clamp-2 md:text-base">
              {currentItem.summary}
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <Link
                to={getNewsAccessPath(currentItem)}
                className="inline-flex items-center gap-2 bg-background-50 text-primary-500 px-5 py-2.5 rounded-full font-semibold text-sm hover:bg-background-100 transition-all whitespace-nowrap cursor-pointer shadow-lg"
                title={`Ler reportagem completa: ${currentItem.title}`}
              >
                Ler reportagem completa
                <i className="ri-arrow-right-line"></i>
              </Link>
              <span className="text-background-50/80 text-sm flex items-center gap-2 drop-shadow">
                <i className="ri-user-line"></i>
                {currentItem.author}
              </span>
            </div>
          </div>
        </article>
      </div>

      {/* Slide indicators */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2">
        {featuredItems.map((item, index) => (
          <button
            key={item.id}
            onClick={() => setCurrentIndex(index)}
            className={`h-2 rounded-full transition-all duration-500 cursor-pointer ${
              index === currentIndex
                ? 'w-8 bg-background-50'
                : 'w-2 bg-background-50/40 hover:bg-background-50/60'
            }`}
            aria-label={`Ir para notícia ${index + 1}: ${item.title}`}
          />
        ))}
      </div>

      {/* Scroll indicator */}
      <div className="absolute bottom-6 right-6 z-10 hidden md:block" aria-hidden="true">
        <div className="flex flex-col items-center gap-2 text-background-50/60 text-xs">
          <span className="rotate-90 origin-center whitespace-nowrap drop-shadow">Scroll</span>
          <div className="w-px h-8 bg-background-50/40"></div>
        </div>
      </div>
    </section>
  );
}
