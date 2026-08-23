import type { AdPlacement } from '@/lib/adTracking';

export interface SponsorItem {
  id: AdPlacement;
  product: string;
  benefit: string;
  description: string;
  cta: string;
  href: string;
}

const asNoticiasWhatsAppUrl = 'https://wa.me/34610159388?text=Hola%2C%20quiero%20anunciarme%20en%20AS%20Noticias.';

export const sponsors: SponsorItem[] = [
  {
    id: 'asnoticias_whatsapp',
    product: 'AS Noticias',
    benefit: 'Anúnciate aquí',
    description: 'Lleve su comercio, servicio o evento a lectores locales con presencia destacada en AS Noticias.',
    cta: 'Hablar por WhatsApp',
    href: asNoticiasWhatsAppUrl,
  },
];
