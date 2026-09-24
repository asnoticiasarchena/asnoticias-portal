import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { sponsors, type SponsorItem } from '@/lib/sponsors';
import { trackAdClick } from '@/lib/adTracking';
import { supabase } from '@/lib/supabase';

const asNoticiasAd = sponsors[0];
const fallbackFixedSponsors = asNoticiasAd ? [asNoticiasAd] : [];

type SiteToast = { text: string; variant: 'success' | 'error' };
type FixedPlacement = 'home' | 'article';

interface FixedSponsorPlacement {
  assignmentId: string;
  campaignId: string;
  sponsorId: string;
  companyName: string;
  tagline: string;
  logoUrl: string;
  assetUrl?: string;
  squareAssetUrl?: string;
  targetUrl: string;
  disclosure: string;
  placement: string;
  campaignName: string;
  productType?: 'contextual' | 'fixed' | 'bundle';
}

interface PlacementResponse {
  success?: boolean;
  sponsor?: FixedSponsorPlacement | null;
  sponsors?: FixedSponsorPlacement[];
}

type DisplaySponsor = SponsorItem & {
  assignmentId?: string;
  campaignId?: string;
  sourcePlacement?: FixedPlacement;
  disclosure?: string;
  dynamic?: boolean;
};

function fixedSponsorUrl(placement: FixedPlacement) {
  const params = new URLSearchParams({ fixedPlacement: placement });
  if (import.meta.env.VITE_ASNOTICIAS_ADVERTISING_DEMO_SPONSOR) {
    params.set('demo', String(import.meta.env.VITE_ASNOTICIAS_ADVERTISING_DEMO_SPONSOR));
  }
  return `/api/advertising-placement?${params.toString()}`;
}

function fixedPlacementToSponsor(sponsor: FixedSponsorPlacement, placement: FixedPlacement): DisplaySponsor {
  return {
    id: 'artali_energy',
    product: sponsor.companyName,
    benefit: sponsor.tagline || sponsor.companyName,
    description: sponsor.disclosure || 'Publicidad',
    cta: 'Conocer más',
    href: sponsor.targetUrl,
    logoUrl: sponsor.logoUrl,
    bannerUrl: sponsor.assetUrl || sponsor.squareAssetUrl || sponsor.logoUrl,
    squareBannerUrl: sponsor.squareAssetUrl || sponsor.assetUrl || sponsor.logoUrl,
    eyebrow: sponsor.disclosure || 'Publicidad',
    assignmentId: sponsor.assignmentId,
    campaignId: sponsor.campaignId,
    sourcePlacement: placement,
    disclosure: sponsor.disclosure,
    dynamic: Boolean(sponsor.campaignId && sponsor.campaignId !== 'demo-artaly-campaign'),
  };
}

function trackFixedSponsorEvent(sponsor: DisplaySponsor, eventType: 'impression' | 'click', source: string) {
  if (!sponsor.dynamic || !sponsor.campaignId) return;
  void fetch('/api/advertising-placement', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({
      action: 'event',
      assignmentId: sponsor.assignmentId || '',
      campaignId: sponsor.campaignId,
      eventType,
      source,
      href: sponsor.href,
      pagePath: `${window.location.pathname}${window.location.search}`,
      metadata: { placement: sponsor.sourcePlacement || source },
    }),
  }).catch(() => undefined);
}

function useFixedSponsorPlacements(placement: FixedPlacement) {
  const [placements, setPlacements] = useState<DisplaySponsor[]>(fallbackFixedSponsors);

  useEffect(() => {
    let active = true;
    void fetch(fixedSponsorUrl(placement))
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as PlacementResponse | null;
        if (!active) return;
        const fixedRows = payload?.sponsors?.length ? payload.sponsors : payload?.sponsor ? [payload.sponsor] : [];
        if (response.ok && payload?.success && fixedRows.length) {
          setPlacements(fixedRows.map((fixedSponsor) => fixedPlacementToSponsor(fixedSponsor, placement)));
          return;
        }
        setPlacements(fallbackFixedSponsors);
      })
      .catch(() => {
        if (active) setPlacements(fallbackFixedSponsors);
      });
    return () => {
      active = false;
    };
  }, [placement]);

  return placements;
}

