import { useEffect } from 'react';
import { COOKIE_CONSENT_EVENT } from '@/components/feature/CookieConsent';

const STORAGE_KEY = 'asnoticias_portal_cookie_consent';
const GOOGLE_TAG_ID = 'G-SMH3B5FXHJ';
const SCRIPT_ID = 'asnoticias-google-tag';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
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

function loadGoogleTag() {
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function gtag(...args: unknown[]) {
    window.dataLayer?.push(args);
  };

  if (!document.getElementById(SCRIPT_ID)) {
    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GOOGLE_TAG_ID}`;
    document.head.appendChild(script);
    window.gtag('js', new Date());
  }

  window.gtag('config', GOOGLE_TAG_ID);
}

export default function GoogleTag() {
  useEffect(() => {
    if (hasMarketingConsent()) loadGoogleTag();

    const handleConsent = () => {
      if (hasMarketingConsent()) loadGoogleTag();
    };

    window.addEventListener(COOKIE_CONSENT_EVENT, handleConsent);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, handleConsent);
  }, []);

  return null;
}
