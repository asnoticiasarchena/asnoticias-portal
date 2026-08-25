import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Navbar from '@/components/feature/Navbar';
import Footer from '@/pages/home/components/Footer';
import { supabase } from '@/lib/supabase';
import { buildPortalUrl } from '@/lib/brand';
import { ensureFormiReaderAccount } from '@/lib/portalAuth';
import { resetEditorialAccessCache } from '@/hooks/useEditorialAccess';
import { useSEO } from '@/hooks/useSEO';

type LoginMode = 'login' | 'forgot' | 'password';

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function resolvePortalRedirect(rawRedirect: string | null) {
  if (!rawRedirect) return buildPortalUrl('/conta');
  if (rawRedirect.startsWith('https://asnoticias.es')) return rawRedirect;
  if (rawRedirect.startsWith('/')) return buildPortalUrl(rawRedirect);
  return buildPortalUrl('/conta');
}

function pathFromAbsoluteUrl(url: string) {
  const target = new URL(url);
  return `${target.pathname}${target.search}${target.hash}`;
}

async function waitForAuthenticatedSession(expectedUserId: string, maxAttempts = 10) {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user?.id === expectedUserId) return data.session;
    await new Promise((resolve) => window.setTimeout(resolve, 120));
  }
  return null;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialMode: LoginMode = searchParams.get('modo') === 'crear-contrasena' ? 'password' : 'login';
  const redirectTo = useMemo(() => resolvePortalRedirect(searchParams.get('redirect')), [searchParams]);
  const [mode, setMode] = useState<LoginMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useSEO({
    title: mode === 'password' ? 'Crear contraseña' : 'Acceso',
    description: 'Accede a tu cuenta de AS Noticias o crea tu contraseña de primer acceso para entrar en el panel.',
    keywords: 'AS Noticias, acceso, panel AS Noticias, cuenta AS Noticias',
    canonicalUrl: 'https://asnoticias.es/login',
    ogType: 'website',
  });

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    let active = true;

    const completeRecoveryIfNeeded = async () => {
      const code = searchParams.get('code');
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');

      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError && active) setError('El enlace de acceso ha caducado. Solicita uno nuevo.');
      } else if (accessToken && refreshToken) {
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (sessionError && active) setError('El enlace de acceso ha caducado. Solicita uno nuevo.');
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      }

      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data.session?.user?.email) setEmail(data.session.user.email);
      setCheckingSession(false);
    };

    void completeRecoveryIfNeeded();
    return () => {
      active = false;
    };
  }, [searchParams]);

  const submitLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setMessage('');
    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setError('Introduce un email válido.');
      return;
    }
    if (!password) {
      setError('Introduce tu contraseña.');
      return;
    }

    setLoading(true);
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (signInError) throw signInError;
      if (!data.user) throw new Error('missing_user');
      await waitForAuthenticatedSession(data.user.id);
      resetEditorialAccessCache();
      await ensureFormiReaderAccount(data.user);
      window.location.replace(pathFromAbsoluteUrl(redirectTo));
    } catch {
      setError('Email o contraseña no válidos.');
    } finally {
      setLoading(false);
    }
  };

  const submitRecovery = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setMessage('');
    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setError('Introduce un email válido.');
      return;
    }

    setLoading(true);
    try {
      const { data, error: functionError } = await supabase.functions.invoke('request-password-reset', {
        body: { email: normalizedEmail, purpose: 'reset' },
      });
      if (functionError || data?.success === false) throw new Error(data?.error || 'No se pudo enviar el acceso.');
      setMessage('Te hemos enviado un email para crear una nueva contraseña.');
    } catch {
      setError('No se pudo enviar el acceso ahora.');
    } finally {
      setLoading(false);
    }
  };

  const submitPassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setMessage('');
    const nextPassword = password.trim();
    if (nextPassword.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (nextPassword !== confirmPassword.trim()) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: nextPassword });
      if (updateError) throw updateError;
      setMessage('Contraseña creada. Ya puedes entrar en tu cuenta.');
      window.setTimeout(() => navigate(pathFromAbsoluteUrl(redirectTo), { replace: true }), 650);
    } catch {
      setError('No se pudo crear la contraseña. Solicita un nuevo enlace de acceso.');
    } finally {
      setLoading(false);
    }
  };

  const cardTitle = mode === 'password' ? 'Crea tu contraseña' : mode === 'forgot' ? 'Recuperar acceso' : 'Acceso a AS Noticias';
  const cardText = mode === 'password'
    ? 'Define una contraseña segura para entrar en el panel y gestionar tu cuenta.'
    : mode === 'forgot'
      ? 'Indica tu email y te enviaremos un enlace seguro con el template oficial de AS Noticias.'
      : 'Entra con tu email y contraseña para acceder a tu cuenta y al panel interno.';

  return (
    <div className="min-h-screen bg-background-50 text-foreground-950">
      <header><Navbar /></header>
      <main className="flex min-h-screen items-center justify-center px-4 pb-14 pt-24">
        <section className="w-full max-w-[460px] rounded-xl border border-background-200 bg-white p-6 shadow-sm md:p-7">
          <Link to="/" className="mb-6 block w-fit" aria-label="AS Noticias">
            <img src="/brand/asnoticias-logo-dark.png" alt="AS Noticias" className="h-12 w-auto object-contain" />
          </Link>

          <div className="mb-6">
            <h1 className="font-heading text-2xl font-bold text-foreground-950">{cardTitle}</h1>
            <p className="mt-2 text-sm leading-relaxed text-foreground-500">{cardText}</p>
          </div>

          {checkingSession && mode === 'password' ? (
            <div className="flex items-center gap-3 rounded-lg border border-background-200 bg-background-50 px-4 py-3 text-sm font-semibold text-foreground-600">
              <i className="ri-loader-4-line animate-spin text-[#087ea4]" aria-hidden="true"></i>
              Validando enlace de acceso...
            </div>
          ) : mode === 'forgot' ? (
            <form onSubmit={submitRecovery} className="space-y-4">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-foreground-600">Email</span>
                <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="tuemail@ejemplo.com" autoComplete="email" className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-[#087ea4]" required />
              </label>
              {message && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">{message}</p>}
              {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
              <button disabled={loading} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066a8c] disabled:opacity-60">
                {loading && <i className="ri-loader-4-line animate-spin" aria-hidden="true"></i>}
                Enviar enlace
              </button>
              <button type="button" onClick={() => setMode('login')} className="w-full text-sm font-semibold text-foreground-500 hover:text-[#087ea4]">Volver al acceso</button>
            </form>
          ) : mode === 'password' ? (
            <form onSubmit={submitPassword} className="space-y-4">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-foreground-600">Nueva contraseña</span>
                <div className="relative">
                  <input type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo 8 caracteres" autoComplete="new-password" minLength={8} className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 pr-11 text-sm outline-none focus:border-[#087ea4]" required />
                  <button type="button" onClick={() => setShowPassword((current) => !current)} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-foreground-400 hover:bg-background-100" aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}>
                    <i className={showPassword ? 'ri-eye-off-line' : 'ri-eye-line'} aria-hidden="true"></i>
                  </button>
                </div>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-foreground-600">Confirmar contraseña</span>
                <input type={showPassword ? 'text' : 'password'} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Repite la contraseña" autoComplete="new-password" minLength={8} className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-[#087ea4]" required />
              </label>
              {message && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">{message}</p>}
              {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
              <button disabled={loading} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066a8c] disabled:opacity-60">
                {loading && <i className="ri-loader-4-line animate-spin" aria-hidden="true"></i>}
                Crear contraseña
              </button>
            </form>
          ) : (
            <form onSubmit={submitLogin} className="space-y-4">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-foreground-600">Email</span>
                <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="tuemail@ejemplo.com" autoComplete="email" className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-[#087ea4]" required />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-foreground-600">Contraseña</span>
                <div className="relative">
                  <input type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Introduce tu contraseña" autoComplete="current-password" className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 pr-11 text-sm outline-none focus:border-[#087ea4]" required />
                  <button type="button" onClick={() => setShowPassword((current) => !current)} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-foreground-400 hover:bg-background-100" aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}>
                    <i className={showPassword ? 'ri-eye-off-line' : 'ri-eye-line'} aria-hidden="true"></i>
                  </button>
                </div>
              </label>
              {message && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">{message}</p>}
              {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
              <button disabled={loading} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066a8c] disabled:opacity-60">
                {loading && <i className="ri-loader-4-line animate-spin" aria-hidden="true"></i>}
                Acceder
              </button>
              <button type="button" onClick={() => setMode('forgot')} className="w-full text-sm font-semibold text-foreground-500 hover:text-[#087ea4]">Recuperar contraseña</button>
            </form>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
