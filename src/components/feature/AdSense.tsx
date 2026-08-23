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
      className={`group block w-full overflow-hidden rounded-lg border border-background-200 bg-white p-5 text-foreground-950 shadow-sm transition hover:border-[#087ea4]/60 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087ea4] ${className} ${adClassName}`}
      aria-label="Anúnciate aquí en AS Noticias"
      style={style}
    >
      <span className="flex items-start gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#087ea4] text-white">
          <i className="ri-megaphone-line text-xl" aria-hidden="true"></i>
        </span>
        <span className="min-w-0">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-[#087ea4]">Publicidad local</span>
          <span className="mt-1 block font-heading text-xl font-bold leading-tight">Anúnciate aquí</span>
          <span className="mt-2 block text-sm leading-relaxed text-foreground-600">
            Tu marca en AS Noticias, junto a la actualidad de Archena y el Valle de Ricote.
          </span>
          <span className="mt-4 inline-flex items-center gap-2 rounded-full bg-foreground-950 px-4 py-2 text-sm font-bold text-white transition group-hover:bg-[#087ea4]">
            Hablar por WhatsApp
            <i className="ri-whatsapp-line" aria-hidden="true"></i>
          </span>
        </span>
      </span>
    </a>
  );
}
