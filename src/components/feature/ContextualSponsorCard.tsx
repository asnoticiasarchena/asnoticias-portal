import { useEffect, useMemo, useRef, useState } from 'react';
import type { NewsItem } from '@/mocks/newsData';

interface SponsorPlacement {
  assignmentId: string;
  campaignId: string;
  sponsorId: string;
  companyName: string;
  tagline: string;
  logoUrl: string;
  targetUrl: string;
  disclosure: string;
  placement: string;
  campaignName: string;
}

interface PlacementResponse {
  success?: boolean;
  sponsor?: SponsorPlacement | null;
}

interface ContextualSponsorCardProps {
  news: NewsItem;
  placement?: string;
  className?: string;
}

function buildPlacementUrl(news: NewsItem, placement: string) {
  const params = new URLSearchParams();
  if (news.id) params.set('post_id', news.id);
  if (news.slug) params.set('slug', news.slug);
  params.set('placement', placement);
  if (import.meta.env.VITE_ASNOTICIAS_ADVERTISING_DEMO_SPONSOR) {
    params.set('demo', String(import.meta.env.VITE_ASNOTICIAS_ADVERTISING_DEMO_SPONSOR));
  }
  return `/api/advertising-placement?${params.toString()}`;
}

function trackSponsorEvent(sponsor: SponsorPlacement, news: NewsItem, eventType: 'impression' | 'click', source: string) {
  void fetch('/api/advertising-placement', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({
      action: 'event',
      assignmentId: sponsor.assignmentId,
      campaignId: sponsor.campaignId,
      postId: news.id,
      eventType,
      source,
      href: sponsor.targetUrl,
      pagePath: `${window.location.pathname}${window.location.search}`,
    }),
  }).catch(() => undefined);
}

function sponsorDisclosureLabel(value?: string) {
  const clean = String(value || '').trim();
  if (!clean || /^con el apoyo de$/i.test(clean) || /^patrocinado por$/i.test(clean)) return 'Patrocinado';
  return clean;
}

export default function ContextualSponsorCard({ news, placement = 'article_context', className = '' }: ContextualSponsorCardProps) {
  const [sponsor, setSponsor] = useState<SponsorPlacement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const trackedRef = useRef(false);

  const placementUrl = useMemo(() => buildPlacementUrl(news, placement), [news, placement]);

  useEffect(() => {
    let active = true;
    trackedRef.current = false;
    setSponsor(null);
    setLoaded(false);

    void fetch(placementUrl)
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as PlacementResponse | null;
        if (!active) return;
        setSponsor(response.ok && payload?.success ? payload.sponsor || null : null);
      })
      .catch(() => {
        if (active) setSponsor(null);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [placementUrl]);

  useEffect(() => {
    if (!sponsor || trackedRef.current) return;
    trackedRef.current = true;
    trackSponsorEvent(sponsor, news, 'impression', 'article_card');
  }, [news, sponsor]);

  if (!loaded || !sponsor) return null;

  return (
    <aside className={`my-10 overflow-hidden rounded-lg border border-background-200 bg-white shadow-[0_18px_45px_rgba(15,23,42,0.06)] ${className}`} aria-label="Patrocinio contextual">
      <a
        href={sponsor.targetUrl}
        target="_blank"
        rel="sponsored noopener noreferrer"
        onClick={() => trackSponsorEvent(sponsor, news, 'click', 'article_card')}
        className="group relative grid gap-4 p-4 pr-16 transition hover:bg-background-50 sm:grid-cols-[80px_minmax(0,1fr)_auto] sm:items-center sm:pr-4 md:p-5"
      >
        <span className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full bg-background-100 text-lg text-foreground-950 transition group-hover:bg-foreground-950 group-hover:text-white sm:hidden">
          <i className="ri-arrow-right-up-line" aria-hidden="true" />
        </span>
        <div className="flex aspect-square h-16 w-16 shrink-0 items-center justify-center sm:h-20 sm:w-20">
          <img src={sponsor.logoUrl} alt={sponsor.companyName} className="h-full w-full object-contain" loading="lazy" />
        </div>
        <div className="min-w-0">
          <p className="text-[9px] font-medium leading-none text-foreground-400">
            {sponsorDisclosureLabel(sponsor.disclosure)}
          </p>
          <h2 className="mt-1 font-heading text-lg font-bold leading-tight text-foreground-950 md:text-xl">
            {sponsor.companyName}
          </h2>
          <p className="mt-1 text-sm font-semibold leading-6 text-foreground-600">
            {sponsor.tagline}
          </p>
        </div>
        <span className="hidden h-10 w-fit items-center justify-center gap-2 rounded-md bg-foreground-950 px-4 text-sm font-bold text-white transition group-hover:bg-[#087ea4] sm:inline-flex">
          Conocer más
          <i className="ri-arrow-right-line" aria-hidden="true"></i>
        </span>
      </a>
    </aside>
  );
}
