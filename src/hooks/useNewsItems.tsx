import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { postToNewsItem, newsToLatestItems, type DatabasePost } from '@/lib/postMapper';
import type { NewsItem, LatestNewsItem } from '@/mocks/newsData';
import { getNewsTimeScore } from '@/lib/timeUtils';

interface NewsItemsContextValue {
  newsItems: NewsItem[];
  latestNewsItems: LatestNewsItem[];
  loading: boolean;
  source: NewsFeedSource;
  refresh: () => Promise<void>;
}

type NewsFeedSource = 'supabase' | 'api' | 'cache' | 'empty';

interface CachedNewsFeed {
  items: NewsItem[];
  savedAt: number;
  source: Exclude<NewsFeedSource, 'empty'>;
}

const NewsItemsContext = createContext<NewsItemsContextValue>({
  newsItems: [],
  latestNewsItems: [],
  loading: false,
  source: 'empty',
  refresh: async () => undefined,
});

const NEWS_FEED_CACHE_KEY = 'asnoticias.portal.news-feed.v3';
const LEGACY_NEWS_FEED_CACHE_KEYS = ['formi.portal.news-feed.v1', 'asnoticias.portal.news-feed.v1', 'asnoticias.portal.news-feed.v2'];
const NEWS_FEED_REFRESH_INTERVAL_MS = 90 * 1000;
const NEWS_FEED_LIVE_INTERVAL_MS = 30 * 1000;
const NEWS_FEED_FETCH_TIMEOUT_MS = 9000;
let memoryNewsFeed: CachedNewsFeed | null = null;

function sortNews(items: NewsItem[]) {
  return items.slice().sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b));
}

function isVisiblePublishedNews(item: NewsItem) {
  if (item.status && item.status !== 'published') return false;
  if (!item.publishedAt) return true;
  const publishedTime = new Date(item.publishedAt).getTime();
  return Number.isNaN(publishedTime) || publishedTime <= Date.now();
}

function readCachedNewsFeed(): CachedNewsFeed | null {
  if (memoryNewsFeed?.items.length) return memoryNewsFeed;
  if (typeof window === 'undefined') return null;
  try {
    LEGACY_NEWS_FEED_CACHE_KEYS.forEach((key) => window.localStorage.removeItem(key));
    const parsed = JSON.parse(window.localStorage.getItem(NEWS_FEED_CACHE_KEY) || 'null') as Partial<CachedNewsFeed> | null;
    if (!parsed || !Array.isArray(parsed.items) || !parsed.items.length) return null;
    memoryNewsFeed = {
      items: sortNews(parsed.items.filter(isVisiblePublishedNews) as NewsItem[]),
      savedAt: Number(parsed.savedAt) || 0,
      source: parsed.source === 'supabase' ? 'supabase' : 'api',
    };
    return memoryNewsFeed.items.length ? memoryNewsFeed : null;
  } catch {
    return null;
  }
}

function writeCachedNewsFeed(items: NewsItem[], source: Exclude<NewsFeedSource, 'cache' | 'empty'>) {
  if (!items.length || typeof window === 'undefined') return;
  memoryNewsFeed = { items, savedAt: Date.now(), source };
  try {
    window.localStorage.setItem(NEWS_FEED_CACHE_KEY, JSON.stringify(memoryNewsFeed));
  } catch {
    // Cache is opportunistic; private mode/storage limits should not affect reading.
  }
}

export function NewsItemsProvider({ children }: { children: ReactNode }) {
  const initialCache = useRef<CachedNewsFeed | null | undefined>(undefined);
  if (initialCache.current === undefined) initialCache.current = readCachedNewsFeed();
  const [items, setItems] = useState<NewsItem[]>(() => initialCache.current?.items || []);
  const [loading, setLoading] = useState(() => !initialCache.current?.items.length);
  const [source, setSource] = useState<NewsFeedSource>(() => initialCache.current?.items.length ? 'cache' : 'empty');
  const itemsRef = useRef<NewsItem[]>(initialCache.current?.items || []);
  const lastRefreshRef = useRef(initialCache.current?.savedAt || 0);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const loadFromPortalApi = useCallback(async () => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), NEWS_FEED_FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(`/api/public-posts?limit=120&fresh=${Date.now()}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`API posts ${response.status}`);
      const payload = await response.json();
      return ((payload.posts || []) as DatabasePost[]).map(postToNewsItem).filter(isVisiblePublishedNews);
    } finally {
      window.clearTimeout(timeout);
    }
  }, []);

  const loadFromSupabase = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_published_posts_feed');
    if (error) throw error;
    return ((data || []) as DatabasePost[]).map(postToNewsItem).filter(isVisiblePublishedNews);
  }, []);

  const applyLoadedItems = useCallback((mapped: NewsItem[], nextSource: Exclude<NewsFeedSource, 'cache' | 'empty'>) => {
    const sorted = sortNews(mapped);
    if (!sorted.length && itemsRef.current.length) {
      setSource('cache');
      lastRefreshRef.current = Date.now();
      return;
    }
    setItems(sorted);
    setSource(sorted.length ? nextSource : 'empty');
    if (sorted.length) writeCachedNewsFeed(sorted, nextSource);
    lastRefreshRef.current = Date.now();
  }, []);

  const load = useCallback(async ({ background = false }: { background?: boolean } = {}) => {
    const hasRenderableItems = itemsRef.current.length > 0;
    if (!background && !hasRenderableItems) setLoading(true);
    try {
      const mapped = await loadFromPortalApi();
      if (!mapped.length) throw new Error('API posts vazia');
      applyLoadedItems(mapped, 'api');
    } catch (apiError) {
      try {
        const mapped = await loadFromSupabase();
        applyLoadedItems(mapped, 'supabase');
      } catch (supabaseError) {
        console.warn('Falha ao carregar notícias da API do portal e do Supabase.', apiError, supabaseError);
        if (!itemsRef.current.length) {
          setItems([]);
          setSource('empty');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [applyLoadedItems, loadFromPortalApi, loadFromSupabase]);

  useEffect(() => {
    void load({ background: Boolean(itemsRef.current.length) });

    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      void load({ background: true });
    });
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastRefreshRef.current < NEWS_FEED_REFRESH_INTERVAL_MS) return;
      void load({ background: true });
    };
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void load({ background: true });
    }, NEWS_FEED_LIVE_INTERVAL_MS);
    const channel = supabase
      .channel('public-posts-feed-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, () => {
        void load({ background: true });
      })
      .subscribe();
    return () => {
      listener.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [load]);

  const value = useMemo(() => ({
    newsItems: items,
    latestNewsItems: newsToLatestItems(items),
    loading,
    source,
    refresh: async () => load({ background: false }),
  }), [items, load, loading, source]);

  return (
    <NewsItemsContext.Provider value={value}>
      {children}
    </NewsItemsContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useNewsItems() {
  return useContext(NewsItemsContext);
}
