import { Link } from 'react-router-dom';
import { useNewsItems } from '@/hooks/useNewsItems';
import { getNewsTimeScore } from '@/lib/timeUtils';
import { getNewsAccessPath } from '@/lib/premium';
import NewsImage from '@/components/feature/NewsImage';

export default function OpinionSection() {
  const { newsItems } = useNewsItems();
  const items = newsItems
    .filter((item) => item.category === 'opiniao')
    .slice()
    .sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b))
    .slice(0, 3);

  if (!items.length) return null;

  return (
    <section className="w-full bg-background-50" aria-label="Opinión">
      <div className="mx-auto max-w-[1400px] px-4 py-12 md:px-6 md:py-16">
        <div className="mb-8 flex items-end justify-between gap-6">
          <div>
            <p className="mb-2 text-xs font-bold text-[#087ea4]">
              Colunas
            </p>
            <h2 className="font-heading text-2xl font-bold text-foreground-950 md:text-3xl">
              Opinión
            </h2>
          </div>
          <Link
            to="/categoria/opiniao"
            className="hidden items-center gap-1.5 text-sm font-bold text-foreground-600 transition-colors hover:text-[#087ea4] md:inline-flex"
          >
            Ver opinião
            <i className="ri-arrow-right-line text-xs" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {items.map((item) => (
            <article key={item.id} className="overflow-hidden rounded-lg border border-background-200/80 bg-background-50 transition hover:border-[#087ea4]/60">
              <Link to={getNewsAccessPath(item)} className="group block" title={item.title}>
                <div className="relative aspect-video overflow-hidden bg-background-200">
                  <NewsImage
                    src={item.imageUrl}
                    alt={item.imageAlt || item.title}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    loading="lazy"
                  />
                </div>
                <div className="p-5">
                  <h3 className="font-heading text-lg font-bold leading-tight text-foreground-950 transition-colors group-hover:text-[#087ea4]">
                    {item.title}
                  </h3>
                  <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-foreground-600">
                    {item.summary}
                  </p>
                </div>
              </Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
