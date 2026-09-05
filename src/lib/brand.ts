import type { NewsItem } from '@/mocks/newsData';

export const BRAND = {
  name: 'AS Noticias',
  portalName: 'AS Noticias',
  siteUrl: 'https://asnoticias.es',
  appUrl: 'https://asnoticias.es',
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
  noticias: 'Noticias',
  deporte: 'Deporte',
  salud: 'Salud',
  comercio: 'Comercio',
  entretenimiento: 'Entretenimiento',
  opinion: 'Opinión',
  mercados: 'Noticias',
  economia: 'Deporte',
  empresas: 'Salud',
  geopolitica: 'Comercio',
  agro: 'Entretenimiento',
  opiniao: 'Opinión',
  politica: 'Política',
  sucesos: 'Sucesos',
  cultura: 'Cultura',
  musica: 'Música',
  educacion: 'Educación',
  tecnologia: 'Tecnología',
  juegos: 'Juegos',
  curiosidade: 'Curiosidad',
};

export const FORM_CATEGORY_DESCRIPTIONS: Record<NewsItem['category'], string> = {
  noticias: 'Actualidad, sucesos, política municipal y servicios públicos de Archena y el Valle de Ricote',
  deporte: 'Deporte local, competiciones, clubes, eventos y resultados de la comarca',
  salud: 'Salud, bienestar, avisos sanitarios y calidad de vida en la Región de Murcia',
  comercio: 'Comercio, empresas, empleo, hostelería y economía de proximidad',
  entretenimiento: 'Entretenimiento, cultura, agenda, cine, ocio y novedades del entorno',
  opinion: 'Análisis, columnas y lecturas editoriales sobre Archena y alrededores',
  mercados: 'Actualidad, sucesos, política municipal y servicios públicos de Archena y el Valle de Ricote',
  economia: 'Deporte local, competiciones, clubes, eventos y resultados de la comarca',
  empresas: 'Salud, bienestar, avisos sanitarios y calidad de vida en la Región de Murcia',
  geopolitica: 'Comercio, empresas, empleo, hostelería y economía de proximidad',
  agro: 'Entretenimiento, cultura, agenda, cine, ocio y novedades del entorno',
  opiniao: 'Análisis, columnas y lecturas editoriales sobre Archena y alrededores',
  politica: 'Política municipal, regional y decisiones públicas con impacto local',
  sucesos: 'Emergencias, seguridad, tráfico, avisos y acontecimientos relevantes',
  cultura: 'Cultura, programación local, cine, teatro, música y patrimonio',
  musica: 'Música, artistas, conciertos, DJs, bandas y escena local',
  educacion: 'Colegios, formación, universidad, juventud y vida educativa',
  tecnologia: 'Innovación, ciencia, tecnología y transformación digital cercana',
  juegos: 'Juegos, ocio interactivo, campeonatos y cultura gaming',
  curiosidade: 'Historias, datos y preguntas curiosas con contexto local o regional',
};

export const FORM_CATEGORY_ICONS: Record<NewsItem['category'], string> = {
  noticias: 'ri-newspaper-line',
  deporte: 'ri-football-line',
  salud: 'ri-heart-pulse-line',
  comercio: 'ri-store-2-line',
  entretenimiento: 'ri-calendar-event-line',
  opinion: 'ri-quill-pen-line',
  mercados: 'ri-newspaper-line',
  economia: 'ri-football-line',
  empresas: 'ri-heart-pulse-line',
  geopolitica: 'ri-store-2-line',
  agro: 'ri-calendar-event-line',
  opiniao: 'ri-quill-pen-line',
  politica: 'ri-government-line',
  sucesos: 'ri-alarm-warning-line',
  cultura: 'ri-movie-2-line',
  musica: 'ri-music-2-line',
  educacion: 'ri-graduation-cap-line',
  tecnologia: 'ri-cpu-line',
  juegos: 'ri-gamepad-line',
  curiosidade: 'ri-questionnaire-line',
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
