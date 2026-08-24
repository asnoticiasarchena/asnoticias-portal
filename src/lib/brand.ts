import type { NewsItem } from '@/mocks/newsData';

export const BRAND = {
  name: 'AS Noticias',
  portalName: 'AS Noticias',
  siteUrl: 'https://asnoticias.es',
  appUrl: (import.meta.env.VITE_FORMI_APP_URL as string | undefined) || 'https://asnoticias.es',
  portalUrl: 'https://asnoticias.es',
  logoWhite: '/brand/asnoticias-logo-white.png',
  logoPositive: '/brand/asnoticias-logo-positive.png',
  logoDark: '/brand/asnoticias-logo-dark.png',
  logoNegative: '/brand/asnoticias-logo-negative.png',
  portalShareImage: '/og/portal-share.png',
  primaryColor: '#087ea4',
  accentColor: '#087ea4',
};

export const FORM_CATEGORY_LABELS: Record<NewsItem['category'], string> = {
  mercados: 'Noticias',
  economia: 'Deporte',
  empresas: 'Salud',
  geopolitica: 'Comercio',
  agro: 'Entretenimiento',
  opiniao: 'Opinión',
};

export const FORM_CATEGORY_DESCRIPTIONS: Record<NewsItem['category'], string> = {
  mercados: 'Actualidad, sucesos, política municipal y servicios públicos de Archena y el Valle de Ricote',
  economia: 'Deporte local, competiciones, clubes, eventos y resultados de la comarca',
  empresas: 'Salud, bienestar, avisos sanitarios y calidad de vida en la Región de Murcia',
  geopolitica: 'Comercio, empresas, empleo, hostelería y economía de proximidad',
  agro: 'Entretenimiento, cultura, agenda, cine, ocio y novedades del entorno',
  opiniao: 'Análisis, columnas y lecturas editoriales sobre Archena y alrededores',
};

export const FORM_CATEGORY_ICONS: Record<NewsItem['category'], string> = {
  mercados: 'ri-newspaper-line',
  economia: 'ri-football-line',
  empresas: 'ri-heart-pulse-line',
  geopolitica: 'ri-store-2-line',
  agro: 'ri-calendar-event-line',
  opiniao: 'ri-quill-pen-line',
};

export function getFormCategoryLabel(category: string) {
  return FORM_CATEGORY_LABELS[category as NewsItem['category']] || category;
}

function getPortalOrigin() {
  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local')) {
      return window.location.origin;
    }
  }
  return BRAND.portalUrl;
}

export function buildPortalUrl(path = '/') {
  const origin = getPortalOrigin().replace(/\/+$/, '');
  if (path.startsWith('http')) return path;
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}

export function buildFormiLoginUrl(redirectTo = buildPortalUrl('/conta')) {
  const redirect = redirectTo.startsWith('http')
    ? redirectTo
    : buildPortalUrl(redirectTo);
  const url = new URL('/login', BRAND.appUrl);
  url.searchParams.set('redirect', redirect);
  return url.toString();
}
