import { Link } from 'react-router-dom';
import type { NewsItem } from '@/mocks/newsData';
import { useNewsItems } from '@/hooks/useNewsItems';
import { getNewsTimeScore } from '@/lib/timeUtils';
import { getNewsAccessPath } from '@/lib/premium';
import NewsImage from '@/components/feature/NewsImage';
import { getFormCategoryLabel } from '@/lib/brand';

function isEditorialHighlight(item: NewsItem) {
  const text = [
    item.title,
    item.subtitle,
    item.summary,
    item.category,
    ...(item.tags || []),
  ].join(' ').toLowerCase();

  return item.category === 'opiniao'
    || /opini[oó]n|opini[aã]o|consejo|gu[ií]a|agenda|especial|an[aá]lisis|an[aá]lise|servicio|dicas|recomendaci[oó]n/.test(text);
}

export default function EditorialHighlightsSection() {
  const { newsItems } = useNewsItems();
  const editorialItems = newsItems
    .filter(isEditorialHighlight)
    .slice()
    .sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b))
    .slice(0, 3);
  const editorialIds = new Set(editorialItems.map((item) => item.id));
  const fallbackItems = newsItems
    .filter((item) => !editorialIds.has(item.id))
    .slice()
    .sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b))
    .slice(0, Math.max(0, 3 - editorialItems.length));
  const items = [...editorialItems, ...fallbackItems].slice(0, 3);

  if (!items.length) return null;

  return (
    <section className="w-full bg-[#087ea4]" aria-label="Lecturas recomendadas">
      <div className="mx-auto max-w-[1400px] px-4 py-14 md:px-6 md:py-16">
        <div className="mb-8 flex items-end justify-between gap-6">
          <div className="max-w-[720px]">
            <h2 className="font-heading text-3xl font-bold leading-tight text-white md:text-4xl">Lecturas recomendadas</h2>
            <p className="mt-3 max-w-[620px] text-sm leading-relaxed text-white/78 md:text-base">
              Una selección breve para entender mejor lo que se mueve en Archena y su entorno.
            </p>
          </div>
          <Link
            to="/categoria/opiniao"
            className="hidden items-center gap-1.5 rounded-full border border-white/25 px-4 py-2 text-sm font-bold text-white transition-colors hover:border-white hover:bg-white hover:text-[#087ea4] md:inline-flex"
          >
            Ver más
            <i className="ri-arrow-right-line text-xs" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {items.map((item) => (
            <article key={item.id} className="overflow-hidden rounded-lg border border-white/15 bg-white shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/15">
              <Link to={getNewsAccessPath(item)} className="group block" title={item.title}>
                <div className="relative aspect-[16/10] overflow-hidden bg-background-200">
                  <NewsImage
                    src={item.imageUrl}
                    alt={item.imageAlt || item.title}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    loading="lazy"
                  />
                </div>
                <div className="p-5">
                  <span className="mb-3 inline-flex rounded-full bg-[#087ea4]/10 px-2.5 py-1 text-[11px] font-bold text-[#087ea4]">
                    {getFormCategoryLabel(item.category)}
                  </span>
                  <h3 className="line-clamp-2 font-heading text-lg font-bold leading-tight text-foreground-950 transition-colors group-hover:text-[#087ea4]">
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

        <Link
          to="/categoria/opiniao"
          className="mt-7 inline-flex items-center gap-1.5 rounded-full border border-white/25 px-5 py-3 text-sm font-bold text-white transition-colors hover:border-white hover:bg-white hover:text-[#087ea4] md:hidden"
        >
          Ver más
          <i className="ri-arrow-right-line text-xs" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
