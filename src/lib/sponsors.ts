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
    href: 'https://api.whatsapp.com/send/?phone=34656985900&text=Hola%2C+vengo+del+portal+AS+Noticias.+Me+pongo+en+contacto+en+respuesta+al+anuncio+de+Artaly+Energy.+Me+gustar%C3%ADa+que+revisaran+mis+facturas+de+suministros+para+saber+si+puedo+ahorrar.+%C2%BFPodr%C3%ADan+darme+m%C3%A1s+informaci%C3%B3n%3F&type=phone_number&app_absent=0',
    logoUrl: '/sponsors/artali-energy.png',
    bannerUrl: 'https://ruhstkkmkzxttxhowhjs.supabase.co/storage/v1/object/public/post-images/sponsors/artali-energy/ad-horizontal-20260825-v2.jpg',
    squareBannerUrl: 'https://ruhstkkmkzxttxhowhjs.supabase.co/storage/v1/object/public/post-images/sponsors/artali-energy/ad-square-20260825-v2.jpg',
  },
];
