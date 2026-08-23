import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { buildFormiLoginUrl, buildPortalUrl } from '@/lib/brand';
import { fetchFormiAppSessionUser } from '@/lib/formiAppSession';
import { ensurePortalSupabaseSessionFromFormiApp } from '@/lib/portalAuth';
import { useSEO } from '@/hooks/useSEO';

function resolvePortalRedirect(rawRedirect: string | null) {
  if (!rawRedirect) return buildPortalUrl('/conta');
  if (rawRedirect.startsWith('https://asnoticias.es')) return rawRedirect;
  if (/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(rawRedirect)) return rawRedirect;
  if (rawRedirect.startsWith('/')) return buildPortalUrl(rawRedirect);
  return buildPortalUrl('/conta');
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useSEO({
    title: 'Acceso',
    description: 'Accede a tu cuenta de AS Noticias para comentar, dar me gusta, seguir tu actividad y entrar en el área de cuenta del portal.',
    keywords: 'AS Noticias, login, conta AS Noticias, AS Noticias',
    canonicalUrl: 'https://asnoticias.es/login',
    ogType: 'website',
  });

  useEffect(() => {
    let active = true;

    const routeLogin = async () => {
      const redirectTo = resolvePortalRedirect(searchParams.get('redirect'));
      const target = new URL(redirectTo);
      const { data } = await supabase.auth.getSession();
      if (!active) return;

      if (data.session?.user) {
        navigate(`${target.pathname}${target.search}${target.hash}`, { replace: true });
        return;
      }

      const appSessionUser = await fetchFormiAppSessionUser();
      if (!active) return;

      if (appSessionUser) {
        await ensurePortalSupabaseSessionFromFormiApp();
        if (!active) return;
        navigate(`${target.pathname}${target.search}${target.hash}`, { replace: true });
        return;
      }

      window.location.replace(buildFormiLoginUrl(redirectTo));
    };

    void routeLogin();
    return () => {
      active = false;
    };
  }, [navigate, searchParams]);

  return (
    <main className="min-h-screen bg-background-50" aria-label="Redirecionamento de login" />
  );
}
