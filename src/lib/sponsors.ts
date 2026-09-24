import type { AdPlacement } from '@/lib/adTracking';

export interface SponsorItem {
  id: AdPlacement;
  product: string;
  benefit: string;
  description: string;
  cta: string;
  href: string;
  logoUrl?: string;
  bannerUrl?: string;
  squareBannerUrl?: string;
  eyebrow?: string;
}

export const sponsors: SponsorItem[] = [
  {
    id: 'asnoticias_house',
    product: 'AS Noticias',
    benefit: 'Anúnciate en AS Noticias',
    description: 'Llega a lectores de Archena, Valle del Segura y Murcia con una presencia limpia, local y profesional.',
    cta: 'Anúnciate ahora',
    href: 'https://asnoticias.es/anunciar',
    logoUrl: '/brand/asnoticias-logo-positive.png',
    bannerUrl: '/storage/post-images/sponsors/as-noticias/ads/house-20260924-home-approved.png',
    squareBannerUrl: '/storage/post-images/sponsors/as-noticias/ads/house-20260924-article-approved.png',
    eyebrow: 'Publicidad',
  },
];
