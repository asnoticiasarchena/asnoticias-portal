import { useEffect, useId } from 'react';
import { BRAND } from '@/lib/brand';

/* eslint-disable react-refresh/only-export-components */

interface JsonLdProps {
  schema: Record<string, unknown>;
}

export function JsonLd({ schema }: JsonLdProps) {
  const reactId = useId();

  useEffect(() => {
    const scriptId = `jsonld-dynamic-${reactId.replace(/[^a-z0-9_-]/gi, '')}`;
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;

    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }

    script.textContent = JSON.stringify(schema, null, 2);

    return () => {
      const el = document.getElementById(scriptId);
      if (el) el.remove();
    };
  }, [schema, reactId]);

  return null;
}

// Schema builders

export function buildOrganizationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsMediaOrganization',
    name: BRAND.portalName,
    url: BRAND.portalUrl,
    description: 'Noticias, actualidad y servicio local de Archena, Valle de Ricote, Murcia, sucesos, deporte, salud, comercio y fiestas.',
    logo: {
      '@type': 'ImageObject',
      url: `${BRAND.portalUrl}/favicon-formi-512.png`,
    },
    sameAs: [
      BRAND.siteUrl,
      BRAND.appUrl,
    ],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer service',
      email: 'redaccion@asnoticias.es',
    },
    foundingDate: '2024',
    inLanguage: 'es-ES',
  };
}

export function buildWebSiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: BRAND.portalName,
    url: BRAND.portalUrl,
    description: 'Noticias, actualidad y servicio local de Archena, Valle de Ricote, Murcia, sucesos, deporte, salud, comercio y fiestas.',
    inLanguage: 'es-ES',
    potentialAction: {
      '@type': 'SearchAction',
      'target': {
        '@type': 'EntryPoint',
        urlTemplate: `${BRAND.portalUrl}/busca?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function buildNewsArticleSchema(article: {
  headline: string;
  description: string;
  image: string;
  datePublished: string;
  dateModified: string;
  authorName: string;
  authorUrl?: string;
  url: string;
  section: string;
  keywords: string[];
  wordCount?: number;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: article.headline,
    description: article.description,
    image: [article.image],
    datePublished: article.datePublished,
    dateModified: article.dateModified,
    author: {
      '@type': 'Person',
      name: article.authorName,
      ...(article.authorUrl ? { url: article.authorUrl } : {}),
    },
    publisher: {
      '@type': 'NewsMediaOrganization',
      name: BRAND.portalName,
      url: BRAND.portalUrl,
      logo: {
        '@type': 'ImageObject',
        url: `${BRAND.portalUrl}/favicon-formi-512.png`,
      },
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': article.url,
    },
    url: article.url,
    articleSection: article.section,
    keywords: article.keywords,
    wordCount: article.wordCount,
    inLanguage: 'es-ES',
    isAccessibleForFree: true,
  };
}

export function buildBreadcrumbSchema(items: { name: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildItemListSchema(items: { name: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      url: item.url,
    })),
  };
}
