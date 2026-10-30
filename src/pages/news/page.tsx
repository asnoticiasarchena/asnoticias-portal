import { Navigate, useParams, Link, useLocation } from 'react-router-dom';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Navbar from '@/components/feature/Navbar';
import Footer, { SuggestionCta } from '@/pages/home/components/Footer';
import MarketTicker from '@/pages/home/components/MarketTicker';
import type { NewsItem, NewsSourceLink } from '@/mocks/newsData';
import { supabase } from '@/lib/supabase';
import { useSEO } from '@/hooks/useSEO';
import { useNewsItems } from '@/hooks/useNewsItems';
import { JsonLd, buildNewsArticleSchema, buildBreadcrumbSchema } from '@/components/feature/JsonLd';
import { getRelativeTime, getNewsTimeScore } from '@/lib/timeUtils';
import { getNewsPath, getNewsUrl, resolveNewsByParam } from '@/lib/newsUrls';
import EditorialEditLink from '@/components/feature/EditorialEditLink';
import CommentsSection from '@/components/feature/CommentsSection';
import { getNewsAccessPath } from '@/lib/premium';
import BreakingNewsBadge from '@/components/feature/BreakingNewsBadge';
import { AdSenseUnit } from '@/components/feature/AdSense';
import { ADSENSE_SLOTS } from '@/lib/adsense';
import NewsImage from '@/components/feature/NewsImage';
import { SponsorSidebarStack } from '@/components/feature/SponsorPlacements';
import ContextualSponsorCard from '@/components/feature/ContextualSponsorCard';
import { BRAND, getFormCategoryLabel } from '@/lib/brand';
import PageLoader from '@/components/feature/PageLoader';
import { hasUsableNewsImage } from '@/lib/newsImages';
import { postToNewsItem, type DatabasePost } from '@/lib/postMapper';

const INSTITUTIONAL_AUTHOR_AVATAR = BRAND.logoWhite;

const CATEGORY_LABELS: Record<string, string> = {
  noticias: getFormCategoryLabel('noticias'),
  deporte: getFormCategoryLabel('deporte'),
  salud: getFormCategoryLabel('salud'),
  comercio: getFormCategoryLabel('comercio'),
  entretenimiento: getFormCategoryLabel('entretenimiento'),
  opinion: getFormCategoryLabel('opinion'),
  mercados: getFormCategoryLabel('mercados'),
  economia: getFormCategoryLabel('economia'),
  empresas: getFormCategoryLabel('empresas'),
  geopolitica: getFormCategoryLabel('geopolitica'),
  agro: getFormCategoryLabel('agro'),
  opiniao: getFormCategoryLabel('opiniao'),
  politica: getFormCategoryLabel('politica'),
  sucesos: getFormCategoryLabel('sucesos'),
  cultura: getFormCategoryLabel('cultura'),
  musica: getFormCategoryLabel('musica'),
  educacion: getFormCategoryLabel('educacion'),
  tecnologia: getFormCategoryLabel('tecnologia'),
  juegos: getFormCategoryLabel('juegos'),
  curiosidade: getFormCategoryLabel('curiosidade'),
};

const CATEGORY_COLORS: Record<string, string> = {
  noticias: 'bg-primary-100 text-primary-700',
  deporte: 'bg-secondary-100 text-secondary-700',
  salud: 'bg-accent-100 text-accent-700',
  comercio: 'bg-background-200 text-foreground-600',
  entretenimiento: 'bg-emerald-100 text-emerald-700',
  opinion: 'bg-foreground-100 text-foreground-700',
  mercados: 'bg-primary-100 text-primary-700',
  economia: 'bg-secondary-100 text-secondary-700',
  empresas: 'bg-accent-100 text-accent-700',
  geopolitica: 'bg-background-200 text-foreground-600',
  opiniao: 'bg-foreground-100 text-foreground-700',
  politica: 'bg-red-50 text-red-700',
  sucesos: 'bg-rose-50 text-rose-700',
  cultura: 'bg-violet-50 text-violet-700',
  musica: 'bg-fuchsia-50 text-fuchsia-700',
  educacion: 'bg-blue-50 text-blue-700',
  tecnologia: 'bg-teal-50 text-teal-700',
  juegos: 'bg-amber-50 text-amber-700',
  curiosidade: 'bg-cyan-50 text-cyan-700',
};

interface PublicAuthorProfile {
  id: string;
  slug: string;
  display_name: string;
  avatar_url: string | null;
  job_title: string | null;
  bio: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  instagram_url: string | null;
  x_url: string | null;
  youtube_url: string | null;
  public_email: string | null;
}

interface ArticleGalleryImage {
  url: string;
  alt?: string;
  caption?: string;
}

interface ArticleGalleryData {
  title?: string;
  credit?: string;
  images: ArticleGalleryImage[];
}

function initialsFromName(name: string) {
  const normalized = String(name || '').toLowerCase();
  if (!normalized) return '';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function isInstitutionalAuthor(name?: string | null) {
  const normalized = normalizeAuthorName(name);
  return ['redaccion', 'redaccion as noticias', 'as noticias', 'autor as noticias'].includes(normalized);
}

function normalizeAuthorName(value?: string | null) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function authorProfileMatchesPost(profile: PublicAuthorProfile | null, authorName?: string | null) {
  if (!profile) return false;
  const profileName = normalizeAuthorName(profile.display_name);
  const postName = normalizeAuthorName(authorName);
  if (!postName || isInstitutionalAuthor(postName)) return false;
  return profileName === postName || profileName.startsWith(`${postName} `) || postName.startsWith(`${profileName} `);
}

function getCategoryKeywords(category: string): string {
  const base = 'AS Noticias, Archena, Valle de Ricote, Murcia, Región de Murcia, actualidad local, noticias locales';
  switch (category) {
    case 'noticias':
    case 'mercados': return `${base}, actualidad, servicios públicos, avisos municipales, pueblos del Valle de Ricote`;
    case 'deporte':
    case 'economia': return `${base}, deporte local, fútbol, atletismo, competiciones, clubes`;
    case 'salud':
    case 'empresas': return `${base}, salud, sanidad, centro de salud, bienestar`;
    case 'comercio':
    case 'geopolitica': return `${base}, comercio local, empresas, empleo, hostelería, turismo`;
    case 'entretenimiento':
    case 'agro': return `${base}, entretenimiento, agenda, ocio, fiestas, novedades`;
    case 'opinion':
    case 'opiniao': return `${base}, opinión, análisis, artículos, vida local`;
    case 'politica': return `${base}, política municipal, ayuntamientos, pleno, gobierno regional`;
    case 'sucesos': return `${base}, sucesos, emergencias, 112, Policía, Guardia Civil, tráfico`;
    case 'cultura': return `${base}, cultura, cine, teatro, conciertos, programación local`;
    case 'educacion': return `${base}, educación, colegios, instituto, formación, juventud`;
    case 'tecnologia': return `${base}, tecnología, innovación, ciencia, digitalización`;
    case 'juegos': return `${base}, juegos, gaming, videojuegos, ajedrez, ocio interactivo`;
    default: return base;
  }
}

function getTerritoryBadgeClass(territory: string) {
  const normalized = territory
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (normalized === 'archena') return 'bg-[#087ea4] text-white';
  if (normalized === 'espana') return 'bg-rose-500 text-white';
  if (normalized === 'europa') return 'bg-indigo-500 text-white';
  if (normalized === 'region de murcia') return 'bg-emerald-600 text-white';
  if (normalized === 'murcia') return 'bg-sky-600 text-white';
  if (normalized === 'interes general') return 'bg-foreground-900 text-white';
  const puebloClasses = [
    'bg-amber-500 text-white',
    'bg-teal-600 text-white',
    'bg-violet-500 text-white',
    'bg-cyan-600 text-white',
    'bg-lime-600 text-white',
    'bg-fuchsia-500 text-white',
  ];
  let hash = 0;
  for (const char of normalized) hash = (hash + char.charCodeAt(0)) % puebloClasses.length;
  return puebloClasses[hash] || 'bg-[#087ea4] text-white';
}

function truncateDescription(text: string, maxLength: number = 158): string {
  const cleanText = decodeHtmlEntities(text);
  if (cleanText.length <= maxLength) return cleanText;
  const truncated = cleanText.substring(0, maxLength);
  const lastPeriod = truncated.lastIndexOf('.');
  const lastComma = truncated.lastIndexOf(',');
  const lastSpace = truncated.lastIndexOf(' ');
  const cutPoint = lastPeriod > 0 ? lastPeriod + 1 : lastComma > 0 ? lastComma : lastSpace;
  return truncated.substring(0, cutPoint > 0 ? cutPoint : maxLength).trim();
}

function decodeHtmlEntities(value: string): string {
  return String(value || '')
    .replace(/&#(\d+);/g, (match, code) => {
      const parsed = Number.parseInt(code, 10);
      return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : match;
    })
    .replace(/&#x([0-9a-f]+);/gi, (match, code) => {
      const parsed = Number.parseInt(code, 16);
      return Number.isFinite(parsed) ? String.fromCodePoint(parsed) : match;
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&ndash;/g, '-')
    .replace(/&mdash;/g, '-')
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&hellip;/g, '...');
}

