import type { NewsItem } from '@/mocks/newsData';
import { getNewsPath } from '@/lib/newsUrls';

const OPINION_SUBSCRIPTIONS_ENABLED = false;

function isOpinionLocked(news: Pick<NewsItem, 'category' | 'isPremiumLocked'>) {
  return OPINION_SUBSCRIPTIONS_ENABLED && isOpinionContent(news) && Boolean(news.isPremiumLocked);
}

export function getNewsAccessPath(news: NewsItem) {
  return isOpinionLocked(news) ? '/conta' : getNewsPath(news);
}

function isOpinionContent(news: Pick<NewsItem, 'category'>) {
  return news.category === 'opinion' || news.category === 'opiniao';
}

export function isGeneralNewsContent(news: Pick<NewsItem, 'category'>) {
  return !isOpinionContent(news);
}

export function isHomeHeroContent(news: Pick<NewsItem, 'category' | 'isBreaking'>) {
  return isGeneralNewsContent(news) && !news.isBreaking;
}
