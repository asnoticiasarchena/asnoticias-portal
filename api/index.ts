import adClick from '../server/api/routes/ad-click.js';
import advertisingCampaigns from '../server/api/routes/advertising-campaigns.js';
import advertisingContract from '../server/api/routes/advertising-contract.js';
import advertisingInvoice from '../server/api/routes/advertising-invoice.js';
import advertisingPlacement from '../server/api/routes/advertising-placement.js';
import advertisingStripeWebhook from '../server/api/routes/advertising-stripe-webhook.js';
import asnoticiasEditorialAnalytics from '../server/api/routes/asnoticias-editorial-analytics.js';
import editorialPosts from '../server/api/routes/editorial-posts.js';
import editorialSuggestion from '../server/api/routes/editorial-suggestion.js';
import formiAccountProfile from '../server/api/routes/formi-account-profile.js';
import formiAccountTeam from '../server/api/routes/formi-account-team.js';
import generatePostReel from '../server/api/routes/generate-post-reel.js';
import generateSuggestionPost from '../server/api/routes/generate-suggestion-post.js';
import newsPage from '../server/api/routes/news-page.js';
import newsletterUnsubscribe from '../server/api/routes/newsletter-unsubscribe.js';
import portalSocialPublish from '../server/api/routes/portal-social-publish.js';
import postView from '../server/api/routes/post-view.js';
import publicPosts from '../server/api/routes/public-posts.js';
import shortLink from '../server/api/routes/short-link.js';
import sitemap from '../server/api/routes/sitemap.js';

type ApiHandler = (request: any, response: any) => unknown | Promise<unknown>;

const routes: Record<string, ApiHandler> = {
  'ad-click': adClick,
  'advertising-campaigns': advertisingCampaigns,
  'advertising-contract': advertisingContract,
  'advertising-invoice': advertisingInvoice,
  'advertising-placement': advertisingPlacement,
  'advertising-stripe-webhook': advertisingStripeWebhook,
  'asnoticias-editorial-analytics': asnoticiasEditorialAnalytics,
  'editorial-posts': editorialPosts,
  'editorial-suggestion': editorialSuggestion,
  'formi-account-profile': formiAccountProfile,
  'formi-account-team': formiAccountTeam,
  'generate-post-reel': generatePostReel,
  'generate-suggestion-post': generateSuggestionPost,
  'news-page': newsPage,
  'newsletter-unsubscribe': newsletterUnsubscribe,
  'portal-social-publish': portalSocialPublish,
  'post-view': postView,
  'public-posts': publicPosts,
  'short-link': shortLink,
  sitemap,
};

function getFirstQueryValue(value: unknown) {
  if (Array.isArray(value)) return String(value[0] || '').trim();
  return String(value || '').trim();
}

function getRouteName(request: any) {
  const queryRoute = getFirstQueryValue(request.query?.apiRoute || request.query?.apiPath || request.query?.['...apiPath']);
  if (queryRoute) return queryRoute.replace(/^\/+|\/+$/g, '');

  const pathname = new URL(request.url || '/api', 'https://asnoticias.es').pathname;
  return pathname.replace(/^\/api\/?/, '').replace(/^\/+|\/+$/g, '');
}

export default async function handler(request: any, response: any) {
  const routeName = getRouteName(request);
  const route = routes[routeName];

  if (!route) {
    response.status(404).json({ success: false, error: 'API no encontrada.' });
    return;
  }

  return route(request, response);
}
