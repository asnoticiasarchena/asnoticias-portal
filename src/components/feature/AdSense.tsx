import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ADSENSE_ENABLED, GOOGLE_ADSENSE_CLIENT } from '@/lib/adsense';

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

interface AdSenseUnitProps {
  slot?: string;
  className?: string;
  adClassName?: string;
  format?: string | null;
  layout?: string;
  layoutKey?: string;
  responsive?: boolean;
  style?: CSSProperties;
  textAlign?: CSSProperties['textAlign'];
}

function hasAdSenseScript() {
  return Boolean(
    document.querySelector('script[data-asnoticias-adsense="true"]')
    || document.querySelector('script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'),
  );
}

function isAccountRoute() {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.startsWith('/conta') || window.location.pathname.startsWith('/editorial');
}

function loadAdSenseScript() {
  if (!ADSENSE_ENABLED || isAccountRoute() || hasAdSenseScript()) return;

  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.dataset.asnoticiasAdsense = 'true';
  script.dataset.overlays = 'collapsed-bottom';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(GOOGLE_ADSENSE_CLIENT)}`;
  document.head.appendChild(script);
}

export function AdSenseUnit({
  slot,
  className = '',
  adClassName = 'rounded-xl',
  format = 'auto',
  layout,
  layoutKey,
  responsive = true,
  style,
  textAlign,
}: AdSenseUnitProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const pushedRef = useRef(false);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const adStyle: CSSProperties = { display: 'block', width: '100%', ...style };
  if (!adStyle.minHeight) adStyle.minHeight = layout || format === 'horizontal' ? 96 : 120;

  if (textAlign) adStyle.textAlign = textAlign;

  useEffect(() => {
    if (!ADSENSE_ENABLED || !slot || shouldLoad) return;

    const node = rootRef.current;
    if (!node) return;

    if (!('IntersectionObserver' in window)) {
      setShouldLoad(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setShouldLoad(true);
        observer.disconnect();
      },
      { rootMargin: '420px 0px 420px 0px', threshold: 0.01 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [shouldLoad, slot]);

  useEffect(() => {
    if (!ADSENSE_ENABLED || !slot || !shouldLoad || pushedRef.current) return;

    try {
      loadAdSenseScript();
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
      pushedRef.current = true;
    } catch {
      setIsCollapsed(true);
    }
  }, [shouldLoad, slot]);

  useEffect(() => {
    if (!shouldLoad) return;

    const adNode = rootRef.current?.querySelector<HTMLModElement>('ins.adsbygoogle');
    if (!adNode) return;

    const syncAdState = () => {
      const adStatus = adNode.getAttribute('data-ad-status');
      if (adStatus === 'filled' || adNode.querySelector('iframe')) {
        setIsCollapsed(false);
        return;
      }
      if (adStatus === 'unfilled') setIsCollapsed(true);
    };

    syncAdState();
    const fallback = window.setTimeout(() => {
      const adStatus = adNode.getAttribute('data-ad-status');
      if (adStatus !== 'filled' && !adNode.querySelector('iframe')) {
        setIsCollapsed(true);
      }
    }, 3000);

    const observer = new MutationObserver(syncAdState);
    observer.observe(adNode, {
      attributes: true,
      attributeFilter: ['data-ad-status', 'data-adtest'],
      childList: true,
      subtree: true,
    });

    return () => {
      window.clearTimeout(fallback);
      observer.disconnect();
    };
  }, [shouldLoad]);

  if (!ADSENSE_ENABLED || !slot || isAccountRoute()) return null;

  return (
    <aside
      ref={rootRef}
      className={`asnoticias-adsense-unit w-full min-h-[96px] overflow-hidden rounded-xl ${isCollapsed ? 'hidden' : shouldLoad ? '' : 'h-px !min-h-0 opacity-0 pointer-events-none'} ${className}`}
      aria-label="Publicidad"
      aria-hidden={!shouldLoad || isCollapsed}
    >
      {shouldLoad && !isCollapsed && (
        <ins
          className={`adsbygoogle block w-full overflow-hidden ${adClassName}`}
          data-ad-client={GOOGLE_ADSENSE_CLIENT}
          data-ad-format={format || undefined}
          data-ad-layout={layout}
          data-ad-layout-key={layoutKey}
          data-ad-slot={slot}
          data-full-width-responsive={responsive ? 'true' : undefined}
          style={adStyle}
        />
      )}
    </aside>
  );
}
