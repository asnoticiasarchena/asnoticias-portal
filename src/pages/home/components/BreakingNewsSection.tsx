import { Link } from 'react-router-dom';
import BreakingNewsBadge from '@/components/feature/BreakingNewsBadge';
import { useNewsItems } from '@/hooks/useNewsItems';
import { getNewsTimeScore, getRelativeTime } from '@/lib/timeUtils';
import { getNewsAccessPath, isGeneralNewsContent } from '@/lib/premium';
import NewsImage from '@/components/feature/NewsImage';

function getBreakingTopicKey(title: string) {
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const knownSubject = normalized.match(/\b(instagram|google|waymo|kantar|coca cola|coca-cola|openai|meta|tiktok|youtube)\b/);
  if (knownSubject) return knownSubject[1].replace(/\s+/g, '-');

  return normalized
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 4 && !['marca', 'marcas', 'visual', 'plataformas', 'campanha', 'marketing'].includes(word))
    .slice(0, 3)
    .join('-');
}

function dedupeBreakingItems<T extends { title: string }>(items: T[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = getBreakingTopicKey(item.title);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export default function BreakingNewsSection() {
  const { newsItems } = useNewsItems();
  const breakingItems = dedupeBreakingItems(newsItems
    .filter((item) => isGeneralNewsContent(item) && item.isBreaking)
    .slice()
    .sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b)))
    .slice(0, 5);

  if (breakingItems.length === 0) return null;
  const [featured, ...secondaryItems] = breakingItems;

  return (
    <section className="w-full bg-background-50 py-8 md:py-10" aria-labelledby="breaking-news-title">
      <div className="mx-auto max-w-[1400px] px-4 md:px-6">
        <div className="mb-5 flex items-end justify-between gap-4">
          <h2 id="breaking-news-title" className="font-heading text-2xl font-bold leading-tight text-foreground-950 md:text-3xl">
            Última hora
          </h2>
          <Link to="/noticias" className="text-sm font-bold text-foreground-500 hover:text-accent-700">Ver todas</Link>
        </div>

        <div className={`grid grid-cols-1 items-stretch gap-4 ${secondaryItems.length > 0 ? 'lg:grid-cols-[1.35fr_1fr]' : ''}`}>
          <Link
            to={getNewsAccessPath(featured)}
            className={`group grid min-h-[280px] overflow-hidden rounded-lg border border-background-200 bg-background-100 ${secondaryItems.length > 0 ? 'md:grid-cols-[1.15fr_0.85fr]' : 'md:grid-cols-[1fr_0.85fr]'}`}
          >
            <div className="relative aspect-video overflow-hidden md:aspect-auto md:min-h-[220px] md:min-h-full">
              <NewsImage src={featured.imageUrl} alt={featured.title} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" loading="lazy" />
              <BreakingNewsBadge compact className="absolute left-3 top-3 shadow-sm" />
            </div>
            <div className="flex flex-col justify-between p-5">
              <div>
                <p className="mb-3 text-xs font-bold text-red-700">{featured.publishedAt ? getRelativeTime(featured.publishedAt) : featured.time}</p>
                <h3 className="font-heading text-2xl font-bold leading-tight text-foreground-950 group-hover:text-accent-700">{featured.title}</h3>
                <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-foreground-600">{featured.summary}</p>
              </div>
              <span className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-accent-700">
                Leer ahora
                <i className="ri-arrow-right-line" />
              </span>
            </div>
          </Link>

          {secondaryItems.length > 0 && (
          <div className="grid self-start grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
            {secondaryItems.map((item) => (
            <Link
              key={item.id}
              to={getNewsAccessPath(item)}
              className="group grid min-h-[108px] grid-cols-[108px_minmax(0,1fr)] overflow-hidden rounded-lg border border-background-200 bg-background-50 hover:border-red-200"
            >
              <div className="relative aspect-square w-[108px] overflow-hidden bg-background-100">
                <NewsImage src={item.imageUrl} alt={item.title} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" loading="lazy" />
                <BreakingNewsBadge compact className="absolute left-2 top-2 shadow-sm" />
              </div>
              <div className="min-w-0 p-3">
                <p className="mb-2 truncate text-[11px] font-semibold text-red-700">{item.publishedAt ? getRelativeTime(item.publishedAt) : item.time}</p>
                <h3 className="line-clamp-3 text-sm font-bold leading-snug text-foreground-950 group-hover:text-accent-700">{item.title}</h3>
              </div>
            </Link>
            ))}
          </div>
          )}
        </div>
      </div>
    </section>
  );
}
