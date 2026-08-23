import type { CSSProperties } from 'react';
import { trackAdClick } from '@/lib/adTracking';

const WHATSAPP_AD_URL = 'https://wa.me/34610159388?text=Hola%2C%20quiero%20anunciarme%20en%20AS%20Noticias.';

interface AdSenseUnitProps {
  slot?: string;
  className?: string;
  adClassName?: string;
  format?: string;
  layout?: string;
  layoutKey?: string;
  responsive?: boolean;
  textAlign?: CSSProperties['textAlign'];
}

export function AdSenseUnit({
  slot,
  className = '',
  adClassName = '',
  textAlign,
}: AdSenseUnitProps) {
  const style: CSSProperties = textAlign ? { textAlign } : {};

  return (
    <a
      href={WHATSAPP_AD_URL}
      target="_blank"
      rel="sponsored noopener noreferrer"
      onClick={() => void trackAdClick('asnoticias_whatsapp', { source: slot || 'portal_ad_cta', href: WHATSAPP_AD_URL })}
      className={`block w-full overflow-hidden rounded-lg border border-[#087ea4]/35 bg-[#eefaff] p-5 text-foreground-950 transition hover:border-[#087ea4] hover:bg-[#e3f6fc] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087ea4] ${className} ${adClassName}`}
      aria-label="Anúnciate aquí en AS Noticias"
      style={style}
    >
      <span className="mb-2 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#087ea4]">
        <i className="ri-megaphone-line text-base" aria-hidden="true"></i>
        Publicidad local
      </span>
      <span className="block font-heading text-xl font-bold leading-tight">Anúnciate aquí</span>
      <span className="mt-2 block text-sm leading-relaxed text-foreground-600">
        Llega a lectores de Archena, Valle de Ricote y la Región de Murcia.
      </span>
      <span className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#087ea4] px-4 py-2 text-sm font-bold text-white">
        WhatsApp
        <i className="ri-whatsapp-line" aria-hidden="true"></i>
      </span>
    </a>
  );
}
