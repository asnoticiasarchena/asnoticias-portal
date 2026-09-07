import { useEffect, useState } from 'react';
import { canUsePushNotifications, requestPushNotifications } from '@/lib/pushNotifications';

const PROMPT_STORAGE_KEY = 'asnoticias_portal_push_prompt_v3';
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;
const DENIED_DISMISS_MS = 30 * 24 * 60 * 60 * 1000;

function isAccountRoute() {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.startsWith('/conta') || window.location.pathname.startsWith('/editorial');
}

function promptDismissedRecently() {
  try {
    const raw = localStorage.getItem(PROMPT_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { dismissedUntil?: number };
    return Number(parsed.dismissedUntil || 0) > Date.now();
  } catch {
    return false;
  }
}

function storePromptState(value: Record<string, unknown>) {
  try {
    localStorage.setItem(PROMPT_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Non-critical: the prompt can still work without persisted dismissal state.
  }
}

export default function PushPrompt() {
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isAccountRoute()) return;
    if (!canUsePushNotifications()) return;
    if (Notification.permission === 'granted') {
      void requestPushNotifications().then((result) => {
        if (result.ok) storePromptState({ acceptedAt: Date.now(), syncedAt: Date.now() });
      });
      return;
    }
    if (Notification.permission === 'denied') {
      storePromptState({ deniedAt: Date.now(), dismissedUntil: Date.now() + DENIED_DISMISS_MS });
      return;
    }
    if (promptDismissedRecently()) return;

    const timeout = window.setTimeout(() => setVisible(true), 1600);
    return () => window.clearTimeout(timeout);
  }, []);

  const dismiss = () => {
    storePromptState({ dismissedUntil: Date.now() + DISMISS_MS });
    setVisible(false);
  };

  const allow = async () => {
    setError('');
    setLoading(true);
    const result = await requestPushNotifications();
    setLoading(false);
    if (result.ok) {
      storePromptState({ acceptedAt: Date.now() });
      setVisible(false);
      return;
    }
    if (result.reason === 'denied') {
      storePromptState({ deniedAt: Date.now(), dismissedUntil: Date.now() + DENIED_DISMISS_MS });
      setError('El permiso fue bloqueado en el navegador. Para activarlo, permite las notificaciones en la configuración del sitio.');
      return;
    }
    setError('No se pudo activar ahora. Inténtalo de nuevo en unos instantes.');
  };

  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground-950/50 px-4 backdrop-blur-sm">
      <div className="w-full max-w-[440px] border border-background-200 bg-background-50 p-6 md:p-7">
        <div className="mb-5 flex items-center justify-between gap-4 border-b border-background-200 pb-4">
          <div>
            <p className="font-heading text-2xl font-bold leading-none text-foreground-950">AS Noticias</p>
            <p className="mt-1 text-[11px] font-semibold text-accent-700">Alertas del portal</p>
          </div>
          <button
            onClick={dismiss}
            className="flex h-9 w-9 items-center justify-center text-foreground-400 transition-colors hover:text-foreground-950"
            aria-label="Cerrar"
          >
            <i className="ri-close-line text-xl" />
          </button>
        </div>

        <div className="flex gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-foreground-950 text-background-50">
            <i className="ri-notification-3-line text-lg" />
          </div>
          <div className="min-w-0">
            <h2 className="font-heading text-xl font-bold leading-tight text-foreground-950">Recibe alertas importantes en cuanto se publiquen</h2>
            <p className="mt-2 text-sm leading-relaxed text-foreground-600">
              {Notification.permission === 'denied'
                ? 'Las notificaciones están bloqueadas en este navegador. Actívalas en la configuración del sitio para recibir alertas de AS Noticias.'
                : 'Enviaremos solo notificaciones relevantes sobre Archena, Valle de Ricote, Murcia, sucesos, deporte, salud, comercio y fiestas.'}
            </p>
            {error && (
              <p className="mt-3 border border-red-200 bg-red-50 px-3 py-2 text-sm leading-relaxed text-red-700">
                {error}
              </p>
            )}
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                onClick={allow}
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 bg-foreground-950 px-5 py-3 text-sm font-bold text-background-50 transition-colors hover:bg-accent-600 disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <i className="ri-loader-4-line animate-spin" />
                    Activando
                  </>
                ) : (
                  <>
                    Permitir notificaciones
                  </>
                )}
              </button>
              <button
                onClick={dismiss}
                className="px-4 py-3 text-sm font-semibold text-foreground-500 transition-colors hover:text-foreground-950"
              >
                Ahora no
              </button>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-foreground-400">
              Puedes desactivar las notificaciones cuando quieras desde la configuración del navegador.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