function stripRawHtml(value: string): string {
  return decodeHtmlEntities(value)
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
      const cleanLabel = decodeHtmlEntities(String(label || '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const rawHref = decodeHtmlEntities(String(href || '')).trim();
      const nestedInternalHref = rawHref.match(/https:\/\/asnoticias\.es\/noticia\/[a-z0-9-]+/i)?.[0] || '';
      const cleanHref = /[\[\]()]/.test(rawHref) && nestedInternalHref ? nestedInternalHref : rawHref;
      return isAllowedLinkUrl(cleanHref) && cleanLabel ? `[${cleanLabel}](${cleanHref})` : cleanLabel;
    })
    .replace(/<a[^>]*>([\s\S]*?)<\/a>/gi, (_, label) => decodeHtmlEntities(String(label || '')).replace(/<[^>]+>/g, ' '))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|blockquote|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isInternalUrl(value: string) {
  return value.startsWith('/') || value.startsWith(BRAND.portalUrl);
}

function isAllowedLinkUrl(value: string) {
  if (/[\[\]]/.test(value)) return false;
  if (isInternalUrl(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isAllowedImageUrl(value: string) {
  if (isInternalUrl(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}

function getVideoEmbedUrl(value: string) {
  if (/^https:\/\/.+\.(?:mp4|mov|m4v|webm)(?:[?#].*)?$/i.test(value)) return value;
  const youtube = value.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
  if (youtube?.[1]) return `https://www.youtube.com/embed/${youtube[1]}`;
  const vimeo = value.match(/vimeo\.com\/(\d+)/);
  if (vimeo?.[1]) return `https://player.vimeo.com/video/${vimeo[1]}`;
  return '';
}

function getXPostId(value: string) {
  const candidate = String(value || '').trim();
  if (!candidate) return '';
  try {
    const url = new URL(candidate);
    if (/(^|\.)platform\.twitter\.com$/i.test(url.hostname) && /^\/embed\/Tweet\.html$/i.test(url.pathname)) {
      return url.searchParams.get('id') || '';
    }
    if (!/(^|\.)(x|twitter)\.com$/i.test(url.hostname)) return '';
    return url.pathname.match(/^\/[^/]+\/status(?:es)?\/(\d+)/i)?.[1] || '';
  } catch {
    return candidate.match(/(?:x|twitter)\.com\/[^/\s]+\/status(?:es)?\/(\d+)/i)?.[1] || '';
  }
}

function getXPostPermalink(value: string) {
  const candidate = String(value || '').trim();
  try {
    const url = new URL(candidate);
    if (/(^|\.)platform\.twitter\.com$/i.test(url.hostname) && /^\/embed\/Tweet\.html$/i.test(url.pathname)) {
      const id = url.searchParams.get('id');
      return id ? `https://x.com/i/web/status/${id}` : '';
    }
    if (/(^|\.)(x|twitter)\.com$/i.test(url.hostname) && /^\/[^/]+\/status(?:es)?\/\d+/i.test(url.pathname)) {
      url.protocol = 'https:';
      url.hostname = 'x.com';
      url.search = '';
      url.hash = '';
      return url.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function getXPostEmbedUrl(value: string) {
  const id = getXPostId(value);
  return id ? `https://platform.twitter.com/embed/Tweet.html?id=${id}` : '';
}

function getGenericEmbedUrl(value: string) {
  const candidate = String(value || '').trim();
  if (!candidate) return '';
  const video = getVideoEmbedUrl(candidate);
  if (video) return video;
  const instagram = getInstagramPermalink(candidate);
  if (instagram) return instagram;
  const xPost = getXPostEmbedUrl(candidate);
  if (xPost) return xPost;
  try {
    const url = new URL(candidate);
    if (!/^https?:$/i.test(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function getInstagramPermalink(value: string) {
  const dataPermalink = value.match(/data-instgrm-permalink=["']([^"']+)["']/i)?.[1];
  const markdownPermalink = value.match(/^\[instagram\]\(([^)]+)\)/i)?.[1];
  const rawPermalink = value.match(/https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?/i)?.[0];
  const candidate = dataPermalink || markdownPermalink || rawPermalink || '';
  try {
    const url = new URL(candidate);
    if (!/(^|\.)instagram\.com$/i.test(url.hostname)) return '';
    if (!/^\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?$/i.test(url.pathname)) return '';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

function getInstagramCaption(value: string, news?: NewsItem) {
  const permalink = getInstagramPermalink(value);
  const inlineCaption = value
    .replace(/^\[instagram\]\([^)]+\)/i, '')
    .replace(/^[-–—:\s]+/, '')
    .trim();
  if (inlineCaption.length >= 8) return inlineCaption;
  const visualReference = news?.editorialMeta?.visualReferences?.find((item) => {
    if (!item.sourceUrl || !permalink) return false;
    return getInstagramPermalink(item.sourceUrl) === permalink;
  });
  if (visualReference?.caption) return visualReference.caption;
  if (visualReference?.label) return visualReference.label;
  return `Publicación de Instagram relacionada con ${news?.title || 'esta noticia'}.`;
}

function InstagramEmbed({ permalink }: { permalink: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const processEmbed = () => {
      const instagram = (window as unknown as { instgrm?: { Embeds?: { process?: (element?: HTMLElement | null) => void } } }).instgrm;
      instagram?.Embeds?.process?.(containerRef.current);
    };
    const existingScript = document.querySelector<HTMLScriptElement>('script[src="https://www.instagram.com/embed.js"]');
    if (existingScript) {
      processEmbed();
      existingScript.addEventListener('load', processEmbed, { once: true });
      return () => existingScript.removeEventListener('load', processEmbed);
    }
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.instagram.com/embed.js';
    script.onload = processEmbed;
    document.body.appendChild(script);
    return () => {
      script.onload = null;
    };
  }, [permalink]);

  return (
    <div ref={containerRef} className="w-full">
      <blockquote
        className="instagram-media"
        data-instgrm-permalink={permalink}
        data-instgrm-version="14"
        style={{
          background: '#fff',
          border: 0,
          margin: '0 auto',
          maxWidth: 540,
          minWidth: 326,
          width: '100%',
        }}
      >
        <a href={permalink} target="_blank" rel="noreferrer">Ver esta publicación en Instagram</a>
      </blockquote>
    </div>
  );
}

function XPostEmbed({ permalink }: { permalink: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const processEmbed = () => {
      const twitter = (window as unknown as { twttr?: { widgets?: { load?: (element?: HTMLElement | null) => void } } }).twttr;
      twitter?.widgets?.load?.(containerRef.current);
    };
    const existingScript = document.querySelector<HTMLScriptElement>('script[src="https://platform.twitter.com/widgets.js"]');
    if (existingScript) {
      processEmbed();
      existingScript.addEventListener('load', processEmbed, { once: true });
      return () => existingScript.removeEventListener('load', processEmbed);
    }
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://platform.twitter.com/widgets.js';
    script.onload = processEmbed;
    document.body.appendChild(script);
    return () => {
      script.onload = null;
    };
  }, [permalink]);

  return (
    <div ref={containerRef} className="w-full max-w-[560px]">
      <blockquote
        className="twitter-tweet"
        data-dnt="true"
        data-theme="light"
        style={{
          margin: '0 auto',
        }}
      >
        <a href={permalink} target="_blank" rel="noreferrer">
          Ver esta publicación en X
        </a>
      </blockquote>
    </div>
  );
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const clean = stripRawHtml(text);
  const nodes: ReactNode[] = [];
  const pattern = /(\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*|==([^=]+)==)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(clean))) {
    if (match.index > lastIndex) nodes.push(clean.slice(lastIndex, match.index));
    if (match[2] && match[3]) {
      const href = match[3].trim();
      if (!isAllowedLinkUrl(href)) {
        nodes.push(match[2]);
      } else if (isInternalUrl(href)) {
        nodes.push(<Link key={`${match.index}-link`} to={href.replace(/^https:\/\/asnoticias\.es/, '')} className="text-accent-700 font-semibold underline underline-offset-4">{match[2]}</Link>);
      } else {
        nodes.push(
          <a key={`${match.index}-link`} href={href} target="_blank" rel="noopener noreferrer" className="text-accent-700 font-semibold underline underline-offset-4">
            {match[2]}
          </a>,
        );
      }
    } else if (match[4]) {
      nodes.push(<strong key={`${match.index}-strong`} className="font-bold text-foreground-950">{match[4]}</strong>);
    } else if (match[5]) {
      nodes.push(<em key={`${match.index}-em`}>{match[5]}</em>);
    } else if (match[6]) {
      nodes.push(<mark key={`${match.index}-mark`} className="bg-accent-100 text-foreground-950 px-1">{match[6]}</mark>);
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < clean.length) nodes.push(clean.slice(lastIndex));
  return nodes;
}

function headingId(text: string) {
  return stripRawHtml(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function splitMarkdownDocument(value: string) {
  return decodeHtmlEntities(String(value || ''))
    .replace(/\r\n?/g, '\n')
    .replace(/\n(?=#{2,3}\s+)/g, '\n\n')
    .split(/\n{2,}/)
    .flatMap((block) => {
      const match = block.match(/^(#{2,3}\s+[^\n]+)\n+([\s\S]+)$/);
      return match ? [match[1], match[2]] : [block];
    })
    .map((block) => block.trim())
    .filter(Boolean);
}

function ArticleSourceLinks({ links }: { links?: NewsSourceLink[] }) {
  if (!links?.length) return null;
  const visibleLinks = links.slice(0, 6);
  return (
    <section className="mt-10 border-t border-background-200/70 pt-4 text-xs text-foreground-500" aria-label="Referencias">
      <p className="font-bold text-foreground-600">Referencias</p>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {visibleLinks.map((source) => (
          <li key={`${source.name}-${source.url}`}>
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4 hover:text-accent-700"
            >
              <span>{source.name}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function parseArticleGallery(value: string): ArticleGalleryData | null {
  const match = value.match(/^::gallery\s+(.+)$/s);
  if (!match?.[1]) return null;

  try {
    const parsed = JSON.parse(match[1]) as ArticleGalleryData;
    const images = Array.isArray(parsed.images)
      ? parsed.images
          .filter((image) => image?.url && isAllowedImageUrl(String(image.url)))
          .map((image) => ({
            url: String(image.url).trim(),
            alt: String(image.alt || 'Foto de la noticia').trim(),
            caption: String(image.caption || '').trim(),
          }))
      : [];
    if (!images.length) return null;
    return {
      // An explicit empty title is editorially meaningful: render the gallery
      // directly in the article without adding a generic heading above it.
      title: Object.prototype.hasOwnProperty.call(parsed, 'title')
        ? String(parsed.title || '').trim()
        : 'Galería de fotos',
      credit: String(parsed.credit || '').trim(),
      images,
    };
  } catch {
    return null;
  }
}

function buildGalleryFromMeta(news: NewsItem): ArticleGalleryData | null {
  const urls = news.editorialMeta?.sourceGalleryImages;
  if (!Array.isArray(urls) || urls.length === 0) return null;
  const images = urls
    .filter((url) => isAllowedImageUrl(String(url)))
    .map((url, index) => ({
      url: String(url).trim(),
      alt: `${news.title} - foto ${index + 1}`,
      caption: `Foto ${index + 1}. Fuente: ${news.editorialMeta?.primarySource || 'referencia editorial'}.`,
    }));
  if (!images.length) return null;
  return {
    title: news.editorialMeta?.sourceGalleryTitle || 'Galería de fotos',
    credit: news.editorialMeta?.primarySource ? `Fotos: ${news.editorialMeta.primarySource}` : '',
    images,
  };
}

function ArticleGallery({ gallery }: { gallery: ArticleGalleryData }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const previewImages = gallery.images.slice(0, 4);
  const remainingCount = Math.max(gallery.images.length - previewImages.length, 0);
  const activeImage = activeIndex === null ? null : gallery.images[activeIndex];
  const activeImageNumber = activeIndex === null ? 0 : activeIndex + 1;
  const thumbnailIndexes = activeIndex === null
    ? []
    : Array.from(new Set([
      0,
      activeIndex - 2,
      activeIndex - 1,
      activeIndex,
      activeIndex + 1,
      activeIndex + 2,
      gallery.images.length - 1,
    ])).filter((index) => index >= 0 && index < gallery.images.length);

  const goToImage = useCallback((nextIndex: number) => {
    const count = gallery.images.length;
    setActiveIndex(((nextIndex % count) + count) % count);
  }, [gallery.images.length]);

  useEffect(() => {
    if (activeIndex === null) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveIndex(null);
      if (event.key === 'ArrowLeft') goToImage(activeIndex - 1);
      if (event.key === 'ArrowRight') goToImage(activeIndex + 1);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeIndex, gallery.images.length, goToImage]);

  return (
    <section className="my-10" aria-label={gallery.title || 'Galería de fotos'}>
      {(gallery.title || gallery.credit) && (
        <div className="mb-4">
          {gallery.title && (
            <h2 className="font-heading text-2xl font-bold leading-tight tracking-normal text-foreground-950 md:text-[30px]">
              {gallery.title}
            </h2>
          )}
          {gallery.credit && <p className="mt-1 text-sm text-foreground-500">{gallery.credit}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-0 overflow-hidden rounded-xl bg-background-100">
        {previewImages.map((image, index) => {
          const showOverlay = index === previewImages.length - 1 && remainingCount > 0;
          return (
            <button
              key={`${image.url}-${index}`}
              type="button"
              onClick={() => setActiveIndex(index)}
              className="group relative aspect-[4/3] overflow-hidden bg-background-200 text-left"
              aria-label={`Abrir foto ${index + 1} de ${gallery.images.length}`}
            >
              <NewsImage
                src={image.url}
                alt={image.alt || gallery.title || 'Foto de la noticia'}
                className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                loading={index === 0 ? 'eager' : 'lazy'}
              />
              {showOverlay && (
                <span className="absolute inset-0 flex items-center justify-center bg-foreground-950/55 font-heading text-2xl font-bold text-white md:text-3xl">
                  +{remainingCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeImage && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center px-4 py-6"
          style={{ backgroundColor: 'rgba(3, 7, 18, 0.88)' }}
          role="dialog"
          aria-modal="true"
          aria-label={gallery.title || 'Galería de fotos'}
          onClick={() => setActiveIndex(null)}
        >
          <div className="absolute left-4 top-4 z-20 rounded-full bg-black/45 px-4 py-2 text-sm font-semibold text-white backdrop-blur">
            {activeImageNumber} de {gallery.images.length}
          </div>
          <button
            type="button"
            onClick={() => setActiveIndex(null)}
            className="absolute right-4 top-4 z-20 flex h-12 w-12 items-center justify-center rounded-full bg-black/45 text-2xl text-white backdrop-blur transition hover:bg-black/65"
            aria-label="Cerrar galería"
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
          {gallery.images.length > 1 && (
            <>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  goToImage((activeIndex || 0) - 1);
                }}
                className="absolute left-4 top-1/2 z-20 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-3xl text-white backdrop-blur transition hover:bg-black/65"
                aria-label="Foto anterior"
              >
                <i className="ri-arrow-left-s-line" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  goToImage((activeIndex || 0) + 1);
                }}
                className="absolute right-4 top-1/2 z-20 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-3xl text-white backdrop-blur transition hover:bg-black/65"
                aria-label="Foto siguiente"
              >
                <i className="ri-arrow-right-s-line" aria-hidden="true" />
              </button>
            </>
          )}
          <figure className="relative z-10 flex max-h-full w-full max-w-5xl flex-col items-center gap-4" onClick={(event) => event.stopPropagation()}>
            <NewsImage
              src={activeImage.url}
              alt={activeImage.alt || gallery.title || 'Foto de la noticia'}
              className="max-h-[78vh] w-auto max-w-full rounded-lg object-contain shadow-[0_30px_90px_rgba(0,0,0,0.55)]"
              loading="eager"
            />
            <figcaption className="rounded-full bg-black/35 px-4 py-2 text-center text-sm text-white/80 backdrop-blur">
              <span className="font-semibold text-white">{activeImageNumber} de {gallery.images.length}</span>
              {(activeImage.caption || gallery.credit) && <span className="mx-2 text-white/35">·</span>}
              {activeImage.caption || gallery.credit || ''}
            </figcaption>
            <div className="flex max-w-full gap-2 overflow-x-auto rounded-full bg-black/25 p-2 backdrop-blur">
              {thumbnailIndexes.map((index) => {
                const image = gallery.images[index];
                const isActive = index === activeIndex;
                return (
                  <button
                    key={`${image.url}-thumb-${index}`}
                    type="button"
                    onClick={() => setActiveIndex(index)}
                    className={`h-12 w-16 shrink-0 overflow-hidden rounded-md ring-2 transition ${isActive ? 'ring-white' : 'ring-transparent opacity-70 hover:opacity-100'}`}
                    aria-label={`Ir a la foto ${index + 1}`}
                  >
                    <NewsImage
                      src={image.url}
                      alt={image.alt || `Foto ${index + 1}`}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  </button>
                );
              })}
            </div>
          </figure>
        </div>,
        document.body,
      )}
    </section>
  );
}

function ArticleVideoPreview({ url, caption }: { url: string; caption?: string }) {
  const [open, setOpen] = useState(false);
  const embedUrl = getVideoEmbedUrl(url);
  const isDirectVideo = /\.(?:mp4|mov|m4v|webm)(?:[?#].*)?$/i.test(url);

  useEffect(() => {
    if (!open || !embedUrl) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, embedUrl]);

  if (!embedUrl) return null;

  return (
    <div className="my-10">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group relative block aspect-video w-full overflow-hidden rounded-xl bg-foreground-950 text-left"
        aria-label="Reproducir vídeo"
      >
        {isDirectVideo ? (
          <video src={`${url}#t=1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
        ) : (
          <iframe src={embedUrl} title="Vídeo incorporado" className="pointer-events-none h-full w-full" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" />
        )}
        <span className="absolute inset-0 bg-foreground-950/20 transition group-hover:bg-foreground-950/30" />
        <span className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/92 text-foreground-950 shadow-xl transition group-hover:scale-105">
          <i className="ri-play-fill text-3xl" />
        </span>
      </button>

      {caption && (
        <p className="mt-3 text-center text-sm italic text-foreground-400">{caption}</p>
      )}

      {open && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center px-4 py-6"
          style={{ backgroundColor: 'rgba(3, 7, 18, 0.88)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Vídeo de la noticia"
          onClick={() => setOpen(false)}
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="absolute right-4 top-4 z-20 flex h-12 w-12 items-center justify-center rounded-full bg-black/45 text-2xl text-white backdrop-blur transition hover:bg-black/65"
            aria-label="Cerrar vídeo"
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
          <div className="relative z-10 aspect-video w-full max-w-5xl overflow-hidden rounded-xl bg-black shadow-[0_30px_90px_rgba(0,0,0,0.55)]" onClick={(event) => event.stopPropagation()}>
            {isDirectVideo ? (
              <video src={url} controls autoPlay playsInline className="h-full w-full object-contain" />
            ) : (
              <iframe src={embedUrl} title="Vídeo incorporado" className="h-full w-full" loading="eager" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

function ArticleExternalEmbed({ url, caption }: { url: string; caption?: string }) {
  const embedUrl = getGenericEmbedUrl(url);
  if (!embedUrl || !isAllowedLinkUrl(embedUrl)) return null;
  const isInstagram = Boolean(getInstagramPermalink(embedUrl));
  const xPermalink = getXPostPermalink(url) || getXPostPermalink(embedUrl);
  if (isInstagram) {
    return (
      <figure className="my-10 flex flex-col items-center">
        <InstagramEmbed permalink={getInstagramPermalink(embedUrl)} />
        {caption && <figcaption className="mt-3 text-center text-sm text-foreground-400 italic">{caption}</figcaption>}
      </figure>
    );
  }
  if (xPermalink) {
    return (
      <figure className="my-10 flex flex-col items-center">
        <XPostEmbed permalink={xPermalink} />
        {caption && <figcaption className="mt-3 text-center text-sm text-foreground-400 italic">{caption}</figcaption>}
      </figure>
    );
  }
  const video = getVideoEmbedUrl(embedUrl);
  if (video) return <ArticleVideoPreview url={url} caption={caption} />;
  return (
    <figure className="my-10">
      <iframe
        src={embedUrl}
        title={caption || 'Contenido incorporado'}
        className="block min-h-[520px] w-full border-0 bg-white"
        loading="lazy"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms"
      />
      {caption && <figcaption className="mt-3 text-center text-sm text-foreground-400 italic">{caption}</figcaption>}
    </figure>
  );
}

function extractStandaloneQuote(value: string) {
  const normalized = stripRawHtml(value)
    .replace(/^>\s?/gm, '')
    .trim();
  const quoteMatch = normalized.match(/^[“"]([\s\S]+)[”"]$/) || normalized.match(/^«([\s\S]+)»$/);
  const quote = quoteMatch?.[1]?.trim() || '';
  if (quote.split(/\s+/).filter(Boolean).length < 5) return '';
  return quote;
}

function splitParagraphWithEditorialQuotes(value: string) {
  const parts: Array<{ type: 'text' | 'quote'; value: string }> = [];
  const pattern = /[“"«]([^”"»]{18,420})[”"»]/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(value))) {
    const quote = match[1].trim();
    const wordCount = quote.split(/\s+/).filter(Boolean).length;
    if (wordCount < 5) continue;

    const before = cleanTextBeforeEditorialQuote(value.slice(lastIndex, match.index));
    if (before) parts.push({ type: 'text', value: before });
    parts.push({ type: 'quote', value: quote });
    lastIndex = match.index + match[0].length;
  }

  const after = cleanTextAfterEditorialQuote(value.slice(lastIndex));
  if (after) parts.push({ type: 'text', value: after });
  return parts.length >= 2 ? parts : [];
}

function cleanTextBeforeEditorialQuote(value: string) {
  return value
    .trim()
    .replace(/\s+([,.;:!?])$/u, '$1')
    .trim();
}

function cleanTextAfterEditorialQuote(value: string) {
  const cleaned = value
    .trim()
    .replace(/^[,.;:!?\s-]+/u, '')
    .trim();
  if (!cleaned) return '';
  return cleaned.replace(/^(\p{Ll})/u, (letter) => letter.toLocaleUpperCase('es-ES'));
}

function cleanBlockquoteText(value: string) {
  return stripRawHtml(value)
    .replace(/^>\s?/gm, '')
    .trim()
    .replace(/^[“"«]\s*/, '')
    .replace(/\s*[”"»]$/, '')
    .trim();
}

function ArticleQuote({ text }: { text: string }) {
  return (
    <section className="my-12 px-1 md:my-16" aria-label="Cita destacada">
      <blockquote
        className="mx-auto grid max-w-4xl grid-cols-[auto_minmax(0,760px)_auto] items-center justify-center gap-3 md:gap-7"
        style={{ fontFamily: 'Georgia, Times New Roman, serif' }}
      >
        <span
          className="self-start select-none text-[4.8rem] font-black leading-none text-accent-600 md:text-[7.5rem]"
          aria-hidden="true"
        >
          “
        </span>
        <p
          className="pt-4 text-left text-[1.65rem] font-semibold leading-tight text-foreground-950 md:pt-9 md:text-[2.4rem]"
          style={{ fontFamily: 'Georgia, Times New Roman, serif' }}
        >
          {renderInlineMarkdown(text)}
        </p>
        <span
          className="self-end select-none text-[4.8rem] font-black leading-none text-accent-600 md:text-[7.5rem]"
          aria-hidden="true"
        >
          ”
        </span>
      </blockquote>
    </section>
  );
}

function MarkdownBlock({ block, news }: { block: string; news?: NewsItem }) {
  const value = String(block || '').trim();
  const gallery = value === '::gallery source' && news ? buildGalleryFromMeta(news) : parseArticleGallery(value);
  if (gallery) return <ArticleGallery gallery={gallery} />;
  if (value.startsWith('::gallery')) return null;

  const instagramPermalink = getInstagramPermalink(value);
  if (instagramPermalink) {
    return (
      <figure className="my-10 flex flex-col items-center">
        <InstagramEmbed permalink={instagramPermalink} />
        <figcaption className="mt-3 text-center text-sm text-foreground-400 italic">
          {getInstagramCaption(value, news)}
        </figcaption>
      </figure>
    );
  }

  const image = value.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
  if (image) {
    const [, alt, src] = image;
    if (!isAllowedImageUrl(src.trim())) return null;
    if (isGenericInlineImageCaption(alt)) return null;
    return (
      <figure className="my-10">
        <div className="rounded-xl overflow-hidden bg-background-100">
          <NewsImage src={src.trim()} alt={alt || 'Imagen de la noticia'} className="w-full h-auto object-cover" loading="lazy" />
        </div>
        {alt && <figcaption className="mt-3 text-center text-sm text-foreground-400 italic">{alt}</figcaption>}
      </figure>
    );
  }

  const video = value.match(/^\[video\]\(([^)]+)\)(?:\n+([\s\S]+))?$/i);
  if (video) {
    const embedUrl = getVideoEmbedUrl(video[1].trim());
    if (!embedUrl) return null;
    return <ArticleVideoPreview url={video[1].trim()} caption={(video[2] || '').trim()} />;
  }

  const embed = value.match(/^\[embed\]\(([^)]+)\)(?:\n+([\s\S]+))?$/i);
  if (embed) {
    return <ArticleExternalEmbed url={embed[1].trim()} caption={(embed[2] || '').trim()} />;
  }

  if (value.startsWith('### ')) {
    const text = value.slice(4).trim();
    return (
      <h3 id={headingId(text)} className="mt-9 mb-3 scroll-mt-28 font-heading text-xl font-bold leading-tight text-foreground-950 md:text-2xl">
        {renderInlineMarkdown(text)}
      </h3>
    );
  }

  if (value.startsWith('## ')) {
    const text = value.slice(3).trim();
    return (
      <h2 id={headingId(text)} className="mt-12 mb-4 scroll-mt-28 font-heading text-2xl font-bold leading-tight tracking-normal text-foreground-950 md:text-[30px]">
        {renderInlineMarkdown(text)}
      </h2>
    );
  }

  if (value.startsWith('> ')) {
    const quote = cleanBlockquoteText(value);
    if (quote) return <ArticleQuote text={quote} />;
    return null;
  }

  const standaloneQuote = extractStandaloneQuote(value);
  if (standaloneQuote) return <ArticleQuote text={standaloneQuote} />;

  if (/^-\s+/m.test(value)) {
    return (
      <ul className="mb-6 list-disc pl-6 text-foreground-700 leading-relaxed text-base md:text-lg space-y-2">
        {value.split(/\n/).filter((line) => /^-\s+/.test(line)).map((line, index) => (
          <li key={index}>{renderInlineMarkdown(line.replace(/^-\s+/, ''))}</li>
        ))}
      </ul>
    );
  }

  const paragraphs = value.split(/\n+/).map((paragraph) => paragraph.trim()).filter(Boolean);

  return (
    <>
      {paragraphs.flatMap((paragraph, index) => {
        const parts = splitParagraphWithEditorialQuotes(paragraph);
        if (!parts.length) {
          return [(
            <p key={index} className="text-foreground-700 leading-relaxed mb-6 text-base md:text-lg">
              {renderInlineMarkdown(paragraph)}
            </p>
          )];
        }
        return parts.map((part, partIndex) => part.type === 'quote'
          ? <ArticleQuote key={`${index}-${partIndex}`} text={part.value} />
          : (
            <p key={`${index}-${partIndex}`} className="text-foreground-700 leading-relaxed mb-6 text-base md:text-lg">
              {renderInlineMarkdown(part.value)}
            </p>
          ));
      })}
    </>
  );
}

function markdownImageUrl(block: string) {
  return String(block || '').trim().match(/^!\[[^\]]*\]\(([^)]+)\)$/)?.[1]?.trim() || '';
}

function getArticleFocusKeyword(news: NewsItem) {
  return news.editorialMeta?.focusKeyword || news.tags?.[0] || CATEGORY_LABELS[news.category] || 'Archena';
}

function getArticleMetaDescription(news: NewsItem) {
  return truncateDescription(news.editorialMeta?.metaDescription || news.summary, 158);
}

function formatArticlePublishedDate(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Europe/Madrid',
  }).format(date);
}

function isGenericInlineImageCaption(value: string) {
  return /refer[êe]ncia visual p[úu]blica|imagem p[úu]blica relacionada [àa] pauta|imagem relacionada pendente|imagem editorial gerada especificamente/i.test(String(value || ''));
}

function hasArticleContentBlocks(news?: NewsItem | null) {
  return Array.isArray(news?.content) && news.content.some((block) => String(block || '').trim().length > 0);
}

export default function NewsDetail() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { newsItems, loading } = useNewsItems();
  const [heroImageLoaded, setHeroImageLoaded] = useState(false);
  const [pageReady, setPageReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyDialogOpen, setCopyDialogOpen] = useState(false);
  const [articleShortUrl, setArticleShortUrl] = useState('');
  const [articleShortLoading, setArticleShortLoading] = useState(false);
  const [authorProfile, setAuthorProfile] = useState<PublicAuthorProfile | null>(null);
  const [previewNews, setPreviewNews] = useState<NewsItem | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [directNews, setDirectNews] = useState<NewsItem | null>(null);
  const [directLookup, setDirectLookup] = useState({ key: '', settled: false });

  const isPreviewMode = location.pathname.startsWith('/preview/');
  const lookupKey = `${isPreviewMode ? 'preview' : 'news'}:${id || ''}`;
  const feedNews = isPreviewMode ? undefined : resolveNewsByParam(newsItems, id);
  const feedNewsHasContent = hasArticleContentBlocks(feedNews);
  const directNewsForRoute = !isPreviewMode && directLookup.key === lookupKey ? directNews : null;
  const news: NewsItem | undefined = isPreviewMode ? previewNews || undefined : directNewsForRoute || (feedNewsHasContent ? feedNews : undefined);
  const directLookupSettled = directLookup.key === lookupKey && directLookup.settled;
  const resolvingPreviewNews = Boolean(isPreviewMode && id && !previewNews && !previewError);
  const resolvingPublicNews = Boolean(!isPreviewMode && id && !news && (loading || !directLookupSettled));
  const resolvingNews = resolvingPreviewNews || resolvingPublicNews;
  const canonicalPath = news ? getNewsPath(news) : '';
  const shouldRedirectToCanonical = Boolean(!isPreviewMode && news && id && canonicalPath !== `/noticia/${id}`);
  const articleDate = news?.publishedAt || new Date().toISOString();
  const articlePublishedDate = formatArticlePublishedDate(news?.publishedAt);
  const isInstitutionalByline = isInstitutionalAuthor(news?.author);
  const effectiveAuthorProfile = !isInstitutionalByline && authorProfileMatchesPost(authorProfile, news?.author) ? authorProfile : null;
  const authorSlug = effectiveAuthorProfile?.slug || '';
  const authorProfileUrl = authorSlug ? `${BRAND.portalUrl}/@${authorSlug}` : undefined;
  const authorDisplayName = isInstitutionalByline ? 'Redacción' : effectiveAuthorProfile?.display_name || news?.author || 'Redacción';
  const authorAvatarUrl = isInstitutionalByline ? INSTITUTIONAL_AUTHOR_AVATAR : effectiveAuthorProfile?.avatar_url || '';
  const authorIdForLookup = news?.authorId || null;
  const authorNameForLookup = news?.author || '';
  const newsSlugForTracking = news?.slug || news?.id || '';

  useEffect(() => {
    if (!isPreviewMode || !id) return undefined;
    let active = true;
    const loadPreview = async () => {
      setPreviewLoading(true);
      setPreviewError('');
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) throw new Error('Inicia sesión para ver la vista previa.');
        const response = await fetch(`/api/editorial-posts?preview=${encodeURIComponent(id)}`, {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.post) throw new Error(payload.error || 'No se pudo cargar la vista previa.');
        if (active) setPreviewNews(postToNewsItem(payload.post as DatabasePost));
      } catch (error) {
        if (active) {
          setPreviewNews(null);
          setPreviewError(error instanceof Error ? error.message : 'No se pudo cargar la vista previa.');
        }
      } finally {
        if (active) setPreviewLoading(false);
      }
    };
    void loadPreview();
    return () => {
      active = false;
    };
  }, [id, isPreviewMode]);

  useEffect(() => {
    if (isPreviewMode || !id) {
      setDirectNews(null);
      setDirectLookup({ key: '', settled: false });
      return undefined;
    }

    if (feedNewsHasContent) {
      setDirectNews(null);
      setDirectLookup((current) => (
        current.key === lookupKey && current.settled
          ? current
          : { key: lookupKey, settled: true }
      ));
      return undefined;
    }

    let active = true;
    const controller = new AbortController();
    setDirectNews(null);
    setDirectLookup({ key: lookupKey, settled: false });

    const loadDirectNews = async () => {
      try {
        const response = await fetch(`/api/public-posts?slug=${encodeURIComponent(id)}&limit=1&fresh=${Date.now()}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || `Post ${response.status}`);
        const post = Array.isArray(payload.posts) ? payload.posts[0] : null;
        if (active && post) setDirectNews(postToNewsItem(post as DatabasePost));
      } catch (error) {
        if (!controller.signal.aborted) console.warn('Falha ao buscar noticia por slug.', error);
      } finally {
        if (active) setDirectLookup({ key: lookupKey, settled: true });
      }
    };

    void loadDirectNews();

    return () => {
      active = false;
      controller.abort();
    };
  }, [feedNews, feedNewsHasContent, id, isPreviewMode, lookupKey]);

  useEffect(() => {
    setHeroImageLoaded(false);
    setPageReady(false);
  }, [newsSlugForTracking]);

  useEffect(() => {
    if (!news || hasUsableNewsImage(news.imageUrl)) return;
    setHeroImageLoaded(true);
  }, [news]);

  useEffect(() => {
    if (!news) return undefined;
    const startedAt = window.performance.now();
    const minimumDelay = 1800;
    const maxDelay = 4200;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const elapsed = window.performance.now() - startedAt;
      window.setTimeout(() => setPageReady(true), Math.max(0, minimumDelay - elapsed));
    };
    const maxTimeout = window.setTimeout(release, maxDelay);
    const loadTimeout = window.setTimeout(release, 2400);
    if (document.readyState === 'complete') {
      const fontsReady = document.fonts?.ready;
      if (fontsReady) void fontsReady.then(release).catch(release);
      else release();
    } else {
      window.addEventListener('load', release, { once: true });
    }
    return () => {
      released = true;
      window.clearTimeout(maxTimeout);
      window.clearTimeout(loadTimeout);
      window.removeEventListener('load', release);
    };
  }, [newsSlugForTracking, news]);
  const articleWordCount = news
    ? [news.summary, ...(news.content || [])].join(' ').split(/\s+/).filter(Boolean).length
    : undefined;

  // SEO for the article
  const articleDescription = news
    ? getArticleMetaDescription(news)
    : resolvingNews
      ? 'Cargando noticia en AS Noticias.'
      : 'La noticia que buscas no está disponible en AS Noticias.';
  useSEO({
    title: news ? news.title : resolvingNews ? 'Cargando noticia' : 'Noticia no encontrada',
    description: articleDescription,
    keywords: news ? getCategoryKeywords(news.category) : 'AS Noticias, noticias, Archena',
    canonicalUrl: news ? (isPreviewMode ? `${BRAND.portalUrl}/preview/${news.slug || id}` : getNewsUrl(news)) : `${BRAND.portalUrl}/`,
    ogType: 'article',
    ogTitle: news ? `${news.title} — AS Noticias` : 'AS Noticias',
    ogDescription: articleDescription,
    ogImage: news ? news.imageUrl : '',
    ogImageWidth: news ? '1536' : undefined,
    ogImageHeight: news ? '864' : undefined,
    ogUrl: news ? (isPreviewMode ? `${BRAND.portalUrl}/preview/${news.slug || id}` : getNewsUrl(news)) : `${BRAND.portalUrl}/`,
    ogImageAlt: news ? `${news.title} — AS Noticias` : undefined,
    twitterTitle: news ? news.title : 'AS Noticias',
    twitterDescription: articleDescription,
    twitterImage: news ? news.imageUrl : '',
    articlePublishedTime: news ? articleDate : undefined,
    articleModifiedTime: news ? articleDate : undefined,
    articleAuthor: news ? authorDisplayName : undefined,
    articleSection: news ? CATEGORY_LABELS[news.category] : undefined,
    noIndex: isPreviewMode,
  });

  useEffect(() => {
    if (isInstitutionalAuthor(authorNameForLookup)) {
      setAuthorProfile(null);
      return;
    }
    if (!authorIdForLookup) {
      setAuthorProfile(null);
      return;
    }
    let active = true;
    const loadAuthor = async () => {
      try {
        const { data } = await supabase.rpc('get_public_author_profile', {
          p_slug: null,
          p_id: authorIdForLookup,
        });
        if (!active) return;
        setAuthorProfile(((data || [])[0] as PublicAuthorProfile | undefined) || null);
      } catch {
        if (active) setAuthorProfile(null);
      }
    };
    void loadAuthor();
    return () => {
      active = false;
    };
  }, [authorIdForLookup, authorNameForLookup]);

  useEffect(() => {
    const slug = newsSlugForTracking;
    if (isPreviewMode) return;
    if (!slug) return;
    const trackView = async () => {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        try {
          const { data } = await supabase.auth.getSession();
          if (data.session?.access_token) {
            headers.Authorization = `Bearer ${data.session.access_token}`;
          }
        } catch {
          // La vista pública también se puede registrar sin sesión editorial.
        }
        await fetch('/api/post-view', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ slug }),
        });
      } catch {
        // La métrica no debe interrumpir la lectura de la noticia.
      }
    };
    void trackView();
  }, [newsSlugForTracking, isPreviewMode]);

  // 404 state
  if (!news && (loading || previewLoading || resolvingNews)) {
    return (
      <PageLoader label={isPreviewMode ? 'Cargando vista previa' : 'Cargando noticia'} />
    );
  }

  if (!news) {
    return (
      <>
        <JsonLd schema={buildBreadcrumbSchema([{ name: 'AS Noticias', url: `${BRAND.portalUrl}/` }, { name: 'Noticia no encontrada', url: `${BRAND.portalUrl}/` }])} />
        <div className="min-h-screen bg-background-50">
          <header>
            <Navbar />
          </header>
          <main className="pt-24 pb-20 text-center">
            <div className="w-20 h-20 mx-auto mb-6 bg-background-100 rounded-full flex items-center justify-center">
              <i className="ri-news-line text-3xl text-foreground-400"></i>
            </div>
            <h1 className="font-heading text-3xl font-bold text-foreground-950 mb-4">{isPreviewMode ? 'Vista previa no disponible' : 'Noticia no encontrada'}</h1>
            <p className="text-foreground-500 mb-8">{isPreviewMode ? (previewError || 'Inicia sesión con acceso editorial para abrir esta vista previa.') : 'La noticia que buscas no está disponible o fue retirada.'}</p>
            <Link
              to={isPreviewMode ? '/conta' : '/'}
              className="inline-flex items-center gap-2 bg-primary-500 text-background-50 px-6 py-3 rounded-full font-semibold text-sm hover:bg-primary-600 transition-all whitespace-nowrap"
              title="Volver a la portada de AS Noticias"
            >
              <i className="ri-arrow-left-line"></i>
              {isPreviewMode ? 'Volver al panel' : 'Volver a la portada'}
            </Link>
          </main>
          <Footer />
        </div>
      </>
    );
  }

  if (shouldRedirectToCanonical) {
    return <Navigate to={canonicalPath} replace />;
  }

  const relatedNews: NewsItem[] = newsItems
    .filter((item) => item.id !== news.id)
    .slice()
    .sort((a, b) => getNewsTimeScore(a) - getNewsTimeScore(b))
    .slice(0, 6);
  const articleSchema = buildNewsArticleSchema({
    headline: news.title,
    description: news.summary,
    image: news.imageUrl,
    datePublished: articleDate,
    dateModified: articleDate,
    authorName: news.author,
    authorUrl: authorProfileUrl,
    url: getNewsUrl(news),
    section: CATEGORY_LABELS[news.category],
    keywords: getCategoryKeywords(news.category).split(', '),
    wordCount: articleWordCount,
  });

  const breadcrumbSchema = buildBreadcrumbSchema([
    { name: 'AS Noticias', url: `${BRAND.portalUrl}/` },
    { name: CATEGORY_LABELS[news.category], url: `${BRAND.portalUrl}/categoria/${news.category}` },
    { name: news.title, url: getNewsUrl(news) },
  ]);
  const articleBlocks = news.content.flatMap((paragraph) => splitMarkdownDocument(paragraph));
  const articleLead = stripRawHtml(news.summary);

  const resolveArticleShortUrl = async () => {
    if (!news) return '';
    if (articleShortUrl) return articleShortUrl;
    setArticleShortLoading(true);
    try {
      const slug = news.slug || news.id;
      const response = await fetch(`/api/short-link?action=article&slug=${encodeURIComponent(slug)}`, {
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null) as { ok?: boolean; link?: { shortUrl?: string } } | null;
      const nextUrl = payload?.ok && payload.link ? payload.link.shortUrl || '' : '';
      if (nextUrl) setArticleShortUrl(nextUrl);
      return nextUrl;
    } catch {
      return '';
    } finally {
      setArticleShortLoading(false);
    }
  };

  const handleShare = (platform: string) => {
    const url = window.location.href;
    const text = news.title;
    let shareUrl = '';
    switch (platform) {
      case 'twitter':
        shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
        break;
      case 'facebook':
        shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
        break;
      case 'linkedin':
        shareUrl = `https://www.linkedin.com/shareArticle?mini=true&url=${encodeURIComponent(url)}&title=${encodeURIComponent(text)}`;
        break;
      case 'whatsapp':
        shareUrl = `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
        break;
    }
    if (shareUrl) window.open(shareUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopyLink = () => {
    setCopyDialogOpen(true);
    void resolveArticleShortUrl();
  };

  const copyArticleLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setCopyDialogOpen(false);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback silently
    }
  };

  return (
    <>
      {!isPreviewMode && <JsonLd schema={articleSchema} />}
      {!isPreviewMode && <JsonLd schema={breadcrumbSchema} />}

      <div className={`min-h-screen bg-background-50 transition-opacity duration-200 ${pageReady ? 'opacity-100' : 'opacity-0'}`} aria-hidden={!pageReady}>
        <header>
          <Navbar />
        </header>

        {isPreviewMode && (
          <div className="fixed left-1/2 top-24 z-40 -translate-x-1/2 rounded-full border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800 shadow-lg">
            Vista previa editorial · No publicada
          </div>
        )}

        <main>
          {/* Breadcrumb (visually hidden on banner, but present for SEO in article area) */}
          <nav aria-label="Breadcrumb" className="sr-only">
            <ol>
              <li><Link to="/">AS Noticias</Link></li>
              <li><Link to={`/#${news.category}`}>{CATEGORY_LABELS[news.category]}</Link></li>
              <li><span>{news.title}</span></li>
            </ol>
          </nav>

          {/* Banner reduzido */}
          <section className="google-anno-skip relative flex h-[580px] w-full items-end overflow-hidden md:h-[640px]" aria-label="Imagen principal de la noticia" google-side-rail-overlap="false">
            <div className="absolute inset-0">
              <NewsImage
                src={news.imageUrl}
                alt={news.title}
                title={`${news.title} — AS Noticias`}
                className="w-full h-full object-cover object-center"
                fallbackClassName="bg-foreground-950 text-background-50/45"
                iconClassName="text-5xl"
                loading="eager"
                onError={() => setHeroImageLoaded(true)}
                onLoad={() => setHeroImageLoaded(true)}
              />
              <EditorialEditLink news={news} />
              <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/40 to-black/80" aria-hidden="true"></div>
            </div>
            <div className="relative z-10 w-full max-w-[1200px] mx-auto px-4 md:px-6 pb-10 md:pb-12">
              <Link to="/" className="inline-flex items-center gap-1 text-background-50/70 text-sm mb-4 hover:text-background-50 transition-colors" title="Volver a la portada">
                <i className="ri-arrow-left-line"></i>
                AS Noticias
              </Link>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <span className="bg-accent-500 text-background-50 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">
                  {CATEGORY_LABELS[news.category]}
                </span>
                {news.editorialMeta?.territory && (
                  <span className={`${getTerritoryBadgeClass(news.editorialMeta.territory)} px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shadow-sm`}>
                    {news.editorialMeta.territory}
                  </span>
                )}
                {news.isReaderContribution && (
                  <span className="rounded-full bg-background-50 px-3 py-1 text-xs font-bold text-[#087ea4] shadow-sm">
                    Del lector
                  </span>
                )}
                {news.isBreaking && <BreakingNewsBadge />}
              </div>
              <h1 className="font-heading text-2xl md:text-4xl lg:text-5xl font-bold text-background-50 leading-tight max-w-4xl">
                {news.title}
              </h1>
              <div className="mt-4 flex items-center gap-4 text-sm text-background-50/70">
	                {isInstitutionalByline ? (
	                  <span className="flex items-center gap-2">
	                    <span className="flex h-8 w-12 items-center justify-center overflow-hidden text-[10px] font-bold text-background-50">
	                      <img src={authorAvatarUrl} alt="" className="max-h-full max-w-full object-contain" />
	                    </span>
	                    <span className="font-semibold">{authorDisplayName}</span>
	                  </span>
	                ) : authorSlug ? (
	                  <Link to={`/@${authorSlug}`} className="flex items-center gap-2 hover:text-background-50">
	                    <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-background-50/12 text-[10px] font-bold text-background-50">
	                      {authorAvatarUrl ? <img src={authorAvatarUrl} alt="" className="h-full w-full object-cover" /> : initialsFromName(authorDisplayName)}
	                    </span>
	                    {authorDisplayName}
	                  </Link>
	                ) : (
	                  <span className="flex items-center gap-1">
	                    <i className="ri-user-line"></i>
	                    {authorDisplayName}
	                  </span>
	                )}
                <span className="flex items-center gap-1">
                  <i className="ri-time-line"></i>
                  {news.publishedAt ? getRelativeTime(news.publishedAt) : news.time}
                </span>
                <EditorialEditLink news={news} variant="inline" />
              </div>
            </div>
          </section>

          {/* Contenido principal + sidebars */}
          <section className="w-full bg-background-50" aria-label="Contenido del artículo">
            <div className="max-w-[1200px] mx-auto px-4 md:px-6">
              <div className="flex items-stretch gap-0">
                {/* Sidebar esquerda - Redes sociais */}
                <div className="hidden lg:block w-[60px] shrink-0 py-10 md:py-14">
                  <div className="sticky top-28">
                    <div className="flex flex-col items-center gap-3">
                      <button
                        onClick={() => handleShare('twitter')}
                        className="w-10 h-10 rounded-full bg-background-100 hover:bg-foreground-950 hover:text-background-50 text-foreground-600 flex items-center justify-center transition-all cursor-pointer"
                        title="Compartir en Twitter/X"
                        aria-label="Compartir en Twitter"
                      >
                        <i className="ri-twitter-x-line text-lg"></i>
                      </button>
                      <button
                        onClick={() => handleShare('facebook')}
                        className="w-10 h-10 rounded-full bg-background-100 hover:bg-[#1877F2] hover:text-background-50 text-foreground-600 flex items-center justify-center transition-all cursor-pointer"
                        title="Compartir en Facebook"
                        aria-label="Compartir en Facebook"
                      >
                        <i className="ri-facebook-fill text-lg"></i>
                      </button>
                      <button
                        onClick={() => handleShare('linkedin')}
                        className="w-10 h-10 rounded-full bg-background-100 hover:bg-[#0A66C2] hover:text-background-50 text-foreground-600 flex items-center justify-center transition-all cursor-pointer"
                        title="Compartir en LinkedIn"
                        aria-label="Compartir en LinkedIn"
                      >
                        <i className="ri-linkedin-fill text-lg"></i>
                      </button>
                      <button
                        onClick={() => handleShare('whatsapp')}
                        className="w-10 h-10 rounded-full bg-background-100 hover:bg-[#25D366] hover:text-background-50 text-foreground-600 flex items-center justify-center transition-all cursor-pointer"
                        title="Compartir en WhatsApp"
                        aria-label="Compartir en WhatsApp"
                      >
                        <i className="ri-whatsapp-line text-lg"></i>
                      </button>
                      <button
                        onClick={handleCopyLink}
                        className="w-10 h-10 rounded-full bg-background-100 hover:bg-foreground-950 hover:text-background-50 text-foreground-600 flex items-center justify-center transition-all cursor-pointer relative"
                        title="Copiar enlace de la noticia"
                        aria-label="Copiar enlace"
                      >
                        <i className={`text-lg ${copied ? 'ri-check-line' : 'ri-link'}`}></i>
                      </button>
                      {copied && (
                        <span className="text-xs text-accent-600 font-medium whitespace-nowrap">Enlace copiado</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Separador */}
                <div className="hidden lg:block w-px bg-background-300/60 self-stretch shrink-0" aria-hidden="true"></div>

                {/* Article content */}
                <article className="google-anno-skip flex-1 min-w-0 max-w-[720px] py-10 md:py-14 lg:px-6" itemScope itemType="https://schema.org/NewsArticle">
                  {/* Mobile share bar */}
                  <div className="flex lg:hidden items-center gap-3 mb-8 pb-6 border-b border-background-200/70">
                    <button onClick={() => handleShare('twitter')} className="w-9 h-9 rounded-full bg-background-100 text-foreground-600 flex items-center justify-center hover:bg-foreground-950 hover:text-background-50 transition-all cursor-pointer" aria-label="Compartir en Twitter">
                      <i className="ri-twitter-x-line"></i>
                    </button>
                    <button onClick={() => handleShare('facebook')} className="w-9 h-9 rounded-full bg-background-100 text-foreground-600 flex items-center justify-center hover:bg-[#1877F2] hover:text-background-50 transition-all cursor-pointer" aria-label="Compartir en Facebook">
                      <i className="ri-facebook-fill"></i>
                    </button>
                    <button onClick={() => handleShare('linkedin')} className="w-9 h-9 rounded-full bg-background-100 text-foreground-600 flex items-center justify-center hover:bg-[#0A66C2] hover:text-background-50 transition-all cursor-pointer" aria-label="Compartir en LinkedIn">
                      <i className="ri-linkedin-fill"></i>
                    </button>
                    <button onClick={() => handleShare('whatsapp')} className="w-9 h-9 rounded-full bg-background-100 text-foreground-600 flex items-center justify-center hover:bg-[#25D366] hover:text-background-50 transition-all cursor-pointer" aria-label="Compartir en WhatsApp">
                      <i className="ri-whatsapp-line"></i>
                    </button>
                    <button onClick={handleCopyLink} className="w-9 h-9 rounded-full bg-background-100 text-foreground-600 flex items-center justify-center hover:bg-foreground-950 hover:text-background-50 transition-all cursor-pointer" aria-label="Copiar enlace">
                      <i className={`text-sm ${copied ? 'ri-check-line' : 'ri-link'}`}></i>
                    </button>
                    {copied && (
                      <span className="text-xs text-accent-600 font-medium">Enlace copiado</span>
                    )}
                  </div>

                  <AdSenseUnit
                    slot={ADSENSE_SLOTS.articleTop}
                    className="mb-10"
                    adClassName="w-full rounded-xl"
                    format="fluid"
                    layout="in-article"
                    responsive={false}
                    textAlign="center"
                  />

                  {articleLead && (
                    <div className="mb-10 border-l-4 border-accent-500 bg-white px-5 py-5 shadow-[0_18px_45px_rgba(15,23,42,0.06)] md:px-7 md:py-6">
                      <p className="font-heading text-xl font-semibold leading-relaxed text-foreground-900 md:text-2xl">
                        {renderInlineMarkdown(articleLead)}
                      </p>
                    </div>
                  )}

                  <ContextualSponsorCard news={news} />

                  {/* Article body */}
                  <div itemProp="articleBody">
                      {articleBlocks.map((paragraph, index) => {
                        const imageAfter = news.inlineImages?.[index];
                        const isRepeatedCoverImage = markdownImageUrl(paragraph) === news.imageUrl;

                        return (
                          <div key={index}>
                            {!isRepeatedCoverImage && <MarkdownBlock block={paragraph} news={news} />}
                            {imageAfter && (
                              <figure className="my-10">
                                  <div className="rounded-xl overflow-hidden bg-background-100">
                                    <img
                                      src={imageAfter.url}
                                      alt={imageAfter.alt}
                                      title={imageAfter.alt}
                                      className="w-full h-auto object-cover"
                                      loading="lazy"
                                    />
                                  </div>
                                  {imageAfter.caption && (
                                    <figcaption className="mt-3 text-center text-sm text-foreground-400 italic">
                                      {imageAfter.caption}
                                    </figcaption>
                                  )}
                                </figure>
                              )}
                            {index === 2 && (
                              <AdSenseUnit
                                slot={ADSENSE_SLOTS.articleMid}
                                className="my-10"
                                adClassName="w-full rounded-xl"
                                format="fluid"
                                layout="in-article"
                                responsive={false}
                                textAlign="center"
                              />
                            )}
                            </div>
                          );
                      })}
                  </div>

                  <ArticleSourceLinks links={news.sourceLinks} />

                  <div className="mt-12 border-t border-background-200/70 pt-8 lg:-mx-6 lg:px-6" itemProp="author" itemScope itemType={isInstitutionalByline ? 'https://schema.org/Organization' : 'https://schema.org/Person'}>
                    {articlePublishedDate && (
                      <time dateTime={news.publishedAt} className="mb-6 block text-sm font-semibold text-foreground-500">
                        Publicado el {articlePublishedDate}
                      </time>
                    )}
                    <div className="p-0">
		                      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
		                        {isInstitutionalByline ? (
		                          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden">
	                            <img src={BRAND.logoDark} alt={authorDisplayName} className="h-full w-full object-contain" itemProp="image" />
	                          </div>
	                        ) : authorSlug ? (
	                          <Link to={`/@${authorSlug}`} className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-background-100 text-lg font-heading font-bold text-foreground-500 ring-1 ring-background-200 transition hover:ring-accent-500">
	                            {authorAvatarUrl ? (
	                              <img src={authorAvatarUrl} alt={authorDisplayName} className="h-full w-full object-cover" itemProp="image" />
	                            ) : (
	                              initialsFromName(authorDisplayName)
	                            )}
	                          </Link>
	                        ) : (
	                          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-background-100 text-lg font-heading font-bold text-foreground-500">
	                            {authorAvatarUrl ? (
	                              <img src={authorAvatarUrl} alt={authorDisplayName} className="h-full w-full object-cover" itemProp="image" />
	                            ) : (
	                              initialsFromName(authorDisplayName)
	                            )}
	                          </div>
	                        )}
	                        <div className="min-w-0 flex-1">
	                          {isInstitutionalByline ? (
	                            <>
                              <p className="font-heading text-xl font-bold text-foreground-950" itemProp="name">{authorDisplayName}</p>
                              <p className="mt-1 text-xs font-semibold text-foreground-500">Archena Segura Noticias</p>
	                            </>
	                          ) : authorSlug ? (
	                            <Link to={`/@${authorSlug}`} className="font-heading text-xl font-bold text-foreground-950 hover:text-accent-700" itemProp="name">
	                              {authorDisplayName}
	                            </Link>
	                          ) : (
	                            <p className="font-heading text-xl font-bold text-foreground-950" itemProp="name">{authorDisplayName}</p>
	                          )}
	                          {!isInstitutionalByline && (
	                            <p className="mt-1 text-xs font-bold text-accent-600">{effectiveAuthorProfile?.job_title || 'Autor'}</p>
	                          )}
	                          {effectiveAuthorProfile?.bio && (
	                            <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-foreground-600">{effectiveAuthorProfile.bio}</p>
	                          )}
	                        </div>
                      </div>
                    </div>
                  </div>

                  {!isPreviewMode && <CommentsSection news={news} />}
                </article>

                {/* Separador */}
                <div className="hidden lg:block w-px bg-background-300/60 self-stretch shrink-0" aria-hidden="true"></div>

                {/* Right sidebar - More news */}
                <aside className="hidden lg:block w-[300px] xl:w-[320px] shrink-0 py-10 pl-6 md:py-14" aria-label="Más noticias relacionadas">
                  <div className="sticky top-28">
                    <AdSenseUnit
                      slot={ADSENSE_SLOTS.articleSidebar}
                      className="mb-8 text-center"
                      adClassName="mx-auto"
                      format={null}
                      responsive={false}
                      style={{ display: 'inline-block', width: 320, height: 320, minHeight: 320 }}
                    />
                    <SponsorSidebarStack className="mb-8" />
                    <h3 className="text-base font-bold text-foreground-950 font-heading mb-5">
                      Más noticias
                    </h3>
                    <div className="flex flex-col gap-5">
                      {relatedNews.map((item) => (
                        <Link
                          key={item.id}
                          to={getNewsAccessPath(item)}
                          className="group block"
                          title={`Leer: ${item.title}`}
                        >
                          <div className="flex gap-3">
                            <div className="w-20 h-20 rounded-lg overflow-hidden shrink-0">
                              <NewsImage
                                src={item.imageUrl}
                                alt={item.title}
                                title={`${item.title} — AS Noticias`}
                                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                                loading="lazy"
                              />
                            </div>
                            <div className="flex-1 min-w-0 flex flex-col justify-center">
                              <h4 className="text-sm font-bold text-foreground-900 leading-snug group-hover:text-accent-600 transition-colors line-clamp-2">
                                {item.title}
                              </h4>
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
                    <Link
                      to="/"
                      className="flex items-center gap-1 text-sm font-medium text-foreground-500 hover:text-foreground-700 transition-colors mt-6 py-2"
                    >
                      Ver todas las noticias
                      <i className="ri-arrow-right-line text-xs"></i>
                    </Link>
                  </div>
                </aside>
              </div>
            </div>
          </section>

          {/* More news mobile */}
          <section className="lg:hidden w-full bg-background-50 border-t border-background-200/70" aria-label="Más noticias">
            <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-10">
              <h3 className="text-lg font-bold text-foreground-950 font-heading mb-6">
                Más noticias
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {relatedNews.map((item) => (
                  <Link
                    key={item.id}
                    to={getNewsAccessPath(item)}
                    className="group block bg-background-50 border border-background-200/70 rounded-xl p-4 hover:border-background-300 transition-all"
                    title={`Leer: ${item.title}`}
                  >
                    <div className="flex gap-3">
                      <div className="w-16 h-16 rounded-lg overflow-hidden shrink-0">
                        <NewsImage
                          src={item.imageUrl}
                          alt={item.title}
                          title={`${item.title} — AS Noticias`}
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                          loading="lazy"
                        />
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col">
                        <h4 className="text-sm text-foreground-900 leading-snug group-hover:text-accent-600 transition-colors line-clamp-2">
                          {item.title}
                        </h4>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>

          <SuggestionCta />
          <MarketTicker />
        </main>

        <Footer />
      </div>
      {copyDialogOpen && (
        <div className="fixed inset-0 z-[2147483647] flex items-center justify-center bg-foreground-950/40 px-4 py-6 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Copiar enlace de la noticia">
          <div className="w-full max-w-md overflow-hidden rounded-xl border border-background-200 bg-background-50 shadow-2xl">
            <div className="flex items-center justify-between border-b border-background-200 px-5 py-4">
              <div>
                <h2 className="font-heading text-lg font-bold text-foreground-950">Copiar enlace</h2>
                <p className="mt-1 text-sm text-foreground-500">Elige el formato para compartir.</p>
              </div>
              <button
                type="button"
                onClick={() => setCopyDialogOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-500 hover:bg-background-100 hover:text-foreground-950"
                aria-label="Cerrar"
              >
                <i className="ri-close-line text-lg" />
              </button>
            </div>
            <div className="divide-y divide-background-200">
              {[
                { label: 'Link completo', value: getNewsUrl(news), icon: 'ri-links-line', loading: false },
                { label: 'Link corto', value: articleShortUrl, icon: 'ri-link-m', loading: articleShortLoading },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-3 px-5 py-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-background-100 text-foreground-700">
                    <i className={item.loading ? 'ri-loader-4-line animate-spin' : item.icon} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-foreground-950">{item.label}</p>
                    <p className="mt-1 truncate text-xs text-foreground-500">{item.value || 'Generando enlace...'}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => item.value && void copyArticleLink(item.value)}
                    disabled={!item.value}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-background-200 text-foreground-600 hover:border-foreground-400 hover:text-foreground-950 disabled:cursor-wait disabled:opacity-45"
                    aria-label={`Copiar ${item.label.toLowerCase()}`}
                  >
                    <i className="ri-file-copy-line" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {!pageReady && <PageLoader label="Cargando noticia" overlay />}
    </>
  );
}
