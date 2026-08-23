import { useEffect, useState } from 'react';
import { BRAND } from '@/lib/brand';

const STORAGE_KEY = 'asnoticias_portal_cookie_consent';

export default function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem(STORAGE_KEY)) setVisible(true);
  }, []);

  const saveConsent = (value: 'accepted' | 'rejected') => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      value,
      date: new Date().toISOString(),
      version: '2026-07-28',
    }));
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 z-50 rounded-lg border border-black/10 bg-white p-4 shadow-2xl shadow-black/15 md:bottom-6 md:left-6 md:right-auto md:max-w-[540px]">
      <h2 className="font-heading text-base font-bold text-foreground-950">Privacidad y cookies</h2>
      <p className="mt-2 text-sm leading-relaxed text-foreground-600">
        Usamos cookies necesarios para el funcionamiento del portal y, con tu permiso, cookies de mejora de experiencia y medición. Consulta la{' '}
        <a
          href={`${BRAND.siteUrl}/privacy-policy`}
          className="font-semibold text-[#087ea4] underline underline-offset-4 transition-colors hover:text-[#087ea4]"
        >
          Política de Privacidad
        </a>{' '}
        y la{' '}
        <a
          href={`${BRAND.siteUrl}/cookie-policy`}
          className="font-semibold text-[#087ea4] underline underline-offset-4 transition-colors hover:text-[#087ea4]"
        >
          Política de Cookies
        </a>
        .
      </p>
      <div className="mt-4 grid gap-2 sm:flex sm:items-center">
        <button
          onClick={() => saveConsent('accepted')}
          className="rounded-lg bg-[#087ea4] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-foreground-950"
        >
          Aceptar
        </button>
        <button
          onClick={() => saveConsent('rejected')}
          className="rounded-lg border border-black/10 px-4 py-2.5 text-sm font-semibold text-foreground-700 transition-colors hover:border-[#087ea4]/30 hover:text-[#087ea4]"
        >
          Rechazar opcionales
        </button>
      </div>
    </div>
  );
}
