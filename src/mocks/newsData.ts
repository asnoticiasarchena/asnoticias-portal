import { FORM_CATEGORY_DESCRIPTIONS, FORM_CATEGORY_ICONS, FORM_CATEGORY_LABELS } from '@/lib/brand';

type NewsCategory =
  | 'noticias'
  | 'deporte'
  | 'salud'
  | 'comercio'
  | 'entretenimiento'
  | 'opinion'
  | 'mercados'
  | 'economia'
  | 'empresas'
  | 'geopolitica'
  | 'opiniao'
  | 'agro'
  | 'politica'
  | 'sucesos'
  | 'cultura'
  | 'musica'
  | 'educacion'
  | 'tecnologia'
  | 'juegos'
  | 'curiosidade';

export interface NewsSourceLink {
  name: string;
  url: string;
}

export interface NewsItem {
  id: string;
  slug?: string;
  title: string;
  subtitle?: string;
  summary: string;
  content: string[];
  category: NewsCategory;
  imageUrl: string;
  imageAlt?: string;
  imageCaption?: string;
  time: string;
  publishedAt?: string;
  priority?: number;
  author: string;
  authorId?: string;
  sourceKind?: 'manual' | 'automation' | 'import';
  status?: 'draft' | 'pending_review' | 'published' | 'scheduled' | 'rejected' | 'archived' | 'cancelled';
  tags?: string[];
  isBreaking: boolean;
  isFeatured: boolean;
  isReaderContribution?: boolean;
  isPremiumLocked?: boolean;
  hasOpinionAccess?: boolean;
  inlineImages?: Record<number, { url: string; alt: string; caption?: string }>;
  sourceLinks?: NewsSourceLink[];
  editorialMeta?: {
    territory?: string;
    country: string;
    publicationDate: string;
    publicationTime: string;
    primarySource: string;
    consultedSources: string[];
    impactedAssets: string[];
    impactLevel: 'Muito Alto' | 'Alto' | 'Moderado';
    relevance: 'URGENTE' | 'Muito Alta Relevância' | 'Alta Relevância' | 'Média' | 'Baixa';
    expectedImpact: string;
    affectedMarkets: string[];
    whyItMatters: string;
    impactProbability: string;
    shortTerm: string;
    mediumTerm: string;
    longTerm: string;
    focusKeyword?: string;
    seoFocusKeyword?: string;
    metaDescription?: string;
    seoTitle?: string;
    sourceGalleryTitle?: string;
    sourceGalleryImages?: string[];
    sourceGalleryUrl?: string;
    sourceGalleryImageCount?: number;
    visualReferences?: Array<{
      label?: string;
      caption?: string;
      sourceUrl?: string;
      imageUrl?: string;
      embedKind?: string;
    }>;
  };
}

export interface CategoryInfo {
  slug: NewsCategory;
  name: string;
  description: string;
  icon: string;
}

export interface LatestNewsItem {
  id: string;
  newsId: string;
  title: string;
  publishedAt?: string;
}

export const categories: CategoryInfo[] = ([
  'noticias',
  'deporte',
  'salud',
  'comercio',
  'entretenimiento',
  'opinion',
  'politica',
  'sucesos',
  'cultura',
  'musica',
  'educacion',
  'tecnologia',
  'juegos',
  'curiosidade',
] as NewsCategory[]).map((slug) => ({
  slug,
  name: FORM_CATEGORY_LABELS[slug],
  description: FORM_CATEGORY_DESCRIPTIONS[slug],
  icon: FORM_CATEGORY_ICONS[slug],
}));
