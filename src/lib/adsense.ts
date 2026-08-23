const env = import.meta.env as Record<string, string | undefined>;

function envString(name: string, fallback = '') {
  return String(env[name] || fallback).trim();
}

const rawAdSenseClient = envString('VITE_GOOGLE_ADSENSE_CLIENT', 'ca-pub-3731220612136965');

export const GOOGLE_ADSENSE_CLIENT = /^ca-pub-\d{8,}$/.test(rawAdSenseClient) ? rawAdSenseClient : '';

export const ADSENSE_ENABLED = Boolean(GOOGLE_ADSENSE_CLIENT);

const displaySlot = envString('VITE_GOOGLE_ADSENSE_SLOT_DISPLAY', '1977921878');
const inArticleSlot = envString('VITE_GOOGLE_ADSENSE_SLOT_IN_ARTICLE', '4548244896');
const inFeedSlot = envString('VITE_GOOGLE_ADSENSE_SLOT_IN_FEED', '3643086287');

export const ADSENSE_SLOTS = {
  display: displaySlot,
  inArticle: inArticleSlot,
  inFeed: inFeedSlot,
  homeFeed: envString('VITE_GOOGLE_ADSENSE_SLOT_HOME_FEED', inFeedSlot),
  homeSidebar: envString('VITE_GOOGLE_ADSENSE_SLOT_HOME_SIDEBAR', displaySlot),
  articleTop: envString('VITE_GOOGLE_ADSENSE_SLOT_ARTICLE_TOP', displaySlot),
  articleMid: envString('VITE_GOOGLE_ADSENSE_SLOT_ARTICLE_MID', displaySlot),
  articleSidebar: envString('VITE_GOOGLE_ADSENSE_SLOT_ARTICLE_SIDEBAR', displaySlot),
};

export const ADSENSE_LAYOUT_KEYS = {
  inFeed: envString('VITE_GOOGLE_ADSENSE_LAYOUT_KEY_IN_FEED', '-fb+5w+4e-db+86'),
};
