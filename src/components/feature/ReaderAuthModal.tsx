import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { countries, getPhoneMinDigits, maskPhone, onlyDigits, type CountryOption } from '@/lib/phoneCountries';
import {
  createFormiPortalReaderWithEmail,
  ensureFormiReaderAccount,
  ensurePortalSupabaseSessionFromFormiApp,
  signInWithFormiAppEmail,
  startPortalSocialSignIn,
  type PortalSocialProvider,
} from '@/lib/portalAuth';

type AuthMode = 'login' | 'signup';
type AuthField = 'name' | 'email' | 'phone' | 'password';
type AuthFieldErrors = Partial<Record<AuthField, string>>;

interface AuthToast {
  text: string;
  variant: 'error' | 'success';
}

interface ReaderAuthModalProps {
  open: boolean;
  onClose: () => void;
  initialMode?: AuthMode;
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function isExistingAccountError(message: string) {
  return /já existe|already|registered|exists|duplicate|email_exists|conflict/i.test(message);
}

function inputClass(hasError: boolean, extra = '') {
  return `w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors ${extra} ${
    hasError
      ? 'border-red-500 bg-red-50/70 focus:border-red-500'
      : 'border-background-200 bg-background-100 focus:border-accent-500'
  }`;
}

export default function ReaderAuthModal({ open, onClose, initialMode = 'login' }: ReaderAuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [country, setCountry] = useState<CountryOption>(countries[0]);
  const [phone, setPhone] = useState('');
  const [companyAlt, setCompanyAlt] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [toast, setToast] = useState<AuthToast | null>(null);
  const [loading, setLoading] = useState(false);
  const phoneDigits = useMemo(() => onlyDigits(phone, country.maxDigits), [country.maxDigits, phone]);
  const maskedPhone = useMemo(() => maskPhone(phoneDigits, country), [country, phoneDigits]);

  useEffect(() => {
    if (open) setMode(initialMode);
  }, [initialMode, open]);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  if (!open) return null;

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError('');
    setFieldErrors({});
  };

  const clearFieldError = (field: AuthField) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setFieldErrors({});

    const normalizedEmail = email.trim().toLowerCase();
    const nextErrors: AuthFieldErrors = {};

    if (!isValidEmail(normalizedEmail)) nextErrors.email = 'Introduce un email válido.';
    if (!password) nextErrors.password = 'Introduce tu contraseña.';

