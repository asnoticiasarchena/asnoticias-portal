import { useState } from 'react';
import type { FormEvent } from 'react';
import { sponsors } from '@/lib/sponsors';
import { trackAdClick } from '@/lib/adTracking';
import { supabase } from '@/lib/supabase';

const asNoticiasAd = sponsors[0];

function AdCard({ compact = false }: { compact?: boolean }) {
  if (!asNoticiasAd) return null;

  const layoutClass = compact
    ? 'min-h-[220px] p-5'
    : 'min-h-[156px] p-5 md:p-6';

  return (
    <a
      href={asNoticiasAd.href}
      target="_blank"
      rel="sponsored noopener noreferrer"
      onClick={() => void trackAdClick(asNoticiasAd.id, { source: compact ? 'article_sidebar' : 'home_band', href: asNoticiasAd.href })}
      className={`group relative block h-full overflow-hidden rounded-lg border border-background-200 bg-white text-foreground-950 shadow-sm transition hover:border-background-300 hover:bg-[#fbfdfe] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087ea4] ${layoutClass}`}
      aria-label={asNoticiasAd.benefit}
    >
      <span className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full border border-background-200 bg-background-50 text-foreground-950 transition group-hover:border-[#087ea4] group-hover:bg-[#087ea4] group-hover:text-white">
        <i className="ri-whatsapp-line text-base" aria-hidden="true"></i>
      </span>
      <div
        className={`relative z-10 min-w-0 ${compact ? 'max-w-[330px]' : 'flex min-h-[112px] max-w-[900px] flex-col justify-center'}`}
      >
        <p className="mb-2 inline-flex w-fit items-center gap-2 rounded-full bg-[#e6f5fa] px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-[#087ea4]">
          <i className="ri-megaphone-line" aria-hidden="true"></i>
          Publicidad local
        </p>
        <h3 className={`font-heading font-bold leading-tight text-foreground-950 ${compact ? 'max-w-[285px] text-xl' : 'text-xl md:text-2xl'}`}>
          {asNoticiasAd.benefit}
        </h3>
        <p className={`mt-2 leading-relaxed text-foreground-600 ${compact ? 'max-w-[270px] text-sm' : 'max-w-[620px] text-sm'}`}>
          {asNoticiasAd.description}
        </p>
        <span className={`mt-4 inline-flex w-fit items-center gap-2 rounded-full bg-foreground-950 font-bold text-background-50 transition group-hover:bg-[#087ea4] ${
          compact ? 'px-4 py-2.5 text-sm' : 'px-4 py-2 text-sm'
        }`}>
          {asNoticiasAd.cta}
          <i className="ri-arrow-right-line" aria-hidden="true"></i>
        </span>
      </div>
    </a>
  );
}

function NewsletterCard() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('');
    setError('');
    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const { data, error: functionError } = await supabase.functions.invoke('subscribe-newsletter', {
        body: {
          email: cleanEmail,
          name: cleanEmail.split('@')[0] || 'Lector AS Noticias',
          subscription_type: 'newsletter',
          source: 'home_newsletter_cta',
          company_alt: '',
        },
      });
      if (functionError || data?.success === false) throw new Error(data?.error || 'No se pudo completar la suscripción.');
      setMessage('Suscripción confirmada.');
      setEmail('');
      window.setTimeout(() => setMessage(''), 4200);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'No se pudo completar la suscripción.');
      window.setTimeout(() => setError(''), 5200);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="relative h-full overflow-hidden rounded-lg border border-background-200 bg-foreground-950 p-5 text-white shadow-sm md:p-6">
      {(message || error) && (
        <div className={`absolute right-4 top-4 rounded-md border px-3 py-2 text-xs font-bold shadow-lg ${message ? 'border-emerald-300/40 bg-emerald-500 text-white' : 'border-red-300/40 bg-red-500 text-white'}`} role="status">
          {message || error}
        </div>
      )}
      <div>
        <p className="mb-2 inline-flex w-fit items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white/80">
          <i className="ri-mail-send-line" aria-hidden="true"></i>
          Newsletter
        </p>
        <h3 className="font-heading text-xl font-bold leading-tight md:text-2xl">Recibe las noticias clave</h3>
        <p className="mt-2 max-w-[560px] text-sm leading-relaxed text-white/65">
          Archena, Valle de Ricote y Murcia en tu email cuando publiquemos una noticia relevante.
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            type="email"
            required
            placeholder="tu@email.com"
            className="h-11 rounded-md border border-white/10 bg-white/10 px-3 text-sm font-semibold text-white outline-none placeholder:text-white/35 focus:border-[#087ea4]"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066a8c] disabled:opacity-60"
          >
            {loading ? <i className="ri-loader-4-line animate-spin" aria-hidden="true"></i> : <i className="ri-send-plane-line" aria-hidden="true"></i>}
            Suscribirme
          </button>
        </div>
      </div>
    </form>
  );
}

export function SponsorsBand() {
  return (
    <section className="w-full border-y border-background-200/70 bg-background-50" aria-label="AS Noticias">
      <div className="mx-auto max-w-[1400px] px-4 py-3 md:px-6">
        <div className="grid gap-3 lg:grid-cols-2">
          <AdCard />
          <NewsletterCard />
        </div>
      </div>
    </section>
  );
}

export function SponsorSidebarStack({ className = '' }: { className?: string }) {
  return (
    <aside className={className} aria-label="AS Noticias">
      <div className="overflow-hidden rounded-lg border border-background-200">
        <AdCard compact />
      </div>
    </aside>
  );
}
