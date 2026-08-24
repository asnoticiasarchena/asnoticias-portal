import { useEffect, useRef } from 'react';
import { BRAND } from '@/lib/brand';

export interface SEOProps {
  title?: string;
  description?: string;
  keywords?: string;
  canonicalUrl?: string;
  ogType?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogImageWidth?: string;
  ogImageHeight?: string;
  ogImageAlt?: string;
  ogUrl?: string;
  twitterCard?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  articlePublishedTime?: string;
  articleModifiedTime?: string;
  articleAuthor?: string;
  articleSection?: string;
  noIndex?: boolean;
}

const BASE_TITLE = BRAND.portalName;
const BASE_DESCRIPTION = 'Noticias de Archena, Valle de Ricote, Molina de Segura, Murcia y alrededores: actualidad municipal, sucesos, deporte, salud, comercio, fiestas, agenda y servicio público.';
const BASE_KEYWORDS = 'AS Noticias, Archena, noticias Archena, Valle de Ricote, Molina de Segura, noticias Molina de Segura, Murcia, Ceutí, Villanueva del Río Segura, Ojós, Ulea, noticias locales, sucesos, deporte, salud, comercio, fiestas';
const BASE_URL = BRAND.portalUrl;
export const BASE_OG_IMAGE = `${BASE_URL}${BRAND.portalShareImage}`;

const DEFAULT_SEO: SEOProps = {
  title: 'Noticias de Archena, Valle de Ricote, Molina de Segura y Murcia',
  description: BASE_DESCRIPTION,
  keywords: BASE_KEYWORDS,
  canonicalUrl: `${BASE_URL}/`,
  ogType: 'website',
  ogTitle: `${BASE_TITLE} — Noticias de Archena, Valle de Ricote, Molina de Segura y Murcia`,
  ogDescription: BASE_DESCRIPTION,
  ogImage: BASE_OG_IMAGE,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  ogUrl: `${BASE_URL}/`,
  twitterCard: 'summary_large_image',
  twitterTitle: `${BASE_TITLE} — Noticias de Archena, Valle de Ricote, Molina de Segura y Murcia`,
  twitterDescription: BASE_DESCRIPTION,
  twitterImage: BASE_OG_IMAGE,
  noIndex: false,
};

