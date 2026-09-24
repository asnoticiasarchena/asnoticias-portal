import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSEO } from '@/hooks/useSEO';

export default function ShortLinkRedirectPage({ kind = 'l' }: { kind?: 'l' | 'r' }) {
  const { code = '' } = useParams<{ code?: string }>();

  useSEO({
    title: 'Redirigiendo',
    description: 'Redirección segura de AS Noticias.',
    noIndex: true,
  });

  useEffect(() => {
    const normalizedCode = String(code || '').trim();
    if (!normalizedCode) return;
    window.location.replace(`/api/short-link?kind=${encodeURIComponent(kind)}&code=${encodeURIComponent(normalizedCode)}`);
  }, [code, kind]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background-50 px-6 text-center text-foreground-950">
      <div>
        <p className="font-heading text-2xl font-bold">Redirigiendo</p>
        <p className="mt-2 text-sm text-foreground-500">Abriendo el enlace en AS Noticias.</p>
        <Link to="/" className="mt-6 inline-flex rounded-md border border-background-200 px-4 py-2 text-sm font-bold hover:border-foreground-400">
          Ir a la portada
        </Link>
      </div>
    </main>
  );
}
