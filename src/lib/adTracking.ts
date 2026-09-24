import { supabase } from '@/lib/supabase';

export type AdPlacement = 'asnoticias_whatsapp' | 'artali_energy' | 'asnoticias_house';

interface TrackAdClickOptions {
  source?: string;
  href?: string;
}

function safeText(value: string | undefined, limit = 500) {
  return String(value || '').slice(0, limit);
}

function buildPayload(placement: AdPlacement, options: TrackAdClickOptions) {
  return {
    placement,
    source: safeText(options.source, 80),
    href: safeText(options.href),
    page_path: safeText(`${window.location.pathname}${window.location.search}`),
    page_referrer: safeText(document.referrer),
  };
}

async function sendViaPortalApi(payload: ReturnType<typeof buildPayload>) {
  const body = JSON.stringify(payload);
  try {
    if ('sendBeacon' in navigator) {
      const sent = navigator.sendBeacon('/api/ad-click', new Blob([body], { type: 'application/json' }));
      if (sent) return true;
    }
  } catch {
    // Fall through to fetch.
  }

  await fetch('/api/ad-click', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  });
  return true;
}

export async function trackAdClick(placement: AdPlacement, options: TrackAdClickOptions = {}) {
  const payload = buildPayload(placement, options);
  try {
    await sendViaPortalApi(payload);
    return;
  } catch {
    // Plano B abaixo: o tracking nunca pode atrapalhar a navegação do leitor.
  }

  try {
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user?.id || null;
    await supabase.from('ad_click_events').insert({
      ...payload,
      user_id: userId,
    });
  } catch {
    // O tracking nunca pode atrapalhar a navegação do leitor.
  }
}
