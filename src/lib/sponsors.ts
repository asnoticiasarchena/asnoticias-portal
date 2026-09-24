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
    cta: 'Comprar cota',
    href: 'https://asnoticias.es/anunciar',
    logoUrl: '/brand/asnoticias-logo-positive.png',
    bannerUrl: '/storage/post-images/sponsors/as-noticias/ads/house-20260924-home-1340x470.webp',
    squareBannerUrl: '/storage/post-images/sponsors/as-noticias/ads/house-20260924-article-1000x1000.webp',
    eyebrow: 'Publicidad',
  },
];
