import { BrowserRouter, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { AppRoutes } from "./router";
import { I18nextProvider } from "react-i18next";
import i18n from "./i18n";
import ScrollToTop from "./router/ScrollToTop";
import { NewsItemsProvider } from "@/hooks/useNewsItems";
import CookieConsent from "@/components/feature/CookieConsent";
import PushPrompt from "@/components/feature/PushPrompt";
import GoogleTag from "@/components/feature/GoogleTag";

function SupabaseHashErrorRedirect() {
  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const errorCode = hashParams.get("error_code");
    if (!errorCode) return;

    const target = errorCode === "otp_expired" || errorCode === "access_denied"
      ? "/login?erro=link-expirado"
      : "/login?erro=acesso";
    window.history.replaceState(null, "", target);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, []);

  return null;
}

function AppHydrationMarker() {
  useEffect(() => {
    let active = true;
    const release = () => {
      if (active) document.body.classList.add("asnoticias-app-hydrated");
    };
    const timeout = window.setTimeout(release, 900);
    const fontsReady = document.fonts?.ready;
    if (fontsReady) void fontsReady.then(release).catch(release);
    else window.requestAnimationFrame(() => window.requestAnimationFrame(release));
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, []);

  return null;
}

function isAccountRoute(pathname: string) {
  return pathname.startsWith("/conta") || pathname.startsWith("/editorial");
}

function clearAccountRouteAds() {
  const selectors = [
    'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]',
    "ins.adsbygoogle",
    ".google-auto-placed",
    'iframe[src*="googlesyndication.com"]',
    'iframe[id^="google_ads_frame"]',
    'div[id^="google_ads_iframe"]',
    '[id^="google_ads_iframe"]',
  ];
  document.querySelectorAll(selectors.join(",")).forEach((node) => node.remove());
}

function RouteScopedServices() {
  const { pathname } = useLocation();
  const accountRoute = isAccountRoute(pathname);

  useEffect(() => {
    document.body.classList.toggle("asnoticias-account-route", accountRoute);
    if (!accountRoute) return () => {
      document.body.classList.remove("asnoticias-account-route");
    };

    clearAccountRouteAds();
    const observer = new MutationObserver(clearAccountRouteAds);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      document.body.classList.remove("asnoticias-account-route");
    };
  }, [accountRoute]);

  return (
    <>
      <style>{`
        body.asnoticias-account-route,
        body.asnoticias-account-route #root {
          min-height: 100vh;
          background: oklch(var(--background-50));
        }
        @supports (height: 100lvh) {
          body.asnoticias-account-route,
          body.asnoticias-account-route #root {
            min-height: 100lvh;
          }
        }

        body.asnoticias-account-route .asnoticias-adsense-unit,
        body.asnoticias-account-route ins.adsbygoogle,
        body.asnoticias-account-route .google-auto-placed,
        body.asnoticias-account-route iframe[src*="googlesyndication.com"],
        body.asnoticias-account-route iframe[id^="google_ads_frame"],
        body.asnoticias-account-route div[id^="google_ads_iframe"],
        body.asnoticias-account-route [id^="google_ads_iframe"] {
          display: none !important;
          visibility: hidden !important;
          pointer-events: none !important;
        }
      `}</style>
      {!accountRoute && <CookieConsent />}
      <PushPrompt />
      <GoogleTag />
    </>
  );
}

function App() {
  return (
    <I18nextProvider i18n={i18n}>
      <NewsItemsProvider>
        <BrowserRouter basename={__BASE_PATH__}>
          <AppHydrationMarker />
          <SupabaseHashErrorRedirect />
          <ScrollToTop />
          <AppRoutes />
          <RouteScopedServices />
        </BrowserRouter>
      </NewsItemsProvider>
    </I18nextProvider>
  );
}

export default App;