function AdCard({ sponsor, compact = false, source, trackActive = true }: { sponsor: DisplaySponsor | null; compact?: boolean; source: string; trackActive?: boolean }) {
  const trackedRef = useRef('');

  useEffect(() => {
    if (!sponsor || !trackActive) return;
    const key = `${sponsor.campaignId || sponsor.id}:${source}`;
    if (trackedRef.current === key) return;
    trackedRef.current = key;
    trackFixedSponsorEvent(sponsor, 'impression', source);
  }, [source, sponsor, trackActive]);

  if (!sponsor) return null;

  if (sponsor.bannerUrl) {
    const bannerUrl = compact ? sponsor.squareBannerUrl || sponsor.bannerUrl : sponsor.bannerUrl;

    return (
      <a
        href={sponsor.href}
        target="_blank"
        rel="sponsored noopener noreferrer"
        onClick={() => {
          trackFixedSponsorEvent(sponsor, 'click', source);
          if (!sponsor.dynamic) void trackAdClick(sponsor.id, { source, href: sponsor.href });
        }}
        className={`group relative block overflow-hidden rounded-lg bg-transparent transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087ea4] ${
          compact ? 'aspect-square w-full' : 'aspect-square w-full lg:aspect-auto lg:h-full lg:min-h-[156px]'
        }`}
        aria-label={sponsor.benefit}
      >
        {!compact && sponsor.squareBannerUrl && (
          <img
            src={sponsor.squareBannerUrl}
            alt={`${sponsor.product}: ${sponsor.benefit}`}
            className="absolute inset-0 h-full w-full object-cover object-center lg:hidden"
            loading="lazy"
          />
        )}
        <img
          src={bannerUrl}
          alt={`${sponsor.product}: ${sponsor.benefit}`}
          className={`absolute inset-0 h-full w-full object-contain object-center ${compact ? '' : 'hidden lg:block'}`}
          loading="lazy"
        />
      </a>
    );
  }

  const layoutClass = compact
    ? 'min-h-[220px] p-5'
    : 'min-h-[156px] p-5 md:p-6';

  return (
    <a
      href={sponsor.href}
      target="_blank"
      rel="sponsored noopener noreferrer"
      onClick={() => {
        trackFixedSponsorEvent(sponsor, 'click', source);
        if (!sponsor.dynamic) void trackAdClick(sponsor.id, { source, href: sponsor.href });
      }}
      className={`group relative grid h-full overflow-hidden rounded-lg border border-background-200 bg-white text-foreground-950 shadow-sm transition hover:border-[#d7b44f] hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087ea4] ${
        compact ? `${layoutClass} grid-rows-[auto_1fr] gap-4` : `${layoutClass} grid-cols-[minmax(0,1fr)_112px] gap-5 md:grid-cols-[minmax(0,1fr)_132px]`
      }`}
      aria-label={sponsor.benefit}
    >
      <span className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[linear-gradient(90deg,#b40f17,#f2c94c)]" aria-hidden="true"></span>
      <span className="pointer-events-none absolute -bottom-24 left-6 h-44 w-44 rounded-full bg-[#f2c94c]/10 blur-3xl" aria-hidden="true"></span>
      <div className={`relative z-10 min-w-0 ${compact ? 'pb-16' : 'pb-14'}`}>
        <div className="min-w-0">
          {sponsor.eyebrow && (
            <p className="mb-2 inline-flex w-fit text-[11px] font-semibold text-foreground-400">
              {sponsor.eyebrow}
            </p>
          )}
          <h3 className={`font-heading font-bold leading-tight text-foreground-950 ${compact ? 'max-w-[285px] text-xl' : 'text-xl md:text-2xl'}`}>
            {sponsor.benefit}
          </h3>
          <p className={`mt-3 leading-relaxed text-foreground-600 ${compact ? 'max-w-[280px] text-sm' : 'max-w-[690px] text-sm md:text-[15px]'}`}>
            {sponsor.description}
          </p>
        </div>
      </div>
      {sponsor.logoUrl && (
        <div className={`relative z-10 flex aspect-square shrink-0 items-center justify-center overflow-hidden ${
          compact ? 'ml-auto h-24 w-24 self-start' : 'h-28 w-28 justify-self-end md:h-32 md:w-32'
        }`}>
          <img
            src={sponsor.logoUrl}
            alt={sponsor.product}
            className="h-full w-full object-contain"
            loading="lazy"
          />
        </div>
      )}
      <span className={`absolute bottom-5 left-5 inline-flex w-fit items-center gap-2 rounded-full bg-foreground-950 font-bold text-background-50 transition group-hover:bg-[#087ea4] md:left-6 ${
        compact ? 'px-4 py-2.5 text-sm md:left-5' : 'px-4 py-2 text-sm'
      }`}>
        {sponsor.cta}
        <i className="ri-arrow-right-line" aria-hidden="true"></i>
      </span>
    </a>
  );
}

function SponsorCarousel({ sponsors: sponsorItems, compact = false, source }: { sponsors: DisplaySponsor[]; compact?: boolean; source: string }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = sponsorItems.length;

  useEffect(() => {
    setActiveIndex((current) => count ? Math.min(current, count - 1) : 0);
  }, [count]);

  useEffect(() => {
    if (count <= 1 || paused) return undefined;
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % count);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [count, paused]);

  if (!count) return null;

  const goTo = (direction: -1 | 1) => {
    setActiveIndex((current) => (current + direction + count) % count);
  };

  return (
    <div
      className="group relative h-full overflow-hidden rounded-lg"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onPointerDown={() => setPaused(true)}
      onPointerUp={() => setPaused(false)}
      onPointerCancel={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      <div
        className="flex h-full transition-transform duration-500 ease-out"
        style={{ transform: `translateX(-${activeIndex * 100}%)` }}
      >
        {sponsorItems.map((sponsor, index) => (
          <div key={`${sponsor.campaignId || sponsor.id}-${index}`} className="h-full min-w-full">
            <AdCard sponsor={sponsor} compact={compact} source={source} trackActive={index === activeIndex} />
          </div>
        ))}
      </div>
      {count > 1 && (
        <>
          <button
            type="button"
            onClick={() => goTo(-1)}
            className="absolute left-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-foreground-950 opacity-0 shadow-sm transition hover:bg-white group-hover:opacity-100"
            aria-label="Anuncio anterior"
          >
            <i className="ri-arrow-left-s-line text-xl" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => goTo(1)}
            className="absolute right-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-foreground-950 opacity-0 shadow-sm transition hover:bg-white group-hover:opacity-100"
            aria-label="Siguiente anuncio"
          >
            <i className="ri-arrow-right-s-line text-xl" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}

function NewsletterCard({ onToast }: { onToast: (toast: SiteToast) => void }) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const { data, error: functionError } = await supabase.functions.invoke('subscribe-newsletter', {
        body: {
          email: cleanEmail,
          subscription_type: 'newsletter',
          source: 'home_newsletter_cta',
          company_alt: '',
        },
      });
      if (functionError || data?.success === false) throw new Error(data?.error || 'No se pudo completar la suscripción.');
      setEmail('');
      onToast({ variant: 'success', text: 'Suscripción confirmada. Revisa tu email.' });
    } catch (submitError) {
      onToast({ variant: 'error', text: submitError instanceof Error ? submitError.message : 'No se pudo completar la suscripción.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="relative h-full overflow-hidden rounded-lg border border-background-200 bg-foreground-950 p-5 text-white shadow-sm md:p-6">
      <div>
        <p className="mb-2 inline-flex w-fit items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/80">
          <i className="ri-mail-send-line" aria-hidden="true"></i>
          Newsletter
        </p>
        <h3 className="font-heading text-xl font-bold leading-tight md:text-2xl">Recibe las noticias clave</h3>
        <p className="mt-3 max-w-[440px] text-sm leading-relaxed text-white/65 md:text-[15px]">
          Archena, Valle de Ricote y Murcia en tu email, solo cuando publiquemos una noticia relevante.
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
  const [toast, setToast] = useState<SiteToast | null>(null);
  const fixedSponsors = useFixedSponsorPlacements('home');

  const showToast = (nextToast: SiteToast) => {
    setToast(nextToast);
    window.setTimeout(() => setToast(null), nextToast.variant === 'error' ? 5200 : 4200);
  };

  return (
    <section className="w-full border-y border-background-200/70 bg-background-50" aria-label="AS Noticias">
      <div className="mx-auto max-w-[1400px] px-4 py-3 md:px-6">
        <div className="grid gap-3 lg:grid-cols-2">
          <SponsorCarousel sponsors={fixedSponsors} source="home_fixed_slot" />
          <NewsletterCard onToast={showToast} />
        </div>
      </div>
      {toast && (
        <div className={`fixed right-4 top-4 z-[90] flex max-w-[360px] items-center gap-3 rounded-lg border px-4 py-3 text-sm font-semibold shadow-xl ${
          toast.variant === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'
        }`} role="status" aria-live="polite">
          <i className={toast.variant === 'error' ? 'ri-error-warning-line' : 'ri-check-line'} aria-hidden="true" />
          <span>{toast.text}</span>
        </div>
      )}
    </section>
  );
}

export function SponsorSidebarStack({ className = '' }: { className?: string }) {
  const fixedSponsors = useFixedSponsorPlacements('article');

  return (
    <aside className={className} aria-label="AS Noticias">
      <div className="overflow-hidden rounded-lg border border-background-200">
        <SponsorCarousel sponsors={fixedSponsors} compact source="article_fixed_slot" />
      </div>
    </aside>
  );
}
