import { supabase } from '@/lib/supabase';

const VAPID_PUBLIC_KEY = import.meta.env.VITE_PUBLIC_VAPID_PUBLIC_KEY as string;

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = `${base64String}${padding}`.replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}

export function canUsePushNotifications() {
  return Boolean(
    VAPID_PUBLIC_KEY &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window,
  );
}

export async function requestPushNotifications() {
  if (!canUsePushNotifications()) {
    return { ok: false, reason: 'unsupported' };
  }

  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, reason: permission };
  }

  let subscription = await registration.pushManager.getSubscription();
  let createdSubscription = false;
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
    createdSubscription = true;
  }

  const { data, error } = await supabase.functions.invoke('subscribe-push', {
    body: {
      subscription,
      send_welcome: createdSubscription,
      user_agent: navigator.userAgent,
      source: 'portal-asnoticias',
    },
  });

  if (error || data?.success === false) {
    return { ok: false, reason: data?.error || 'subscribe_failed' };
  }

  localStorage.setItem('asnoticias_portal_push_prompt', 'accepted');
  return { ok: true };
}