function setMeta(attr: string, attrValue: string, content: string) {
  let el = document.querySelector(`meta[${attr}="${attrValue}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function removeMeta(attr: string, attrValue: string) {
  const el = document.querySelector(`meta[${attr}="${attrValue}"]`);
  if (el) el.remove();
}

function setLink(rel: string, href: string) {
  let link = document.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', rel);
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function applySEO(props: SEOProps) {
  const {
    title = DEFAULT_SEO.title!,
    description = DEFAULT_SEO.description!,
    keywords = DEFAULT_SEO.keywords!,
    canonicalUrl = DEFAULT_SEO.canonicalUrl!,
    ogType = DEFAULT_SEO.ogType!,
    ogTitle = DEFAULT_SEO.ogTitle!,
    ogDescription = DEFAULT_SEO.ogDescription!,
    ogImage = DEFAULT_SEO.ogImage!,
    ogImageWidth = DEFAULT_SEO.ogImageWidth!,
    ogImageHeight = DEFAULT_SEO.ogImageHeight!,
    ogImageAlt,
    ogUrl = DEFAULT_SEO.ogUrl!,
    twitterCard = DEFAULT_SEO.twitterCard!,
    twitterTitle = DEFAULT_SEO.twitterTitle!,
    twitterDescription = DEFAULT_SEO.twitterDescription!,
    twitterImage = DEFAULT_SEO.twitterImage!,
    articlePublishedTime,
    articleModifiedTime,
    articleAuthor,
    articleSection,
    noIndex = false,
  } = props;

  document.title = title ? `${title} — ${BASE_TITLE}` : `${BASE_TITLE} — Noticias de Archena, Valle de Ricote y Murcia`;

  setMeta('name', 'description', description);
  setMeta('name', 'keywords', keywords);
  const robotsContent = noIndex ? 'noindex, follow' : 'index, follow, max-image-preview:large';
  setMeta('name', 'robots', robotsContent);
  setMeta('name', 'googlebot', robotsContent);
  setMeta('name', 'googlebot-news', robotsContent);
  setMeta('name', 'author', BASE_TITLE);
  setLink('canonical', canonicalUrl);

  setMeta('property', 'og:title', ogTitle);
  setMeta('property', 'og:description', ogDescription);
  setMeta('property', 'og:image', ogImage);
  setMeta('property', 'og:image:secure_url', ogImage);
  setMeta('property', 'og:image:width', ogImageWidth);
  setMeta('property', 'og:image:height', ogImageHeight);
  setMeta('property', 'og:type', ogType);
  setMeta('property', 'og:url', ogUrl);
  setMeta('property', 'og:site_name', BASE_TITLE);
  setMeta('property', 'og:locale', 'es_ES');

  if (ogImageAlt) {
    setMeta('property', 'og:image:alt', ogImageAlt);
  } else {
    removeMeta('property', 'og:image:alt');
  }

  setMeta('name', 'twitter:card', twitterCard);
  setMeta('name', 'twitter:title', twitterTitle);
  setMeta('name', 'twitter:description', twitterDescription);
  setMeta('name', 'twitter:image', twitterImage);
  removeMeta('name', 'twitter:site');

  setMeta('name', 'geo.region', 'ES-MC');
  setMeta('name', 'geo.placename', 'Archena, Murcia');

  if (articlePublishedTime) {
    setMeta('property', 'article:published_time', articlePublishedTime);
  } else {
    removeMeta('property', 'article:published_time');
  }
  if (articleModifiedTime) {
    setMeta('property', 'article:modified_time', articleModifiedTime);
  } else {
    removeMeta('property', 'article:modified_time');
  }
  if (articleAuthor) {
    setMeta('property', 'article:author', articleAuthor);
  } else {
    removeMeta('property', 'article:author');
  }
  if (articleSection) {
    setMeta('property', 'article:section', articleSection);
  } else {
    removeMeta('property', 'article:section');
  }
}

function restoreDefaults() {
  applySEO(DEFAULT_SEO);
}

export function useSEO(props: SEOProps) {
  const mounted = useRef(false);
  const {
    title,
    description,
    keywords,
    canonicalUrl,
    ogType,
    ogTitle,
    ogDescription,
    ogImage,
    ogImageWidth,
    ogImageHeight,
    ogImageAlt,
    ogUrl,
    twitterCard,
    twitterTitle,
    twitterDescription,
    twitterImage,
    articlePublishedTime,
    articleModifiedTime,
    articleAuthor,
    articleSection,
    noIndex,
  } = props;

  useEffect(() => {
    const nextSEO = {
      ...DEFAULT_SEO,
      title,
      description,
      keywords,
      canonicalUrl,
      ogType,
      ogTitle,
      ogDescription,
      ogImage,
      ogImageWidth,
      ogImageHeight,
      ogImageAlt,
      ogUrl,
      twitterCard,
      twitterTitle,
      twitterDescription,
      twitterImage,
      articlePublishedTime,
      articleModifiedTime,
      articleAuthor,
      articleSection,
      noIndex,
    };
    if (mounted.current) {
      applySEO(nextSEO);
    } else {
      applySEO(nextSEO);
      mounted.current = true;
    }
  }, [
    title,
    description,
    keywords,
    canonicalUrl,
    ogType,
    ogTitle,
    ogDescription,
    ogImage,
    ogImageWidth,
    ogImageHeight,
    ogImageAlt,
    ogUrl,
    twitterCard,
    twitterTitle,
    twitterDescription,
    twitterImage,
    articlePublishedTime,
    articleModifiedTime,
    articleAuthor,
    articleSection,
    noIndex,
  ]);

  useEffect(() => {
    return () => {
      restoreDefaults();
    };
  }, []);
}
