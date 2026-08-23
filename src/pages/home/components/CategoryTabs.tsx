import { categories } from '@/mocks/newsData';
import type { CategoryInfo } from '@/mocks/newsData';

interface CategoryTabsProps {
  activeCategory: string;
  onCategoryChange: (slug: string) => void;
}

export default function CategoryTabs({ activeCategory, onCategoryChange }: CategoryTabsProps) {
  const handleCategoryClick = (slug: string) => {
    onCategoryChange(slug);
    window.history.replaceState(null, '', `/?categoria=${encodeURIComponent(slug)}#noticias`);
    window.requestAnimationFrame(() => {
      document.getElementById('noticias')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  return (
    <section className="w-full bg-background-50 border-b border-background-200/70 sticky top-16 z-40">
      <div className="max-w-[1400px] mx-auto px-4 md:px-6">
        <div className="-mx-4 flex flex-nowrap items-center gap-2 overflow-x-auto px-4 py-3 scrollbar-hide md:mx-0 md:px-0">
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
          {categories.filter((cat) => cat.slug !== 'opiniao').map((cat: CategoryInfo) => (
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
      </div>
    </section>
  );
}
