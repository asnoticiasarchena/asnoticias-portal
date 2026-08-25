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
    id: 'artali_energy',
    product: 'Artali Energy',
    benefit: '¿Pagas de más en tus suministros?',
    description: 'Revisamos tus facturas de energía, agua, teléfono e internet, y buscamos opciones para que pagues menos.',
    cta: 'Quiero ahorrar',
    href: 'https://www.artalienergy.com/',
    logoUrl: '/sponsors/artali-energy.png',
    bannerUrl: 'https://ruhstkkmkzxttxhowhjs.supabase.co/storage/v1/object/public/post-images/sponsors/artali-energy/ad-horizontal-20260825-v2.jpg',
    squareBannerUrl: 'https://ruhstkkmkzxttxhowhjs.supabase.co/storage/v1/object/public/post-images/sponsors/artali-energy/ad-square-20260825-v2.jpg',
  },
];