    if (mode === 'signup') {
      const cleanName = name.trim();
      const minDigits = getPhoneMinDigits(country);
      if (!cleanName) nextErrors.name = 'Introduce tu nombre.';
      if (phoneDigits.length < minDigits) nextErrors.phone = 'Introduce un teléfono completo.';
      if (password.length < 8) nextErrors.password = 'La contraseña debe tener al menos 8 caracteres.';
    }

    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      return;
    }

    setLoading(true);
    if (companyAlt.trim()) {
      setLoading(false);
      onClose();
      return;
    }

    if (mode === 'signup') {
      const cleanName = name.trim();

      try {
        await createFormiPortalReaderWithEmail({
          name: cleanName,
          email: normalizedEmail,
          password,
          phone: `${country.dial}${phoneDigits}`.replace(/\D/g, ''),
          country: country.name,
        });
      } catch (createError) {
        const errorMessage = createError instanceof Error ? createError.message : 'No se pudo crear la cuenta ahora.';
        if (isExistingAccountError(errorMessage)) {
          setFieldErrors({ email: 'Ya existe una cuenta con este email. Usa Acceso o recupera tu contraseña.' });
          setToast({ text: 'Ya existe una cuenta con este email.', variant: 'error' });
        } else if (/first_access/i.test(errorMessage)) {
          setFieldErrors({ email: 'Esta cuenta ya existe. Active el primer acceso desde el login de AS Noticias.' });
          setToast({ text: 'Esta cuenta ya existe. Usa Acceso o recupera el acceso.', variant: 'error' });
        } else {
          setError(errorMessage);
        }
        setLoading(false);
        return;
      }
    } else {
      try {
        await signInWithFormiAppEmail(normalizedEmail, password);
      } catch {
        setLoading(false);
        setFieldErrors({
          email: 'Revisa el email indicado.',
          password: 'Revisa la contraseña indicada.',
        });
        setError('Email o contraseña no válidos.');
        return;
      }
    }

    let syncedUser = await ensurePortalSupabaseSessionFromFormiApp({ force: true });
    if (!syncedUser) {
      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (signInError) {
        setLoading(false);
        onClose();
        window.location.reload();
        return;
      }

      syncedUser = signInData.user || null;
    }

    setLoading(false);
    if (syncedUser) {
      await ensureFormiReaderAccount(syncedUser);
    }

    onClose();
  };

  const socialSignIn = async (provider: PortalSocialProvider) => {
    setError('');
    setFieldErrors({});
    setLoading(true);
    try {
      await startPortalSocialSignIn(provider);
    } catch {
      setLoading(false);
      setError(provider === 'google'
        ? 'No se pudo entrar con Google ahora.'
        : 'No se pudo entrar con Facebook ahora.');
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/55 flex items-center justify-center px-4">
      <section className="max-h-[92vh] w-full max-w-[480px] overflow-y-auto rounded-xl border border-background-200 bg-background-50 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="font-heading text-xl font-bold text-foreground-950">Accede a tu cuenta de AS Noticias</h2>
            <p className="text-sm text-foreground-500 mt-1">Entra o crea tu cuenta para comentar, responder, dar me gusta y seguir tu actividad.</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full hover:bg-background-100 text-foreground-500" aria-label="Cerrar">
            <i className="ri-close-line" />
          </button>
        </div>

        <div className="mb-4 grid grid-cols-2 rounded-lg border border-background-200 bg-background-100 p-1">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`rounded-md px-3 py-2 text-sm font-bold ${mode === 'login' ? 'bg-background-50 text-foreground-950 shadow-sm' : 'text-foreground-500'}`}
          >
            Acceso
          </button>
          <button
            type="button"
            onClick={() => switchMode('signup')}
            className={`rounded-md px-3 py-2 text-sm font-bold ${mode === 'signup' ? 'bg-background-50 text-foreground-950 shadow-sm' : 'text-foreground-500'}`}
          >
            Crear cuenta
          </button>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void socialSignIn('google')}
            disabled={loading}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-background-200 bg-background-50 px-3 text-sm font-bold text-foreground-800 transition hover:border-foreground-300 hover:bg-background-100 disabled:opacity-60"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
            </svg>
            Google
          </button>
          <button
            type="button"
            onClick={() => void socialSignIn('facebook')}
            disabled={loading}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-background-200 bg-background-50 px-3 text-sm font-bold text-foreground-800 transition hover:border-foreground-300 hover:bg-background-100 disabled:opacity-60"
          >
            <i className="ri-facebook-fill text-lg text-[#1877F2]" />
            Facebook
          </button>
        </div>

        <div className="mb-4 flex items-center gap-3">
          <span className="h-px flex-1 bg-background-200" />
          <span className="text-[11px] font-bold text-foreground-400">o usa email</span>
          <span className="h-px flex-1 bg-background-200" />
        </div>

        <form onSubmit={submit} className="space-y-3">
          <input type="text" name="company_alt" tabIndex={-1} autoComplete="off" aria-hidden="true" value={companyAlt} onChange={(event) => setCompanyAlt(event.target.value)} className="honeypot-field" />
          {mode === 'signup' && (
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-foreground-600">Nombre</span>
              <input
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  clearFieldError('name');
                }}
                placeholder="Tu nombre completo"
                className={inputClass(Boolean(fieldErrors.name))}
                autoComplete="name"
                required
              />
              {fieldErrors.name && <span className="mt-1 block text-xs font-semibold text-red-600">{fieldErrors.name}</span>}
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-foreground-600">Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                clearFieldError('email');
              }}
              placeholder="tuemail@ejemplo.com"
              className={inputClass(Boolean(fieldErrors.email))}
              autoComplete="email"
              required
            />
            {fieldErrors.email && <span className="mt-1 block text-xs font-semibold text-red-600">{fieldErrors.email}</span>}
          </label>
          {mode === 'signup' && (
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-foreground-600">Teléfono</span>
              <div className={`flex rounded-lg border bg-background-100 transition-colors ${fieldErrors.phone ? 'border-red-500' : 'border-background-200 focus-within:border-accent-500'}`}>
                <select
                  value={country.iso}
                  onChange={(event) => {
                    const selected = countries.find((item) => item.iso === event.target.value) || countries[0];
                    setCountry(selected);
                    setPhone(onlyDigits(phone, selected.maxDigits));
                    clearFieldError('phone');
                  }}
                  aria-label="País del teléfono"
                  className="w-[136px] rounded-l-lg border-0 bg-transparent px-3 py-2.5 text-sm outline-none sm:w-[168px]"
                >
                  {countries.map((item) => (
                    <option key={item.iso} value={item.iso}>
                      {item.flag} {item.name} {item.dial}
                    </option>
                  ))}
                </select>
                <input
                  inputMode="numeric"
                  value={maskedPhone}
                  onChange={(event) => {
                    setPhone(onlyDigits(event.target.value, country.maxDigits));
                    clearFieldError('phone');
                  }}
                  placeholder={country.iso === 'BR' ? '(11) 99999-9999' : '(999) 999-9999'}
                  className={`min-w-0 flex-1 rounded-r-lg border-0 border-l bg-transparent px-3 py-2.5 text-sm outline-none ${fieldErrors.phone ? 'border-red-300' : 'border-background-200'}`}
                  required
                />
              </div>
              {fieldErrors.phone && <span className="mt-1 block text-xs font-semibold text-red-600">{fieldErrors.phone}</span>}
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-foreground-600">Contraseña</span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  clearFieldError('password');
                }}
                placeholder={mode === 'signup' ? 'Crea una contraseña de 8 caracteres' : 'Introduce tu contraseña'}
                className={inputClass(Boolean(fieldErrors.password), 'pr-11')}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                minLength={mode === 'signup' ? 8 : undefined}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-foreground-400 hover:bg-background-200 hover:text-foreground-800"
                aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
              >
                <i className={showPassword ? 'ri-eye-off-line' : 'ri-eye-line'} />
              </button>
            </div>
            {fieldErrors.password && <span className="mt-1 block text-xs font-semibold text-red-600">{fieldErrors.password}</span>}
          </label>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button disabled={loading} className="w-full rounded-lg bg-foreground-950 text-background-50 px-4 py-3 text-sm font-bold disabled:opacity-60">
            {loading ? 'Espera...' : mode === 'signup' ? 'Crear cuenta y acceder' : 'Acceder'}
          </button>
          <Link to="/login" onClick={onClose} className="block text-center text-sm text-foreground-500 hover:text-accent-700">
            Recuperar contraseña
          </Link>
        </form>
        {toast && (
          <div className={`fixed right-4 top-4 z-[90] flex max-w-[360px] items-center gap-3 rounded-lg border px-4 py-3 text-sm font-semibold shadow-xl ${toast.variant === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
            <i className={toast.variant === 'error' ? 'ri-error-warning-line' : 'ri-check-line'} />
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} className="ml-auto text-current/60 hover:text-current" aria-label="Cerrar aviso">
              <i className="ri-close-line" />
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
