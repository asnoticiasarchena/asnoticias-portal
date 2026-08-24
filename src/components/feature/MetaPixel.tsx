import { useEffect } from 'react';
import { COOKIE_CONSENT_EVENT } from '@/components/feature/CookieConsent';

const STORAGE_KEY = 'asnoticias_portal_cookie_consent';
const META_PIXEL_ID = '264076044802750';
const SCRIPT_ID = 'asnoticias-meta-pixel';

type FbqFunction = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[];
  push?: unknown;
  loaded?: boolean;
  version?: string;
};

declare global {
  interface Window {
    fbq?: FbqFunction;
    _fbq?: Window['fbq'];
  }
}

function hasMarketingConsent() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null') as { value?: string } | null;
    return parsed?.value === 'accepted';
  } catch {
    return false;
  }
}

function loadMetaPixel() {
  if (window.fbq) {
    window.fbq('track', 'PageView');
    return;
  }

  const fbq: FbqFunction = (...args: unknown[]) => {
    if (fbq.callMethod) {
      fbq.callMethod(...args);
      return;
    }
    fbq.queue?.push(args);
  };

  window.fbq = fbq;
  window._fbq = fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = '2.0';
  fbq.queue = [];

  if (!document.getElementById(SCRIPT_ID)) {
    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(script);
  }

  fbq('init', META_PIXEL_ID);
  fbq('track', 'PageView');
}

export default function MetaPixel() {
  useEffect(() => {
    if (hasMarketingConsent()) loadMetaPixel();

    const handleConsent = () => {
      if (hasMarketingConsent()) loadMetaPixel();
    };

    window.addEventListener(COOKIE_CONSENT_EVENT, handleConsent);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, handleConsent);
  }, []);

  return null;
}
