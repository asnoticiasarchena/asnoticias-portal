import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { completeFormiAppGoogleOneTap, ensurePortalSupabaseSessionFromFormiApp, getGoogleClientId } from '@/lib/portalAuth';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (options: Record<string, unknown>) => void;
          prompt: (callback?: (notification: { isNotDisplayed: () => boolean; isSkippedMoment: () => boolean; getNotDisplayedReason: () => string; getSkippedReason: () => string }) => void) => void;
          cancel: () => void;
        };
      };
    };
  }
}

function loadGoogleIdentityScript() {
  const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
  if (existing) {
    return new Promise<void>((resolve) => {
      if (window.google?.accounts?.id) resolve();
      else existing.addEventListener('load', () => resolve(), { once: true });
    });
  }

  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google Identity indisponível.'));
    document.head.appendChild(script);
  });
}

export default function GoogleOneTap() {
  const initialized = useRef(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;

    const boot = async () => {
      if (initialized.current) return;
      if (window.self !== window.top) return;

      const { data } = await supabase.auth.getSession();
      if (data.session) return;

      const clientId = await getGoogleClientId();
      if (!clientId || !active) return;

      await loadGoogleIdentityScript();
      if (!active || !window.google?.accounts?.id) return;

      initialized.current = true;
      window.google.accounts.id.initialize({
        client_id: clientId,
        auto_select: true,
        cancel_on_tap_outside: true,
        context: 'signin',
        itp_support: true,
        use_fedcm_for_prompt: true,
        callback: async (response: { credential?: string }) => {
          if (!response.credential) return;
          setLoading(true);
          try {
            await completeFormiAppGoogleOneTap(response.credential);
            await ensurePortalSupabaseSessionFromFormiApp({ force: true });
            window.location.reload();
          } catch {
            setLoading(false);
          }
        },
      });
      window.google.accounts.id.prompt();
    };

    void boot();
    return () => {
      active = false;
      window.google?.accounts?.id?.cancel();
    };
  }, []);

  if (!loading) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-background-50/75 backdrop-blur-sm">
      <div className="flex items-center gap-3 rounded-lg border border-background-200 bg-background-50 px-5 py-4 text-sm font-bold text-foreground-950 shadow-xl">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-background-200 border-t-accent-500" />
        Entrando com Google
      </div>
    </div>
  );
}
