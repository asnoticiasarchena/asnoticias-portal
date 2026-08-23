import { BRAND } from '@/lib/brand';
import type { AdPlacement } from '@/lib/adTracking';

export interface SponsorItem {
  id: AdPlacement;
  product: string;
  benefit: string;
  description: string;
  cta: string;
  href: string;
}

const formiSiteUrl = String(import.meta.env.VITE_FORMI_AD_URL || '').trim()
  || BRAND.siteUrl;

export const sponsors: SponsorItem[] = [
  {
    id: 'formi_app',
    product: 'AS Noticias',
    benefit: 'Anuncie sua empresa en Archena y el Valle de Ricote',
    description: 'Lleve su comercio, servicio o evento a lectores locales con presencia destacada en AS Noticias.',
    cta: 'Anunciar agora',
    href: formiSiteUrl,
  },
];
