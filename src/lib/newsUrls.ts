import type { NewsItem } from '@/mocks/newsData';
import { BRAND } from '@/lib/brand';

export function slugifyNewsTitle(value: string): string {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110) || 'noticia';
}

function getNewsSlug(news: NewsItem): string {
  return news.slug || slugifyNewsTitle(news.title);
}

export function getNewsPath(news: NewsItem): string {
  return `/noticia/${getNewsSlug(news)}`;
}

export function getNewsUrl(news: NewsItem): string {
  return `${BRAND.portalUrl}${getNewsPath(news)}`;
}

export function resolveNewsByParam(items: NewsItem[], value = ''): NewsItem | undefined {
  const normalized = slugifyNewsTitle(value);
  return items.find((item) => slugifyNewsTitle(item.id) === normalized)
    || items.find((item) => slugifyNewsTitle(getNewsSlug(item)) === normalized)
    || items.find((item) => {
      const slug = slugifyNewsTitle(getNewsSlug(item));
      return normalized.length > 36 && (slug.startsWith(normalized) || normalized.startsWith(slug));
    });
}

export function getNewsPathById(items: NewsItem[], newsId: string): string {
  const item = items.find((entry) => entry.id === newsId);
  return item ? getNewsPath(item) : `/noticia/${slugifyNewsTitle(newsId)}`;
}
