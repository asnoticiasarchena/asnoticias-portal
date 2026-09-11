import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

const DISMISS_STORAGE_KEY = 'asnoticias_pwa_install_prompt_v1';
const DISMISS_MS = 14 * 24 * 60 * 60 * 1000;
const IOS_DELAY_MS = 7000;

function readDismissedUntil() {
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { dismissedUntil?: number; installedAt?: number };
    if (parsed.installedAt) return Number.MAX_SAFE_INTEGER;
    return Number(parsed.dismissedUntil || 0);
  } catch {
    return 0;
  }
}

function storePromptState(value: Record<string, number>) {
  try {
    window.localStorage.setItem(DISMISS_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Non-critical: the prompt can still be dismissed for the current session.
  }
}

function isStandaloneDisplay() {
  if (typeof window === 'undefined') return false;
  const navigatorWithStandalone = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.('(display-mode: standalone)').matches
    || navigatorWithStandalone.standalone === true
    || document.referrer.startsWith('android-app://');
}

function isIOSDevice() {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const platform = window.navigator.platform;
  const touchMac = platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  return /iPhone|iPad|iPod/i.test(ua) || touchMac;
}

function isSafariLikeIOS() {
  if (!isIOSDevice()) return false;
  const ua = window.navigator.userAgent;
  return /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
}

function isAccountRoute(pathname: string) {
  return pathname.startsWith('/conta') || pathname.startsWith('/editorial');
}

function canShowOnRoute(pathname: string) {
  return !isAccountRoute(pathname);
}

async function registerPwaServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    // Installation CTA is opportunistic; failed SW registration should not affect reading.
  }
}

export default function InstallAppPrompt() {
  const { pathname } = useLocation();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showNativeInstall, setShowNativeInstall] = useState(false);
  const [showIOSHelp, setShowIOSHelp] = useState(false);
  const [sessionDismissed, setSessionDismissed] = useState(false);

  const canRender = useMemo(() => (
    canShowOnRoute(pathname)
    && !sessionDismissed
    && !isStandaloneDisplay()
    && readDismissedUntil() <= Date.now()
  ), [pathname, sessionDismissed]);

  useEffect(() => {
    void registerPwaServiceWorker();
  }, []);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      if (!canShowOnRoute(window.location.pathname) || isStandaloneDisplay() || readDismissedUntil() > Date.now()) return;
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setShowIOSHelp(false);
      setShowNativeInstall(true);
    };
    const onAppInstalled = () => {
      storePromptState({ installedAt: Date.now() });
      setDeferredPrompt(null);
      setShowNativeInstall(false);
      setShowIOSHelp(false);
      setSessionDismissed(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  useEffect(() => {
    if (!canRender || !isSafariLikeIOS()) {
      setShowIOSHelp(false);
      return undefined;
    }
    const timeout = window.setTimeout(() => {
      if (!isStandaloneDisplay() && readDismissedUntil() <= Date.now()) setShowIOSHelp(true);
    }, IOS_DELAY_MS);
    return () => window.clearTimeout(timeout);
  }, [canRender, pathname]);

  useEffect(() => {
    if (!showNativeInstall && !showIOSHelp) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const dismiss = () => {
    storePromptState({ dismissedUntil: Date.now() + DISMISS_MS });
    setSessionDismissed(true);
    setShowNativeInstall(false);
    setShowIOSHelp(false);
    setDeferredPrompt(null);
  };

  const install = async () => {
    if (!deferredPrompt) {
      dismiss();
      return;
    }
    try {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice?.catch(() => null);
    } finally {
      dismiss();
    }
  };

  if (!canRender || (!showNativeInstall && !showIOSHelp)) return null;

  if (showIOSHelp) {
    return (
      <aside
        className="fixed left-3 right-3 top-3 z-[80] mx-auto max-w-[460px] rounded-lg border border-background-200 bg-background-50 p-4 text-foreground-950 shadow-2xl"
        role="dialog"
        aria-label="Instalar AS Noticias en iPhone"
      >
        <button
          type="button"
          onClick={dismiss}
          className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full text-foreground-400 transition-colors hover:bg-background-100 hover:text-foreground-950"
          aria-label="Cerrar"
        >
          <i className="ri-close-line text-xl" aria-hidden="true" />
        </button>
        <div className="pr-9">
          <p className="font-heading text-base font-bold text-foreground-950">Instala AS Noticias en tu iPhone</p>
          <p className="mt-2 text-sm leading-relaxed text-foreground-600">
            Pulsa <span className="inline-flex items-center gap-1 rounded-md bg-background-100 px-2 py-1 font-semibold text-foreground-800"><i className="ri-share-line" aria-hidden="true" /> Compartir</span> en Safari y elige <strong>Añadir a pantalla de inicio</strong>.
          </p>
        </div>
      </aside>
    );
  }

  return (
    <aside
      className="fixed left-3 right-3 top-3 z-[80] mx-auto flex max-w-[500px] items-center gap-3 rounded-lg border border-[#087ea4]/20 bg-foreground-950 p-3 text-background-50 shadow-2xl"
      role="dialog"
      aria-label="Instalar AS Noticias"
    >
      <img src="/favicon-light.png" alt="" className="h-11 w-11 shrink-0 rounded-md bg-background-50" />
      <div className="min-w-0 flex-1">
        <p className="font-heading text-sm font-bold leading-tight">Instala AS Noticias</p>
        <p className="mt-1 text-xs leading-snug text-background-50/70">Acceso rápido desde tu pantalla de inicio.</p>
      </div>
      <button
        type="button"
        onClick={install}
        className="inline-flex h-10 shrink-0 items-center gap-2 rounded-md bg-accent-500 px-4 text-sm font-bold text-background-50 transition-colors hover:bg-accent-600"
      >
        <i className="ri-download-cloud-2-line" aria-hidden="true" />
        Instalar
      </button>
      <button
        type="button"
        onClick={dismiss}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-background-50/75 transition-colors hover:bg-background-50/10 hover:text-background-50"
        aria-label="Cerrar"
      >
        <i className="ri-close-line text-xl" aria-hidden="true" />
      </button>
    </aside>
  );
}
