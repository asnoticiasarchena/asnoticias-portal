import type { CSSProperties } from 'react';
import { sponsors } from '@/lib/sponsors';
import { trackAdClick } from '@/lib/adTracking';

const asNoticiasAd = sponsors[0];

function AdCard({ compact = false }: { compact?: boolean }) {
  if (!asNoticiasAd) return null;

  const layoutClass = compact
    ? 'min-h-[220px] p-5 pr-12'
    : 'min-h-[176px] p-5 pr-14 md:min-h-[168px] md:p-5 md:pr-16';

  const textStyle = compact ? undefined : { '--asnoticias-ad-text-offset': 'clamp(0px, calc(50% - 390px), 140px)' } as CSSProperties;

  return (
    <a
      href={asNoticiasAd.href}
      target="_blank"
      rel="sponsored noopener noreferrer"
      onClick={() => void trackAdClick(asNoticiasAd.id, { source: compact ? 'article_sidebar' : 'home_band', href: asNoticiasAd.href })}
      className={`group relative block h-full overflow-hidden bg-[#eefaff] text-foreground-950 transition hover:bg-[#e3f6fc] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087ea4] ${layoutClass}`}
      aria-label={asNoticiasAd.benefit}
    >
      <span className="absolute right-4 top-4 flex h-7 w-7 items-center justify-center rounded-full border border-[#087ea4]/45 bg-background-50/80 text-foreground-950 transition group-hover:border-foreground-950 group-hover:bg-foreground-950 group-hover:text-background-50">
        <i className="ri-arrow-right-up-line text-sm" aria-hidden="true"></i>
      </span>
      <div
        style={textStyle}
        className={`relative z-10 min-w-0 ${compact ? 'max-w-[330px]' : 'flex min-h-[128px] max-w-[780px] flex-col justify-center md:ml-[var(--asnoticias-ad-text-offset)]'}`}
      >
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#087ea4]">Publicidad local</p>
        <h3 className={`font-heading font-bold leading-tight text-foreground-950 ${compact ? 'max-w-[285px] text-xl' : 'text-base md:text-lg'}`}>
          {asNoticiasAd.benefit}
        </h3>
        <p className={`mt-1 leading-relaxed text-foreground-950/75 ${compact ? 'max-w-[270px] text-sm' : 'line-clamp-2 text-xs'}`}>
          {asNoticiasAd.description}
        </p>
        <span className={`mt-2 inline-flex w-fit items-center rounded-full bg-foreground-950 font-bold text-background-50 transition group-hover:bg-foreground-800 ${
          compact ? 'px-4 py-2.5 text-sm' : 'px-3 py-1.5 text-xs'
        }`}>
          {asNoticiasAd.cta}
        </span>
      </div>
    </a>
  );
}

export function SponsorsBand() {
  return (
    <section className="w-full border-y border-background-200/70 bg-background-50" aria-label="AS Noticias">
      <div className="mx-auto max-w-[1400px] px-4 py-3 md:px-6">
        <div className="overflow-hidden rounded-lg border border-[#087ea4]/35">
          <AdCard />
        </div>
      </div>
    </section>
  );
}

export function SponsorSidebarStack({ className = '' }: { className?: string }) {
  return (
    <aside className={className} aria-label="AS Noticias">
      <div className="overflow-hidden rounded-lg border border-[#087ea4]/35">
        <AdCard compact />
      </div>
    </aside>
  );
}
