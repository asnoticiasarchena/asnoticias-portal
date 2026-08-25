import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import Navbar from '@/components/feature/Navbar';
import { supabase } from '@/lib/supabase';
import { ensureFormiReaderAccount } from '@/lib/portalAuth';
import { resetEditorialAccessCache } from '@/hooks/useEditorialAccess';
import { useSEO } from '@/hooks/useSEO';

function safeNext(value: string | null) {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return '/';
  if (value.startsWith('/auth/callback')) return '/';
  return value;
}

export default function AuthCallbackPage() {
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);

  useSEO({
    title: 'Entrando',
    description: 'Conectando tu cuenta de AS Noticias al portal.',
    canonicalUrl: 'https://asnoticias.es/auth/callback',
  });

  useEffect(() => {
    let active = true;

    const complete = async () => {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      const next = safeNext(params.get('next'));

      try {
        let user = null;
        if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
          user = data.session?.user || null;
        }

        if (!user) {
          const { data } = await supabase.auth.getSession();
          user = data.session?.user || null;
        }

        if (!user) throw new Error('No se pudo crear la sesión.');
        resetEditorialAccessCache();
        await ensureFormiReaderAccount(user);
        if (active) navigate(next, { replace: true });
      } catch {
        if (active) setFailed(true);
      }
    };

    void complete();
    return () => {
      active = false;
    };
  }, [navigate]);

  if (failed) return <Navigate to="/login?erro=acesso" replace />;

  return (
    <div className="min-h-screen bg-background-50">
      <Navbar />
      <main className="flex min-h-screen items-center justify-center px-4 pt-20">
        <div className="text-center">
          <div className="mx-auto mb-5 flex h-12 w-12 animate-spin items-center justify-center rounded-full border-2 border-background-200 border-t-accent-500" />
          <h1 className="font-heading text-xl font-bold text-foreground-950">Entrando en el portal</h1>
        </div>
      </main>
    </div>
  );
}
