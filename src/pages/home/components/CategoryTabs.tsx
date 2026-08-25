import { useCallback, useEffect, useRef, useState } from 'react';
import { categories } from '@/mocks/newsData';
import type { CategoryInfo } from '@/mocks/newsData';

interface CategoryTabsProps {
  activeCategory: string;
  onCategoryChange: (slug: string) => void;
}

export default function CategoryTabs({ activeCategory, onCategoryChange }: CategoryTabsProps) {
  const wrapperRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [barHeight, setBarHeight] = useState(0);

  const updateScrollState = useCallback(() => {
    const node = scrollRef.current;
    if (!node) return;
    setCanScrollLeft(node.scrollLeft > 2);
    setCanScrollRight(node.scrollLeft + node.clientWidth < node.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    updateScrollState();
    node.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState);
    return () => {
      node.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
    };
  }, [updateScrollState]);

  useEffect(() => {
    updateScrollState();
  }, [activeCategory, updateScrollState]);

  useEffect(() => {
    const updatePinnedState = () => {
      const wrapper = wrapperRef.current;
      const newsSection = document.getElementById('noticias');
      if (!wrapper || !newsSection) return;

      const wrapperRect = wrapper.getBoundingClientRect();
      const newsRect = newsSection.getBoundingClientRect();
      const nextPinned = wrapperRect.top <= 64 && newsRect.bottom > 116;
      setIsPinned(nextPinned);
      setBarHeight(wrapper.offsetHeight);
    };

    updatePinnedState();
    window.addEventListener('scroll', updatePinnedState, { passive: true });
    window.addEventListener('resize', updatePinnedState);
    return () => {
      window.removeEventListener('scroll', updatePinnedState);
      window.removeEventListener('resize', updatePinnedState);
    };
  }, []);

  const scrollTabs = (direction: 'left' | 'right') => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollBy({
      left: direction === 'left' ? -Math.round(node.clientWidth * 0.72) : Math.round(node.clientWidth * 0.72),
      behavior: 'smooth',
    });
  };

  const handleCategoryClick = (slug: string) => {
    onCategoryChange(slug);
    window.history.replaceState(null, '', `/?categoria=${encodeURIComponent(slug)}#noticias`);
    window.requestAnimationFrame(() => {
      document.getElementById('noticias')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  return (
    <section
      ref={wrapperRef}
      aria-label="Temas de noticias"
      className="relative z-40 w-full"
      style={{ minHeight: isPinned ? barHeight : undefined }}
    >
      <div
        className={`border-b border-background-200/70 bg-background-50 transition-shadow ${
          isPinned ? 'fixed left-0 top-16 z-40 w-full shadow-sm' : 'relative'
        }`}
      >
        <div className="relative">
          <div
            ref={scrollRef}
            className="scrollbar-hide flex w-full flex-nowrap items-center gap-2 overflow-x-auto scroll-smooth px-[max(1rem,calc((100vw-1400px)/2+1rem))] py-3 md:px-[max(1.5rem,calc((100vw-1400px)/2+1.5rem))]"
          >
            <button
              onClick={() => {
                onCategoryChange('todos');
                window.history.replaceState(null, '', '/#noticias');
                window.requestAnimationFrame(() => {
                  document.getElementById('noticias')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                });
              }}
              className={`shrink-0 px-5 py-2.5 rounded-full text-sm font-semibold whitespace-nowrap transition-all cursor-pointer inline-flex items-center gap-2 ${
                activeCategory === 'todos'
                  ? 'bg-primary-500 text-background-50'
                  : 'text-foreground-600 hover:bg-background-100 hover:text-foreground-900'
              }`}
            >
              <i className="ri-home-4-line"></i>
              <span>Destacados</span>
            </button>
            {categories.map((cat: CategoryInfo) => (
              <button
                key={cat.slug}
                onClick={() => handleCategoryClick(cat.slug)}
                className={`shrink-0 px-5 py-2.5 rounded-full text-sm font-semibold whitespace-nowrap transition-all cursor-pointer inline-flex items-center gap-2 ${
                  activeCategory === cat.slug
                    ? 'bg-primary-500 text-background-50'
                    : 'text-foreground-600 hover:bg-background-100 hover:text-foreground-900'
                }`}
              >
                <i className={cat.icon}></i>
                <span>{cat.name}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => scrollTabs('left')}
            className={`absolute left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-background-200 bg-background-50 text-foreground-700 shadow-sm transition md:flex ${
              canScrollLeft ? 'opacity-100 hover:text-accent-700' : 'pointer-events-none opacity-0'
            }`}
            aria-label="Ver temas anteriores"
          >
            <i className="ri-arrow-left-s-line text-xl" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollTabs('right')}
            className={`absolute right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-background-200 bg-background-50 text-foreground-700 shadow-sm transition md:flex ${
              canScrollRight ? 'opacity-100 hover:text-accent-700' : 'pointer-events-none opacity-0'
            }`}
            aria-label="Ver más temas"
          >
            <i className="ri-arrow-right-s-line text-xl" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
