import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import { countries, getPhoneMinDigits, maskPhone, onlyDigits, phonePlaceholder, type CountryOption } from '@/lib/phoneCountries';
import {
  createFormiPortalReaderWithEmail,
  ensureFormiReaderAccount,
  ensurePortalSupabaseSessionFromFormiApp,
  signInWithFormiAppEmail,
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
  onAuthenticated?: (user: User) => void;
}

const defaultCountry = countries.find((item) => item.iso === 'ES') || countries[0];

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function isExistingAccountError(message: string) {
  return /já existe|already|registered|exists|duplicate|email_exists|conflict|cuenta ya existe/i.test(message);
}

function inputClass(hasError: boolean, extra = '') {
  return `w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors ${extra} ${
    hasError
      ? 'border-red-500 bg-red-50/70 focus:border-red-500'
      : 'border-background-200 bg-background-100 focus:border-accent-500'
  }`;
}

function countryMatches(country: CountryOption, query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return [
    country.name,
    country.iso,
    country.dial,
    country.dial.replace(/\D/g, ''),
  ].some((value) => String(value || '').toLowerCase().includes(normalized));
}

export default function ReaderAuthModal({
  open,
  onClose,
  initialMode = 'login',
  onAuthenticated,
}: ReaderAuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [country, setCountry] = useState<CountryOption>(defaultCountry);
  const [countryOpen, setCountryOpen] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [phone, setPhone] = useState('');
  const [companyAlt, setCompanyAlt] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [toast, setToast] = useState<AuthToast | null>(null);
  const [loading, setLoading] = useState(false);
  const countryMenuRef = useRef<HTMLDivElement | null>(null);
  const phoneDigits = useMemo(() => onlyDigits(phone, country.maxDigits), [country.maxDigits, phone]);
  const maskedPhone = useMemo(() => maskPhone(phoneDigits, country), [country, phoneDigits]);
  const filteredCountries = useMemo(
    () => countries.filter((item) => countryMatches(item, countrySearch)).slice(0, 240),
    [countrySearch],
  );

  useEffect(() => {
    if (open) setMode(initialMode);
  }, [initialMode, open]);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (!countryOpen) return undefined;

    const handlePointerDown = (event: PointerEvent) => {
      if (!countryMenuRef.current?.contains(event.target as Node)) setCountryOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCountryOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [countryOpen]);

  if (!open) return null;

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError('');
    setFieldErrors({});
    setToast(null);
  };

  const clearFieldError = (field: AuthField) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const selectCountry = (nextCountry: CountryOption) => {
    setCountry(nextCountry);
    setPhone(onlyDigits(phone, nextCountry.maxDigits));
    setCountryOpen(false);
    setCountrySearch('');
    clearFieldError('phone');
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setFieldErrors({});
    setToast(null);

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
    try {
      if (companyAlt.trim()) {
        setToast({ text: 'Cuenta creada correctamente.', variant: 'success' });
        window.setTimeout(onClose, 500);
        return;
      }

      let authenticatedUser: User | null = null;

      if (mode === 'signup') {
        await createFormiPortalReaderWithEmail({
          name: name.trim(),
          email: normalizedEmail,
          password,
          phoneCountryCode: country.dial,
          phoneCountryName: country.name,
          phoneCountryIso: country.iso,
          phoneNumber: phoneDigits,
        });

        const result = await signInWithFormiAppEmail(normalizedEmail, password);
        authenticatedUser = result.user;
      } else {
        const result = await signInWithFormiAppEmail(normalizedEmail, password);
        authenticatedUser = result.user;
      }

      const syncedUser = await ensurePortalSupabaseSessionFromFormiApp({ force: true }) || authenticatedUser;
      if (!syncedUser) {
        throw new Error('No se pudo iniciar sesión automáticamente. Inténtalo de nuevo.');
      }

      await ensureFormiReaderAccount(syncedUser);
      onAuthenticated?.(syncedUser);
      setToast({ text: mode === 'signup' ? 'Cuenta creada. Ya estás dentro.' : 'Sesión iniciada.', variant: 'success' });
      window.setTimeout(onClose, 650);
    } catch (submitError) {
      const errorMessage = submitError instanceof Error ? submitError.message : 'No se pudo completar el acceso ahora.';
      if (mode === 'signup' && isExistingAccountError(errorMessage)) {
        setFieldErrors({ email: 'Ya existe una cuenta con este email. Usa Acceso o recupera tu contraseña.' });
        setToast({ text: 'Ya existe una cuenta con este email.', variant: 'error' });
      } else {
        setError(errorMessage);
        setToast({ text: errorMessage, variant: 'error' });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 px-4">
      <section className="max-h-[92vh] w-full max-w-[480px] overflow-y-auto rounded-xl border border-background-200 bg-background-50 p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-heading text-xl font-bold text-foreground-950">Accede a tu cuenta de AS Noticias</h2>
            <p className="mt-1 text-sm text-foreground-500">Entra o crea tu cuenta para comentar, responder, dar me gusta y seguir tu actividad.</p>
          </div>
          <button onClick={onClose} className="h-8 w-8 rounded-full text-foreground-500 hover:bg-background-100" aria-label="Cerrar">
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
                <div ref={countryMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setCountryOpen((current) => !current)}
                    className="flex h-full min-h-[42px] w-[92px] items-center justify-center gap-1 rounded-l-lg border-r border-background-200 bg-background-100 px-2 text-sm font-semibold text-foreground-700 outline-none transition hover:bg-background-150"
                    aria-label="Seleccionar país del teléfono"
                    aria-expanded={countryOpen}
                  >
                    <span>{country.dial}</span>
                    <i className="ri-arrow-down-s-line text-foreground-400" aria-hidden="true" />
                  </button>
                  {countryOpen && (
                    <div className="absolute left-0 top-[calc(100%+6px)] z-[95] w-[320px] max-w-[calc(100vw-48px)] overflow-hidden rounded-lg border border-background-200 bg-white shadow-2xl">
                      <div className="border-b border-background-200 p-2">
                        <input
                          value={countrySearch}
                          onChange={(event) => setCountrySearch(event.target.value)}
                          placeholder="Buscar país o prefijo"
                          className="h-9 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-accent-500"
                          autoFocus
                        />
                      </div>
                      <div className="max-h-64 overflow-y-auto py-1">
                        {filteredCountries.length ? filteredCountries.map((item) => (
                          <button
                            key={item.iso}
                            type="button"
                            onClick={() => selectCountry(item)}
                            className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm ${item.iso === country.iso ? 'bg-accent-50 text-accent-800' : 'text-foreground-800 hover:bg-background-100'}`}
                          >
                            <span className="min-w-0 truncate">
                              <span className="mr-2">{item.flag}</span>
                              {item.name}
                            </span>
                            <span className="shrink-0 font-bold text-foreground-500">{item.dial}</span>
                          </button>
                        )) : (
                          <p className="px-3 py-4 text-sm text-foreground-500">No se encontró ningún país.</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <input
                  inputMode="numeric"
                  value={maskedPhone}
                  onChange={(event) => {
                    setPhone(onlyDigits(event.target.value, country.maxDigits));
                    clearFieldError('phone');
                  }}
                  placeholder={phonePlaceholder(country)}
                  className={`min-w-0 flex-1 rounded-r-lg border-0 bg-transparent px-3 py-2.5 text-sm outline-none ${fieldErrors.phone ? 'border-red-300' : 'border-background-200'}`}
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
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
          <button disabled={loading} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-foreground-950 px-4 py-3 text-sm font-bold text-background-50 disabled:opacity-60">
            {loading && <i className="ri-loader-4-line animate-spin" aria-hidden="true" />}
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
