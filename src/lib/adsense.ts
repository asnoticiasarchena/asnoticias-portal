function envString(name: string, fallback = '') {
  const env = import.meta.env as Record<string, string | undefined>;
  return String(env[name] || fallback).trim();
}

export const GOOGLE_ADSENSE_CLIENT = 'ca-pub-4428928155454465';

export const ADSENSE_ENABLED = Boolean(GOOGLE_ADSENSE_CLIENT);

const displaySlot = '2100221128';
const inArticleSlot = '1674996516';
const inFeedSlot = '6524727462';

export const ADSENSE_SLOTS = {
  display: displaySlot,
  inArticle: inArticleSlot,
  inFeed: inFeedSlot,
  homeFeed: inFeedSlot,
  homeSidebar: displaySlot,
  articleTop: inArticleSlot,
  articleMid: inArticleSlot,
  articleSidebar: displaySlot,
};

export const ADSENSE_LAYOUT_KEYS = {
  inFeed: envString('VITE_GOOGLE_ADSENSE_LAYOUT_KEY_IN_FEED', '-fb+5w+4e-db+86'),
};
