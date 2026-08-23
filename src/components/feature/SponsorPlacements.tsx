import type { CSSProperties } from 'react';
import { sponsors } from '@/lib/sponsors';
import { trackAdClick } from '@/lib/adTracking';

const formiAd = sponsors[0];

function FormiAdVisual({ compact = false }: { compact?: boolean }) {
  const imageStyle = compact ? undefined : { left: 'clamp(18px, calc(50% - 455px), 220px)' };

  return (
    <img
      src="/brand/formi-ad-visual.webp"
      alt=""
      style={imageStyle}
      className={`pointer-events-none absolute object-contain object-bottom ${
        compact
          ? 'bottom-[-52px] left-4 hidden h-[188px] w-auto md:block'
          : 'bottom-[-132px] hidden h-[292px] w-auto md:block'
      }`}
      loading="lazy"
    />
  );
}

function FormiAdCard({ compact = false, visual = true }: { compact?: boolean; visual?: boolean }) {
  if (!formiAd) return null;

  const layoutClass = compact
    ? visual ? 'min-h-[316px] p-5 pr-12 pb-[168px]' : 'min-h-[220px] p-5 pr-12'
    : 'min-h-[176px] p-5 pr-14 md:min-h-[168px] md:p-5 md:pr-16';

  const textStyle = compact ? undefined : { '--formi-ad-text-offset': 'clamp(150px, calc(50% - 215px), 390px)' } as CSSProperties;

  return (
    <a
      href={formiAd.href}
      target="_blank"
      rel="sponsored noopener noreferrer"
      onClick={() => void trackAdClick(formiAd.id, { source: compact ? 'formi_article_sidebar' : 'formi_home_band', href: formiAd.href })}
      className={`group relative block h-full overflow-hidden bg-[#fff7e8] text-foreground-950 transition hover:bg-[#fff0cf] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087ea4] ${layoutClass}`}
      aria-label={formiAd.benefit}
    >
      <span className="absolute right-4 top-4 flex h-7 w-7 items-center justify-center rounded-full border border-[#087ea4]/45 bg-background-50/80 text-foreground-950 transition group-hover:border-foreground-950 group-hover:bg-foreground-950 group-hover:text-background-50">
        <i className="ri-arrow-right-up-line text-sm" aria-hidden="true"></i>
      </span>
      {visual && <FormiAdVisual compact={compact} />}
      <div
        style={textStyle}
        className={`relative z-10 min-w-0 ${compact ? 'max-w-[330px]' : 'flex min-h-[128px] max-w-[780px] flex-col justify-center md:ml-[var(--formi-ad-text-offset)]'}`}
      >
        <h3 className={`font-heading font-bold leading-tight text-foreground-950 ${compact ? 'max-w-[285px] text-xl' : 'text-base md:text-lg'}`}>
          {formiAd.benefit}
        </h3>
        <p className={`mt-1 leading-relaxed text-foreground-950/75 ${compact ? 'max-w-[270px] text-sm' : 'line-clamp-2 text-xs'}`}>
          {formiAd.description}
        </p>
        <span className={`mt-2 inline-flex w-fit items-center rounded-full bg-foreground-950 font-bold text-background-50 transition group-hover:bg-foreground-800 ${
          compact ? 'px-4 py-2.5 text-sm' : 'px-3 py-1.5 text-xs'
        }`}>
          {formiAd.cta}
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
          <FormiAdCard />
        </div>
      </div>
    </section>
  );
}

export function SponsorSidebarStack({ className = '' }: { className?: string }) {
  return (
    <aside className={className} aria-label="AS Noticias">
      <div className="overflow-hidden rounded-lg border border-[#087ea4]/35">
        <FormiAdCard compact visual={false} />
      </div>
    </aside>
  );
}
