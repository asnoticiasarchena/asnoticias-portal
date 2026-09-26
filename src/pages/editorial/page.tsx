import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { slugifyNewsTitle } from '@/lib/newsUrls';
import { postToNewsItem, type DatabasePost } from '@/lib/postMapper';
import { useSEO } from '@/hooks/useSEO';
import { useNewsItems } from '@/hooks/useNewsItems';
import { ProfileActivityFeed, type ProfileFeedItem } from '@/components/profile/ProfileActivityFeed';
import NewsImage from '@/components/feature/NewsImage';
import { hasUsableNewsImage } from '@/lib/newsImages';
import PostActionsMenu from './components/PostActionsMenu';
import { BRAND, getFormCategoryLabel } from '@/lib/brand';
import PageLoader from '@/components/feature/PageLoader';
import { canUsePushNotifications, requestPushNotifications } from '@/lib/pushNotifications';
import {
  fetchFormiAppSessionUser,
  mapFormiAppRoleToPortalRole,
  type FormiAppSessionUser,
} from '@/lib/formiAppSession';
import { ensurePortalSupabaseSessionFromFormiApp } from '@/lib/portalAuth';
import { getRelativeTime } from '@/lib/timeUtils';
import AdvertisingAdminPage from '@/pages/advertising-admin/page';
import AdvertisingClientPage from '@/pages/advertising-client/page';

type PostStatus = 'draft' | 'pending_review' | 'published' | 'scheduled' | 'rejected' | 'archived' | 'cancelled';
type PostCategory =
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
type SortKey = 'title' | 'category' | 'status' | 'published_at' | 'author_name' | 'views';
type SortDirection = 'asc' | 'desc';
type SaveAction = 'primary' | 'draft';
type PostTableColumnKey = 'news' | 'category' | 'status' | 'publication' | 'author' | 'metrics' | 'breaking' | 'featured' | 'actions';

const SOCIAL_REPUBLISH_TIMEOUT_MS = 70000;
const GENERATION_STATUS_POLL_TIMEOUT_MS = 15 * 60 * 1000;
const GENERATION_STATUS_MAX_DELAY_MS = 12000;
const EDITORIAL_POSTS_PAGE_SIZE = 20;

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function compactPaginationPages(current: number, total: number): Array<number | 'dots'> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages: Array<number | 'dots'> = [1];
  if (current > 3) pages.push('dots');
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let page = start; page <= end; page += 1) pages.push(page);
  if (current < total - 2) pages.push('dots');
  pages.push(total);
  return pages;
}

function escapeSupabaseFilterText(value: string) {
  return value.replace(/[(),%_]/g, ' ').replace(/\s+/g, ' ').trim();
}

interface EditorialProfile {
  id: string;
  formi_user_uid?: string | null;
  formi_role?: string | null;
  formi_role_label?: string | null;
  account_source?: 'formi' | 'invite' | 'reader' | null;
  email: string;
  display_name: string;
  role: 'editor' | 'admin' | 'partner' | 'reader';
  active: boolean;
  slug?: string | null;
  avatar_url?: string | null;
  job_title?: string | null;
  bio?: string | null;
  website_url?: string | null;
  linkedin_url?: string | null;
  instagram_url?: string | null;
  x_url?: string | null;
  youtube_url?: string | null;
  public_email?: string | null;
  invited_at?: string | null;
  invite_accepted_at?: string | null;
  two_factor_enabled?: boolean | null;
  two_factor_enabled_at?: string | null;
  allowed_categories?: string[] | null;
  requires_approval?: boolean | null;
  can_publish_direct?: boolean | null;
}

interface FormState {
  id?: string;
  slug?: string;
  title: string;
  subtitle: string;
  summary: string;
  contentText: string;
  sourceGalleryTitle: string;
  sourceGalleryImages: string[];
  category: PostCategory;
  territory: string;
  tagsText: string;
  imageUrl: string;
  imageAlt: string;
  imageCaption: string;
  references: Array<{ title: string; url: string }>;
  authorName: string;
  authorId: string;
  status: PostStatus;
  isBreaking: boolean;
  isFeatured: boolean;
  publishedAt: string;
  sourceKind: 'manual' | 'automation' | 'import';
}

type FormSocialChannelKey = 'instagram_story' | 'instagram_feed' | 'instagram_reel' | 'whatsapp_channel' | 'x_twitter' | 'youtube' | 'tiktok' | 'linkedin' | 'threads' | 'facebook';

interface FormSocialPublishState {
  enabled: boolean;
  channels: FormSocialChannelKey[];
}

interface EditorialPostMetrics {
  views: number;
  likes: number;
  comments: number;
}

interface EditorialOverview {
  todayViews: number;
  weekViews: number;
  monthViews: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  publishedPosts: number;
  scheduledPosts: number;
  todayAdClicks: number;
  weekAdClicks: number;
  monthAdClicks: number;
  totalAdClicks: number;
  readerAccountsToday: number;
  readerAccountsWeek: number;
  readerAccountsMonth: number;
  readerAccountsTotal: number;
  editorialAccountsTotal: number;
  editorialAccountsActive: number;
  newsletterToday: number;
  newsletterWeek: number;
  newsletterMonth: number;
  newsletterActive: number;
  newsletterTotal: number;
  newsletterUnsubscribed: number;
  pushToday: number;
  pushWeek: number;
  pushMonth: number;
  pushActive: number;
  pushTotal: number;
}

interface DailyViewPoint {
  viewedOn: string;
  views: number;
}

interface AdClickSource {
  source: string;
  clicks: number;
}

interface AccountTypeMetric {
  label: string;
  total: number;
}

interface AnalyticsTopPost {
  id: string;
  slug: string;
  title: string;
  category: PostCategory;
  publishedAt: string;
  imageUrl: string;
  imageAlt: string;
  views: number;
  likes: number;
  comments: number;
  score: number;
}

interface CategoryPerformanceMetric {
  category: PostCategory;
  posts: number;
  views: number;
  likes: number;
  comments: number;
}

interface StatusBreakdownMetric {
  status: PostStatus;
  count: number;
}

interface EditorialSuggestion {
  id: string;
  title: string;
  summary: string;
  category: string;
  sourceName: string;
  sourceUrl: string;
  score: number;
  reason: string;
  tags: string[];
  territory: string;
  sourcePublishedAt?: string;
  discoveredAt: string;
  isFavorite: boolean;
  status: string;
  generationStatus: 'idle' | 'running' | 'draft_ready' | 'completed' | 'failed';
  generationStartedAt?: string;
  generationFinishedAt?: string;
  generationError?: string;
  generatedPostId?: string;
  generatedPostSlug?: string;
  generatedPostTitle?: string;
  generatedPostStatus?: string;
  contentKind: 'article' | 'reels' | 'article_reels';
  attachmentUrls: string[];
  attachmentNames: string[];
  attachmentKinds: string[];
  generatedReelUrl?: string;
  generatedReelProviderUrl?: string;
  generatedReelProviderId?: string;
  generatedReelSocial: Partial<Record<ReelSocialPlatform, ReelSocialPublicationStatus>>;
  generationOptions: Record<string, unknown>;
  generationProgress?: {
    stage: string;
    label: string;
    percent: number;
    status: string;
  };
}

interface PublicNewsSuggestion {
  id: string;
  name: string;
  contact: string;
  referenceUrl: string;
  message: string;
  attachmentUrls: string[];
  attachmentNames: string[];
  attachmentKinds: string[];
  isAnonymous: boolean;
  status: 'new' | 'accepted' | 'rejected' | 'published' | string;
  editorialSuggestionId: string;
  publishedPostId: string;
  publishedPostSlug: string;
  publishedPostTitle: string;
  createdAt: string;
  updatedAt: string;
}

type PublicSuggestionStatusFilter = 'active' | 'new' | 'accepted' | 'published' | 'rejected' | 'all';
type RadarGenerationFilter = 'active' | 'running' | 'generated' | 'failed' | 'all';

interface ManualSuggestionFormState {
  prompt: string;
  attachmentUrl: string;
  attachmentName: string;
  attachmentKind: string;
  contentKind: 'article' | 'reels' | 'article_reels';
  attachments: Array<{ url: string; name: string; kind: string }>;
}

type ManualSuggestionPendingUpload = {
  id: string;
  name: string;
  kind: string;
  label: string;
  status: 'pending' | 'error';
};

type StudioPublicationMode = 'now' | 'scheduled' | 'review';

interface StudioPublicationSettings {
  mode: StudioPublicationMode;
  scheduledAt: string;
  isFeatured: boolean;
  isBreaking: boolean;
}

type StudioScheduleDialogState =
  | { kind: 'manual' }
  | { kind: 'suggestion'; suggestion: EditorialSuggestion }
  | { kind: 'reel_social'; suggestion: EditorialSuggestion; platforms: ReelSocialPlatform[]; caption: string };
type StudioSchedulePickerView = 'days' | 'months' | 'years';

interface NotificationPreferences {
  newsEmail: boolean;
  newsPush: boolean;
  breakingPush: boolean;
  commentsEmail: boolean;
  commentsPush: boolean;
  newsletterEmail: boolean;
  marketingEmail: boolean;
}

interface EditorialProfileDraft {
  display_name: string;
  slug: string;
  avatar_url: string;
  job_title: string;
  bio: string;
  website_url: string;
  linkedin_url: string;
  instagram_url: string;
  x_url: string;
  youtube_url: string;
  public_email: string;
}

type EditorialRole = EditorialProfile['role'];
type FormiAccessRole = 'admin' | 'editor' | 'creative_partner' | 'user';

interface InviteFormState {
  name: string;
  email: string;
  role: FormiAccessRole;
  allowedCategories: string[];
  requiresApproval: boolean;
  canPublishDirect: boolean;
}

type EditorialUserAction = 'update_role' | 'revoke_access' | 'restore_access' | 'delete_account';
type EditorialTab = 'posts' | 'studio' | 'review' | 'analytics' | 'team' | 'advertising' | 'profile' | 'subscriptions' | 'notifications' | 'security';
type StudioPanelTab = 'suggestions' | 'public' | 'manual' | 'reels';
type ToastVariant = 'success' | 'error' | 'info';

interface EditorialTabItem {
  id: EditorialTab;
  label: string;
  icon: string;
  visible: boolean;
  href?: string;
}

type EditorialNavItem = EditorialTabItem;

function isEditorialLinkTab(item: EditorialNavItem): item is EditorialTabItem & { href: string } {
  return typeof item.href === 'string';
}

const accountTabUrlSlugs: Record<EditorialTab, string> = {
  posts: 'contenidos',
  studio: 'studio',
  review: 'aprobaciones',
  analytics: 'analytics',
  team: 'equipo',
  advertising: 'publicidad',
  profile: 'perfil',
  subscriptions: 'suscripciones',
  notifications: 'notificaciones',
  security: 'seguridad',
};

const accountTabSlugMap: Record<string, EditorialTab> = {
  contenidos: 'posts',
  conteudos: 'posts',
  posts: 'posts',
  studio: 'studio',
  aprobaciones: 'review',
  aprovacoes: 'review',
  aprovações: 'review',
  review: 'review',
  analytics: 'analytics',
  equipo: 'team',
  equipe: 'team',
  team: 'team',
  publicidad: 'advertising',
  anuncios: 'advertising',
  campanhas: 'advertising',
  campanas: 'advertising',
  campañas: 'advertising',
  advertising: 'advertising',
  perfil: 'profile',
  profile: 'profile',
  suscripciones: 'subscriptions',
  assinaturas: 'subscriptions',
  subscriptions: 'subscriptions',
  notificaciones: 'notifications',
  notificacoes: 'notifications',
  notificações: 'notifications',
  notifications: 'notifications',
  seguridad: 'security',
  seguranca: 'security',
  security: 'security',
};

const studioPanelSlugMap: Record<string, StudioPanelTab> = {
  sugerencias: 'suggestions',
  suggestions: 'suggestions',
  pautas: 'suggestions',
  publico: 'public',
  public: 'public',
  publicas: 'public',
  generator: 'manual',
  generador: 'manual',
  manual: 'manual',
  videos: 'reels',
  reels: 'reels',
};

const studioPanelUrlSlugs: Record<StudioPanelTab, string> = {
  suggestions: 'sugerencias',
  public: 'publico',
  manual: 'generator',
  reels: 'videos',
};

function normalizeAccountTabSlug(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function getAccountTabFromUrl(pathname: string, search: string): EditorialTab | null {
  const pathParts = pathname.split('/').filter(Boolean).map(normalizeAccountTabSlug);
  if ((pathParts[0] === 'conta' || pathParts[0] === 'editorial') && pathParts[1]) {
    const pathTab = accountTabSlugMap[pathParts[1]];
    if (pathTab) return pathTab;
  }
  const rawTabParam = new URLSearchParams(search).get('tab');
  const tabParam = rawTabParam ? normalizeAccountTabSlug(rawTabParam) : '';
  return tabParam ? accountTabSlugMap[tabParam] || null : null;
}

function getAccountTabUrl(tab: EditorialTab) {
  return `/conta?tab=${accountTabUrlSlugs[tab]}`;
}

function getStudioPanelTabFromUrl(pathname: string, search: string): StudioPanelTab | null {
  const pathParts = pathname.split('/').filter(Boolean).map(normalizeAccountTabSlug);
  if (pathParts[0] === 'conta' && pathParts[1] === 'studio' && pathParts[2]) {
    return studioPanelSlugMap[pathParts[2]] || null;
  }

  const params = new URLSearchParams(search);
  const rawPanel = params.get('panel') || params.get('subtab') || params.get('studio');
  const panel = rawPanel ? normalizeAccountTabSlug(rawPanel) : '';
  return panel ? studioPanelSlugMap[panel] || null : null;
}

function getStudioPanelTabUrl(tab: StudioPanelTab) {
  return `/conta/studio/${studioPanelUrlSlugs[tab]}`;
}

function getLoginUrlForCurrentPage(location: ReturnType<typeof useLocation>) {
  const currentPath = `${location.pathname}${location.search}${location.hash || ''}` || '/conta';
  return `/login?redirect=${encodeURIComponent(currentPath)}`;
}

function getDefaultAccountTab(profile: EditorialProfile | null) {
  return profile?.role === 'reader' ? 'profile' : 'posts';
}

function canAccessAccountTab(tab: EditorialTab, profile: EditorialProfile | null) {
  if (!profile) return true;
  if (tab === 'studio') return profile.role === 'admin';
  if (tab === 'posts') return profile.role !== 'reader';
  if (tab === 'review') return profile.role === 'admin';
  if (tab === 'analytics' || tab === 'team') return profile.role === 'admin';
  if (tab === 'advertising') return true;
  return true;
}

const postTableColumnsWithMetrics: PostTableColumnKey[] = ['news', 'category', 'status', 'publication', 'author', 'metrics', 'breaking', 'featured', 'actions'];
const postTableColumnsWithoutMetrics: PostTableColumnKey[] = ['news', 'category', 'status', 'publication', 'author', 'breaking', 'featured', 'actions'];

const publisherPostTableColumnWidths: Record<PostTableColumnKey, number> = {
  news: 25,
  category: 10,
  status: 10,
  publication: 12,
  author: 10,
  metrics: 11,
  breaking: 7,
  featured: 8,
  actions: 7,
};

const mobilePublisherPostTableColumnWidths: Record<PostTableColumnKey, number> = {
  news: 20,
  category: 10,
  status: 10,
  publication: 12,
  author: 8,
  metrics: 10,
  breaking: 10,
  featured: 10,
  actions: 10,
};

const standardPostTableColumnWidths: Record<PostTableColumnKey, number> = {
  news: 31,
  category: 11,
  status: 11,
  publication: 13,
  author: 12,
  metrics: 0,
  breaking: 8,
  featured: 8,
  actions: 6,
};

const mobileStandardPostTableColumnWidths: Record<PostTableColumnKey, number> = {
  news: 22,
  category: 11,
  status: 11,
  publication: 13,
  author: 9,
  metrics: 0,
  breaking: 12,
  featured: 12,
  actions: 10,
};

const postTableColumnMinWidths: Record<PostTableColumnKey, number> = {
  news: 18,
  category: 9,
  status: 9,
  publication: 10,
  author: 8,
  metrics: 9,
  breaking: 9,
  featured: 9,
  actions: 8,
};

interface PostTableColumnResizeState {
  startX: number;
  tableWidth: number;
  currentColumnKey: PostTableColumnKey;
  nextColumnKey: PostTableColumnKey;
  initialCurrentWidth: number;
  initialNextWidth: number;
}

interface AccountInteraction {
  interaction_type: 'comment' | 'like';
  post_slug: string;
  body: string | null;
  created_at: string;
}

interface EditorialToast {
  text: string;
  post?: DatabasePost | null;
  variant?: ToastVariant;
}

interface ConfirmDialogState {
  title: string;
  description: string;
  detail?: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger' | 'warning';
  currentPasswordRequired?: boolean;
  onConfirm: (currentPassword?: string) => void | boolean | Promise<void | boolean>;
}

type SocialPublishPlatform = 'instagram_story' | 'instagram_feed' | 'whatsapp_channel' | 'x_twitter' | 'youtube_video' | 'tiktok_video' | 'linkedin' | 'threads' | 'facebook';
type ReelSocialPlatform = 'instagram_story' | 'instagram_reel' | 'x_twitter' | 'youtube_video' | 'tiktok_video' | 'linkedin' | 'threads' | 'facebook';

interface SocialPublicationStatus {
  id: string;
  post_id: string;
  platform: SocialPublishPlatform;
  status: 'pending' | 'publishing' | 'published' | 'failed' | 'skipped' | string;
  published_at: string | null;
  provider_url: string | null;
  asset_url: string | null;
  last_error: string | null;
  attempts: number | null;
  next_attempt_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

interface ReelSocialPublicationStatus {
  status?: string;
  publishedAt?: string;
  scheduledAt?: string;
  providerUrl?: string;
  providerId?: string;
  assetUrl?: string;
  lastError?: string;
}

const socialPublishChannels: Array<{
  platform: SocialPublishPlatform;
  label: string;
  icon: string;
  colorClass: string;
}> = [
  { platform: 'instagram_story', label: 'Stories Instagram', icon: 'ri-instagram-line', colorClass: 'text-pink-600 bg-pink-50' },
  { platform: 'instagram_feed', label: 'Feed Instagram', icon: 'ri-image-line', colorClass: 'text-fuchsia-600 bg-fuchsia-50' },
  { platform: 'whatsapp_channel', label: 'Canal WhatsApp', icon: 'ri-whatsapp-line', colorClass: 'text-emerald-600 bg-emerald-50' },
  { platform: 'x_twitter', label: 'X/Twitter', icon: 'ri-twitter-x-line', colorClass: 'text-foreground-950 bg-background-100' },
  { platform: 'youtube_video', label: 'YouTube', icon: 'ri-youtube-line', colorClass: 'text-red-600 bg-red-50' },
  { platform: 'tiktok_video', label: 'TikTok', icon: 'ri-tiktok-line', colorClass: 'text-slate-950 bg-slate-100' },
  { platform: 'linkedin', label: 'LinkedIn', icon: 'ri-linkedin-box-fill', colorClass: 'text-[#0A66C2] bg-blue-50' },
  { platform: 'threads', label: 'Threads', icon: 'ri-threads-line', colorClass: 'text-foreground-950 bg-background-100' },
  { platform: 'facebook', label: 'Facebook', icon: 'ri-facebook-circle-fill', colorClass: 'text-[#1877F2] bg-blue-50' },
];

const formSocialChannels: Array<{
  key: FormSocialChannelKey;
  platform?: SocialPublishPlatform;
  label: string;
  icon: string;
  colorClass: string;
}> = [
  { key: 'instagram_story', platform: 'instagram_story', label: 'Stories', icon: 'ri-instagram-line', colorClass: 'border-pink-200 bg-pink-50 text-pink-600' },
  { key: 'instagram_feed', platform: 'instagram_feed', label: 'Feed', icon: 'ri-instagram-fill', colorClass: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-600' },
  { key: 'instagram_reel', label: 'Reels', icon: 'ri-movie-line', colorClass: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-600' },
  { key: 'whatsapp_channel', platform: 'whatsapp_channel', label: 'Canal', icon: 'ri-whatsapp-line', colorClass: 'border-emerald-200 bg-emerald-50 text-emerald-600' },
  { key: 'x_twitter', platform: 'x_twitter', label: 'X', icon: 'ri-twitter-x-line', colorClass: 'border-foreground-200 bg-background-100 text-foreground-950' },
  { key: 'youtube', label: 'YouTube', icon: 'ri-youtube-line', colorClass: 'border-red-200 bg-red-50 text-red-600' },
  { key: 'tiktok', label: 'TikTok', icon: 'ri-tiktok-line', colorClass: 'border-slate-200 bg-slate-100 text-slate-950' },
  { key: 'linkedin', platform: 'linkedin', label: 'LinkedIn', icon: 'ri-linkedin-box-fill', colorClass: 'border-blue-200 bg-blue-50 text-[#0A66C2]' },
  { key: 'threads', platform: 'threads', label: 'Threads', icon: 'ri-threads-line', colorClass: 'border-foreground-200 bg-background-100 text-foreground-950' },
  { key: 'facebook', platform: 'facebook', label: 'Facebook', icon: 'ri-facebook-circle-fill', colorClass: 'border-blue-200 bg-blue-50 text-[#1877F2]' },
];

const reelSocialChannels: Array<{
  platform: ReelSocialPlatform;
  label: string;
  icon: string;
  customIcon?: 'story' | 'reel';
  colorClass: string;
}> = [
  { platform: 'instagram_story', label: 'Stories', icon: 'ri-instagram-line', customIcon: 'story', colorClass: 'text-pink-600 bg-pink-50' },
  { platform: 'instagram_reel', label: 'Reels', icon: 'ri-instagram-line', customIcon: 'reel', colorClass: 'text-fuchsia-600 bg-fuchsia-50' },
  { platform: 'x_twitter', label: 'X', icon: 'ri-twitter-x-line', colorClass: 'text-foreground-950 bg-background-100' },
  { platform: 'youtube_video', label: 'YouTube', icon: 'ri-youtube-line', colorClass: 'text-red-600 bg-red-50' },
  { platform: 'tiktok_video', label: 'TikTok', icon: 'ri-tiktok-line', colorClass: 'text-slate-950 bg-slate-100' },
  { platform: 'linkedin', label: 'LinkedIn', icon: 'ri-linkedin-box-fill', colorClass: 'text-[#0A66C2] bg-blue-50' },
  { platform: 'threads', label: 'Threads', icon: 'ri-threads-line', colorClass: 'text-foreground-950 bg-background-100' },
  { platform: 'facebook', label: 'Facebook', icon: 'ri-facebook-circle-fill', colorClass: 'text-[#1877F2] bg-blue-50' },
];

function ReelSocialIcon({ channel, className = '' }: { channel: { icon: string; customIcon?: 'story' | 'reel' }; className?: string }) {
  if (channel.customIcon === 'story') {
    return (
      <span className={`relative inline-flex h-[1em] w-[1em] items-center justify-center rounded-full border-[0.12em] border-dashed border-current ${className}`}>
        <span className="absolute h-[0.46em] w-[0.12em] rounded-full bg-current" />
        <span className="absolute h-[0.12em] w-[0.46em] rounded-full bg-current" />
      </span>
    );
  }
  if (channel.customIcon === 'reel') {
    return (
      <span className={`inline-flex h-[1em] w-[1em] items-center justify-center rounded-[0.18em] border-[0.12em] border-current ${className}`}>
        <i className="ri-play-fill translate-x-[0.04em] text-[0.78em] leading-none" />
      </span>
    );
  }
  return <i className={`${channel.icon} ${className}`} />;
}

const defaultFormSocialPublish: FormSocialPublishState = {
  enabled: true,
  channels: ['instagram_story', 'instagram_feed', 'whatsapp_channel', 'x_twitter', 'threads', 'facebook'],
};

function formSocialPublishFromPost(post?: DatabasePost | null): FormSocialPublishState {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object'
    ? post.editorial_meta as Record<string, unknown>
    : {};
  const channels = meta.publicationChannels && typeof meta.publicationChannels === 'object' && !Array.isArray(meta.publicationChannels)
    ? meta.publicationChannels as Partial<Record<FormSocialChannelKey, unknown>>
    : {};
  if (!Object.keys(channels).length) return defaultFormSocialPublish;
  const selected = formSocialChannels
    .filter((channel) => channels[channel.key] === true)
    .map((channel) => channel.key);
  const selectedSet = new Set<FormSocialChannelKey>(selected);
  selectedSet.add('instagram_story');
  selectedSet.add('whatsapp_channel');
  selectedSet.add('threads');
  if (post?.is_featured) {
    selectedSet.add('instagram_feed');
    selectedSet.add('facebook');
    selectedSet.add('linkedin');
  }
  if (post?.is_breaking) {
    selectedSet.add('instagram_reel');
    selectedSet.add('youtube');
    selectedSet.add('tiktok');
  }
  return {
    enabled: selectedSet.size > 0,
    channels: Array.from(selectedSet),
  };
}

const emptyForm: FormState = {
  slug: '',
  title: '',
  subtitle: '',
  summary: '',
  contentText: '',
  sourceGalleryTitle: '',
  sourceGalleryImages: [],
  category: 'noticias',
  territory: 'Interés general',
  tagsText: '',
  imageUrl: '',
  imageAlt: '',
  imageCaption: '',
  references: [],
  authorName: 'Redacción',
  authorId: '',
  status: 'draft',
  isBreaking: false,
  isFeatured: true,
  publishedAt: '',
  sourceKind: 'manual',
};

const MADRID_TIME_ZONE = 'Europe/Madrid';
const SAO_PAULO_TIME_ZONE = MADRID_TIME_ZONE;
const WEEKDAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const categoryLabels: Record<PostCategory, string> = {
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
  opiniao: getFormCategoryLabel('opiniao'),
  agro: getFormCategoryLabel('agro'),
  politica: getFormCategoryLabel('politica'),
  sucesos: getFormCategoryLabel('sucesos'),
  cultura: getFormCategoryLabel('cultura'),
  musica: getFormCategoryLabel('musica'),
  educacion: getFormCategoryLabel('educacion'),
  tecnologia: getFormCategoryLabel('tecnologia'),
  juegos: getFormCategoryLabel('juegos'),
  curiosidade: getFormCategoryLabel('curiosidade'),
};

const editableCategoryOptions: PostCategory[] = [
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
];

const defaultInviteAllowedCategories = [...editableCategoryOptions];

function categoryLabel(value: string) {
  return categoryLabels[value as PostCategory] || value.replace(/_/g, ' ');
}

const territoryOptions = [
  'Archena',
  'Abarán',
  'Blanca',
  'Cieza',
  'Ricote',
  'Ojós',
  'Ulea',
  'Villanueva del Río Segura',
  'Ceutí',
  'Lorquí',
  'Molina de Segura',
  'Alguazas',
  'Las Torres de Cotillas',
  'Murcia',
  'Región de Murcia',
  'España',
  'Europa',
  'Interés general',
];

const emptyManualSuggestionForm: ManualSuggestionFormState = {
  prompt: '',
  attachmentUrl: '',
  attachmentName: '',
  attachmentKind: '',
  contentKind: 'article',
  attachments: [],
};

function getDefaultStudioScheduledAt() {
  const todayKey = toMadridDateKey(new Date().toISOString());
  const todayTime = firstFutureStudioTimeForDate(todayKey);
  if (isFutureStudioDateTime(todayKey, todayTime)) return buildMadridDateTimeIso(todayKey, todayTime);

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return buildMadridDateTimeIso(toMadridDateKey(tomorrow.toISOString()), '00:00');
}

const defaultStudioPublicationSettings: StudioPublicationSettings = {
  mode: 'now',
  scheduledAt: getDefaultStudioScheduledAt(),
  isFeatured: false,
  isBreaking: false,
};

function toMadridDateKey(value: string) {
  const date = value ? new Date(value) : new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function toMadridTimeKey(value: string) {
  const date = value ? new Date(value) : new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.hour}:${byType.minute}`;
}

function buildMadridDateTimeIso(dateKey: string, timeKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = timeKey.split(':').map(Number);
  if (![year, month, day, hour, minute].every(Number.isFinite)) return getDefaultStudioScheduledAt();
  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const madridParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    timeZoneName: 'shortOffset',
  }).formatToParts(probe);
  const offsetName = madridParts.find((part) => part.type === 'timeZoneName')?.value || 'GMT+1';
  const match = offsetName.match(/GMT([+-]\d{1,2})(?::?(\d{2}))?/i);
  const offsetHours = match ? Number(match[1]) : 1;
  const offsetMinutes = match?.[2] ? Number(match[2]) : 0;
  const utcMs = Date.UTC(year, month - 1, day, hour - offsetHours, minute - offsetMinutes, 0, 0);
  return new Date(utcMs).toISOString();
}

function formatStudioScheduleLabel(settings: StudioPublicationSettings) {
  if (settings.mode === 'review') return 'Revisar antes';
  if (settings.mode === 'scheduled') return 'Agendar';
  return 'Publicar ahora';
}

function getStudioScheduleDateOptions() {
  return Array.from({ length: 21 }).map((_, index) => {
    const date = new Date();
    date.setDate(date.getDate() + index);
    const dateKey = toMadridDateKey(date.toISOString());
    return {
      key: dateKey,
      weekday: new Intl.DateTimeFormat('es-ES', { weekday: 'short', timeZone: 'Europe/Madrid' }).format(date).replace('.', ''),
      day: new Intl.DateTimeFormat('es-ES', { day: '2-digit', timeZone: 'Europe/Madrid' }).format(date),
      month: new Intl.DateTimeFormat('es-ES', { month: 'short', timeZone: 'Europe/Madrid' }).format(date).replace('.', ''),
    };
  });
}

function getStudioScheduleTimeOptions() {
  return Array.from({ length: 24 * 6 }).map((_, index) => {
    const minutes = index * 10;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  });
}

function getMadridPartsFromDate(date: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: MADRID_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  const hour = pick('hour');
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: hour === 24 ? 0 : hour,
    minute: pick('minute'),
  };
}

function getStudioScheduleParts(value: string) {
  return getMadridPartsFromDate(new Date(normalizeFutureStudioScheduledAt(value)));
}

function isFutureStudioScheduledAt(value: string) {
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && timestamp > Date.now() + 60_000;
}

function normalizeFutureStudioScheduledAt(value: string) {
  return isFutureStudioScheduledAt(value) ? new Date(value).toISOString() : getDefaultStudioScheduledAt();
}

function getStudioScheduleMonthShortName(month: number) {
  const monthLabel = new Intl.DateTimeFormat('es-ES', { month: 'short', timeZone: MADRID_TIME_ZONE })
    .format(new Date(Date.UTC(2026, month - 1, 1)))
    .replace('.', '');
  return monthLabel ? `${monthLabel.charAt(0).toUpperCase()}${monthLabel.slice(1)}` : monthLabel;
}

function getStudioCalendarCells(year: number, month: number) {
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startOffset = firstDay.getUTCDay();
  const cells = Array.from({ length: startOffset + daysInMonth }, (_, index) => {
    const day = index - startOffset + 1;
    return day > 0 ? day : null;
  });
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function buildStudioDateKey(year: number, month: number, day: number) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function isStudioDateBeforeToday(year: number, month: number, day: number) {
  return buildStudioDateKey(year, month, day) < getMadridDateKey(new Date());
}

function isFutureStudioDateTime(dateKey: string, timeKey: string) {
  return isFutureStudioScheduledAt(buildMadridDateTimeIso(dateKey, timeKey));
}

function getAvailableStudioScheduleTimeOptions(dateKey: string) {
  return getStudioScheduleTimeOptions().filter((time) => isFutureStudioDateTime(dateKey, time));
}

function firstFutureStudioTimeForDate(dateKey: string) {
  return getAvailableStudioScheduleTimeOptions(dateKey)[0] || '23:50';
}

function getSuggestionGenerateLabel(item: EditorialSuggestion, settings: StudioPublicationSettings) {
  if (item.generationStatus === 'failed') return 'Reintentar';
  if (item.contentKind === 'reels') return settings.mode === 'scheduled' ? 'Agendar vídeo' : settings.mode === 'review' ? 'Generar vídeo' : 'Publicar vídeo';
  if (settings.mode === 'scheduled') return 'Agendar noticia';
  if (settings.mode === 'review') return 'Generar para revisión';
  return 'Publicar noticia';
}

function normalizeEditorialReferences(references: Array<{ title: string; url: string }>) {
  const seen = new Set<string>();
  return references
    .map((reference) => ({
      name: reference.title.trim() || reference.url.trim(),
      url: reference.url.trim(),
    }))
    .filter((reference) => {
      if (!/^https?:\/\//i.test(reference.url)) return false;
      const key = reference.url.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 12);
}

function normalizeEditableReferenceUrl(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function isInternalEditableReferenceUrl(value: string) {
  try {
    const url = new URL(value);
    return /(?:^|\.)supabase\.co$/i.test(url.hostname)
      && /\/storage\/v1\/object\/public\/(?:post-videos|studio-attachments|studio-attachments-raw|post-images\/manual-suggestions)\//i.test(url.pathname);
  } catch {
    return false;
  }
}

function isEditableGoogleNewsUrl(value: string) {
  try {
    return /(?:^|\.)news\.google\.com$/i.test(new URL(value).hostname);
  } catch {
    return false;
  }
}

function isEditableReferenceLabel(value: unknown) {
  const label = String(value || '').replace(/\s+/g, ' ').trim();
  if (!label) return false;
  if (/^material\s+(?:audiovisual|adjunto|remitido|enviado)|anexo|archivo|attachment/i.test(label)) return false;
  if (/^b[uú]squeda\s+(?:secundaria|de contraste)/i.test(label)) return false;
  return true;
}

function sourceTitleFromUrl(value: string) {
  try {
    return new URL(value).hostname.replace(/^www\./, '');
  } catch {
    return value;
  }
}

function extractEditableReferences(meta: Record<string, unknown>) {
  const references: Array<{ title: string; url: string }> = [];
  const seen = new Set<string>();
  const addReference = (title: unknown, url: unknown) => {
    const normalizedUrl = normalizeEditableReferenceUrl(url);
    const label = String(title || '').replace(/\s+/g, ' ').trim();
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    if (isInternalEditableReferenceUrl(normalizedUrl) || isEditableGoogleNewsUrl(normalizedUrl)) return;
    if (!isEditableReferenceLabel(label)) return;
    seen.add(normalizedUrl);
    references.push({ title: label || sourceTitleFromUrl(normalizedUrl), url: normalizedUrl });
  };

  addReference(meta.primarySource, meta.primaryUrl);
  addReference('Referencia original', meta.originalLink);
  if (Array.isArray(meta.consultedSources)) {
    meta.consultedSources.forEach((source) => {
      if (typeof source === 'string') {
        addReference(source, source);
      } else if (source && typeof source === 'object') {
        const record = source as Record<string, unknown>;
        addReference(record.name || record.title || record.sourceName, record.url || record.link);
      }
    });
  }

  return references.slice(0, 12);
}

function isUuidLike(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }
  return {};
}

function savedStudioPublicationSettings(item: EditorialSuggestion): StudioPublicationSettings | null {
  const options = parseRecord(item.generationOptions);
  const rawMode = String(options.mode || '').trim().toLowerCase();
  if (!['now', 'scheduled', 'review'].includes(rawMode)) return null;
  const mode = rawMode as StudioPublicationMode;
  const scheduledAt = typeof options.scheduledAt === 'string' ? options.scheduledAt : '';
  return {
    mode,
    scheduledAt: scheduledAt || defaultStudioPublicationSettings.scheduledAt,
    isFeatured: options.isFeatured === true || options.is_featured === true,
    isBreaking: options.isBreaking === true || options.is_breaking === true,
  };
}

function publicationSettingsForSuggestion(item: EditorialSuggestion, fallback: StudioPublicationSettings) {
  const saved = savedStudioPublicationSettings(item);
  if (saved) return saved;
  return fallback;
}

function mapEditorialSuggestion(item: Record<string, unknown>): EditorialSuggestion {
  const generationOptions = parseRecord(item.generation_options);
  const reelSocial = parseRecord(generationOptions.reelSocial);
  const reelProgress = parseRecord(generationOptions.reelProgress);
  return {
    id: String(item.id || ''),
    title: String(item.title || ''),
    summary: String(item.summary || ''),
    category: String(item.category || 'noticias'),
    sourceName: String(item.source_name || ''),
    sourceUrl: String(item.source_url || ''),
    score: Number(item.score || 0),
    reason: String(item.reason || ''),
    tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
    territory: String(item.territory || ''),
    sourcePublishedAt: String(item.source_published_at || ''),
    discoveredAt: String(item.discovered_at || ''),
    isFavorite: Boolean(item.is_favorite),
    status: String(item.status || 'new'),
    generationStatus: String(item.generation_status || 'idle') as EditorialSuggestion['generationStatus'],
    generationStartedAt: String(item.generation_started_at || ''),
    generationFinishedAt: String(item.generation_finished_at || ''),
    generationError: String(item.generation_error || ''),
    generatedPostId: String(item.generated_post_id || ''),
    generatedPostSlug: String(item.generated_post_slug || ''),
    generatedPostTitle: String(item.generated_post_title || ''),
    generatedPostStatus: String(item.generated_post_status || ''),
    contentKind: String(item.content_kind || 'article') as EditorialSuggestion['contentKind'],
    attachmentUrls: Array.isArray(item.attachment_urls) ? item.attachment_urls.map(String) : [],
    attachmentNames: Array.isArray(item.attachment_names) ? item.attachment_names.map(String) : [],
    attachmentKinds: Array.isArray(item.attachment_kinds) ? item.attachment_kinds.map(String) : [],
    generatedReelUrl: String(item.generated_reel_url || ''),
    generatedReelProviderUrl: String(item.generated_reel_provider_url || ''),
    generatedReelProviderId: String(item.generated_reel_provider_id || ''),
    generatedReelSocial: reelSocial as Partial<Record<ReelSocialPlatform, ReelSocialPublicationStatus>>,
    generationOptions,
    generationProgress: {
      stage: String(reelProgress.stage || ''),
      label: String(reelProgress.label || ''),
      percent: Math.max(0, Math.min(100, Number(reelProgress.percent || 0))),
      status: String(reelProgress.status || ''),
    },
  };
}

function editorialSuggestionDateTime(item: EditorialSuggestion) {
  const sourceTime = item.sourcePublishedAt ? new Date(item.sourcePublishedAt).getTime() : 0;
  const discoveredTime = item.discoveredAt ? new Date(item.discoveredAt).getTime() : 0;
  return Number.isFinite(sourceTime) && sourceTime > 0 ? sourceTime : (Number.isFinite(discoveredTime) ? discoveredTime : 0);
}

function mapPublicNewsSuggestion(item: Record<string, unknown>): PublicNewsSuggestion {
  return {
    id: String(item.id || ''),
    name: String(item.name || ''),
    contact: String(item.contact || ''),
    referenceUrl: String(item.reference_url || ''),
    message: String(item.message || ''),
    attachmentUrls: Array.isArray(item.attachment_urls) ? item.attachment_urls.map(String) : [],
    attachmentNames: Array.isArray(item.attachment_names) ? item.attachment_names.map(String) : [],
    attachmentKinds: Array.isArray(item.attachment_kinds) ? item.attachment_kinds.map(String) : [],
    isAnonymous: item.is_anonymous === true,
    status: String(item.status || 'new'),
    editorialSuggestionId: String(item.editorial_suggestion_id || ''),
    publishedPostId: String(item.published_post_id || ''),
    publishedPostSlug: String(item.published_post_slug || ''),
    publishedPostTitle: String(item.published_post_title || ''),
    createdAt: String(item.created_at || ''),
    updatedAt: String(item.updated_at || ''),
  };
}

function publicSuggestionPreviewText(value: string, expanded: boolean) {
  const clean = String(value || '').trim();
  if (expanded || clean.length <= 220) return clean;
  return `${clean.slice(0, 220).replace(/\s+\S*$/, '')}...`;
}

function suggestionHasArticle(item: EditorialSuggestion) {
  return item.contentKind === 'article' || item.contentKind === 'article_reels';
}

function suggestionHasReel(item: EditorialSuggestion) {
  return item.contentKind === 'reels' || item.contentKind === 'article_reels';
}

function effectiveSuggestionContentKind(item: EditorialSuggestion): EditorialSuggestion['contentKind'] {
  return item.contentKind;
}

function effectiveSuggestionHasArticle(item: EditorialSuggestion) {
  const kind = effectiveSuggestionContentKind(item);
  return kind === 'article' || kind === 'article_reels';
}

function effectiveSuggestionHasReel(item: EditorialSuggestion) {
  const kind = effectiveSuggestionContentKind(item);
  return kind === 'reels' || kind === 'article_reels';
}

function formContentKindHasArticle(kind: ManualSuggestionFormState['contentKind']) {
  return kind === 'article' || kind === 'article_reels';
}

function formContentKindHasVideo(kind: ManualSuggestionFormState['contentKind']) {
  return kind === 'reels' || kind === 'article_reels';
}

function contentKindFromToggles(article: boolean, video: boolean): ManualSuggestionFormState['contentKind'] {
  if (article && video) return 'article_reels';
  if (video) return 'reels';
  return 'article';
}

function toggleManualSuggestionContentKind(current: ManualSuggestionFormState['contentKind'], target: 'article' | 'video') {
  const article = formContentKindHasArticle(current);
  const video = formContentKindHasVideo(current);
  const nextArticle = target === 'article' ? !article : article;
  const nextVideo = target === 'video' ? !video : video;
  if (!nextArticle && !nextVideo) return current;
  return contentKindFromToggles(nextArticle, nextVideo);
}

function suggestionArticleHref(item: EditorialSuggestion) {
  if (!item.generatedPostSlug) return '';
  return item.generatedPostStatus === 'published'
    ? `/noticia/${item.generatedPostSlug}`
    : `/preview/${item.generatedPostSlug}`;
}

function suggestionReelHref(item: EditorialSuggestion) {
  return item.generatedReelProviderUrl || item.generatedReelUrl || '';
}

function suggestionIsFullyGenerated(item: EditorialSuggestion) {
  const articleReady = !effectiveSuggestionHasArticle(item) || Boolean(suggestionArticleHref(item));
  const reelReady = !effectiveSuggestionHasReel(item) || Boolean(suggestionReelHref(item));
  return articleReady && reelReady;
}

function isManualEditorialSuggestion(item: EditorialSuggestion) {
  const normalizedSourceName = item.sourceName.trim().toLowerCase();
  const normalizedSourceUrl = item.sourceUrl.trim().toLowerCase();
  const normalizedReason = item.reason.trim().toLowerCase();
  const normalizedTags = item.tags.map((tag) => tag.trim().toLowerCase());
  const normalizedAttachments = item.attachmentUrls.join(' ').toLowerCase();
  const promptText = `${item.title} ${item.summary}`.toLowerCase();
  return normalizedSourceName === 'pauta manual'
    || normalizedTags.includes('manual')
    || normalizedSourceUrl.includes('/editorial/studio/')
    || normalizedSourceUrl.includes('/manual-suggestions/')
    || normalizedAttachments.includes('/manual-suggestions/')
    || normalizedReason.includes('pauta manual enviada')
    || /\b(vamos|gerar|quero|publicar essa noticia|referencia do|referência do|prompt)\b/i.test(promptText);
}

function isEmailAlertEditorialSuggestion(item: EditorialSuggestion) {
  const options = parseRecord(item.generationOptions);
  const normalizedMarkers = [
    options.trigger,
    options.source,
    options.sourceLabel,
    item.sourceName,
    item.reason,
    item.sourceUrl,
    ...item.tags,
  ].map((value) => String(value || '').trim().toLowerCase()).join(' ');

  return options.trigger === 'email_arrival'
    || /email[_\s-]?alert|google[_\s-]?alert|google alerts|alerta de google|alerta do google/.test(normalizedMarkers);
}

function getManualSuggestionPrompt(summary: string, generationOptions?: Record<string, unknown>) {
  const manualContext = parseRecord(generationOptions?.manualContext);
  const userPrompt = String(manualContext.userPrompt || '').trim();
  if (userPrompt) return userPrompt;
  return summary
    .split(/\n\n(?:Material adjunto para análisis editorial|Materiales adjuntos de la redacción|Regla editorial para anexos|Referencia principal|Referencia detectada en el prompt|Pauta manual enviada solo con prompt)\b/)[0]
    .trim();
}

function friendlyGenerationError(value: string) {
  const normalized = String(value || '').trim();
  if (/sem pauta factual concreta|sin pauta factual|no_concrete_editorial_topic|abstract_or_non_factual_topic/i.test(normalized)) {
    return 'La pauta quedó descartada por una validación editorial anterior. Si tiene fuente pública y hecho concreto, vuelve a intentarlo desde este card.';
  }
  if (/^ai_triage_rejected:/i.test(normalized)) {
    return `La triagem editorial anterior no la aprobó: ${normalized.replace(/^ai_triage_rejected:/i, '').trim() || 'sin motivo claro'}. Puedes reintentarlo desde este card.`;
  }
  const messages: Record<string, string> = {
    manual_suggestion_missing_public_reference: 'No se encontró una fuente pública fiable para contrastar la pauta. Puedes revisar el prompt o volver a intentarlo.',
    manual_suggestion_missing_concrete_cover_image: 'No se encontró una imagen de portada concreta y usable. Puedes adjuntar una referencia visual o volver a intentarlo.',
    manual_suggestion_missing_source_url: 'La pauta no trae una fuente clara. El generador intentará buscar fuentes públicas al reintentar.',
    manual_suggestion_missing_factual_source: 'Falta una base factual verificable para publicar con seguridad.',
    manual_suggestion_factual_article_retry_failed: 'La pauta tenía base factual pública, pero la IA no logró redactarla tras reintentar. Vuelve a intentarlo desde este card.',
    factual_linked_topic_ai_retry_failed: 'La pauta tenía enlace y asunto factual, pero la IA no logró redactarla tras reintentar. Vuelve a intentarlo desde este card.',
  };
  return messages[normalized] || normalized || 'El generador devolvió un error. Revisa el anexo o vuelve a intentarlo.';
}

function isHeicAttachment(file: File) {
  return /^image\/hei[cf]$/i.test(file.type) || /\.(hei[cf])$/i.test(file.name);
}

function isVideoAttachment(file: File) {
  return /^video\//i.test(file.type) || /\.(mp4|mov|m4v|webm|mkv|avi|mpeg|mpg|3gp)$/i.test(file.name);
}

const studioStorageUploadLimitBytes = 50 * 1024 * 1024;
const studioStorageTargetUploadBytes = 42 * 1024 * 1024;

function getVideoUploadTargetDimensions(file: File, contentKind: ManualSuggestionFormState['contentKind']) {
  const lowerName = file.name.toLowerCase();
  const isProbablyVertical = formContentKindHasVideo(contentKind) || /story|stories|reel|vertical|9x16|1080x1920/.test(lowerName);
  return isProbablyVertical ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
}

function pickVideoRecorderMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
  return [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ].find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

function waitForVideoEvent(video: HTMLVideoElement, eventName: string) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener(eventName, onReady);
      video.removeEventListener('error', onError);
    };
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('No se pudo leer el vídeo para optimizarlo.'));
    };
    video.addEventListener(eventName, onReady, { once: true });
    video.addEventListener('error', onError, { once: true });
  });
}

async function compressVideoForStudioUpload(file: File, contentKind: ManualSuggestionFormState['contentKind'], attempt = 0): Promise<File> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('El navegador no permite optimizar este vídeo antes de subirlo.');
  }
  const mimeType = pickVideoRecorderMimeType();
  if (!mimeType || typeof MediaRecorder === 'undefined') {
    throw new Error('El navegador no permite optimizar este vídeo antes de subirlo.');
  }

  const sourceUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = sourceUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.style.position = 'fixed';
  video.style.left = '-99999px';
  video.style.top = '0';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  document.body.appendChild(video);

  try {
    await waitForVideoEvent(video, 'loadedmetadata');
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 30;
    const { width, height } = getVideoUploadTargetDimensions(file, contentKind);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context || typeof canvas.captureStream !== 'function') {
      throw new Error('El navegador no permite optimizar este vídeo antes de subirlo.');
    }

    const targetBytes = attempt > 0 ? studioStorageTargetUploadBytes * 0.65 : studioStorageTargetUploadBytes;
    const videoBitsPerSecond = Math.max(
      850_000,
      Math.min(6_000_000, Math.floor((targetBytes * 8 * 0.9) / Math.max(duration, 1))),
    );
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond,
    });
    const chunks: Blob[] = [];
    const stopped = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data?.size) chunks.push(event.data);
      };
      recorder.onerror = () => reject(new Error('No se pudo optimizar el vídeo antes de subirlo.'));
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    const drawFrame = () => {
      const sourceWidth = video.videoWidth || width;
      const sourceHeight = video.videoHeight || height;
      const scale = Math.max(width / sourceWidth, height / sourceHeight);
      const drawWidth = sourceWidth * scale;
      const drawHeight = sourceHeight * scale;
      const drawX = (width - drawWidth) / 2;
      const drawY = (height - drawHeight) / 2;
      context.fillStyle = '#000000';
      context.fillRect(0, 0, width, height);
      context.drawImage(video, drawX, drawY, drawWidth, drawHeight);
      if (!video.ended && !video.paused) window.requestAnimationFrame(drawFrame);
    };

    video.currentTime = 0;
    await video.play();
    recorder.start(1000);
    drawFrame();
    await new Promise<void>((resolve) => {
      video.addEventListener('ended', () => resolve(), { once: true });
      window.setTimeout(() => resolve(), Math.ceil((duration + 3) * 1000));
    });
    if (recorder.state !== 'inactive') recorder.stop();
    const blob = await stopped;
    stream.getTracks().forEach((track) => track.stop());
    const compressedFile = new File(
      [blob],
      `${file.name.replace(/\.[^.]+$/, '') || 'video'}-optimizado.webm`,
      { type: blob.type || 'video/webm', lastModified: Date.now() },
    );
    if (compressedFile.size > studioStorageUploadLimitBytes && attempt < 1) {
      return compressVideoForStudioUpload(file, contentKind, attempt + 1);
    }
    if (compressedFile.size > studioStorageUploadLimitBytes) {
      throw new Error('El vídeo sigue superando el límite técnico actual del almacenamiento incluso después de optimizarlo.');
    }
    return compressedFile;
  } finally {
    video.pause();
    video.remove();
    URL.revokeObjectURL(sourceUrl);
  }
}

const statusLabels: Record<PostStatus, string> = {
  draft: 'Borrador',
  pending_review: 'En aprobación',
  published: 'Publicado',
  scheduled: 'Programado',
  rejected: 'Rechazado',
  archived: 'Archivado',
  cancelled: 'Cancelado',
};

const statusStyles: Record<PostStatus, string> = {
  draft: 'bg-amber-100 text-amber-700',
  pending_review: 'bg-violet-100 text-violet-700',
  published: 'bg-emerald-100 text-emerald-700',
  scheduled: 'bg-sky-100 text-sky-700',
  rejected: 'bg-red-100 text-red-700',
  archived: 'bg-background-200 text-foreground-600',
  cancelled: 'bg-background-200 text-foreground-600',
};

function readMetaObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function readableMetaText(value: unknown) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function getArchivedPostReason(post: DatabasePost) {
  if (post.status !== 'archived') return '';
  const meta = readMetaObject(post.editorial_meta);
  const distributionAudit = readMetaObject(meta.distributionAudit);
  const sourceSupport = readMetaObject(meta.sourceSupport);
  const reason = readableMetaText(
    distributionAudit.reason
      || meta.archiveReason
      || meta.archivedReason
      || meta.moderationReason
      || sourceSupport.note
      || '',
  );
  const duplicateTitle = readableMetaText(distributionAudit.duplicatePostTitle);
  if (reason && duplicateTitle) return `${reason} Duplicado detectado: ${duplicateTitle}.`;
  if (reason) return reason;
  if (duplicateTitle) return `Archivado por duplicado detectado: ${duplicateTitle}.`;
  return 'Archivado sin motivo registrado en los metadatos.';
}

const roleLabels: Record<EditorialRole, string> = {
  admin: 'Administrador',
  editor: 'Editor',
  partner: 'Colaborador',
  reader: 'Lector',
};

const formiAccessLabels: Record<FormiAccessRole, string> = {
  admin: 'Administrador',
  editor: 'Editor',
  creative_partner: 'Colaborador',
  user: 'Lector',
};

const formiAccessOptions: Array<{ value: FormiAccessRole; label: string }> = [
  { value: 'admin', label: formiAccessLabels.admin },
  { value: 'editor', label: formiAccessLabels.editor },
  { value: 'creative_partner', label: formiAccessLabels.creative_partner },
  { value: 'user', label: formiAccessLabels.user },
];

const publicSupabaseUrl = import.meta.env.VITE_PUBLIC_SUPABASE_URL as string;
const publicSupabaseAnonKey = import.meta.env.VITE_PUBLIC_SUPABASE_ANON_KEY as string;
const publicSupabaseFunctionsUrl = import.meta.env.VITE_PUBLIC_SUPABASE_FUNCTIONS_URL as string | undefined;

const socialProfileFields = [
  { key: 'website_url', label: 'Site', icon: 'ri-global-line', prefix: 'https://' },
  { key: 'linkedin_url', label: 'LinkedIn', icon: 'ri-linkedin-box-fill', prefix: 'https://linkedin.com/in/' },
  { key: 'instagram_url', label: 'Instagram', icon: 'ri-instagram-line', prefix: 'https://instagram.com/' },
  { key: 'x_url', label: 'X', icon: 'ri-twitter-x-line', prefix: 'https://x.com/' },
  { key: 'youtube_url', label: 'YouTube', icon: 'ri-youtube-line', prefix: 'https://youtube.com/' },
] as const;

const MAX_PROFILE_BIO_LENGTH = 300;

const editorialProfileBaseFields = 'id, email, display_name, role, active, slug, avatar_url, job_title, bio, website_url, linkedin_url, instagram_url, x_url, youtube_url, public_email, allowed_categories, requires_approval, can_publish_direct';
const editorialProfileBaseFieldsWithSecurity = `${editorialProfileBaseFields}, two_factor_enabled, two_factor_enabled_at`;
const editorialProfileFields = `${editorialProfileBaseFieldsWithSecurity}, invited_at, invite_accepted_at`;
const editorialProfileLegacyFields = `${editorialProfileBaseFields}, invited_at, invite_accepted_at`;
const readerAccountProfileFields = 'id, email, display_name, slug, avatar_url, bio, website_url, linkedin_url, instagram_url, x_url, youtube_url';
const readerAccountProfileFieldsWithSecurity = `${readerAccountProfileFields}, two_factor_enabled, two_factor_enabled_at`;
const formiAppUserFields = 'uid, email, name, username, role, avatar_url, profession, supabase_auth_id';

function profileToDraft(profile?: EditorialProfile | null): EditorialProfileDraft {
  return {
    display_name: profile?.display_name || '',
    slug: profile?.slug || '',
    avatar_url: profile?.avatar_url || '',
    job_title: profile?.job_title || '',
    bio: profile?.bio || '',
    website_url: profile?.website_url || '',
    linkedin_url: profile?.linkedin_url || '',
    instagram_url: profile?.instagram_url || '',
    x_url: profile?.x_url || '',
    youtube_url: profile?.youtube_url || '',
    public_email: profile?.public_email || '',
  };
}

function normalizeEditorialProfileRow(row: unknown, options: { legacyAccepted?: boolean } = {}): EditorialProfile | null {
  if (!row || typeof row !== 'object') return null;
  const profile = row as EditorialProfile;
  const hasInviteAcceptedField = Object.prototype.hasOwnProperty.call(profile, 'invite_accepted_at');
  const hasInvitedAtField = Object.prototype.hasOwnProperty.call(profile, 'invited_at');
  return {
    ...profile,
    allowed_categories: Array.isArray(profile.allowed_categories) ? profile.allowed_categories : [],
    requires_approval: profile.role === 'admin' ? false : profile.requires_approval !== false,
    can_publish_direct: profile.role === 'admin' ? true : profile.can_publish_direct === true,
    two_factor_enabled: profile.two_factor_enabled === true && Boolean(profile.two_factor_enabled_at),
    two_factor_enabled_at: profile.two_factor_enabled_at || null,
    invited_at: hasInvitedAtField ? profile.invited_at ?? null : null,
    invite_accepted_at: hasInviteAcceptedField ? profile.invite_accepted_at ?? null : (options.legacyAccepted && profile.active ? 'legacy-active' : null),
  };
}

function userDefaultDisplayName(user: Pick<User, 'email' | 'user_metadata'>) {
  return String(user.user_metadata?.display_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Lector AS Noticias');
}

function normalizeReaderAccountProfileRow(row: unknown, user: Pick<User, 'id' | 'email' | 'user_metadata'>): EditorialProfile {
  const profile = (row || {}) as Partial<EditorialProfile>;
  const displayName = String(profile.display_name || userDefaultDisplayName(user));
  return {
    id: user.id,
    email: String(profile.email || user.email || ''),
    display_name: displayName,
    role: 'reader',
    active: true,
    slug: String(profile.slug || normalizePublicSlug(displayName) || user.id.slice(0, 8)),
    avatar_url: profile.avatar_url || null,
    job_title: null,
    bio: profile.bio || null,
    website_url: profile.website_url || null,
    linkedin_url: profile.linkedin_url || null,
    instagram_url: profile.instagram_url || null,
    x_url: profile.x_url || null,
    youtube_url: profile.youtube_url || null,
    public_email: null,
    two_factor_enabled: profile.two_factor_enabled === true && Boolean(profile.two_factor_enabled_at),
    two_factor_enabled_at: profile.two_factor_enabled_at || null,
    invited_at: null,
    invite_accepted_at: 'reader-account',
  };
}

function normalizeFormiPortalRole(value: unknown): EditorialRole | null {
  return mapFormiAppRoleToPortalRole(value);
}

function normalizeFormiAccessRole(value: unknown): FormiAccessRole {
  const role = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');
  if (role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin') return 'admin';
  if (role === 'editor' || role === 'editorial_editor' || role === 'redactor' || role === 'redator' || role === 'periodista' || role === 'jornalista' || role === 'guest_editor' || role === 'editor_convidado') return 'editor';
  if (role === 'creative_partner' || role === 'parceiro_criativo' || role === 'partner' || role === 'partner_editorial' || role === 'parceiro_editorial') return 'creative_partner';
  return 'user';
}

function formiAccessRoleFromPortalRole(role: EditorialRole): FormiAccessRole {
  if (role === 'admin') return 'admin';
  if (role === 'editor') return 'editor';
  if (role === 'reader') return 'user';
  return 'creative_partner';
}

function memberFormiAccessRole(member: EditorialProfile): FormiAccessRole {
  return normalizeFormiAccessRole(member.formi_role || formiAccessRoleFromPortalRole(member.role));
}

function memberHasEditorialAccess(member: EditorialProfile) {
  const role = memberFormiAccessRole(member);
  return role === 'admin' || role === 'editor' || role === 'creative_partner';
}

function metadataFormiRole(user: Pick<User, 'user_metadata' | 'app_metadata'>) {
  const metadata = {
    ...(user.app_metadata || {}),
    ...(user.user_metadata || {}),
  } as Record<string, unknown>;

  return (
    normalizeFormiPortalRole(metadata.formi_role)
    || normalizeFormiPortalRole(metadata.portal_role)
    || normalizeFormiPortalRole(metadata.account_role)
    || normalizeFormiPortalRole(metadata.app_role)
    || normalizeFormiPortalRole(metadata.editorial_role)
    || normalizeFormiPortalRole(metadata.role)
  );
}

function profileFromFormiRole(user: User, role: EditorialRole, source?: Record<string, unknown> | null): EditorialProfile {
  const sourceDisplayName = source?.display_name || source?.name || source?.full_name;
  const sourceAvatar = source?.avatar_url || source?.avatarUrl;
  const sourceUsername = source?.username || source?.slug;
  const sourceJobTitle = source?.job_title || source?.profession;
  const displayName = String(
    sourceDisplayName
    || user.user_metadata?.display_name
    || user.user_metadata?.name
    || user.email?.split('@')[0]
    || 'Perfil AS Noticias',
  );

  return {
    id: user.id,
    email: String(source?.email || user.email || ''),
    display_name: displayName,
    role,
    active: true,
    slug: String(sourceUsername || normalizePublicSlug(displayName) || user.id.slice(0, 8)),
    avatar_url: String(sourceAvatar || user.user_metadata?.avatar_url || '') || null,
    job_title: String(sourceJobTitle || '') || (role === 'admin'
      ? 'Administrador'
      : role === 'partner'
        ? 'Parceiro'
        : null),
    bio: String(source?.bio || '') || null,
    website_url: String(source?.website_url || source?.websiteUrl || '') || null,
    linkedin_url: String(source?.linkedin_url || source?.linkedinUrl || '') || null,
    instagram_url: String(source?.instagram_url || source?.instagramUrl || '') || null,
    x_url: String(source?.x_url || source?.xUrl || '') || null,
    youtube_url: String(source?.youtube_url || source?.youtubeUrl || '') || null,
    public_email: String(source?.public_email || source?.publicEmail || '') || null,
    allowed_categories: Array.isArray(source?.allowed_categories) ? source.allowed_categories as string[] : [],
    requires_approval: role === 'admin' ? false : source?.requires_approval !== false,
    can_publish_direct: role === 'admin' ? true : source?.can_publish_direct === true,
    two_factor_enabled: false,
    two_factor_enabled_at: null,
    invited_at: null,
    invite_accepted_at: role === 'reader' ? 'reader-account' : 'formi-role',
  };
}

function normalizeFormiAccountPayload(payload: unknown, user: User): EditorialProfile | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as Record<string, unknown>;
  const profile = (candidate.profile && typeof candidate.profile === 'object')
    ? candidate.profile as Record<string, unknown>
    : candidate;
  const role = normalizeFormiPortalRole(
    candidate.portal_role
    || candidate.formi_role
    || candidate.role
    || profile.portal_role
    || profile.formi_role
    || profile.role,
  );
  if (!role) return null;
  return profileFromFormiRole(user, role, profile);
}

async function fetchFormiSharedSessionProfile(user: User) {
  const appUser = await fetchFormiAppSessionUser();
  const role = normalizeFormiPortalRole(appUser?.role);
  if (!appUser || !role) return null;
  return profileFromFormiRole(user, role, appUser);
}

async function fetchFormiAccountApiProfile(user: User) {
  try {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) return null;

    const response = await fetch('/api/formi-account-profile', {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) return null;
    const payload = await response.json() as Record<string, unknown>;
    return normalizeFormiAccountPayload(payload, user);
  } catch {
    return null;
  }
}

interface EditorialPostsApiParams {
  offset?: number;
  limit?: number;
  status?: string;
  search?: string;
}

interface EditorialPostsApiResult {
  posts: DatabasePost[];
  total: number | null;
  hasMore: boolean;
}

async function fetchEditorialPostsApi({
  offset = 0,
  limit = EDITORIAL_POSTS_PAGE_SIZE,
  status = '',
  search = '',
}: EditorialPostsApiParams = {}): Promise<EditorialPostsApiResult> {
  try {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) return { posts: [], total: null, hasMore: false };

    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (status) params.set('status', status);
    if (search) params.set('q', search);
    const response = await fetch(`/api/editorial-posts?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) return { posts: [], total: null, hasMore: false };
    const payload = await response.json() as { posts?: DatabasePost[]; total?: number; hasMore?: boolean };
    return {
      posts: Array.isArray(payload.posts) ? payload.posts : [],
      total: Number.isFinite(Number(payload.total)) ? Number(payload.total) : null,
      hasMore: payload.hasMore === true,
    };
  } catch {
    return { posts: [], total: null, hasMore: false };
  }
}

function userFromFormiAppSession(appUser: FormiAppSessionUser): User {
  const id = String(appUser.uid || appUser.email || 'formi-session');
  const name = String(appUser.name || appUser.username || appUser.email || 'Perfil AS Noticias');
  return {
    id,
    email: String(appUser.email || ''),
    app_metadata: { formi_role: appUser.role },
    user_metadata: {
      display_name: name,
      name,
      avatar_url: appUser.avatarUrl || '',
    },
    aud: 'authenticated',
    created_at: '',
  } as User;
}

function initialsFromName(name: string) {
  return (name || 'FO')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function getProfileAvatarUrl(profile?: Pick<EditorialProfile, 'display_name' | 'avatar_url'> | null, draft?: Pick<EditorialProfileDraft, 'display_name' | 'avatar_url'> | null) {
  const avatarUrl = draft?.avatar_url || profile?.avatar_url || '';
  if (avatarUrl) return avatarUrl;
  return '';
}

function formatNumber(value?: number | null) {
  return new Intl.NumberFormat('es-ES').format(value || 0);
}

function displayPostAuthor(post: Pick<DatabasePost, 'source_kind' | 'author_name'>) {
  const rawAuthor = String(post.author_name || '').trim();
  const normalizedAuthor = rawAuthor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const systemAuthorLabels = new Set([
    'automation',
    'automacao',
    'automacao formi',
    'manual',
    'import',
    'importacao',
    'editorial formi',
    'formi automation',
  ]);

  if (post.source_kind === 'automation' || !rawAuthor || systemAuthorLabels.has(normalizedAuthor)) {
    return 'Redacción';
  }

  return rawAuthor;
}

function PostListImagePreview({ post }: { post: DatabasePost }) {
  const [failed, setFailed] = useState(false);
  const imageUrl = String(post.image_url || '').trim();
  const showImage = hasUsableNewsImage(imageUrl) && !failed;

  return (
    <div className="relative h-9 w-16 shrink-0 overflow-hidden rounded-md border border-background-200 bg-background-100 md:h-[54px] md:w-24">
      {showImage ? (
        <NewsImage
          src={imageUrl}
          alt={post.image_alt || post.title}
          className="absolute inset-0 h-full w-full object-cover object-center"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-foreground-400">
          <i className="ri-image-line text-lg" />
        </div>
      )}
    </div>
  );
}

function normalizePublicSlug(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
}

function getEdgeFunctionUrl(name: string) {
  const base = publicSupabaseFunctionsUrl || `${publicSupabaseUrl.replace(/\/+$/, '')}/functions/v1`;
  return `${base.replace(/\/+$/, '')}/${name}`;
}

function cleanEditorialFunctionMessage(value: unknown, fallback: string) {
  const message = String(value || '').trim();
  if (!message) return fallback;
  const technicalPattern = /edge function|supabase|sendgrid|service_role|non-2xx|jwt|postgres|postgrest|row-level|rls|fetch|deno|stack|api key|secret|function returned|http status/i;
  return technicalPattern.test(message) ? fallback : message;
}

function withAccountTimeout<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    Promise.resolve(promise),
    new Promise<T>((_, reject) => {
      window.setTimeout(() => reject(new Error(label)), ms);
    }),
  ]);
}

async function invokeEditorialFunction<T>(name: string, body: Record<string, unknown>, fallbackMessage: string): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;

  const response = await fetch(getEdgeFunctionUrl(name), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken || publicSupabaseAnonKey}`,
      apikey: publicSupabaseAnonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const text = await response.text();
  let payload: Record<string, unknown> = {};
  try {
    payload = text ? JSON.parse(text) as Record<string, unknown> : {};
  } catch {
    payload = { error: text };
  }

  if (!response.ok || payload.success === false) {
    const publicMessage = payload.error || payload.message || response.statusText;
    throw new Error(cleanEditorialFunctionMessage(publicMessage, fallbackMessage));
  }

  return payload as T;
}

async function fetchFormiAccountProfile(user: User) {
  let readerCandidate: EditorialProfile | null = null;

  const apiProfile = await withAccountTimeout(fetchFormiAccountApiProfile(user), 6500, 'formi_account_profile_timeout').catch(() => null);
  if (apiProfile) return apiProfile;

  const sharedSessionProfile = await withAccountTimeout(fetchFormiSharedSessionProfile(user), 3500, 'formi_shared_session_timeout').catch(() => null);
  if (sharedSessionProfile) {
    if (sharedSessionProfile.role !== 'reader') return sharedSessionProfile;
    readerCandidate = readerCandidate || sharedSessionProfile;
  }

  const bySupabaseAuthId = await withAccountTimeout(supabase
    .from('users')
    .select(formiAppUserFields)
    .eq('supabase_auth_id', user.id)
    .maybeSingle(), 6500, 'formi_user_auth_lookup_timeout').catch(() => ({ data: null, error: null } as const));

  const formiUserByAuthId = bySupabaseAuthId.data as Record<string, unknown> | null;
  if (formiUserByAuthId) {
    const role = normalizeFormiPortalRole(formiUserByAuthId.role);
    if (role) {
      const profile = profileFromFormiRole(user, role, formiUserByAuthId);
      if (profile.role !== 'reader') return profile;
      readerCandidate = readerCandidate || profile;
    }
  }

  if (user.email) {
    const byEmail = await withAccountTimeout(supabase
      .from('users')
      .select(formiAppUserFields)
      .eq('email', user.email.toLowerCase())
      .maybeSingle(), 6500, 'formi_user_email_lookup_timeout').catch(() => ({ data: null, error: null } as const));

    const formiUserByEmail = byEmail.data as Record<string, unknown> | null;
    if (formiUserByEmail) {
      const role = normalizeFormiPortalRole(formiUserByEmail.role);
      if (role) {
        const profile = profileFromFormiRole(user, role, formiUserByEmail);
        if (profile.role !== 'reader') return profile;
        readerCandidate = readerCandidate || profile;
      }
    }
  }

  const metadataRole = metadataFormiRole(user);
  if (metadataRole) {
    const profile = profileFromFormiRole(user, metadataRole);
    if (profile.role !== 'reader') return profile;
    readerCandidate = readerCandidate || profile;
  }

  if (!readerCandidate) {
    try {
      const profilePayload = await invokeEditorialFunction<Record<string, unknown>>(
        'resolve-formi-account-role',
        {},
        'No se pudo cargar la cuenta AS Noticias.',
      );
      const functionProfile = normalizeFormiAccountPayload(profilePayload, user);
      if (functionProfile) {
        if (functionProfile.role !== 'reader') return functionProfile;
        readerCandidate = functionProfile;
      }
    } catch {
      // The portal still works in preview while the remote function is being deployed.
    }
  }

  return readerCandidate;
}

async function updateFormiAccountProfile(user: User, currentProfile: EditorialProfile, draft: EditorialProfileDraft) {
  const payload = {
    display_name: draft.display_name.trim() || currentProfile.display_name,
    username: normalizePublicSlug(draft.slug || draft.display_name || currentProfile.display_name),
    avatar_url: draft.avatar_url.trim() || null,
    profession: draft.job_title.trim() || null,
    bio: draft.bio.trim().slice(0, MAX_PROFILE_BIO_LENGTH) || null,
    website_url: draft.website_url.trim() || null,
    linkedin_url: draft.linkedin_url.trim() || null,
    instagram_url: draft.instagram_url.trim() || null,
    x_url: draft.x_url.trim() || null,
    youtube_url: draft.youtube_url.trim() || null,
    public_email: draft.public_email.trim() || null,
  };

  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error('Sessão ausente.');

  const response = await fetch('/api/formi-account-profile', {
    method: 'PATCH',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
  const profilePayload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) {
    throw new Error(String(profilePayload?.error || 'No se pudo guardar el perfil AS Noticias.'));
  }
  const updatedProfile = normalizeFormiAccountPayload(profilePayload, user);
  if (!updatedProfile) throw new Error('No se pudo guardar el perfil AS Noticias.');
  return updatedProfile;
}

async function fetchEditorialProfile(userId: string) {
	  const fullResult = await supabase
	    .from('editorial_profiles')
	    .select(editorialProfileFields)
	    .eq('id', userId)
	    .maybeSingle();

	  if (!fullResult.error) return normalizeEditorialProfileRow(fullResult.data);

  const legacyResult = await supabase
    .from('editorial_profiles')
    .select(editorialProfileLegacyFields)
    .eq('id', userId)
    .maybeSingle();

  if (!legacyResult.error) return normalizeEditorialProfileRow(legacyResult.data, { legacyAccepted: true });

	  const baseResult = await supabase
	    .from('editorial_profiles')
	    .select(editorialProfileBaseFields)
    .eq('id', userId)
    .maybeSingle();

  if (baseResult.error) return null;
  return normalizeEditorialProfileRow(baseResult.data, { legacyAccepted: true });
}

async function fetchReaderAccountProfile(user: User) {
  let existing = await supabase
    .from('reader_profiles')
    .select(readerAccountProfileFieldsWithSecurity)
    .eq('id', user.id)
    .maybeSingle();

  if (existing.error) {
    existing = await supabase
      .from('reader_profiles')
      .select(readerAccountProfileFields)
      .eq('id', user.id)
      .maybeSingle();
  }

  if (existing.data?.slug) return normalizeReaderAccountProfileRow(existing.data, user);

  const displayName = String(existing.data?.display_name || userDefaultDisplayName(user));
  const baseSlug = normalizePublicSlug(displayName) || normalizePublicSlug(user.email?.split('@')[0] || '') || `leitor-${user.id.slice(0, 8)}`;
  let lastError: unknown = existing.error;

  for (let suffix = 1; suffix <= 100; suffix += 1) {
    const candidateSlug = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
    const result = await supabase
      .from('reader_profiles')
      .upsert({
        id: user.id,
        email: user.email,
        display_name: displayName,
        slug: candidateSlug,
      }, { onConflict: 'id' })
      .select(readerAccountProfileFields)
      .single();

    if (!result.error) return normalizeReaderAccountProfileRow(result.data, user);

    lastError = result.error;
    const errorText = `${result.error.code || ''} ${result.error.message || ''} ${result.error.details || ''}`.toLowerCase();
    if (result.error.code !== '23505' && !errorText.includes('duplicate') && !errorText.includes('slug')) break;
  }

  if (lastError) console.warn('reader account profile fallback', lastError);
  return normalizeReaderAccountProfileRow(existing.data, user);
}

async function fetchEditorialProfiles(_currentUserId?: string) {
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) return [];

  const response = await fetch('/api/formi-account-team', {
    method: 'GET',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const payload = await response.json().catch(() => null) as { members?: unknown[]; error?: string } | null;
  if (!response.ok) throw new Error(payload?.error || 'No se pudo cargar el equipo.');
  return (payload.members || [])
    .map((row) => normalizeEditorialProfileRow(row))
    .filter(Boolean) as EditorialProfile[];
}

function getSocialHandle(value: string, prefix: string) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (prefix === 'https://' && /^https?:\/\//i.test(raw)) return raw.replace(/^https?:\/\//i, '');
  const normalizedRaw = raw.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  const normalizedPrefix = displaySocialPrefix(prefix);
  if (normalizedRaw.startsWith(normalizedPrefix)) return normalizedRaw.slice(normalizedPrefix.length);
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw.replace(/^@+/, '');
}

function buildSocialUrl(prefix: string, handle: string) {
  const clean = handle.trim().replace(/^@+/, '').replace(/^https?:\/\//i, '');
  if (!clean) return '';
  return prefix === 'https://' ? `https://${clean}` : `${prefix}${clean}`;
}

function displaySocialPrefix(prefix: string) {
  return prefix.replace(/^https?:\/\//, '').replace(/^www\./, '');
}

function EditorIconButton({
  label,
  icon,
  onClick,
}: {
  label: string;
  icon: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseDown={(event) => event.preventDefault()}
      className="group relative flex h-9 w-9 items-center justify-center rounded-md text-foreground-700 hover:bg-background-100 hover:text-accent-700 focus:outline-none focus:ring-2 focus:ring-accent-400"
      aria-label={label}
      title={label}
    >
      <i className={`${icon} text-[17px]`} />
      <span className="pointer-events-none absolute -top-9 left-1/2 z-20 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground-950 px-2 py-1 text-[11px] font-semibold text-background-50 shadow-lg group-hover:block">
        {label}
      </span>
    </button>
  );
}

function markEditorialOtpVerifiedLocally() {
  const verifiedUntil = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  localStorage.setItem('formi_editorial_verified_until', verifiedUntil);
  return verifiedUntil;
}

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

function getSaoPauloParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SAO_PAULO_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  const hour = pick('hour');
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: hour === 24 ? 0 : hour,
    minute: pick('minute'),
  };
}

function toInputDate(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = getSaoPauloParts(date);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function fromInputDate(value: string) {
  if (!value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const targetUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  let utc = targetUtc;
  for (let index = 0; index < 4; index += 1) {
    const parts = getSaoPauloParts(new Date(utc));
    const zonedAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    const delta = targetUtc - zonedAsUtc;
    if (delta === 0) break;
    utc += delta;
  }
  const date = new Date(utc);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function absoluteBrowserImageUrl(value: string) {
  const raw = value.trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return `${window.location.origin}${raw}`;
  return `${window.location.origin}/${raw}`;
}

function cacheBustImageUrl(value: string) {
  try {
    const url = new URL(value);
    url.searchParams.set('vm_image_check', String(Date.now()));
    return url.toString();
  } catch {
    return value;
  }
}

function normalizeImageIdentity(value: string) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, window.location.origin);
    url.hash = '';
    url.search = '';
    return url.toString().replace(/\/+$/, '').toLowerCase();
  } catch {
    return raw.split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
  }
}

function normalizeDateKey(value: unknown) {
  const raw = String(value || '').trim();
  const direct = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (direct) return direct[1];
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  const parts = getSaoPauloParts(date);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

function buildDateKeyFromUtcDate(date: Date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function aggregateDailyViewRows(rows: Array<Record<string, unknown>>) {
  const totals = new Map<string, number>();
  rows.forEach((row) => {
    const viewedOn = normalizeDateKey(row.viewed_on || row.viewedOn || row.date || row.day);
    if (!viewedOn) return;
    totals.set(viewedOn, (totals.get(viewedOn) || 0) + Number(row.views || row.view_count || row.views_count || 0));
  });
  return Array.from(totals.entries())
    .map(([viewedOn, views]) => ({ viewedOn, views }))
    .sort((a, b) => a.viewedOn.localeCompare(b.viewedOn));
}

const COVER_IMAGE_WIDTH = 1536;
const COVER_IMAGE_HEIGHT = 864;
const COVER_IMAGE_RATIO = COVER_IMAGE_WIDTH / COVER_IMAGE_HEIGHT;
const COVER_IMAGE_RATIO_TOLERANCE = 0.002;

function verifyImageLoads(imageUrl: string, timeoutMs = 12000) {
  const resolvedUrl = absoluteBrowserImageUrl(imageUrl);
  if (!resolvedUrl) return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    const image = new Image();
    let settled = false;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      resolve(ok);
    };

    const timeout = window.setTimeout(() => finish(false), timeoutMs);
    image.decoding = 'async';
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
    image.onerror = () => finish(false);
    image.src = cacheBustImageUrl(resolvedUrl);
  });
}

function verifyCoverImageAspectRatio(imageUrl: string, timeoutMs = 12000) {
  const resolvedUrl = absoluteBrowserImageUrl(imageUrl);
  if (!resolvedUrl) return Promise.resolve({ ok: false, width: 0, height: 0 });

  return new Promise<{ ok: boolean; width: number; height: number }>((resolve) => {
    const image = new Image();
    let settled = false;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      const width = image.naturalWidth || 0;
      const height = image.naturalHeight || 0;
      const ratio = width && height ? width / height : 0;
      resolve({
        ok: ok && width >= 960 && height >= 540 && Math.abs(ratio - COVER_IMAGE_RATIO) <= COVER_IMAGE_RATIO_TOLERANCE,
        width,
        height,
      });
    };

    const timeout = window.setTimeout(() => finish(false), timeoutMs);
    image.decoding = 'async';
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
    image.onerror = () => finish(false);
    image.src = cacheBustImageUrl(resolvedUrl);
  });
}

function getDefaultScheduleValue() {
  const now = new Date(Date.now() + 30 * 60 * 1000);
  now.setMinutes(Math.ceil(now.getMinutes() / 5) * 5, 0, 0);
  return toInputDate(now.toISOString());
}

function isFutureScheduleValue(value: string) {
  const iso = fromInputDate(value);
  return Boolean(iso && new Date(iso).getTime() > Date.now());
}

function formatScheduleValue(value: string) {
  const iso = fromInputDate(value);
  if (!iso) return 'Sem data definida';
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: SAO_PAULO_TIME_ZONE,
  }).format(new Date(iso));
}

function formatRadarDate(value?: string) {
  if (!value) return 'Fecha no detectada';
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return 'Fecha no detectada';
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: MADRID_TIME_ZONE,
  }).format(new Date(timestamp));
}

function formatSocialPublicationDate(value?: string | null) {
  if (!value) return 'Sin fecha';
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return 'Sin fecha';
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: MADRID_TIME_ZONE,
  }).format(new Date(timestamp));
}

function formatSocialPublicationAge(value?: string | null) {
  if (!value) return 'Sin envío';
  return getRelativeTime(value);
}

function looksLikeRawStudioPrompt(value: unknown) {
  const text = String(value || '');
  return /https?:\/\//i.test(text)
    || /\b(vamos|gerar|noticia|materia|mat[eé]ria|principalmente|prompt|instagram\.com|instagra)\b/i.test(text);
}

function cleanReelDisplayTitle(item: EditorialSuggestion) {
  const candidates = [
    item.generatedPostTitle,
    item.generationOptions.reelTitle,
    item.title,
  ].map((value) => String(value || '').replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim());
  return candidates.find((value) => value && !looksLikeRawStudioPrompt(value)) || 'Vídeo AS Noticias';
}

function defaultReelCaption(item: EditorialSuggestion) {
  const savedCaption = String(item.generationOptions.reelCaption || '').trim();
  if (savedCaption && !looksLikeRawStudioPrompt(savedCaption)) return savedCaption;
  const title = cleanReelDisplayTitle(item);
  const tags = ['#asnoticias', '#archenaseguranoticias', '#archena', '#murcia', '#reels'];
  return `${title}\n\nPara más noticias como esta, sigue nuestro perfil.\n\n${tags.join(' ')}`;
}

function buildPublicationChannelsPreference(state: FormSocialPublishState) {
  const selected = new Set(state.enabled ? state.channels : []);
  return {
    push: true,
    email: true,
    instagram_story: selected.has('instagram_story'),
    instagram_feed: selected.has('instagram_feed'),
    instagram_reel: selected.has('instagram_reel'),
    whatsapp_channel: selected.has('whatsapp_channel'),
    x_twitter: selected.has('x_twitter'),
    youtube: selected.has('youtube'),
    tiktok: selected.has('tiktok'),
    linkedin: selected.has('linkedin'),
    threads: selected.has('threads'),
    facebook: selected.has('facebook'),
  };
}

function buildArticlePublicationChannelsPreference(state: FormSocialPublishState, isFeatured: boolean, isBreaking: boolean) {
  const channels = buildPublicationChannelsPreference(state);
  return {
    ...channels,
    push: true,
    email: true,
    instagram_story: true,
    whatsapp_channel: true,
    threads: true,
    instagram_feed: isFeatured || channels.instagram_feed,
    facebook: isFeatured || channels.facebook,
    linkedin: isFeatured,
    instagram_reel: isBreaking || channels.instagram_reel,
    youtube: isBreaking || channels.youtube,
    tiktok: isBreaking || channels.tiktok,
  };
}

function articleVideoChannelsFromFormState(state: FormSocialPublishState, isBreaking: boolean) {
  if (!state.enabled) {
    return {
      instagram_reel: false,
      youtube: false,
      tiktok: false,
    };
  }
  const selected = new Set(state.channels);
  return {
    instagram_reel: selected.has('instagram_reel') || isBreaking,
    youtube: selected.has('youtube') || isBreaking,
    tiktok: selected.has('tiktok') || isBreaking,
  };
}

function hasArticleVideoChannel(channels: ReturnType<typeof articleVideoChannelsFromFormState>) {
  return channels.instagram_reel || channels.youtube || channels.tiktok;
}

function socialPlatformsFromFormState(state: FormSocialPublishState): SocialPublishPlatform[] {
  if (!state.enabled) return [];
  return formSocialChannels
    .filter((channel) => channel.platform && state.channels.includes(channel.key))
    .map((channel) => channel.platform as SocialPublishPlatform);
}

function articleSocialPlatformsFromFormState(state: FormSocialPublishState, isFeatured: boolean): SocialPublishPlatform[] {
  const platforms = new Set(socialPlatformsFromFormState(state));
  platforms.add('instagram_story');
  platforms.add('whatsapp_channel');
  platforms.add('threads');
  platforms.delete('linkedin');
  if (isFeatured) {
    platforms.add('instagram_feed');
    platforms.add('facebook');
    platforms.add('linkedin');
  }
  return Array.from(platforms);
}

function postHasPublicVideo(post?: DatabasePost | null) {
  const meta = post?.editorial_meta && typeof post.editorial_meta === 'object'
    ? post.editorial_meta as Record<string, unknown>
    : {};
  return Boolean(String(
    meta.generatedReelUrl
      || meta.reelUrl
      || meta.videoUrl
      || meta.publicVideoUrl
      || '',
  ).trim());
}

function getMadridDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: MADRID_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function formatDateKeyForDisplay(value: string) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function defaultNotificationPreferences(): NotificationPreferences {
  return {
    newsEmail: true,
    newsPush: false,
    breakingPush: false,
    commentsEmail: true,
    commentsPush: false,
    newsletterEmail: true,
    marketingEmail: false,
  };
}

function normalizeNotificationPreferences(row?: Record<string, unknown> | null): NotificationPreferences {
  const defaults = defaultNotificationPreferences();
  if (!row) return defaults;
  return {
    newsEmail: Boolean(row.news_email ?? defaults.newsEmail),
    newsPush: Boolean(row.news_push ?? defaults.newsPush),
    breakingPush: Boolean(row.breaking_push ?? defaults.breakingPush),
    commentsEmail: Boolean(row.comments_email ?? defaults.commentsEmail),
    commentsPush: Boolean(row.comments_push ?? defaults.commentsPush),
    newsletterEmail: Boolean(row.newsletter_email ?? defaults.newsletterEmail),
    marketingEmail: Boolean(row.marketing_email ?? defaults.marketingEmail),
  };
}

function getMonthLabel(year: number, month: number) {
  return new Intl.DateTimeFormat('es-ES', {
    month: 'long',
    year: 'numeric',
    timeZone: SAO_PAULO_TIME_ZONE,
  }).format(new Date(Date.UTC(year, month, 1)));
}

function getMonthName(month: number) {
  return new Intl.DateTimeFormat('es-ES', { month: 'long', timeZone: SAO_PAULO_TIME_ZONE })
    .format(new Date(Date.UTC(2026, month - 1, 1)));
}

function getSelectedDateParts(value: string) {
  const fallback = getSaoPauloParts(new Date());
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return fallback;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
  };
}

function buildScheduleValue(year: number, month: number, day: number, hour: number, minute: number) {
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
}

function normalizeTagValue(value: string) {
  return String(value || '')
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .slice(0, 40);
}

function tagsFromText(value: string) {
  const seen = new Set<string>();
  return String(value || '')
    .split(',')
    .map(normalizeTagValue)
    .filter((tag) => {
      const key = tag.toLocaleLowerCase('es-ES');
      if (!tag || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function tagsToText(tags: string[]) {
  return tags.map(normalizeTagValue).filter(Boolean).join(', ');
}

function buildSaveErrorMessage(error: unknown) {
  const candidate = error as { code?: string; message?: string; details?: string };
  const text = `${candidate?.message || ''} ${candidate?.details || ''}`.toLowerCase();
  if (candidate?.code === '23505' || text.includes('duplicate key') || text.includes('posts_slug_key')) {
    return 'Já existe um post com esse slug. Ajustamos automaticamente em novos posts; altere um pouco o título e tente novamente.';
  }
  if (text.includes('posts_title_check')) {
    return 'O título precisa ter entre 8 e 180 caracteres.';
  }
  if (text.includes('posts_summary_check')) {
    return 'O resumo precisa ter entre 20 e 600 caracteres.';
  }
  if (text.includes('posts_content_array')) {
    return 'O texto do post precisa ter ao menos um bloco válido.';
  }
  if (text.includes('violates row-level security')) {
    return 'Sua sessão editorial não tem permissão para salvar este post. Faça login novamente.';
  }
  return candidate?.message ? `Error al guardar: ${candidate.message}` : 'Error al guardar. Revisa los campos obligatorios e inténtalo de nuevo.';
}

function contentBlockToMarkdown(value: unknown) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<\/?(p|div|section|article)[^>]*>/gi, '\n\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '## $1\n\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '### $1\n\n')
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**')
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '*$1*')
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, body) => `> ${String(body).replace(/<[^>]+>/g, ' ').trim()}\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, body) => `- ${String(body).replace(/<[^>]+>/g, ' ').trim()}\n`)
    .replace(/<img[^>]*src=["']([^"']+)["'][^>]*alt=["']?([^"']*)["']?[^>]*>/gi, '![$2]($1)')
    .replace(/<img[^>]*alt=["']?([^"']*)["']?[^>]*src=["']([^"']+)["'][^>]*>/gi, '![$1]($2)')
    .replace(/<a[^>]*href=["'](https:\/\/portal\.oformi\.com\.br[^"']+|\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
    .replace(/<a[^>]*>([\s\S]*?)<\/a>/gi, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeTextAfterInlineQuote(value: string) {
  return String(value || '').replace(/([“"«][^”"»]{18,420}[”"»])\s*[,.;:!?\-]*\s+(\p{Ll})/gu, (_, quote, firstLetter) => (
    `${quote}\n\n${String(firstLetter).toLocaleUpperCase('es-ES')}`
  ));
}

function splitPackedArticleText(value: string) {
  const rawText = normalizeTextAfterInlineQuote(String(value || '').replace(/\r\n?/g, '\n').trim());
  if (!rawText) return [];
  if (/\n{2,}|^#{2,3}\s+|^>\s+/m.test(rawText)) return [rawText.replace(/\n{3,}/g, '\n\n').trim()];

  const text = rawText.replace(/\s+/g, ' ').trim();

  const knownHeadings = [
    'Un mensaje de solidaridad, seguridad y presión al Estado',
    'Archena endurece el tono ante posibles traslados',
    'Una convocatoria que se extiende por España',
    'El 2 de septiembre, cita en el Andrés Abenza',
  ];
  let marked = text;
  for (const heading of knownHeadings) {
    marked = marked.replace(new RegExp(`\\s*${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'g'), `\n\n### ${heading}\n\n`);
  }

  if (!/\n{2,}/.test(marked)) {
    marked = marked
      .replace(/([.!?])\s+(?=[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[a-záéíóúñ]+){0,7}\s+[A-ZÁÉÍÓÚÑ])/g, '$1\n\n');
  }

  return marked
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 1);
}

function normalizeEditorMarkdown(value: string) {
  return splitPackedArticleText(String(value || ''))
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function imageToWebp(file: File, options: { cover?: boolean } = {}): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  if (options.cover) {
    canvas.width = COVER_IMAGE_WIDTH;
    canvas.height = COVER_IMAGE_HEIGHT;
  } else {
    const maxSide = Math.max(bitmap.width, bitmap.height);
    const scale = maxSide > COVER_IMAGE_WIDTH ? COVER_IMAGE_WIDTH / maxSide : 1;
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  }
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas no disponible');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';

  if (options.cover) {
    const coverScale = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height);
    const coverWidth = bitmap.width * coverScale;
    const coverHeight = bitmap.height * coverScale;
    context.drawImage(bitmap, (canvas.width - coverWidth) / 2, (canvas.height - coverHeight) / 2, coverWidth, coverHeight);
  } else {
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Error al convertir imagen')), 'image/webp', 0.9);
  });
  return new File([blob], file.name.replace(/\.[^.]+$/, '.webp'), { type: 'image/webp' });
}

async function fileToBase64(file: File) {
  const buffer = await file.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.slice(index, index + chunkSize));
  }
  return window.btoa(binary);
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  tone = 'accent',
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  tone?: 'accent' | 'danger';
  disabled?: boolean;
}) {
  const activeClass = tone === 'danger' ? 'bg-red-600' : 'bg-accent-500';
  return (
    <button
      type="button"
      onClick={() => !disabled && onChange(!checked)}
      disabled={disabled}
      className={`flex w-full items-center justify-between gap-4 rounded-lg border px-4 py-3 text-left transition-colors ${
        checked ? 'border-foreground-900 bg-background-50' : 'border-background-200 bg-background-100'
      } disabled:opacity-60`}
      role="switch"
      aria-checked={checked}
    >
      <span className="min-w-0">
        <span className="block text-sm font-bold text-foreground-900">{label}</span>
        {description && <span className="mt-1 block text-xs leading-relaxed text-foreground-500">{description}</span>}
      </span>
      <span className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${checked ? activeClass : 'bg-background-300'}`}>
        <span className={`inline-block h-5 w-5 transform rounded-full bg-background-50 shadow transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
      </span>
    </button>
  );
}

function TagChipInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (nextValue: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const tags = tagsFromText(value);

  const commitTags = (rawValue = draft) => {
    const nextTags = rawValue
      .split(',')
      .map(normalizeTagValue)
      .filter(Boolean);
    if (!nextTags.length) return;
    onChange(tagsToText([...tags, ...nextTags]));
    setDraft('');
  };

  const removeTag = (tagToRemove: string) => {
    onChange(tagsToText(tags.filter((tag) => tag !== tagToRemove)));
  };

  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-foreground-600">Tags</span>
      <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-background-200 bg-background-50 px-2 py-2 transition focus-within:border-accent-500 focus-within:ring-2 focus-within:ring-accent-100">
        {tags.map((tag) => (
          <span key={tag} className="inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-background-200 px-3 text-xs font-bold text-foreground-800">
            <span className="truncate">{tag}</span>
            <button
              type="button"
              onClick={() => removeTag(tag)}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-foreground-500 hover:bg-background-300 hover:text-red-600"
              aria-label={`Remover tag ${tag}`}
              title="Remover tag"
            >
              <i className="ri-close-line" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(event) => {
            const nextValue = event.target.value;
            if (nextValue.includes(',')) {
              commitTags(nextValue);
              return;
            }
            setDraft(nextValue);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === 'Tab') {
              if (draft.trim()) {
                event.preventDefault();
                commitTags();
              }
              return;
            }
            if (event.key === 'Backspace' && !draft && tags.length) {
              event.preventDefault();
              removeTag(tags[tags.length - 1]);
            }
          }}
          onBlur={() => commitTags()}
          placeholder={tags.length ? 'Adicionar tag' : 'Digite e pressione Enter'}
          className="h-8 min-w-[150px] flex-1 bg-transparent px-1 text-sm font-semibold text-foreground-900 outline-none placeholder:text-foreground-400"
        />
      </div>
    </label>
  );
}

function SchedulePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const selected = getSelectedDateParts(value || getDefaultScheduleValue());
  const [visibleMonth, setVisibleMonth] = useState(() => ({ year: selected.year, month: selected.month }));
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!value) return;
    const next = getSelectedDateParts(value);
    setVisibleMonth({ year: next.year, month: next.month });
  }, [value]);

  const firstDay = new Date(Date.UTC(visibleMonth.year, visibleMonth.month - 1, 1));
  const daysInMonth = new Date(Date.UTC(visibleMonth.year, visibleMonth.month, 0)).getUTCDate();
  const startOffset = firstDay.getUTCDay();
  const currentParts = getSaoPauloParts(new Date());
  const currentYear = currentParts.year;
  const yearOptions = Array.from({ length: 9 }, (_, index) => currentYear + index);
  const nextMinute = Math.ceil(currentParts.minute / 5) * 5;
  const minTodayHour = nextMinute >= 60 ? currentParts.hour + 1 : currentParts.hour;
  const minTodayMinute = nextMinute >= 60 ? 0 : nextMinute;
  const cells = Array.from({ length: startOffset + daysInMonth }, (_, index) => {
    const day = index - startOffset + 1;
    return day > 0 ? day : null;
  });
  while (cells.length % 7 !== 0) cells.push(null);

  const isBeforeToday = (year: number, month: number, day: number) => {
    if (year !== currentParts.year) return year < currentParts.year;
    if (month !== currentParts.month) return month < currentParts.month;
    return day < currentParts.day;
  };

  const isToday = (year: number, month: number, day: number) => (
    year === currentParts.year && month === currentParts.month && day === currentParts.day
  );

  const normalizeFutureTime = (year: number, month: number, day: number, hour: number, minute: number) => {
    if (!isToday(year, month, day)) return { hour, minute };
    if (hour < minTodayHour) return { hour: minTodayHour, minute: minTodayMinute };
    if (hour === minTodayHour && minute < minTodayMinute) return { hour, minute: minTodayMinute };
    return { hour, minute };
  };

  const setDate = (day: number) => {
    if (isBeforeToday(visibleMonth.year, visibleMonth.month, day)) return;
    const nextTime = normalizeFutureTime(visibleMonth.year, visibleMonth.month, day, selected.hour || 9, selected.minute || 0);
    onChange(buildScheduleValue(visibleMonth.year, visibleMonth.month, day, nextTime.hour, nextTime.minute));
    setOpen(false);
  };

  const setTimePart = (part: 'hour' | 'minute', nextValue: number) => {
    const current = value || getDefaultScheduleValue();
    const parts = getSelectedDateParts(current);
    const normalized = part === 'hour'
      ? Math.min(23, Math.max(0, nextValue))
      : Math.min(59, Math.max(0, Math.round(nextValue / 5) * 5));
    const nextHour = part === 'hour' ? normalized : parts.hour;
    const nextMinuteValue = part === 'minute' ? normalized : parts.minute;
    const nextTime = normalizeFutureTime(parts.year, parts.month, parts.day, nextHour, nextMinuteValue);
    onChange(buildScheduleValue(parts.year, parts.month, parts.day, nextTime.hour, nextTime.minute));
  };

  const moveMonth = (direction: -1 | 1) => {
    const next = new Date(Date.UTC(visibleMonth.year, visibleMonth.month - 1 + direction, 1));
    const nextYear = next.getUTCFullYear();
    const nextMonth = next.getUTCMonth() + 1;
    if (nextYear < currentParts.year || (nextYear === currentParts.year && nextMonth < currentParts.month)) return;
    setVisibleMonth({ year: nextYear, month: nextMonth });
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled}
        className="flex w-full items-center justify-between gap-3 rounded-lg border border-background-200 bg-background-50 px-3 py-2.5 text-left text-sm font-semibold text-foreground-800 hover:border-accent-400 disabled:opacity-60"
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <i className="ri-calendar-schedule-line text-accent-700" />
          <span className="truncate">{value ? formatScheduleValue(value) : 'Publicar agora'}</span>
        </span>
        <i className={open ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-40 w-[min(360px,calc(100vw-32px))] rounded-xl border border-background-200 bg-background-50 p-3 shadow-xl">
      <div className="mb-3 flex items-center justify-between gap-2">
        <button type="button" onClick={() => moveMonth(-1)} disabled={disabled || (visibleMonth.year === currentParts.year && visibleMonth.month === currentParts.month)} className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-background-100 disabled:opacity-30" aria-label="Mes anterior">
          <i className="ri-arrow-left-s-line" />
        </button>
        <p className="text-sm font-bold capitalize text-foreground-900">{getMonthLabel(visibleMonth.year, visibleMonth.month)}</p>
        <button type="button" onClick={() => moveMonth(1)} disabled={disabled} className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-background-100" aria-label="Próximo mês">
          <i className="ri-arrow-right-s-line" />
        </button>
      </div>
      <div className="mb-3 grid grid-cols-[minmax(0,1fr)_112px] gap-2">
        <select
          value={visibleMonth.month}
          onChange={(event) => setVisibleMonth((current) => ({ ...current, month: Number(event.target.value) }))}
          disabled={disabled}
          className="rounded-lg border border-background-200 bg-background-50 px-3 py-2 text-sm capitalize"
          aria-label="Selecionar mês"
        >
          {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => (
            <option key={month} value={month} disabled={visibleMonth.year === currentParts.year && month < currentParts.month}>{getMonthName(month)}</option>
          ))}
        </select>
        <select
          value={visibleMonth.year}
          onChange={(event) => {
            const year = Number(event.target.value);
            setVisibleMonth((current) => ({
              year,
              month: year === currentParts.year && current.month < currentParts.month ? currentParts.month : current.month,
            }));
          }}
          disabled={disabled}
          className="rounded-lg border border-background-200 bg-background-50 px-3 py-2 text-sm"
          aria-label="Selecionar ano"
        >
          {yearOptions.map((year) => <option key={year} value={year}>{year}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-foreground-400">
        {WEEKDAY_LABELS.map((label) => <span key={label}>{label}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((day, index) => {
          const active = Boolean(day && value && selected.year === visibleMonth.year && selected.month === visibleMonth.month && selected.day === day);
          const blocked = Boolean(day && isBeforeToday(visibleMonth.year, visibleMonth.month, day));
          return day ? (
            <button
              type="button"
              key={`${visibleMonth.year}-${visibleMonth.month}-${day}`}
              onClick={() => setDate(day)}
              disabled={disabled || blocked}
              className={`aspect-square rounded-md text-sm font-semibold transition-colors ${
                active ? 'bg-foreground-950 text-background-50' : blocked ? 'text-foreground-300 line-through' : 'hover:bg-background-100 text-foreground-700'
              }`}
            >
              {day}
            </button>
          ) : <span key={`empty-${index}`} />;
        })}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold text-foreground-500">Hora</span>
          <select
            value={selected.hour || 0}
            onChange={(event) => setTimePart('hour', Number(event.target.value))}
            disabled={disabled}
            className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm"
          >
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour} disabled={isToday(selected.year, selected.month, selected.day) && hour < minTodayHour}>{pad2(hour)}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold text-foreground-500">Minuto</span>
          <select
            value={Math.round((selected.minute || 0) / 5) * 5}
            onChange={(event) => setTimePart('minute', Number(event.target.value))}
            disabled={disabled}
            className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm"
          >
            {Array.from({ length: 12 }, (_, index) => index * 5).map((minute) => (
              <option key={minute} value={minute} disabled={isToday(selected.year, selected.month, selected.day) && selected.hour === minTodayHour && minute < minTodayMinute}>{pad2(minute)}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-xs text-foreground-500">{value ? formatScheduleValue(value) : 'Sem agendamento'}</p>
        <button type="button" onClick={() => { onChange(''); setOpen(false); }} disabled={disabled} className="rounded-md px-2.5 py-1.5 text-xs font-bold text-foreground-500 hover:bg-background-100">
          Publicar agora
        </button>
      </div>
        </div>
      )}
    </div>
  );
}

function getVideoEmbedUrl(value: string) {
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

function getXPostEmbedUrl(value: string) {
  const id = getXPostId(value);
  return id ? `https://platform.twitter.com/embed/Tweet.html?id=${id}` : '';
}

function getGenericEmbedUrl(value: string) {
  const candidate = String(value || '').trim();
  if (!candidate) return '';
  const videoEmbed = getVideoEmbedUrl(candidate);
  if (videoEmbed) return videoEmbed;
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
  const markdownPermalink = value.match(/^\[instagram\]\(([^)]+)\)/i)?.[1];
  const rawPermalink = value.match(/https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?/i)?.[0];
  const candidate = markdownPermalink || rawPermalink || '';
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

function parseGalleryBlock(value: string, sourceGalleryImages: string[] = []) {
  const match = String(value || '').trim().match(/^::gallery\s+(.+)$/s);
  if (!match?.[1]) return null;
  if (match[1].trim() === 'source') {
    const images = sourceGalleryImages
      .map((url) => ({
        url: String(url || '').trim(),
        alt: 'Imagen de la galería',
        caption: '',
      }))
      .filter((image) => image.url);
    return images.length ? { images, source: true } : null;
  }
  try {
    const parsed = JSON.parse(match[1]) as { images?: Array<{ url?: string; alt?: string; caption?: string }> };
    const images = Array.isArray(parsed.images)
      ? parsed.images
          .map((image) => ({
            url: String(image?.url || '').trim(),
            alt: String(image?.alt || '').trim(),
            caption: String(image?.caption || '').trim(),
          }))
          .filter((image) => image.url)
      : [];
    return images.length ? { images, source: false } : null;
  } catch {
    return null;
  }
}

function galleryBlockToMarkdown(images: Array<{ url: string; alt?: string; caption?: string }>) {
  return `::gallery ${JSON.stringify({
    images: images
      .map((image) => ({
        url: String(image.url || '').trim(),
        alt: String(image.alt || '').trim(),
        caption: String(image.caption || '').trim(),
      }))
      .filter((image) => image.url),
  })}`;
}

function galleryEditorHtml(images: Array<{ url: string; alt?: string; caption?: string }>, options: { source?: boolean } = {}) {
  const cleanImages = images
    .map((image) => ({
      url: String(image.url || '').trim(),
      alt: String(image.alt || '').trim(),
      caption: String(image.caption || '').trim(),
    }))
    .filter((image) => image.url);
  const imagesJson = escapeEditorHtml(JSON.stringify(cleanImages));
  const previewImages = cleanImages.slice(0, 2);
  const remainingCount = Math.max(cleanImages.length - previewImages.length, 0);
  return `
    <figure data-vm-kind="gallery" data-images="${imagesJson}"${options.source ? ' data-vm-source-gallery="true"' : ''} contenteditable="false">
      <button type="button" class="vm-media-remove" data-vm-remove-media="true" aria-label="Quitar galería">Quitar</button>
      <button type="button" class="vm-media-edit" data-vm-edit-gallery="true" aria-label="Editar galería">Editar</button>
      <div class="vm-editor-gallery-head">
        <strong>Galería de fotos</strong>
      </div>
      <div class="vm-editor-gallery">
        ${previewImages.map((image, index) => `
          <button type="button" class="vm-editor-gallery-item" data-vm-open-gallery="${index}" aria-label="Abrir foto ${index + 1} de ${cleanImages.length}">
            <img src="${escapeEditorHtml(image.url)}" alt="${escapeEditorHtml(image.alt || image.caption || 'Imagen de la galería')}">
            ${index === previewImages.length - 1 && remainingCount > 0 ? `<span class="vm-editor-gallery-more">+${remainingCount}</span>` : ''}
          </button>
        `).join('')}
      </div>
      <figcaption>Galería de ${cleanImages.length} imagen${cleanImages.length === 1 ? '' : 'es'} insertada en la noticia.</figcaption>
    </figure>
  `;
}

function escapeEditorHtml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineMarkdownToEditorHtml(value: string) {
  let html = escapeEditorHtml(value);
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)/g, (_match, label, href) => {
    const safeHref = String(href || '');
    if (!/^https?:\/\//i.test(safeHref) && !safeHref.startsWith('/')) return String(label || '');
    return `<a href="${escapeEditorHtml(safeHref)}">${label}</a>`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  html = html.replace(/==([^=]+)==/g, '<mark>$1</mark>');
  return html.replace(/\n/g, '<br>');
}

function markdownToEditorHtml(value: string, sourceGalleryImages: string[] = []) {
  const blocks = String(value || '')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  if (!blocks.length) return '<p><br></p>';

  return blocks.map((block) => {
    const gallery = parseGalleryBlock(block, sourceGalleryImages);
    if (gallery) {
      return galleryEditorHtml(gallery.images, { source: gallery.source });
    }

    const image = block.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (image) {
      const alt = image[1] || 'Imagen de la noticia';
      const src = image[2];
      return `
        <figure data-vm-kind="image" data-url="${escapeEditorHtml(src)}" data-caption="${escapeEditorHtml(alt)}" contenteditable="false">
          <button type="button" class="vm-media-remove" data-vm-remove-media="true" aria-label="Quitar medio">Quitar</button>
          <button type="button" class="vm-media-edit" data-vm-edit-image="true" aria-label="Editar imagen">Editar</button>
          <img src="${escapeEditorHtml(src)}" alt="${escapeEditorHtml(alt)}">
          <figcaption>${escapeEditorHtml(alt)}</figcaption>
        </figure>
      `;
    }

    const videoWithCaption = block.match(/^\[video\]\(([^)]+)\)(?:\n+([\s\S]+))?$/i);
    if (videoWithCaption) {
      const url = videoWithCaption[1];
      const caption = (videoWithCaption[2] || '').trim();
      const embedUrl = getVideoEmbedUrl(url);
      return `
        <figure data-vm-kind="video" data-url="${escapeEditorHtml(url)}" data-caption="${escapeEditorHtml(caption)}" contenteditable="false">
          <button type="button" class="vm-media-remove" data-vm-remove-media="true" aria-label="Quitar medio">Quitar</button>
          <button type="button" class="vm-media-edit" data-vm-edit-video="true" aria-label="Editar vídeo">Editar</button>
          ${embedUrl ? `<iframe src="${escapeEditorHtml(embedUrl)}" title="Vídeo incorporado" loading="lazy" allowfullscreen></iframe>` : '<div class="vm-editor-video-placeholder">Vídeo</div>'}
          <figcaption>${escapeEditorHtml(caption || url)}</figcaption>
        </figure>
      `;
    }

    const embed = block.match(/^\[embed\]\(([^)]+)\)(?:\n+([\s\S]+))?$/i);
    if (embed) {
      const url = getGenericEmbedUrl(embed[1]) || embed[1];
      const caption = (embed[2] || '').trim();
      return `
        <figure data-vm-kind="embed" data-url="${escapeEditorHtml(url)}" data-caption="${escapeEditorHtml(caption)}" contenteditable="false">
          <button type="button" class="vm-media-remove" data-vm-remove-media="true" aria-label="Quitar medio">Quitar</button>
          <button type="button" class="vm-media-edit" data-vm-edit-embed="true" aria-label="Editar incorporación">Editar</button>
          <div class="vm-editor-embed-card">
            <span><i class="ri-global-line"></i> Incorporación externa</span>
            <a href="${escapeEditorHtml(url)}" target="_blank" rel="noreferrer">${escapeEditorHtml(url)}</a>
          </div>
          <figcaption>${escapeEditorHtml(caption || 'Añade una leyenda clara para esta incorporación.')}</figcaption>
        </figure>
      `;
    }

    const instagram = block.match(/^\[instagram\]\(([^)]+)\)(?:\n+([\s\S]+))?$/i);
    if (instagram) {
      const url = getInstagramPermalink(instagram[1]) || instagram[1];
      const caption = (instagram[2] || '').trim();
      return `
        <figure data-vm-kind="instagram" data-url="${escapeEditorHtml(url)}" data-caption="${escapeEditorHtml(caption)}" contenteditable="false">
          <button type="button" class="vm-media-remove" data-vm-remove-media="true" aria-label="Quitar medio">Quitar</button>
          <button type="button" class="vm-media-edit" data-vm-edit-instagram="true" aria-label="Editar Instagram">Editar</button>
          <div class="vm-editor-instagram-card">
            <span><i class="ri-instagram-line"></i> Instagram incorporado</span>
            <a href="${escapeEditorHtml(url)}" target="_blank" rel="noreferrer">${escapeEditorHtml(url)}</a>
          </div>
          <figcaption>${escapeEditorHtml(caption || 'Añade una leyenda clara para esta incorporación.')}</figcaption>
        </figure>
      `;
    }

    if (block.startsWith('### ')) return `<h3>${inlineMarkdownToEditorHtml(block.slice(4))}</h3>`;
    if (block.startsWith('## ')) return `<h2>${inlineMarkdownToEditorHtml(block.slice(3))}</h2>`;
    if (block.startsWith('> ')) return `<blockquote>${inlineMarkdownToEditorHtml(block.replace(/^>\s?/gm, ''))}</blockquote>`;
    if (/^-\s+/m.test(block)) {
      const items = block
        .split('\n')
        .filter((line) => /^-\s+/.test(line))
        .map((line) => `<li>${inlineMarkdownToEditorHtml(line.replace(/^-\s+/, ''))}</li>`)
        .join('');
      return `<ul>${items}</ul>`;
    }

    return `<p>${inlineMarkdownToEditorHtml(block)}</p>`;
  }).join('');
}

function escapeMarkdownLabel(value: string) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\]/g, '\\]')
    .trim();
}

function isEditorMediaElement(element: HTMLElement) {
  const tagName = element.tagName.toLowerCase();
  return Boolean(element.dataset.vmKind) || tagName === 'img' || tagName === 'iframe' || (tagName === 'figure' && Boolean(element.querySelector('img, iframe')));
}

function serializeEditorMediaElement(element: HTMLElement): string {
  const kind = element.dataset.vmKind;
  if (kind === 'gallery') {
    if (element.dataset.vmSourceGallery === 'true') return '::gallery source';
    try {
      const images = JSON.parse(element.dataset.images || '[]') as Array<{ url?: string; alt?: string; caption?: string }>;
      return galleryBlockToMarkdown(images.map((image) => ({
        url: String(image.url || ''),
        alt: String(image.alt || ''),
        caption: String(image.caption || ''),
      })));
    } catch {
      return '';
    }
  }

  const image = element.tagName.toLowerCase() === 'img' ? element as HTMLImageElement : element.querySelector('img');
  if (kind === 'image' || image) {
    if (!image?.src) return '';
    const caption = element.querySelector('figcaption')?.textContent?.trim() || image.alt || 'Imagen de la noticia';
    const url = element.dataset.url || image.getAttribute('src') || image.src;
    return `![${escapeMarkdownLabel(caption)}](${url})`;
  }

  const iframe = element.tagName.toLowerCase() === 'iframe' ? element as HTMLIFrameElement : element.querySelector('iframe');
  if (kind === 'video' || iframe) {
    const url = element.dataset.url || iframe?.getAttribute('src') || '';
    const caption = element.dataset.caption || element.querySelector('figcaption')?.textContent?.trim() || '';
    return url ? `[video](${url})${caption && caption !== url ? `\n${caption}` : ''}` : '';
  }

  if (kind === 'instagram') {
    const url = getInstagramPermalink(element.dataset.url || '') || element.dataset.url || '';
    const caption = element.dataset.caption || element.querySelector('figcaption')?.textContent?.trim() || '';
    return url ? `[instagram](${url})${caption ? `\n${caption}` : ''}` : '';
  }

  if (kind === 'embed') {
    const url = element.dataset.url || '';
    const caption = element.dataset.caption || element.querySelector('figcaption')?.textContent?.trim() || '';
    return url ? `[embed](${url})${caption ? `\n${caption}` : ''}` : '';
  }

  return '';
}

function serializeInlineEditorNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
  if (!(node instanceof HTMLElement)) return '';

  const tagName = node.tagName.toLowerCase();
  if (tagName === 'br') return '\n';
  if (node.matches('[data-vm-remove-media]')) return '';
  if (isEditorMediaElement(node)) {
    const mediaMarkdown = serializeEditorMediaElement(node);
    return mediaMarkdown ? `\n\n${mediaMarkdown}\n\n` : '';
  }
  if (tagName === 'figcaption' && node.closest('figure')) return '';

  const content = Array.from(node.childNodes).map(serializeInlineEditorNode).join('');
  if (!content.trim() && tagName !== 'br') return content;
  if (tagName === 'strong' || tagName === 'b') return `**${content}**`;
  if (tagName === 'em' || tagName === 'i') return `*${content}*`;
  if (tagName === 'mark') return `==${content}==`;
  if (tagName === 'a') {
    const href = node.getAttribute('href') || '';
    return href.startsWith('/') || /^https?:\/\//i.test(href) ? `[${content}](${href})` : content;
  }
  return content;
}

function serializeEditorElement(element: HTMLElement): string {
  if (isEditorMediaElement(element)) return serializeEditorMediaElement(element);

  const tagName = element.tagName.toLowerCase();
  if (tagName === 'h2') return `## ${serializeInlineEditorNode(element).trim()}`;
  if (tagName === 'h3') return `### ${serializeInlineEditorNode(element).trim()}`;
  if (tagName === 'blockquote') {
    return serializeInlineEditorNode(element)
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => `> ${line}`)
      .join('\n');
  }
  if (tagName === 'ul') {
    return Array.from(element.querySelectorAll(':scope > li'))
      .map((item) => serializeInlineEditorNode(item).trim())
      .filter(Boolean)
      .map((item) => `- ${item}`)
      .join('\n');
  }
  if (tagName === 'ol') {
    return Array.from(element.querySelectorAll(':scope > li'))
      .map((item) => serializeInlineEditorNode(item).trim())
      .filter(Boolean)
      .map((item, index) => `${index + 1}. ${item}`)
      .join('\n');
  }
  return serializeInlineEditorNode(element).trim();
}

function serializeEditorMarkdown(root: HTMLElement) {
  const markdown = Array.from(root.childNodes)
    .map((child) => child instanceof HTMLElement ? serializeEditorElement(child) : serializeInlineEditorNode(child))
    .map((block) => block.replace(/\n{3,}/g, '\n\n').trim())
    .filter(Boolean)
    .join('\n\n');
  return normalizeEditorMarkdown(markdown);
}

function markdownToContentBlocks(value: string) {
  const lines = normalizeEditorMarkdown(value)
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const blocks: string[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let quote: string[] = [];

  const flushParagraph = () => {
    const text = paragraph.join(' ').replace(/\s+/g, ' ').trim();
    if (text) blocks.push(text);
    paragraph = [];
  };
  const flushList = () => {
    if (list.length) blocks.push(list.join('\n'));
    list = [];
  };
  const flushQuote = () => {
    if (quote.length) blocks.push(quote.join('\n'));
    quote = [];
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
    flushQuote();
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushAll();
      continue;
    }
    const isMedia = /^!\[[^\]]*\]\([^)]+\)$/.test(line)
      || /^\[(?:video|instagram|embed)\]\([^)]+\)/i.test(line);
    const isHeading = /^#{2,3}\s+/.test(line);
    const isList = /^-\s+/.test(line) || /^\d+\.\s+/.test(line);
    const isQuote = /^>\s+/.test(line);

    if (isMedia || isHeading) {
      flushAll();
      blocks.push(line);
      continue;
    }
    if (isList) {
      flushParagraph();
      flushQuote();
      list.push(line.replace(/^\d+\.\s+/, '- '));
      continue;
    }
    if (isQuote) {
      flushParagraph();
      flushList();
      quote.push(line);
      continue;
    }
    flushList();
    flushQuote();
    paragraph.push(line);
  }
  flushAll();
  return blocks.filter(Boolean);
}

type MarkdownVisualEditorHandle = {
  getMarkdown: () => string;
};

type MarkdownVisualEditorProps = {
  value: string;
  onChange: (value: string) => void;
  onUploadImage: (file: File) => Promise<string>;
  uploading: boolean;
  sourceGalleryImages?: string[];
};

type EditorGalleryImage = {
  url: string;
  alt: string;
  caption: string;
};

const MarkdownVisualEditor = forwardRef<MarkdownVisualEditorHandle, MarkdownVisualEditorProps>(({
  value,
  onChange,
  onUploadImage,
  uploading,
  sourceGalleryImages = [],
}, ref) => {
	  const imageInputRef = useRef<HTMLInputElement | null>(null);
	  const editMediaInputRef = useRef<HTMLInputElement | null>(null);
	  const galleryImageInputRef = useRef<HTMLInputElement | null>(null);
	  const toolbarSentinelRef = useRef<HTMLDivElement | null>(null);
	  const editorRef = useRef<HTMLDivElement | null>(null);
	  const savedRangeRef = useRef<Range | null>(null);
	  const lastEmittedValueRef = useRef(value);
	  const [toolbarSticky, setToolbarSticky] = useState(false);
  const [embedDialog, setEmbedDialog] = useState<{
    open: boolean;
    kind: 'image' | 'instagram' | 'video' | 'embed';
    url: string;
    caption: string;
    error: string;
    targetFigure: HTMLElement | null;
  }>({ open: false, kind: 'embed', url: '', caption: '', error: '', targetFigure: null });
  const [galleryDialog, setGalleryDialog] = useState<{
    open: boolean;
    images: EditorGalleryImage[];
    error: string;
    targetFigure: HTMLElement | null;
  }>({ open: false, images: [], error: '', targetFigure: null });
  const [galleryViewer, setGalleryViewer] = useState<{
    images: EditorGalleryImage[];
    activeIndex: number;
  } | null>(null);
  const activeGalleryImage = galleryViewer ? galleryViewer.images[galleryViewer.activeIndex] : null;
  const activeGalleryImageNumber = galleryViewer ? galleryViewer.activeIndex + 1 : 0;
  const galleryThumbnailIndexes = galleryViewer
    ? Array.from(new Set([
      0,
      galleryViewer.activeIndex - 2,
      galleryViewer.activeIndex - 1,
      galleryViewer.activeIndex,
      galleryViewer.activeIndex + 1,
      galleryViewer.activeIndex + 2,
      galleryViewer.images.length - 1,
    ])).filter((index) => index >= 0 && index < galleryViewer.images.length)
    : [];

	  useEffect(() => {
	    const editor = editorRef.current;
	    if (!editor) return;
	    if (document.activeElement === editor && value === lastEmittedValueRef.current) return;
	    editor.innerHTML = markdownToEditorHtml(value, sourceGalleryImages);
	    lastEmittedValueRef.current = value;
	  }, [sourceGalleryImages, value]);

	  useEffect(() => {
	    const sentinel = toolbarSentinelRef.current;
	    if (!sentinel) return;
	    const observer = new IntersectionObserver(
	      ([entry]) => setToolbarSticky(!entry.isIntersecting),
	      { threshold: 1 },
	    );
	    observer.observe(sentinel);
	    return () => observer.disconnect();
	  }, []);

  const goToGalleryViewerImage = useCallback((nextIndex: number) => {
    setGalleryViewer((current) => {
      if (!current?.images.length) return current;
      const count = current.images.length;
      return {
        ...current,
        activeIndex: ((nextIndex % count) + count) % count,
      };
    });
  }, []);

  useEffect(() => {
    if (!galleryViewer) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setGalleryViewer(null);
      if (event.key === 'ArrowLeft') goToGalleryViewerImage(galleryViewer.activeIndex - 1);
      if (event.key === 'ArrowRight') goToGalleryViewerImage(galleryViewer.activeIndex + 1);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [galleryViewer, goToGalleryViewerImage]);

  const saveSelection = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount) return;
    const anchor = selection.anchorNode;
    if (anchor && editor.contains(anchor)) {
      savedRangeRef.current = selection.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    const editor = editorRef.current;
    const range = savedRangeRef.current;
    editor?.focus();
    if (!range) return;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  const emitChange = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const nextValue = serializeEditorMarkdown(editor);
    lastEmittedValueRef.current = nextValue;
    onChange(nextValue);
  };

  useImperativeHandle(ref, () => ({
    getMarkdown: () => {
      const editor = editorRef.current;
      if (!editor) return value;
      const nextValue = serializeEditorMarkdown(editor);
      lastEmittedValueRef.current = nextValue;
      return nextValue;
    },
  }), [value]);

  const runCommand = (command: string, commandValue?: string) => {
    restoreSelection();
    document.execCommand(command, false, commandValue);
    emitChange();
    saveSelection();
  };

  const insertHtmlAtCursor = (html: string, options: { block?: boolean; placement?: 'cursor' | 'after-block' } = {}) => {
    restoreSelection();
    const editor = editorRef.current;
    if (!editor) return;
    let selection = window.getSelection();
    if (!selection?.rangeCount || !selection.anchorNode || !editor.contains(selection.anchorNode)) {
      editor.focus();
      selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      selection?.removeAllRanges();
      selection?.addRange(range);
    }

    const range = selection?.getRangeAt(0);
    if (!range) return;
    if (options.block && options.placement === 'after-block') {
      const anchorElement = range.startContainer instanceof HTMLElement
        ? range.startContainer
        : range.startContainer.parentElement;
      const blockElement = anchorElement?.closest('p,h1,h2,h3,h4,h5,h6,blockquote,li,figure');
      const targetBlock = blockElement?.closest('ul,ol') || blockElement;
      if (targetBlock && targetBlock !== editor && editor.contains(targetBlock) && targetBlock.parentNode) {
        range.deleteContents();
        const fragment = range.createContextualFragment(html);
        const lastNode = fragment.lastChild;
        targetBlock.parentNode.insertBefore(fragment, targetBlock.nextSibling);
        if (lastNode) {
          const nextRange = document.createRange();
          nextRange.setStartAfter(lastNode);
          nextRange.collapse(true);
          selection?.removeAllRanges();
          selection?.addRange(nextRange);
        }
        emitChange();
        saveSelection();
        return;
      }
    }
    range.deleteContents();
    const fragment = range.createContextualFragment(html);
    const lastNode = fragment.lastChild;
    range.insertNode(fragment);
    if (lastNode) {
      range.setStartAfter(lastNode);
      range.collapse(true);
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    emitChange();
    saveSelection();
  };

  const insertLink = () => {
    restoreSelection();
    const selection = window.getSelection();
    const selectedText = selection?.toString().trim();
    const href = window.prompt('Pega el enlace interno de AS Noticias');
    if (!href) return;
    if (selectedText) {
      runCommand('createLink', href.trim());
    } else {
      insertHtmlAtCursor(`<a href="${escapeEditorHtml(href.trim())}">${escapeEditorHtml(href.trim())}</a>&nbsp;`);
    }
  };

  const buildVideoFigureHtml = (url: string, caption = '') => {
    const embedUrl = getVideoEmbedUrl(url.trim());
    const cleanCaption = caption.trim();
    return `
      <figure data-vm-kind="video" data-url="${escapeEditorHtml(url.trim())}" data-caption="${escapeEditorHtml(cleanCaption)}" contenteditable="false">
        <button type="button" class="vm-media-remove" data-vm-remove-media="true" aria-label="Quitar medio">Quitar</button>
        <button type="button" class="vm-media-edit" data-vm-edit-video="true" aria-label="Editar vídeo">Editar</button>
        ${embedUrl ? `<iframe src="${escapeEditorHtml(embedUrl)}" title="Vídeo incorporado" loading="lazy" allowfullscreen></iframe>` : '<div class="vm-editor-video-placeholder">Vídeo</div>'}
        <figcaption>${escapeEditorHtml(cleanCaption || url.trim())}</figcaption>
      </figure>
    `;
  };

  const buildInstagramFigureHtml = (permalink: string, caption: string) => `
      <figure data-vm-kind="instagram" data-url="${escapeEditorHtml(permalink)}" data-caption="${escapeEditorHtml(caption)}" contenteditable="false">
        <button type="button" class="vm-media-remove" data-vm-remove-media="true" aria-label="Quitar medio">Quitar</button>
        <button type="button" class="vm-media-edit" data-vm-edit-instagram="true" aria-label="Editar Instagram">Editar</button>
        <div class="vm-editor-instagram-card">
          <span><i class="ri-instagram-line"></i> Instagram incorporado</span>
          <a href="${escapeEditorHtml(permalink)}" target="_blank" rel="noreferrer">${escapeEditorHtml(permalink)}</a>
        </div>
        <figcaption>${escapeEditorHtml(caption || 'Añade una leyenda clara para esta incorporación.')}</figcaption>
      </figure>
    `;

  const buildEmbedFigureHtml = (url: string, caption: string) => `
      <figure data-vm-kind="embed" data-url="${escapeEditorHtml(url)}" data-caption="${escapeEditorHtml(caption)}" contenteditable="false">
        <button type="button" class="vm-media-remove" data-vm-remove-media="true" aria-label="Quitar medio">Quitar</button>
        <button type="button" class="vm-media-edit" data-vm-edit-embed="true" aria-label="Editar incorporación">Editar</button>
        <div class="vm-editor-embed-card">
          <span><i class="ri-global-line"></i> Incorporación externa</span>
          <a href="${escapeEditorHtml(url)}" target="_blank" rel="noreferrer">${escapeEditorHtml(url)}</a>
        </div>
        <figcaption>${escapeEditorHtml(caption || 'Añade una leyenda clara para esta incorporación.')}</figcaption>
      </figure>
    `;

  const openEmbedDialog = (kind: 'image' | 'instagram' | 'video' | 'embed', targetFigure: HTMLElement | null = null) => {
    saveSelection();
    const currentImage = targetFigure?.querySelector<HTMLImageElement>('img');
    const currentUrl = targetFigure?.dataset.url || currentImage?.getAttribute('src') || currentImage?.src || '';
    const currentCaption = targetFigure?.dataset.caption || targetFigure?.querySelector('figcaption')?.textContent?.trim() || '';
    setEmbedDialog({
      open: true,
      kind,
      url: currentUrl,
      caption: currentCaption === 'Añade una leyenda clara para esta incorporación.' ? '' : currentCaption,
      error: '',
      targetFigure,
    });
  };

  const closeEmbedDialog = () => {
    setEmbedDialog({ open: false, kind: 'embed', url: '', caption: '', error: '', targetFigure: null });
  };

  const readGalleryImagesFromFigure = (targetFigure: HTMLElement): EditorGalleryImage[] => {
    try {
      const parsed = JSON.parse(targetFigure.dataset.images || '[]') as Array<{ url?: string; alt?: string; caption?: string }>;
      return parsed
        .map((image) => ({
          url: String(image.url || '').trim(),
          alt: String(image.alt || '').trim(),
          caption: String(image.caption || '').trim(),
        }))
        .filter((image) => image.url);
    } catch {
      return [];
    }
  };

  const openGalleryDialog = (targetFigure: HTMLElement) => {
    const images = readGalleryImagesFromFigure(targetFigure);
    setGalleryDialog({ open: true, images, error: '', targetFigure });
  };

  const openGalleryViewer = (targetFigure: HTMLElement, activeIndex: number) => {
    const images = readGalleryImagesFromFigure(targetFigure);
    if (!images.length) return;
    setGalleryViewer({
      images,
      activeIndex: Math.min(Math.max(activeIndex, 0), images.length - 1),
    });
  };

  const closeGalleryDialog = () => {
    setGalleryDialog({ open: false, images: [], error: '', targetFigure: null });
  };

  const saveGalleryDialog = () => {
    const images = galleryDialog.images
      .map((image) => ({
        url: image.url.trim(),
        alt: image.alt.trim(),
        caption: image.caption.trim(),
      }))
      .filter((image) => image.url);
    if (!images.length) {
      setGalleryDialog((current) => ({ ...current, error: 'La galería necesita al menos una imagen.' }));
      return;
    }
    const figure = galleryDialog.targetFigure;
    if (!figure) return;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = galleryEditorHtml(images);
    const nextFigure = wrapper.firstElementChild;
    if (nextFigure) {
      figure.replaceWith(nextFigure);
      emitChange();
    }
    closeGalleryDialog();
  };

  const saveEmbedDialog = () => {
    if (embedDialog.kind === 'image') {
      const figure = embedDialog.targetFigure;
      if (!figure) return;
      const imageUrl = embedDialog.url.trim();
      if (!imageUrl) {
        setEmbedDialog((current) => ({ ...current, error: 'La imagen necesita una URL o un archivo.' }));
        return;
      }
      const captionText = embedDialog.caption.trim();
      figure.dataset.url = imageUrl;
      figure.dataset.caption = captionText;
      const caption = figure.querySelector('figcaption');
      if (caption) caption.textContent = captionText || 'Imagen de la noticia';
      const image = figure.querySelector<HTMLImageElement>('img');
      if (image) {
        image.src = imageUrl;
        image.alt = captionText || image.alt || 'Imagen de la noticia';
      }
      emitChange();
      closeEmbedDialog();
      return;
    }

    const rawUrl = embedDialog.url.trim();
    const normalizedUrl = embedDialog.kind === 'instagram'
      ? getInstagramPermalink(rawUrl)
      : embedDialog.kind === 'video'
        ? rawUrl
        : getGenericEmbedUrl(rawUrl);
    const videoEmbedUrl = embedDialog.kind === 'video' ? getVideoEmbedUrl(rawUrl) : '';
    if (!normalizedUrl || (embedDialog.kind === 'video' && !videoEmbedUrl)) {
      const error = embedDialog.kind === 'instagram'
        ? 'Pega un enlace válido de publicación o reel de Instagram.'
        : embedDialog.kind === 'video'
          ? 'Pega un enlace válido de YouTube o Vimeo.'
          : 'Pega un enlace válido para incorporar o referenciar.';
      setEmbedDialog((current) => ({ ...current, error }));
      return;
    }

    const captionText = embedDialog.caption.trim();
    const figure = embedDialog.targetFigure;
    if (figure) {
      figure.dataset.url = normalizedUrl;
      figure.dataset.caption = captionText;
      const link = figure.querySelector<HTMLAnchorElement>('.vm-editor-instagram-card a, .vm-editor-embed-card a');
      if (link) {
        link.href = normalizedUrl;
        link.textContent = normalizedUrl;
      }
      const iframe = figure.querySelector<HTMLIFrameElement>('iframe');
      if (iframe && embedDialog.kind === 'video') iframe.src = videoEmbedUrl;
      const caption = figure.querySelector('figcaption');
      if (caption) caption.textContent = captionText || (embedDialog.kind === 'video' ? normalizedUrl : 'Añade una leyenda clara para esta incorporación.');
      emitChange();
      closeEmbedDialog();
      return;
    }

    const resolvedKind = embedDialog.kind === 'embed' && getInstagramPermalink(normalizedUrl) ? 'instagram' : embedDialog.kind;
    const html = resolvedKind === 'instagram'
      ? buildInstagramFigureHtml(normalizedUrl, captionText)
      : resolvedKind === 'video'
        ? buildVideoFigureHtml(normalizedUrl, captionText)
        : buildEmbedFigureHtml(normalizedUrl, captionText);

    insertHtmlAtCursor(`
      ${html}
      <p><br></p>
    `, { block: true, placement: 'cursor' });
    closeEmbedDialog();
  };

  const insertVideo = () => {
    openEmbedDialog('video');
  };

  const insertEmbed = () => {
    openEmbedDialog('embed');
  };

  const replaceDialogImage = async (file: File) => {
    try {
      setEmbedDialog((current) => ({ ...current, error: '' }));
      const url = await onUploadImage(file);
      const alt = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') || 'Imagen de la noticia';
      setEmbedDialog((current) => ({
        ...current,
        url,
        caption: current.caption || alt,
      }));
    } catch (error) {
      setEmbedDialog((current) => ({
        ...current,
        error: error instanceof Error ? error.message : 'No se pudo subir la imagen.',
      }));
    } finally {
      if (editMediaInputRef.current) editMediaInputRef.current.value = '';
    }
  };

  const addGalleryImage = async (file: File) => {
    try {
      setGalleryDialog((current) => ({ ...current, error: '' }));
      const url = await onUploadImage(file);
      const label = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') || 'Imagen de la galería';
      setGalleryDialog((current) => ({
        ...current,
        images: [...current.images, { url, alt: label, caption: label }],
      }));
    } catch (error) {
      setGalleryDialog((current) => ({
        ...current,
        error: error instanceof Error ? error.message : 'No se pudo subir la imagen.',
      }));
    } finally {
      if (galleryImageInputRef.current) galleryImageInputRef.current.value = '';
    }
  };

  const handleInlineImage = async (file: File) => {
    try {
      const url = await onUploadImage(file);
      const alt = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') || 'Imagen de la noticia';
      insertHtmlAtCursor(`
        <figure data-vm-kind="image" data-url="${escapeEditorHtml(url)}" data-caption="${escapeEditorHtml(alt)}" contenteditable="false">
          <button type="button" class="vm-media-remove" data-vm-remove-media="true" aria-label="Quitar medio">Quitar</button>
          <button type="button" class="vm-media-edit" data-vm-edit-image="true" aria-label="Editar imagen">Editar</button>
          <img src="${escapeEditorHtml(url)}" alt="${escapeEditorHtml(alt)}">
          <figcaption>${escapeEditorHtml(alt)}</figcaption>
        </figure>
        <p><br></p>
      `, { block: true, placement: 'cursor' });
    } finally {
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleEditorClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const removeButton = target.closest('[data-vm-remove-media]');
    if (removeButton) {
      event.preventDefault();
      removeButton.closest('figure')?.remove();
      emitChange();
      return;
    }
    const editButton = target.closest('[data-vm-edit-image], [data-vm-edit-instagram], [data-vm-edit-video], [data-vm-edit-embed], [data-vm-edit-gallery]');
    if (editButton) {
      event.preventDefault();
      const figure = editButton.closest('figure') as HTMLElement | null;
      if (!figure) return;
      if (figure.dataset.vmKind === 'gallery') {
        openGalleryDialog(figure);
        return;
      }
      const kind = figure.dataset.vmKind === 'image' || figure.dataset.vmKind === 'instagram' || figure.dataset.vmKind === 'video' ? figure.dataset.vmKind : 'embed';
      openEmbedDialog(kind, figure);
      return;
    }
    const galleryOpenButton = target.closest('[data-vm-open-gallery]') as HTMLElement | null;
    if (galleryOpenButton) {
      event.preventDefault();
      const figure = galleryOpenButton.closest('figure') as HTMLElement | null;
      if (!figure) return;
      openGalleryViewer(figure, Number(galleryOpenButton.dataset.vmOpenGallery || 0));
      return;
    }
    saveSelection();
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    saveSelection();

    const imageFile = Array.from(event.clipboardData.files).find((file) => file.type.startsWith('image/'));
    if (imageFile) {
      void handleInlineImage(imageFile);
      return;
    }

    const text = event.clipboardData.getData('text/plain');
    if (!text.trim()) return;
    const html = markdownToEditorHtml(text);
    insertHtmlAtCursor(html);
  };

  return (
	    <>
	    <div className="overflow-visible rounded-lg border border-background-200 bg-white">
	      <div ref={toolbarSentinelRef} className="h-px" aria-hidden="true" />
	      <div className={`sticky top-0 z-30 flex flex-wrap items-center gap-1 border-b border-background-200 bg-white/95 px-3 py-2 backdrop-blur transition-[border-radius] ${toolbarSticky ? 'rounded-b-lg max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:rounded-none max-md:border-x-0 max-md:px-4' : 'rounded-lg'}`}>
        <EditorIconButton label="Texto" icon="ri-text" onClick={() => runCommand('formatBlock', 'p')} />
        <EditorIconButton label="Intertítulo" icon="ri-heading" onClick={() => runCommand('formatBlock', 'h2')} />
        <EditorIconButton label="Subtítulo interno" icon="ri-h-3" onClick={() => runCommand('formatBlock', 'h3')} />
        <EditorIconButton label="Negrita" icon="ri-bold" onClick={() => runCommand('bold')} />
        <EditorIconButton label="Cursiva" icon="ri-italic" onClick={() => runCommand('italic')} />
        <EditorIconButton label="Cita" icon="ri-double-quotes-l" onClick={() => runCommand('formatBlock', 'blockquote')} />
        <EditorIconButton label="Lista" icon="ri-list-unordered" onClick={() => runCommand('insertUnorderedList')} />
        <EditorIconButton label="Enlace interno" icon="ri-link" onClick={insertLink} />
        <EditorIconButton label="Imagen en el texto" icon="ri-image-add-line" onClick={() => { saveSelection(); imageInputRef.current?.click(); }} />
        <EditorIconButton label="Vídeo incorporado" icon="ri-video-add-line" onClick={insertVideo} />
        <EditorIconButton label="Incorporar" icon="ri-code-box-line" onClick={insertEmbed} />
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/avif"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleInlineImage(file);
          }}
        />
        {uploading && <span className="ml-auto rounded-full bg-accent-100 px-3 py-1 text-xs font-bold text-accent-700">Subiendo medio...</span>}
      </div>
      <style>{`
        .vm-article-editor:empty:before { content: attr(data-placeholder); color: #9b958c; }
        .vm-article-editor p, .vm-article-editor div { margin: 0 0 .85rem; font-family: Georgia, serif; font-size: 1.08rem; line-height: 1.72; color: #2f2b25; }
        .vm-article-editor h2 { margin: 1.45rem 0 .65rem; font-family: Georgia, serif; font-size: 1.85rem; line-height: 1.18; font-weight: 700; color: #14110e; }
        .vm-article-editor h3 { margin: 1.15rem 0 .55rem; font-family: Georgia, serif; font-size: 1.35rem; line-height: 1.25; font-weight: 700; color: #14110e; }
        .vm-article-editor blockquote { margin: 1.25rem 0; border-left: 4px solid #087ea4; padding-left: 1rem; font-family: Georgia, serif; font-size: 1.28rem; line-height: 1.62; color: #39342d; }
        .vm-article-editor ul, .vm-article-editor ol { margin: 0 0 .9rem 1.4rem; padding: 0; font-size: 1.05rem; line-height: 1.7; color: #2f2b25; }
        .vm-article-editor li { margin: .25rem 0; }
        .vm-article-editor a { color: #9f6d23; font-weight: 700; text-decoration: underline; text-underline-offset: 4px; }
        .vm-article-editor mark { background: #f5dfb3; color: #14110e; padding: 0 .16rem; }
        .vm-article-editor figure { position: relative; margin: 1.25rem 0; overflow: hidden; border: 1px solid #e6e0d7; border-radius: .5rem; background: #f6f2eb; }
        .vm-article-editor figure img { display: block; width: 100%; height: auto; max-height: 560px; object-fit: contain; background: #f6f2eb; }
        .vm-article-editor figure iframe { display: block; width: 100%; aspect-ratio: 16 / 9; border: 0; background: #111; }
        .vm-article-editor figcaption { padding: .8rem 1rem; color: #6e675e; font-size: .82rem; line-height: 1.45; background: #fff; }
        .vm-article-editor .vm-media-remove { position: absolute; right: .75rem; top: .75rem; z-index: 2; border: 0; border-radius: .375rem; background: rgba(255,255,255,.94); color: #b42318; cursor: pointer; font-size: .72rem; font-weight: 600; padding: .42rem .62rem; box-shadow: 0 8px 24px rgba(0,0,0,.14); }
        .vm-article-editor .vm-media-edit { position: absolute; right: 4.85rem; top: .75rem; z-index: 2; border: 0; border-radius: .375rem; background: rgba(255,255,255,.94); color: #087ea4; cursor: pointer; font-size: .72rem; font-weight: 600; padding: .42rem .62rem; box-shadow: 0 8px 24px rgba(0,0,0,.14); }
        .vm-article-editor .vm-media-remove:hover { background: #fff1f0; }
        .vm-editor-video-placeholder { display: flex; min-height: 260px; align-items: center; justify-content: center; background: #111; color: #fff; font-weight: 700; }
        .vm-editor-instagram-card, .vm-editor-embed-card { display: grid; gap: .7rem; min-height: 150px; place-items: center; padding: 1.5rem 1rem; background: linear-gradient(135deg, #fff 0%, #f5fbfd 100%); color: #14110e; text-align: center; }
        .vm-editor-instagram-card span, .vm-editor-embed-card span { display: inline-flex; align-items: center; gap: .5rem; color: #087ea4; font-weight: 800; }
        .vm-editor-instagram-card a, .vm-editor-embed-card a { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #2f2b25; font-size: .9rem; }
        .vm-article-editor figure[data-vm-kind="gallery"] { margin-top: 0; }
        .vm-article-editor figure[data-vm-kind="gallery"] figcaption { margin: 0; }
        .vm-article-editor .vm-editor-gallery-head { display: flex; align-items: flex-end; justify-content: flex-start; gap: 1rem; margin: 0; padding: 1.1rem 9rem .9rem 1.5rem; background: #fff; font-family: var(--font-body); }
        .vm-article-editor .vm-editor-gallery-head strong { font-family: var(--font-heading); font-size: 1.35rem; line-height: 1.15; color: #14110e; }
        .vm-article-editor .vm-editor-gallery-head span { display: none !important; }
        .vm-article-editor .vm-editor-gallery { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0; overflow: hidden; border-radius: .8rem; background: #eee8df; margin: 1.35rem 1.5rem; font-family: var(--font-body); }
        .vm-article-editor .vm-editor-gallery-item { position: relative; display: block; height: clamp(150px, 22vw, 220px); margin: 0; overflow: hidden; border: 0; background: #e6e0d7; padding: 0; cursor: pointer; text-align: left; }
        .vm-article-editor .vm-editor-gallery .vm-editor-gallery-item img { position: absolute !important; inset: 0 !important; display: block !important; width: 100% !important; height: 100% !important; min-width: 100% !important; min-height: 100% !important; max-height: none !important; object-fit: cover !important; border-radius: 0; transition: transform .45s ease; }
        .vm-article-editor .vm-editor-gallery-item:hover img { transform: scale(1.035); }
        .vm-article-editor .vm-editor-gallery-more { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(20, 17, 14, .55); color: #fff; font-family: var(--font-heading); font-size: 1.75rem; font-weight: 700; }
      `}</style>
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-placeholder="Escribe la noticia aquí..."
        onInput={emitChange}
        onBlur={() => { emitChange(); saveSelection(); }}
        onKeyUp={saveSelection}
        onMouseUp={saveSelection}
        onClick={handleEditorClick}
        onFocus={saveSelection}
        onPaste={handlePaste}
        className="vm-article-editor min-h-[720px] rounded-b-lg bg-white px-5 pb-5 pt-0 outline-none md:px-7"
      />
    </div>
	    {galleryDialog.open && (
	      <div className="fixed inset-0 z-[2147483647] flex items-center justify-center bg-foreground-950/55 px-4 py-6 backdrop-blur-sm">
	        <section className="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-xl border border-background-200 bg-background-50 shadow-2xl">
          <div className="flex items-start justify-between gap-4 border-b border-background-200 p-5">
            <div>
              <p className="text-xs font-semibold text-accent-700">Galería</p>
              <h3 className="mt-1 text-xl font-semibold text-foreground-950">Editar galería</h3>
            </div>
            <button
              type="button"
              onClick={closeGalleryDialog}
              className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-500 hover:bg-background-100 hover:text-foreground-950"
              aria-label="Cerrar"
            >
              <i className="ri-close-line text-lg" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-foreground-600">{galleryDialog.images.length} imagen{galleryDialog.images.length === 1 ? '' : 'es'}</p>
              <button
                type="button"
                onClick={() => galleryImageInputRef.current?.click()}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-background-200 px-3 text-sm font-semibold text-foreground-700 hover:border-accent-300 hover:text-accent-700"
              >
                <i className="ri-image-add-line" />
                Añadir imagen
              </button>
              <input
                ref={galleryImageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/avif"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void addGalleryImage(file);
                }}
              />
            </div>

            <div className="space-y-4">
              {galleryDialog.images.map((image, index) => (
                <div key={`${image.url}-${index}`} className="grid items-stretch gap-3 rounded-lg border border-background-200 bg-white p-3 md:grid-cols-[160px_minmax(0,1fr)]">
                  <div className="relative min-h-[132px] overflow-hidden rounded-md bg-background-100">
                    <img src={image.url} alt="" className="absolute inset-0 h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setGalleryDialog((current) => ({ ...current, images: current.images.filter((_, itemIndex) => itemIndex !== index) }))}
                      className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-md bg-white/95 text-red-600 shadow-md hover:bg-red-50"
                      aria-label="Quitar imagen de la galería"
                      title="Quitar imagen"
                    >
                      <i className="ri-delete-bin-line" />
                    </button>
                  </div>
                  <div className="space-y-2">
                    <label className="block">
                      <span className="mb-1 block text-xs font-semibold text-foreground-600">Alt SEO</span>
                      <input
                        value={image.alt}
                        onChange={(event) => setGalleryDialog((current) => ({
                          ...current,
                          images: current.images.map((item, itemIndex) => itemIndex === index ? { ...item, alt: event.target.value } : item),
                        }))}
                        className="h-10 w-full rounded-md border border-background-200 px-3 text-sm outline-none focus:border-accent-500"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-semibold text-foreground-600">Legenda</span>
                      <input
                        value={image.caption}
                        onChange={(event) => setGalleryDialog((current) => ({
                          ...current,
                          images: current.images.map((item, itemIndex) => itemIndex === index ? { ...item, caption: event.target.value } : item),
                        }))}
                        className="h-10 w-full rounded-md border border-background-200 px-3 text-sm outline-none focus:border-accent-500"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
            {galleryDialog.error && (
              <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{galleryDialog.error}</p>
            )}
          </div>

          <div className="flex justify-end gap-3 border-t border-background-200 p-5">
            <button
              type="button"
              onClick={closeGalleryDialog}
              className="rounded-md border border-background-200 px-4 py-2 text-sm font-medium text-foreground-700 hover:border-foreground-400"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={saveGalleryDialog}
              className="rounded-md bg-foreground-950 px-4 py-2 text-sm font-semibold text-white hover:bg-foreground-800"
            >
              Guardar
            </button>
          </div>
	        </section>
	      </div>
	    )}
	    {galleryViewer && activeGalleryImage && createPortal(
	      <div
	        className="fixed inset-0 z-[2147483647] flex items-center justify-center px-4 py-6"
	        style={{ backgroundColor: 'rgba(3, 7, 18, 0.88)' }}
	        role="dialog"
	        aria-modal="true"
	        aria-label="Galería de fotos"
	        onClick={() => setGalleryViewer(null)}
	      >
	        <div className="absolute left-4 top-4 z-20 rounded-full bg-black/45 px-4 py-2 text-sm font-semibold text-white backdrop-blur">
	          {activeGalleryImageNumber} de {galleryViewer.images.length}
	        </div>
	        <button
	          type="button"
	          onClick={() => setGalleryViewer(null)}
	          className="absolute right-4 top-4 z-20 flex h-12 w-12 items-center justify-center rounded-full bg-black/45 text-2xl text-white backdrop-blur transition hover:bg-black/65"
	          aria-label="Cerrar galería"
	        >
	          <i className="ri-close-line" aria-hidden="true" />
	        </button>
	        {galleryViewer.images.length > 1 && (
	          <>
	            <button
	              type="button"
	              onClick={(event) => {
	                event.stopPropagation();
	                goToGalleryViewerImage(galleryViewer.activeIndex - 1);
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
	                goToGalleryViewerImage(galleryViewer.activeIndex + 1);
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
	            src={activeGalleryImage.url}
	            alt={activeGalleryImage.alt || activeGalleryImage.caption || 'Foto de la galería'}
	            className="max-h-[78vh] w-auto max-w-full rounded-lg object-contain shadow-[0_30px_90px_rgba(0,0,0,0.55)]"
	            loading="eager"
	          />
	          <figcaption className="rounded-full bg-black/35 px-4 py-2 text-center text-sm text-white/80 backdrop-blur">
	            <span className="font-semibold text-white">{activeGalleryImageNumber} de {galleryViewer.images.length}</span>
	            {activeGalleryImage.caption && <span className="mx-2 text-white/35">·</span>}
	            {activeGalleryImage.caption || ''}
	          </figcaption>
	          {galleryViewer.images.length > 1 && (
	            <div className="flex max-w-full gap-2 overflow-x-auto rounded-full bg-black/25 p-2 backdrop-blur">
	              {galleryThumbnailIndexes.map((index) => {
	                const image = galleryViewer.images[index];
	                const isActive = index === galleryViewer.activeIndex;
	                return (
	                  <button
	                    key={`${image.url}-editor-thumb-${index}`}
	                    type="button"
	                    onClick={() => setGalleryViewer((current) => current ? { ...current, activeIndex: index } : current)}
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
	          )}
	        </figure>
	      </div>,
	      document.body,
	    )}
	    {embedDialog.open && (
      <div className="fixed inset-0 z-[2147483647] flex items-center justify-center bg-foreground-950/55 px-4 py-6 backdrop-blur-sm">
        <section className="w-full max-w-lg rounded-xl border border-background-200 bg-background-50 p-5 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-accent-700">
                {embedDialog.kind === 'image' ? 'Imagen' : embedDialog.kind === 'instagram' ? 'Instagram' : embedDialog.kind === 'video' ? 'Vídeo' : 'Incorporación'}
              </p>
              <h3 className="mt-1 text-xl font-semibold text-foreground-950">
                {embedDialog.kind === 'image' ? 'Editar imagen' : embedDialog.kind === 'video' ? 'Editar vídeo' : embedDialog.targetFigure ? 'Editar incorporación' : 'Añadir incorporación'}
              </h3>
            </div>
            <button
              type="button"
              onClick={closeEmbedDialog}
              className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-500 hover:bg-background-100 hover:text-foreground-950"
              aria-label="Cerrar"
            >
              <i className="ri-close-line text-lg" />
            </button>
          </div>
          <div className="mt-5 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-foreground-600">
                {embedDialog.kind === 'image' ? 'URL de la imagen' : embedDialog.kind === 'instagram' ? 'Enlace de Instagram' : embedDialog.kind === 'video' ? 'Enlace de YouTube o Vimeo' : 'Enlace externo'}
              </span>
              <input
                value={embedDialog.url}
                onChange={(event) => setEmbedDialog((current) => ({ ...current, url: event.target.value, error: '' }))}
                placeholder={embedDialog.kind === 'image' ? 'https://.../imagen.webp' : embedDialog.kind === 'instagram' ? 'https://www.instagram.com/p/...' : embedDialog.kind === 'video' ? 'https://www.youtube.com/watch?v=...' : 'https://...'}
                className="h-11 w-full rounded-lg border border-background-200 bg-white px-3 text-sm outline-none transition focus:border-accent-500"
                autoFocus
              />
            </label>
            {embedDialog.kind === 'image' && (
              <div>
                <button
                  type="button"
                  onClick={() => editMediaInputRef.current?.click()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-background-200 px-3 text-sm font-semibold text-foreground-700 hover:border-accent-300 hover:text-accent-700"
                >
                  <i className="ri-upload-cloud-2-line" />
                  Cambiar archivo
                </button>
                <input
                  ref={editMediaInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/avif"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void replaceDialogImage(file);
                  }}
                />
              </div>
            )}
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-foreground-600">
                {embedDialog.kind === 'image' ? 'Leyenda de la imagen' : embedDialog.kind === 'video' ? 'Leyenda del vídeo' : 'Leyenda de la incorporación'}
              </span>
              <textarea
                value={embedDialog.caption}
                onChange={(event) => setEmbedDialog((current) => ({ ...current, caption: event.target.value }))}
                rows={4}
                placeholder={embedDialog.kind === 'image' ? 'Describe la imagen con una leyenda clara.' : embedDialog.kind === 'video' ? 'Contexto breve sobre lo que muestra el vídeo.' : 'Contexto breve sobre lo que muestra la publicación incorporada.'}
                className="min-h-[104px] w-full resize-y rounded-lg border border-background-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-accent-500"
              />
            </label>
            {embedDialog.error && (
              <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{embedDialog.error}</p>
            )}
          </div>
          <div className="mt-5 flex justify-end gap-3">
            <button
              type="button"
              onClick={closeEmbedDialog}
              className="rounded-md border border-background-200 px-4 py-2 text-sm font-medium text-foreground-700 hover:border-foreground-400"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={saveEmbedDialog}
              className="rounded-md bg-foreground-950 px-4 py-2 text-sm font-semibold text-white hover:bg-foreground-800"
            >
              Guardar
            </button>
          </div>
        </section>
      </div>
    )}
    </>
  );
});

MarkdownVisualEditor.displayName = 'MarkdownVisualEditor';

function postToForm(post: DatabasePost): FormState {
  const content = Array.isArray(post.content) ? normalizeEditorMarkdown(post.content.map(contentBlockToMarkdown).join('\n\n')) : '';
  const meta = post.editorial_meta && typeof post.editorial_meta === 'object' ? post.editorial_meta as Record<string, unknown> : {};
  const territory = String(meta.territory || '').trim();
  const tagTerritory = (post.tags || []).find((tag) => territoryOptions.includes(tag));
  const references = extractEditableReferences(meta);
  return {
    id: post.id,
    slug: post.slug,
    title: post.title,
    subtitle: post.subtitle || '',
    summary: post.summary,
	    contentText: content,
	    sourceGalleryTitle: String(meta.sourceGalleryTitle || '').trim(),
	    sourceGalleryImages: Array.isArray(meta.sourceGalleryImages) ? meta.sourceGalleryImages.map(String).filter(Boolean) : [],
	    category: post.category as PostCategory,
    territory: territoryOptions.includes(territory) ? territory : tagTerritory || 'Interés general',
    tagsText: (post.tags || []).join(', '),
    imageUrl: post.image_url,
    imageAlt: post.image_alt || '',
    imageCaption: post.image_caption || '',
    references,
    authorName: displayPostAuthor(post),
    authorId: post.author_id || '',
    status: post.status,
    isBreaking: post.is_breaking,
    isFeatured: post.is_featured,
    publishedAt: toInputDate(post.published_at),
    sourceKind: post.source_kind,
  };
}

export default function EditorialPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { postId } = useParams<{ postId?: string }>();
  const { newsItems } = useNewsItems();
  const [sessionChecked, setSessionChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<EditorialProfile | null>(null);
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpAutoSent, setOtpAutoSent] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [posts, setPosts] = useState<DatabasePost[]>([]);
  const [postsTotal, setPostsTotal] = useState(0);
  const [postListPage, setPostListPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [postProcessingIds, setPostProcessingIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [postsLoadError, setPostsLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [toast, setToast] = useState<EditorialToast | null>(null);
  const [copyLinkPost, setCopyLinkPost] = useState<DatabasePost | null>(null);
  const [copyLinkShortUrl, setCopyLinkShortUrl] = useState('');
  const [copyLinkShortLoading, setCopyLinkShortLoading] = useState(false);
  const [socialMediaPost, setSocialMediaPost] = useState<DatabasePost | null>(null);
  const [socialPublicationRows, setSocialPublicationRows] = useState<SocialPublicationStatus[]>([]);
  const [socialMediaReel, setSocialMediaReel] = useState<EditorialSuggestion | null>(null);
  const [reelPreview, setReelPreview] = useState<{ url: string; title: string } | null>(null);
  const [reelPublishingPlatforms, setReelPublishingPlatforms] = useState<ReelSocialPlatform[]>([]);
  const [selectedReelSocialPlatforms, setSelectedReelSocialPlatforms] = useState<ReelSocialPlatform[]>([]);
  const [reelSocialCaption, setReelSocialCaption] = useState('');
  const [reelActionMenuId, setReelActionMenuId] = useState<string | null>(null);
  const [reelDeletingIds, setReelDeletingIds] = useState<string[]>([]);
  const [reelSocialPublishMenuOpen, setReelSocialPublishMenuOpen] = useState(false);
  const [socialStatusLoading, setSocialStatusLoading] = useState(false);
  const [socialPublishingPlatforms, setSocialPublishingPlatforms] = useState<SocialPublishPlatform[]>([]);
  const [selectedSocialPlatforms, setSelectedSocialPlatforms] = useState<SocialPublishPlatform[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [confirmCurrentPassword, setConfirmCurrentPassword] = useState('');
  const [showConfirmCurrentPassword, setShowConfirmCurrentPassword] = useState(false);
  const [confirmActionLoading, setConfirmActionLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PostStatus>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('published_at');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [postTableColumnWidths, setPostTableColumnWidths] = useState<Record<PostTableColumnKey, number>>(publisherPostTableColumnWidths);
  const [mobilePostTableColumnWidths, setMobilePostTableColumnWidths] = useState<Record<PostTableColumnKey, number>>(mobilePublisherPostTableColumnWidths);
  const [isMobileViewport, setIsMobileViewport] = useState(() => (
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  ));
  const [editing, setEditing] = useState<FormState | null>(null);
  const editingRef = useRef<FormState | null>(null);
  const formHydrationKeyRef = useRef('');
  const contentEditorRef = useRef<MarkdownVisualEditorHandle | null>(null);
  const accountMainRef = useRef<HTMLElement | null>(null);
  const accountHeaderRef = useRef<HTMLElement | null>(null);
  const postTableRef = useRef<HTMLTableElement | null>(null);
  const radarFilterRef = useRef<HTMLDivElement | null>(null);
  const postTableResizeRef = useRef<PostTableColumnResizeState | null>(null);
  const [formSocialPublish, setFormSocialPublish] = useState<FormSocialPublishState>(defaultFormSocialPublish);
  const [lastSavedPost, setLastSavedPost] = useState<DatabasePost | null>(null);
  const [postMetrics, setPostMetrics] = useState<Record<string, EditorialPostMetrics>>({});
  const [overview, setOverview] = useState<EditorialOverview | null>(null);
  const [dailyViews, setDailyViews] = useState<DailyViewPoint[]>([]);
  const [adClickSources, setAdClickSources] = useState<AdClickSource[]>([]);
  const [accountTypes, setAccountTypes] = useState<AccountTypeMetric[]>([]);
  const [analyticsTopPosts, setAnalyticsTopPosts] = useState<AnalyticsTopPost[]>([]);
  const [categoryPerformanceMetrics, setCategoryPerformanceMetrics] = useState<CategoryPerformanceMetric[]>([]);
  const [statusBreakdownMetrics, setStatusBreakdownMetrics] = useState<StatusBreakdownMetric[]>([]);
  const [editorialSuggestions, setEditorialSuggestions] = useState<EditorialSuggestion[]>([]);
  const [publicNewsSuggestions, setPublicNewsSuggestions] = useState<PublicNewsSuggestion[]>([]);
  const [expandedPublicSuggestionIds, setExpandedPublicSuggestionIds] = useState<string[]>([]);
  const [publicSuggestionActionIds, setPublicSuggestionActionIds] = useState<string[]>([]);
  const [publicSuggestionStatusFilter, setPublicSuggestionStatusFilter] = useState<PublicSuggestionStatusFilter>('active');
  const [radarQuery, setRadarQuery] = useState('');
  const [radarHistoricalSearchQuery, setRadarHistoricalSearchQuery] = useState('');
  const [radarFilterOpen, setRadarFilterOpen] = useState(false);
  const [radarTerritoryFilter, setRadarTerritoryFilter] = useState('all');
  const [radarCategoryFilter, setRadarCategoryFilter] = useState('all');
  const [radarGenerationFilter, setRadarGenerationFilter] = useState<RadarGenerationFilter>('active');
  const [radarDateFilter, setRadarDateFilter] = useState(() => getMadridDateKey());
  const [radarFavoritesOnly, setRadarFavoritesOnly] = useState(false);
  const [radarPanelTab, setRadarPanelTab] = useState<StudioPanelTab>(getStudioPanelTabFromUrl(location.pathname, location.search) || 'suggestions');
  const [studioPublicationSettings, setStudioPublicationSettings] = useState<StudioPublicationSettings>(defaultStudioPublicationSettings);
  const [studioPublishMenuOpen, setStudioPublishMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileMenuPosition, setProfileMenuPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const [studioScheduleDialog, setStudioScheduleDialog] = useState<StudioScheduleDialogState | null>(null);
  const [studioScheduleDraftAt, setStudioScheduleDraftAt] = useState(() => normalizeFutureStudioScheduledAt(defaultStudioPublicationSettings.scheduledAt));
  const [studioScheduleVisibleMonth, setStudioScheduleVisibleMonth] = useState(() => {
    const parts = getStudioScheduleParts(defaultStudioPublicationSettings.scheduledAt);
    return { year: parts.year, month: parts.month };
  });
  const [studioSchedulePickerView, setStudioSchedulePickerView] = useState<StudioSchedulePickerView>('days');
  const [mobilePostFormTab, setMobilePostFormTab] = useState<'content' | 'settings'>('content');
  const [mobileTeamTab, setMobileTeamTab] = useState<'members' | 'invite'>('members');
  const [manualSuggestionSaving, setManualSuggestionSaving] = useState(false);
  const [manualSuggestionRemovingUrls, setManualSuggestionRemovingUrls] = useState<string[]>([]);
  const [manualSuggestionPendingUploads, setManualSuggestionPendingUploads] = useState<ManualSuggestionPendingUpload[]>([]);
  const [manualSuggestionForm, setManualSuggestionForm] = useState<ManualSuggestionFormState>(emptyManualSuggestionForm);
  const [pushPermission, setPushPermission] = useState<string>(() => (
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  ));
  const [pushSaving, setPushSaving] = useState(false);
  const [notificationPreferences, setNotificationPreferences] = useState<NotificationPreferences>(defaultNotificationPreferences);
  const [notificationSavingKey, setNotificationSavingKey] = useState<keyof NotificationPreferences | null>(null);
  const [generatingSuggestionIds, setGeneratingSuggestionIds] = useState<string[]>([]);
  const [favoritingSuggestionId, setFavoritingSuggestionId] = useState<string | null>(null);
  const [rejectingSuggestionId, setRejectingSuggestionId] = useState<string | null>(null);
  const [accountInteractions, setAccountInteractions] = useState<AccountInteraction[]>([]);
  const [overviewDays, setOverviewDays] = useState(30);
  const [activeTab, setActiveTab] = useState<EditorialTab>(getAccountTabFromUrl(location.pathname, location.search) || 'posts');
  const [teamMembers, setTeamMembers] = useState<EditorialProfile[]>([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamLoaded, setTeamLoaded] = useState(false);
  const [teamLoadError, setTeamLoadError] = useState('');
  const [inviteCategoryOptions, setInviteCategoryOptions] = useState<string[]>(defaultInviteAllowedCategories);
  const [inviteCategoriesTouched, setInviteCategoriesTouched] = useState(false);
  const [inviteForm, setInviteForm] = useState<InviteFormState>({ name: '', email: '', role: 'creative_partner', allowedCategories: defaultInviteAllowedCategories, requiresApproval: true, canPublishDirect: false });
  const [inviteLoading, setInviteLoading] = useState(false);
  const [teamActionId, setTeamActionId] = useState<string | null>(null);
  const [profileDraft, setProfileDraft] = useState<EditorialProfileDraft>(profileToDraft(null));
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileUploading, setProfileUploading] = useState(false);
  const [profileEditing, setProfileEditing] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ password: '', confirm: '' });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [showPasswordFields, setShowPasswordFields] = useState({ password: false, confirm: false });
  const [securityCode, setSecurityCode] = useState('');
  const [securityOtpSent, setSecurityOtpSent] = useState(false);
  const [securityOtpLoading, setSecurityOtpLoading] = useState(false);
  const [securityOtpCooldown, setSecurityOtpCooldown] = useState(0);
  const profileRef = useRef<EditorialProfile | null>(null);
  const postsRef = useRef<DatabasePost[]>([]);
  const profileAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const manualSuggestionFileRef = useRef<HTMLInputElement | null>(null);
  const postTableScrollRef = useRef<HTMLDivElement | null>(null);
  const manualSuggestionListRef = useRef<HTMLDivElement | null>(null);
  const manualSuggestionEndRef = useRef<HTMLDivElement | null>(null);
  const manualSuggestionComposerRef = useRef<HTMLElement | null>(null);
  const manualSuggestionTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const manualSuggestionPollsRef = useRef<Record<string, number>>({});
  const studioPublishMenuRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const initialAccountUrlRef = useRef({ pathname: location.pathname, search: location.search });

  useSEO({
    title: 'Mi cuenta',
    description: 'Área de conta AS Noticias.',
    keywords: 'AS Noticias, conta, perfil, AS Noticias',
    canonicalUrl: `${BRAND.portalUrl}/conta`,
    ogType: 'website',
  });

  const isCreatingPost = location.pathname === '/conta/novo' || location.pathname === '/editorial/novo';
  const isFormRoute = isCreatingPost || Boolean(postId);
  const isAdmin = profile?.role === 'admin';
  const isReader = profile?.role === 'reader';
  const hasEditorialAccess = Boolean(profile && profile.role !== 'reader');
  const canPublish = Boolean(profile && (isAdmin || (profile.can_publish_direct === true && profile.requires_approval === false)));
  const visiblePostTableColumns = useMemo(() => (isAdmin ? postTableColumnsWithMetrics : postTableColumnsWithoutMetrics), [isAdmin]);
  const activePostTableColumnWidths = isMobileViewport
    ? mobilePostTableColumnWidths
    : postTableColumnWidths;
  const isPartner = profile?.role === 'partner';
  const pendingReviewPosts = posts.filter((post) => post.status === 'pending_review');

  useEffect(() => {
    editingRef.current = editing;
  }, [editing]);

  useEffect(() => {
    setPostTableColumnWidths(isAdmin ? publisherPostTableColumnWidths : standardPostTableColumnWidths);
    setMobilePostTableColumnWidths(isAdmin ? mobilePublisherPostTableColumnWidths : mobileStandardPostTableColumnWidths);
  }, [isAdmin]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(max-width: 767px)');
    const updateViewport = () => setIsMobileViewport(mediaQuery.matches);
    updateViewport();
    mediaQuery.addEventListener('change', updateViewport);
    return () => mediaQuery.removeEventListener('change', updateViewport);
  }, []);

  useEffect(() => {
    setPostListPage(1);
  }, [activeTab, query, statusFilter]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(postsTotal / EDITORIAL_POSTS_PAGE_SIZE));
    if (postListPage > totalPages) setPostListPage(totalPages);
  }, [postListPage, postsTotal]);

  useEffect(() => {
    const normalizedQuery = radarQuery.trim();
    if (normalizedQuery.length < 2) {
      setRadarHistoricalSearchQuery('');
      return;
    }
    const timeout = window.setTimeout(() => {
      setRadarHistoricalSearchQuery(normalizedQuery);
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [radarQuery]);

  const filteredPosts = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const visible = posts.filter((post) => {
      const matchStatus = statusFilter === 'all' || post.status === statusFilter;
      const matchQuery = !normalized || `${post.title} ${post.summary} ${post.category}`.toLowerCase().includes(normalized);
      return matchStatus && matchQuery;
    });

    return visible.sort((a, b) => {
      const direction = sortDirection === 'asc' ? 1 : -1;
      if (sortKey === 'published_at') {
        const aTime = a.published_at ? new Date(a.published_at).getTime() : 0;
        const bTime = b.published_at ? new Date(b.published_at).getTime() : 0;
        return (aTime - bTime) * direction;
      }
      if (sortKey === 'views') {
        const aViews = postMetrics[a.slug]?.views || 0;
        const bViews = postMetrics[b.slug]?.views || 0;
        return (aViews - bViews) * direction;
      }
      const aValue = sortKey === 'category' ? categoryLabels[a.category] : String(a[sortKey] || '');
      const bValue = sortKey === 'category' ? categoryLabels[b.category] : String(b[sortKey] || '');
      return aValue.localeCompare(bValue, 'es-ES', { sensitivity: 'base' }) * direction;
    });
  }, [postMetrics, posts, query, sortDirection, sortKey, statusFilter]);

  const radarSourceSuggestions = useMemo(() => (
    editorialSuggestions.filter((item) => !isManualEditorialSuggestion(item) && !isEmailAlertEditorialSuggestion(item))
  ), [editorialSuggestions]);

  const radarTerritoryOptions = useMemo(() => (
    Array.from(new Set(radarSourceSuggestions.map((item) => item.territory).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'es-ES'))
  ), [radarSourceSuggestions]);

  const radarCategoryOptions = useMemo(() => (
    Array.from(new Set(radarSourceSuggestions.map((item) => item.category).filter(Boolean))).sort((a, b) => (
      getFormCategoryLabel(a).localeCompare(getFormCategoryLabel(b), 'es-ES')
    ))
  ), [radarSourceSuggestions]);

  const radarGenerationCounts = useMemo(() => {
    return radarSourceSuggestions.reduce((acc, item) => {
      const isGenerated = suggestionIsFullyGenerated(item);
      const isRejected = item.status === 'rejected';
      const isRunning = item.generationStatus === 'running'
        || generatingSuggestionIds.includes(item.id);

      if (!isGenerated && !isRejected && item.generationStatus !== 'failed') acc.active += 1;
      if (isRunning) acc.running += 1;
      if (isGenerated) acc.generated += 1;
      if (item.generationStatus === 'failed') acc.failed += 1;
      acc.all += 1;
      return acc;
    }, { active: 0, running: 0, generated: 0, failed: 0, all: 0 });
  }, [generatingSuggestionIds, radarSourceSuggestions]);

  const filteredEditorialSuggestions = useMemo(() => {
    const normalized = radarQuery.trim().toLowerCase();
    const hasSearch = normalized.length >= 2;
    return radarSourceSuggestions.filter((item) => {
      const matchQuery = !normalized || `${item.title} ${item.summary} ${item.sourceName} ${item.territory} ${getFormCategoryLabel(item.category)}`.toLowerCase().includes(normalized);
      const matchTerritory = radarTerritoryFilter === 'all' || item.territory === radarTerritoryFilter;
      const matchCategory = radarCategoryFilter === 'all' || item.category === radarCategoryFilter;
      const matchFavorite = !radarFavoritesOnly || item.isFavorite;
      const isGenerated = suggestionIsFullyGenerated(item);
      const isRejected = item.status === 'rejected';
      const isRunning = item.generationStatus === 'running'
        || generatingSuggestionIds.includes(item.id);
      const matchGeneration = radarGenerationFilter === 'all'
        || (radarGenerationFilter === 'generated' ? isGenerated : false)
        || (radarGenerationFilter === 'failed' ? item.generationStatus === 'failed' : false)
        || (radarGenerationFilter === 'running' ? isRunning : false)
        || (radarGenerationFilter === 'active' ? (hasSearch ? !isRejected : (!isGenerated && !isRejected && item.generationStatus !== 'failed')) : false);
      return matchQuery && matchTerritory && matchCategory && matchFavorite && matchGeneration;
    }).sort((a, b) => {
      const dateDelta = editorialSuggestionDateTime(b) - editorialSuggestionDateTime(a);
      if (dateDelta) return dateDelta;
      return b.score - a.score;
    });
  }, [generatingSuggestionIds, radarCategoryFilter, radarFavoritesOnly, radarGenerationFilter, radarQuery, radarSourceSuggestions, radarTerritoryFilter]);

  const manualSuggestionThreads = useMemo(() => (
    editorialSuggestions
      .filter(isManualEditorialSuggestion)
      .sort((a, b) => {
        const aTime = new Date(a.discoveredAt || a.sourcePublishedAt || 0).getTime();
        const bTime = new Date(b.discoveredAt || b.sourcePublishedAt || 0).getTime();
        return aTime - bTime;
      })
  ), [editorialSuggestions]);

  const generatedReelSuggestions = useMemo(() => (
    editorialSuggestions
      .filter((item) => Boolean(item.generatedReelUrl || item.generatedReelProviderUrl))
      .sort((a, b) => {
        const aTime = new Date(a.generationFinishedAt || a.discoveredAt || a.sourcePublishedAt || 0).getTime();
        const bTime = new Date(b.generationFinishedAt || b.discoveredAt || b.sourcePublishedAt || 0).getTime();
        return bTime - aTime;
      })
  ), [editorialSuggestions]);

  const filteredPublicNewsSuggestions = useMemo(() => {
    return publicNewsSuggestions.filter((item) => {
      if (publicSuggestionStatusFilter === 'all') return true;
      if (publicSuggestionStatusFilter === 'active') return item.status !== 'rejected';
      return item.status === publicSuggestionStatusFilter;
    });
  }, [publicNewsSuggestions, publicSuggestionStatusFilter]);

  const latestManualSuggestion = manualSuggestionThreads[manualSuggestionThreads.length - 1] || null;
  const latestManualSuggestionBusy = Boolean(latestManualSuggestion && (
    generatingSuggestionIds.includes(latestManualSuggestion.id)
    || latestManualSuggestion.generationStatus === 'running'
    || (latestManualSuggestion.generationStatus === 'draft_ready' && !suggestionIsFullyGenerated(latestManualSuggestion))
  ));
  const manualSuggestionBusy = manualSuggestionSaving || manualSuggestionPendingUploads.some((item) => item.status === 'pending') || latestManualSuggestionBusy;

  const scrollManualSuggestionToLatest = useCallback(() => {
    const scroller = manualSuggestionListRef.current;
    const marker = manualSuggestionEndRef.current;
    if (!scroller) return;
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'auto' });
    marker?.scrollIntoView({ block: 'end', inline: 'nearest', behavior: 'auto' });
    scroller.scrollTop = scroller.scrollHeight;
  }, []);

  const scheduleManualSuggestionScrollToLatest = useCallback(() => {
    if (typeof window === 'undefined') return undefined;

    const timeouts: number[] = [];
    const frames: number[] = [];
    const run = () => scrollManualSuggestionToLatest();

    run();
    frames.push(window.requestAnimationFrame(() => {
      run();
      frames.push(window.requestAnimationFrame(run));
    }));
    timeouts.push(window.setTimeout(run, 80));
    timeouts.push(window.setTimeout(run, 240));
    timeouts.push(window.setTimeout(run, 600));
    timeouts.push(window.setTimeout(run, 1000));

    return () => {
      frames.forEach((frame) => window.cancelAnimationFrame(frame));
      timeouts.forEach((timeout) => window.clearTimeout(timeout));
    };
  }, [scrollManualSuggestionToLatest]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection((current) => current === 'asc' ? 'desc' : 'asc');
      return;
    }
    setSortKey(key);
    setSortDirection(key === 'published_at' || key === 'views' ? 'desc' : 'asc');
  };

  const sortIcon = (key: SortKey) => {
    if (sortKey !== key) return 'ri-expand-up-down-line';
    return sortDirection === 'asc' ? 'ri-arrow-up-line' : 'ri-arrow-down-line';
  };

  const handlePostTableColumnResizeStart = useCallback((event: ReactPointerEvent<HTMLButtonElement>, columnKey: PostTableColumnKey) => {
    const columnIndex = visiblePostTableColumns.indexOf(columnKey);
    const nextColumnKey = visiblePostTableColumns[columnIndex + 1];
    const tableWidth = postTableRef.current?.getBoundingClientRect().width || 0;
    const resizeColumnWidths = isMobileViewport ? mobilePostTableColumnWidths : postTableColumnWidths;
    if (!nextColumnKey || tableWidth <= 0) return;

    event.preventDefault();
    event.stopPropagation();

    postTableResizeRef.current = {
      startX: event.clientX,
      tableWidth,
      currentColumnKey: columnKey,
      nextColumnKey,
      initialCurrentWidth: resizeColumnWidths[columnKey],
      initialNextWidth: resizeColumnWidths[nextColumnKey],
    };

    const originalCursor = document.body.style.cursor;
    const originalUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const resizeState = postTableResizeRef.current;
      if (!resizeState) return;

      moveEvent.preventDefault();
      const rawDelta = ((moveEvent.clientX - resizeState.startX) / resizeState.tableWidth) * 100;
      const minDelta = postTableColumnMinWidths[resizeState.currentColumnKey] - resizeState.initialCurrentWidth;
      const maxDelta = resizeState.initialNextWidth - postTableColumnMinWidths[resizeState.nextColumnKey];
      const limitedDelta = Math.min(Math.max(rawDelta, minDelta), maxDelta);

      const resizeUpdater = (currentWidths: Record<PostTableColumnKey, number>) => ({
        ...currentWidths,
        [resizeState.currentColumnKey]: Number((resizeState.initialCurrentWidth + limitedDelta).toFixed(2)),
        [resizeState.nextColumnKey]: Number((resizeState.initialNextWidth - limitedDelta).toFixed(2)),
      });

      if (isMobileViewport) {
        setMobilePostTableColumnWidths(resizeUpdater);
      } else {
        setPostTableColumnWidths(resizeUpdater);
      }
    };

    const finishResize = () => {
      postTableResizeRef.current = null;
      document.body.style.cursor = originalCursor;
      document.body.style.userSelect = originalUserSelect;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);
  }, [isMobileViewport, mobilePostTableColumnWidths, postTableColumnWidths, visiblePostTableColumns]);

  const getPostPath = useCallback((post: Pick<DatabasePost, 'slug' | 'title'>) => `/noticia/${post.slug || slugifyNewsTitle(post.title)}`, []);
  const showToast = useCallback((text: string, variant: ToastVariant = 'success', post?: DatabasePost | null) => {
    setToast({ text, variant, post: post || null });
  }, []);

  const resolveArticleShortUrl = useCallback(async (post: Pick<DatabasePost, 'slug' | 'title'>) => {
    const slug = post.slug || slugifyNewsTitle(post.title);
    const response = await fetch(`/api/short-link?action=article&slug=${encodeURIComponent(slug)}`, {
      method: 'GET',
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => null) as { ok?: boolean; link?: { shortUrl?: string }; error?: string } | null;
    if (!response.ok || !payload?.ok || !payload.link?.shortUrl) {
      throw new Error(payload?.error || 'No se pudo crear el link corto.');
    }
    return payload.link.shortUrl;
  }, []);

  const getAbsolutePostUrl = useCallback((post: Pick<DatabasePost, 'slug' | 'title'>) => `${BRAND.portalUrl}${getPostPath(post)}`, [getPostPath]);

  const openCopyLinkDialog = useCallback((post: DatabasePost) => {
    setCopyLinkPost(post);
    setCopyLinkShortUrl('');
    setCopyLinkShortLoading(true);
    void resolveArticleShortUrl(post)
      .then((shortUrl) => setCopyLinkShortUrl(shortUrl))
      .catch((error) => {
        setCopyLinkShortUrl('');
        showToast(error instanceof Error ? error.message : 'No se pudo crear el link corto.', 'error');
      })
      .finally(() => setCopyLinkShortLoading(false));
  }, [resolveArticleShortUrl, showToast]);

  const copyDialogLink = useCallback(async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyLinkPost(null);
      showToast('Enlace copiado.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo copiar el link.', 'error');
    }
  }, [showToast]);

	  const openConfirmDialog = useCallback((dialog: ConfirmDialogState) => {
	    setConfirmCurrentPassword('');
	    setShowConfirmCurrentPassword(false);
	    setConfirmActionLoading(false);
	    setConfirmDialog(dialog);
	  }, []);

  const loadEditorialMetrics = useCallback(async () => {
    if (!isAdmin) {
      setPostMetrics({});
      setOverview(null);
      setDailyViews([]);
      setAdClickSources([]);
      setAccountTypes([]);
      setAnalyticsTopPosts([]);
      setCategoryPerformanceMetrics([]);
      setStatusBreakdownMetrics([]);
      setEditorialSuggestions([]);
      setPublicNewsSuggestions([]);
      return;
    }

    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) throw new Error('Sessão ausente.');

      const params = new URLSearchParams({
        days: String(overviewDays),
        radarDate: radarDateFilter,
      });
      if (radarHistoricalSearchQuery.length >= 2) {
        params.set('suggestionScope', 'all');
      }
      const response = await fetch(`/api/asnoticias-editorial-analytics?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!response.ok) throw new Error(`Analytics ${response.status}`);

      const payload = await response.json() as {
        postMetrics?: Array<{ post_slug: string; views_count: number; likes_count: number; comments_count: number }>;
        overview?: Record<string, number> | null;
        dailyViews?: Array<Record<string, unknown>>;
        topPosts?: Array<Record<string, unknown>>;
        categoryPerformance?: Array<Record<string, unknown>>;
        statusBreakdown?: Array<Record<string, unknown>>;
        adClickSources?: Array<Record<string, unknown>>;
        accountTypes?: Array<Record<string, unknown>>;
        suggestions?: Array<Record<string, unknown>>;
        publicSuggestions?: Array<Record<string, unknown>>;
      };
      const nextMetrics: Record<string, EditorialPostMetrics> = {};
      (payload.postMetrics || []).forEach((row) => {
        nextMetrics[row.post_slug] = {
          views: Number(row.views_count || 0),
          likes: Number(row.likes_count || 0),
          comments: Number(row.comments_count || 0),
        };
      });
      setPostMetrics(nextMetrics);

      const row = payload.overview || null;
      setOverview(row ? {
        todayViews: Number(row.today_views || 0),
        weekViews: Number(row.week_views || 0),
        monthViews: Number(row.month_views || 0),
        totalViews: Number(row.total_views || 0),
        totalLikes: Number(row.total_likes || 0),
        totalComments: Number(row.total_comments || 0),
        publishedPosts: Number(row.published_posts || 0),
        scheduledPosts: Number(row.scheduled_posts || 0),
        todayAdClicks: Number(row.today_ad_clicks || 0),
        weekAdClicks: Number(row.week_ad_clicks || 0),
        monthAdClicks: Number(row.month_ad_clicks || 0),
        totalAdClicks: Number(row.total_ad_clicks || 0),
        readerAccountsToday: Number(row.reader_accounts_today || 0),
        readerAccountsWeek: Number(row.reader_accounts_week || 0),
        readerAccountsMonth: Number(row.reader_accounts_month || 0),
        readerAccountsTotal: Number(row.reader_accounts_total || 0),
        editorialAccountsTotal: Number(row.editorial_accounts_total || 0),
        editorialAccountsActive: Number(row.editorial_accounts_active || 0),
        newsletterToday: Number(row.newsletter_today || 0),
        newsletterWeek: Number(row.newsletter_week || 0),
        newsletterMonth: Number(row.newsletter_month || 0),
        newsletterActive: Number(row.newsletter_active || 0),
        newsletterTotal: Number(row.newsletter_total || 0),
        newsletterUnsubscribed: Number(row.newsletter_unsubscribed || 0),
        pushToday: Number(row.push_today || 0),
        pushWeek: Number(row.push_week || 0),
        pushMonth: Number(row.push_month || 0),
        pushActive: Number(row.push_active || 0),
        pushTotal: Number(row.push_total || 0),
      } : null);

      setDailyViews(aggregateDailyViewRows(payload.dailyViews || []));
      setAnalyticsTopPosts((payload.topPosts || []).map((item) => ({
        id: String(item.id || ''),
        slug: String(item.slug || ''),
        title: String(item.title || ''),
        category: String(item.category || 'noticias') as PostCategory,
        publishedAt: String(item.published_at || item.publishedAt || ''),
        imageUrl: String(item.image_url || item.imageUrl || ''),
        imageAlt: String(item.image_alt || item.imageAlt || ''),
        views: Number(item.views_count || item.views || 0),
        likes: Number(item.likes_count || item.likes || 0),
        comments: Number(item.comments_count || item.comments || 0),
        score: Number(item.score || 0),
      })).filter((item) => item.slug && item.title));
      setCategoryPerformanceMetrics((payload.categoryPerformance || []).map((item) => ({
        category: String(item.category || 'noticias') as PostCategory,
        posts: Number(item.posts || 0),
        views: Number(item.views || 0),
        likes: Number(item.likes || 0),
        comments: Number(item.comments || 0),
      })).filter((item) => item.posts > 0));
      setStatusBreakdownMetrics((payload.statusBreakdown || []).map((item) => ({
        status: String(item.status || 'draft') as PostStatus,
        count: Number(item.count || 0),
      })).filter((item) => item.count > 0));
      setAdClickSources((payload.adClickSources || []).map((item) => ({
        source: String(item.source || 'sem_origem'),
        clicks: Number(item.clicks || 0),
      })));
      setAccountTypes((payload.accountTypes || []).map((item) => ({
        label: String(item.label || 'Cuenta'),
        total: Number(item.total || 0),
      })));
      setEditorialSuggestions((payload.suggestions || []).map(mapEditorialSuggestion));
      setPublicNewsSuggestions((payload.publicSuggestions || []).map(mapPublicNewsSuggestion));
    } catch (error) {
      setPostMetrics({});
      setOverview(null);
      setDailyViews([]);
      setAdClickSources([]);
      setAccountTypes([]);
      setAnalyticsTopPosts([]);
      setCategoryPerformanceMetrics([]);
      setStatusBreakdownMetrics([]);
      setEditorialSuggestions([]);
      setPublicNewsSuggestions([]);
    }
  }, [isAdmin, overviewDays, radarDateFilter, radarHistoricalSearchQuery]);

  const fetchEditorialSuggestionById = useCallback(async (suggestionId: string) => {
    if (!isAdmin || !/^[0-9a-f-]{36}$/i.test(suggestionId)) return null;
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) return null;

    const params = new URLSearchParams({ suggestionId });
    const response = await fetch(`/api/asnoticias-editorial-analytics?${params.toString()}`, {
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!response.ok) return null;

    const payload = await response.json() as { suggestion?: Record<string, unknown> | null };
    return payload.suggestion ? mapEditorialSuggestion(payload.suggestion) : null;
  }, [isAdmin]);

  const loadTeamMembers = useCallback(async () => {
    if (!isAdmin) {
      setTeamMembers([]);
      setTeamLoaded(false);
      setTeamLoadError('');
      return;
    }
    setTeamLoading(true);
    setTeamLoadError('');
    try {
      setTeamMembers(await fetchEditorialProfiles(profile?.id));
      setTeamLoaded(true);
    } catch (teamError) {
      setTeamMembers([]);
      setTeamLoaded(true);
      setTeamLoadError(cleanEditorialFunctionMessage(teamError instanceof Error ? teamError.message : teamError, 'No se pudo cargar el equipo.'));
    } finally {
      setTeamLoading(false);
    }
  }, [isAdmin, profile?.id]);

  const loadNotificationPreferences = useCallback(async (user: User | null = authUser) => {
    if (!user?.id || !user.email) {
      setNotificationPreferences(defaultNotificationPreferences());
      return;
    }

    const { data, error: loadError } = await supabase
      .from('account_notification_preferences')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (loadError) {
      setNotificationPreferences(defaultNotificationPreferences());
      return;
    }

    if (data) {
      setNotificationPreferences(normalizeNotificationPreferences(data));
      return;
    }

    const defaults = defaultNotificationPreferences();
    const { data: inserted } = await supabase
      .from('account_notification_preferences')
      .insert({
        user_id: user.id,
        email: user.email,
        news_email: defaults.newsEmail,
        news_push: defaults.newsPush,
        breaking_push: defaults.breakingPush,
        comments_email: defaults.commentsEmail,
        comments_push: defaults.commentsPush,
        newsletter_email: defaults.newsletterEmail,
        marketing_email: defaults.marketingEmail,
      })
      .select('*')
      .maybeSingle();

    setNotificationPreferences(normalizeNotificationPreferences(inserted));
  }, [authUser]);

  const saveNotificationPreference = useCallback(async (key: keyof NotificationPreferences, value: boolean) => {
    if (!authUser?.id || !authUser.email) return;
    setNotificationSavingKey(key);
    try {
      const nextPreferences = { ...notificationPreferences, [key]: value };

      if (value && (key === 'newsPush' || key === 'breakingPush' || key === 'commentsPush')) {
        const result = await requestPushNotifications();
        const currentPermission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
        setPushPermission(currentPermission);
        if (!result.ok) {
          showToast('No se pudieron activar las notificaciones push en este navegador.', 'error');
          return;
        }
        nextPreferences.newsPush = key === 'newsPush' ? true : nextPreferences.newsPush;
      }

      if (value && key === 'newsletterEmail') {
        await supabase.functions.invoke('subscribe-newsletter', {
          body: {
            email: authUser.email,
            subscription_type: 'newsletter',
            source: 'account_notifications',
          },
        }).catch(() => null);
      }

      if (value && key === 'marketingEmail') {
        await supabase.functions.invoke('subscribe-newsletter', {
          body: {
            email: authUser.email,
            subscription_type: 'marketing',
            source: 'account_notifications',
          },
        }).catch(() => null);
      }

      const { error: saveError } = await supabase
        .from('account_notification_preferences')
        .upsert({
          user_id: authUser.id,
          email: authUser.email,
          news_email: nextPreferences.newsEmail,
          news_push: nextPreferences.newsPush,
          breaking_push: nextPreferences.breakingPush,
          comments_email: nextPreferences.commentsEmail,
          comments_push: nextPreferences.commentsPush,
          newsletter_email: nextPreferences.newsletterEmail,
          marketing_email: nextPreferences.marketingEmail,
        }, { onConflict: 'user_id' });

      if (saveError) throw saveError;
      setNotificationPreferences(nextPreferences);
      showToast('Preferencia guardada.');
    } catch {
      showToast('No se pudo guardar la preferencia.', 'error');
    } finally {
      setNotificationSavingKey(null);
    }
  }, [authUser, notificationPreferences, showToast]);

  const enableAccountPushNotifications = async () => {
    setPushSaving(true);
    try {
      const result = await requestPushNotifications();
      setPushPermission(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
      if (result.ok) {
        setNotificationPreferences((current) => ({ ...current, newsPush: true, breakingPush: true }));
        if (authUser?.id && authUser.email) {
          await supabase
            .from('account_notification_preferences')
            .upsert({
              user_id: authUser.id,
              email: authUser.email,
              news_push: true,
              breaking_push: true,
            }, { onConflict: 'user_id' });
        }
        showToast('Notificaciones activadas.');
      } else {
        showToast('No se pudieron activar las notificaciones en este navegador.', 'error');
      }
    } catch {
      setPushPermission(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
      showToast('No se pudieron activar las notificaciones en este navegador.', 'error');
    } finally {
      setPushSaving(false);
    }
  };

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  useEffect(() => {
    const categories = Array.from(new Set([
      ...editableCategoryOptions,
      ...posts.map((post) => String(post.category || '').trim()).filter(Boolean),
    ]));
    setInviteCategoryOptions(categories);
    setInviteForm((current) => {
      if (inviteCategoriesTouched) return current;
      return { ...current, allowedCategories: categories };
    });
  }, [inviteCategoriesTouched, posts]);

  const loadPosts = useCallback(async (
    resolvedProfile: EditorialProfile | null = profileRef.current,
    options: { silent?: boolean } = {},
  ) => {
    const hasRenderablePosts = postsRef.current.length > 0;
    const offset = (Math.max(1, postListPage) - 1) * EDITORIAL_POSTS_PAGE_SIZE;
    const serverStatusFilter = activeTab === 'review'
      ? 'pending_review'
      : statusFilter === 'all'
        ? ''
        : statusFilter;
    const normalizedSearch = query.trim();
    if (!hasRenderablePosts) setLoading(true);
    setError('');
    setPostsLoadError('');
    if (!resolvedProfile || resolvedProfile.role === 'reader') {
      setPosts([]);
      setPostsTotal(0);
      setLoading(false);
      return;
    }
    try {
      let postsQuery = supabase
        .from('posts')
        .select('*', { count: 'exact' })
        .is('deleted_at', null)
        .order('published_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + EDITORIAL_POSTS_PAGE_SIZE - 1);

      if (resolvedProfile && resolvedProfile.role !== 'admin') {
        postsQuery = postsQuery.eq('author_id', resolvedProfile.id);
      }
      if (serverStatusFilter) {
        postsQuery = postsQuery.eq('status', serverStatusFilter);
      }
      if (normalizedSearch) {
        const safeSearch = escapeSupabaseFilterText(normalizedSearch);
        if (safeSearch) {
          const searchPattern = `%${safeSearch}%`;
          postsQuery = postsQuery.or(`title.ilike.${searchPattern},summary.ilike.${searchPattern},category.ilike.${searchPattern}`);
        }
      }

      const { data, error: loadError, count } = await postsQuery;
      let loadedPosts = (data || []) as DatabasePost[];
      let totalPosts = Number.isFinite(Number(count)) ? Number(count) : null;

      if (loadError || (resolvedProfile.role === 'admin' && loadedPosts.length === 0)) {
        const fallbackPosts = await fetchEditorialPostsApi({
          offset,
          limit: EDITORIAL_POSTS_PAGE_SIZE,
          status: serverStatusFilter,
          search: normalizedSearch,
        });
        if (fallbackPosts.posts.length) {
          loadedPosts = fallbackPosts.posts;
          totalPosts = fallbackPosts.total;
        }
      }

      if (loadError && loadedPosts.length === 0) {
        setPostsLoadError('No se pudieron cargar los contenidos ahora.');
        if (!options.silent) showToast('No se pudieron cargar las noticias. Se mantiene la lista anterior.', 'error');
        return;
      }

      setPosts(loadedPosts);
      setPostsTotal(totalPosts !== null ? totalPosts : loadedPosts.length);
    } catch {
      setPostsLoadError('No se pudieron cargar los contenidos ahora.');
      if (!options.silent) showToast('No se pudieron cargar las noticias. Se mantiene la lista anterior.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeTab, postListPage, query, showToast, statusFilter]);

  const trackSuggestionGeneration = useCallback((suggestionId: string) => {
    if (!/^[0-9a-f-]{36}$/i.test(suggestionId) || manualSuggestionPollsRef.current[suggestionId]) return;

    const token = Date.now();
    const startedAt = Date.now();
    manualSuggestionPollsRef.current[suggestionId] = token;

    const poll = async (attempt: number) => {
      await wait(Math.min(GENERATION_STATUS_MAX_DELAY_MS, 3500 + attempt * 1500));
      if (manualSuggestionPollsRef.current[suggestionId] !== token) return;

      const updatedSuggestion = await fetchEditorialSuggestionById(suggestionId).catch(() => null);
      if (manualSuggestionPollsRef.current[suggestionId] !== token) return;

      if (updatedSuggestion) {
        setEditorialSuggestions((current) => [
          updatedSuggestion,
          ...current.filter((item) => item.id !== updatedSuggestion.id),
        ]);

        const stillRunning = updatedSuggestion.generationStatus === 'running' || updatedSuggestion.generationStatus === 'draft_ready';
        const finished = !stillRunning || suggestionIsFullyGenerated(updatedSuggestion);
        if (finished) {
          delete manualSuggestionPollsRef.current[suggestionId];
          if (updatedSuggestion.generatedPostSlug) {
            void loadPosts(profileRef.current, { silent: true });
          }
          void loadEditorialMetrics();
          return;
        }
      }

      if (Date.now() - startedAt >= GENERATION_STATUS_POLL_TIMEOUT_MS) {
        delete manualSuggestionPollsRef.current[suggestionId];
        return;
      }

      void poll(attempt + 1);
    };

    void poll(0);
  }, [fetchEditorialSuggestionById, loadEditorialMetrics, loadPosts]);

  const scheduleReelSocialChannels = useCallback(async (suggestion: EditorialSuggestion, platforms: ReelSocialPlatform[], caption: string, scheduledAt: string) => {
    const uniquePlatforms = reelSocialChannels
      .map((channel) => channel.platform)
      .filter((platform) => platforms.includes(platform));
    if (!suggestion.id || !uniquePlatforms.length) {
      showToast('Selecciona al menos una red social.', 'error');
      return;
    }
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const response = await fetch('/api/portal-social-publish', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'schedule-reel-social',
          suggestion_id: suggestion.id,
          platforms: uniquePlatforms,
          scheduledAt,
          caption: caption.trim() || defaultReelCaption(suggestion),
        }),
      });
      const payload = await response.json().catch(() => null) as { success?: boolean; error?: string; suggestion?: Record<string, unknown> } | null;
      if (!response.ok || payload?.success === false) throw new Error(payload?.error || 'No se pudo agendar el vídeo.');
      if (payload?.suggestion) {
        const updated = mapEditorialSuggestion(payload.suggestion);
        setEditorialSuggestions((current) => current.map((item) => item.id === updated.id ? updated : item));
      }
      showToast('Vídeo agendado en redes sociales.');
      await loadEditorialMetrics();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo agendar el vídeo.', 'error');
    }
  }, [loadEditorialMetrics, showToast]);

  const openStudioScheduleDialog = useCallback((dialogState: StudioScheduleDialogState) => {
    const normalizedScheduledAt = normalizeFutureStudioScheduledAt(studioPublicationSettings.scheduledAt);
    const parts = getStudioScheduleParts(normalizedScheduledAt);
    const dateKey = buildStudioDateKey(parts.year, parts.month, parts.day);
    const nextScheduledAt = buildMadridDateTimeIso(dateKey, firstFutureStudioTimeForDate(dateKey));
    const nextParts = getStudioScheduleParts(nextScheduledAt);
    setStudioScheduleDraftAt(nextScheduledAt);
    setStudioScheduleVisibleMonth({ year: nextParts.year, month: nextParts.month });
    setStudioSchedulePickerView('days');
    if (dialogState.kind !== 'reel_social') {
      setStudioPublicationSettings((current) => ({ ...current, mode: 'scheduled', scheduledAt: nextScheduledAt }));
    }
    setStudioPublishMenuOpen(false);
    setReelSocialPublishMenuOpen(false);
    if (dialogState.kind === 'reel_social') setSocialMediaReel(null);
    setStudioScheduleDialog(dialogState);
  }, [studioPublicationSettings.scheduledAt]);

  const dispatchGeneratePostFromSuggestion = useCallback(async (suggestion: EditorialSuggestion, publicationSettings: StudioPublicationSettings, options?: { reelOnly?: boolean; articleOnly?: boolean }) => {
    if (!suggestion.id || generatingSuggestionIds.includes(suggestion.id)) return;
    const effectivePublicationSettings = publicationSettingsForSuggestion(suggestion, publicationSettings);
    setGeneratingSuggestionIds((current) => [...new Set([...current, suggestion.id])]);
    setEditorialSuggestions((current) => current.map((item) => (
      item.id === suggestion.id
        ? { ...item, generationStatus: 'running', generationStartedAt: new Date().toISOString(), generationError: '' }
        : item
    )));
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const response = await fetch('/api/generate-suggestion-post', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          suggestion_id: suggestion.id,
          mode: 'dispatch',
          publicationMode: effectivePublicationSettings.mode,
          scheduledAt: effectivePublicationSettings.scheduledAt,
          isFeatured: effectivePublicationSettings.isFeatured,
          isBreaking: effectivePublicationSettings.isBreaking,
          reelOnly: options?.reelOnly === true,
          articleOnly: options?.articleOnly === true,
        }),
      });
      const payload = await response.json().catch(() => null) as { ok?: boolean; post?: DatabasePost; error?: string } | null;
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || 'No se pudo enviar la pauta al generador.');

      showToast(options?.reelOnly ? 'Vídeo enviado al generador. El enlace aparecerá aquí al terminar.' : options?.articleOnly ? 'Artículo enviado al generador. El enlace aparecerá aquí al terminar.' : 'Pauta enviada al generador. El enlace aparecerá aquí al terminar.', 'success');
      trackSuggestionGeneration(suggestion.id);
      await loadEditorialMetrics();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo enviar la pauta al generador.';
      setEditorialSuggestions((current) => current.map((item) => (
        item.id === suggestion.id ? { ...item, generationStatus: 'failed', generationError: message } : item
      )));
      showToast(message, 'error');
    } finally {
      setGeneratingSuggestionIds((current) => current.filter((id) => id !== suggestion.id));
    }
  }, [generatingSuggestionIds, loadEditorialMetrics, showToast, trackSuggestionGeneration]);

  const requestGeneratePostFromSuggestion = useCallback((suggestion: EditorialSuggestion) => {
    const savedSettings = savedStudioPublicationSettings(suggestion);
    const publicationSettings = savedSettings || studioPublicationSettings;
    if (!savedSettings && publicationSettings.mode === 'scheduled') {
      openStudioScheduleDialog({ kind: 'suggestion', suggestion });
      return;
    }
    void dispatchGeneratePostFromSuggestion(suggestion, publicationSettings);
  }, [dispatchGeneratePostFromSuggestion, openStudioScheduleDialog, studioPublicationSettings]);

  const requestGenerateReelFromSuggestion = useCallback((suggestion: EditorialSuggestion) => {
    void dispatchGeneratePostFromSuggestion(suggestion, publicationSettingsForSuggestion(suggestion, studioPublicationSettings), { reelOnly: true });
  }, [dispatchGeneratePostFromSuggestion, studioPublicationSettings]);

  const requestGenerateArticleFromSuggestion = useCallback((suggestion: EditorialSuggestion) => {
    void dispatchGeneratePostFromSuggestion(suggestion, publicationSettingsForSuggestion(suggestion, studioPublicationSettings), { articleOnly: true });
  }, [dispatchGeneratePostFromSuggestion, studioPublicationSettings]);

  const createManualSuggestion = useCallback(async (publicationSettings: StudioPublicationSettings) => {
    if (!isAdmin) {
      showToast('Solo un administrador puede usar Studio.', 'error');
      return;
    }
    if (manualSuggestionBusy) {
      showToast('Espera a que termine la pauta anterior.', 'error');
      return;
    }
    const prompt = manualSuggestionForm.prompt.trim();
    if (prompt.length < 12) {
      showToast('Describe la pauta con un poco más de detalle.', 'error');
      return;
    }
    setManualSuggestionSaving(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const response = await fetch('/api/editorial-suggestion', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          prompt,
          contentKind: manualSuggestionForm.contentKind,
          attachmentUrl: manualSuggestionForm.attachmentUrl || manualSuggestionForm.attachments[0]?.url || '',
          attachmentName: manualSuggestionForm.attachmentName || manualSuggestionForm.attachments[0]?.name || '',
          attachmentKind: manualSuggestionForm.attachmentKind || manualSuggestionForm.attachments[0]?.kind || '',
          attachmentUrls: manualSuggestionForm.attachments.map((item) => item.url),
          attachmentNames: manualSuggestionForm.attachments.map((item) => item.name),
          attachmentKinds: manualSuggestionForm.attachments.map((item) => item.kind),
          publicationMode: publicationSettings.mode,
          scheduledAt: publicationSettings.scheduledAt,
          isFeatured: publicationSettings.isFeatured,
          isBreaking: publicationSettings.isBreaking,
        }),
      });
      const payload = await response.json().catch(() => null) as { ok?: boolean; suggestion?: Record<string, unknown>; error?: string } | null;
      if (!response.ok || !payload?.ok || !payload.suggestion) {
        throw new Error(payload?.error || 'No se pudo crear la pauta manual.');
      }

      const nextSuggestion = mapEditorialSuggestion(payload.suggestion);
      setEditorialSuggestions((current) => [
        nextSuggestion,
        ...current.filter((item) => item.id !== nextSuggestion.id),
      ]);
      setManualSuggestionForm(emptyManualSuggestionForm);
      setRadarGenerationFilter('active');
      showToast(manualSuggestionForm.contentKind === 'reels' ? 'Pauta de vídeo creada. Enviando al generador.' : 'Pauta manual creada. Enviando al generador.', 'success');
      void dispatchGeneratePostFromSuggestion(nextSuggestion, publicationSettings);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo crear la pauta manual.';
      showToast(message, 'error');
    } finally {
      setManualSuggestionSaving(false);
    }
  }, [dispatchGeneratePostFromSuggestion, isAdmin, manualSuggestionBusy, manualSuggestionForm, showToast]);

  const submitManualSuggestion = useCallback((event: React.FormEvent) => {
    event.preventDefault();
    if (!isAdmin) {
      showToast('Solo un administrador puede usar Studio.', 'error');
      return;
    }
    if (manualSuggestionBusy) {
      showToast('Espera a que termine la pauta anterior.', 'error');
      return;
    }
    const prompt = manualSuggestionForm.prompt.trim();
    if (prompt.length < 12) {
      showToast('Describe la pauta con un poco más de detalle.', 'error');
      return;
    }
    if (studioPublicationSettings.mode === 'scheduled') {
      openStudioScheduleDialog({ kind: 'manual' });
      return;
    }
    void createManualSuggestion(studioPublicationSettings);
  }, [createManualSuggestion, isAdmin, manualSuggestionBusy, manualSuggestionForm.prompt, openStudioScheduleDialog, showToast, studioPublicationSettings]);

  const confirmStudioSchedule = useCallback((scheduledAtOverride?: string) => {
    if (!studioScheduleDialog) return;
    const scheduledAt = normalizeFutureStudioScheduledAt(scheduledAtOverride || studioScheduleDraftAt);
    if (studioScheduleDialog.kind === 'reel_social') {
      setStudioScheduleDialog(null);
      void scheduleReelSocialChannels(studioScheduleDialog.suggestion, studioScheduleDialog.platforms, studioScheduleDialog.caption, scheduledAt);
      return;
    }
    const publicationSettings = { ...studioPublicationSettings, mode: 'scheduled' as const, scheduledAt };
    setStudioPublicationSettings(publicationSettings);
    setStudioScheduleDialog(null);
    if (studioScheduleDialog.kind === 'manual') {
      void createManualSuggestion(publicationSettings);
      return;
    }
    void dispatchGeneratePostFromSuggestion(studioScheduleDialog.suggestion, publicationSettings);
  }, [createManualSuggestion, dispatchGeneratePostFromSuggestion, scheduleReelSocialChannels, studioPublicationSettings, studioScheduleDialog, studioScheduleDraftAt]);

  useLayoutEffect(() => {
    if (activeTab !== 'studio' || radarPanelTab !== 'manual') return;
    return scheduleManualSuggestionScrollToLatest();
  }, [
    activeTab,
    radarPanelTab,
    manualSuggestionThreads.length,
    latestManualSuggestion?.id,
    latestManualSuggestion?.generationStatus,
    latestManualSuggestion?.generatedPostSlug,
    latestManualSuggestion?.generatedReelUrl,
    latestManualSuggestion?.generationFinishedAt,
    scheduleManualSuggestionScrollToLatest,
  ]);

  useEffect(() => {
    if (activeTab !== 'studio' || radarPanelTab !== 'manual') return;
    const composer = manualSuggestionComposerRef.current;
    const form = composer?.closest('.manual-generator-form') as HTMLElement | null;
    if (!composer || !form) return;
    let cancelScheduledScroll: (() => void) | undefined;

    const updateComposerHeight = () => {
      const height = Math.ceil(composer.getBoundingClientRect().height || 128);
      form.style.setProperty('--manual-composer-height', `${height}px`);
      cancelScheduledScroll?.();
      cancelScheduledScroll = scheduleManualSuggestionScrollToLatest();
    };

    updateComposerHeight();
    const observer = new ResizeObserver(updateComposerHeight);
    observer.observe(composer);
    window.addEventListener('resize', updateComposerHeight);
    return () => {
      cancelScheduledScroll?.();
      observer.disconnect();
      window.removeEventListener('resize', updateComposerHeight);
    };
  }, [
    activeTab,
    radarPanelTab,
    manualSuggestionForm.prompt,
    manualSuggestionForm.attachments.length,
    manualSuggestionPendingUploads.length,
    scheduleManualSuggestionScrollToLatest,
  ]);

  useEffect(() => {
    if (activeTab !== 'studio' || radarPanelTab !== 'manual') return;
    manualSuggestionThreads.forEach((item) => {
      const stillWaiting = item.generationStatus === 'running'
        || (item.generationStatus === 'draft_ready' && !suggestionIsFullyGenerated(item));
      if (stillWaiting) trackSuggestionGeneration(item.id);
    });
  }, [activeTab, manualSuggestionThreads, radarPanelTab, trackSuggestionGeneration]);

  useEffect(() => () => {
    manualSuggestionPollsRef.current = {};
  }, []);

  useEffect(() => {
    const textarea = manualSuggestionTextareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
  }, [manualSuggestionForm.prompt, radarPanelTab]);

  useEffect(() => {
    if (!studioPublishMenuOpen) return undefined;
    const closeFromOutside = (event: globalThis.PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && studioPublishMenuRef.current?.contains(target)) return;
      setStudioPublishMenuOpen(false);
    };
    const closeFromEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setStudioPublishMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeFromOutside, true);
    document.addEventListener('keydown', closeFromEscape);
    return () => {
      document.removeEventListener('pointerdown', closeFromOutside, true);
      document.removeEventListener('keydown', closeFromEscape);
    };
  }, [studioPublishMenuOpen]);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    const closeProfileMenu = () => setProfileMenuOpen(false);
    const closeFromOutside = (event: globalThis.PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && profileMenuRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-profile-menu-trigger="true"]')) return;
      closeProfileMenu();
    };
    const closeFromEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeProfileMenu();
    };
    document.addEventListener('pointerdown', closeFromOutside, true);
    document.addEventListener('keydown', closeFromEscape);
    window.addEventListener('resize', closeProfileMenu);
    window.addEventListener('scroll', closeProfileMenu, true);
    return () => {
      document.removeEventListener('pointerdown', closeFromOutside, true);
      document.removeEventListener('keydown', closeFromEscape);
      window.removeEventListener('resize', closeProfileMenu);
      window.removeEventListener('scroll', closeProfileMenu, true);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!radarFilterOpen) return undefined;
    const closeFromOutside = (event: globalThis.PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && radarFilterRef.current?.contains(target)) return;
      setRadarFilterOpen(false);
    };
    const closeFromEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRadarFilterOpen(false);
    };
    document.addEventListener('pointerdown', closeFromOutside, true);
    document.addEventListener('keydown', closeFromEscape);
    return () => {
      document.removeEventListener('pointerdown', closeFromOutside, true);
      document.removeEventListener('keydown', closeFromEscape);
    };
  }, [radarFilterOpen]);

  useEffect(() => {
    if (!reelActionMenuId) return undefined;
    const closeFromOutside = (event: globalThis.PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-reel-actions-root]')) return;
      setReelActionMenuId(null);
    };
    const closeFromEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setReelActionMenuId(null);
    };
    document.addEventListener('pointerdown', closeFromOutside, true);
    document.addEventListener('keydown', closeFromEscape);
    return () => {
      document.removeEventListener('pointerdown', closeFromOutside, true);
      document.removeEventListener('keydown', closeFromEscape);
    };
  }, [reelActionMenuId]);

  useEffect(() => {
    if (!reelSocialPublishMenuOpen) return undefined;
    const closeFromOutside = (event: globalThis.PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-reel-social-publish-menu-root]')) return;
      setReelSocialPublishMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeFromOutside, true);
    return () => document.removeEventListener('pointerdown', closeFromOutside, true);
  }, [reelSocialPublishMenuOpen]);

  useEffect(() => {
    const closeTopPopupFromEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (reelSocialPublishMenuOpen) {
        setReelSocialPublishMenuOpen(false);
        return;
      }
      if (reelPreview) {
        setReelPreview(null);
        return;
      }
      if (studioScheduleDialog) {
        setStudioScheduleDialog(null);
        return;
      }
      if (socialMediaReel) {
        setSocialMediaReel(null);
        setSelectedReelSocialPlatforms([]);
        setReelPublishingPlatforms([]);
        setReelSocialPublishMenuOpen(false);
        return;
      }
      if (socialMediaPost) {
        setSocialMediaPost(null);
        setSocialPublicationRows([]);
        setSocialPublishingPlatforms([]);
        return;
      }
      if (copyLinkPost) {
        setCopyLinkPost(null);
        setCopyLinkShortUrl('');
        setCopyLinkShortLoading(false);
        return;
      }
      if (confirmDialog) {
        setConfirmDialog(null);
        setConfirmCurrentPassword('');
        setConfirmActionLoading(false);
      }
    };
    document.addEventListener('keydown', closeTopPopupFromEscape);
    return () => document.removeEventListener('keydown', closeTopPopupFromEscape);
  }, [confirmDialog, copyLinkPost, reelPreview, reelSocialPublishMenuOpen, socialMediaPost, socialMediaReel, studioScheduleDialog]);

  const updateManualSuggestionPrompt = useCallback((value: string) => {
    setManualSuggestionForm((current) => ({ ...current, prompt: value }));
    window.requestAnimationFrame(() => {
      const textarea = manualSuggestionTextareaRef.current;
      if (!textarea) return;
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
    });
  }, []);

  const toggleSuggestionFavorite = useCallback(async (suggestion: EditorialSuggestion) => {
    if (!suggestion.id || favoritingSuggestionId) return;
    const nextFavorite = !suggestion.isFavorite;
    setFavoritingSuggestionId(suggestion.id);
    setEditorialSuggestions((current) => current.map((item) => (
      item.id === suggestion.id ? { ...item, isFavorite: nextFavorite } : item
    )));

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const response = await fetch('/api/editorial-suggestion', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: suggestion.id, is_favorite: nextFavorite }),
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error || 'No se pudo actualizar el favorito.');
    } catch (error) {
      setEditorialSuggestions((current) => current.map((item) => (
        item.id === suggestion.id ? { ...item, isFavorite: suggestion.isFavorite } : item
      )));
      showToast(error instanceof Error ? error.message : 'No se pudo actualizar el favorito.', 'error');
    } finally {
      setFavoritingSuggestionId(null);
    }
  }, [favoritingSuggestionId, showToast]);

  const rejectEditorialSuggestion = useCallback(async (suggestion: EditorialSuggestion) => {
    if (!suggestion.id || rejectingSuggestionId) return;
    setRejectingSuggestionId(suggestion.id);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const response = await fetch('/api/editorial-suggestion', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: suggestion.id, action: 'reject' }),
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error || 'No se pudo rechazar la pauta.');

      setEditorialSuggestions((current) => current.filter((item) => item.id !== suggestion.id));
      showToast('Pauta rechazada y retirada de pendientes.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo rechazar la pauta.', 'error');
    } finally {
      setRejectingSuggestionId(null);
    }
  }, [rejectingSuggestionId, showToast]);

  const togglePublicSuggestionExpanded = useCallback((id: string) => {
    setExpandedPublicSuggestionIds((current) => (
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    ));
  }, []);

  const updatePublicSuggestion = useCallback(async (suggestion: PublicNewsSuggestion, action: 'accept_public_suggestion' | 'reject_public_suggestion' | 'delete_public_suggestion') => {
    if (!suggestion.id || publicSuggestionActionIds.includes(suggestion.id)) return;
    if (action === 'delete_public_suggestion') {
      const confirmed = window.confirm('¿Eliminar definitivamente esta sugerencia pública?');
      if (!confirmed) return;
    }
    setPublicSuggestionActionIds((current) => [...current, suggestion.id]);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const response = await fetch('/api/editorial-suggestion', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: suggestion.id, action }),
      });
      const payload = await response.json().catch(() => null) as { error?: string; suggestion?: Record<string, unknown> } | null;
      if (!response.ok || payload?.error) throw new Error(payload?.error || 'No se pudo actualizar la sugerencia.');

      if (action === 'delete_public_suggestion') {
        setPublicNewsSuggestions((current) => current.filter((item) => item.id !== suggestion.id));
        showToast('Sugerencia eliminada definitivamente.', 'success');
      } else if (action === 'accept_public_suggestion' && payload?.suggestion) {
        const nextSuggestion = mapEditorialSuggestion(payload.suggestion);
        setEditorialSuggestions((current) => [
          nextSuggestion,
          ...current.filter((item) => item.id !== nextSuggestion.id),
        ]);
        setRadarPanelTab('manual');
        showToast('Sugerencia aceptada y convertida en pauta del Studio.', 'success');
      } else {
        showToast('Sugerencia rechazada.', 'success');
      }
      await loadEditorialMetrics();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo actualizar la sugerencia.', 'error');
    } finally {
      setPublicSuggestionActionIds((current) => current.filter((id) => id !== suggestion.id));
    }
  }, [loadEditorialMetrics, publicSuggestionActionIds, showToast]);

  const downloadPromotionKit = useCallback(async (post: DatabasePost) => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const response = await fetch(`/api/portal-social-publish?action=promotion-kit&post_id=${encodeURIComponent(post.id)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const blob = await response.blob();
      if (!response.ok) {
        const message = await blob.text().catch(() => '');
        throw new Error(message || 'No se pudo generar el kit de divulgación.');
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `kit-divulgacion-${post.slug || slugifyNewsTitle(post.title)}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast('Kit de divulgación descargado.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo generar el kit de divulgación.', 'error');
    }
  }, [showToast]);

  const loadSocialPublicationStatus = useCallback(async (post: DatabasePost) => {
    setSocialStatusLoading(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const response = await fetch(`/api/portal-social-publish?action=social-status&post_id=${encodeURIComponent(post.id)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const payload = await response.json().catch(() => null) as { success?: boolean; error?: string; items?: SocialPublicationStatus[] } | null;
      if (!response.ok || payload?.success === false) throw new Error(payload?.error || 'No se pudo cargar social media.');
      setSocialPublicationRows(payload?.items || []);
    } catch (error) {
      setSocialPublicationRows([]);
      showToast(error instanceof Error ? error.message : 'No se pudo cargar social media.', 'error');
    } finally {
      setSocialStatusLoading(false);
    }
  }, [showToast]);

  const openSocialMediaPanel = useCallback(async (post: DatabasePost) => {
    let currentPost = post;
    setSocialPublicationRows([]);
    setSelectedSocialPlatforms([]);
    setSocialPublishingPlatforms([]);
    try {
      const { data, error: refreshError } = await supabase
        .from('posts')
        .select('*')
        .eq('id', post.id)
        .maybeSingle();

      if (!refreshError && data) {
        currentPost = data as DatabasePost;
        setPosts((current) => current.map((item) => (item.id === currentPost.id ? currentPost : item)));
      }
    } catch {
      // If the live refresh fails, keep the current row and still let the user see the social status.
    }

    setSocialMediaPost(currentPost);
    void loadSocialPublicationStatus(currentPost);
  }, [loadSocialPublicationStatus]);

  const toggleSelectedSocialPlatform = useCallback((platform: SocialPublishPlatform) => {
    setSelectedSocialPlatforms((current) => (
      current.includes(platform)
        ? current.filter((item) => item !== platform)
        : [...current, platform]
    ));
  }, []);

  const republishSocialChannels = useCallback(async (post: DatabasePost, platforms: SocialPublishPlatform[]) => {
    const availablePlatforms = socialPublishChannels
      .filter((channel) => !['youtube_video', 'tiktok_video'].includes(channel.platform) || postHasPublicVideo(post))
      .map((channel) => channel.platform);
    const uniquePlatforms = availablePlatforms.filter((platform) => platforms.includes(platform));
    if (!uniquePlatforms.length) {
      showToast('Selecciona al menos una red social.', 'error');
      return;
    }

    setSocialPublishingPlatforms(uniquePlatforms);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const failedChannels: string[] = [];
      const publishedChannels: string[] = [];

      for (const platform of uniquePlatforms) {
        const channelLabel = socialPublishChannels.find((channel) => channel.platform === platform)?.label || platform;
        setSocialPublishingPlatforms((current) => current.includes(platform) ? current : [...current, platform]);
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), SOCIAL_REPUBLISH_TIMEOUT_MS);
        let response: Response;
        try {
          response = await fetch('/api/portal-social-publish', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              action: 'republish',
              post_id: post.id,
              platform,
            }),
            signal: controller.signal,
          });
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') {
            failedChannels.push(`${channelLabel}: no respondió a tiempo.`);
            setSocialPublishingPlatforms((current) => current.filter((item) => item !== platform));
            await loadSocialPublicationStatus(post);
            continue;
          }
          failedChannels.push(`${channelLabel}: ${error instanceof Error ? error.message : 'No se pudo publicar.'}`);
          setSocialPublishingPlatforms((current) => current.filter((item) => item !== platform));
          await loadSocialPublicationStatus(post);
          continue;
        } finally {
          window.clearTimeout(timeout);
        }
        const payload = await response.json().catch(() => null) as { success?: boolean; error?: string; results?: Array<{ status?: string; error?: string }> } | null;
        const failed = payload?.results?.find((item) => item.status === 'failed' || item.status === 'skipped');
        if (!response.ok || payload?.success === false || failed) {
          failedChannels.push(`${channelLabel}: ${payload?.error || failed?.error || 'El canal devolvió un error.'}`);
        } else {
          publishedChannels.push(channelLabel);
        }
        setSocialPublishingPlatforms((current) => current.filter((item) => item !== platform));
        await loadSocialPublicationStatus(post);
      }

      await loadSocialPublicationStatus(post);
      if (failedChannels.length) {
        showToast(`Publicación parcial. ${failedChannels.join(' ')}`, 'error');
      } else {
        showToast(publishedChannels.length > 1 ? 'Publicaciones sociales concluidas.' : `${publishedChannels[0] || 'Red social'}: publicación concluida.`);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo reenviar el contenido.', 'error');
      await loadSocialPublicationStatus(post);
    } finally {
      setSocialPublishingPlatforms([]);
    }
  }, [loadSocialPublicationStatus, showToast]);

  const enqueueSocialChannelsAfterSave = useCallback(async (post: DatabasePost, platforms: SocialPublishPlatform[]) => {
    const availablePlatforms = socialPublishChannels
      .filter((channel) => !['youtube_video', 'tiktok_video'].includes(channel.platform) || postHasPublicVideo(post))
      .filter((channel) => post.is_featured || !['instagram_feed', 'facebook', 'linkedin'].includes(channel.platform))
      .map((channel) => channel.platform);
    const uniquePlatforms = availablePlatforms.filter((platform) => platforms.includes(platform));
    if (!uniquePlatforms.length) return;

    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) throw new Error('Sesión ausente.');

    const response = await fetch('/api/portal-social-publish', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'enqueue-republish',
        post_id: post.id,
        platforms: uniquePlatforms,
      }),
    });
    const payload = await response.json().catch(() => null) as { success?: boolean; error?: string } | null;
    if (!response.ok || payload?.success === false) {
      throw new Error(payload?.error || 'No se pudo poner las redes en cola.');
    }
  }, []);

  const requestArticleVideoGenerationAfterSave = useCallback(async (
    post: DatabasePost,
    channels: ReturnType<typeof articleVideoChannelsFromFormState>,
  ) => {
    if (!post.id || !hasArticleVideoChannel(channels)) return;
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) throw new Error('Sesión ausente.');

    const response = await fetch('/api/generate-post-reel', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        post_id: post.id,
        channels,
        includeBreakingDefaults: Boolean(post.is_breaking),
      }),
    });
    const payload = await response.json().catch(() => null) as { success?: boolean; skipped?: boolean; error?: string } | null;
    if (!response.ok || payload?.success === false) {
      throw new Error(payload?.error || 'No se pudo generar el vídeo del artículo.');
    }
  }, []);

  const processQueuedSocialChannelsAfterPublish = useCallback(async (postId: string) => {
    if (!postId) return;
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) return;
    await fetch(`/api/portal-social-publish?post_id=${encodeURIComponent(postId)}&limit=10`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    }).catch(() => null);
  }, []);

  const socialStatusByPlatform = useMemo(() => {
    return socialPublicationRows.filter((item) => item.post_id === socialMediaPost?.id).reduce<Record<string, SocialPublicationStatus>>((acc, item) => {
      const current = acc[item.platform];
      const currentTime = current ? new Date(current.updated_at || current.created_at || 0).getTime() : 0;
      const itemTime = new Date(item.updated_at || item.created_at || 0).getTime();
      if (!current || itemTime >= currentTime) acc[item.platform] = item;
      return acc;
    }, {});
  }, [socialMediaPost?.id, socialPublicationRows]);

  const openReelSocialPanel = useCallback((suggestion: EditorialSuggestion) => {
    setSocialMediaReel(suggestion);
    setSelectedReelSocialPlatforms([]);
    setReelSocialCaption(defaultReelCaption(suggestion));
    setReelSocialPublishMenuOpen(false);
    setReelActionMenuId(null);
  }, []);

  const closeReelSocialPanel = useCallback(() => {
    setSocialMediaReel(null);
    setSelectedReelSocialPlatforms([]);
    setReelPublishingPlatforms([]);
    setReelSocialPublishMenuOpen(false);
  }, []);

  const toggleSelectedReelSocialPlatform = useCallback((platform: ReelSocialPlatform) => {
    setSelectedReelSocialPlatforms((current) => (
      current.includes(platform)
        ? current.filter((item) => item !== platform)
        : [...current, platform]
    ));
  }, []);

  const publishReelSocialChannels = useCallback(async (suggestion: EditorialSuggestion, platforms: ReelSocialPlatform[]) => {
    const uniquePlatforms = reelSocialChannels
      .map((channel) => channel.platform)
      .filter((platform) => platforms.includes(platform));
    if (!suggestion.id || !uniquePlatforms.length) {
      showToast('Selecciona al menos una red social.', 'error');
      return;
    }
    setReelPublishingPlatforms(uniquePlatforms);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const failedChannels: string[] = [];
      const publishedChannels: string[] = [];

      for (const platform of uniquePlatforms) {
        const channelLabel = reelSocialChannels.find((channel) => channel.platform === platform)?.label || platform;
        setReelPublishingPlatforms((current) => current.includes(platform) ? current : [...current, platform]);
        try {
          const response = await fetch('/api/portal-social-publish', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              action: 'republish-reel',
              suggestion_id: suggestion.id,
              platform,
              caption: reelSocialCaption.trim() || defaultReelCaption(suggestion),
            }),
          });
          const payload = await response.json().catch(() => null) as { success?: boolean; error?: string; suggestion?: Record<string, unknown> } | null;
          if (payload?.suggestion) {
            const updated = mapEditorialSuggestion(payload.suggestion);
            setEditorialSuggestions((current) => current.map((item) => item.id === updated.id ? updated : item));
            setSocialMediaReel(updated);
          }
          if (!response.ok || payload?.success === false) {
            failedChannels.push(`${channelLabel}: ${payload?.error || 'El canal devolvió un error.'}`);
          } else {
            publishedChannels.push(channelLabel);
          }
        } catch (error) {
          failedChannels.push(`${channelLabel}: ${error instanceof Error ? error.message : 'No se pudo publicar.'}`);
        } finally {
          setReelPublishingPlatforms((current) => current.filter((item) => item !== platform));
        }
      }

      if (failedChannels.length) {
        showToast(`Publicación parcial. ${failedChannels.join(' ')}`, 'error');
      } else {
        showToast(publishedChannels.length > 1 ? 'Publicaciones sociales de vídeos concluidas.' : `${publishedChannels[0] || 'Red social'}: publicación concluida.`);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo publicar el reel.', 'error');
      await loadEditorialMetrics();
    } finally {
      setReelPublishingPlatforms([]);
    }
  }, [loadEditorialMetrics, reelSocialCaption, showToast]);

  const deleteGeneratedReel = useCallback(async (suggestion: EditorialSuggestion) => {
    if (!isAdmin || !suggestion.id || reelDeletingIds.includes(suggestion.id)) return;
    setReelDeletingIds((current) => [...new Set([...current, suggestion.id])]);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      const response = await fetch('/api/editorial-suggestion', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: suggestion.id, action: 'delete_reel' }),
      });
      const payload = await response.json().catch(() => null) as { ok?: boolean; error?: string; deleted?: boolean; suggestion?: Record<string, unknown> } | null;
      if (!response.ok || payload?.error) throw new Error(payload?.error || 'No se pudo eliminar el vídeo.');

      if (payload?.deleted) {
        setEditorialSuggestions((current) => current.filter((item) => item.id !== suggestion.id));
      } else if (payload?.suggestion) {
        const updated = mapEditorialSuggestion(payload.suggestion);
        setEditorialSuggestions((current) => current.map((item) => item.id === updated.id ? updated : item));
      } else {
        setEditorialSuggestions((current) => current.filter((item) => item.id !== suggestion.id));
      }
      if (socialMediaReel?.id === suggestion.id) closeReelSocialPanel();
      showToast('Vídeo eliminado.');
      await loadEditorialMetrics();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo eliminar el vídeo.', 'error');
    } finally {
      setReelDeletingIds((current) => current.filter((id) => id !== suggestion.id));
    }
  }, [closeReelSocialPanel, isAdmin, loadEditorialMetrics, reelDeletingIds, showToast, socialMediaReel?.id]);

  const confirmDeleteGeneratedReel = useCallback((suggestion: EditorialSuggestion) => {
    if (!isAdmin) return;
    setReelActionMenuId(null);
    openConfirmDialog({
      title: '¿Eliminar vídeo?',
      description: 'El vídeo saldrá de la lista del Studio. Si el archivo está en el almacenamiento del portal, también se intentará borrar el MP4.',
      detail: cleanReelDisplayTitle(suggestion),
      confirmLabel: 'Eliminar',
      tone: 'danger',
      onConfirm: () => deleteGeneratedReel(suggestion),
    });
  }, [deleteGeneratedReel, isAdmin, openConfirmDialog]);

  const loadAccountInteractions = useCallback(async (profileId: string) => {
    const { data } = await supabase.rpc('get_public_account_interactions', {
      p_profile_id: profileId,
    });
    setAccountInteractions(((data || []) as AccountInteraction[]).slice(0, 30));
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        const { data } = await withAccountTimeout(supabase.auth.getSession(), 6500, 'account_session_timeout');
        let sessionUser = data.session?.user || null;
        const appSessionUser = await withAccountTimeout(fetchFormiAppSessionUser(), 3500, 'formi_app_session_timeout').catch(() => null);
        const appSessionRole = normalizeFormiPortalRole(appSessionUser?.role);

        if (appSessionUser && appSessionRole) {
          const shouldRefreshPortalSession = !sessionUser || metadataFormiRole(sessionUser) !== appSessionRole;
          const syncedUser = await withAccountTimeout(
            ensurePortalSupabaseSessionFromFormiApp({ force: shouldRefreshPortalSession }),
            6500,
            'portal_session_sync_timeout',
          ).catch(() => null);
          if (syncedUser) sessionUser = syncedUser;
        } else if (!sessionUser) {
          sessionUser = await withAccountTimeout(
            ensurePortalSupabaseSessionFromFormiApp(),
            6500,
            'portal_session_timeout',
          ).catch(() => null);
        }

        if (!sessionUser) {
          if (appSessionUser && appSessionRole) {
            const appUser = userFromFormiAppSession(appSessionUser);
            const sharedProfile = profileFromFormiRole(appUser, appSessionRole, appSessionUser);

            setAuthenticated(true);
            setAuthUser(null);
            setProfile(sharedProfile);
            setProfileDraft(profileToDraft(sharedProfile));
            setOtpVerified(true);
            setSessionChecked(true);
            setLoading(false);

            try {
              await withAccountTimeout(loadAccountInteractions(sharedProfile.id), 5000, 'account_interactions_timeout');
            } catch {
              setAccountInteractions([]);
            }
            if (sharedProfile.role !== 'reader') await loadPosts(sharedProfile);
            return;
          }

          setAuthenticated(false);
          setAuthUser(null);
          setSessionChecked(true);
          setLoading(false);
          return;
        }

        setAuthenticated(true);
        setAuthUser(sessionUser);
        const formiProfile = await fetchFormiAccountProfile(sessionUser);
        const legacyProfile = formiProfile ? null : await withAccountTimeout(fetchEditorialProfile(sessionUser.id), 6500, 'editorial_profile_timeout').catch(() => null);
        const profileData = formiProfile || legacyProfile;

        if (!profileData?.active || profileData.role === 'reader') {
          const readerProfile = await withAccountTimeout(fetchReaderAccountProfile(sessionUser), 6500, 'reader_profile_timeout');
          setProfile(readerProfile);
          setProfileDraft(profileToDraft(readerProfile));
          setOtpVerified(!readerProfile.two_factor_enabled || Boolean(markEditorialOtpVerifiedLocally()));
          const requestedTab = getAccountTabFromUrl(initialAccountUrlRef.current.pathname, initialAccountUrlRef.current.search);
          setActiveTab(requestedTab && canAccessAccountTab(requestedTab, readerProfile) ? requestedTab : 'profile');
          setSessionChecked(true);
          setLoading(false);
          await withAccountTimeout(loadAccountInteractions(readerProfile.id), 5000, 'account_interactions_timeout').catch(() => setAccountInteractions([]));
          return;
        }

        let resolvedProfile = profileData as EditorialProfile;
        if (!resolvedProfile.invite_accepted_at) {
          const acceptedAt = new Date().toISOString();
          const { data: acceptedProfile } = await withAccountTimeout(supabase
            .from('editorial_profiles')
            .update({ invite_accepted_at: acceptedAt })
            .eq('id', sessionUser.id)
            .is('invite_accepted_at', null)
            .select(editorialProfileFields)
            .maybeSingle(), 6500, 'invite_accept_timeout').catch(() => ({ data: null } as const));
          resolvedProfile = normalizeEditorialProfileRow(acceptedProfile) || { ...resolvedProfile, invite_accepted_at: acceptedAt };
        }

        setProfile(resolvedProfile);
        setProfileDraft(profileToDraft(resolvedProfile));
        const verifiedUntil = markEditorialOtpVerifiedLocally();
        setOtpVerified(!resolvedProfile.two_factor_enabled || Boolean(verifiedUntil));
        setSessionChecked(true);
        setLoading(false);
        await withAccountTimeout(loadAccountInteractions(resolvedProfile.id), 5000, 'account_interactions_timeout').catch(() => setAccountInteractions([]));
        await loadPosts(resolvedProfile);
      } catch (initError) {
        console.error('account init failed', initError);
        setAuthenticated(false);
        setAuthUser(null);
        setProfile(null);
        setProfileDraft(profileToDraft(null));
        setError('No se pudo cargar la cuenta ahora. Actualiza la página o vuelve a iniciar sesión.');
        setSessionChecked(true);
        setLoading(false);
      }
    };

    init();
  }, [loadAccountInteractions, loadPosts]);

  useEffect(() => {
    if (isFormRoute || !profile) return;
    const requestedTab = getAccountTabFromUrl(location.pathname, location.search);
    const requestedStudioPanel = getStudioPanelTabFromUrl(location.pathname, location.search);
    const fallbackTab = getDefaultAccountTab(profile);
    const nextTab = requestedTab && canAccessAccountTab(requestedTab, profile) ? requestedTab : fallbackTab;

    setActiveTab((currentTab) => (currentTab === nextTab ? currentTab : nextTab));
    if (nextTab === 'studio' && requestedStudioPanel) {
      setRadarPanelTab((currentPanel) => (currentPanel === requestedStudioPanel ? currentPanel : requestedStudioPanel));
    }
    if (requestedTab && nextTab !== requestedTab) {
      navigate(getAccountTabUrl(nextTab), { replace: true });
    }
  }, [isFormRoute, location.pathname, location.search, navigate, profile]);

  useEffect(() => {
    if (!otpVerified || !profile) return;
    void loadEditorialMetrics();
    void loadTeamMembers();
  }, [loadEditorialMetrics, loadTeamMembers, otpVerified, profile, showToast]);

  useEffect(() => {
    if (isFormRoute || loading || !otpVerified || !profile) return;
    if (activeTab === 'posts' || activeTab === 'review') {
      void loadPosts(profile, { silent: true });
      return;
    }
    if (activeTab === 'studio' || activeTab === 'analytics') {
      void loadEditorialMetrics();
    }
  }, [activeTab, isFormRoute, loadEditorialMetrics, loadPosts, loading, otpVerified, profile]);

  useEffect(() => {
    if (!otpVerified || !authUser) return;
    void loadNotificationPreferences(authUser);
  }, [authUser, loadNotificationPreferences, otpVerified]);

  useEffect(() => {
    if (!isMobileViewport || (activeTab !== 'posts' && activeTab !== 'review')) return;
    const scroller = postTableScrollRef.current;
    if (!scroller) return;

    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;
    let lockedAxis: 'x' | 'y' | null = null;
    let animationFrame = 0;
    const lockThreshold = 8;

    const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        lockedAxis = null;
        return;
      }
      const touch = event.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      startLeft = scroller.scrollLeft;
      startTop = scroller.scrollTop;
      lockedAxis = null;
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      const deltaX = touch.clientX - startX;
      const deltaY = touch.clientY - startY;

      if (!lockedAxis) {
        if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < lockThreshold) return;
        lockedAxis = Math.abs(deltaX) > Math.abs(deltaY) * 1.1 ? 'x' : 'y';
      }

      if (lockedAxis === 'x') {
        event.preventDefault();
        const maxLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
        scroller.scrollLeft = clamp(startLeft - deltaX, 0, maxLeft);
        scroller.scrollTop = startTop;
        return;
      }

      if (!animationFrame) {
        animationFrame = window.requestAnimationFrame(() => {
          scroller.scrollLeft = startLeft;
          animationFrame = 0;
        });
      }
    };

    const clearLock = () => {
      lockedAxis = null;
    };

    scroller.addEventListener('touchstart', handleTouchStart, { passive: true });
    scroller.addEventListener('touchmove', handleTouchMove, { passive: false });
    scroller.addEventListener('touchend', clearLock);
    scroller.addEventListener('touchcancel', clearLock);

    return () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      scroller.removeEventListener('touchstart', handleTouchStart);
      scroller.removeEventListener('touchmove', handleTouchMove);
      scroller.removeEventListener('touchend', clearLock);
      scroller.removeEventListener('touchcancel', clearLock);
    };
  }, [activeTab, filteredPosts.length, isMobileViewport, loading, pendingReviewPosts.length]);

  useEffect(() => {
    if (!otpVerified || loading) return;
    const formHydrationKey = isCreatingPost ? 'new' : postId ? `post:${postId}` : '';

    if (formHydrationKey && formHydrationKeyRef.current === formHydrationKey && editingRef.current) {
      return;
    }

    if (isCreatingPost) {
      formHydrationKeyRef.current = formHydrationKey;
      setEditing({
        ...emptyForm,
        authorName: profile?.display_name || emptyForm.authorName,
        authorId: profile?.id || '',
        isBreaking: false,
        isFeatured: true,
      });
      setFormSocialPublish(defaultFormSocialPublish);
      setLastSavedPost(null);
      setToast(null);
      setMessage('');
      setMobilePostFormTab('content');
      return;
    }

    if (postId) {
      if (saving) return;
      const post = posts.find((item) => item.id === postId || item.slug === postId);
      if (post) {
        formHydrationKeyRef.current = formHydrationKey;
        setEditing(postToForm(post));
        setFormSocialPublish(formSocialPublishFromPost(post));
        setLastSavedPost(null);
        setToast(null);
        setMessage('');
        setMobilePostFormTab('content');
        return;
      }
      let cancelled = false;
      void (async () => {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        let query = supabase
          .from('posts')
          .select('*')
          .limit(1);
        query = isUuidLike(postId) ? query.eq('id', postId) : query.eq('slug', postId);
        const { data } = await query
          .maybeSingle();
        if (cancelled) return;
        if (data) {
          const loadedPost = data as DatabasePost;
          formHydrationKeyRef.current = formHydrationKey;
          setEditing(postToForm(loadedPost));
          setFormSocialPublish(formSocialPublishFromPost(loadedPost));
          setLastSavedPost(null);
          setToast(null);
          setMessage('');
          setMobilePostFormTab('content');
          return;
        }
        formHydrationKeyRef.current = '';
        setEditing(null);
        setLastSavedPost(null);
        setToast(null);
        showToast('Post no encontrado.', 'error');
      })();
      return () => { cancelled = true; };
    }

    formHydrationKeyRef.current = '';
    setEditing(null);
    setFormSocialPublish(defaultFormSocialPublish);
    setLastSavedPost(null);
    setToast(null);
  }, [isCreatingPost, loading, otpVerified, postId, posts, profile, saving, showToast]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

	  const sendOtp = useCallback(async () => {
	    setOtpLoading(true);
	    setError('');
	    setMessage('');
	    try {
		      await invokeEditorialFunction('send-editorial-login-code', { purpose: 'login' }, 'No se pudo enviar el código ahora. Intenta reenviarlo en unos instantes.');
	      setMessage('Código enviado para o email da conta.');
	      setOtpCooldown(60);
	    } catch {
	      setError('No se pudo enviar el código ahora. Intenta reenviarlo en unos instantes.');
	    } finally {
	      setOtpLoading(false);
	    }
  }, []);

  useEffect(() => {
    if (!sessionChecked || !authenticated || otpVerified || otpAutoSent) return;
    setOtpAutoSent(true);
    void sendOtp();
  }, [authenticated, otpAutoSent, otpVerified, sendOtp, sessionChecked]);

	  useEffect(() => {
	    if (otpCooldown <= 0) return;
	    const timeout = window.setTimeout(() => setOtpCooldown((current) => Math.max(0, current - 1)), 1000);
	    return () => window.clearTimeout(timeout);
	  }, [otpCooldown]);

  useEffect(() => {
    if (securityOtpCooldown <= 0) return;
    const timeout = window.setTimeout(() => setSecurityOtpCooldown((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearTimeout(timeout);
  }, [securityOtpCooldown]);

  const verifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    setOtpLoading(true);
    setError('');
    setMessage('');
    try {
      const { data, error: verifyError } = await supabase.functions.invoke('verify-editorial-login-code', {
        body: { code: otpCode },
      });
      if (verifyError || !data?.success) {
        setError(data?.error || 'Código inválido.');
      } else {
        localStorage.setItem('formi_editorial_verified_until', data.verified_until);
        setOtpVerified(true);
        setMessage('');
        await loadPosts();
      }
    } finally {
      setOtpLoading(false);
    }
  };

  const signOut = async () => {
    localStorage.removeItem('formi_editorial_verified_until');
    await supabase.auth.signOut();
    navigate('/login');
  };

  const uploadPostImage = async (file: File, options: { cover?: boolean } = {}) => {
    setUploading(true);
    setError('');
    try {
      const webp = await imageToWebp(file, options);
      const path = `editorial/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${slugifyNewsTitle(webp.name)}`;
      const { error: uploadError } = await supabase.storage.from('post-images').upload(path, webp, {
        cacheControl: '31536000',
        contentType: 'image/webp',
        upsert: false,
      });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from('post-images').getPublicUrl(path);
      return data.publicUrl;
    } catch {
      showToast('No se pudo subir la imagen.', 'error');
      throw new Error('Error al subir la imagen');
    } finally {
      setUploading(false);
    }
  };

  const uploadManualSuggestionAttachment = async (file: File) => {
    if (!isAdmin) {
      showToast('Solo un administrador puede subir anexos en Studio.', 'error');
      return;
    }
    if (manualSuggestionBusy) {
      showToast('Espera a que termine la pauta anterior.', 'error');
      return;
    }
    const pendingUploadId = crypto.randomUUID();
    const pendingKind = isVideoAttachment(file)
      ? 'video/mp4'
      : isHeicAttachment(file)
        ? 'image/jpeg'
        : file.type || file.name.split('.').pop() || 'archivo';
    const formatUploadError = (stage: string, detail?: unknown) => {
      const message = String(detail || '').trim();
      if (/exceeded the maximum allowed size|maximum allowed size|file size|size limit/i.test(message)) {
        return `${stage}: el archivo supera el límite global actual de Supabase Storage.`;
      }
      return message ? `${stage}: ${message}` : stage;
    };
    let uploadCompleted = false;
    const setPendingUploadState = (label: string, status: ManualSuggestionPendingUpload['status'] = 'pending') => {
      setManualSuggestionPendingUploads((current) => current.map((item) => (
        item.id === pendingUploadId ? { ...item, label, status } : item
      )));
    };
    setManualSuggestionPendingUploads((current) => [
      ...current,
      {
        id: pendingUploadId,
        name: file.name,
        kind: pendingKind,
        label: '',
        status: 'pending',
      },
    ]);
    setManualSuggestionSaving(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');

      if (isVideoAttachment(file)) {
        let uploadFile = file;
        if (file.size > studioStorageUploadLimitBytes) {
          setPendingUploadState('Optimizando vídeo antes de subir...');
          showToast('El vídeo supera el límite del almacenamiento. Lo estoy optimizando antes de subirlo.', 'success');
          uploadFile = await compressVideoForStudioUpload(file, manualSuggestionForm.contentKind);
          setPendingUploadState(`Vídeo optimizado (${Math.max(1, Math.round(uploadFile.size / 1024 / 1024))} MB). Subiendo...`);
        }
        const rawUploadResponse = await fetch('/api/editorial-suggestion', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            action: 'create_raw_upload',
            fileName: uploadFile.name,
            contentType: uploadFile.type || 'video/octet-stream',
            fileSize: uploadFile.size,
          }),
        });
        const rawUploadPayload = await rawUploadResponse.json().catch(() => null) as { ok?: boolean; bucket?: string; path?: string; token?: string; error?: string } | null;
        if (!rawUploadResponse.ok || !rawUploadPayload?.ok || !rawUploadPayload.bucket || !rawUploadPayload.path || !rawUploadPayload.token) {
          throw new Error(formatUploadError('Vídeo - no se pudo preparar el upload', rawUploadPayload?.error));
        }

        const rawUpload = await supabase.storage
          .from(rawUploadPayload.bucket)
          .uploadToSignedUrl(rawUploadPayload.path, rawUploadPayload.token, uploadFile, {
            contentType: 'application/octet-stream',
          });
        if (rawUpload.error) throw new Error(formatUploadError('Vídeo - no se pudo subir el archivo', rawUpload.error.message));

        setPendingUploadState('Convirtiendo a MP4 1080x1920...');
        showToast('Vídeo cargado. Convirtiendo a MP4 1080x1920...', 'success');
        const convertResponse = await fetch('/api/editorial-suggestion', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            action: 'convert_uploaded_video',
            path: rawUploadPayload.path,
            fileName: uploadFile.name,
            contentType: uploadFile.type || 'video/octet-stream',
            target: formContentKindHasVideo(manualSuggestionForm.contentKind) ? 'vertical' : 'auto',
          }),
        });
        const videoPayload = await convertResponse.json().catch(() => null) as { ok?: boolean; publicUrl?: string; fileName?: string; contentType?: string; width?: number; height?: number; error?: string } | null;
        if (!convertResponse.ok || !videoPayload?.ok || !videoPayload.publicUrl) {
          throw new Error(formatUploadError('Vídeo - no se pudo convertir a MP4', videoPayload?.error));
        }
        const nextAttachment = {
          url: videoPayload.publicUrl || '',
          name: videoPayload.fileName || file.name.replace(/\.[^.]+$/, '.mp4'),
          kind: videoPayload.contentType || 'video/mp4',
        };
        setManualSuggestionForm((current) => ({
          ...current,
          attachmentUrl: current.attachmentUrl || nextAttachment.url,
          attachmentName: current.attachmentName || nextAttachment.name,
          attachmentKind: current.attachmentKind || nextAttachment.kind,
          attachments: [...current.attachments, nextAttachment],
        }));
        showToast(`Vídeo convertido a ${videoPayload.width || 1080}x${videoPayload.height || 1920}.`, 'success');
        uploadCompleted = true;
        return;
      }

      if (isHeicAttachment(file)) {
        const rawUploadResponse = await fetch('/api/editorial-suggestion', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            action: 'create_raw_upload',
            fileName: file.name,
            contentType: file.type || 'image/heic',
            fileSize: file.size,
          }),
        });
        const rawUploadPayload = await rawUploadResponse.json().catch(() => null) as { ok?: boolean; bucket?: string; path?: string; token?: string; error?: string } | null;
        if (!rawUploadResponse.ok || !rawUploadPayload?.ok || !rawUploadPayload.bucket || !rawUploadPayload.path || !rawUploadPayload.token) {
          throw new Error(formatUploadError('HEIC - no se pudo preparar el upload', rawUploadPayload?.error));
        }

        const rawUpload = await supabase.storage
          .from(rawUploadPayload.bucket)
          .uploadToSignedUrl(rawUploadPayload.path, rawUploadPayload.token, file, {
            contentType: 'application/octet-stream',
          });
        if (rawUpload.error) throw new Error(formatUploadError('HEIC - no se pudo subir el archivo', rawUpload.error.message));

        setPendingUploadState('Convirtiendo imagen...');
        const convertResponse = await fetch('/api/editorial-suggestion', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            action: 'convert_uploaded_image',
            path: rawUploadPayload.path,
            fileName: file.name,
            contentType: file.type || 'image/heic',
          }),
        });
        const heicPayload = await convertResponse.json().catch(() => null) as { ok?: boolean; publicUrl?: string; fileName?: string; contentType?: string; error?: string } | null;
        if (!convertResponse.ok || !heicPayload?.ok || !heicPayload.publicUrl) {
          throw new Error(formatUploadError('HEIC - no se pudo convertir a JPG', heicPayload?.error));
        }
        const nextAttachment = {
          url: heicPayload.publicUrl || '',
          name: heicPayload.fileName || file.name.replace(/\.[^.]+$/, '.jpg'),
          kind: heicPayload.contentType || 'image/jpeg',
        };
        setManualSuggestionForm((current) => ({
          ...current,
          attachmentUrl: current.attachmentUrl || nextAttachment.url,
          attachmentName: current.attachmentName || nextAttachment.name,
          attachmentKind: current.attachmentKind || nextAttachment.kind,
          attachments: [...current.attachments, nextAttachment],
        }));
        showToast('Anexo HEIC convertido y cargado.', 'success');
        uploadCompleted = true;
        return;
      }

      const uploadResponse = await fetch('/api/editorial-suggestion', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'create_upload',
          fileName: file.name,
          contentType: file.type || 'application/octet-stream',
          fileSize: file.size,
        }),
      });
      const uploadPayload = await uploadResponse.json().catch(() => null) as { ok?: boolean; bucket?: string; path?: string; token?: string; publicUrl?: string; error?: string } | null;
      if (!uploadResponse.ok || !uploadPayload?.ok || !uploadPayload.bucket || !uploadPayload.path || !uploadPayload.token || !uploadPayload.publicUrl) {
        throw new Error(formatUploadError('Anexo - no se pudo preparar el upload', uploadPayload?.error));
      }

      setPendingUploadState('Guardando archivo...');
      const { error: uploadError } = await supabase.storage
        .from(uploadPayload.bucket)
        .uploadToSignedUrl(uploadPayload.path, uploadPayload.token, file, {
          contentType: file.type || 'application/octet-stream',
        });
      if (uploadError) throw new Error(formatUploadError('Anexo - no se pudo subir el archivo', uploadError.message));
      const nextAttachment = {
        url: uploadPayload.publicUrl || '',
        name: file.name,
        kind: file.type || file.name.split('.').pop() || 'archivo',
      };
      setManualSuggestionForm((current) => ({
        ...current,
        attachmentUrl: current.attachmentUrl || nextAttachment.url,
        attachmentName: current.attachmentName || nextAttachment.name,
        attachmentKind: current.attachmentKind || nextAttachment.kind,
        attachments: [...current.attachments, nextAttachment],
      }));
      showToast('Anexo cargado para la pauta.', 'success');
      uploadCompleted = true;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'No se pudo subir el anexo de la pauta.';
      setPendingUploadState(errorMessage.slice(0, 90), 'error');
      showToast(errorMessage, 'error');
    } finally {
      if (uploadCompleted) {
        setManualSuggestionPendingUploads((current) => current.filter((item) => item.id !== pendingUploadId));
      }
      setManualSuggestionSaving(false);
    }
  };

  const removeManualSuggestionAttachment = async (index: number) => {
    const attachment = manualSuggestionForm.attachments[index];
    if (!attachment || manualSuggestionBusy) return;
    setManualSuggestionRemovingUrls((current) => [...current, attachment.url]);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sesión ausente.');
      const response = await fetch('/api/editorial-suggestion', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'delete_attachment',
          url: attachment.url,
        }),
      });
      const payload = await response.json().catch(() => null) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || 'No se pudo eliminar el anexo.');
      setManualSuggestionForm((current) => {
        const attachments = current.attachments.filter((_, itemIndex) => itemIndex !== index);
        return {
          ...current,
          attachments,
          attachmentUrl: attachments[0]?.url || '',
          attachmentName: attachments[0]?.name || '',
          attachmentKind: attachments[0]?.kind || '',
        };
      });
      showToast('Anexo eliminado.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo eliminar el anexo.', 'error');
    } finally {
      setManualSuggestionRemovingUrls((current) => current.filter((url) => url !== attachment.url));
    }
  };

  const handleUpload = async (file: File) => {
    const publicUrl = await uploadPostImage(file, { cover: true }).catch(() => '');
    if (publicUrl) setEditing((current) => current ? { ...current, imageUrl: publicUrl } : current);
  };

  const confirmSavePost = (event?: React.FormEvent, action: SaveAction = 'primary') => {
    event?.preventDefault();
    if (!editing) return;

    const selectedPublishedAt = fromInputDate(editing.publishedAt);
    const selectedIsFuture = Boolean(selectedPublishedAt && new Date(selectedPublishedAt).getTime() > Date.now());
    let nextLabel = 'Guardar cambios';
    let description = 'Los cambios se guardarán en el panel editorial.';
    let tone: ConfirmDialogState['tone'] = 'primary';

    if (action === 'draft') {
      nextLabel = 'Guardar borrador';
      description = 'El contenido se guardará como borrador y no aparecerá en el portal.';
    } else if (isPartner) {
      nextLabel = 'Enviar a aprobación';
      description = 'El contenido quedará en cola para que un administrador lo revise antes de publicar.';
      tone = 'warning';
    } else if (!editing.id && selectedIsFuture) {
      nextLabel = 'Programar publicación';
      description = `La noticia se publicará automáticamente el ${formatScheduleValue(editing.publishedAt)}.`;
      tone = 'warning';
    } else if (!editing.id) {
      nextLabel = 'Publicar';
      description = 'La noticia se publicará ahora en el portal y podrá activar los envíos automáticos.';
      tone = 'warning';
    } else if (editing.status === 'published') {
      nextLabel = 'Actualizar publicación';
      description = 'La noticia publicada se actualizará en el portal.';
      tone = 'warning';
    } else if (editing.status === 'scheduled') {
      nextLabel = 'Atualizar agendamento';
      description = 'Se actualizarán la programación y el contenido de la noticia.';
      tone = 'warning';
    }

    openConfirmDialog({
      title: `${nextLabel}?`,
      description,
      detail: editing.title.trim() || 'Post sem título',
      confirmLabel: nextLabel,
      tone,
      onConfirm: async () => {
        setConfirmDialog(null);
        setConfirmCurrentPassword('');
        await savePost(undefined, action);
        return false;
      },
    });
  };

  const savePost = async (event?: React.FormEvent, action: SaveAction = 'primary') => {
    event?.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError('');
    setMessage('');

    try {
      const previousPost = editing.id ? posts.find((post) => post.id === editing.id) : null;
      const existingPostSlug = String(editing.slug || previousPost?.slug || '').trim();
      const keepExistingSlug = Boolean(editing.id && existingPostSlug);
      const baseSlug = keepExistingSlug ? existingPostSlug : slugifyNewsTitle(editing.title);
      const existingSlugs = new Set(posts.filter((post) => post.id !== editing.id).map((post) => post.slug));
      let slug = baseSlug;
      let suffix = 2;
      while (!keepExistingSlug && existingSlugs.has(slug)) {
        const ending = `-${suffix}`;
        slug = `${baseSlug.slice(0, Math.max(1, 110 - ending.length))}${ending}`;
        suffix += 1;
      }
      const selectedPublishedAt = fromInputDate(editing.publishedAt);
      const selectedIsFuture = Boolean(selectedPublishedAt && new Date(selectedPublishedAt).getTime() > Date.now());
      let resolvedStatus: PostStatus;
      const profileAllowedCategories = (profile?.allowed_categories || []).map((value) => String(value || '').trim()).filter(Boolean);
      const requiresApproval = !isAdmin && (profile?.requires_approval !== false || profile?.can_publish_direct !== true);

      if (!isAdmin && profileAllowedCategories.length > 0 && !profileAllowedCategories.includes(editing.category)) {
        showToast('Tu acceso no permite publicar en esta categoría.', 'error');
        setSaving(false);
        return;
      }

      if (requiresApproval) {
        resolvedStatus = action === 'draft' ? 'draft' : 'pending_review';
      } else if (!editing.id) {
        resolvedStatus = action === 'draft'
          ? 'draft'
          : selectedIsFuture
            ? 'scheduled'
            : 'published';
      } else if (action === 'draft') {
        resolvedStatus = 'draft';
      } else {
        resolvedStatus = editing.status;
        if (resolvedStatus === 'published' && selectedIsFuture) resolvedStatus = 'scheduled';
      }

      if (resolvedStatus === 'scheduled') {
        if (!selectedPublishedAt) {
          showToast('Indica fecha y hora para programar la publicación.', 'error');
          setSaving(false);
          return;
        }
        if (new Date(selectedPublishedAt).getTime() <= Date.now()) {
          showToast('A data de agendamento precisa ser futura.', 'error');
          setSaving(false);
          return;
        }
      }
      const previousMeta = previousPost?.editorial_meta && typeof previousPost.editorial_meta === 'object'
        ? previousPost.editorial_meta as Record<string, unknown>
        : {};
      const publishedAt = resolvedStatus === 'published'
        ? (selectedPublishedAt || new Date().toISOString())
        : selectedPublishedAt;
      const latestContentText = contentEditorRef.current?.getMarkdown() || editing.contentText;
      const content = markdownToContentBlocks(latestContentText);
      const isExistingPost = Boolean(editing.id);
      const selectedAuthor = isAdmin && editing.sourceKind !== 'automation'
        ? authorOptions.find((author) => author.id === editing.authorId)
        : null;
      const isEditorialDeskAuthor = isAdmin && editing.sourceKind !== 'automation' && !editing.authorId;
      const currentUserAuthorName = profile?.display_name || editing.authorName.trim() || 'Redacción';
      const resolvedIsBreaking = isAdmin ? editing.isBreaking : false;
      const resolvedIsFeatured = isAdmin ? editing.isFeatured : false;
      const publicationChannelsPreference = buildArticlePublicationChannelsPreference(formSocialPublish, resolvedIsFeatured, resolvedIsBreaking);
      const normalizedReferences = normalizeEditorialReferences(editing.references);
      const resolvedAuthorName = editing.sourceKind === 'automation'
        ? 'Redacción'
        : isEditorialDeskAuthor
          ? 'Redacción'
        : isAdmin
          ? selectedAuthor?.display_name || editing.authorName.trim() || previousPost?.author_name || currentUserAuthorName
          : isExistingPost
            ? previousPost?.author_name || currentUserAuthorName
            : currentUserAuthorName;
      const resolvedAuthorId = editing.sourceKind === 'automation'
        ? null
        : isEditorialDeskAuthor
          ? null
        : isAdmin
          ? selectedAuthor?.id || editing.authorId || previousPost?.author_id || null
          : isExistingPost
            ? previousPost?.author_id || profile?.id || null
            : profile?.id || null;
      const resolvedImageAlt = editing.imageAlt.trim() || editing.title.trim();
      const resolvedImageCaption = editing.imageCaption.trim() || null;
      const primaryReference = normalizedReferences[0] || null;
      const payload = {
        slug,
        title: editing.title.trim(),
        subtitle: editing.subtitle.trim() || null,
        summary: editing.summary.trim(),
        content,
        category: editing.category,
        tags: tagsFromText(editing.tagsText),
        image_url: editing.imageUrl.trim(),
        image_alt: resolvedImageAlt,
        image_caption: resolvedImageCaption,
        author_name: resolvedAuthorName,
        author_id: resolvedAuthorId,
        source_kind: editing.sourceKind,
        status: resolvedStatus,
        is_breaking: resolvedIsBreaking,
        is_featured: resolvedIsFeatured,
        published_at: publishedAt,
        editorial_meta: {
          ...previousMeta,
          territory: editing.territory,
          publicationChannels: isAdmin ? publicationChannelsPreference : {},
          sourceGalleryTitle: editing.sourceGalleryTitle.trim() || previousMeta.sourceGalleryTitle || null,
          sourceGalleryImages: editing.sourceGalleryImages.map((url) => String(url || '').trim()).filter(Boolean),
          primarySource: primaryReference?.name || previousMeta.primarySource || null,
          primaryUrl: primaryReference?.url || previousMeta.primaryUrl || null,
          originalLink: previousMeta.originalLink || null,
          consultedSources: normalizedReferences,
        },
        deleted_at: null,
      };

      if (payload.title.length < 8 || payload.title.length > 180) {
        showToast('O título precisa ter entre 8 e 180 caracteres.', 'error');
        setSaving(false);
        return;
      }
      if (payload.summary.length < 20 || payload.summary.length > 600) {
        showToast('O resumo precisa ter entre 20 e 600 caracteres.', 'error');
        setSaving(false);
        return;
      }
      if (payload.content.length === 0) {
        showToast('O texto do post é obrigatório.', 'error');
        setSaving(false);
        return;
      }
      if (!payload.image_url) {
        showToast('Imagem é obrigatória.', 'error');
        setSaving(false);
        return;
      }
      if (['published', 'scheduled', 'pending_review'].includes(payload.status)) {
        const imageIdentity = normalizeImageIdentity(payload.image_url);
        const duplicatedImagePost = posts.find((post) => (
          post.id !== editing.id
          && post.deleted_at === null
          && ['published', 'scheduled', 'pending_review'].includes(post.status)
          && normalizeImageIdentity(post.image_url) === imageIdentity
        ));
        if (duplicatedImagePost) {
          showToast(`Esta imagen ya está en otra noticia: ${duplicatedImagePost.title}. Sube una imagen exclusiva.`, 'error');
          setSaving(false);
          return;
        }
        const imageIsVisible = await verifyImageLoads(payload.image_url);
        if (!imageIsVisible) {
          showToast('La imagen debe estar publicada y visible antes de publicar, programar o enviar a aprobación.', 'error');
          setSaving(false);
          return;
        }
        const coverAspect = await verifyCoverImageAspectRatio(payload.image_url);
        if (!coverAspect.ok) {
          const sizeLabel = coverAspect.width && coverAspect.height ? ` Tamaño actual: ${coverAspect.width}x${coverAspect.height}.` : '';
          showToast(`La imagen principal debe quedar en 16:9 real y tener al menos 960x540.${sizeLabel} Sube la imagen de nuevo para convertirla a 1536x864.`, 'error');
          setSaving(false);
          return;
        }
      }

      const shouldNotifyNewPost = payload.status === 'published'
        && Boolean(payload.published_at && new Date(payload.published_at).getTime() <= Date.now())
        && (!editing.id || previousPost?.status !== 'published');
      let saveResult = editing.id
        ? await supabase.from('posts').update(payload).eq('id', editing.id).select('*').single()
        : await supabase.from('posts').insert(payload).select('*').single();

      if (saveResult.error?.code === '23505' && !editing.id) {
        const retryPayload = { ...payload, slug: `${baseSlug.slice(0, 101)}-${crypto.randomUUID().slice(0, 8)}` };
        saveResult = await supabase.from('posts').insert(retryPayload).select('*').single();
      }

      const { data, error: saveError } = saveResult;
      if (saveError) throw saveError;

      const savedPost = data as DatabasePost;
      const becameFeatured = Boolean(savedPost.is_featured && previousPost?.is_featured !== true);
      const becameBreaking = Boolean(savedPost.is_breaking && previousPost?.is_breaking !== true);
      const selectedSocialPlatforms = articleSocialPlatformsFromFormState(formSocialPublish, Boolean(savedPost.is_featured));
      const selectedArticleVideoChannels = articleVideoChannelsFromFormState(formSocialPublish, Boolean(savedPost.is_breaking));
      const shouldPublishSocial = isAdmin && payload.status === 'published' && selectedSocialPlatforms.length && (!editing.id || formSocialPublish.enabled || becameFeatured);
      const shouldGenerateArticleVideo = isAdmin
        && payload.status === 'published'
        && (formSocialPublish.enabled || becameBreaking)
        && hasArticleVideoChannel(selectedArticleVideoChannels)
        && !postHasPublicVideo(savedPost);
      setLastSavedPost(savedPost);
      setPosts((current) => {
        const exists = current.some((post) => post.id === savedPost.id);
        return exists
          ? current.map((post) => post.id === savedPost.id ? savedPost : post)
          : [savedPost, ...current];
      });
      if (shouldNotifyNewPost || shouldPublishSocial || shouldGenerateArticleVideo) {
        setPostProcessingIds((current) => current.includes(savedPost.id) ? current : [...current, savedPost.id]);
      }
      showToast(
        payload.status === 'published'
          ? 'Noticia publicada correctamente.'
          : payload.status === 'scheduled'
            ? 'Noticia programada correctamente.'
            : payload.status === 'pending_review'
              ? 'Contenido enviado a aprobación.'
              : 'Noticia guardada correctamente.',
        'success',
        savedPost,
      );
      setEditing(null);
      setActiveTab('posts');
      navigate('/conta', { replace: true });

      void (async () => {
        try {
          if (shouldNotifyNewPost) {
            await supabase.functions.invoke('notify-new-post', { body: { post_id: savedPost.id } }).catch(() => null);
          }
          if (shouldPublishSocial) {
            await enqueueSocialChannelsAfterSave(savedPost, selectedSocialPlatforms);
          } else if (shouldNotifyNewPost) {
            await processQueuedSocialChannelsAfterPublish(savedPost.id);
          }
          if (shouldGenerateArticleVideo) {
            await requestArticleVideoGenerationAfterSave(savedPost, selectedArticleVideoChannels);
          }
          await loadPosts();
          await loadEditorialMetrics();
        } finally {
          setPostProcessingIds((current) => current.filter((id) => id !== savedPost.id));
        }
      })();
    } catch (saveError) {
      console.error(saveError);
      showToast(buildSaveErrorMessage(saveError), 'error');
    } finally {
      setSaving(false);
    }
  };

  const deletePost = async (post: DatabasePost) => {
    if (!isAdmin) return;
    setSaving(true);
    setError('');
    try {
      const { error: deleteError } = await supabase
        .from('posts')
        .update({ deleted_at: new Date().toISOString(), status: 'archived' })
        .eq('id', post.id);
      if (deleteError) throw deleteError;
      showToast('Post arquivado com sucesso.');
      await loadPosts();
    } catch {
      showToast('Error al eliminar la noticia.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeletePost = (post: DatabasePost) => {
    if (!isAdmin) return;
    openConfirmDialog({
      title: 'Apagar post?',
      description: 'Essa ação remove o post do portal e arquiva o registro no banco.',
      detail: post.title,
      confirmLabel: 'Apagar',
      tone: 'danger',
      onConfirm: () => deletePost(post),
    });
  };

  const applyBreakingToggle = async (post: DatabasePost) => {
    if (!isAdmin) return;
    setError('');
    const nextValue = !post.is_breaking;
    setPosts((current) => current.map((item) => item.id === post.id ? { ...item, is_breaking: nextValue } : item));
    const { error: updateError } = await supabase
      .from('posts')
      .update({ is_breaking: nextValue })
      .eq('id', post.id);
    if (updateError) {
      setPosts((current) => current.map((item) => item.id === post.id ? { ...item, is_breaking: post.is_breaking } : item));
      showToast('No se pudo cambiar última hora.', 'error');
      return;
    }
    showToast(nextValue ? 'Última hora activada.' : 'Última hora quitada.');
    if (nextValue && post.status === 'published') {
      const updatedPost = { ...post, is_breaking: true };
      setPostProcessingIds((current) => current.includes(post.id) ? current : [...current, post.id]);
      void requestArticleVideoGenerationAfterSave(
        updatedPost,
        articleVideoChannelsFromFormState({ enabled: true, channels: [] }, true),
      )
        .then(() => loadPosts(undefined, { silent: true }))
        .catch((error) => showToast(error instanceof Error ? error.message : 'No se pudo generar el vídeo de última hora.', 'error'))
        .finally(() => setPostProcessingIds((current) => current.filter((id) => id !== post.id)));
    }
  };

  const confirmBreakingToggle = (post: DatabasePost) => {
    if (!isAdmin) return;
    const nextValue = !post.is_breaking;
    openConfirmDialog({
      title: nextValue ? 'Activar última hora?' : 'Quitar última hora?',
      description: nextValue
        ? 'La noticia pasa a aparecer en las áreas de última hora del portal.'
        : 'La noticia deja de aparecer en las áreas de última hora.',
      detail: post.title,
      confirmLabel: nextValue ? 'Activar' : 'Quitar',
      tone: nextValue ? 'warning' : 'primary',
      onConfirm: () => applyBreakingToggle(post),
    });
  };

  const applyFeaturedToggle = async (post: DatabasePost) => {
    if (!isAdmin) return;
    setError('');
    const nextValue = !post.is_featured;
    setPosts((current) => current.map((item) => item.id === post.id ? { ...item, is_featured: nextValue } : item));
    const { error: updateError } = await supabase
      .from('posts')
      .update({ is_featured: nextValue })
      .eq('id', post.id);
    if (updateError) {
      setPosts((current) => current.map((item) => item.id === post.id ? { ...item, is_featured: post.is_featured } : item));
      showToast('No se pudo cambiar el destacado.', 'error');
      return;
    }
    showToast(nextValue ? 'Destacado activado.' : 'Destacado quitado.');
    if (nextValue && post.status === 'published') {
      const updatedPost = { ...post, is_featured: true };
      setPostProcessingIds((current) => current.includes(post.id) ? current : [...current, post.id]);
      void enqueueSocialChannelsAfterSave(updatedPost, ['instagram_feed', 'facebook', 'linkedin'])
        .then(() => loadSocialPublicationStatus(updatedPost).catch(() => null))
        .catch((error) => showToast(error instanceof Error ? error.message : 'No se pudieron poner en cola los canales de destacado.', 'error'))
        .finally(() => setPostProcessingIds((current) => current.filter((id) => id !== post.id)));
    }
  };

  const confirmFeaturedToggle = (post: DatabasePost) => {
    if (!isAdmin) return;
    const nextValue = !post.is_featured;
    openConfirmDialog({
      title: nextValue ? 'Activar destacado?' : 'Quitar destacado?',
      description: nextValue
        ? 'La noticia pasa a ser elegible para las áreas destacadas del portal.'
        : 'La noticia deja de aparecer en las áreas destacadas del portal.',
      detail: post.title,
      confirmLabel: nextValue ? 'Activar' : 'Quitar',
      tone: nextValue ? 'primary' : 'warning',
      onConfirm: () => applyFeaturedToggle(post),
    });
  };

  const resetPostFeatureFlag = async (field: 'is_breaking' | 'is_featured') => {
    if (!isAdmin) return;
    const previousPosts = posts;
    setPosts((current) => current.map((post) => ({ ...post, [field]: false })));
    const { error: resetError } = await supabase
      .from('posts')
      .update({ [field]: false })
      .eq(field, true)
      .is('deleted_at', null);
    if (resetError) {
      setPosts(previousPosts);
      showToast(field === 'is_breaking' ? 'No se pudieron resetear los breakings.' : 'No se pudieron resetear los destacados.', 'error');
      return;
    }
    showToast(field === 'is_breaking' ? 'Breakings reseteados.' : 'Destacados reseteados.');
    await loadPosts(undefined, { silent: true });
  };

  const confirmResetPostFeatureFlag = (field: 'is_breaking' | 'is_featured') => {
    if (!isAdmin) return;
    const isBreaking = field === 'is_breaking';
    openConfirmDialog({
      title: isBreaking ? 'Resetear todos los breakings?' : 'Resetear todos los destacados?',
      description: isBreaking
        ? 'Quita la marca Breaking de todas las noticias del portal.'
        : 'Quita la marca Destacado de todas las noticias del portal.',
      confirmLabel: isBreaking ? 'Resetear breaking' : 'Resetear destacado',
      tone: 'warning',
      onConfirm: () => resetPostFeatureFlag(field),
    });
  };

  const moderatePost = async (post: DatabasePost, decision: 'approve' | 'reject' | 'archive') => {
    if (!isAdmin) return;
    setSaving(true);
    setError('');
    try {
      const hasFutureDate = Boolean(post.published_at && new Date(post.published_at).getTime() > Date.now());
      const nextStatus: PostStatus = decision === 'approve'
        ? hasFutureDate ? 'scheduled' : 'published'
        : decision === 'reject'
          ? 'rejected'
          : 'archived';
      const nextPublishedAt = nextStatus === 'published'
        ? (post.published_at || new Date().toISOString())
        : post.published_at;
      const { data, error: updateError } = await supabase
        .from('posts')
        .update({
          status: nextStatus,
          published_at: nextPublishedAt,
          deleted_at: decision === 'archive' ? new Date().toISOString() : null,
        })
        .eq('id', post.id)
        .select('*')
        .single();
      if (updateError) throw updateError;
      const updatedPost = data as DatabasePost;
      if (nextStatus === 'published') {
        setPostProcessingIds((current) => current.includes(updatedPost.id) ? current : [...current, updatedPost.id]);
      }
      if (nextStatus === 'published') {
        void supabase.functions.invoke('notify-new-post', { body: { post_id: updatedPost.id } })
          .then(() => processQueuedSocialChannelsAfterPublish(updatedPost.id))
          .catch(() => null)
          .finally(() => setPostProcessingIds((current) => current.filter((id) => id !== updatedPost.id)));
      }
      showToast(
        nextStatus === 'published' ? 'Conteúdo aprovado e publicado.' : nextStatus === 'scheduled' ? 'Conteúdo aprovado e agendado.' : 'Conteúdo atualizado.',
        'success',
        updatedPost,
      );
      await loadPosts();
      await loadEditorialMetrics();
    } catch {
      showToast('No se pudo actualizar la revisión del contenido.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const publishScheduledPostNow = async (post: DatabasePost) => {
    if (!canPublish || !['draft', 'scheduled'].includes(post.status)) return;
    setSaving(true);
    setError('');
    try {
      const now = new Date().toISOString();
      const { data, error: updateError } = await supabase
        .from('posts')
        .update({
          status: 'published',
          published_at: now,
          deleted_at: null,
        })
        .eq('id', post.id)
        .select('*')
        .single();
      if (updateError) throw updateError;

      const updatedPost = data as DatabasePost;
      setPosts((current) => current.map((item) => item.id === updatedPost.id ? updatedPost : item));
      setPostProcessingIds((current) => current.includes(updatedPost.id) ? current : [...current, updatedPost.id]);
      showToast('Noticia publicada ahora.', 'success', updatedPost);

      void (async () => {
        try {
          await supabase.functions.invoke('notify-new-post', { body: { post_id: updatedPost.id } }).catch(() => null);
          await processQueuedSocialChannelsAfterPublish(updatedPost.id);
          await loadPosts();
          await loadEditorialMetrics();
        } finally {
          setPostProcessingIds((current) => current.filter((id) => id !== updatedPost.id));
        }
      })();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo publicar ahora.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmPublishScheduledPostNow = (post: DatabasePost) => {
    const isDraft = post.status === 'draft';
    openConfirmDialog({
      title: '¿Publicar ahora?',
      description: isDraft
        ? 'El borrador se publicará inmediatamente en el portal.'
        : 'La noticia dejará de estar programada y se publicará inmediatamente en el portal.',
      detail: post.title,
      confirmLabel: 'Publicar ahora',
      tone: 'warning',
      onConfirm: async () => {
        setConfirmDialog(null);
        setConfirmCurrentPassword('');
        await publishScheduledPostNow(post);
        return false;
      },
    });
  };

  const confirmModeration = (post: DatabasePost, decision: 'approve' | 'reject' | 'archive') => {
    const copy = {
      approve: {
        title: '¿Aprobar contenido?',
        description: post.published_at && new Date(post.published_at).getTime() > Date.now()
          ? 'El contenido se aprobará y quedará programado para la fecha definida.'
          : 'El contenido se aprobará, se publicará en el portal y podrá activar los envíos automáticos.',
        label: 'Aprobar',
        tone: 'warning' as const,
      },
      reject: {
        title: '¿Rechazar contenido?',
        description: 'El contenido vuelve como rechazado y no aparece en el portal.',
        label: 'Rechazar',
        tone: 'danger' as const,
      },
      archive: {
        title: '¿Archivar contenido?',
        description: 'El contenido se retirará de la cola y quedará archivado.',
        label: 'Archivar',
        tone: 'danger' as const,
      },
    }[decision];

    openConfirmDialog({
      title: copy.title,
      description: copy.description,
      detail: post.title,
      confirmLabel: copy.label,
      tone: copy.tone,
      onConfirm: () => moderatePost(post, decision),
    });
  };

  const sendInviteTo = async (invite: Pick<InviteFormState, 'name' | 'email' | 'role' | 'allowedCategories' | 'requiresApproval' | 'canPublishDirect'>) => {
    if (!isAdmin) return;
    setInviteLoading(true);
    setError('');
    setMessage('');
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) throw new Error('Sessão ausente.');
      const response = await fetch('/api/formi-account-team', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          name: invite.name,
          email: invite.email,
          formi_role: invite.role,
          allowed_categories: invite.allowedCategories,
          requires_approval: invite.requiresApproval,
          can_publish_direct: invite.canPublishDirect,
        }),
      });
      const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
      if (!response.ok || payload?.success !== true) throw new Error(String(payload?.error || 'No se pudo enviar la invitación ahora.'));
      setInviteCategoriesTouched(false);
      setInviteForm({ name: '', email: '', role: 'creative_partner', allowedCategories: inviteCategoryOptions, requiresApproval: true, canPublishDirect: false });
      showToast('Invitación enviada. Si el usuario aún no creó la contraseña, aparecerá como pendiente.');
      await loadTeamMembers();
    } catch (inviteError) {
      const safeMessage = inviteError instanceof Error
        ? cleanEditorialFunctionMessage(inviteError.message, 'No se pudo enviar la invitación ahora.')
        : 'No se pudo enviar la invitación ahora.';
      showToast(safeMessage, 'error');
    } finally {
      setInviteLoading(false);
    }
  };

  const confirmSendInvite = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isAdmin) return;
    openConfirmDialog({
      title: '¿Enviar invitación?',
      description: '',
      detail: `${inviteForm.name.trim()} · ${inviteForm.email.trim()} · ${formiAccessLabels[inviteForm.role]}`,
      confirmLabel: 'Invitar',
      tone: 'primary',
      onConfirm: () => sendInviteTo(inviteForm),
    });
  };

  const confirmResendInvite = (member: EditorialProfile) => {
    const inviteRole = memberFormiAccessRole(member);
    openConfirmDialog({
      title: '¿Reenviar invitación?',
      description: '',
      detail: `${member.display_name} · ${member.email}`,
      confirmLabel: 'Reenviar invitación',
      tone: 'primary',
      onConfirm: () => sendInviteTo({
        name: member.display_name,
        email: member.email,
        role: inviteRole,
        allowedCategories: (member.allowed_categories || []).filter(Boolean),
        requiresApproval: member.requires_approval !== false,
        canPublishDirect: member.can_publish_direct === true,
      }),
    });
  };

  const manageTeamMember = async (
    member: EditorialProfile,
    action: EditorialUserAction,
    body: Partial<{ formi_role: FormiAccessRole }> = {},
  ) => {
    if (!isAdmin) return;
    setTeamActionId(member.id);
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) throw new Error('Sessão ausente.');

      const response = await fetch('/api/formi-account-team', {
        method: 'PATCH',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          user_id: member.id,
          formi_user_uid: member.formi_user_uid,
          action,
          ...body,
        }),
      });
      const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
      if (!response.ok) throw new Error(String(payload?.error || 'No se pudo actualizar este acceso ahora.'));
      const successCopy: Record<EditorialUserAction, string> = {
        update_role: 'Tipo de acesso atualizado.',
        revoke_access: 'Acesso editorial removido.',
        restore_access: 'Acesso reativado.',
        delete_account: 'Convite removido.',
      };
      showToast(successCopy[action]);
      await loadTeamMembers();
    } catch (teamError) {
      const safeMessage = teamError instanceof Error
        ? cleanEditorialFunctionMessage(teamError.message, 'No se pudo actualizar este acceso ahora.')
        : 'No se pudo actualizar este acceso ahora.';
      showToast(safeMessage, 'error');
    } finally {
      setTeamActionId(null);
    }
  };

  const confirmChangeTeamRole = (member: EditorialProfile, role: FormiAccessRole) => {
    const currentRole = memberFormiAccessRole(member);
    if (role === currentRole) return;
    openConfirmDialog({
      title: 'Alterar permissão?',
      description: 'O tipo de acesso passa a valer no próximo acesso e também nas regras do portal.',
      detail: `${member.display_name}: ${member.formi_role_label || formiAccessLabels[currentRole]} → ${formiAccessLabels[role]}`,
      confirmLabel: 'Alterar permissão',
      tone: role === 'admin' ? 'warning' : 'primary',
      onConfirm: () => manageTeamMember(member, 'update_role', { formi_role: role }),
    });
  };

  const confirmToggleTeamAccess = (member: EditorialProfile) => {
    openConfirmDialog({
      title: member.active ? 'Revogar acesso?' : 'Reativar acesso?',
      description: member.active
        ? 'A conta AS Noticias permanece registrada, mas sem acesso administrativo ou editorial no portal.'
        : 'A conta volta a poder acessar o portal com permissão editorial.',
      detail: `${member.display_name} · ${member.email}`,
      confirmLabel: member.active ? 'Revogar acesso' : 'Reativar acesso',
      tone: member.active ? 'danger' : 'primary',
      onConfirm: () => manageTeamMember(member, member.active ? 'revoke_access' : 'restore_access'),
    });
  };

  const confirmDeleteTeamMember = (member: EditorialProfile) => {
    openConfirmDialog({
      title: member.formi_user_uid ? 'Remover acesso editorial?' : 'Excluir convite?',
      description: member.formi_user_uid
        ? 'A conta AS Noticias não será excluída. O usuário ficará como leitor/cliente, sem acesso administrativo ou editorial.'
        : 'Esto elimina la invitación pendiente. Los contenidos ya publicados continúan en el portal con el nombre guardado en la noticia.',
      detail: `${member.display_name} · ${member.email}`,
      confirmLabel: member.formi_user_uid ? 'Remover acesso' : 'Excluir convite',
      tone: 'danger',
      onConfirm: () => manageTeamMember(member, 'delete_account'),
    });
  };

  const uploadEditorialAvatar = async (file: File) => {
    if (!profile) return;
    setProfileUploading(true);
    setError('');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Sessão ausente.');
      const webp = await imageToWebp(file);
      const response = await fetch('/api/formi-account-profile', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          fileName: webp.name,
          contentType: webp.type || 'image/webp',
          dataBase64: await fileToBase64(webp),
        }),
      });
      const data = await response.json().catch(() => null) as { avatar_url?: string; error?: string } | null;
      if (!response.ok || !data?.avatar_url) throw new Error(data?.error || 'Error al subir');
      setProfileDraft((current) => ({ ...current, avatar_url: data.avatar_url || '' }));
    } catch {
      showToast('No se pudo subir la foto profesional.', 'error');
    } finally {
      setProfileUploading(false);
      if (profileAvatarInputRef.current) profileAvatarInputRef.current.value = '';
    }
  };

  const saveEditorialProfile = async () => {
    if (!profile) return;
    setProfileSaving(true);
    setError('');
    setMessage('');
    try {
      const nextSlug = normalizePublicSlug(profileDraft.slug || profileDraft.display_name || profile.display_name);
      if (authUser) {
        const data = await updateFormiAccountProfile(authUser, profile, profileDraft);
        setProfile({
          ...data,
          two_factor_enabled: profile.two_factor_enabled,
          two_factor_enabled_at: profile.two_factor_enabled_at,
        });
        setProfileDraft(profileToDraft(data));
        setProfileEditing(false);
        showToast(data.slug === nextSlug ? 'Perfil atualizado.' : `Perfil atualizado. User ajustado para @${data.slug}.`);
        if (data.role !== 'reader') await loadTeamMembers();
        return;
      }

      if (profile.role === 'reader') {
        const buildReaderPayload = (slug: string | null) => ({
          id: profile.id,
          email: profile.email,
          display_name: profileDraft.display_name.trim() || profile.display_name,
          slug,
          avatar_url: profileDraft.avatar_url.trim() || null,
	          bio: profileDraft.bio.trim().slice(0, MAX_PROFILE_BIO_LENGTH) || null,
          website_url: profileDraft.website_url.trim() || null,
          linkedin_url: profileDraft.linkedin_url.trim() || null,
          instagram_url: profileDraft.instagram_url.trim() || null,
          x_url: profileDraft.x_url.trim() || null,
          youtube_url: profileDraft.youtube_url.trim() || null,
        });
        const baseSlug = nextSlug || normalizePublicSlug(profile.display_name) || crypto.randomUUID().slice(0, 8);
        let data: EditorialProfile | null = null;
        let resolvedSlug = baseSlug;
        let lastError: unknown = null;

	        for (let suffix = 1; suffix <= 100; suffix += 1) {
	          const candidateSlug = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
	          let result = await supabase
	            .from('reader_profiles')
	            .upsert(buildReaderPayload(candidateSlug), { onConflict: 'id' })
	            .select(readerAccountProfileFieldsWithSecurity)
	            .single();

          if (result.error) {
            result = await supabase
              .from('reader_profiles')
              .upsert(buildReaderPayload(candidateSlug), { onConflict: 'id' })
              .select(readerAccountProfileFields)
              .single();
          }

	          if (!result.error) {
	            const normalized = normalizeReaderAccountProfileRow(result.data, {
	              id: profile.id,
	              email: profile.email,
	              user_metadata: { display_name: profile.display_name },
	            });
            data = {
              ...normalized,
              two_factor_enabled: typeof (result.data as EditorialProfile)?.two_factor_enabled === 'boolean'
                ? (result.data as EditorialProfile).two_factor_enabled
                : profile.two_factor_enabled,
            };
	            resolvedSlug = candidateSlug;
	            break;
	          }

          lastError = result.error;
          const errorText = `${result.error.code || ''} ${result.error.message || ''} ${result.error.details || ''}`.toLowerCase();
          if (result.error.code !== '23505' && !errorText.includes('duplicate') && !errorText.includes('slug')) {
            throw result.error;
          }
        }

        if (!data) throw lastError || new Error('No se pudo generar un usuario disponible.');
        setProfile(data);
        setProfileDraft(profileToDraft(data));
        setProfileEditing(false);
        showToast(resolvedSlug === nextSlug ? 'Perfil atualizado.' : `Perfil atualizado. User ajustado para @${resolvedSlug}.`);
        return;
      }
      const buildPayload = (slug: string | null) => ({
        display_name: profileDraft.display_name.trim() || profile.display_name,
        slug,
        avatar_url: profileDraft.avatar_url.trim() || null,
        job_title: profileDraft.job_title.trim() || null,
	        bio: profileDraft.bio.trim().slice(0, MAX_PROFILE_BIO_LENGTH) || null,
        website_url: profileDraft.website_url.trim() || null,
        linkedin_url: profileDraft.linkedin_url.trim() || null,
        instagram_url: profileDraft.instagram_url.trim() || null,
        x_url: profileDraft.x_url.trim() || null,
        youtube_url: profileDraft.youtube_url.trim() || null,
        public_email: profileDraft.public_email.trim() || null,
      });

      const baseSlug = nextSlug || normalizePublicSlug(profile.display_name) || crypto.randomUUID().slice(0, 8);
      let data: EditorialProfile | null = null;
      let resolvedSlug = baseSlug;
      let lastError: unknown = null;

	    for (let suffix = 1; suffix <= 100; suffix += 1) {
	        const candidateSlug = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
	        let result = await supabase
	          .from('editorial_profiles')
	          .update(buildPayload(candidateSlug))
	          .eq('id', profile.id)
	          .select(editorialProfileBaseFieldsWithSecurity)
	          .single();

        if (result.error) {
          result = await supabase
            .from('editorial_profiles')
            .update(buildPayload(candidateSlug))
            .eq('id', profile.id)
            .select(editorialProfileBaseFields)
            .single();
        }

	        if (!result.error) {
	          const normalized = normalizeEditorialProfileRow(result.data);
          data = normalized ? {
            ...normalized,
            two_factor_enabled: typeof (result.data as EditorialProfile)?.two_factor_enabled === 'boolean'
              ? (result.data as EditorialProfile).two_factor_enabled
              : profile.two_factor_enabled,
          } : null;
	          resolvedSlug = candidateSlug;
	          break;
	        }

        lastError = result.error;
        const errorText = `${result.error.code || ''} ${result.error.message || ''} ${result.error.details || ''}`.toLowerCase();
        if (result.error.code !== '23505' && !errorText.includes('duplicate') && !errorText.includes('slug')) {
          throw result.error;
        }
      }

      if (!data) throw lastError || new Error('No se pudo generar un usuario disponible.');
      setProfile(data as EditorialProfile);
      setProfileDraft(profileToDraft(data as EditorialProfile));
      setProfileEditing(false);
      showToast(resolvedSlug === nextSlug ? 'Perfil atualizado.' : `Perfil atualizado. User ajustado para @${resolvedSlug}.`);
      await loadTeamMembers();
    } catch {
      showToast('No se pudo guardar el perfil.', 'error');
    } finally {
      setProfileSaving(false);
    }
  };

	  const confirmSaveEditorialProfile = () => {
	    openConfirmDialog({
	      title: '¿Guardar perfil?',
	      description: hasEditorialAccess
	        ? 'Estos datos aparecen públicamente en el perfil del autor y en las noticias firmadas por esta cuenta.'
	        : 'Esses dados aparecem publicamente no seu perfil AS Noticias.',
	      detail: `@${normalizePublicSlug(profileDraft.slug || profileDraft.display_name || profile?.display_name || 'perfil')}`,
	      confirmLabel: 'Guardar perfil',
      tone: 'primary',
	      onConfirm: saveEditorialProfile,
	    });
	  };

  const updatePasswordWithCurrentPassword = async (currentPassword?: string) => {
    const nextPassword = passwordForm.password.trim();
    const cleanCurrentPassword = String(currentPassword || '');
    if (!profile?.email || !cleanCurrentPassword) {
      showToast('Introduce tu contraseña actual.', 'error');
      return false;
    }

    setPasswordSaving(true);
    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: profile.email.trim().toLowerCase(),
        password: cleanCurrentPassword,
      });

      if (verifyError) {
        showToast('Contraseña actual incorrecta.', 'error');
        return false;
      }

      const { error: updateError } = await supabase.auth.updateUser({ password: nextPassword });
      if (updateError) throw updateError;
      setPasswordForm({ password: '', confirm: '' });
      showToast('Contraseña actualizada.');
      return true;
    } catch {
      showToast('No se pudo actualizar la contraseña ahora.', 'error');
      return false;
    } finally {
      setPasswordSaving(false);
    }
  };

  const confirmPasswordUpdate = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextPassword = passwordForm.password.trim();
    if (nextPassword.length < 8) {
      showToast('La nueva contraseña debe tener al menos 8 caracteres.', 'error');
      return;
    }
    if (nextPassword !== passwordForm.confirm.trim()) {
      showToast('Las contraseñas no coinciden.', 'error');
      return;
    }

    openConfirmDialog({
      title: 'Confirmar cambio de contraseña',
      description: 'Introduce tu contraseña actual para concluir el cambio con seguridad.',
      confirmLabel: 'Actualizar contraseña',
      tone: 'primary',
      currentPasswordRequired: true,
      onConfirm: updatePasswordWithCurrentPassword,
    });
  };

  const sendSecurityOtp = async () => {
    setSecurityOtpLoading(true);
    setSecurityCode('');
    try {
      await invokeEditorialFunction('send-editorial-login-code', { purpose: 'two_factor_setup' }, 'No se pudo enviar el código ahora. Intenta reenviarlo en unos instantes.');
      setSecurityOtpSent(true);
      setSecurityOtpCooldown(60);
      showToast('Código enviado para o email da conta.');
    } catch {
      showToast('No se pudo enviar el código ahora. Intenta reenviarlo en unos instantes.', 'error');
    } finally {
      setSecurityOtpLoading(false);
    }
  };

  const updateTwoFactorPreference = async (enabled: boolean) => {
    if (!profile) return false;
    const activatedAt = enabled ? new Date().toISOString() : null;
    let result: { data: unknown; error: unknown };

    if (profile.role === 'reader') {
      result = await supabase
        .from('reader_profiles')
        .update({
          two_factor_enabled: enabled,
          two_factor_enabled_at: activatedAt,
        })
        .eq('id', profile.id)
        .select(readerAccountProfileFieldsWithSecurity)
        .single();
    } else {
      result = await supabase
        .from('editorial_profiles')
        .update({
          two_factor_enabled: enabled,
          two_factor_enabled_at: activatedAt,
        })
        .eq('id', profile.id)
        .select(editorialProfileBaseFieldsWithSecurity)
        .single();
    }

    if (result.error) {
      result = profile.role === 'reader'
        ? await supabase
            .from('reader_profiles')
            .update({ two_factor_enabled: enabled })
            .eq('id', profile.id)
            .select(readerAccountProfileFields)
            .single()
        : await supabase
            .from('editorial_profiles')
            .update({ two_factor_enabled: enabled })
            .eq('id', profile.id)
            .select(editorialProfileBaseFields)
            .single();
    }

	    if (result.error) {
	      showToast(enabled ? 'No se pudo activar la verificación en dos pasos.' : 'No se pudo desactivar la verificación en dos pasos.', 'error');
	      return false;
	    }

    const rowWithSecurity = result.data && typeof result.data === 'object'
      ? {
          ...result.data as Record<string, unknown>,
          two_factor_enabled: enabled,
          two_factor_enabled_at: activatedAt,
        }
      : result.data;

	    const nextProfile = profile.role === 'reader'
	      ? normalizeReaderAccountProfileRow(rowWithSecurity, {
	          id: profile.id,
	          email: profile.email,
	          user_metadata: { display_name: profile.display_name },
	        })
	      : normalizeEditorialProfileRow(rowWithSecurity, { legacyAccepted: true });

    if (nextProfile) {
      setProfile(nextProfile);
      setProfileDraft(profileToDraft(nextProfile));
    }
    showToast(enabled ? 'Verificação em duas etapas ativada.' : 'Verificação em duas etapas desativada.');
    return true;
  };

  const confirmEnableTwoFactor = async (event: React.FormEvent) => {
    event.preventDefault();
    const code = securityCode.replace(/\D/g, '');
    if (code.length !== 6) {
      showToast('Informe o código de 6 dígitos.', 'error');
      return;
    }

    setSecurityOtpLoading(true);
    try {
      const data = await invokeEditorialFunction<{ success: boolean; verified_until?: string }>('verify-editorial-login-code', { code }, 'Código incorreto ou expirado.');
      if (!data.success) throw new Error('Código incorreto ou expirado.');
      if (data.verified_until) localStorage.setItem('formi_editorial_verified_until', data.verified_until);
      const updated = await updateTwoFactorPreference(true);
      if (updated) {
        setOtpVerified(true);
        setSecurityOtpSent(false);
        setSecurityCode('');
      }
    } catch (securityError) {
      showToast(securityError instanceof Error ? securityError.message : 'Código incorreto ou expirado.', 'error');
    } finally {
      setSecurityOtpLoading(false);
    }
  };

  const confirmDisableTwoFactor = () => {
    openConfirmDialog({
      title: 'Desativar verificação em duas etapas?',
      description: 'A conta passará a entrar apenas com email e senha.',
      confirmLabel: 'Desativar',
      tone: 'warning',
      onConfirm: async () => {
        await updateTwoFactorPreference(false);
        setSecurityOtpSent(false);
        setSecurityCode('');
      },
    });
  };

  const clearEditingImage = () => {
    setEditing((current) => current ? { ...current, imageUrl: '', imageAlt: '', imageCaption: '' } : current);
    showToast('Imagem removida do post.');
  };

  const confirmClearEditingImage = () => {
    openConfirmDialog({
      title: 'Apagar imagem?',
      description: 'A imagem será removida deste post. Depois disso, a área ficará pronta para um novo upload.',
      confirmLabel: 'Apagar imagem',
      tone: 'danger',
      onConfirm: clearEditingImage,
    });
  };

  if (!sessionChecked) {
    return <PageLoader label="Cargando cuenta" />;
  }

  if (!authenticated) {
    return <Navigate to={getLoginUrlForCurrentPage(location)} replace />;
  }

  if (!otpVerified) {
    return (
      <main className="min-h-screen bg-[#11100e] text-background-50 flex items-center justify-center px-4 py-12">
        <section className="w-full max-w-[440px] bg-background-50 text-foreground-950 rounded-2xl border border-background-200 p-7">
          <div className="w-12 h-12 rounded-xl bg-accent-100 text-accent-700 flex items-center justify-center mb-5">
            <i className="ri-mail-lock-line text-2xl" />
          </div>
          <h1 className="font-heading text-2xl font-bold mb-2">Verificação em duas etapas</h1>
          <p className="text-sm text-foreground-500 mb-6">
	            Enviamos um código para o email da sua conta. Informe o código abaixo para acessar o AS Noticias.
          </p>
          <form onSubmit={verifyOtp} className="space-y-4">
            <input
              value={otpCode}
              onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full rounded-lg border border-background-200 bg-background-100 px-4 py-3 text-center text-2xl tracking-[0.35em] outline-none focus:border-accent-500"
              required
            />
            {error && <p className="text-sm text-red-600">{error}</p>}
            {message && <p className="text-sm text-emerald-700">{message}</p>}
            <button disabled={otpLoading || otpCode.length !== 6} className="w-full rounded-lg bg-foreground-950 text-background-50 px-4 py-3 text-sm font-bold disabled:opacity-60">
              Confirmar acesso
            </button>
          </form>
          <div className="mt-4 text-center">
            {otpLoading ? (
              <p className="text-xs text-foreground-500">Enviando código...</p>
            ) : otpCooldown > 0 ? (
              <p className="text-xs text-foreground-500">Você poderá reenviar em {otpCooldown}s.</p>
            ) : (
              <button onClick={sendOtp} className="text-xs text-foreground-500 hover:text-accent-700 underline underline-offset-4">
                Reenviar código
              </button>
            )}
          </div>
          <button onClick={signOut} className="w-full mt-4 text-sm text-foreground-500 hover:text-accent-700">Sair</button>
        </section>
      </main>
    );
  }

  if (isFormRoute && !hasEditorialAccess) {
    return <Navigate to="/conta" replace />;
  }

  const currentEditingPost = editing?.id
    ? (lastSavedPost?.id === editing.id ? lastSavedPost : posts.find((post) => post.id === editing.id) || null)
    : lastSavedPost;
  const availableFormSocialChannels = formSocialChannels;
  const availableSocialPublishChannels = socialPublishChannels
    .filter((channel) => !['youtube_video', 'tiktok_video'].includes(channel.platform) || postHasPublicVideo(socialMediaPost));
  const selectedArticleSocialHasPublished = selectedSocialPlatforms.some((platform) => socialStatusByPlatform[platform]?.status === 'published');
  const authorOptions = (() => {
    const profilesById = new Map<string, EditorialProfile>();
    if (profile?.id && profile.active) profilesById.set(profile.id, profile);
    teamMembers.forEach((member) => {
      if (member.active || member.id === editing?.authorId) {
        profilesById.set(member.id, member);
      }
    });
    if (editing?.authorId && editing.authorName && !profilesById.has(editing.authorId)) {
      profilesById.set(editing.authorId, {
        id: editing.authorId,
        email: '',
        display_name: editing.authorName,
        role: 'partner',
        active: true,
      });
    }
    return Array.from(profilesById.values()).sort((a, b) => a.display_name.localeCompare(b.display_name, 'es-ES', { sensitivity: 'base' }));
  })();
  const editingHasFutureDate = Boolean(editing?.publishedAt && isFutureScheduleValue(editing.publishedAt));
  const primarySaveLabel = saving
    ? 'Guardando...'
    : isPartner
      ? editing?.status === 'pending_review' ? 'Actualizar envío' : 'Enviar a aprobación'
      : !editing?.id
        ? editingHasFutureDate ? 'Programar publicación' : 'Publicar'
        : editing.status === 'published'
          ? 'Actualizar publicación'
          : editing.status === 'scheduled'
            ? 'Actualizar programación'
            : editing.status === 'pending_review'
              ? 'Guardar revisión'
            : 'Guardar cambios';
  const dailyViewsByDate = new Map(dailyViews.map((point) => [point.viewedOn, point.views]));
  const todayParts = getSaoPauloParts(new Date());
  const todayUtc = new Date(Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day));
  const dailyViewSeries = Array.from({ length: overviewDays }, (_, index) => {
    const date = new Date(todayUtc);
    date.setUTCDate(todayUtc.getUTCDate() - (overviewDays - 1 - index));
    const viewedOn = buildDateKeyFromUtcDate(date);
    return {
      viewedOn,
      views: Number(dailyViewsByDate.get(viewedOn) || 0),
    };
  });
  const maxDailyViews = Math.max(1, ...dailyViewSeries.map((point) => point.views));
  const dailyViewTotal = dailyViewSeries.reduce((sum, point) => sum + point.views, 0);
  const dailyViewTicks = [1, 0.66, 0.33, 0].map((ratio) => Math.round(maxDailyViews * ratio));
  const hasDailyViews = dailyViewTotal > 0;
  const editorialTabs: EditorialNavItem[] = ([
    { id: 'posts', label: isPartner ? 'Mis contenidos' : 'Contenidos', icon: 'ri-article-line', visible: hasEditorialAccess },
    { id: 'studio', label: 'Studio', icon: 'ri-magic-line', visible: isAdmin },
    { id: 'review', label: 'Aprobaciones', icon: 'ri-shield-check-line', visible: isAdmin },
    { id: 'analytics', label: 'Analytics', icon: 'ri-bar-chart-2-line', visible: isAdmin },
    { id: 'team', label: 'Equipo', icon: 'ri-team-line', visible: isAdmin },
    { id: 'advertising', label: isAdmin ? 'Publicidad' : 'Mis campañas', icon: isAdmin ? 'ri-dashboard-3-line' : 'ri-briefcase-line', visible: true },
    { id: 'profile', label: 'Perfil', icon: 'ri-user-settings-line', visible: true },
  ] satisfies EditorialNavItem[]).filter((tab) => tab.visible);
  const profileMenuTabs: EditorialTabItem[] = [
    { id: 'profile', label: 'Perfil', icon: 'ri-user-settings-line', visible: true },
    { id: 'subscriptions', label: 'Suscripciones', icon: 'ri-bank-card-line', visible: true },
    { id: 'notifications', label: 'Notificaciones', icon: 'ri-notification-3-line', visible: true },
    { id: 'security', label: 'Seguridad', icon: 'ri-shield-keyhole-line', visible: true },
  ];
  const isProfileTabActive = profileMenuTabs.some((tab) => tab.id === activeTab);
  const handleAccountTabChange = (tab: EditorialTab) => {
    setProfileMenuOpen(false);
    setActiveTab(tab);
    navigate(getAccountTabUrl(tab));
  };
  const handleProfileMenuToggle = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 224;
    setProfileMenuPosition({
      top: rect.bottom + 8,
      left: Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - menuWidth - 12)),
      width: menuWidth,
    });
    setProfileMenuOpen((open) => !open);
  };
  const handleStudioPanelTabChange = (tab: StudioPanelTab) => {
    setRadarPanelTab(tab);
    navigate(getStudioPanelTabUrl(tab));
  };
		  const tablePosts = activeTab === 'review' ? pendingReviewPosts : filteredPosts;
		  const postListTotalPages = Math.max(1, Math.ceil(postsTotal / EDITORIAL_POSTS_PAGE_SIZE));
		  const safePostListPage = Math.min(Math.max(1, postListPage), postListTotalPages);
		  const postPaginationItems = compactPaginationPages(safePostListPage, postListTotalPages);
		  const postListStart = postsTotal > 0 ? (safePostListPage - 1) * EDITORIAL_POSTS_PAGE_SIZE + 1 : 0;
		  const postListEnd = postsTotal > 0 ? Math.min(postsTotal, postListStart + tablePosts.length - 1) : 0;
		  const goToPostPage = (page: number) => {
		    if (page < 1 || page > postListTotalPages || page === postListPage) return;
		    setPostListPage(page);
		  };
		  const renderPostTableColgroup = () => (
	    <colgroup>
	      <col style={{ width: `${activePostTableColumnWidths.news}%` }} />
	      <col style={{ width: `${activePostTableColumnWidths.category}%` }} />
	      <col style={{ width: `${activePostTableColumnWidths.status}%` }} />
	      <col style={{ width: `${activePostTableColumnWidths.publication}%` }} />
	      <col style={{ width: `${activePostTableColumnWidths.author}%` }} />
	      {isAdmin && <col style={{ width: `${activePostTableColumnWidths.metrics}%` }} />}
	      <col style={{ width: `${activePostTableColumnWidths.breaking}%` }} />
	      <col style={{ width: `${activePostTableColumnWidths.featured}%` }} />
	      <col style={{ width: `${activePostTableColumnWidths.actions}%` }} />
	    </colgroup>
	  );
	  const renderPostTableResizeHandle = (columnKey: PostTableColumnKey) => {
	    const columnIndex = visiblePostTableColumns.indexOf(columnKey);
	    if (columnIndex < 0 || columnIndex >= visiblePostTableColumns.length - 1) return null;

	    return (
	      <button
	        type="button"
	        onPointerDown={(event) => handlePostTableColumnResizeStart(event, columnKey)}
	        className="absolute right-0 top-0 z-40 h-full w-3 translate-x-1/2 cursor-col-resize touch-none bg-transparent after:absolute after:right-1/2 after:top-0 after:h-full after:w-px after:translate-x-1/2 after:bg-background-300 after:transition hover:after:w-0.5 hover:after:bg-accent-500 focus-visible:outline-none focus-visible:after:w-0.5 focus-visible:after:bg-accent-600 md:w-2"
	        aria-label="Ajustar ancho de columna"
	        title="Arrastrar para ajustar columna"
	      />
	    );
	  };
	  const profileAvatarUrl = getProfileAvatarUrl(profile, profileDraft);
	  const profilePublicSlug = normalizePublicSlug(profileDraft.slug || profile?.slug || profileDraft.display_name || profile?.display_name || 'perfil');
	  const topMetricPosts = analyticsTopPosts.slice(0, 8);
  const totalEngagement = (overview?.totalLikes || 0) + (overview?.totalComments || 0);
  const statusFilterLabel = statusFilter === 'all' ? 'Todos los estados' : statusLabels[statusFilter];
  const averageViewsPerPost = overview?.publishedPosts ? Math.round((overview.totalViews || 0) / overview.publishedPosts) : 0;
  const engagementRate = overview?.totalViews ? (totalEngagement / overview.totalViews) * 100 : 0;
  const maxAdClickSource = Math.max(1, ...adClickSources.map((item) => item.clicks));
  const maxAccountTypeCount = Math.max(1, ...accountTypes.map((item) => item.total));
  const recentSevenViews = dailyViewSeries.slice(-7).reduce((sum, point) => sum + point.views, 0);
  const previousSevenViews = dailyViewSeries.slice(-14, -7).reduce((sum, point) => sum + point.views, 0);
  const weeklyTrend = previousSevenViews ? ((recentSevenViews - previousSevenViews) / previousSevenViews) * 100 : 0;
  const categoryPerformance = categoryPerformanceMetrics;
  const categoryPerformanceTotalViews = Math.max(1, categoryPerformance.reduce((sum, item) => sum + item.views, 0));
  const statusBreakdown = statusBreakdownMetrics;
  const profileDisplayName = profileDraft.display_name || profile?.display_name || 'Perfil editorial';
  const profileJobTitle = profile?.role === 'reader' ? 'Lector AS Noticias' : profileDraft.job_title || roleLabels[profile?.role || 'partner'];
  const profileBio = profileDraft.bio.trim();
  const profilePublicPath = `/@${profilePublicSlug}`;
  const profileSocialLinks = socialProfileFields
    .map(({ key, label, icon, prefix }) => ({
      key,
      label,
      icon,
      href: profileDraft[key],
      handle: getSocialHandle(profileDraft[key], prefix),
    }))
    .filter((item) => item.href);
  const profileChecklist = [
    { label: 'Foto', done: Boolean(profileAvatarUrl) },
    { label: 'Nome', done: Boolean(profileDisplayName.trim()) },
    ...(profile?.role === 'reader' ? [] : [{ label: 'Cargo', done: Boolean(profileDraft.job_title.trim()) }]),
    { label: 'User', done: Boolean(profilePublicSlug) },
    { label: 'Sobre', done: Boolean(profileBio) },
    { label: 'Redes', done: profileSocialLinks.length > 0 },
  ];
  const profileCompletion = Math.round((profileChecklist.filter((item) => item.done).length / profileChecklist.length) * 100);
  const accountNewsBySlug = (() => {
    const map = new Map<string, ReturnType<typeof postToNewsItem>>();
    newsItems.forEach((item) => {
      map.set(item.slug || item.id, item);
      map.set(item.id, item);
    });
    posts.forEach((post) => {
      const item = postToNewsItem(post);
      map.set(item.slug || item.id, item);
      map.set(item.id, item);
    });
    return map;
  })();
  const accountActivityItems = ([
    ...(hasEditorialAccess
      ? posts
          .filter((post) => post.status === 'published' && (post.author_id === profile?.id || post.author_name === profile?.display_name))
          .map((post) => ({
            type: 'published' as const,
            date: post.published_at || post.created_at || new Date().toISOString(),
            post: postToNewsItem(post),
          }))
      : []),
    ...accountInteractions.map((interaction) => ({
      type: interaction.interaction_type,
      date: interaction.created_at,
      interaction,
      post: accountNewsBySlug.get(interaction.post_slug),
    })),
  ] satisfies ProfileFeedItem[]).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 50);
  const studioScheduleDraftParts = getStudioScheduleParts(studioScheduleDraftAt);
  const studioScheduleDraftDateKey = buildStudioDateKey(studioScheduleDraftParts.year, studioScheduleDraftParts.month, studioScheduleDraftParts.day);
  const studioScheduleCalendarCells = getStudioCalendarCells(studioScheduleVisibleMonth.year, studioScheduleVisibleMonth.month);
  const studioScheduleCalendarRows = Math.max(1, studioScheduleCalendarCells.length / 7);
  const studioScheduleCurrentParts = getMadridPartsFromDate(new Date());
  const studioScheduleYearOptions = Array.from({ length: 12 }, (_, index) => studioScheduleCurrentParts.year + index);
  const studioScheduleMonthOptions = Array.from({ length: 12 }, (_, index) => index + 1);
  const studioScheduleAvailableTimeOptions = getAvailableStudioScheduleTimeOptions(studioScheduleDraftDateKey);
  const selectStudioScheduleDate = (year: number, month: number, day: number) => {
    if (isStudioDateBeforeToday(year, month, day)) return;
    const dateKey = buildStudioDateKey(year, month, day);
    const timeKey = firstFutureStudioTimeForDate(dateKey);
    setStudioScheduleDraftAt(buildMadridDateTimeIso(dateKey, timeKey));
  };
  const selectStudioScheduleTime = (timeKey: string) => {
    if (!isFutureStudioDateTime(studioScheduleDraftDateKey, timeKey)) return;
    const nextScheduledAt = buildMadridDateTimeIso(studioScheduleDraftDateKey, timeKey);
    setStudioScheduleDraftAt(nextScheduledAt);
    confirmStudioSchedule(nextScheduledAt);
  };
  const usesPostTableScroll = activeTab === 'posts' || activeTab === 'review';
  const usesLockedPanelScroll = usesPostTableScroll
    || activeTab === 'studio'
    || activeTab === 'analytics'
    || activeTab === 'team'
    || activeTab === 'advertising';

  const handleFormWheelCapture = (event: React.WheelEvent<HTMLElement>) => {
    if (!isFormRoute || event.deltaY <= 0) return;
    const scroller = accountMainRef.current;
    const headerHeight = accountHeaderRef.current?.offsetHeight || 0;
    const initialChromeHeight = headerHeight;
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 1 || !initialChromeHeight) return;
    if (scroller.scrollTop < initialChromeHeight - 1) {
      scroller.scrollTop = Math.min(initialChromeHeight, scroller.scrollTop + event.deltaY);
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const handleFormScroll = () => {
    if (!isFormRoute) return;
    const scroller = accountMainRef.current;
    const maxScrollTop = accountHeaderRef.current?.offsetHeight || 0;
    if (!scroller || !maxScrollTop || scroller.scrollTop <= maxScrollTop) return;
    scroller.scrollTop = maxScrollTop;
  };

  const profileMenuPortal = profileMenuOpen && profileMenuPosition && typeof document !== 'undefined'
    ? createPortal(
      <div
        ref={profileMenuRef}
        role="menu"
        aria-label="Opciones de perfil"
        className="fixed z-[2147483646] overflow-hidden rounded-lg border border-background-200 bg-white py-1 shadow-xl shadow-foreground-950/10"
        style={{ top: profileMenuPosition.top, left: profileMenuPosition.left, width: profileMenuPosition.width }}
      >
        {profileMenuTabs.map((item) => {
          const selected = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              onClick={() => handleAccountTabChange(item.id)}
              className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors ${
                selected ? 'bg-accent-50 text-accent-700' : 'text-foreground-700 hover:bg-background-100 hover:text-foreground-950'
              }`}
            >
              <i className={`${item.icon} text-base`} />
              <span className="font-medium">{item.label}</span>
              {selected && <i className="ri-check-line ml-auto text-base" />}
            </button>
          );
        })}
      </div>,
      document.body,
    )
    : null;

		  return (
    <main ref={accountMainRef} onWheelCapture={handleFormWheelCapture} onScroll={handleFormScroll} className={`as-editorial-shell ${isFormRoute ? 'as-editorial-mobile-viewport overflow-y-auto overscroll-contain md:h-screen' : usesLockedPanelScroll ? 'flex min-h-screen flex-col md:h-screen md:min-h-0 md:overflow-hidden' : 'flex min-h-screen flex-col md:h-screen md:overflow-hidden'} w-full max-w-[100vw] overflow-x-hidden bg-background-50 text-foreground-950`}>
      <style>{`
        @media (max-width: 767px) {
          .as-editorial-shell {
            --account-viewport-height: 100vh;
            --account-header-height: 6.75rem;
          }
          .as-editorial-shell .as-editorial-panel-fill {
            height: auto;
            min-height: calc(100vh - var(--account-header-height));
          }
          .as-editorial-shell.as-editorial-mobile-viewport,
          .as-editorial-shell .as-editorial-mobile-viewport {
            height: var(--account-viewport-height);
            min-height: var(--account-viewport-height);
          }
          .as-editorial-shell input:not([type="checkbox"]):not([type="radio"]),
          .as-editorial-shell textarea,
          .as-editorial-shell select {
            font-size: 16px;
          }
          .as-editorial-shell .manual-generator-form {
            --manual-composer-height: 128px;
            height: 100%;
            min-height: 0;
            overflow: hidden;
          }
	          .as-editorial-shell .manual-generator-list {
	            min-height: 0;
	            overflow-anchor: none;
	            overflow-y: auto;
	            padding-bottom: 0.75rem;
	            touch-action: pan-y;
	            -webkit-overflow-scrolling: touch;
	          }
	          .as-editorial-shell .manual-generator-end-spacer {
	            height: calc(var(--manual-composer-height, 128px) + 20px);
	          }
          .as-editorial-shell .manual-generator-footer {
            background: transparent;
            border-top: 0;
            position: fixed;
            inset-inline: 0;
            bottom: 0;
          }
          .as-editorial-shell .manual-generator-fade {
            display: block;
            height: 10rem;
          }
          .as-editorial-shell .post-table-scroll {
            overscroll-behavior: none;
            scrollbar-gutter: stable;
            padding-bottom: calc(env(safe-area-inset-bottom) + 5rem);
            touch-action: pan-x pan-y;
            -webkit-overflow-scrolling: touch;
          }
        }
      `}</style>
	      <header ref={accountHeaderRef} className={`${isFormRoute ? 'relative' : 'sticky top-0'} z-30 shrink-0 border-b border-background-200 bg-background-50/95 backdrop-blur`}>
	        <div className="mx-auto flex h-16 max-w-[1500px] items-center gap-5 px-4 md:px-6">
	          <Link to="/conta" className="group flex shrink-0 items-center" aria-label="Mi cuenta AS Noticias">
	            <img src={BRAND.logoDark} alt="AS Noticias" className="h-8 w-auto object-contain" />
	          </Link>
		          <nav className="hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto md:flex" aria-label="Menu da conta">
		            {editorialTabs.map((tab) => {
		              const selected = tab.id === 'profile' ? isProfileTabActive : activeTab === tab.id;
		              if (tab.id === 'profile') {
		                return (
		                  <button
		                    key={tab.id}
		                    type="button"
		                    data-profile-menu-trigger="true"
		                    onClick={handleProfileMenuToggle}
		                    aria-haspopup="menu"
		                    aria-expanded={profileMenuOpen}
		                    className={`relative inline-flex h-16 shrink-0 items-center gap-2 px-3 text-sm font-semibold transition-colors ${
		                      selected && !isFormRoute ? 'text-foreground-950' : 'text-foreground-500 hover:text-foreground-950'
		                    }`}
		                  >
		                    <i className={tab.icon} />
		                    {tab.label}
		                    <i className={`ri-arrow-down-s-line text-base transition-transform ${profileMenuOpen ? 'rotate-180' : ''}`} />
		                    {selected && !isFormRoute && <span className="absolute inset-x-3 bottom-0 h-0.5 bg-accent-500" />}
		                  </button>
		                );
		              }
		              return isEditorialLinkTab(tab) ? (
		                <Link
		                  key={tab.id}
		                  to={tab.href}
		                  className="relative inline-flex h-16 shrink-0 items-center gap-2 px-3 text-sm font-semibold text-foreground-500 transition-colors hover:text-foreground-950"
		                >
		                  <i className={tab.icon} />
		                  {tab.label}
		                </Link>
		              ) : (
		                <button
		                  key={tab.id}
		                  type="button"
		                  onClick={() => handleAccountTabChange(tab.id)}
		                  className={`relative inline-flex h-16 shrink-0 items-center gap-2 px-3 text-sm font-semibold transition-colors ${
		                    selected && !isFormRoute ? 'text-foreground-950' : 'text-foreground-500 hover:text-foreground-950'
		                  }`}
		                >
		                  <i className={tab.icon} />
		                  {tab.label}
		                  {selected && !isFormRoute && <span className="absolute inset-x-3 bottom-0 h-0.5 bg-accent-500" />}
		                </button>
		              );
		            })}
		          </nav>
	          <div className="ml-auto flex items-center gap-1 md:gap-2">
	            {!isFormRoute && hasEditorialAccess && (
	              <>
	                <Link to="/conta/novo" className="hidden h-10 items-center gap-2 rounded-md bg-foreground-950 px-3 text-sm font-bold text-background-50 hover:bg-foreground-800 sm:inline-flex">
	                  <i className="ri-add-line" />
	                  Novo post
	                </Link>
	                <Link to="/conta/novo" className="flex h-10 w-10 items-center justify-center rounded-md bg-foreground-950 text-background-50 hover:bg-foreground-800 sm:hidden" aria-label="Novo post" title="Novo post">
	                  <i className="ri-add-line text-lg" />
	                </Link>
	              </>
	            )}
	            <Link to="/" className="flex h-10 w-10 items-center justify-center rounded-md text-foreground-500 hover:bg-background-100 hover:text-accent-700" aria-label="Ver portal" title="Ver portal">
	              <i className="ri-external-link-line" />
	            </Link>
	            <button onClick={signOut} className="flex h-10 w-10 items-center justify-center rounded-md text-foreground-500 hover:bg-red-50 hover:text-red-600" aria-label="Sair" title="Sair">
	              <i className="ri-logout-box-r-line" />
	            </button>
	          </div>
	        </div>
		        <nav className="flex overflow-x-auto overscroll-x-contain border-t border-background-200 px-3 scrollbar-hide touch-pan-x md:hidden" aria-label="Menu da conta mobile">
		          {editorialTabs.map((tab) => {
		            const selected = tab.id === 'profile' ? isProfileTabActive : activeTab === tab.id;
		            if (tab.id === 'profile') {
		              return (
		                <button
		                  key={tab.id}
		                  type="button"
		                  data-profile-menu-trigger="true"
		                  onClick={handleProfileMenuToggle}
		                  aria-haspopup="menu"
		                  aria-expanded={profileMenuOpen}
		                  className={`relative inline-flex h-11 shrink-0 items-center gap-2 px-3 text-xs font-bold ${
		                    selected && !isFormRoute ? 'text-foreground-950' : 'text-foreground-500'
		                  }`}
		                >
		                  <i className={tab.icon} />
		                  {tab.label}
		                  <i className={`ri-arrow-down-s-line text-sm transition-transform ${profileMenuOpen ? 'rotate-180' : ''}`} />
		                  {selected && !isFormRoute && <span className="absolute inset-x-3 bottom-0 h-0.5 bg-accent-500" />}
		                </button>
		              );
		            }
		            return isEditorialLinkTab(tab) ? (
		              <Link key={tab.id} to={tab.href} className="relative inline-flex h-11 shrink-0 items-center gap-2 px-3 text-xs font-bold text-foreground-500">
		                <i className={tab.icon} />
		                {tab.label}
		              </Link>
		            ) : (
		              <button
		                key={tab.id}
		                type="button"
		                onClick={() => handleAccountTabChange(tab.id)}
		                className={`relative inline-flex h-11 shrink-0 items-center gap-2 px-3 text-xs font-bold ${
		                  selected && !isFormRoute ? 'text-foreground-950' : 'text-foreground-500'
		                }`}
		              >
		                <i className={tab.icon} />
		                {tab.label}
		                {selected && !isFormRoute && <span className="absolute inset-x-3 bottom-0 h-0.5 bg-accent-500" />}
		              </button>
		            );
		          })}
		        </nav>
	      </header>
	      {profileMenuPortal}

	      <div className={`${isFormRoute ? 'as-editorial-mobile-viewport w-full overflow-hidden md:h-screen' : usesLockedPanelScroll ? 'as-editorial-panel-fill flex min-h-0 flex-1 md:overflow-hidden' : 'min-h-0 flex-1'} w-full max-w-[100vw] overflow-x-hidden bg-background-50`}>
        {isFormRoute ? (
          <section className="as-editorial-mobile-viewport flex flex-col overflow-hidden bg-background-50 md:h-screen">
	            {editing ? (
              <form onSubmit={confirmSavePost} className="mx-auto flex h-full min-h-0 w-full max-w-[1500px] flex-1 flex-col overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_380px]">
                <div className="sticky top-0 z-20 flex shrink-0 border-b border-background-200 bg-background-50 p-2 md:hidden">
                  <div className="grid w-full grid-cols-2 rounded-lg border border-background-200 bg-background-100 p-1">
                    <button type="button" onClick={() => setMobilePostFormTab('content')} className={`h-9 rounded-md text-sm font-semibold ${mobilePostFormTab === 'content' ? 'bg-white text-foreground-950' : 'text-foreground-500'}`}>
                      Contenido
                    </button>
                    <button type="button" onClick={() => setMobilePostFormTab('settings')} className={`h-9 rounded-md text-sm font-semibold ${mobilePostFormTab === 'settings' ? 'bg-white text-foreground-950' : 'text-foreground-500'}`}>
                      Ajustes
                    </button>
                  </div>
                </div>
                <div className={`min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-0 md:px-6 lg:block lg:h-full lg:overflow-y-auto lg:pr-8 ${mobilePostFormTab === 'content' ? 'block' : 'hidden'}`}>
                  <div className="space-y-4 pt-6">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-foreground-600">Título</span>
                    <input value={editing.title} onChange={(event) => setEditing({ ...editing, title: event.target.value })} maxLength={180} className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm" required />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-foreground-600">Subtítulo</span>
                    <input value={editing.subtitle} onChange={(event) => setEditing({ ...editing, subtitle: event.target.value })} className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-foreground-600">Resumo</span>
                    <textarea value={editing.summary} onChange={(event) => setEditing({ ...editing, summary: event.target.value })} maxLength={600} rows={4} className="w-full min-h-[112px] resize-y rounded-lg border border-background-200 px-3 py-2 text-sm" required />
                    <span className="mt-1 block text-[11px] text-foreground-400">{editing.summary.length}/600 caracteres</span>
                  </label>
                  <div>
	                    <div className="mb-2 flex items-end justify-between gap-3">
	                      <div>
	                        <span className="block text-xs font-semibold text-foreground-600">Cuerpo de la noticia</span>
	                      </div>
                      <span className="rounded-full bg-background-100 px-3 py-1 text-[11px] font-bold text-foreground-500">
                        {editing.contentText.split(/\s+/).filter(Boolean).length} palavras
                      </span>
                    </div>
                    <MarkdownVisualEditor
                      ref={contentEditorRef}
                      value={editing.contentText}
	                      onChange={(contentText) => setEditing((current) => current ? { ...current, contentText } : current)}
	                      onUploadImage={uploadPostImage}
	                      uploading={uploading}
	                      sourceGalleryImages={editing.sourceGalleryImages}
	                    />
                  </div>
                  </div>
                </div>
	                <aside className={`min-h-0 flex-1 lg:flex lg:h-full lg:flex-col lg:overflow-hidden lg:border-l lg:border-background-200 ${mobilePostFormTab === 'settings' ? 'flex flex-col overflow-hidden' : 'hidden'}`}>
	                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
	                  <section className="border-b border-background-200 px-4 py-5 md:px-6">
	                    <div className="mb-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <i className="ri-settings-3-line text-accent-600" />
                        <h3 className="text-sm font-bold text-foreground-950">Publicación</h3>
                      </div>
                      {(currentEditingPost?.status === 'published' || (editing.id && isAdmin)) && (
                        <div className="flex items-center gap-1">
                          {currentEditingPost?.status === 'published' && (
                            <Link
                              to={getPostPath(currentEditingPost)}
                              target="_blank"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-background-200 text-foreground-600 hover:border-accent-300 hover:text-accent-700"
                              aria-label="Ver post"
                              title="Ver post"
                            >
                              <i className="ri-eye-line" />
                            </Link>
                          )}
                          {editing.id && isAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                const post = currentEditingPost || posts.find((item) => item.id === editing.id);
                                if (post) confirmDeletePost(post);
                              }}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-red-100 text-red-600 hover:bg-red-50"
                              aria-label="Apagar post"
                              title="Apagar post"
                            >
                              <i className="ri-delete-bin-line" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className={`grid gap-3 ${editing.id && canPublish ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    <label className="block">
                      <span className="mb-1 block text-xs font-semibold text-foreground-600">Categoría</span>
                      <select value={editing.category} onChange={(event) => setEditing({ ...editing, category: event.target.value as PostCategory })} className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm">
                        {editableCategoryOptions.map((value) => <option key={value} value={value}>{categoryLabels[value]}</option>)}
                      </select>
                    </label>
                    {editing.id && canPublish && (
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-foreground-600">Status</span>
                        <select value={editing.status} onChange={(event) => setEditing({ ...editing, status: event.target.value as PostStatus })} className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm">
                          <option value="draft">Borrador</option>
                          <option value="pending_review">En aprobación</option>
                          <option value="published">Publicado</option>
                          <option value="scheduled">Programado</option>
                          <option value="rejected">Rechazado</option>
                          <option value="archived">Archivado</option>
                          <option value="cancelled">Cancelado</option>
                        </select>
                      </label>
                    )}
                    </div>
                    <label className="mt-3 block">
                      <span className="mb-1 block text-xs font-semibold text-foreground-600">Territorio</span>
                      <select value={editing.territory} onChange={(event) => setEditing({ ...editing, territory: event.target.value })} className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm">
                        {territoryOptions.map((territory) => <option key={territory} value={territory}>{territory}</option>)}
                      </select>
                    </label>
                    {isAdmin && (
                      <div className="mt-4 rounded-lg border border-background-200 bg-background-50 p-3">
                        <div className="flex items-center justify-between gap-3">
	                          <div>
	                            <p className="text-sm font-semibold text-foreground-950">{editing.id ? 'Republicar en redes' : 'Publicar en redes'}</p>
	                          </div>
                          <button
                            type="button"
                            onClick={() => setFormSocialPublish((current) => ({ ...current, enabled: !current.enabled }))}
                            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${formSocialPublish.enabled ? 'bg-accent-600' : 'bg-background-300'}`}
                            role="switch"
                            aria-checked={formSocialPublish.enabled}
                            aria-label={formSocialPublish.enabled ? 'Desactivar redes' : 'Activar redes'}
                          >
                            <span className={`inline-block h-5 w-5 transform rounded-full bg-background-50 shadow transition-transform ${formSocialPublish.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                          </button>
                        </div>
	                        <div className="mt-3 grid grid-cols-2 gap-2">
                          {availableFormSocialChannels.map((channel) => {
                            const active = formSocialPublish.enabled && formSocialPublish.channels.includes(channel.key);
                            return (
                              <button
                                key={channel.key}
                                type="button"
                                onClick={() => setFormSocialPublish((current) => {
                                  const exists = current.channels.includes(channel.key);
                                  return {
                                    ...current,
                                    enabled: true,
                                    channels: exists
                                      ? current.channels.filter((item) => item !== channel.key)
                                      : [...current.channels, channel.key],
                                  };
                                })}
	                                className={`flex h-10 items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium transition ${active ? channel.colorClass : 'border-background-200 bg-white text-foreground-350 opacity-55 hover:opacity-80'}`}
	                                aria-label={channel.label}
	                                title={channel.label}
	                              >
	                                <i className={channel.icon} />
	                                <span>{channel.label}</span>
	                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {isAdmin && editing.sourceKind !== 'automation' && (
                      <label className="mt-3 block">
                        <span className="mb-1 block text-xs font-semibold text-foreground-600">Autor</span>
                        <select
                          value={editing.authorId || ''}
                          onChange={(event) => {
                            const nextAuthor = authorOptions.find((author) => author.id === event.target.value);
                            setEditing({
                              ...editing,
                              authorId: nextAuthor?.id || '',
                              authorName: nextAuthor?.display_name || 'Redacción',
                            });
                          }}
                          className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm"
                        >
                          <option value="">Redacción</option>
                          {authorOptions.map((author) => (
                            <option key={author.id} value={author.id}>
                              {author.display_name}{author.job_title ? ` · ${author.job_title}` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {!editing.id && !isPartner && (
                      <p className="mt-3 border-l-2 border-accent-500 pl-3 text-xs leading-relaxed text-foreground-500">
                        Sin fecha futura publica ahora. Con fecha futura se agenda automáticamente.
                      </p>
                    )}
                    {isPartner && (
                      <p className="mt-3 border-l-2 border-violet-500 pl-3 text-xs leading-relaxed text-violet-700">
                        Tu contenido se enviará para aprobación antes de aparecer en el portal.
                      </p>
                    )}
	                  </section>
	                  <section className="space-y-5 border-b border-background-200 px-4 py-5 md:px-6">
	                    <TagChipInput value={editing.tagsText} onChange={(tagsText) => setEditing({ ...editing, tagsText })} />
		                    <div className="block">
	                      <span className="mb-1 block text-xs font-semibold text-foreground-600">Fecha y hora</span>
	                      <SchedulePicker value={editing.publishedAt} onChange={(publishedAt) => setEditing({ ...editing, publishedAt })} />
	                      <span className="mt-2 block text-[11px] text-foreground-400">Referencia: horario de Madrid.</span>
	                    </div>
	                  </section>
	                  <section className="space-y-4 border-b border-background-200 px-4 py-5 md:px-6">
	                    <div className="space-y-2">
	                    <span className="mb-1 block text-xs font-semibold text-foreground-600">Imagen de la noticia</span>
                    {editing.imageUrl ? (
                      <div className="relative overflow-hidden rounded-lg border border-background-200 bg-background-100">
                        <img src={editing.imageUrl} alt="" className="w-full h-48 object-cover" />
                        <button
                          type="button"
	                          onClick={confirmClearEditingImage}
                          className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-background-50/95 text-red-600 hover:bg-red-50"
                          aria-label="Apagar imagem"
                          title="Apagar imagem"
                        >
                          <i className="ri-delete-bin-line" />
                        </button>
                      </div>
                    ) : (
                      <label className="block rounded-lg border border-dashed border-background-300 bg-background-100 p-6 text-center text-sm text-foreground-500 cursor-pointer hover:border-accent-500 hover:bg-background-50 transition-colors">
                        <span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-background-50 border border-background-200 text-foreground-500">
                          <i className="ri-upload-cloud-2-line text-lg" />
                        </span>
                        {uploading ? 'Convirtiendo a WebP 16:9...' : 'Subir imagen WebP 16:9'}
                        <input type="file" accept="image/png,image/jpeg,image/webp,image/avif" className="hidden" onChange={(event) => event.target.files?.[0] && handleUpload(event.target.files[0])} />
                      </label>
                    )}
	                    </div>
	                    <label className="block">
	                      <span className="mb-1 block text-xs font-semibold text-foreground-600">Alt SEO da imagem</span>
	                      <input value={editing.imageAlt} onChange={(event) => setEditing({ ...editing, imageAlt: event.target.value })} className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm" />
	                    </label>
	                    <label className="block">
	                      <span className="mb-1 block text-xs font-semibold text-foreground-600">Legenda da imagem</span>
	                      <input value={editing.imageCaption} onChange={(event) => setEditing({ ...editing, imageCaption: event.target.value })} className="w-full rounded-lg border border-background-200 px-3 py-2 text-sm" />
	                    </label>
	                  </section>
	                  <section className="space-y-3 px-4 py-5 md:px-6">
	                    <div className="flex items-center justify-between gap-3">
	                      <div className="flex items-center gap-2">
	                        <i className="ri-links-line text-accent-600" />
	                        <h3 className="text-sm font-bold text-foreground-950">Referencias</h3>
	                      </div>
	                      <button
	                        type="button"
	                        onClick={() => setEditing({ ...editing, references: [{ title: '', url: '' }, ...editing.references] })}
	                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-background-200 text-base text-foreground-700 hover:border-accent-300 hover:text-accent-700"
	                        aria-label="Añadir referencia"
	                        title="Añadir referencia"
	                      >
	                        <i className="ri-add-line" />
	                      </button>
	                    </div>
	                    {editing.references.length ? (
	                      <div className="space-y-3">
	                        {editing.references.map((reference, index) => (
	                          <div key={index} className="rounded-lg border border-background-200 bg-background-50 p-3">
	                            <div className="mb-2 flex items-center justify-between">
	                              <span className="text-xs font-bold text-foreground-500">Referencia {index + 1}</span>
	                              <button
	                                type="button"
	                                onClick={() => setEditing({ ...editing, references: editing.references.filter((_, itemIndex) => itemIndex !== index) })}
	                                className="flex h-7 w-7 items-center justify-center rounded-md text-foreground-400 hover:bg-red-50 hover:text-red-600"
	                                aria-label="Eliminar referencia"
	                              >
	                                <i className="ri-close-line" />
	                              </button>
	                            </div>
	                            <input
	                              value={reference.title}
	                              onChange={(event) => setEditing({
	                                ...editing,
	                                references: editing.references.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item),
	                              })}
	                              placeholder="Título de la fuente"
	                              className="mb-2 w-full rounded-md border border-background-200 bg-white px-3 py-2 text-sm outline-none focus:border-accent-500"
	                            />
	                            <input
	                              value={reference.url}
	                              onChange={(event) => setEditing({
	                                ...editing,
	                                references: editing.references.map((item, itemIndex) => itemIndex === index ? { ...item, url: event.target.value } : item),
	                              })}
	                              placeholder="https://..."
	                              className="w-full rounded-md border border-background-200 bg-white px-3 py-2 text-sm outline-none focus:border-accent-500"
	                            />
	                          </div>
	                        ))}
	                      </div>
	                    ) : (
	                      <button
	                        type="button"
	                        onClick={() => setEditing({ ...editing, references: [{ title: '', url: '' }] })}
	                        className="flex h-12 w-full items-center justify-center rounded-lg border border-dashed border-background-300 bg-background-50 text-lg text-foreground-500 hover:border-accent-300 hover:text-accent-700"
	                        aria-label="Añadir referencia"
	                      >
	                        <i className="ri-add-line" />
	                      </button>
	                    )}
	                  </section>
                  <section className="space-y-3 px-4 py-5 md:px-6">
	                    <ToggleSwitch
                      checked={editing.isBreaking}
                      onChange={(isBreaking) => setEditing({ ...editing, isBreaking })}
                      label="Última hora"
                      description="Destaca la noticia en las áreas de última hora del portal."
                      tone="danger"
                    />
	                    <ToggleSwitch
                      checked={editing.isFeatured}
                      onChange={(isFeatured) => setEditing({ ...editing, isFeatured })}
                      label="Destacado editorial"
                      description="Permite aparecer en áreas destacadas del portal."
                    />
	                  </section>
	                  </div>
	                  <section className="sticky bottom-0 z-20 shrink-0 space-y-2 border-t border-background-200 bg-background-50 px-4 py-5 md:px-6">
	                    <button disabled={saving || uploading} className="w-full rounded-md bg-accent-500 text-background-50 px-4 py-3 text-sm font-bold hover:bg-accent-600 disabled:opacity-60">
	                      <span className="inline-flex items-center justify-center gap-2">
	                        {saving && <i className="ri-loader-4-line animate-spin" />}
	                        {primarySaveLabel}
	                      </span>
	                    </button>
	                    <button type="button" onClick={() => confirmSavePost(undefined, 'draft')} disabled={saving || uploading} className="w-full rounded-md border border-background-200 px-4 py-3 text-sm font-bold text-foreground-700 hover:border-foreground-400 disabled:opacity-60">
	                      Guardar borrador
	                    </button>
	                  </section>
	                </aside>
              </form>
            ) : (
              <div className="p-10 text-center text-sm text-foreground-500">Cargando noticia...</div>
            )}
          </section>
			        ) : (
          <section className="flex h-full min-h-0 w-full max-w-full flex-col overflow-hidden bg-background-50 md:h-full md:min-h-0">
                {usesPostTableScroll && (
	                  <div className="shrink-0 border-b border-background-200 bg-background-50 px-4 py-3 md:px-6">
	                    <div className="flex w-full items-center gap-2">
	                      <label className="relative block w-full sm:min-w-0 sm:flex-1">
                        <span className="sr-only">Buscar contenido</span>
                        <i className="ri-search-line pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-foreground-400" />
                        <input
                          value={query}
                          onChange={(event) => setQuery(event.target.value)}
                          placeholder="Buscar por título, resumen o autor"
                          className="h-11 w-full rounded-md border border-background-300 bg-background-50 pl-10 pr-10 text-sm font-semibold text-foreground-900 outline-none transition focus:border-accent-500 focus:ring-2 focus:ring-accent-100"
                        />
                        {query && (
                          <button type="button" onClick={() => setQuery('')} className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-foreground-400 hover:bg-background-100 hover:text-foreground-800" aria-label="Limpiar búsqueda">
                            <i className="ri-close-line" />
                          </button>
                        )}
                      </label>
	                      <div className="relative shrink-0">
	                        <button
	                          type="button"
	                          onClick={() => setFilterOpen((current) => !current)}
	                          className={`relative flex h-11 w-11 items-center justify-center rounded-md border text-lg transition ${
	                            statusFilter === 'all'
	                              ? 'border-background-300 bg-background-50 text-foreground-600 hover:border-accent-500 hover:text-accent-700'
	                              : 'border-accent-500 bg-accent-50 text-accent-700'
	                          }`}
	                          aria-label={`Filtrar status: ${statusFilterLabel}`}
	                          aria-expanded={filterOpen}
	                        >
	                          <i className="ri-filter-3-line" />
	                          {statusFilter !== 'all' && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent-500" />}
	                        </button>
	                        {filterOpen && (
	                          <div className="absolute right-0 top-12 z-40 w-56 overflow-hidden rounded-lg border border-background-200 bg-background-50 py-1 shadow-xl">
	                            {[
	                              ['all', 'Todos los estados'],
	                              ['published', 'Publicados'],
	                              ['scheduled', 'Programados'],
	                              ['pending_review', 'En aprobación'],
	                              ['draft', 'Borradores'],
	                              ['rejected', 'Rechazados'],
	                              ['archived', 'Archivados'],
	                              ['cancelled', 'Cancelados'],
	                            ].map(([value, label]) => (
	                              <button
	                                key={value}
	                                type="button"
	                                onClick={() => {
	                                  setStatusFilter(value as 'all' | PostStatus);
	                                  setFilterOpen(false);
	                                }}
	                                className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm font-bold ${
	                                  statusFilter === value ? 'text-accent-700' : 'text-foreground-700 hover:bg-background-100'
	                                }`}
	                              >
	                                {label}
	                                {statusFilter === value && <i className="ri-check-line" />}
	                              </button>
	                            ))}
	                          </div>
	                        )}
	                      </div>
                    </div>
                  </div>
                )}

		                <div className={`min-h-0 flex-1 ${usesPostTableScroll ? 'flex flex-col overflow-hidden' : usesLockedPanelScroll ? 'overflow-hidden' : activeTab === 'profile' || activeTab === 'security' || activeTab === 'subscriptions' || activeTab === 'notifications' ? 'md:overflow-hidden' : 'overflow-auto px-4 py-5 md:px-6'}`}>
		                  {activeTab === 'advertising' ? (
		                    isAdmin ? <AdvertisingAdminPage embedded /> : <AdvertisingClientPage embedded />
		                  ) : activeTab === 'analytics' && isAdmin ? (
		                    <div className="h-full min-h-0 overflow-auto bg-background-50">
		                      <section className="overflow-x-auto border-b border-background-200 bg-background-50 scrollbar-hide">
			                        <div className="flex min-w-max divide-x divide-background-200">
			                          {[
			                            ['Hoy', overview?.todayViews, 'ri-sun-line', 'views'],
			                            ['7 días', overview?.weekViews, 'ri-calendar-week-line', 'views'],
			                            ['Mes', overview?.monthViews, 'ri-calendar-2-line', 'views'],
			                            ['Total', overview?.totalViews, 'ri-eye-line', 'views'],
			                            ['Clics en anuncios', overview?.monthAdClicks, 'ri-cursor-line', `${formatNumber(overview?.todayAdClicks || 0)} hoy · ${formatNumber(overview?.weekAdClicks || 0)} 7d`],
			                            ['Cuentas', overview?.readerAccountsMonth, 'ri-user-add-line', `${formatNumber(overview?.readerAccountsToday || 0)} hoy · ${formatNumber(overview?.readerAccountsTotal || 0)} total`],
			                            ['Push', overview?.pushActive, 'ri-notification-3-line', `${formatNumber(overview?.pushToday || 0)} hoy · ${formatNumber(overview?.pushTotal || 0)} total`],
			                            ['Newsletter', overview?.newsletterActive, 'ri-mail-line', `${formatNumber(overview?.newsletterToday || 0)} hoy · ${formatNumber(overview?.newsletterTotal || 0)} total`],
			                            ['Interacción', totalEngagement, 'ri-pulse-line', `${engagementRate.toFixed(1)}% por view`],
			                            ['Media/post', averageViewsPerPost, 'ri-news-line', 'views por post'],
			                            ['Tendencia', previousSevenViews ? weeklyTrend : null, 'ri-line-chart-line', 'últimos 7 días'],
				                          ].map(([label, value, icon, helper]) => (
			                            <div key={label as string} className="w-[168px] shrink-0 px-5 py-4">
			                              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-foreground-400">
			                                <i className={icon as string} />
		                                {label}
		                              </p>
		                              <p className={`mt-2 font-heading text-2xl font-bold ${label === 'Tendencia' && Number(value || 0) < 0 ? 'text-red-700' : label === 'Tendencia' && value !== null ? 'text-emerald-700' : 'text-foreground-950'}`}>
		                                {label === 'Tendencia'
		                                  ? value === null ? 'Sin base' : `${Number(value) >= 0 ? '+' : ''}${Number(value).toFixed(1)}%`
		                                  : formatNumber(Number(value || 0))}
		                              </p>
		                              <p className="mt-1 text-xs text-foreground-500">{helper as string}</p>
			                            </div>
			                          ))}
			                        </div>
			                      </section>

		                        <section className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_420px]">
		                          <div className="xl:border-r border-background-200">
		                            <div className="border-b border-background-200">
		                              <div className="flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
		                                <div>
		                                  <h3 className="font-heading text-xl font-bold">Visitas por dia</h3>
		                                  <p className="text-sm text-foreground-500">Tracking real de leitura dos posts, dia a dia.</p>
		                                </div>
		                                <div className="inline-flex w-fit overflow-hidden rounded-md border border-background-200">
		                                  {[7, 30, 90].map((days) => (
		                                    <button key={days} type="button" onClick={() => setOverviewDays(days)} className={`h-9 px-3 text-xs font-bold ${overviewDays === days ? 'bg-foreground-950 text-background-50' : 'text-foreground-500 hover:bg-background-100'}`}>
		                                      {days}d
		                                    </button>
		                                  ))}
		                                </div>
		                              </div>
		                              <div className="px-5 pb-5">
		                                <div className="relative h-72 border-b border-background-200 pl-11">
		                                  <div className="absolute inset-y-0 left-0 right-0">
		                                    {dailyViewTicks.map((tick, index) => (
		                                      <div
		                                        key={`${tick}-${index}`}
		                                        className="absolute left-0 right-0 border-t border-background-200/80"
		                                        style={{ top: `${index * 33.3333}%` }}
		                                      >
		                                        <span className="absolute -top-2 left-0 w-9 text-right text-[10px] font-bold text-foreground-400">
		                                          {formatNumber(tick)}
		                                        </span>
		                                      </div>
		                                    ))}
		                                  </div>
		                                  {!hasDailyViews && (
		                                    <div className="absolute inset-x-11 inset-y-0 flex items-center justify-center text-sm font-semibold text-foreground-400">
		                                      Sin visitas registradas en el periodo.
		                                    </div>
		                                  )}
		                                  <div className="relative z-10 flex h-full items-end gap-1 pl-3">
		                                    {dailyViewSeries.map((point) => {
		                                      const dateLabel = new Date(`${point.viewedOn}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
		                                      const barHeight = point.views > 0 ? Math.max(5, (point.views / maxDailyViews) * 100) : 0;
		                                      return (
		                                        <div key={point.viewedOn} className="group relative flex h-full min-w-[6px] flex-1 items-end justify-center">
		                                          <div
		                                            className={`w-full max-w-8 rounded-t-sm transition-colors ${point.views > 0 ? 'bg-accent-500 group-hover:bg-foreground-950' : 'bg-background-200'}`}
		                                            style={{ height: point.views > 0 ? `${barHeight}%` : '2px' }}
		                                          />
		                                          <span className="pointer-events-none absolute bottom-full left-1/2 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground-950 px-2.5 py-1.5 text-[11px] font-bold text-background-50 shadow-lg group-hover:block">
		                                            {dateLabel}: {formatNumber(point.views)} views
		                                          </span>
		                                        </div>
		                                      );
		                                    })}
		                                  </div>
		                                </div>
		                                <div className="mt-3 grid grid-cols-3 text-[11px] font-semibold text-foreground-400">
		                                  <span>{new Date(`${dailyViewSeries[0]?.viewedOn}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })}</span>
		                                  <span className="text-center">{formatNumber(dailyViewTotal)} views en el periodo</span>
		                                  <span className="text-right">{new Date(`${dailyViewSeries[dailyViewSeries.length - 1]?.viewedOn}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })}</span>
		                                </div>
		                              </div>
		                            </div>

		                            <div className="border-b border-background-200 xl:border-b-0">
		                              <div className="px-5 py-5">
		                                <h3 className="font-heading text-xl font-bold">Rendimiento por categoría</h3>
		                              </div>
		                              <div className="divide-y divide-background-200">
		                                {categoryPerformance.length ? categoryPerformance.map((item) => {
		                                  const share = (item.views / categoryPerformanceTotalViews) * 100;
		                                  return (
		                                    <div key={item.category} className="grid grid-cols-[130px_minmax(0,1fr)_130px] items-center gap-4 px-5 py-4 text-sm">
		                                      <span className="font-bold text-foreground-800">{categoryLabel(item.category)}</span>
		                                      <span className="h-2 bg-background-100">
		                                        <span className="block h-full bg-accent-500" style={{ width: `${Math.min(100, share)}%` }} />
		                                      </span>
		                                      <span className="text-right text-xs text-foreground-500">{formatNumber(item.views)} views · {item.posts} posts</span>
		                                    </div>
		                                  );
		                                }) : (
		                                  <p className="px-5 py-6 text-sm text-foreground-500">Sin categorías con datos todavía.</p>
		                                )}
		                              </div>
		                            </div>
		                          </div>

		                          <div>
		                            <div className="border-b border-background-200">
		                              <div className="px-5 py-5">
		                                <h3 className="font-heading text-xl font-bold">Noticias destacadas</h3>
		                              </div>
		                              <div className="divide-y divide-background-200">
		                                {topMetricPosts.length ? topMetricPosts.map((post, index) => (
		                                  <Link key={post.id || post.slug} to={`/noticia/${post.slug}`} target="_blank" className="grid grid-cols-[36px_minmax(0,1fr)] gap-3 px-5 py-4 hover:bg-background-100">
		                                    <span className="font-heading text-xl font-bold text-foreground-300">{String(index + 1).padStart(2, '0')}</span>
		                                    <span className="min-w-0">
		                                      <span className="line-clamp-2 text-sm font-bold text-foreground-950">{post.title}</span>
		                                      <span className="mt-2 flex flex-wrap gap-3 text-xs text-foreground-500">
		                                        <span><i className="ri-eye-line" /> {formatNumber(post.views)}</span>
		                                        <span><i className="ri-heart-3-line" /> {formatNumber(post.likes)}</span>
		                                        <span><i className="ri-chat-3-line" /> {formatNumber(post.comments)}</span>
		                                      </span>
		                                    </span>
		                                  </Link>
		                                )) : (
		                                  <p className="px-5 py-6 text-sm text-foreground-500">Sin noticias para clasificar todavía.</p>
		                                )}
		                              </div>
			                            </div>
			                            <div className="border-b border-background-200">
			                              <div className="px-5 py-5">
			                                <h3 className="font-heading text-xl font-bold">Clics en anuncios</h3>
			                                <p className="mt-1 text-sm text-foreground-500">Eventos reales de los banners internos del portal.</p>
			                              </div>
			                              <div className="grid grid-cols-2 border-y border-background-200">
			                                {[
			                                  ['Hoy', overview?.todayAdClicks],
			                                  ['7 días', overview?.weekAdClicks],
			                                  ['Mes', overview?.monthAdClicks],
			                                  ['Total', overview?.totalAdClicks],
			                                ].map(([label, value], index) => (
			                                  <div key={label as string} className={`px-5 py-4 ${index % 2 === 0 ? 'border-r border-background-200' : ''} ${index < 2 ? 'border-b border-background-200' : ''}`}>
			                                    <p className="text-xs font-bold uppercase tracking-wide text-foreground-400">{label as string}</p>
			                                    <p className="mt-1 font-heading text-2xl font-bold text-foreground-950">{formatNumber(Number(value || 0))}</p>
			                                  </div>
			                                ))}
			                              </div>
			                              <div className="divide-y divide-background-200">
			                                {adClickSources.length ? adClickSources.map((item) => {
			                                  const share = (item.clicks / maxAdClickSource) * 100;
			                                  return (
			                                    <div key={item.source} className="px-5 py-4">
			                                      <div className="flex items-center justify-between gap-3 text-sm">
			                                        <span className="min-w-0 truncate font-bold text-foreground-800">{item.source.replace(/_/g, ' ')}</span>
			                                        <span className="shrink-0 text-xs font-bold text-foreground-500">{formatNumber(item.clicks)}</span>
			                                      </div>
			                                      <span className="mt-2 block h-2 bg-background-100">
			                                        <span className="block h-full bg-accent-500" style={{ width: `${Math.max(6, Math.min(100, share))}%` }} />
			                                      </span>
			                                    </div>
			                                  );
			                                }) : (
			                                  <p className="px-5 py-6 text-sm text-foreground-500">Sin clics registrados en el periodo.</p>
			                                )}
			                              </div>
			                            </div>

			                            <div className="border-b border-background-200">
			                              <div className="px-5 py-5">
			                                <h3 className="font-heading text-xl font-bold">Comunidad</h3>
			                                <p className="mt-1 text-sm text-foreground-500">Cuentas creadas, altas de newsletter y push del portal.</p>
			                              </div>
			                              <div className="grid grid-cols-3 border-y border-background-200">
			                                {[
			                                  ['Cuentas', overview?.readerAccountsTotal, `${formatNumber(overview?.readerAccountsMonth || 0)} mes`],
			                                  ['Newsletter', overview?.newsletterActive, `${formatNumber(overview?.newsletterUnsubscribed || 0)} bajas`],
			                                  ['Push', overview?.pushActive, `${formatNumber(overview?.pushMonth || 0)} mes`],
			                                ].map(([label, value, helper], index) => (
			                                  <div key={label as string} className={`px-4 py-4 ${index < 2 ? 'border-r border-background-200' : ''}`}>
			                                    <p className="text-xs font-bold uppercase tracking-wide text-foreground-400">{label as string}</p>
			                                    <p className="mt-1 font-heading text-2xl font-bold text-foreground-950">{formatNumber(Number(value || 0))}</p>
			                                    <p className="mt-1 text-xs text-foreground-500">{helper as string}</p>
			                                  </div>
			                                ))}
			                              </div>
			                              <div className="divide-y divide-background-200">
			                                {accountTypes.length ? accountTypes.map((item) => {
			                                  const share = (item.total / maxAccountTypeCount) * 100;
			                                  return (
			                                    <div key={item.label} className="px-5 py-4">
			                                      <div className="flex items-center justify-between gap-3 text-sm">
			                                        <span className="min-w-0 truncate font-bold text-foreground-800">{item.label}</span>
			                                        <span className="shrink-0 text-xs font-bold text-foreground-500">{formatNumber(item.total)}</span>
			                                      </div>
			                                      <span className="mt-2 block h-2 bg-background-100">
			                                        <span className="block h-full bg-accent-500" style={{ width: `${Math.max(6, Math.min(100, share))}%` }} />
			                                      </span>
			                                    </div>
			                                  );
			                                }) : (
			                                  <p className="px-5 py-6 text-sm text-foreground-500">Sin cuentas registradas todavía.</p>
			                                )}
			                              </div>
			                            </div>

			                            <div>
			                              <div className="px-5 py-5">
			                                <h3 className="font-heading text-xl font-bold">Fila editorial</h3>
		                              </div>
		                              <div className="divide-y divide-background-200">
		                                {statusBreakdown.map((item) => (
		                                  <div key={item.status} className="flex items-center justify-between px-5 py-4">
		                                    <span className={`px-2 py-1 text-xs font-bold ${statusStyles[item.status] || 'bg-background-100 text-foreground-600'}`}>{statusLabels[item.status] || item.status}</span>
		                                    <span className="font-heading text-xl font-bold">{formatNumber(item.count)}</span>
		                                  </div>
		                                ))}
		                              </div>
		                            </div>
		                          </div>
		                        </section>
		                    </div>
                  ) : activeTab === 'team' && isAdmin ? (
                    <div className="flex h-full min-h-0 flex-col bg-background-50 xl:grid xl:grid-cols-[380px_minmax(0,1fr)]">
                      <div className="shrink-0 border-b border-background-200 bg-white p-2 xl:hidden">
                        <div className="grid grid-cols-2 rounded-lg border border-background-200 bg-background-100 p-1">
                          <button type="button" onClick={() => setMobileTeamTab('members')} className={`h-9 rounded-md text-sm font-semibold ${mobileTeamTab === 'members' ? 'bg-white text-foreground-950 shadow-sm' : 'text-foreground-500'}`}>
                            Equipo
                          </button>
                          <button type="button" onClick={() => setMobileTeamTab('invite')} className={`h-9 rounded-md text-sm font-semibold ${mobileTeamTab === 'invite' ? 'bg-white text-foreground-950 shadow-sm' : 'text-foreground-500'}`}>
                            Invitar
                          </button>
                        </div>
                      </div>
                      <form onSubmit={confirmSendInvite} className={`min-h-0 flex-col border-b border-background-200 xl:flex xl:border-b-0 xl:border-r ${mobileTeamTab === 'invite' ? 'flex flex-1' : 'hidden'}`}>
	                        <div className="px-5 py-5">
                          <h3 className="font-heading text-xl font-bold">Invitar</h3>
	                          {message && (
	                            <p className="mt-4 break-all rounded-md border border-sky-100 bg-sky-50 px-3 py-2 text-xs font-semibold leading-5 text-sky-800">
	                              {message}
	                            </p>
	                          )}
		                          <div className="mt-6 space-y-3">
		                            <label className="block">
		                              <span className="mb-1 block text-xs font-semibold text-foreground-600">Nombre</span>
		                              <input value={inviteForm.name} onChange={(event) => setInviteForm({ ...inviteForm, name: event.target.value })} placeholder="Nombre" className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-accent-500" required />
		                            </label>
		                            <label className="block">
		                              <span className="mb-1 block text-xs font-semibold text-foreground-600">Email</span>
		                              <input type="email" value={inviteForm.email} onChange={(event) => setInviteForm({ ...inviteForm, email: event.target.value })} placeholder="email@dominio.com" className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-accent-500" required />
		                            </label>
		                            <label className="block">
		                              <span className="mb-1 block text-xs font-semibold text-foreground-600">Tipo de acesso</span>
		                              <div className="relative">
		                                <select
		                                  value={inviteForm.role}
		                                  onChange={(event) => {
                                      const role = event.target.value as FormiAccessRole;
                                      setInviteForm({
                                        ...inviteForm,
                                        role,
                                        requiresApproval: role === 'admin' ? false : inviteForm.requiresApproval,
                                        canPublishDirect: role === 'admin' ? true : inviteForm.canPublishDirect,
                                      });
                                    }}
		                                  className="h-12 w-full appearance-none rounded-md border border-background-200 bg-background-50 px-3 pr-10 text-sm text-foreground-800 outline-none focus:border-accent-500"
		                                >
	                                      {formiAccessOptions.map((option) => (
	                                        <option key={option.value} value={option.value}>
                                          {option.label}
                                        </option>
	                                      ))}
		                                </select>
		                                <i className="ri-arrow-down-s-line pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-foreground-400" />
		                              </div>
		                            </label>
                            {inviteForm.role !== 'user' && inviteForm.role !== 'admin' && (
                              <div className="rounded-lg border border-background-200 bg-background-50 p-3">
                                <div className="flex items-center justify-between gap-3">
                                  <p className="text-xs font-semibold text-foreground-600">Categorias permitidas</p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInviteCategoriesTouched(false);
                                      setInviteForm((current) => ({ ...current, allowedCategories: inviteCategoryOptions }));
                                    }}
                                    className="shrink-0 text-xs font-semibold text-accent-700 underline-offset-2 transition hover:text-accent-900 hover:underline"
                                  >
                                    Resetar
                                  </button>
                                </div>
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {inviteCategoryOptions.map((category) => {
                                    const active = inviteForm.allowedCategories.includes(category);
                                    return (
                                      <button
                                        key={category}
                                        type="button"
                                        onClick={() => {
                                          setInviteCategoriesTouched(true);
                                          setInviteForm((current) => ({
                                            ...current,
                                            allowedCategories: active
                                              ? current.allowedCategories.filter((item) => item !== category)
                                              : [...current.allowedCategories, category],
                                          }));
                                        }}
                                        className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${active ? 'border-accent-300 bg-accent-50 text-accent-800' : 'border-background-200 bg-white text-foreground-600 hover:border-accent-300'}`}
                                      >
                                        {categoryLabel(category)}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                            {inviteForm.role !== 'user' && inviteForm.role !== 'admin' && (
                              <div className="space-y-2 rounded-lg border border-background-200 bg-background-50 p-3">
                                <button
                                  type="button"
                                  onClick={() => setInviteForm((current) => ({
                                    ...current,
                                    requiresApproval: !current.requiresApproval,
                                    canPublishDirect: current.requiresApproval,
                                  }))}
                                  className="flex w-full items-center justify-between gap-3 text-left text-sm font-semibold text-foreground-700"
                                  role="switch"
                                  aria-checked={inviteForm.requiresApproval}
                                >
                                  <span>Pasar por aprobación</span>
                                  <span className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition ${inviteForm.requiresApproval ? 'bg-accent-600' : 'bg-background-300'}`}>
                                    <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${inviteForm.requiresApproval ? 'translate-x-6' : 'translate-x-1'}`} />
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInviteForm((current) => ({
                                    ...current,
                                    canPublishDirect: !(current.canPublishDirect && !current.requiresApproval),
                                    requiresApproval: current.canPublishDirect && !current.requiresApproval,
                                  }))}
                                  className="flex w-full items-center justify-between gap-3 text-left text-sm font-semibold text-foreground-700"
                                  role="switch"
                                  aria-checked={inviteForm.canPublishDirect && !inviteForm.requiresApproval}
                                >
                                  <span>Publicar a voluntad</span>
                                  <span className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition ${inviteForm.canPublishDirect && !inviteForm.requiresApproval ? 'bg-accent-600' : 'bg-background-300'}`}>
                                    <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${inviteForm.canPublishDirect && !inviteForm.requiresApproval ? 'translate-x-6' : 'translate-x-1'}`} />
                                  </span>
                                </button>
                              </div>
                            )}
	                          </div>
	                        </div>
                        <div className="mt-auto border-t border-background-200 px-5 py-4">
                          <button disabled={inviteLoading} className="h-12 w-full rounded-md bg-foreground-950 px-4 text-sm font-bold text-background-50 hover:bg-foreground-800 disabled:opacity-60">
                            {inviteLoading ? 'Enviando...' : 'Invitar'}
                          </button>
                        </div>
                      </form>
                      <section className={`min-h-0 flex-1 flex-col xl:flex ${mobileTeamTab === 'members' ? 'flex' : 'hidden'}`}>
                        <div className="flex shrink-0 items-center justify-between border-b border-background-200 px-5 py-5">
                          <div>
	                            <h3 className="font-heading text-xl font-bold">Equipo</h3>
	                          </div>
	                        </div>
                        <div className="min-h-0 flex-1 overflow-auto">
                          {teamLoading ? (
                            <div className="flex min-h-[260px] items-center justify-center px-5 py-12" aria-label="Cargando equipo">
                              <span className="h-9 w-9 animate-spin rounded-full border-2 border-background-200 border-t-accent-600" />
                            </div>
                          ) : teamMembers.length ? teamMembers.map((member) => (
                            <div key={member.id} className="flex flex-col gap-3 border-b border-background-100 px-5 py-4 last:border-b-0 sm:flex-row sm:items-center sm:gap-4">
                              <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-background-100 text-xs font-bold text-foreground-600">
                                {member.avatar_url ? <img src={member.avatar_url} alt="" className="h-full w-full object-cover" /> : initialsFromName(member.display_name)}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="font-bold text-foreground-950">{member.display_name}</p>
                                  <span className={`rounded-full px-2 py-1 text-[11px] font-bold ${
                                    !member.active
                                      ? 'bg-red-50 text-red-700'
                                      : !member.invite_accepted_at
                                        ? 'bg-amber-50 text-amber-700'
                                      : memberHasEditorialAccess(member)
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-background-100 text-foreground-600'
                                  }`}>
                                    {!member.active
                                      ? 'Revogado'
                                      : !member.invite_accepted_at
                                        ? 'Invitación pendiente'
                                        : memberHasEditorialAccess(member)
                                          ? 'Acesso editorial'
                                          : 'Sin editorial'}
                                  </span>
                                  {member.id === profile?.id && (
                                    <span className="rounded-full bg-background-100 px-2 py-1 text-[11px] font-bold text-foreground-500">Tú</span>
                                  )}
                                </div>
                                <p className="mt-1 truncate text-xs text-foreground-500">{member.email}</p>
                                <p className="mt-1 text-xs font-semibold text-foreground-700">{member.formi_role_label || formiAccessLabels[memberFormiAccessRole(member)]}</p>
                              </div>
                              <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto">
                                <select
                                  value={memberFormiAccessRole(member)}
                                  disabled={member.id === profile?.id || !member.formi_user_uid || Boolean(teamActionId)}
                                  onChange={(event) => confirmChangeTeamRole(member, event.target.value as FormiAccessRole)}
                                  className="h-9 min-w-0 flex-1 rounded-md border border-background-200 bg-background-50 px-2 text-xs font-bold text-foreground-700 outline-none hover:border-accent-400 focus:border-accent-500 disabled:cursor-not-allowed disabled:opacity-60 sm:min-w-[230px] sm:flex-none"
                                  aria-label={`Tipo de acesso de ${member.display_name}`}
                                >
	                                  {formiAccessOptions.map((option) => (
	                                    <option key={option.value} value={option.value}>
	                                      {option.label}
	                                    </option>
	                                  ))}
                                </select>
                                {member.active && !member.invite_accepted_at && (
                                  <button
                                    type="button"
                                    onClick={() => confirmResendInvite(member)}
                                    disabled={Boolean(teamActionId)}
                                    className="flex h-9 w-9 items-center justify-center rounded-md text-foreground-500 hover:bg-background-100 hover:text-accent-700"
                                    aria-label={`Reenviar convite para ${member.display_name}`}
                                    title="Reenviar convite"
                                  >
                                    <i className="ri-mail-send-line" />
                                  </button>
                                )}
                                {member.id !== profile?.id && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => confirmToggleTeamAccess(member)}
                                      disabled={Boolean(teamActionId)}
                                      className={`flex h-9 w-9 items-center justify-center rounded-md ${member.active ? 'text-foreground-500 hover:bg-red-50 hover:text-red-700' : 'text-foreground-500 hover:bg-emerald-50 hover:text-emerald-700'} disabled:opacity-60`}
                                      aria-label={member.active ? `Revogar acesso de ${member.display_name}` : `Reativar acesso de ${member.display_name}`}
                                      title={member.active ? 'Revogar acesso' : 'Reativar acesso'}
                                    >
                                      <i className={member.active ? 'ri-lock-line' : 'ri-lock-unlock-line'} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => confirmDeleteTeamMember(member)}
                                      disabled={Boolean(teamActionId)}
                                      className="flex h-9 w-9 items-center justify-center rounded-md text-red-600 hover:bg-red-50 disabled:opacity-60"
                                      aria-label={member.formi_user_uid ? `Remover acesso editorial de ${member.display_name}` : `Excluir convite de ${member.display_name}`}
                                      title={member.formi_user_uid ? 'Remover acesso editorial' : 'Excluir convite'}
                                    >
                                      <i className="ri-delete-bin-line" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          )) : (
                            <div className="flex min-h-[260px] items-center justify-center px-5 py-12 text-center">
                              {teamLoadError ? (
                                <p className="max-w-md text-sm font-semibold leading-relaxed text-red-700">{teamLoadError}</p>
                              ) : teamLoaded ? (
                                <p className="text-sm font-semibold text-foreground-500">No se encontró ningún miembro.</p>
                              ) : (
                                <span className="h-9 w-9 animate-spin rounded-full border-2 border-background-200 border-t-accent-600" aria-label="Cargando equipo" />
                              )}
                            </div>
                          )}
                        </div>
                      </section>
                    </div>
	                  ) : activeTab === 'subscriptions' ? (
		                    <div className="min-h-[calc(100vh-7rem)] bg-background-50 px-5 py-6 pb-24 md:h-full md:overflow-auto md:px-8 md:pb-6">
	                      <div className="mx-auto flex min-h-[520px] max-w-[760px] items-center justify-center">
	                        <section className="w-full rounded-xl border border-background-200 bg-background-50 p-6 text-center">
	                          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
	                            <i className="ri-checkbox-circle-line text-xl" />
	                          </div>
	                          <p className="mt-5 text-xs font-bold uppercase tracking-wide text-foreground-400">Cuenta activa</p>
	                          <h3 className="mt-1 font-heading text-3xl font-bold text-foreground-950">Cuenta gratuita</h3>
	                          <p className="mx-auto mt-3 max-w-[520px] text-sm leading-relaxed text-foreground-500">
	                            Tu acceso gratuito a AS Noticias está activo.
	                          </p>
	                        </section>
	                      </div>
	                    </div>
	                  ) : activeTab === 'notifications' ? (
		                    <div className="min-h-[calc(100vh-7rem)] bg-background-50 px-5 py-6 pb-24 md:h-full md:overflow-auto md:px-8 md:pb-6">
	                      <div className="mx-auto max-w-[860px]">
	                        <section className="rounded-xl border border-background-200 bg-white shadow-sm">
	                          <header className="border-b border-background-200 px-5 py-5 md:px-6">
	                            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
	                              <div>
	                                <h3 className="font-heading text-2xl font-bold text-foreground-950">Notificaciones</h3>
	                                <p className="mt-1 text-sm leading-relaxed text-foreground-500">
	                                  Gestiona qué avisos quieres recibir por email y por navegador. El push también funciona para visitantes sin iniciar sesión; aquí solo puedes administrar tu cuenta.
	                                </p>
	                              </div>
	                              <button
	                                type="button"
	                                onClick={() => void enableAccountPushNotifications()}
	                                disabled={pushSaving || pushPermission === 'granted' || !canUsePushNotifications()}
	                                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-accent-500 px-4 text-sm font-bold text-background-50 hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
	                              >
	                                <i className={pushSaving ? 'ri-loader-4-line animate-spin' : 'ri-notification-badge-line'} />
	                                {pushSaving ? 'Activando...' : pushPermission === 'granted' ? 'Push activo' : 'Activar push'}
	                              </button>
	                            </div>
	                            <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
	                              <span className={`rounded-full px-3 py-1 ${pushPermission === 'granted' ? 'bg-emerald-50 text-emerald-700' : pushPermission === 'denied' ? 'bg-red-50 text-red-700' : 'bg-background-100 text-foreground-600'}`}>
	                                Navegador: {pushPermission === 'granted' ? 'autorizado' : pushPermission === 'denied' ? 'bloqueado' : canUsePushNotifications() ? 'pendiente' : 'no disponible'}
	                              </span>
	                              <span className="rounded-full bg-background-100 px-3 py-1 text-foreground-600">
	                                Email: {authUser?.email || profile?.email || 'cuenta'}
	                              </span>
	                            </div>
	                          </header>
	                          <div className="divide-y divide-background-100">
	                            {[
	                              {
	                                key: 'newsEmail' as const,
	                                icon: 'ri-mail-send-line',
	                                title: 'Noticias por email',
	                                description: 'Recibir avisos editoriales importantes y resúmenes enviados con los templates de AS Noticias.',
	                                channel: 'Email',
	                              },
	                              {
	                                key: 'newsPush' as const,
	                                icon: 'ri-notification-3-line',
	                                title: 'Noticias por push',
	                                description: 'Avisos en el navegador cuando se publique una noticia relevante.',
	                                channel: 'Push',
	                              },
	                              {
	                                key: 'breakingPush' as const,
	                                icon: 'ri-alarm-warning-line',
	                                title: 'Última hora por push',
	                                description: 'Alertas inmediatas solo para noticias urgentes o de servicio público.',
	                                channel: 'Push',
	                              },
	                              {
	                                key: 'commentsEmail' as const,
	                                icon: 'ri-chat-3-line',
	                                title: 'Comentarios por email',
	                                description: 'Respuestas, actividad y avisos relacionados con tus comentarios.',
	                                channel: 'Email',
	                              },
	                              {
	                                key: 'commentsPush' as const,
	                                icon: 'ri-message-3-line',
	                                title: 'Comentarios por push',
	                                description: 'Avisos del navegador cuando haya actividad en conversaciones donde participas.',
	                                channel: 'Push',
	                              },
	                              {
	                                key: 'newsletterEmail' as const,
	                                icon: 'ri-newspaper-line',
	                                title: 'Newsletter',
	                                description: 'Recibir la newsletter principal de AS Noticias en tu email.',
	                                channel: 'Email',
	                              },
	                              {
	                                key: 'marketingEmail' as const,
	                                icon: 'ri-megaphone-line',
	                                title: 'Comunicaciones comerciales',
	                                description: 'Recibir campañas, promociones y novedades de anunciantes o colaboradores.',
	                                channel: 'Email',
	                              },
	                            ].map((item) => {
	                              const enabled = notificationPreferences[item.key];
	                              const savingThis = notificationSavingKey === item.key;
	                              return (
	                                <div key={item.key} className="flex items-center gap-4 px-5 py-4 md:px-6">
	                                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-background-100 text-foreground-700">
	                                    <i className={item.icon} />
	                                  </span>
	                                  <div className="min-w-0 flex-1">
	                                    <div className="flex flex-wrap items-center gap-2">
	                                      <p className="font-bold text-foreground-950">{item.title}</p>
	                                      <span className="rounded-full bg-accent-50 px-2 py-0.5 text-[11px] font-bold text-accent-700">{item.channel}</span>
	                                    </div>
	                                    <p className="mt-1 text-sm leading-relaxed text-foreground-500">{item.description}</p>
	                                  </div>
	                                  <button
	                                    type="button"
	                                    role="switch"
	                                    aria-checked={enabled}
	                                    disabled={Boolean(notificationSavingKey)}
	                                    onClick={() => void saveNotificationPreference(item.key, !enabled)}
	                                    className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-60 ${enabled ? 'bg-accent-500' : 'bg-background-300'}`}
	                                  >
	                                    <span className={`absolute top-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[10px] shadow transition ${enabled ? 'left-6 text-accent-700' : 'left-1 text-foreground-400'}`}>
	                                      {savingThis ? <i className="ri-loader-4-line animate-spin" /> : enabled ? <i className="ri-check-line" /> : null}
	                                    </span>
	                                  </button>
	                                </div>
	                              );
	                            })}
	                          </div>
	                        </section>
	                      </div>
	                    </div>
	                  ) : activeTab === 'security' ? (
		                    <div className="min-h-[calc(100vh-7rem)] bg-background-50 px-5 py-6 pb-24 md:h-full md:min-h-0 md:overflow-auto md:px-8 md:pb-6">
	                      <div className="mx-auto grid max-w-[980px] gap-4 lg:grid-cols-2">
		                        <form onSubmit={confirmPasswordUpdate} className="flex min-h-[420px] flex-col rounded-xl border border-background-200 bg-background-50 p-5">
		                          <div>
		                            <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-full bg-background-100 text-foreground-700">
		                              <i className="ri-lock-password-line text-xl" />
		                            </div>
		                            <h3 className="font-heading text-2xl font-bold text-foreground-950">Cambiar contraseña</h3>
		                            <p className="mt-2 text-sm leading-relaxed text-foreground-500">Usa una contraseña fuerte para proteger tu cuenta AS Noticias.</p>
		                          </div>
		                          <div className="mt-5 space-y-3">
	                            <label className="block">
	                              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-foreground-500">Nueva contraseña</span>
	                              <div className="relative">
	                                <input
	                                  type={showPasswordFields.password ? 'text' : 'password'}
	                                  value={passwordForm.password}
	                                  onChange={(event) => setPasswordForm({ ...passwordForm, password: event.target.value })}
	                                  placeholder="Crea una contraseña de 8 caracteres"
	                                  autoComplete="new-password"
	                                  className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 pr-11 text-sm outline-none focus:border-accent-500"
	                                />
	                                <button type="button" onClick={() => setShowPasswordFields((current) => ({ ...current, password: !current.password }))} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-foreground-500 hover:bg-background-100" aria-label={showPasswordFields.password ? 'Ocultar contraseña' : 'Ver contraseña'}>
	                                  <i className={showPasswordFields.password ? 'ri-eye-off-line' : 'ri-eye-line'} />
	                                </button>
	                              </div>
	                            </label>
	                            <label className="block">
	                              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-foreground-500">Confirmar contraseña</span>
	                              <div className="relative">
	                                <input
	                                  type={showPasswordFields.confirm ? 'text' : 'password'}
	                                  value={passwordForm.confirm}
	                                  onChange={(event) => setPasswordForm({ ...passwordForm, confirm: event.target.value })}
	                                  placeholder="Repite la nueva contraseña"
	                                  autoComplete="new-password"
	                                  className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 pr-11 text-sm outline-none focus:border-accent-500"
	                                />
	                                <button type="button" onClick={() => setShowPasswordFields((current) => ({ ...current, confirm: !current.confirm }))} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-foreground-500 hover:bg-background-100" aria-label={showPasswordFields.confirm ? 'Ocultar contraseña' : 'Ver contraseña'}>
	                                  <i className={showPasswordFields.confirm ? 'ri-eye-off-line' : 'ri-eye-line'} />
	                                </button>
	                              </div>
	                            </label>
	                          </div>
		                          <div className="mt-auto pt-6">
		                            <button disabled={passwordSaving} className="h-11 w-full rounded-md bg-foreground-950 px-4 text-sm font-bold text-background-50 hover:bg-foreground-800 disabled:opacity-60">
		                              {passwordSaving ? 'Actualizando...' : 'Actualizar contraseña'}
		                            </button>
		                          </div>
	                        </form>

		                        <section className="flex min-h-[420px] flex-col rounded-xl border border-background-200 bg-background-50 p-5">
		                          <div className="flex items-start justify-between gap-4">
		                            <div>
		                              <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-full bg-accent-100 text-accent-700">
		                                <i className="ri-mail-lock-line text-xl" />
		                              </div>
		                              <h3 className="font-heading text-2xl font-bold text-foreground-950">Verificação em duas etapas</h3>
		                              <p className="mt-2 text-sm leading-relaxed text-foreground-500">Receba um código por email ao entrar na conta.</p>
		                            </div>
		                            <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${profile?.two_factor_enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-background-100 text-foreground-500'}`}>
		                              {profile?.two_factor_enabled ? 'Ativa' : 'Desativada'}
		                            </span>
		                          </div>
		                          <div className="mt-auto pt-6">
		                            {profile?.two_factor_enabled ? (
		                              <button type="button" onClick={confirmDisableTwoFactor} className="h-11 w-full rounded-md border border-background-200 px-4 text-sm font-bold text-foreground-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700">
		                                Desativar verificação
		                              </button>
		                            ) : (
		                              <>
		                                {!securityOtpSent ? (
		                                  <button type="button" onClick={sendSecurityOtp} disabled={securityOtpLoading} className="h-11 w-full rounded-md bg-foreground-950 px-4 text-sm font-bold text-background-50 hover:bg-foreground-800 disabled:opacity-60">
		                                    {securityOtpLoading ? 'Enviando...' : 'Activar dos pasos'}
		                                  </button>
		                                ) : (
		                                  <form onSubmit={confirmEnableTwoFactor} className="space-y-3">
		                                  <input
		                                    value={securityCode}
		                                    onChange={(event) => setSecurityCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
	                                    placeholder="000000"
	                                    inputMode="numeric"
	                                    className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 text-center text-xl font-bold tracking-[0.28em] outline-none focus:border-accent-500"
	                                  />
	                                  <button disabled={securityOtpLoading || securityCode.length !== 6} className="h-11 w-full rounded-md bg-accent-500 px-4 text-sm font-bold text-background-50 hover:bg-accent-600 disabled:opacity-60">
	                                    Confirmar ativação
	                                  </button>
	                                  {securityOtpCooldown > 0 ? (
	                                    <p className="text-center text-xs text-foreground-500">Você poderá reenviar em {securityOtpCooldown}s.</p>
	                                  ) : (
	                                    <button type="button" onClick={sendSecurityOtp} disabled={securityOtpLoading} className="mx-auto block text-xs font-semibold text-foreground-500 underline underline-offset-4 hover:text-accent-700">
		                                      Reenviar código
		                                    </button>
		                                  )}
		                                  </form>
		                                )}
		                              </>
		                            )}
		                          </div>
		                        </section>
	                      </div>
	                    </div>
	                  ) : activeTab === 'profile' ? (
                    <div className="min-h-[calc(100vh-7rem)] bg-background-50 md:h-full md:min-h-0 md:overflow-auto">
                      {!profileEditing ? (
	                        <section className={`grid min-h-full grid-cols-1 ${profileCompletion < 100 ? 'lg:grid-cols-[minmax(0,1fr)_360px]' : ''}`}>
	                          <div className="flex min-h-full flex-col px-6 pt-8 lg:px-8">
                            <div className="flex flex-col gap-6 sm:flex-row">
                              <div className="relative h-32 w-32 shrink-0 overflow-hidden rounded-full bg-background-100 shadow-sm">
                                {profileAvatarUrl ? (
                                  <img src={profileAvatarUrl} alt="" className="h-full w-full object-cover" />
                                ) : (
                                  <span className="flex h-full w-full items-center justify-center font-heading text-4xl font-bold text-foreground-500">
                                    {initialsFromName(profileDisplayName)}
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold uppercase tracking-wide text-foreground-400">@{profilePublicSlug}</p>
                                    <h3 className="mt-1 font-heading text-4xl font-bold leading-tight text-foreground-950">{profileDisplayName}</h3>
                                    <p className="mt-2 text-base font-semibold text-foreground-700">{profileJobTitle}</p>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    <Link to={profilePublicPath} target="_blank" className="inline-flex h-10 items-center gap-2 rounded-md border border-background-200 px-3 text-sm font-bold text-foreground-700 hover:border-accent-500 hover:text-accent-700">
                                      <i className="ri-external-link-line" />
                                      Ver público
                                    </Link>
                                    <button type="button" onClick={() => setProfileEditing(true)} className="inline-flex h-10 items-center gap-2 rounded-md bg-foreground-950 px-3 text-sm font-bold text-background-50 hover:bg-foreground-800">
                                      <i className="ri-edit-line" />
                                      Editar perfil
                                    </button>
                                  </div>
                                </div>
                                <p className="mt-6 max-w-3xl text-base leading-8 text-foreground-600">
                                  {profileBio || 'Adicione uma descrição profissional para explicar sua cobertura, experiência e linha editorial.'}
                                </p>
	                                <div className="mt-6 flex flex-wrap gap-2">
	                                  {profileSocialLinks.length ? profileSocialLinks.map(({ key, label, icon, href }) => (
	                                    <a key={key} href={href} target="_blank" rel="noreferrer" title={label} aria-label={label} className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-background-200 text-foreground-700 hover:border-accent-500 hover:text-accent-700">
	                                      <i className={`${icon} text-lg`} />
	                                      <span className="sr-only">{label}</span>
                                    </a>
                                  )) : (
	                                    <p className="text-sm text-foreground-500">Inclua redes e canais para fortalecer a página pública do autor.</p>
	                                  )}
	                                </div>
	                              </div>
	                            </div>
		                            <div className="-mx-6 mt-10 flex min-h-[560px] flex-1 items-stretch border-t border-background-200 lg:-mx-8">
	                              <div className="relative mx-auto flex min-h-full w-full max-w-[780px] flex-1 before:absolute before:-bottom-[100vh] before:left-9 before:top-0 before:w-px before:bg-background-200 md:before:left-12">
	                                <ProfileActivityFeed
	                                  profile={{
	                                    slug: profilePublicSlug,
	                                    display_name: profileDisplayName,
	                                    avatar_url: profileAvatarUrl || null,
	                                    job_title: profileJobTitle,
	                                    bio: profileBio,
	                                  }}
	                                  items={accountActivityItems}
	                                  showRail={false}
	                                />
	                              </div>
	                            </div>
	                          </div>
	                          {profileCompletion < 100 && (
	                          <aside className="px-6 py-8 lg:border-l lg:border-background-200 lg:px-8">
	                            <p className="text-xs font-bold uppercase tracking-wide text-foreground-400">Qualidade do perfil</p>
	                            <div className="mt-3 flex items-end gap-2">
	                              <span className="font-heading text-5xl font-bold text-foreground-950">{profileCompletion}%</span>
	                              <span className="pb-2 text-sm font-semibold text-foreground-500">preenchido</span>
                            </div>
                            <div className="mt-5 h-2 overflow-hidden rounded-full bg-background-100">
                              <span className="block h-full rounded-full bg-accent-500" style={{ width: `${profileCompletion}%` }} />
                            </div>
                            <div className="mt-6 space-y-3">
                              {profileChecklist.map((item) => (
                                <div key={item.label} className="flex items-center justify-between text-sm">
                                  <span className="font-semibold text-foreground-700">{item.label}</span>
                                  <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full ${item.done ? 'bg-emerald-50 text-emerald-700' : 'bg-background-100 text-foreground-400'}`}>
                                    <i className={item.done ? 'ri-check-line' : 'ri-add-line'} />
                                  </span>
	                                </div>
	                              ))}
	                            </div>
	                          </aside>
	                          )}
	                        </section>
                      ) : (
                        <section className="flex min-h-full flex-col">
                          <div className="flex shrink-0 flex-col gap-3 border-b border-background-200 px-6 py-5 md:flex-row md:items-center md:justify-between">
                            <div>
                              <p className="text-xs font-bold uppercase tracking-wide text-foreground-400">Edição do autor</p>
                              <h3 className="font-heading text-2xl font-bold text-foreground-950">Dados públicos do perfil</h3>
                            </div>
                            <Link to={profilePublicPath} target="_blank" className="inline-flex h-10 w-fit items-center gap-2 rounded-md border border-background-200 px-3 text-sm font-bold text-foreground-700 hover:border-accent-500 hover:text-accent-700">
                              <i className="ri-external-link-line" />
                              Ver público
                            </Link>
                          </div>
                          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)]">
                            <div className="px-6 py-6 lg:border-r lg:border-background-200">
                              <div className="mx-auto h-44 w-44 overflow-hidden rounded-full bg-background-100">
                                {profileAvatarUrl ? (
                                  <img src={profileAvatarUrl} alt="" className="h-full w-full object-cover" />
                                ) : (
                                  <span className="flex h-full w-full items-center justify-center font-heading text-5xl font-bold text-foreground-500">
                                    {initialsFromName(profileDisplayName)}
                                  </span>
                                )}
                              </div>
                              <input ref={profileAvatarInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/avif" className="hidden" onChange={(event) => event.target.files?.[0] && uploadEditorialAvatar(event.target.files[0])} />
                              <button type="button" onClick={() => profileAvatarInputRef.current?.click()} disabled={profileUploading} className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-md border border-background-200 text-sm font-bold text-foreground-700 hover:border-accent-500 hover:text-accent-700 disabled:opacity-60">
                                <i className="ri-image-add-line" />
                                {profileUploading ? 'Subiendo...' : 'Cambiar foto'}
                              </button>
                              <p className="mt-3 text-center text-xs leading-relaxed text-foreground-500">Proporção 1:1.</p>
                            </div>
                            <div className="min-h-0 overflow-visible px-6 py-6 md:overflow-auto">
                              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <label className="block">
                                  <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-foreground-500">Nome público</span>
                                  <input value={profileDraft.display_name} onChange={(event) => setProfileDraft({ ...profileDraft, display_name: event.target.value })} className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-accent-500" />
                                </label>
                                <label className="block">
                                  <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-foreground-500">Cargo</span>
                                  <input value={profileDraft.job_title} onChange={(event) => setProfileDraft({ ...profileDraft, job_title: event.target.value })} className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-accent-500" />
                                </label>
                                <label className="block md:col-span-2">
                                  <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-foreground-500">User</span>
                                  <div className="flex overflow-hidden rounded-md border border-background-200 bg-background-50 focus-within:border-accent-500">
                                    <span className="flex items-center border-r border-background-200 bg-background-100 px-3 text-sm font-bold text-foreground-500">@</span>
                                    <input value={profileDraft.slug} onChange={(event) => setProfileDraft({ ...profileDraft, slug: normalizePublicSlug(event.target.value) })} placeholder="redaccion" className="h-12 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" />
                                  </div>
                                  <span className="mt-1.5 block text-xs text-foreground-400">URL pública: asnoticias.es/@{profilePublicSlug || 'user'}</span>
                                </label>
	                                <label className="block md:col-span-2">
	                                  <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-foreground-500">Sobre</span>
	                                  <textarea value={profileDraft.bio} onChange={(event) => setProfileDraft({ ...profileDraft, bio: event.target.value.slice(0, MAX_PROFILE_BIO_LENGTH) })} maxLength={MAX_PROFILE_BIO_LENGTH} rows={6} className="w-full resize-y rounded-md border border-background-200 bg-background-50 px-3 py-3 text-sm leading-7 outline-none focus:border-accent-500" />
	                                  <span className="mt-1.5 block text-right text-xs text-foreground-400">{profileDraft.bio.length}/{MAX_PROFILE_BIO_LENGTH}</span>
	                                </label>
                              </div>
                              <div className="mt-6">
                                <div className="mb-3 flex items-center justify-between gap-3">
                                  <span className="text-xs font-bold uppercase tracking-wide text-foreground-500">Redes sociais e canais</span>
                                  <span className="text-xs font-semibold text-foreground-400">{profileSocialLinks.length}/{socialProfileFields.length} preenchidas</span>
                                </div>
                                <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                                  {socialProfileFields.map(({ key, label, icon, prefix }) => (
                                    <label key={key} className="block">
                                      <span className="mb-1.5 flex items-center gap-2 text-xs font-bold text-foreground-600">
                                        <i className={`${icon} text-base text-foreground-500`} />
                                        {label}
                                      </span>
                                      <div className="flex overflow-hidden rounded-md border border-background-200 bg-background-50 focus-within:border-accent-500">
                                        {key !== 'website_url' && (
                                          <span className="flex max-w-[58%] items-center gap-1 truncate border-r border-background-200 bg-background-100 px-3 text-xs font-bold text-foreground-500">
                                            {displaySocialPrefix(prefix)}
                                          </span>
                                        )}
                                        <input
                                          value={getSocialHandle(profileDraft[key], prefix)}
                                          onChange={(event) => setProfileDraft({ ...profileDraft, [key]: buildSocialUrl(prefix, event.target.value) })}
                                          className="h-12 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
                                          aria-label={label}
                                        />
                                      </div>
                                    </label>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className="sticky bottom-0 flex shrink-0 flex-col gap-2 border-t border-background-200 bg-background-50 px-6 py-4 sm:flex-row sm:justify-end">
                            <button type="button" onClick={() => { setProfileDraft(profileToDraft(profile)); setProfileEditing(false); }} className="inline-flex h-11 items-center justify-center rounded-md border border-background-200 px-5 text-sm font-bold text-foreground-700 hover:border-foreground-400">
                              Cancelar
                            </button>
                            <button type="button" onClick={confirmSaveEditorialProfile} disabled={profileSaving || profileUploading} className="inline-flex h-11 items-center justify-center rounded-md bg-accent-500 px-5 text-sm font-bold text-background-50 hover:bg-accent-600 disabled:opacity-60">
                              {profileSaving ? 'Guardando...' : 'Guardar perfil'}
                            </button>
                          </div>
                        </section>
                      )}
                    </div>
	                  ) : activeTab === 'studio' ? (
	                    <div className="flex h-full min-h-0 w-full max-w-full flex-col overflow-hidden bg-background-50">
	                      <header className="flex min-w-0 max-w-full shrink-0 flex-col gap-2 overflow-hidden border-b border-background-200 bg-white px-3 py-2 md:gap-3 md:px-5 md:py-4 lg:flex-row lg:items-center lg:justify-between">
	                        <div className="hidden md:block">
	                          <h2 className="font-heading text-xl font-bold text-foreground-950">Generador de contenido</h2>
	                          {radarPanelTab === 'suggestions' && (
	                            <p className="mt-1 text-sm text-foreground-500">
	                              {filteredEditorialSuggestions.length === 0
	                                ? `0 pautas visibles · ${formatDateKeyForDisplay(radarDateFilter)}`
	                                : `${filteredEditorialSuggestions.length} de ${radarSourceSuggestions.length} pautas visibles · ${formatDateKeyForDisplay(radarDateFilter)}`}
	                            </p>
	                          )}
	                          {radarPanelTab === 'reels' && (
	                            <p className="mt-1 text-sm text-foreground-500">{generatedReelSuggestions.length} vídeos generados</p>
	                          )}
	                          {radarPanelTab === 'public' && (
	                            <p className="mt-1 text-sm text-foreground-500">{filteredPublicNewsSuggestions.length} de {publicNewsSuggestions.length} sugerencias del público</p>
	                          )}
	                        </div>
	                        <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 lg:w-auto">
	                          <div className="grid w-full min-w-0 max-w-full grid-cols-4 overflow-hidden rounded-lg border border-background-200 bg-background-100 p-1 md:inline-flex md:w-auto">
	                            <button type="button" onClick={() => handleStudioPanelTabChange('suggestions')} className={`h-8 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-md px-2 text-xs font-medium transition md:h-9 md:px-3 md:text-sm ${radarPanelTab === 'suggestions' ? 'bg-white text-foreground-950 shadow-sm' : 'text-foreground-500 hover:text-foreground-850'}`}>
	                              Sugerencias
	                            </button>
	                            <button type="button" onClick={() => handleStudioPanelTabChange('public')} className={`h-8 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-md px-2 text-xs font-medium transition md:h-9 md:px-3 md:text-sm ${radarPanelTab === 'public' ? 'bg-white text-foreground-950 shadow-sm' : 'text-foreground-500 hover:text-foreground-850'}`}>
	                              Público
	                            </button>
	                            <button type="button" onClick={() => handleStudioPanelTabChange('manual')} className={`h-8 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-md px-2 text-xs font-medium transition md:h-9 md:px-3 md:text-sm ${radarPanelTab === 'manual' ? 'bg-white text-foreground-950 shadow-sm' : 'text-foreground-500 hover:text-foreground-850'}`}>
	                              Generador
	                            </button>
	                            <button type="button" onClick={() => handleStudioPanelTabChange('reels')} className={`h-8 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-md px-2 text-xs font-medium transition md:h-9 md:px-3 md:text-sm ${radarPanelTab === 'reels' ? 'bg-white text-foreground-950 shadow-sm' : 'text-foreground-500 hover:text-foreground-850'}`}>
	                              Vídeos
	                            </button>
	                          </div>
	                        </div>
	                      </header>

	                      {radarPanelTab === 'suggestions' ? (
	                        <>
                          <div className="relative z-30 max-w-full shrink-0 overflow-visible border-b border-background-200 bg-white px-3 py-2 md:px-5 md:py-3">
                            <div className="flex gap-2 lg:items-center">
                              <label className="relative min-w-0 flex-1">
                                <i className="ri-search-line pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-foreground-400" />
                                <input type="search" value={radarQuery} onChange={(event) => setRadarQuery(event.target.value)} placeholder="Buscar pauta" className="h-9 w-full rounded-md border border-background-200 bg-background-50 pl-9 pr-3 text-sm outline-none transition focus:border-accent-500 md:h-10" />
                              </label>
                              <div ref={radarFilterRef} className="relative flex items-center gap-2" data-radar-filter-root>
                                <button type="button" onClick={() => setRadarFavoritesOnly((current) => !current)} className={`flex h-9 w-9 items-center justify-center rounded-md border transition md:h-10 md:w-10 ${radarFavoritesOnly ? 'border-amber-300 bg-amber-50 text-amber-600' : 'border-background-200 bg-background-50 text-foreground-500 hover:border-foreground-300'}`} aria-label={radarFavoritesOnly ? 'Mostrar todas las pautas' : 'Mostrar solo favoritas'} title={radarFavoritesOnly ? 'Mostrar todas' : 'Solo favoritas'}>
                                  <i className={radarFavoritesOnly ? 'ri-star-fill' : 'ri-star-line'} />
                                </button>
                                <button type="button" onClick={() => setRadarFilterOpen((current) => !current)} className="flex h-9 w-9 items-center justify-center gap-2 rounded-md border border-background-200 bg-background-50 text-sm font-bold text-foreground-700 transition hover:border-foreground-300 md:h-10 md:w-auto md:px-3" aria-expanded={radarFilterOpen} aria-label="Abrir filtros de sugerencias">
                                  <i className="ri-filter-3-line" />
                                  <span className="hidden md:inline">Filtros</span>
                                </button>
                                {radarFilterOpen && (
                                  <div className="absolute right-0 top-12 z-[2147483646] w-[300px] rounded-lg border border-background-200 bg-white p-3 shadow-xl max-sm:fixed max-sm:inset-x-3 max-sm:top-[8.5rem] max-sm:max-h-[calc(100dvh-9.25rem)] max-sm:w-auto max-sm:overflow-y-auto">
	                                    <label className="block">
	                                      <span className="mb-1.5 block text-xs font-bold text-foreground-500">Fecha</span>
	                                      <div className="flex gap-2">
	                                        <input type="date" value={radarDateFilter} onChange={(event) => setRadarDateFilter(event.target.value || getMadridDateKey())} className="h-10 min-w-0 flex-1 rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-accent-500" />
	                                        <button type="button" onClick={() => setRadarDateFilter(getMadridDateKey())} className="h-10 rounded-md border border-background-200 px-3 text-xs font-bold text-foreground-600 hover:border-accent-300 hover:text-accent-700">Hoy</button>
	                                      </div>
	                                    </label>
	                                    <label className="mt-3 block">
	                                      <span className="mb-1.5 block text-xs font-bold text-foreground-500">Territorio</span>
	                                      <select value={radarTerritoryFilter} onChange={(event) => setRadarTerritoryFilter(event.target.value)} className="h-10 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-accent-500">
	                                        <option value="all">Todos</option>
	                                        {radarTerritoryOptions.map((territory) => <option key={territory} value={territory}>{territory}</option>)}
	                                      </select>
	                                    </label>
	                                    <label className="mt-3 block">
	                                      <span className="mb-1.5 block text-xs font-bold text-foreground-500">Categoría</span>
	                                      <select value={radarCategoryFilter} onChange={(event) => setRadarCategoryFilter(event.target.value)} className="h-10 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-accent-500">
	                                        <option value="all">Todas</option>
	                                        {radarCategoryOptions.map((category) => <option key={category} value={category}>{getFormCategoryLabel(category)}</option>)}
	                                      </select>
	                                    </label>
	                                    <label className="mt-3 block">
	                                      <span className="mb-1.5 block text-xs font-bold text-foreground-500">Estado</span>
	                                      <select value={radarGenerationFilter} onChange={(event) => setRadarGenerationFilter(event.target.value as RadarGenerationFilter)} className="h-10 w-full rounded-md border border-background-200 bg-background-50 px-3 text-sm outline-none focus:border-accent-500">
	                                        <option value="active">Pendientes ({radarGenerationCounts.active})</option>
	                                        <option value="running">Generando ({radarGenerationCounts.running})</option>
	                                        <option value="generated">Generadas ({radarGenerationCounts.generated})</option>
	                                        <option value="failed">Con error ({radarGenerationCounts.failed})</option>
	                                        <option value="all">Todas ({radarGenerationCounts.all})</option>
	                                      </select>
	                                    </label>
	                                    <button type="button" onClick={() => { setRadarQuery(''); setRadarDateFilter(getMadridDateKey()); setRadarTerritoryFilter('all'); setRadarCategoryFilter('all'); setRadarGenerationFilter('active'); setRadarFavoritesOnly(false); }} className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-md text-sm font-bold text-foreground-600 hover:bg-background-100">
	                                      <i className="ri-refresh-line" />
	                                      Limpiar filtros
	                                    </button>
	                                  </div>
	                                )}
	                              </div>
	                            </div>
	                          </div>
	                          <div className="min-h-0 max-w-full flex-1 overflow-auto overflow-x-hidden p-3 md:p-5">
	                            {filteredEditorialSuggestions.length ? (
	                              <div className="grid min-w-0 max-w-full gap-3 xl:grid-cols-2">
			                                {filteredEditorialSuggestions.map((item) => {
				                                  const workflowRunning = item.generationStatus === 'running' || generatingSuggestionIds.includes(item.id);
				                                  const isGenerating = item.generationStatus === 'running' || generatingSuggestionIds.includes(item.id);
			                                  const isDraftReady = item.generationStatus === 'draft_ready';
			                                  const isGenerated = suggestionIsFullyGenerated(item);
			                                  const generatedPostHref = suggestionArticleHref(item);
			                                  const generatedReelHref = item.generatedReelProviderUrl || item.generatedReelUrl || '';
			                                  const effectiveContentKind = effectiveSuggestionContentKind(item);
			                                  const isArticleReels = effectiveContentKind === 'article_reels';
			                                  const articleDone = Boolean(generatedPostHref);
			                                  const reelDone = Boolean(generatedReelHref);
			                                  const reelFailed = effectiveSuggestionHasReel(item) && item.generationStatus === 'failed' && !reelDone;
			                                  const articleRetryAvailable = isArticleReels && !articleDone && !workflowRunning && (reelDone || item.generationStatus === 'failed');
			                                  const reelRetryAvailable = isArticleReels && !reelDone && !workflowRunning && (articleDone || item.generationStatus === 'failed');
		                                  const reelProgress = item.generationProgress?.percent || 0;
		                                  return (
	                                    <article key={item.id} className="flex min-h-[260px] min-w-0 max-w-full flex-col overflow-hidden rounded-lg border border-background-200 bg-white p-4 shadow-sm">
	                                      <div className="mb-3 flex items-start justify-between gap-3">
	                                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-foreground-500">
	                                          <span className="rounded-full bg-accent-50 px-2.5 py-1 text-accent-700">Score {item.score}/100</span>
	                                          {item.territory && <span className="rounded-full bg-[#087ea4]/10 px-2.5 py-1 text-[#087ea4]">{item.territory}</span>}
		                                          {effectiveContentKind !== 'article' && <span className="rounded-full bg-pink-50 px-2.5 py-1 text-pink-700">{effectiveContentKind === 'reels' ? 'Vídeo' : 'Artículo + vídeo'}</span>}
	                                          <span className="rounded-full bg-background-100 px-2.5 py-1">{getFormCategoryLabel(item.category)}</span>
	                                          <span className="rounded-full bg-background-100 px-2.5 py-1">{formatRadarDate(item.sourcePublishedAt)}</span>
		                                          {isGenerating && <span className="rounded-full bg-sky-50 px-2.5 py-1 text-sky-700">Generando</span>}
		                                          {isDraftReady && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">Validando</span>}
		                                          {isGenerated && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">Generada</span>}
		                                          {item.generationStatus === 'failed' && <span className="rounded-full bg-red-50 px-2.5 py-1 text-red-700">Con error</span>}
		                                          {isArticleReels && (
		                                            <>
		                                              <span className={`rounded-full px-2.5 py-1 ${articleDone ? 'bg-emerald-50 text-emerald-700' : isGenerating || isDraftReady ? 'bg-sky-50 text-sky-700' : 'bg-background-100 text-foreground-500'}`}>
		                                                {articleDone ? 'Artículo listo' : isGenerating || isDraftReady ? 'Artículo generando' : 'Artículo pendiente'}
		                                              </span>
			                                              <span className={`rounded-full px-2.5 py-1 ${reelDone ? 'bg-emerald-50 text-emerald-700' : reelFailed ? 'bg-red-50 text-red-700' : workflowRunning ? 'bg-sky-50 text-sky-700' : 'bg-background-100 text-foreground-500'}`}>
			                                                {reelDone ? 'Vídeo listo' : reelFailed ? 'Vídeo con error' : workflowRunning ? `Vídeo ${Math.max(1, reelProgress)}%` : 'Vídeo pendiente'}
		                                              </span>
		                                            </>
		                                          )}
	                                          {item.status === 'rejected' && <span className="rounded-full bg-red-50 px-2.5 py-1 text-red-700">Rechazada</span>}
	                                        </div>
	                                        <button type="button" onClick={() => void toggleSuggestionFavorite(item)} disabled={favoritingSuggestionId === item.id} className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition ${item.isFavorite ? 'bg-amber-50 text-amber-600' : 'text-foreground-400 hover:bg-background-100 hover:text-foreground-800'} disabled:opacity-60`} aria-label={item.isFavorite ? 'Quitar de favoritas' : 'Marcar como favorita'} title={item.isFavorite ? 'Quitar favorita' : 'Favorita'}>
	                                          <i className={favoritingSuggestionId === item.id ? 'ri-loader-4-line animate-spin' : item.isFavorite ? 'ri-star-fill' : 'ri-star-line'} />
	                                        </button>
	                                      </div>
	                                      <h3 className="break-words text-base font-bold leading-snug text-foreground-950 [overflow-wrap:anywhere]">{item.title}</h3>
	                                      <p className="mt-2 break-words text-sm leading-relaxed text-foreground-500 [overflow-wrap:anywhere]">{item.summary}</p>
	                                      {item.generationStatus === 'failed' && item.generationError && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs font-semibold leading-relaxed text-red-700">{friendlyGenerationError(item.generationError)}</p>}
	                                      <div className="mt-auto flex flex-col gap-3 pt-4 sm:flex-row sm:items-end sm:justify-between">
	                                        <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 text-sm font-bold text-accent-700 hover:text-accent-900">
	                                          <i className="ri-external-link-line shrink-0" />
	                                          <span className="truncate">{item.sourceName || item.sourceUrl}</span>
	                                        </a>
	                                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
	                                          <button type="button" onClick={() => void rejectEditorialSuggestion(item)} disabled={isGenerating || isDraftReady || rejectingSuggestionId === item.id || item.status === 'rejected'} className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-background-200 px-4 text-sm font-bold text-foreground-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60">
	                                            <i className={rejectingSuggestionId === item.id ? 'ri-loader-4-line animate-spin' : 'ri-close-circle-line'} />
	                                            Rechazar
	                                          </button>
		                                          {generatedPostHref || generatedReelHref ? (
		                                            <>
		                                              {generatedPostHref && (
		                                                <a href={generatedPostHref} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-700">
		                                                  <i className="ri-external-link-line" />
		                                                  {item.generatedPostStatus === 'published' ? 'Ver noticia' : 'Ver preview'}
		                                                </a>
		                                              )}
		                                              {generatedReelHref && (
		                                                <a href={generatedReelHref} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066a8c]">
		                                                  <i className="ri-play-circle-line" />
		                                                  Ver vídeo
		                                                </a>
		                                              )}
		                                              {articleRetryAvailable && (
		                                                <button type="button" onClick={() => requestGenerateArticleFromSuggestion(item)} disabled={isGenerating || isDraftReady} className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-background-200 px-4 text-sm font-bold text-foreground-700 transition hover:border-accent-300 hover:bg-accent-50 hover:text-accent-800 disabled:cursor-not-allowed disabled:opacity-60">
		                                                  <i className="ri-article-line" />
		                                                  Reintentar artículo
		                                                </button>
		                                              )}
		                                              {reelRetryAvailable && (
		                                                <button type="button" onClick={() => requestGenerateReelFromSuggestion(item)} disabled={isGenerating || isDraftReady} className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-background-200 px-4 text-sm font-bold text-foreground-700 transition hover:border-accent-300 hover:bg-accent-50 hover:text-accent-800 disabled:cursor-not-allowed disabled:opacity-60">
		                                                  <i className="ri-film-line" />
		                                                  Reintentar vídeo
		                                                </button>
		                                              )}
		                                            </>
		                                          ) : (
	                                            <button type="button" onClick={() => requestGeneratePostFromSuggestion(item)} disabled={isGenerating || isDraftReady} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066a8c] disabled:cursor-not-allowed disabled:opacity-60">
	                                              <i className={isGenerating || isDraftReady ? 'ri-loader-4-line animate-spin' : 'ri-draft-line'} />
	                                              {isGenerating ? 'Generando...' : isDraftReady ? 'Validando...' : getSuggestionGenerateLabel(item, studioPublicationSettings)}
	                                            </button>
	                                          )}
	                                        </div>
	                                      </div>
	                                    </article>
	                                  );
	                                })}
	                              </div>
	                            ) : (
	                              <div className="rounded-lg border border-dashed border-background-300 bg-white px-5 py-8 text-center">
	                                <i className="ri-file-search-line text-2xl text-accent-700" />
	                                <p className="mt-2 text-sm font-bold text-foreground-800">No hay pautas con estos filtros.</p>
	                                <p className="mt-1 text-sm text-foreground-500">Ajusta la búsqueda o limpia los filtros para ver más sugerencias.</p>
	                              </div>
	                            )}
	                          </div>
	                        </>
	                      ) : radarPanelTab === 'public' ? (
	                        <div className="flex min-h-0 max-w-full flex-1 flex-col overflow-hidden bg-background-50">
	                          <div className="max-w-full shrink-0 overflow-hidden border-b border-background-200 bg-white py-2 md:py-3">
	                            <div className="max-w-full overflow-x-auto overscroll-x-contain px-3 md:px-5">
	                              <div className="flex w-max min-w-full">
	                              {[
	                                ['active', 'Activas'],
	                                ['new', 'Nuevas'],
	                                ['accepted', 'Aceptadas'],
	                                ['published', 'Publicadas'],
	                                ['rejected', 'Rechazadas'],
	                                ['all', 'Todas'],
	                              ].map(([value, label]) => (
	                                <button
	                                  key={value}
	                                  type="button"
	                                  onClick={() => setPublicSuggestionStatusFilter(value as PublicSuggestionStatusFilter)}
	                                  className={`mr-2 inline-flex h-9 shrink-0 items-center rounded-md px-3 text-sm font-semibold transition last:mr-0 ${publicSuggestionStatusFilter === value ? 'bg-accent-500 text-white' : 'bg-background-100 text-foreground-600 hover:bg-background-200 hover:text-foreground-900'}`}
	                                >
	                                  {label}
	                                </button>
	                              ))}
	                              </div>
	                            </div>
	                          </div>
	                          <div className="min-h-0 flex-1 overflow-auto overflow-x-hidden p-3 md:p-5">
	                          {filteredPublicNewsSuggestions.length ? (
	                            <div className="grid min-w-0 max-w-full gap-3 xl:grid-cols-2">
	                              {filteredPublicNewsSuggestions.map((item) => {
	                                const expanded = expandedPublicSuggestionIds.includes(item.id);
	                                const busy = publicSuggestionActionIds.includes(item.id);
	                                const publishedHref = item.publishedPostSlug ? `/noticia/${item.publishedPostSlug}` : '';
	                                return (
	                                  <article key={item.id} className="flex min-h-[240px] min-w-0 max-w-full flex-col overflow-hidden rounded-lg border border-background-200 bg-white p-4 shadow-sm">
	                                    <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] font-bold">
	                                      <span className={`rounded-full px-2.5 py-1 ${item.status === 'published' ? 'bg-emerald-50 text-emerald-700' : item.status === 'accepted' ? 'bg-sky-50 text-sky-700' : item.status === 'rejected' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
	                                        {item.status === 'published' ? 'Publicada' : item.status === 'accepted' ? 'Aceptada' : item.status === 'rejected' ? 'Rechazada' : 'Nueva'}
	                                      </span>
	                                      <span className="rounded-full bg-background-100 px-2.5 py-1 text-foreground-500">{formatRadarDate(item.createdAt)}</span>
	                                      {item.isAnonymous ? <span className="rounded-full bg-background-100 px-2.5 py-1 text-foreground-500">Anónima</span> : item.contact && <span className="rounded-full bg-background-100 px-2.5 py-1 text-foreground-500">{item.contact}</span>}
	                                    </div>
	                                    <h3 className="break-words text-base font-bold leading-snug text-foreground-950 [overflow-wrap:anywhere]">{item.isAnonymous ? 'Sugerencia anónima' : item.name || 'Sugerencia enviada por lector'}</h3>
	                                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground-600 [overflow-wrap:anywhere]">{publicSuggestionPreviewText(item.message, expanded)}</p>
	                                    {item.message.length > 220 && (
	                                      <button type="button" onClick={() => togglePublicSuggestionExpanded(item.id)} className="mt-2 inline-flex w-fit items-center gap-1 text-sm font-bold text-[#087ea4] hover:text-[#066a8c]">
	                                        {expanded ? 'Leer menos' : 'Leer más'}
	                                        <i className={expanded ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />
	                                      </button>
	                                    )}
	                                    {item.attachmentUrls.length > 0 && (
	                                      <div className="-mx-4 mt-3 max-w-none overflow-x-auto overscroll-x-contain px-4 pb-1">
	                                        <div className="flex w-max min-w-full">
	                                        {item.attachmentUrls.map((url, index) => (
	                                          <a key={`${item.id}-public-attachment-${url}`} href={url} target="_blank" rel="noreferrer" className="mr-2 inline-flex h-9 max-w-[min(240px,72vw)] min-w-0 shrink-0 items-center gap-2 rounded-full bg-background-100 px-3 text-xs font-bold text-foreground-700 hover:bg-background-200 last:mr-0">
	                                            <i className={item.attachmentKinds[index]?.startsWith('video/') ? 'ri-video-line text-accent-700' : 'ri-image-line text-accent-700'} />
	                                            <span className="truncate">{item.attachmentNames[index] || `Anexo ${index + 1}`}</span>
	                                          </a>
	                                        ))}
	                                        </div>
	                                      </div>
	                                    )}
	                                    <div className="mt-auto flex min-w-0 flex-col gap-3 pt-4 sm:flex-row sm:items-end sm:justify-between">
	                                      {item.referenceUrl ? (
	                                        <a href={item.referenceUrl} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 text-sm font-bold text-accent-700 hover:text-accent-900">
	                                          <i className="ri-external-link-line shrink-0" />
	                                          <span className="truncate">{item.referenceUrl}</span>
	                                        </a>
	                                      ) : (
	                                        <span className="text-sm font-semibold text-foreground-400">Sin link de referencia</span>
	                                      )}
	                                      <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
	                                        {publishedHref && (
	                                          <a href={publishedHref} target="_blank" rel="noreferrer" className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-700 sm:w-auto">
	                                            <i className="ri-external-link-line" />
	                                            Ver noticia
	                                          </a>
	                                        )}
	                                        <button type="button" onClick={() => void updatePublicSuggestion(item, 'reject_public_suggestion')} disabled={busy || item.status === 'rejected' || item.status === 'published'} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-background-200 px-4 text-sm font-bold text-foreground-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">
	                                          <i className={busy ? 'ri-loader-4-line animate-spin' : 'ri-close-circle-line'} />
	                                          Rechazar
	                                        </button>
	                                        <button type="button" onClick={() => void updatePublicSuggestion(item, 'delete_public_suggestion')} disabled={busy} aria-label="Eliminar sugerencia" title="Eliminar sugerencia" className="inline-flex h-10 w-full items-center justify-center rounded-md border border-red-100 text-red-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-10">
	                                          <i className={busy ? 'ri-loader-4-line animate-spin' : 'ri-delete-bin-line'} />
	                                        </button>
	                                        <button type="button" onClick={() => void updatePublicSuggestion(item, 'accept_public_suggestion')} disabled={busy || item.status === 'accepted' || item.status === 'published'} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066a8c] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">
	                                          <i className={busy ? 'ri-loader-4-line animate-spin' : 'ri-check-line'} />
	                                          Aceptar pauta
	                                        </button>
	                                      </div>
	                                    </div>
	                                  </article>
	                                );
	                              })}
	                            </div>
	                          ) : (
	                            <div className="rounded-lg border border-dashed border-background-300 bg-white px-5 py-8 text-center">
	                              <i className="ri-inbox-line text-2xl text-accent-700" />
	                              <p className="mt-2 text-sm font-bold text-foreground-800">No hay sugerencias públicas todavía.</p>
	                              <p className="mt-1 text-sm text-foreground-500">{publicSuggestionStatusFilter === 'active' ? 'Las rechazadas quedan fuera de la lista inicial.' : 'Cambia el filtro para revisar otros estados.'}</p>
	                            </div>
	                          )}
	                          </div>
	                        </div>
	                      ) : radarPanelTab === 'manual' ? (
	                        <form onSubmit={submitManualSuggestion} className="manual-generator-form relative flex h-full min-h-0 w-full max-w-full flex-1 flex-col overflow-hidden bg-background-50">
	                          <div ref={manualSuggestionListRef} className="manual-generator-list flex min-h-0 w-full flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto overscroll-contain p-3 pt-4 md:p-5 md:pt-24">
		                              {manualSuggestionThreads.length ? manualSuggestionThreads.map((item) => {
				                                const isGenerated = suggestionIsFullyGenerated(item);
				                                const workflowRunning = item.generationStatus === 'running' || generatingSuggestionIds.includes(item.id);
				                                const isGenerating = !isGenerated && workflowRunning;
			                                const generatedPostHref = suggestionArticleHref(item);
			                                const generatedReelHref = item.generatedReelProviderUrl || item.generatedReelUrl || '';
			                                const effectiveContentKind = effectiveSuggestionContentKind(item);
			                                const isArticleReels = effectiveContentKind === 'article_reels';
			                                const articleDone = Boolean(generatedPostHref);
			                                const reelDone = Boolean(generatedReelHref);
			                                const reelFailed = effectiveSuggestionHasReel(item) && item.generationStatus === 'failed' && !reelDone;
			                                const articleRetryAvailable = isArticleReels && !articleDone && !workflowRunning && (reelDone || item.generationStatus === 'failed');
			                                const reelRetryAvailable = isArticleReels && !reelDone && !workflowRunning && (articleDone || item.generationStatus === 'failed');
		                                const reelProgress = item.generationProgress?.percent || 0;
		                                const reelProgressLabel = item.generationProgress?.label || 'Generando vídeo';
		                                const promptText = getManualSuggestionPrompt(item.summary, item.generationOptions) || item.title;
	                                return (
		                                  <div key={item.id} className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-3 overflow-hidden md:shrink-0 md:overflow-visible">
	                                    <article className="ml-auto max-w-[82%] min-w-0 overflow-hidden rounded-2xl bg-[#087ea4] px-4 py-3 text-white shadow-sm">
	                                      <span className="mb-2 inline-flex rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white">
		                                        {effectiveContentKind === 'reels' ? 'Vídeo' : effectiveContentKind === 'article_reels' ? 'Artículo + vídeo' : 'Artículo'}
	                                      </span>
	                                      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed [overflow-wrap:anywhere]">{promptText}</p>
	                                      {item.attachmentUrls.length > 0 && (
	                                        <div className="-mx-4 mt-3 max-w-none overflow-x-auto overscroll-x-contain px-4 pb-1">
	                                          <div className="flex w-max min-w-full">
	                                          {item.attachmentUrls.map((url, index) => (
	                                            <a key={`${item.id}-attachment-${url}`} href={url} target="_blank" rel="noreferrer" className="mr-2 inline-flex max-w-[min(220px,70vw)] min-w-0 shrink-0 items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20 last:mr-0">
	                                              <i className="ri-attachment-2 shrink-0" />
	                                              <span className="min-w-0 truncate">{item.attachmentNames[index] || `Anexo ${index + 1}`}</span>
	                                            </a>
	                                          ))}
	                                          </div>
	                                        </div>
	                                      )}
	                                      {!item.attachmentUrls.length && item.sourceUrl && (
	                                        <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex max-w-full min-w-0 items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20">
	                                          <i className="ri-link shrink-0" />
	                                          <span className="min-w-0 truncate">{sourceTitleFromUrl(item.sourceUrl) || 'Referencia'}</span>
	                                        </a>
	                                      )}
	                                    </article>
		                                    <article className="mr-auto max-w-[82%] min-w-0 overflow-hidden rounded-2xl border border-background-200 bg-white px-4 py-3 text-foreground-800 shadow-sm">
		                                      {isArticleReels && (
		                                        <div className="mb-3 flex flex-wrap gap-2 text-[11px] font-bold">
		                                          <span className={`rounded-full px-2.5 py-1 ${articleDone ? 'bg-emerald-50 text-emerald-700' : isGenerating ? 'bg-sky-50 text-sky-700' : 'bg-background-100 text-foreground-500'}`}>
		                                            {articleDone ? 'Artículo listo' : isGenerating ? 'Artículo generando' : 'Artículo pendiente'}
		                                          </span>
			                                          <span className={`rounded-full px-2.5 py-1 ${reelDone ? 'bg-emerald-50 text-emerald-700' : reelFailed ? 'bg-red-50 text-red-700' : workflowRunning ? 'bg-sky-50 text-sky-700' : 'bg-background-100 text-foreground-500'}`}>
			                                            {reelDone ? 'Vídeo listo' : reelFailed ? 'Vídeo con error' : workflowRunning ? `Vídeo ${Math.max(1, reelProgress)}%` : 'Vídeo pendiente'}
		                                          </span>
		                                        </div>
		                                      )}
		                                      {isGenerating ? (
		                                        <div className="flex items-center gap-3">
	                                          <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-accent-50 text-accent-700">
	                                            <span className="absolute h-9 w-9 animate-ping rounded-full bg-accent-200 opacity-40" />
	                                            <i className="ri-loader-4-line animate-spin" />
	                                          </span>
	                                          <div className="min-w-0 flex-1">
		                                            <p className="text-sm font-bold text-foreground-950">{effectiveSuggestionHasReel(item) ? reelProgressLabel : 'Generando noticia'}</p>
		                                            <p className="text-xs text-foreground-500">{effectiveSuggestionHasReel(item) ? `Progreso del vídeo: ${Math.max(1, reelProgress)}%` : 'El enlace aparecerá aquí cuando termine.'}</p>
		                                            {effectiveSuggestionHasReel(item) && (
	                                              <div className="mt-2 h-2 overflow-hidden rounded-full bg-background-100">
	                                                <div className="h-full rounded-full bg-[#087ea4] transition-all" style={{ width: `${Math.max(1, reelProgress)}%` }} />
	                                              </div>
	                                            )}
	                                          </div>
	                                        </div>
		                                      ) : generatedPostHref || generatedReelHref ? (
		                                        <div className="flex flex-col gap-3">
		                                          <div>
		                                            <p className="text-sm font-bold text-emerald-700">{isArticleReels && generatedReelHref && !generatedPostHref ? 'Vídeo listo; falta el artículo' : generatedReelHref && !generatedPostHref ? 'Vídeo listo' : generatedPostHref && generatedReelHref ? 'Artículo y vídeo listos' : 'Noticia lista'}</p>
		                                            <p className="mt-1 break-words text-sm leading-relaxed text-foreground-600 [overflow-wrap:anywhere]">{item.generatedPostTitle || item.title}</p>
		                                          </div>
		                                          {item.generationStatus === 'failed' && item.generationError && (
		                                            <p className="rounded-md bg-red-50 px-3 py-2 text-xs font-semibold leading-relaxed text-red-700">{friendlyGenerationError(item.generationError)}</p>
		                                          )}
		                                          {reelFailed && (
		                                            <div className="rounded-md bg-red-50 px-3 py-2 text-sm leading-relaxed text-red-700">
		                                              <p className="font-bold">Vídeo con error</p>
		                                              <p className="mt-1">{friendlyGenerationError(item.generationError || '')}</p>
		                                              <button
		                                                type="button"
		                                                onClick={() => requestGenerateReelFromSuggestion(item)}
		                                                disabled={manualSuggestionSaving || generatingSuggestionIds.includes(item.id)}
		                                                className="mt-3 inline-flex h-9 items-center justify-center gap-2 rounded-md bg-red-600 px-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
		                                              >
		                                                <i className={generatingSuggestionIds.includes(item.id) ? 'ri-loader-4-line animate-spin' : 'ri-refresh-line'} />
		                                                Reintentar vídeo
		                                              </button>
		                                            </div>
		                                          )}
		                                          <div className="flex flex-wrap gap-2">
	                                            {generatedPostHref && (
	                                              <a href={generatedPostHref} target="_blank" rel="noreferrer" className="inline-flex h-10 w-fit items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-700">
	                                                <i className="ri-external-link-line" />
	                                                {item.generatedPostStatus === 'published' ? 'Ver noticia' : 'Ver preview'}
	                                              </a>
	                                            )}
		                                            {generatedReelHref && (
		                                              <a href={generatedReelHref} target="_blank" rel="noreferrer" className="inline-flex h-10 w-fit items-center justify-center gap-2 rounded-md bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066a8c]">
		                                                <i className="ri-play-circle-line" />
		                                                Ver vídeo
		                                              </a>
		                                            )}
		                                            {articleRetryAvailable && (
		                                              <button type="button" onClick={() => requestGenerateArticleFromSuggestion(item)} disabled={manualSuggestionSaving || generatingSuggestionIds.includes(item.id)} className="inline-flex h-10 w-fit items-center justify-center gap-2 rounded-md border border-background-200 px-4 text-sm font-bold text-foreground-700 transition hover:border-accent-300 hover:bg-accent-50 hover:text-accent-800 disabled:cursor-not-allowed disabled:opacity-60">
		                                                <i className="ri-article-line" />
		                                                Reintentar artículo
		                                              </button>
		                                            )}
		                                            {reelRetryAvailable && (
		                                              <button type="button" onClick={() => requestGenerateReelFromSuggestion(item)} disabled={manualSuggestionSaving || generatingSuggestionIds.includes(item.id)} className="inline-flex h-10 w-fit items-center justify-center gap-2 rounded-md border border-background-200 px-4 text-sm font-bold text-foreground-700 transition hover:border-accent-300 hover:bg-accent-50 hover:text-accent-800 disabled:cursor-not-allowed disabled:opacity-60">
		                                                <i className="ri-film-line" />
		                                                Reintentar vídeo
		                                              </button>
		                                            )}
		                                          </div>
		                                        </div>
	                                      ) : item.generationStatus === 'failed' ? (
	                                        <div className="flex items-start gap-3">
	                                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
	                                            <i className="ri-error-warning-line" />
	                                          </span>
	                                          <div className="min-w-0 flex-1">
	                                            <p className="text-sm font-bold text-red-700">No se pudo generar</p>
	                                            <p className="mt-1 break-words text-sm leading-relaxed text-foreground-600 [overflow-wrap:anywhere]">{friendlyGenerationError(item.generationError || '')}</p>
	                                            <button
	                                              type="button"
	                                              onClick={() => requestGeneratePostFromSuggestion(item)}
	                                              disabled={manualSuggestionSaving || generatingSuggestionIds.includes(item.id)}
	                                              className="mt-3 inline-flex h-9 items-center justify-center gap-2 rounded-md bg-[#087ea4] px-3 text-sm font-bold text-white transition hover:bg-[#066a8c] disabled:cursor-not-allowed disabled:opacity-60"
	                                            >
	                                              <i className={generatingSuggestionIds.includes(item.id) ? 'ri-loader-4-line animate-spin' : 'ri-refresh-line'} />
	                                              Reintentar
	                                            </button>
	                                          </div>
	                                        </div>
	                                      ) : (
	                                        <div className="flex items-center gap-3">
	                                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-background-100 text-foreground-500">
	                                            <i className="ri-time-line" />
	                                          </span>
	                                          <div>
	                                            <p className="text-sm font-bold text-foreground-950">Pauta en cola</p>
	                                            <p className="text-xs text-foreground-500">Lista para enviar al generador.</p>
	                                          </div>
	                                        </div>
	                                      )}
	                                    </article>
	                                  </div>
	                                );
		                              }) : (
		                                <div className="mx-auto min-h-[360px] w-full max-w-4xl" aria-label="Sin pautas manuales todavía" />
		                              )}
		                            <div ref={manualSuggestionEndRef} className="manual-generator-end-spacer h-5 shrink-0" aria-hidden="true" />
		                          </div>
	                          <footer ref={manualSuggestionComposerRef} className="manual-generator-footer pointer-events-none z-[2147483645] shrink-0 border-0 bg-transparent px-3 pb-[calc(env(safe-area-inset-bottom)+0.125rem)] pt-2 md:px-5 md:pb-4">
                              <div
                                aria-hidden="true"
                                className="manual-generator-fade absolute inset-x-0 bottom-0 hidden h-80 md:block"
                                style={{
                                  backgroundImage: 'linear-gradient(to bottom, oklch(var(--background-50) / 0) 0%, oklch(var(--background-50) / 0.04) 18%, oklch(var(--background-50) / 0.12) 34%, oklch(var(--background-50) / 0.28) 50%, oklch(var(--background-50) / 0.58) 72%, oklch(var(--background-50) / 0.98) 100%)',
                                  backdropFilter: 'blur(2.5px)',
                                  WebkitBackdropFilter: 'blur(2.5px)',
                                  maskImage: 'linear-gradient(to bottom, transparent 0%, rgb(0 0 0 / 0.12) 22%, rgb(0 0 0 / 0.34) 45%, rgb(0 0 0 / 0.72) 74%, black 100%)',
                                  WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, rgb(0 0 0 / 0.12) 22%, rgb(0 0 0 / 0.34) 45%, rgb(0 0 0 / 0.72) 74%, black 100%)',
                                }}
                              />
                            <div className="pointer-events-auto relative mx-auto w-full min-w-0 max-w-4xl rounded-2xl border border-background-200 bg-white p-2">
	                              {(manualSuggestionPendingUploads.length > 0 || manualSuggestionForm.attachments.length > 0) && (
	                                <div className="-mx-2 mb-2 max-w-none overflow-x-auto overscroll-x-contain px-2 pb-1">
	                                  <div className="flex w-max min-w-full">
	                                    {manualSuggestionPendingUploads.map((attachment) => (
	                                      <span
	                                        key={attachment.id}
	                                        className={`mr-2 flex max-w-[min(320px,76vw)] min-w-0 shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ring-1 last:mr-0 ${
	                                          attachment.status === 'error'
	                                            ? 'bg-red-50 text-red-800 ring-red-100'
	                                            : 'bg-accent-50 text-accent-800 ring-accent-100'
	                                        }`}
	                                      >
	                                        <i className={attachment.status === 'error' ? 'ri-error-warning-line text-red-700' : 'ri-loader-4-line animate-spin text-accent-700'} />
	                                        <span className="min-w-0 truncate">{attachment.name}</span>
	                                        {attachment.label && (
	                                          <span className={`shrink-0 truncate text-[11px] font-bold ${attachment.status === 'error' ? 'max-w-[140px] text-red-600' : 'text-accent-600'}`}>{attachment.label}</span>
	                                        )}
	                                        {attachment.status === 'error' && (
	                                          <button
	                                            type="button"
	                                            onClick={() => setManualSuggestionPendingUploads((current) => current.filter((item) => item.id !== attachment.id))}
	                                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-red-500 transition hover:bg-white hover:text-red-700"
	                                            aria-label="Quitar error de anexo"
	                                          >
	                                            <i className="ri-close-line" />
	                                          </button>
	                                        )}
	                                      </span>
	                                    ))}
	                                    {manualSuggestionForm.attachments.map((attachment, index) => (
	                                      <span key={`${attachment.url}-${index}`} className="mr-2 flex max-w-[min(260px,72vw)] min-w-0 shrink-0 items-center gap-2 rounded-full bg-background-100 px-3 py-1.5 text-sm font-semibold text-foreground-700 last:mr-0">
	                                        <i className={attachment.kind.startsWith('video/') ? 'ri-video-line text-accent-700' : 'ri-attachment-2 text-accent-700'} />
	                                        <span className="min-w-0 truncate">{attachment.name}</span>
	                                        <button type="button" onClick={() => void removeManualSuggestionAttachment(index)} disabled={manualSuggestionBusy || manualSuggestionRemovingUrls.includes(attachment.url)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-foreground-500 hover:bg-white hover:text-red-600 disabled:opacity-50" aria-label="Quitar anexo">
	                                          <i className={manualSuggestionRemovingUrls.includes(attachment.url) ? 'ri-loader-4-line animate-spin' : 'ri-close-line'} />
	                                        </button>
	                                      </span>
	                                    ))}
	                                  </div>
	                                </div>
	                              )}
	                              <textarea ref={manualSuggestionTextareaRef} value={manualSuggestionForm.prompt} onChange={(event) => updateManualSuggestionPrompt(event.target.value)} rows={1} placeholder={manualSuggestionBusy ? 'Studio está generando la pauta anterior...' : 'Escribe el prompt de la pauta...'} disabled={manualSuggestionBusy} className="max-h-[200px] min-h-8 w-full resize-none rounded-xl bg-white px-3 py-2 text-[16px] leading-6 outline-none disabled:cursor-not-allowed disabled:text-foreground-400 md:text-sm md:leading-5" required />
	                              <div className="mt-1 flex items-center justify-between gap-2">
	                                <div className="flex min-w-0 flex-wrap items-center gap-2">
	                                  <input ref={manualSuggestionFileRef} type="file" multiple accept="image/*,.heic,.heif,video/*,.mkv,.avi,.mpeg,.mpg,.3gp,application/pdf,text/plain,.doc,.docx,.rtf" className="hidden" onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ''; files.forEach((file) => void uploadManualSuggestionAttachment(file)); }} />
	                                  <button type="button" onClick={() => manualSuggestionFileRef.current?.click()} disabled={manualSuggestionBusy} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-background-200 bg-white text-foreground-600 transition hover:border-accent-300 hover:bg-accent-50 hover:text-accent-700 disabled:opacity-60" aria-label="Adjuntar archivo">
	                                    <i className="ri-add-line" />
	                                  </button>
	                                  {[
	                                    { key: 'article' as const, label: 'Artículo', icon: 'ri-article-line', active: formContentKindHasArticle(manualSuggestionForm.contentKind) },
	                                    { key: 'video' as const, label: 'Vídeo', icon: 'ri-film-line', active: formContentKindHasVideo(manualSuggestionForm.contentKind) },
	                                  ].map((option) => (
	                                    <button
	                                      key={option.key}
	                                      type="button"
	                                      onClick={() => setManualSuggestionForm((current) => ({ ...current, contentKind: toggleManualSuggestionContentKind(current.contentKind, option.key) }))}
	                                      disabled={manualSuggestionBusy}
	                                      className={`inline-flex h-8 items-center gap-1 rounded-full border px-2 text-[11px] font-semibold transition disabled:opacity-60 sm:h-9 sm:gap-2 sm:px-3 sm:text-xs ${
	                                        option.active ? 'border-[#087ea4] bg-[#087ea4]/10 text-[#087ea4]' : 'border-background-200 bg-white text-foreground-600 hover:border-accent-300 hover:bg-accent-50 hover:text-accent-700'
	                                      }`}
	                                      aria-pressed={option.active}
	                                    >
	                                      <span className={`flex h-4 w-4 items-center justify-center rounded-full border text-[10px] ${
	                                        option.active ? 'border-[#087ea4] bg-[#087ea4] text-white' : 'border-background-300 bg-white text-transparent'
	                                      }`}>
	                                        <i className="ri-check-line" />
	                                      </span>
	                                      <i className={option.icon} />
	                                      {option.label}
	                                    </button>
	                                  ))}
	                                </div>
	                              <div ref={studioPublishMenuRef} className="relative z-[2147483646] flex shrink-0">
	                                <button type="submit" disabled={manualSuggestionBusy || !manualSuggestionForm.prompt.trim()} className="flex h-10 items-center justify-center gap-2 rounded-l-md bg-[#087ea4] px-3 text-sm font-semibold text-white transition hover:bg-[#066a8c] disabled:cursor-not-allowed disabled:opacity-60">
	                                  <i className={manualSuggestionSaving ? 'ri-loader-4-line animate-spin' : 'ri-send-plane-2-line'} />
	                                  <span className="hidden sm:inline">{formatStudioScheduleLabel(studioPublicationSettings)}</span>
	                                </button>
	                                <button type="button" onClick={() => setStudioPublishMenuOpen((current) => !current)} disabled={manualSuggestionBusy} className="flex h-10 w-10 items-center justify-center rounded-r-md border-l border-white/20 bg-[#087ea4] text-white transition hover:bg-[#066a8c] disabled:cursor-not-allowed disabled:opacity-60" aria-label="Configurar publicación">
	                                  <i className={studioPublishMenuOpen ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />
	                                </button>
	                                {studioPublishMenuOpen && (
	                                  <div className="absolute bottom-12 right-0 z-[2147483647] max-h-[min(72dvh,560px)] w-[min(calc(100vw-24px),380px)] overflow-y-auto overscroll-contain rounded-xl border border-background-200 bg-white p-4 text-left shadow-2xl">
	                                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-background-100 p-1">
	                                      {[
	                                        ['now', 'Ahora'],
	                                        ['scheduled', 'Agendar'],
	                                        ['review', 'Revisar'],
	                                      ].map(([mode, label]) => (
	                                        <button
	                                          key={mode}
	                                          type="button"
	                                          onClick={() => {
	                                            setStudioPublicationSettings((current) => ({ ...current, mode: mode as StudioPublicationMode }));
	                                          }}
	                                          className={`h-9 rounded-md text-sm font-semibold transition ${studioPublicationSettings.mode === mode ? 'bg-white text-foreground-950 shadow-sm' : 'text-foreground-500 hover:text-foreground-800'}`}
	                                        >
	                                          {label}
	                                        </button>
	                                      ))}
	                                    </div>
	                                    {studioPublicationSettings.mode === 'scheduled' && (
	                                      <p className="mt-3 rounded-md bg-accent-50 px-3 py-2 text-xs font-semibold text-accent-800">
	                                        La fecha y la hora se eligen al pulsar Agendar.
	                                      </p>
	                                    )}
                                    <div className="mt-4">
                                      <p className="mb-2 text-xs font-semibold text-foreground-500">Clasificación</p>
                                      <div className="grid grid-cols-2 gap-2">
                                        {[
                                          { key: 'isFeatured' as const, label: 'Destacado', icon: 'ri-star-line', activeIcon: 'ri-star-fill' },
                                          { key: 'isBreaking' as const, label: 'Breaking', icon: 'ri-flashlight-line', activeIcon: 'ri-flashlight-fill' },
                                        ].map((option) => {
                                          const active = studioPublicationSettings[option.key];
                                          return (
                                            <button
                                              key={option.key}
                                              type="button"
                                              onClick={() => setStudioPublicationSettings((current) => ({
                                                ...current,
                                                [option.key]: !current[option.key],
                                              }))}
                                              className={`flex h-11 items-center justify-center gap-2 rounded-md border px-3 text-sm font-semibold transition ${active ? 'border-accent-200 bg-accent-50 text-accent-800' : 'border-background-200 bg-background-50 text-foreground-600 hover:border-accent-300'}`}
                                              aria-pressed={active}
                                            >
                                              <i className={active ? option.activeIcon : option.icon} />
                                              {option.label}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  </div>
                                )}
	                              </div>
	                              </div>
                            </div>
	                          </footer>
	                        </form>
	                      ) : (
	                        <div className="min-h-0 flex-1 overflow-auto bg-background-50 p-5">
	                          {generatedReelSuggestions.length ? (
	                            <div className="grid gap-3 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-7">
                              {generatedReelSuggestions.map((item) => {
                                const socialStates = reelSocialChannels.map((channel) => {
	                                  const row = item.generatedReelSocial[channel.platform];
	                                  const legacyReelPublished = channel.platform === 'instagram_reel' && Boolean(item.generatedReelProviderUrl || item.generatedReelProviderId);
	                                  const providerUrl = row?.providerUrl || (channel.platform === 'instagram_reel' ? item.generatedReelProviderUrl : '');
	                                  const published = legacyReelPublished || row?.status === 'published';
	                                  const scheduled = row?.status === 'scheduled';
	                                  const scheduledAt = row?.scheduledAt || '';
	                                  return { ...channel, providerUrl, published, scheduled, scheduledAt };
	                                });
                                const scheduledStates = socialStates.filter((channel) => channel.scheduled && channel.scheduledAt);
                                const nextScheduledAt = scheduledStates
                                  .map((channel) => channel.scheduledAt)
                                  .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0] || '';
	                                return (
                                  <article key={item.id} className="overflow-hidden rounded-lg border border-background-200 bg-white shadow-sm">
                                    <div className="group relative aspect-[9/16] bg-foreground-950">
                                      <button
                                        type="button"
                                        onClick={() => item.generatedReelUrl && setReelPreview({ url: item.generatedReelUrl, title: item.generatedPostTitle || item.title })}
                                        disabled={!item.generatedReelUrl}
                                        className="relative block h-full w-full disabled:cursor-default"
                                        aria-label="Previsualizar vídeo"
                                      >
                                      {item.generatedReelUrl ? (
                                        <video src={`${item.generatedReelUrl}#t=1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                                      ) : (
	                                        <div className="flex h-full items-center justify-center text-sm font-semibold text-white/70">Vídeo</div>
	                                      )}
	                                      <span className="absolute inset-0 bg-foreground-950/45 transition group-hover:bg-foreground-950/20" />
	                                      <span className="absolute inset-0 bg-gradient-to-t from-foreground-950/50 via-transparent to-foreground-950/10 transition group-hover:from-foreground-950/35 group-hover:to-transparent" />
                                      <span className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#111111] shadow-[0_18px_40px_rgba(0,0,0,0.35)] transition group-hover:scale-110">
                                        <i className="ri-play-fill translate-x-0.5 text-3xl text-[#111111]" />
                                      </span>
                                      </button>
                                      {nextScheduledAt && (
                                        <div className="absolute bottom-2 left-2 z-10 inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1.5 text-[11px] font-semibold text-foreground-950 shadow-lg backdrop-blur-md">
                                          <i className="ri-time-line shrink-0 text-amber-600" />
                                          <span className="truncate">{formatSocialPublicationAge(nextScheduledAt)}</span>
                                        </div>
                                      )}
                                      <div data-reel-actions-root className="absolute right-2 top-2">
                                        <button
                                          type="button"
                                          onClick={() => setReelActionMenuId((current) => current === item.id ? null : item.id)}
                                          disabled={reelDeletingIds.includes(item.id)}
                                          className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground-200/70 text-white shadow-md backdrop-blur-sm transition hover:bg-foreground-300/80 disabled:cursor-not-allowed disabled:opacity-60"
                                          aria-label="Acciones del vídeo"
                                        >
                                          <i className={reelDeletingIds.includes(item.id) ? 'ri-loader-4-line animate-spin' : 'ri-more-2-fill'} />
                                        </button>
                                        {reelActionMenuId === item.id && (
                                          <div className="absolute right-0 top-10 z-20 w-40 overflow-hidden rounded-lg border border-background-200 bg-white py-1 text-sm shadow-xl">
                                            <button
                                              type="button"
                                              onClick={() => openReelSocialPanel(item)}
                                              className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-foreground-700 hover:bg-background-100 hover:text-foreground-950"
                                            >
                                              <i className="ri-share-forward-line" />
                                              Social Media
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => confirmDeleteGeneratedReel(item)}
                                              disabled={reelDeletingIds.includes(item.id)}
                                              className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                                            >
                                              <i className="ri-delete-bin-line" />
                                              Deletar
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    </div>
	                                    <div className="p-3">
	                                      <div className="mb-2 flex items-center justify-between gap-3">
	                                        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden" aria-label="Estado de publicación social">
	                                          {socialStates.map((channel) => {
	                                            const colorClassName = channel.published || channel.scheduled
	                                              ? channel.colorClass.split(' ').filter((className) => !className.startsWith('bg-')).join(' ')
	                                              : 'text-foreground-900 opacity-50';
	                                            const channelClassName = `inline-flex h-4 w-4 shrink-0 items-center justify-center text-[12px] leading-none transition ${colorClassName}`;
	                                            const label = `${channel.label}: ${channel.published ? 'Publicado' : channel.scheduled ? 'Agendado' : 'No publicado'}`;
	                                            return channel.published && channel.providerUrl ? (
	                                              <a key={channel.platform} href={channel.providerUrl} target="_blank" rel="noreferrer" className={channelClassName} aria-label={label} title={label}>
	                                                <ReelSocialIcon channel={channel} />
	                                              </a>
	                                            ) : (
	                                              <span key={channel.platform} className={channelClassName} aria-label={label} title={label}>
	                                                <ReelSocialIcon channel={channel} />
	                                              </span>
	                                            );
	                                          })}
	                                        </div>
	                                      </div>
	                                      <h3 className="line-clamp-2 text-xs font-semibold leading-snug text-foreground-950">{cleanReelDisplayTitle(item)}</h3>
	                                      <p className="mt-2 text-xs text-foreground-500">{formatSocialPublicationDate(item.generationFinishedAt || item.discoveredAt)}</p>
	                                    </div>
	                                  </article>
	                                );
	                              })}
	                            </div>
	                          ) : (
	                            <div className="flex min-h-[420px] items-center justify-center rounded-xl border border-dashed border-background-300 bg-white text-center">
	                              <div>
	                                <i className="ri-instagram-line text-3xl text-accent-700" />
	                                <p className="mt-3 text-sm font-semibold text-foreground-800">Todavía no hay vídeos generados.</p>
	                              </div>
	                            </div>
	                          )}
	                        </div>
	                      )}
	                    </div>
	                  ) : loading ? (
	                    <div className="flex h-full items-center justify-center bg-background-50 px-6 text-sm font-semibold text-foreground-500">
	                      Cargando contenidos...
	                    </div>
	                  ) : postsLoadError && tablePosts.length === 0 ? (
	                    <div className="flex h-full items-center justify-center bg-background-50 px-6">
	                      <div className="text-center">
	                        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-2xl text-red-600">
	                          <i className="ri-error-warning-line" />
	                        </span>
	                        <p className="mt-4 font-heading text-xl font-bold text-foreground-950">{postsLoadError}</p>
	                        <p className="mt-2 text-sm text-foreground-500">La conexión falló. El contenido no se eliminó.</p>
	                        <button type="button" onClick={() => loadPosts()} className="mt-5 inline-flex h-10 items-center justify-center rounded-md bg-foreground-950 px-4 text-sm font-bold text-background-50 hover:bg-foreground-800">
	                          Intentar de nuevo
	                        </button>
	                      </div>
	                    </div>
	                  ) : tablePosts.length === 0 ? (
	                    <div className="flex h-full items-center justify-center bg-background-50 px-6">
	                      <div className="text-center">
	                        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-background-100 text-2xl text-foreground-400">
	                          <i className="ri-inbox-2-line" />
	                        </span>
	                        <p className="mt-4 font-heading text-xl font-bold text-foreground-950">No se encontró ningún contenido.</p>
	                        <p className="mt-2 text-sm text-foreground-500">Ajusta la búsqueda o el filtro para ver otros registros.</p>
	                      </div>
	                    </div>
	                  ) : (
                    <div ref={postTableScrollRef} className="post-table-scroll min-h-0 flex-1 w-full max-w-full overflow-auto bg-background-50 md:h-full md:overflow-x-hidden md:overflow-y-auto">
	                      <table ref={postTableRef} className="w-[1060px] table-fixed border-separate border-spacing-0 text-sm md:w-full md:min-w-0">
	                        {renderPostTableColgroup()}
	                        <thead className="bg-background-100 text-foreground-500">
	                          <tr>
	                            <th className="sticky top-0 z-20 border-b border-background-200 bg-background-100 px-3 py-3 pr-5 text-left font-semibold">
	                              <button onClick={() => handleSort('title')} className="inline-flex max-w-full items-center gap-1 hover:text-accent-700">
	                                Noticia <i className={sortIcon('title')} />
	                              </button>
	                              {renderPostTableResizeHandle('news')}
	                            </th>
	                            <th className="sticky top-0 z-20 border-b border-background-200 bg-background-100 px-3 py-3 pr-5 text-left font-semibold">
	                              <button onClick={() => handleSort('category')} className="inline-flex max-w-full items-center gap-1 hover:text-accent-700">
	                                Categoría <i className={sortIcon('category')} />
	                              </button>
	                              {renderPostTableResizeHandle('category')}
	                            </th>
	                            <th className="sticky top-0 z-20 border-b border-background-200 bg-background-100 px-3 py-3 pr-5 text-left font-semibold">
	                              <button onClick={() => handleSort('status')} className="inline-flex max-w-full items-center gap-1 hover:text-accent-700">
	                                Estado <i className={sortIcon('status')} />
	                              </button>
	                              {renderPostTableResizeHandle('status')}
	                            </th>
	                            <th className="sticky top-0 z-20 border-b border-background-200 bg-background-100 px-3 py-3 pr-5 text-left font-semibold">
	                              <button onClick={() => handleSort('published_at')} className="inline-flex max-w-full items-center gap-1 hover:text-accent-700">
	                                Publicación <i className={sortIcon('published_at')} />
	                              </button>
	                              {renderPostTableResizeHandle('publication')}
	                            </th>
	                            <th className="sticky top-0 z-20 border-b border-background-200 bg-background-100 px-3 py-3 pr-5 text-left font-semibold">
	                              <button onClick={() => handleSort('author_name')} className="inline-flex max-w-full items-center gap-1 hover:text-accent-700">
	                                Autor <i className={sortIcon('author_name')} />
	                              </button>
	                              {renderPostTableResizeHandle('author')}
	                            </th>
	                            {isAdmin && (
	                              <th className="sticky top-0 z-20 border-b border-background-200 bg-background-100 px-3 py-3 pr-5 text-left font-semibold">
	                                <button onClick={() => handleSort('views')} className="inline-flex max-w-full items-center gap-1 hover:text-accent-700" title="Ordenar por views">
	                                  Métricas <i className={sortIcon('views')} />
	                                </button>
	                                {renderPostTableResizeHandle('metrics')}
	                              </th>
	                            )}
	                            <th className="sticky top-0 z-20 whitespace-nowrap border-b border-background-200 bg-background-100 px-3 py-3 pr-5 text-left font-semibold">
	                              <span className="inline-flex items-center gap-2">
	                                Breaking
	                                {isAdmin && (
	                                  <button
	                                    type="button"
	                                    onClick={() => confirmResetPostFeatureFlag('is_breaking')}
	                                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-foreground-400 hover:bg-background-200 hover:text-red-600"
	                                    title="Resetear todos los breakings"
	                                    aria-label="Resetear todos los breakings"
	                                  >
	                                    <i className="ri-refresh-line text-sm" />
	                                  </button>
	                                )}
	                              </span>
	                              {renderPostTableResizeHandle('breaking')}
	                            </th>
	                            <th className="sticky top-0 z-20 whitespace-nowrap border-b border-background-200 bg-background-100 px-3 py-3 pr-5 text-left font-semibold">
	                              <span className="inline-flex items-center gap-2">
	                                Destacado
	                                {isAdmin && (
	                                  <button
	                                    type="button"
	                                    onClick={() => confirmResetPostFeatureFlag('is_featured')}
	                                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-foreground-400 hover:bg-background-200 hover:text-accent-700"
	                                    title="Resetear todos los destacados"
	                                    aria-label="Resetear todos los destacados"
	                                  >
	                                    <i className="ri-refresh-line text-sm" />
	                                  </button>
	                                )}
	                              </span>
	                              {renderPostTableResizeHandle('featured')}
	                            </th>
	                            <th className="sticky right-0 top-0 z-30 border-b border-l border-background-200 bg-background-100 px-2 py-3 text-center font-semibold">Acciones</th>
	                          </tr>
	                        </thead>
	                        <tbody className="divide-y divide-background-200">
	                          {tablePosts.map((post) => {
	                            const metrics = postMetrics[post.slug] || { views: 0, likes: 0, comments: 0 };
	                            const authorLabel = displayPostAuthor(post);
	                            const isProcessingPost = postProcessingIds.includes(post.id);
	                            const archivedReason = getArchivedPostReason(post);
	                            return (
                              <tr key={post.id} className="align-middle">
                                <td className="overflow-hidden px-3 py-4">
                                  <div className="flex min-w-0 items-center gap-2 md:gap-3">
                                    <PostListImagePreview post={post} />
                                    <div className="min-w-0">
                                      <p className="flex items-center gap-2 font-semibold text-foreground-950 line-clamp-1">
                                        <span className="truncate">{post.title}</span>
                                        {isProcessingPost && (
                                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-50 px-2 py-0.5 text-[11px] font-semibold text-accent-700">
                                            <i className="ri-loader-4-line animate-spin" />
                                            Procesando
                                          </span>
                                        )}
                                      </p>
                                      <p className="text-xs text-foreground-500 line-clamp-1">{post.summary}</p>
                                    </div>
                                  </div>
                                </td>
                                <td className="overflow-hidden px-3 py-4 text-foreground-600">{categoryLabels[post.category]}</td>
                                <td className="overflow-visible px-3 py-4 whitespace-nowrap">
                                  <span className="group relative inline-flex">
                                    <span
                                      className={`inline-flex whitespace-nowrap px-2 py-1 rounded-full text-xs font-semibold ${archivedReason ? 'cursor-help' : ''} ${statusStyles[post.status]}`}
                                      aria-label={archivedReason ? `${statusLabels[post.status]}: ${archivedReason}` : statusLabels[post.status]}
                                    >
                                      {statusLabels[post.status]}
                                    </span>
                                    {archivedReason && (
                                      <span className="pointer-events-none absolute left-0 top-full z-[100] mt-2 hidden w-80 whitespace-normal rounded-md bg-foreground-950 px-3 py-2 text-left text-xs font-semibold leading-5 text-background-50 shadow-xl group-hover:block group-focus-within:block">
                                        {archivedReason}
                                      </span>
                                    )}
                                  </span>
                                </td>
                                <td className="overflow-hidden px-3 py-4 text-foreground-500 whitespace-nowrap">
                                  {post.published_at ? getRelativeTime(post.published_at) : 'Sin publicación'}
                                </td>
                                <td className="overflow-hidden px-3 py-4 text-foreground-500 whitespace-nowrap">{authorLabel}</td>
                                {isAdmin && (
                                  <td className="overflow-hidden px-3 py-4">
                                    <div className="flex min-w-0 items-center gap-2 text-xs text-foreground-500">
                                      <span className="inline-flex items-center gap-1"><i className="ri-eye-line" />{formatNumber(metrics.views)}</span>
                                      <span className="inline-flex items-center gap-1"><i className="ri-heart-3-line" />{formatNumber(metrics.likes)}</span>
                                      <span className="inline-flex items-center gap-1"><i className="ri-chat-3-line" />{formatNumber(metrics.comments)}</span>
                                    </div>
                                  </td>
                                )}
                                <td className="overflow-hidden px-3 py-4">
                                  <button
                                    type="button"
                                    onClick={() => confirmBreakingToggle(post)}
                                    disabled={!isAdmin}
                                    className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors disabled:opacity-50 ${post.is_breaking ? 'bg-red-600' : 'bg-background-300'}`}
                                    role="switch"
                                    aria-checked={post.is_breaking}
                                  >
                                    <span className={`inline-block h-5 w-5 transform rounded-full bg-background-50 shadow transition-transform ${post.is_breaking ? 'translate-x-6' : 'translate-x-1'}`} />
                                  </button>
                                </td>
                                <td className="overflow-hidden px-3 py-4">
                                  <button
                                    type="button"
                                    onClick={() => confirmFeaturedToggle(post)}
                                    disabled={!isAdmin}
                                    className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors disabled:opacity-50 ${post.is_featured ? 'bg-accent-600' : 'bg-background-300'}`}
                                    role="switch"
                                    aria-checked={post.is_featured}
                                    aria-label={post.is_featured ? 'Quitar destacado' : 'Activar destacado'}
                                  >
                                    <span className={`inline-block h-5 w-5 transform rounded-full bg-background-50 shadow transition-transform ${post.is_featured ? 'translate-x-6' : 'translate-x-1'}`} />
                                  </button>
                                </td>
                                <td className="sticky right-0 z-10 border-l border-background-200 bg-background-50 px-2 py-4 text-center">
                                  <PostActionsMenu
                                    post={post}
                                    canPublish={canPublish}
                                    canDelete={isAdmin}
                                    showReviewActions={activeTab === 'review' && isAdmin}
                                    getPostPath={getPostPath}
                                    onApprove={(targetPost) => confirmModeration(targetPost, 'approve')}
                                    onReject={(targetPost) => confirmModeration(targetPost, 'reject')}
                                    onPublishNow={confirmPublishScheduledPostNow}
                                    onEdit={(targetPost) => navigate(`/conta/${targetPost.id}/editar`)}
                                    onDelete={confirmDeletePost}
                                    onDownloadPromotionKit={downloadPromotionKit}
                                    onOpenCopyLinkDialog={openCopyLinkDialog}
                                    onOpenSocialMedia={openSocialMediaPanel}
                                  />
                                </td>
                              </tr>
                            );
	                          })}
	                        </tbody>
	                      </table>
		                      {postListTotalPages > 1 && (
		                        <nav
		                          className="flex flex-col items-center justify-between gap-3 border-t border-background-200 bg-background-50 px-4 py-3 text-xs text-foreground-500 sm:flex-row"
		                          aria-label="Paginación de contenidos"
		                        >
		                          <span>
		                            {postListStart}-{postListEnd} de {postsTotal}
		                          </span>
		                          <div className="flex items-center gap-1">
		                            <button
		                              type="button"
		                              onClick={() => goToPostPage(safePostListPage - 1)}
		                              disabled={loading || safePostListPage <= 1}
		                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-foreground-500 transition hover:bg-background-100 hover:text-foreground-950 disabled:cursor-not-allowed disabled:opacity-35"
		                              aria-label="Página anterior"
		                            >
		                              <i className="ri-arrow-left-s-line text-base" />
		                            </button>
		                            {postPaginationItems.map((page, index) => (
		                              page === 'dots' ? (
		                                <span key={`dots-${index}`} className="inline-flex h-8 w-8 items-center justify-center text-foreground-300">
		                                  ...
		                                </span>
		                              ) : (
		                                <button
		                                  key={page}
		                                  type="button"
		                                  onClick={() => goToPostPage(page)}
		                                  disabled={loading || page === safePostListPage}
		                                  className={`inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-xs font-semibold transition ${
		                                    page === safePostListPage
		                                      ? 'bg-foreground-950 text-background-50'
		                                      : 'text-foreground-600 hover:bg-background-100 hover:text-foreground-950'
		                                  } disabled:cursor-default`}
		                                  aria-current={page === safePostListPage ? 'page' : undefined}
		                                >
		                                  {page}
		                                </button>
		                              )
		                            ))}
		                            <button
		                              type="button"
		                              onClick={() => goToPostPage(safePostListPage + 1)}
		                              disabled={loading || safePostListPage >= postListTotalPages}
		                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-foreground-500 transition hover:bg-background-100 hover:text-foreground-950 disabled:cursor-not-allowed disabled:opacity-35"
		                              aria-label="Página siguiente"
		                            >
		                              <i className="ri-arrow-right-s-line text-base" />
		                            </button>
		                          </div>
		                        </nav>
		                      )}
	                    </div>
	                  )}
	                </div>
	          </section>
        )}
      </div>

      {studioScheduleDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground-950/55 px-4 py-6 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setStudioScheduleDialog(null);
          }}
        >
          <section className="relative h-[min(470px,calc(100vh-3rem))] w-full max-w-3xl overflow-hidden rounded-xl bg-background-50 shadow-2xl md:pr-[220px]" role="dialog" aria-label="Seleccionar fecha y hora">
            <div className="flex h-full min-h-0 flex-col p-5">
              <div className="flex items-center justify-center gap-2 text-sm font-bold tracking-[0.02em] text-foreground-950">
                <button
                  type="button"
                  onClick={() => setStudioSchedulePickerView((current) => current === 'months' ? 'days' : 'months')}
                  className={`rounded-md px-2 py-1 transition hover:bg-background-100 ${studioSchedulePickerView === 'months' ? 'bg-background-100 text-accent-700' : ''}`}
                  aria-label="Seleccionar mes"
                >
                  {getStudioScheduleMonthShortName(studioScheduleVisibleMonth.month)}
                </button>
                <span className="text-foreground-300">-</span>
                <button
                  type="button"
                  onClick={() => setStudioSchedulePickerView((current) => current === 'years' ? 'days' : 'years')}
                  className={`rounded-md px-2 py-1 transition hover:bg-background-100 ${studioSchedulePickerView === 'years' ? 'bg-background-100 text-accent-700' : ''}`}
                  aria-label="Seleccionar año"
                >
                  {studioScheduleVisibleMonth.year}
                </button>
              </div>

              <div className="mt-5 min-h-0 flex-1">
                {studioSchedulePickerView === 'months' ? (
                  <div className="grid h-full grid-cols-4 grid-rows-3 gap-2">
                    {studioScheduleMonthOptions.map((month) => {
                      const active = month === studioScheduleVisibleMonth.month;
                      const blocked = studioScheduleVisibleMonth.year === studioScheduleCurrentParts.year && month < studioScheduleCurrentParts.month;
                      return (
                        <button
                          key={month}
                          type="button"
                          onClick={() => {
                            if (blocked) return;
                            setStudioScheduleVisibleMonth((current) => ({ ...current, month }));
                            setStudioSchedulePickerView('days');
                          }}
                          disabled={blocked}
                          className={`rounded-md text-sm font-bold transition ${
                            active ? 'bg-[#087ea4] text-white' : blocked ? 'cursor-not-allowed text-foreground-300 line-through' : 'text-foreground-800 hover:bg-background-100'
                          }`}
                        >
                          {getStudioScheduleMonthShortName(month)}
                        </button>
                      );
                    })}
                  </div>
                ) : studioSchedulePickerView === 'years' ? (
                  <div className="grid h-full grid-cols-4 grid-rows-3 gap-2">
                    {studioScheduleYearOptions.map((year) => {
                      const active = year === studioScheduleVisibleMonth.year;
                      return (
                        <button
                          key={year}
                          type="button"
                          onClick={() => {
                            setStudioScheduleVisibleMonth((current) => ({
                              year,
                              month: year === studioScheduleCurrentParts.year && current.month < studioScheduleCurrentParts.month ? studioScheduleCurrentParts.month : current.month,
                            }));
                            setStudioSchedulePickerView('days');
                          }}
                          className={`rounded-md text-sm font-bold transition ${
                            active ? 'bg-[#087ea4] text-white' : 'text-foreground-800 hover:bg-background-100'
                          }`}
                        >
                          {year}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex h-full min-h-0 flex-col">
                    <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-foreground-400">
                      {WEEKDAY_LABELS.map((label) => <span key={label}>{label}</span>)}
                    </div>
                    <div
                      className="mt-2 grid min-h-0 flex-1 grid-cols-7 gap-1"
                      style={{ gridTemplateRows: `repeat(${studioScheduleCalendarRows}, minmax(0, 1fr))` }}
                    >
                      {studioScheduleCalendarCells.map((day, index) => {
                        const active = Boolean(day && studioScheduleDraftParts.year === studioScheduleVisibleMonth.year && studioScheduleDraftParts.month === studioScheduleVisibleMonth.month && studioScheduleDraftParts.day === day);
                        const blocked = Boolean(day && isStudioDateBeforeToday(studioScheduleVisibleMonth.year, studioScheduleVisibleMonth.month, day));
                        return day ? (
                          <button
                            key={`${studioScheduleVisibleMonth.year}-${studioScheduleVisibleMonth.month}-${day}`}
                            type="button"
                            onClick={() => selectStudioScheduleDate(studioScheduleVisibleMonth.year, studioScheduleVisibleMonth.month, day)}
                            disabled={blocked}
                            className={`rounded-md text-sm font-bold transition ${
                              active ? 'bg-[#087ea4] text-white' : blocked ? 'cursor-not-allowed text-foreground-300 line-through' : 'text-foreground-800 hover:bg-background-100'
                            }`}
                          >
                            {day}
                          </button>
                        ) : <span key={`empty-${index}`} />;
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="min-h-0 border-t border-background-200 md:absolute md:inset-y-0 md:right-0 md:w-[220px] md:border-l md:border-t-0">
              <div className="h-full overflow-y-auto px-4 py-5">
                <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
                  {studioScheduleAvailableTimeOptions.map((time) => {
                    return (
                      <button
                        key={time}
                        type="button"
                        onClick={() => selectStudioScheduleTime(time)}
                        className="h-9 rounded-md text-sm font-bold text-foreground-800 transition hover:bg-background-100"
                      >
                        {time}
                      </button>
                    );
                  })}
                  {studioScheduleAvailableTimeOptions.length === 0 && (
                    <p className="px-1 py-2 text-sm font-semibold text-foreground-400">Sin horarios disponibles.</p>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {reelPreview && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground-950/80 px-4 py-6 backdrop-blur-sm"
          onClick={() => setReelPreview(null)}
        >
          <button
            type="button"
            onClick={() => setReelPreview(null)}
            className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-foreground-950 shadow-lg transition hover:bg-background-100"
            aria-label="Cerrar previsualización"
          >
            <i className="ri-close-line text-xl" />
          </button>
          <video
            src={reelPreview.url}
            controls
            autoPlay
            playsInline
            className="max-h-[88vh] w-auto max-w-[92vw] rounded-xl object-contain shadow-2xl outline-none"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}

      {socialMediaPost && (
        <div className="fixed inset-0 z-50 flex items-stretch justify-end bg-foreground-950/55 p-0 backdrop-blur-sm sm:items-center sm:justify-center sm:px-4 sm:py-6">
          <section className="flex h-dvh w-[min(94vw,430px)] max-w-full flex-col overflow-hidden rounded-none border-l border-background-200 bg-background-50 shadow-2xl sm:h-auto sm:w-full sm:max-w-3xl sm:rounded-xl sm:border">
            <header className="shrink-0 flex items-start justify-between gap-4 border-b border-background-200 px-5 py-4">
              <div>
                <p className="text-xs font-semibold text-accent-700">Social media</p>
                <h2 className="mt-1 text-xl font-semibold text-foreground-950">{socialMediaPost.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSocialMediaPost(null);
                  setSocialPublicationRows([]);
                  setSocialPublishingPlatforms([]);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-500 hover:bg-background-100 hover:text-foreground-950"
                aria-label="Cerrar social media"
              >
                <i className="ri-close-line text-lg" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:max-h-[72vh]">
              <div className="grid gap-3 sm:grid-cols-2">
                {availableSocialPublishChannels.map((channel) => {
                  const row = socialStatusByPlatform[channel.platform];
                  const selected = selectedSocialPlatforms.includes(channel.platform);
                  const publishing = socialPublishingPlatforms.includes(channel.platform);
                  const published = row?.status === 'published';
                  const failed = row?.status === 'failed' || row?.status === 'skipped';
                  const dateValue = row?.published_at || row?.updated_at || row?.created_at;
                  return (
                    <article key={channel.platform} className={`rounded-lg border p-4 transition-colors ${selected ? 'border-accent-500 bg-accent-50/40' : 'border-background-200 bg-background-50'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => toggleSelectedSocialPlatform(channel.platform)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${channel.colorClass}`}>
                            <i className={`${channel.icon} text-xl`} />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-foreground-950">{channel.label}</span>
                            <span className="mt-0.5 block text-xs text-foreground-500">
                              {publishing ? 'Republicando ahora'
                                : published ? 'Publicado'
                                  : failed ? 'Error'
                                    : row ? 'Pendiente' : 'No publicado'}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSelectedSocialPlatform(channel.platform)}
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-accent-600 bg-accent-600 text-white' : 'border-background-300 text-foreground-400'}`}
                          aria-label={selected ? `Quitar ${channel.label}` : `Seleccionar ${channel.label}`}
                        >
                          {selected && <i className="ri-check-line text-sm" />}
                        </button>
                      </div>
                      <div className="mt-4 flex items-center justify-between gap-3 rounded-md bg-background-100 px-3 py-2 text-xs">
                        <span className={`inline-flex items-center gap-1 font-semibold ${publishing ? 'text-sky-700' : published ? 'text-emerald-700' : failed ? 'text-red-700' : 'text-foreground-500'}`}>
                          <i className={publishing ? 'ri-loader-4-line animate-spin' : published ? 'ri-check-line' : failed ? 'ri-error-warning-line' : 'ri-time-line'} />
                          {publishing ? 'Procesando' : published ? 'Success' : failed ? 'Fail' : 'Sin envío'}
                        </span>
                        <span className="text-right text-foreground-500">{dateValue ? formatSocialPublicationDate(dateValue) : 'Sin fecha'}</span>
                      </div>
                      {published && row?.provider_url && (
                        <a href={row.provider_url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-accent-700 hover:underline">
                          Ver publicación
                          <i className="ri-external-link-line" />
                        </a>
                      )}
                      {failed && row?.last_error && (
                        <p className="mt-3 line-clamp-2 text-xs text-red-700">{row.last_error}</p>
                      )}
                    </article>
                  );
                })}
              </div>
              {socialStatusLoading && (
                <div className="mt-4 flex items-center gap-2 rounded-lg bg-background-100 px-4 py-3 text-sm text-foreground-600">
                  <i className="ri-loader-4-line animate-spin" />
                  Cargando estado social...
                </div>
              )}
            </div>
            <footer className="shrink-0 flex flex-col gap-3 border-t border-background-200 bg-background-50 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:pb-4">
              <button
                type="button"
                onClick={() => {
                  const allPlatforms = availableSocialPublishChannels.map((channel) => channel.platform);
                  setSelectedSocialPlatforms((current) => current.length === allPlatforms.length ? [] : allPlatforms);
                }}
                className="text-left text-sm font-medium text-foreground-600 hover:text-foreground-950"
              >
                {selectedSocialPlatforms.length > 0 && selectedSocialPlatforms.length === availableSocialPublishChannels.length ? 'Quitar selección' : 'Seleccionar todo'}
              </button>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => socialMediaPost && void loadSocialPublicationStatus(socialMediaPost)}
                  disabled={socialStatusLoading || Boolean(socialPublishingPlatforms.length)}
                  className="rounded-md border border-background-200 px-4 py-2 text-sm font-medium text-foreground-700 hover:border-foreground-400 disabled:opacity-60"
                >
                  Actualizar
                </button>
                <button
                  type="button"
                  onClick={() => socialMediaPost && void republishSocialChannels(socialMediaPost, selectedSocialPlatforms)}
                  disabled={!selectedSocialPlatforms.length || Boolean(socialPublishingPlatforms.length)}
                  className="rounded-md bg-foreground-950 px-4 py-2 text-sm font-semibold text-white hover:bg-foreground-800 disabled:opacity-60"
                >
                  {socialPublishingPlatforms.length ? 'Publicando...' : selectedArticleSocialHasPublished ? 'Republicar seleccionados' : 'Publicar seleccionados'}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {socialMediaReel && (
        <div className="fixed inset-0 z-50 flex items-stretch justify-end bg-foreground-950/55 p-0 backdrop-blur-sm sm:items-center sm:justify-center sm:px-4 sm:py-6">
          <section className="flex h-dvh w-[min(94vw,430px)] max-w-full flex-col overflow-hidden rounded-none border-l border-background-200 bg-background-50 shadow-2xl sm:h-auto sm:w-full sm:max-w-3xl sm:rounded-xl sm:border">
            <header className="shrink-0 flex items-start justify-between gap-4 border-b border-background-200 px-5 py-4">
              <div>
                <p className="text-xs font-semibold text-accent-700">Social media</p>
                <h2 className="mt-1 text-lg font-semibold text-foreground-950">{cleanReelDisplayTitle(socialMediaReel)}</h2>
              </div>
              <button
                type="button"
                onClick={() => closeReelSocialPanel()}
                className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-500 hover:bg-background-100 hover:text-foreground-950"
                aria-label="Cerrar social media"
              >
                <i className="ri-close-line text-lg" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:max-h-[72vh]">
              <label className="mb-4 block">
                <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.08em] text-foreground-500">Legenda</span>
                <textarea
                  value={reelSocialCaption}
                  onChange={(event) => setReelSocialCaption(event.target.value)}
                  rows={5}
                  className="w-full resize-y rounded-lg border border-background-200 bg-white px-3 py-2 text-sm leading-6 text-foreground-850 outline-none transition focus:border-accent-400 focus:ring-2 focus:ring-accent-100"
                  placeholder="Resumen, CTA y 5 hashtags..."
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-3">
                {reelSocialChannels.map((channel) => {
                  const row = socialMediaReel.generatedReelSocial[channel.platform];
                  const legacyReelPublished = channel.platform === 'instagram_reel' && Boolean(socialMediaReel.generatedReelProviderUrl || socialMediaReel.generatedReelProviderId);
                  const published = legacyReelPublished || row?.status === 'published';
                  const scheduled = row?.status === 'scheduled';
                  const failed = row?.status === 'failed';
                  const selected = selectedReelSocialPlatforms.includes(channel.platform);
                  const publishing = reelPublishingPlatforms.includes(channel.platform);
                  const dateValue = row?.publishedAt || row?.scheduledAt || (legacyReelPublished ? socialMediaReel.generationFinishedAt : '');
                  const providerUrl = row?.providerUrl || (channel.platform === 'instagram_reel' ? socialMediaReel.generatedReelProviderUrl : '');
                  return (
                    <article key={channel.platform} className={`rounded-lg border p-3 transition-colors ${selected ? 'border-accent-500 bg-accent-50/40' : 'border-background-200 bg-background-50'}`}>
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleSelectedReelSocialPlatform(channel.platform)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${channel.colorClass}`}>
                            <i className={`${channel.icon} text-lg`} />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-foreground-950">{channel.label}</span>
                            <span className="mt-0.5 block text-xs text-foreground-500">
                              {publishing ? 'Publicando ahora' : published ? 'Publicado' : scheduled ? 'Agendado' : failed ? 'Error' : 'No publicado'}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSelectedReelSocialPlatform(channel.platform)}
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-accent-600 bg-accent-600 text-white' : 'border-background-300 text-foreground-400'}`}
                          aria-label={selected ? `Quitar ${channel.label}` : `Seleccionar ${channel.label}`}
                        >
                          {selected && <i className="ri-check-line text-sm" />}
                        </button>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2 rounded-md bg-background-100 px-3 py-2 text-xs">
                        <span className={`inline-flex items-center gap-1 font-semibold ${publishing ? 'text-sky-700' : published ? 'text-emerald-700' : scheduled ? 'text-amber-700' : failed ? 'text-red-700' : 'text-foreground-500'}`}>
                          <i className={publishing ? 'ri-loader-4-line animate-spin' : published ? 'ri-check-line' : scheduled ? 'ri-calendar-schedule-line' : failed ? 'ri-error-warning-line' : 'ri-time-line'} />
                          {publishing ? 'Procesando' : published ? 'Success' : scheduled ? 'Agendado' : failed ? 'Fail' : 'Sin envío'}
                        </span>
                        <span className="shrink-0 text-right text-foreground-500">{dateValue ? formatSocialPublicationAge(dateValue) : 'Sin envío'}</span>
                      </div>
                      {published && providerUrl && (
                        <a href={providerUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-accent-700 hover:underline">
                          Ver publicación
                          <i className="ri-external-link-line" />
                        </a>
                      )}
                      {failed && row?.lastError && (
                        <p className="mt-3 line-clamp-2 text-xs text-red-700">{row.lastError}</p>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
            <footer className="shrink-0 flex flex-col gap-3 border-t border-background-200 bg-background-50 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:pb-4">
              <button
                type="button"
                onClick={() => {
                  const allPlatforms = reelSocialChannels.map((channel) => channel.platform);
                  setSelectedReelSocialPlatforms((current) => current.length === allPlatforms.length ? [] : allPlatforms);
                }}
                className="text-left text-sm font-medium text-foreground-600 hover:text-foreground-950"
              >
                {selectedReelSocialPlatforms.length > 0 && selectedReelSocialPlatforms.length === reelSocialChannels.length ? 'Quitar selección' : 'Seleccionar todo'}
              </button>
              <div data-reel-social-publish-menu-root className="relative flex justify-end">
                <button
                  type="button"
                  onClick={() => socialMediaReel && void publishReelSocialChannels(socialMediaReel, selectedReelSocialPlatforms)}
                  disabled={Boolean(reelPublishingPlatforms.length) || !socialMediaReel.generatedReelUrl || !selectedReelSocialPlatforms.length}
                  className="rounded-l-md bg-foreground-950 px-4 py-2 text-sm font-semibold text-white hover:bg-foreground-800 disabled:opacity-60"
                >
                  {reelPublishingPlatforms.length ? 'Publicando...' : selectedReelSocialPlatforms.some((platform) => {
                    const row = socialMediaReel.generatedReelSocial[platform];
                    return row?.status === 'published' || (platform === 'instagram_reel' && (socialMediaReel.generatedReelProviderUrl || socialMediaReel.generatedReelProviderId));
                  }) ? 'Republicar ahora' : 'Publicar ahora'}
                </button>
                <button
                  type="button"
                  onClick={() => setReelSocialPublishMenuOpen((current) => !current)}
                  disabled={Boolean(reelPublishingPlatforms.length) || !socialMediaReel.generatedReelUrl}
                  className="flex h-10 w-10 items-center justify-center rounded-r-md border-l border-white/20 bg-foreground-950 text-white hover:bg-foreground-800 disabled:opacity-60"
                  aria-label="Opciones de publicación del vídeo"
                >
                  <i className={reelSocialPublishMenuOpen ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />
                </button>
                {reelSocialPublishMenuOpen && (
                  <div className="absolute bottom-12 right-0 z-[80] w-44 overflow-hidden rounded-lg border border-background-200 bg-white py-1 text-sm shadow-2xl">
                    <button
                      type="button"
                      onClick={() => {
                        setReelSocialPublishMenuOpen(false);
                        if (socialMediaReel) void publishReelSocialChannels(socialMediaReel, selectedReelSocialPlatforms);
                      }}
                      disabled={!selectedReelSocialPlatforms.length}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-foreground-700 hover:bg-background-100 hover:text-foreground-950 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <i className="ri-send-plane-2-line" />
                      Publicar ahora
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!socialMediaReel || !selectedReelSocialPlatforms.length) {
                          showToast('Selecciona al menos una red para agendar.', 'error');
                          return;
                        }
                        const caption = reelSocialCaption.trim() || defaultReelCaption(socialMediaReel);
                        openStudioScheduleDialog({
                          kind: 'reel_social',
                          suggestion: socialMediaReel,
                          platforms: selectedReelSocialPlatforms,
                          caption,
                        });
                      }}
                      disabled={!selectedReelSocialPlatforms.length}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-foreground-700 hover:bg-background-100 hover:text-foreground-950 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <i className="ri-calendar-schedule-line" />
                      Agendar
                    </button>
                  </div>
                )}
              </div>
            </footer>
          </section>
        </div>
      )}

      {copyLinkPost && (
        <div className="fixed inset-0 z-[2147483647] flex items-center justify-center bg-foreground-950/40 px-4 py-6 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Copiar enlace de la noticia">
          <section className="w-full max-w-md overflow-hidden rounded-xl border border-background-200 bg-background-50 shadow-2xl">
            <header className="flex items-center justify-between border-b border-background-200 px-5 py-4">
              <div>
                <h2 className="font-heading text-lg font-bold text-foreground-950">Copiar enlace</h2>
                <p className="mt-1 text-sm text-foreground-500">Elige el formato para compartir.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCopyLinkPost(null);
                  setCopyLinkShortUrl('');
                  setCopyLinkShortLoading(false);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-500 hover:bg-background-100 hover:text-foreground-950"
                aria-label="Cerrar"
              >
                <i className="ri-close-line text-lg" />
              </button>
            </header>
            <div className="divide-y divide-background-200">
              {[
                { label: 'Link completo', value: getAbsolutePostUrl(copyLinkPost), icon: 'ri-links-line', loading: false },
                { label: 'Link corto', value: copyLinkShortUrl, icon: 'ri-link-m', loading: copyLinkShortLoading },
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
                    onClick={() => item.value && void copyDialogLink(item.value)}
                    disabled={!item.value}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-background-200 text-foreground-600 hover:border-foreground-400 hover:text-foreground-950 disabled:cursor-wait disabled:opacity-45"
                    aria-label={`Copiar ${item.label.toLowerCase()}`}
                  >
                    <i className="ri-file-copy-line" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4">
          <section className="w-full max-w-[460px] rounded-xl border border-background-200 bg-background-50 p-6 shadow-2xl">
            <div className={`mb-5 flex h-11 w-11 items-center justify-center rounded-full ${
              confirmDialog.tone === 'danger' ? 'bg-red-50 text-red-700'
                : confirmDialog.tone === 'warning' ? 'bg-amber-50 text-amber-700'
                  : 'bg-accent-50 text-accent-700'
            }`}>
              <i className={confirmDialog.tone === 'danger' ? 'ri-error-warning-line' : 'ri-check-double-line'} />
            </div>
            <h2 className="font-heading text-xl font-bold text-foreground-950">{confirmDialog.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-foreground-500">{confirmDialog.description}</p>
	            {confirmDialog.detail && (
	              <p className="mt-4 rounded-md bg-background-100 px-3 py-2 text-sm font-bold text-foreground-800">{confirmDialog.detail}</p>
	            )}
	            {confirmDialog.currentPasswordRequired && (
	              <label className="mt-5 block">
	                <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-foreground-500">Contraseña actual</span>
	                <div className="relative">
	                  <input
	                    type={showConfirmCurrentPassword ? 'text' : 'password'}
	                    value={confirmCurrentPassword}
	                    onChange={(event) => setConfirmCurrentPassword(event.target.value)}
	                    placeholder="Introduce tu contraseña actual"
	                    autoComplete="current-password"
	                    className="h-12 w-full rounded-md border border-background-200 bg-background-50 px-3 pr-11 text-sm outline-none focus:border-accent-500"
	                    autoFocus
	                  />
	                  <button
	                    type="button"
	                    onClick={() => setShowConfirmCurrentPassword((current) => !current)}
	                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-foreground-500 hover:bg-background-100"
	                    aria-label={showConfirmCurrentPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
	                  >
	                    <i className={showConfirmCurrentPassword ? 'ri-eye-off-line' : 'ri-eye-line'} />
	                  </button>
	                </div>
	              </label>
	            )}
	            <div className="mt-6 flex justify-end gap-3">
	              <button
	                type="button"
	                onClick={() => { setConfirmDialog(null); setConfirmCurrentPassword(''); setConfirmActionLoading(false); }}
	                disabled={confirmActionLoading || saving || inviteLoading || profileSaving || passwordSaving || Boolean(teamActionId)}
	                className="rounded-md border border-background-200 px-4 py-2 text-sm font-bold text-foreground-700 hover:border-foreground-400 disabled:opacity-60"
	              >
                Cancelar
              </button>
              <button
	                type="button"
	                onClick={() => {
	                  const action = confirmDialog.onConfirm;
	                  setConfirmActionLoading(true);
	                  void Promise.resolve(action(confirmCurrentPassword))
	                    .then((result) => {
	                      if (result === false) return;
	                      setConfirmDialog(null);
	                      setConfirmCurrentPassword('');
	                    })
	                    .finally(() => setConfirmActionLoading(false));
	                }}
	                disabled={confirmActionLoading || saving || inviteLoading || profileSaving || passwordSaving || Boolean(teamActionId) || (confirmDialog.currentPasswordRequired && !confirmCurrentPassword)}
                className={`inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-bold text-white disabled:opacity-60 ${
                  confirmDialog.tone === 'danger' ? 'bg-red-600 hover:bg-red-700'
                    : confirmDialog.tone === 'warning' ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-foreground-950 hover:bg-foreground-800'
                }`}
              >
                {confirmActionLoading && <i className="ri-loader-4-line animate-spin" />}
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </section>
        </div>
      )}

      {toast && (
        <div className={`fixed right-4 top-20 z-50 flex max-w-sm items-center gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg ${
          toast.variant === 'error' ? 'border-red-200 bg-red-50 text-red-700'
            : toast.variant === 'info' ? 'border-sky-200 bg-sky-50 text-sky-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
        }`}>
          <i className={`${toast.variant === 'error' ? 'ri-error-warning-line' : 'ri-check-line'} text-lg`} />
          <span className="flex-1">{toast.text}</span>
          {toast.post?.status === 'published' && (
            <Link to={getPostPath(toast.post)} target="_blank" className="font-bold hover:underline">
              Ver
            </Link>
          )}
          <button type="button" onClick={() => setToast(null)} className="hover:text-foreground-950" aria-label="Fechar aviso">
            <i className="ri-close-line" />
          </button>
        </div>
      )}
    </main>
  );
}
