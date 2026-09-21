import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { Link, useLocation } from 'react-router-dom';
import Navbar from '@/components/feature/Navbar';
import ReaderAuthModal from '@/components/feature/ReaderAuthModal';
import Footer from '@/pages/home/components/Footer';
import { useSEO } from '@/hooks/useSEO';
import { supabase } from '@/lib/supabase';

interface CampaignRow {
  id: string;
  name: string;
  status: string;
  payment_status: string;
  categories: string[];
  territories: string[];
  starts_at: string;
  ends_at: string;
  price_cents: number;
  currency: string;
  delivered_posts: number;
  impressions: number;
  clicks: number;
  company_name: string;
  contact_name: string;
  contact_email: string;
  logo_url: string;
  tagline: string;
  target_url: string;
  sponsor_status: string;
  public_reference?: string;
  invoice_available?: boolean;
  contract_accepted_at?: string;
  contract_version?: string;
  contract_hash?: string;
  contract_email?: string;
  sponsored_posts?: SponsoredPost[];
  metadata?: Record<string, unknown>;
  sponsor_metadata?: Record<string, unknown>;
}

interface SponsoredPost {
  id: string;
  title: string;
  slug: string;
  category?: string;
  publishedAt?: string;
  assignedAt?: string;
  placement?: string;
}

interface CampaignsResponse {
  success?: boolean;
  campaigns?: CampaignRow[];
  error?: string;
}

type ToastState = { text: string; variant: 'success' | 'error' | 'warning' } | null;
type ConfirmState = {
  title: string;
  body: string;
  confirmLabel: string;
  tone?: 'danger' | 'default';
  onConfirm: () => void | Promise<void>;
} | null;

type AuthMode = 'login' | 'signup';
type EditFormState = {
  companyName: string;
  tagline: string;
  targetUrl: string;
  logoDataUrl: string;
  logoName: string;
  homeAdImageDataUrl: string;
  homeAdImageName: string;
  articleAdImageDataUrl: string;
  articleAdImageName: string;
};

const STATUS_LABELS: Record<string, string> = {
  pending_payment: 'Pago pendiente',
  pending_review: 'En revisión',
  active: 'Activa',
  paused: 'Pausada',
  expired: 'Finalizada',
  rejected: 'Rechazada',
  archived: 'Archivada',
};

const PAYMENT_LABELS: Record<string, string> = {
  pending: 'Pendiente',
  paid: 'Pagado',
  manual: 'Manual',
  failed: 'Fallido',
  refunded: 'Estornado',
  partially_refunded: 'Estorno parcial',
  canceled: 'Cancelado',
};

const BRAND_VISIBLE_MAX_LENGTH = 24;
const SPONSOR_PHRASE_MAX_LENGTH = 36;

function characterCounterClass(value: string, maxLength: number) {
  return value.length >= maxLength ? 'text-red-600' : 'text-emerald-600';
}

function CharacterCounter({ value, maxLength }: { value: string; maxLength: number }) {
  return (
    <span className={`font-medium tabular-nums ${characterCounterClass(value, maxLength)}`}>
      {value.length}/{maxLength}
    </span>
  );
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatCurrency(cents: number, currency = 'eur') {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: currency.toUpperCase() }).format((Number(cents) || 0) / 100);
}

function campaignReference(campaign: CampaignRow) {
  return campaign.public_reference || `AD-${campaign.id.replace(/[^a-f0-9]/gi, '').slice(0, 8).toUpperCase()}`;
}

function canOpenInvoice(campaign: CampaignRow) {
  return Boolean(campaign.invoice_available);
}

function textInputClass() {
  return 'h-11 w-full rounded-lg border border-background-200 bg-white px-3 text-sm outline-none transition focus:border-[#087ea4]';
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

function selectedProductTypes(campaign: CampaignRow) {
  const metadata = campaign.metadata || {};
  const raw = metadata.productTypes;
  if (Array.isArray(raw)) {
    const values = raw.map((item) => String(item)).filter((item) => item === 'contextual' || item === 'fixed');
    if (values.length) return Array.from(new Set(values));
  }
  const premiumPlacementsValue = metadata.premiumPlacements;
  const fixedSignals = Array.isArray(premiumPlacementsValue) && premiumPlacementsValue.length > 0
    || Boolean(metadata.adImageUrl || metadata.adHomeImageUrl || metadata.adArticleImageUrl || metadata.adSquareImageUrl);
  if (metadata.productType === 'bundle') return ['contextual', 'fixed'];
  if (metadata.productType === 'fixed') return ['fixed'];
  if (fixedSignals && metadata.productType !== 'contextual') return ['fixed'];
  return ['contextual'];
}

function productMode(campaign: CampaignRow) {
  const values = selectedProductTypes(campaign);
  return values.includes('contextual') && values.includes('fixed') ? 'bundle' : values.includes('fixed') ? 'fixed' : 'contextual';
}

function productLabel(campaign: CampaignRow) {
  const values = selectedProductTypes(campaign);
  const labels = [];
  if (values.includes('contextual')) labels.push('Contextual');
  if (values.includes('fixed')) labels.push('Espacio fijo');
  return labels.join(' + ');
}

function productBadgeLabel(campaign: CampaignRow) {
  const values = selectedProductTypes(campaign);
  const hasFixed = values.includes('fixed');
  const hasContextual = values.includes('contextual');
  if (hasFixed && hasContextual) return 'Fijo + patrocinio';
  if (hasFixed) return 'Anuncio fijo';
  return 'Patrocinio';
}

function premiumPlacements(campaign: CampaignRow) {
  const metadata = campaign.metadata || {};
  const value = metadata.premiumPlacements;
  const placements = Array.isArray(value)
    ? value.map((item) => String(item)).filter((item) => item === 'home' || item === 'article')
    : [];
  if (placements.length) return Array.from(new Set(placements));
  const inferred = [];
  if (metadata.adHomeImageUrl || metadata.adImageUrl) inferred.push('home');
  if (metadata.adArticleImageUrl || metadata.adSquareImageUrl || metadata.adImageUrl) inferred.push('article');
  return Array.from(new Set(inferred));
}

function placementLabel(value: string) {
  return value === 'home' ? 'Home' : 'Lectura';
}

function campaignTone(status: string) {
  if (status === 'active' || status === 'paid' || status === 'manual') return 'bg-emerald-50 text-emerald-700 ring-emerald-100';
  if (status === 'rejected' || status === 'archived' || status === 'refunded' || status === 'partially_refunded' || status === 'canceled') return 'bg-red-50 text-red-700 ring-red-100';
  if (status === 'paused' || status === 'pending_payment' || status === 'pending') return 'bg-amber-50 text-amber-700 ring-amber-100';
  return 'bg-background-100 text-foreground-600 ring-background-200';
}

function cleanAdvertisingError(value: unknown) {
  const message = value instanceof Error ? value.message : String(value || '');
  if (/failed to fetch|networkerror|load failed|fetch failed/i.test(message)) {
    return 'No se pudo conectar con el servidor. Inténtalo de nuevo en unos segundos.';
  }
  return message || 'No se pudo completar la acción.';
}

function Badge({ value, labels = STATUS_LABELS }: { value: string; labels?: Record<string, string> }) {
  return (
    <span className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold ring-1 ${campaignTone(value)}`}>
      {labels[value] || value}
    </span>
  );
}

function ProductBadge({ campaign }: { campaign: CampaignRow }) {
  return (
    <span className="inline-flex h-7 items-center rounded-full bg-background-100 px-3 text-xs font-semibold text-foreground-600 ring-1 ring-background-200">
      {productBadgeLabel(campaign)}
    </span>
  );
}

function consolidatedStatus(campaign: CampaignRow) {
  if (['pending', 'failed', 'refunded', 'partially_refunded', 'canceled'].includes(campaign.payment_status)) {
    return { value: campaign.payment_status, labels: PAYMENT_LABELS };
  }
  return { value: campaign.status, labels: STATUS_LABELS };
}

function compactItems(items: string[] = [], limit = 4) {
  const visible = items.slice(0, limit);
  const remaining = Math.max(0, items.length - visible.length);
  return { visible, remaining };
}

function displayTag(value: string) {
  const overrides: Record<string, string> = {
    musica: 'Música',
    educacion: 'Educación',
    tecnologia: 'Tecnología',
    economia: 'Economía',
    curiosidade: 'Curiosidad',
  };
  const normalized = String(value || '').trim();
  return overrides[normalized.toLowerCase()] || normalized.replace(/(^|\s|-)(\p{L})/gu, (match) => match.toLocaleUpperCase('es-ES'));
}

function downloadFilename(campaign: CampaignRow) {
  const slug = String(campaign.company_name || campaign.name || 'contrato')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'contrato';
  return `contrato-asnoticias-${slug}.pdf`;
}

export default function AdvertisingClientPage({ embedded = false }: { embedded?: boolean }) {
  const location = useLocation();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastState>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmState>(null);
  const [busyId, setBusyId] = useState('');
  const [tab, setTab] = useState<'campaigns' | 'company' | 'billing'>('campaigns');
  const [expandedId, setExpandedId] = useState('');
  const [openActionsId, setOpenActionsId] = useState('');
  const [sponsoredDrawerCampaign, setSponsoredDrawerCampaign] = useState<CampaignRow | null>(null);
  const [editing, setEditing] = useState<CampaignRow | null>(null);
  const [editForm, setEditForm] = useState<EditFormState>({
    companyName: '',
    tagline: '',
    targetUrl: '',
    logoDataUrl: '',
    logoName: '',
    homeAdImageDataUrl: '',
    homeAdImageName: '',
    articleAdImageDataUrl: '',
    articleAdImageName: '',
  });

  useSEO({
    title: 'Mis campañas',
    description: 'Panel del anunciante de AS Noticias.',
    canonicalUrl: 'https://asnoticias.es/conta/publicidad',
    noIndex: true,
  });

  const latestSponsor = campaigns[0];
  const checkoutNotice = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const path = location.pathname.toLowerCase();
    if (params.get('success') === '1' || path.endsWith('/exito')) {
      return {
        tone: 'success',
        title: 'Pago recibido',
        body: 'La campaña queda registrada y pendiente de revisión editorial. Verás el estado actualizado en este panel.',
      };
    }
    if (params.get('cancelled') === '1' || path.endsWith('/cancelado')) {
      return {
        tone: 'warning',
        title: 'Pago cancelado',
        body: 'La campaña sigue disponible para revisar datos o volver a intentar el pago.',
      };
    }
    if (params.get('error') || path.endsWith('/error')) {
      return {
        tone: 'error',
        title: 'No se pudo completar el pago',
        body: 'Revisa la campaña y vuelve a intentarlo. Si el cargo aparece en tu banco, contacta con soporte antes de repetirlo.',
      };
    }
    return null;
  }, [location.pathname, location.search]);
  const totals = useMemo(() => campaigns.reduce(
    (acc, campaign) => ({
      posts: acc.posts + Number(campaign.delivered_posts || 0),
      impressions: acc.impressions + Number(campaign.impressions || 0),
      clicks: acc.clicks + Number(campaign.clicks || 0),
      spend: acc.spend + Number(campaign.price_cents || 0),
    }),
    { posts: 0, impressions: 0, clicks: 0, spend: 0 },
  ), [campaigns]);

  const showToast = useCallback((text: string, variant: 'success' | 'error' | 'warning' = 'success') => {
    setToast({ text, variant });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => setToast(null), toast.variant === 'error' ? 5600 : 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (!checkoutNotice) return;
    showToast(`${checkoutNotice.title}. ${checkoutNotice.body}`, checkoutNotice.tone === 'error' ? 'error' : checkoutNotice.tone === 'warning' ? 'warning' : 'success');
  }, [checkoutNotice, showToast]);

  const loadCampaigns = useCallback(async (currentSession?: Session | null) => {
    const token = currentSession?.access_token || session?.access_token;
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/advertising-campaigns?mine=1', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await response.json().catch(() => null) as CampaignsResponse | null;
      if (!response.ok || payload?.success === false) throw new Error(payload?.error || 'No se pudieron cargar tus campañas.');
      setCampaigns(payload?.campaigns || []);
    } catch (error) {
      showToast(cleanAdvertisingError(error), 'error');
    } finally {
      setLoading(false);
    }
  }, [session?.access_token, showToast]);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setAuthReady(true);
      void loadCampaigns(data.session);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (nextSession) void loadCampaigns(nextSession);
      else {
        setCampaigns([]);
        setLoading(false);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [loadCampaigns]);

  useEffect(() => {
    if (!openActionsId) return undefined;
    const close = () => setOpenActionsId('');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openActionsId]);

  const handleAuthenticated = (_user: User) => {
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      void loadCampaigns(data.session);
    });
  };

  const postAction = async (campaignId: string, action: string) => {
    if (!session?.access_token) return;
    setBusyId(campaignId);
    try {
      const response = await fetch('/api/advertising-campaigns', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action, campaignId }),
      });
      const payload = await response.json().catch(() => null) as { success?: boolean; error?: string; checkoutUrl?: string } | null;
      if (!response.ok || payload?.success === false) throw new Error(payload?.error || 'No se pudo completar la acción.');
      if (payload?.checkoutUrl) {
        window.location.assign(payload.checkoutUrl);
        return;
      }
      if (action === 'create-checkout') {
        throw new Error('No se pudo abrir el pago en Stripe.');
      }
      await loadCampaigns();
      showToast('Cambios guardados.');
    } catch (error) {
      showToast(cleanAdvertisingError(error), 'error');
    } finally {
      setBusyId('');
    }
  };

  const confirmAction = (nextDialog: NonNullable<ConfirmState>) => {
    setOpenActionsId('');
    setConfirmDialog(nextDialog);
  };

  const startEditing = (campaign: CampaignRow) => {
    setEditing(campaign);
    setEditForm({
      companyName: campaign.company_name.slice(0, BRAND_VISIBLE_MAX_LENGTH),
      tagline: campaign.tagline.slice(0, SPONSOR_PHRASE_MAX_LENGTH),
      targetUrl: campaign.target_url,
      logoDataUrl: '',
      logoName: '',
      homeAdImageDataUrl: '',
      homeAdImageName: '',
      articleAdImageDataUrl: '',
      articleAdImageName: '',
    });
  };

  const updateEditImage = async (field: 'logo' | 'home' | 'article', file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      setEditForm((current) => ({
        ...current,
        ...(field === 'logo' ? { logoDataUrl: dataUrl, logoName: file.name } : {}),
        ...(field === 'home' ? { homeAdImageDataUrl: dataUrl, homeAdImageName: file.name } : {}),
        ...(field === 'article' ? { articleAdImageDataUrl: dataUrl, articleAdImageName: file.name } : {}),
      }));
    } catch (error) {
      showToast(cleanAdvertisingError(error), 'error');
    }
  };

  const submitEdit = async () => {
    if (!session?.access_token || !editing) return;
    confirmAction({
      title: 'Guardar cambios',
      body: `Se actualizarán los datos comerciales de ${editing.company_name}.`,
      confirmLabel: 'Guardar',
      onConfirm: async () => {
        if (!session?.access_token || !editing) return;
        setBusyId(editing.id);
        try {
          const response = await fetch('/api/advertising-campaigns', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session.access_token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              action: 'update-campaign',
              campaignId: editing.id,
              companyName: editForm.companyName,
              contactName: editing.contact_name || '',
              contactEmail: editing.contact_email,
              tagline: editForm.tagline,
              targetUrl: editForm.targetUrl,
              categories: editing.categories,
              territories: editing.territories,
              productType: productMode(editing),
              productTypes: selectedProductTypes(editing),
              premiumPlacements: premiumPlacements(editing),
              logoUrl: editing.logo_url,
              logoDataUrl: editForm.logoDataUrl,
              adImageUrl: String(editing.metadata?.adImageUrl || ''),
              adSquareImageUrl: String(editing.metadata?.adSquareImageUrl || ''),
              adHomeImageUrl: String(editing.metadata?.adHomeImageUrl || editing.metadata?.adImageUrl || ''),
              adArticleImageUrl: String(editing.metadata?.adArticleImageUrl || editing.metadata?.adSquareImageUrl || ''),
              homeAdImageDataUrl: editForm.homeAdImageDataUrl,
              articleAdImageDataUrl: editForm.articleAdImageDataUrl,
            }),
          });
          const payload = await response.json().catch(() => null) as { success?: boolean; error?: string } | null;
          if (!response.ok || payload?.success === false) throw new Error(payload?.error || 'No se pudieron guardar los cambios.');
          setEditing(null);
          await loadCampaigns();
          showToast('Cambios guardados.');
        } catch (error) {
          showToast(cleanAdvertisingError(error), 'error');
        } finally {
          setBusyId('');
        }
      },
    });
  };

  const downloadContract = async (campaign: CampaignRow) => {
    if (!session?.access_token || !campaign.contract_accepted_at) return;
    setBusyId(campaign.id);
    try {
      const response = await fetch(`/api/advertising-contract?campaignId=${encodeURIComponent(campaign.id)}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || 'No se pudo descargar el contrato.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = downloadFilename(campaign);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showToast('Contrato descargado.');
    } catch (error) {
      showToast(cleanAdvertisingError(error), 'error');
    } finally {
      setBusyId('');
    }
  };

  const openInvoice = async (campaign: CampaignRow) => {
    if (!session?.access_token || !canOpenInvoice(campaign)) return;
    setBusyId(campaign.id);
    try {
      const response = await fetch(`/api/advertising-invoice?campaignId=${encodeURIComponent(campaign.id)}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const payload = await response.json().catch(() => null) as { success?: boolean; invoiceUrl?: string; error?: string } | null;
      if (!response.ok || payload?.success === false || !payload?.invoiceUrl) throw new Error(payload?.error || 'Factura no disponible.');
      window.open(payload.invoiceUrl, '_blank', 'noopener,noreferrer');
    } catch (error) {
      showToast(cleanAdvertisingError(error), 'error');
    } finally {
      setBusyId('');
    }
  };

  const editingProductTypes = editing ? selectedProductTypes(editing) : [];
  const editingPlacements = editing ? premiumPlacements(editing) : [];
  const editingHasContextual = editingProductTypes.includes('contextual');
  const editingHasFixed = editingProductTypes.includes('fixed');

  const authGate = (
    <section className="mx-auto flex min-h-[560px] max-w-[980px] flex-col justify-center px-4 pb-20 pt-28 md:px-6">
      <p className="text-sm font-medium text-[#087ea4]">Panel del anunciante</p>
      <h1 className="mt-4 max-w-2xl font-heading text-4xl font-bold leading-tight text-foreground-950 md:text-6xl">Accede para gestionar campañas, empresa y pagos.</h1>
      <p className="mt-5 max-w-xl text-base leading-7 text-foreground-600">Tu panel comercial guarda datos fiscales, contratos, pagos, campañas y métricas. Por seguridad solo está disponible con cuenta activa.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <button type="button" onClick={() => { setAuthMode('login'); setAuthOpen(true); }} className="inline-flex h-11 items-center justify-center rounded-full bg-foreground-950 px-5 text-sm font-semibold text-white transition hover:bg-foreground-800">
          Acceder
        </button>
        <button type="button" onClick={() => { setAuthMode('signup'); setAuthOpen(true); }} className="inline-flex h-11 items-center justify-center rounded-full border border-background-300 bg-white px-5 text-sm font-semibold text-foreground-800 transition hover:border-[#087ea4] hover:text-[#087ea4]">
          Crear cuenta
        </button>
      </div>
    </section>
  );

  return (
    <div className={embedded ? 'h-full min-h-0 bg-background-50' : 'min-h-screen bg-background-50'}>
      {!embedded && <header><Navbar /></header>}
      {!authReady ? (
        <main className={embedded ? 'flex min-h-[260px] items-center justify-center' : 'flex min-h-screen items-center justify-center pt-16'}>
          <div className="flex items-center gap-3 text-sm font-semibold text-foreground-500">
            <i className="ri-loader-4-line animate-spin text-[#087ea4]" />
            Cargando panel...
          </div>
        </main>
      ) : !session ? (
        <main>{authGate}</main>
      ) : (
        <main className={embedded ? 'h-full min-h-0 overflow-auto px-4 py-5 md:px-6' : 'px-4 pb-16 pt-28 md:px-6'}>
          <section className="mx-auto max-w-[1180px]">
            <div className={`flex flex-col gap-5 border-b border-background-200 pb-8 lg:flex-row lg:items-end lg:justify-between ${embedded ? 'hidden' : ''}`}>
              <div>
                <p className="text-sm font-medium text-[#087ea4]">Cuenta comercial</p>
                <h1 className="mt-3 font-heading text-4xl font-bold text-foreground-950 md:text-5xl">Mis campañas</h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-foreground-600">Seguimiento de campañas, datos de empresa, pagos y solicitudes de cambio.</p>
              </div>
              <Link to="/anunciar" className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-foreground-950 px-4 text-sm font-semibold text-white transition hover:bg-foreground-800">
                <i className="ri-add-line" />
                Nueva campaña
              </Link>
            </div>

            <div className="mt-7 grid gap-3 md:grid-cols-4">
              {[
                ['Campañas', String(campaigns.length)],
                ['Publicaciones', String(totals.posts)],
                ['Impresiones', String(totals.impressions)],
                ['Clics', String(totals.clicks)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-background-200 bg-white p-5">
                  <p className="text-sm font-medium text-foreground-500">{label}</p>
                  <p className="mt-3 font-heading text-3xl font-bold text-foreground-950">{value}</p>
                </div>
              ))}
            </div>

            <div className="mt-7 flex flex-wrap gap-2">
              {[
                ['campaigns', 'Campañas'],
                ['company', 'Empresa'],
                ['billing', 'Facturación'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTab(value as typeof tab)}
                  className={`h-10 rounded-full px-4 text-sm font-semibold transition ${tab === value ? 'bg-foreground-950 text-white' : 'bg-white text-foreground-600 ring-1 ring-background-200 hover:text-[#087ea4]'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {editing && (
              <section className="mt-7 rounded-2xl border border-background-200 bg-white p-5">
                <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-sm font-medium text-[#087ea4]">Editar campaña</p>
                    <h2 className="mt-1 font-heading text-2xl font-bold text-foreground-950">{editing.company_name}</h2>
                  </div>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <label>
                    <span className="mb-1.5 flex items-center justify-between gap-3 text-xs font-semibold text-foreground-500">
                      <span>Marca visible</span>
                      <CharacterCounter value={editForm.companyName} maxLength={BRAND_VISIBLE_MAX_LENGTH} />
                    </span>
                    <input
                      className={textInputClass()}
                      value={editForm.companyName}
                      maxLength={BRAND_VISIBLE_MAX_LENGTH}
                      onChange={(event) => setEditForm((current) => ({ ...current, companyName: event.target.value.slice(0, BRAND_VISIBLE_MAX_LENGTH) }))}
                    />
                  </label>
                  <label><span className="mb-1.5 block text-xs font-semibold text-foreground-500">Enlace</span><input className={textInputClass()} value={editForm.targetUrl} onChange={(event) => setEditForm((current) => ({ ...current, targetUrl: event.target.value }))} /></label>
                  <label className="md:col-span-2">
                    <span className="mb-1.5 flex items-center justify-between gap-3 text-xs font-semibold text-foreground-500">
                      <span>Frase/título</span>
                      <CharacterCounter value={editForm.tagline} maxLength={SPONSOR_PHRASE_MAX_LENGTH} />
                    </span>
                    <input
                      className={textInputClass()}
                      value={editForm.tagline}
                      maxLength={SPONSOR_PHRASE_MAX_LENGTH}
                      onChange={(event) => setEditForm((current) => ({ ...current, tagline: event.target.value.slice(0, SPONSOR_PHRASE_MAX_LENGTH) }))}
                    />
                  </label>
                  {editingHasContextual && (
                    <label className="md:col-span-2">
                      <span className="mb-1.5 block text-xs font-semibold text-foreground-500">Logo patrocinio</span>
                      <input type="file" accept="image/*" className="block w-full rounded-xl bg-background-100 px-3 py-3 text-sm text-foreground-600 file:mr-3 file:rounded-full file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-foreground-700" onChange={(event) => void updateEditImage('logo', event.target.files?.[0])} />
                      <span className="mt-1 block text-xs text-foreground-400">{editForm.logoName || 'Logo actual preservado si no subes otro archivo.'}</span>
                    </label>
                  )}
                  {editingHasFixed && editingPlacements.includes('home') && (
                    <label>
                      <span className="mb-1.5 block text-xs font-semibold text-foreground-500">Imagen Home</span>
                      <input type="file" accept="image/*" className="block w-full rounded-xl bg-background-100 px-3 py-3 text-sm text-foreground-600 file:mr-3 file:rounded-full file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-foreground-700" onChange={(event) => void updateEditImage('home', event.target.files?.[0])} />
                      <span className="mt-1 block text-xs text-foreground-400">{editForm.homeAdImageName || 'Arte actual preservado si no subes otro archivo.'}</span>
                    </label>
                  )}
                  {editingHasFixed && editingPlacements.includes('article') && (
                    <label>
                      <span className="mb-1.5 block text-xs font-semibold text-foreground-500">Imagen lectura</span>
                      <input type="file" accept="image/*" className="block w-full rounded-xl bg-background-100 px-3 py-3 text-sm text-foreground-600 file:mr-3 file:rounded-full file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-foreground-700" onChange={(event) => void updateEditImage('article', event.target.files?.[0])} />
                      <span className="mt-1 block text-xs text-foreground-400">{editForm.articleAdImageName || 'Arte actual preservado si no subes otro archivo.'}</span>
                    </label>
                  )}
                </div>
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" onClick={() => setEditing(null)} className="inline-flex h-10 items-center justify-center rounded-full bg-background-100 px-4 text-sm font-semibold text-foreground-700 transition hover:bg-background-200">
                    Cerrar
                  </button>
                  <button type="button" disabled={busyId === editing.id} onClick={() => void submitEdit()} className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066b8d] disabled:opacity-50">
                    {busyId === editing.id && <i className="ri-loader-4-line animate-spin" />}
                    Guardar cambios
                  </button>
                </div>
              </section>
            )}

            {loading ? (
              <div className="mt-7 flex min-h-[260px] items-center justify-center rounded-2xl border border-background-200 bg-white text-sm font-semibold text-foreground-500">
                <i className="ri-loader-4-line mr-2 animate-spin text-[#087ea4]" />
                Cargando campañas...
              </div>
            ) : tab === 'campaigns' ? (
              <div className="mt-7 space-y-3">
                {campaigns.length === 0 ? (
                  <div className="rounded-2xl bg-white p-8 text-center ring-1 ring-background-200">
                    <p className="font-heading text-2xl font-bold text-foreground-950">Todavía no hay campañas</p>
                    <p className="mt-2 text-sm text-foreground-500">Crea tu primera campaña y la verás aquí con su estado, pago y entrega.</p>
                  </div>
                ) : campaigns.map((campaign) => {
                  const canPay = ['pending', 'failed', 'canceled'].includes(campaign.payment_status);
                  const canCancel = !['archived', 'expired', 'rejected'].includes(campaign.status);
                  const ctr = campaign.impressions > 0 ? `${((campaign.clicks / campaign.impressions) * 100).toFixed(1)}%` : '0%';
                  const productValues = selectedProductTypes(campaign);
                  const isFixed = productValues.includes('fixed');
                  const isFixedOnly = isFixed && !productValues.includes('contextual');
                  const fixedPlacements = premiumPlacements(campaign);
                  const territories = compactItems(campaign.territories || []);
                  const isExpanded = expandedId === campaign.id;
                  const status = consolidatedStatus(campaign);
                  const sponsoredPosts = campaign.sponsored_posts || [];
                  const actionButtonClass = 'flex h-9 w-full items-center justify-between rounded-xl px-3 text-sm font-medium text-foreground-700 transition hover:bg-background-50 hover:text-foreground-950 disabled:opacity-40';
                  return (
                    <article key={campaign.id} className="relative rounded-2xl bg-white p-4 ring-1 ring-background-200 transition hover:ring-background-300">
                      <div className="grid gap-4 pr-12 lg:grid-cols-[minmax(0,1fr)_260px] lg:items-start">
                        <div className="flex min-w-0 gap-4">
                          <div className={isFixed
                            ? 'flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-background-50 ring-1 ring-background-200'
                            : 'flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden'
                          }>
                            <img
                              src={isFixed ? String(campaign.metadata?.adSquareImageUrl || campaign.metadata?.adImageUrl || campaign.logo_url) : campaign.logo_url}
                              alt={campaign.company_name}
                              className={isFixed ? 'h-full w-full object-cover' : 'h-full w-full object-contain'}
                              loading="lazy"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge value={status.value} labels={status.labels} />
                              <ProductBadge campaign={campaign} />
                            </div>
                            <h2 className="mt-2 truncate font-heading text-xl font-bold text-foreground-950">{campaign.company_name}</h2>
                            <p className="mt-1 line-clamp-2 text-sm font-medium text-foreground-600">{campaign.tagline}</p>
                            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground-500">
                              <span><span className="font-semibold text-foreground-400">Inicio</span> {formatDate(campaign.starts_at)}</span>
                              <span><span className="font-semibold text-foreground-400">Fin</span> {formatDate(campaign.ends_at)}</span>
                              {isFixed && fixedPlacements.length > 0 && (
                                <>
                                  <span className="text-foreground-300">-</span>
                                  <span>{fixedPlacements.map(placementLabel).join(' + ')}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div className={`grid gap-2 rounded-2xl bg-background-50 p-3 text-center ${isFixedOnly ? 'grid-cols-3' : 'grid-cols-4'}`}>
                            <span><strong className="block text-lg text-foreground-950">{isFixedOnly ? campaign.clicks || 0 : campaign.delivered_posts || 0}</strong><span className="text-xs font-medium text-foreground-400">{isFixedOnly ? 'Clics' : 'Posts'}</span></span>
                            <span><strong className="block text-lg text-foreground-950">{campaign.impressions || 0}</strong><span className="text-xs font-medium text-foreground-400">Imp.</span></span>
                            {!isFixedOnly && (
                              <span><strong className="block text-lg text-foreground-950">{campaign.clicks || 0}</strong><span className="text-xs font-medium text-foreground-400">Clics</span></span>
                            )}
                            <span><strong className="block text-lg text-foreground-950">{ctr}</strong><span className="text-xs font-medium text-foreground-400">CTR</span></span>
                          </div>
                          {canPay && (
                            <button
                              type="button"
                              disabled={busyId === campaign.id}
                              onClick={() => void postAction(campaign.id, 'create-checkout')}
                              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {busyId === campaign.id ? <i className="ri-loader-4-line animate-spin" aria-hidden="true" /> : <i className="ri-bank-card-line" aria-hidden="true" />}
                              Pagar
                            </button>
                          )}
                        </div>

                        <div className="absolute right-4 top-4" onClick={(event) => event.stopPropagation()}>
                          <button
                            type="button"
                            aria-label="Opciones de campaña"
                            onClick={() => setOpenActionsId((current) => current === campaign.id ? '' : campaign.id)}
                            className="flex h-10 w-10 items-center justify-center rounded-full bg-background-50 text-xl text-foreground-500 transition hover:bg-background-100 hover:text-foreground-950"
                          >
                            <i className="ri-more-2-fill" aria-hidden="true" />
                          </button>
                          {openActionsId === campaign.id && (
                            <div className="absolute right-0 top-12 z-40 w-56 rounded-2xl bg-white p-2 shadow-xl ring-1 ring-background-200">
                              <a href={campaign.target_url} target="_blank" rel="noopener noreferrer" onClick={() => setOpenActionsId('')} className={actionButtonClass}>
                                Abrir enlace <i className="ri-external-link-line" />
                              </a>
                              {campaign.contract_accepted_at && (
                                <button type="button" disabled={busyId === campaign.id} onClick={() => { setOpenActionsId(''); void downloadContract(campaign); }} className={actionButtonClass}>
                                  Descargar contrato <i className="ri-file-download-line" />
                                </button>
                              )}
                              {canOpenInvoice(campaign) && (
                                <button type="button" disabled={busyId === campaign.id} onClick={() => { setOpenActionsId(''); void openInvoice(campaign); }} className={actionButtonClass}>
                                  Ver factura <i className="ri-bill-line" />
                                </button>
                              )}
                              <button type="button" onClick={() => { setOpenActionsId(''); startEditing(campaign); }} className={actionButtonClass}>
                                Editar <i className="ri-pencil-line" />
                              </button>
                              {canCancel && (
                                <button type="button" disabled={busyId === campaign.id} onClick={() => confirmAction({ title: 'Cancelar campaña', body: `Se cancelará la campaña de ${campaign.company_name}.`, confirmLabel: 'Cancelar', tone: 'danger', onConfirm: () => postAction(campaign.id, 'cancel-campaign') })} className={actionButtonClass}>
                                  Cancelar <i className="ri-close-line" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="-mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-background-100 px-4 pt-3">
                        <div className="flex min-w-0 flex-wrap gap-2 text-xs font-medium text-foreground-500">
                          {isFixed ? fixedPlacements.map((placement) => (
                            <span key={placement} className="rounded-full bg-background-50 px-2.5 py-1">{placementLabel(placement)}</span>
                          )) : (
                            <>
                              {territories.visible.map((territory) => <span key={territory} className="rounded-full bg-background-50 px-2.5 py-1">{displayTag(territory)}</span>)}
                              {territories.remaining > 0 && <span className="rounded-full bg-background-50 px-2.5 py-1">+{territories.remaining}</span>}
                            </>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSponsoredDrawerCampaign(campaign)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-sm font-medium text-foreground-500 transition hover:bg-background-50 hover:text-foreground-950"
                          >
                            Materias patrocinadas
                            <span className="rounded-full bg-background-100 px-2 py-0.5 text-xs">{sponsoredPosts.length}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedId((current) => current === campaign.id ? '' : campaign.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-sm font-medium text-foreground-500 transition hover:bg-background-50 hover:text-foreground-950"
                          >
                            Detalles
                            <i className={`ri-arrow-down-s-line transition ${isExpanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-4 grid gap-4 rounded-2xl bg-background-50 p-4 text-sm text-foreground-600 md:grid-cols-2">
                          <div>
                            <p className="font-medium text-foreground-950">Segmentación</p>
                            <div className="mt-2 flex flex-wrap gap-2 text-xs font-medium text-foreground-500">
                              {(campaign.categories || []).map((category) => <span key={category} className="rounded-full bg-white px-2.5 py-1 ring-1 ring-background-200">{displayTag(category)}</span>)}
                              {(campaign.territories || []).map((territory) => <span key={territory} className="rounded-full bg-white px-2.5 py-1 ring-1 ring-background-200">{displayTag(territory)}</span>)}
                            </div>
                          </div>
                          <div>
                            <p className="font-medium text-foreground-950">Contratación</p>
                            <dl className="mt-2 space-y-1 text-sm">
                              <div className="flex gap-2"><dt className="w-24 shrink-0 text-foreground-400">Tipo</dt><dd>{productLabel(campaign)}</dd></div>
                              <div className="flex gap-2"><dt className="w-24 shrink-0 text-foreground-400">Importe</dt><dd>{formatCurrency(campaign.price_cents, campaign.currency)}</dd></div>
                              <div className="flex gap-2"><dt className="w-24 shrink-0 text-foreground-400">Contrato</dt><dd>{campaign.contract_accepted_at ? formatDate(campaign.contract_accepted_at) : 'Pendiente'}</dd></div>
                              <div className="flex gap-2"><dt className="w-24 shrink-0 text-foreground-400">Email</dt><dd className="min-w-0 break-all">{campaign.contract_email || campaign.contact_email}</dd></div>
                              <div className="flex gap-2"><dt className="w-24 shrink-0 text-foreground-400">Código</dt><dd className="font-semibold tracking-wide text-foreground-900">{campaignReference(campaign)}</dd></div>
                            </dl>
                            {campaign.contract_accepted_at && (
                              <button
                                type="button"
                                disabled={busyId === campaign.id}
                                onClick={() => void downloadContract(campaign)}
                                className="mt-4 inline-flex h-9 items-center gap-2 rounded-full bg-white px-3 text-sm font-semibold text-foreground-800 ring-1 ring-background-200 transition hover:text-[#087ea4] disabled:opacity-50"
                              >
                                <i className="ri-file-download-line" aria-hidden="true" />
                                Descargar contrato firmado
                              </button>
                            )}
                            {canOpenInvoice(campaign) && (
                              <button
                                type="button"
                                disabled={busyId === campaign.id}
                                onClick={() => void openInvoice(campaign)}
                                className="mt-2 inline-flex h-9 items-center gap-2 rounded-full bg-white px-3 text-sm font-semibold text-foreground-800 ring-1 ring-background-200 transition hover:text-[#087ea4] disabled:opacity-50"
                              >
                                <i className="ri-bill-line" aria-hidden="true" />
                                Ver factura
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : tab === 'company' ? (
              <div className="mt-7 rounded-2xl border border-background-200 bg-white p-6">
                <h2 className="font-heading text-2xl font-bold text-foreground-950">Datos de empresa</h2>
                <p className="mt-2 text-sm text-foreground-500">Últimos datos fiscales registrados en campañas contratadas.</p>
                {latestSponsor ? (
                  <dl className="mt-6 grid gap-4 md:grid-cols-2">
                    {[
                      ['Marca', latestSponsor.company_name],
                      ['Contacto', latestSponsor.contact_name || 'Sin nombre'],
                      ['Email', latestSponsor.contact_email],
                      ['Razón social', String(latestSponsor.sponsor_metadata?.legalName || latestSponsor.company_name)],
                      ['ID number', String(latestSponsor.sponsor_metadata?.taxId || 'No registrado')],
                      ['Dirección', String(latestSponsor.sponsor_metadata?.billingAddress || 'No registrada')],
                    ].map(([label, value]) => (
                      <div key={label} className="border-t border-background-200 pt-4 first:border-t-0 md:first:border-t">
                        <dt className="text-sm font-medium text-foreground-500">{label}</dt>
                        <dd className="mt-1 text-sm font-semibold text-foreground-900">{value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="mt-5 text-sm text-foreground-500">Aún no hay datos de empresa porque no existe ninguna campaña.</p>
                )}
              </div>
            ) : (
              <div className="mt-7 overflow-hidden rounded-2xl border border-background-200 bg-white">
                <div className="border-b border-background-200 p-6">
                  <h2 className="font-heading text-2xl font-bold text-foreground-950">Facturación</h2>
                  <p className="mt-2 text-sm text-foreground-500">Pagos, importes y estado administrativo de tus campañas.</p>
                </div>
                {campaigns.length === 0 ? (
                  <p className="p-6 text-sm text-foreground-500">No hay movimientos todavía.</p>
                ) : (
                  <div className="divide-y divide-background-200">
                    {campaigns.map((campaign) => (
                      <div key={campaign.id} className="grid gap-3 p-5 md:grid-cols-[1fr_auto_auto] md:items-center">
                        <div>
                          <p className="font-semibold text-foreground-950">{campaign.company_name}</p>
                          <p className="mt-1 text-xs text-foreground-400">{formatDate(campaign.starts_at)}</p>
                          <p className="mt-1 text-xs text-foreground-400">
                            Contrato: {campaign.contract_accepted_at ? `aceptado el ${formatDate(campaign.contract_accepted_at)}` : 'pendiente'}
                          </p>
                        </div>
                        <Badge value={campaign.payment_status} labels={PAYMENT_LABELS} />
                        <p className="font-heading text-xl font-bold text-foreground-950">{formatCurrency(campaign.price_cents, campaign.currency)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </main>
      )}
      {sponsoredDrawerCampaign && (
        <div className="fixed inset-0 z-[80] flex justify-end bg-foreground-950/30 backdrop-blur-sm" onClick={() => setSponsoredDrawerCampaign(null)}>
          <aside
            className="h-full w-full max-w-[460px] overflow-auto bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-background-200 bg-white px-5 py-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground-500">Materias patrocinadas</p>
                <h2 className="mt-1 truncate font-heading text-2xl font-bold text-foreground-950">{sponsoredDrawerCampaign.company_name}</h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setSponsoredDrawerCampaign(null)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-background-50 text-xl text-foreground-600 transition hover:bg-background-100 hover:text-foreground-950"
              >
                <i className="ri-close-line" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5">
              {(sponsoredDrawerCampaign.sponsored_posts || []).length === 0 ? (
                <div className="rounded-2xl bg-background-50 p-5 text-sm text-foreground-500">
                  Todavía no hay materias registradas con esta campaña.
                </div>
              ) : (
                <div className="space-y-3">
                  {(sponsoredDrawerCampaign.sponsored_posts || []).map((post) => (
                    <a
                      key={`${post.id}-${post.assignedAt || ''}`}
                      href={`/noticia/${post.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-2xl bg-background-50 p-4 transition hover:bg-background-100"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-heading text-base font-bold leading-snug text-foreground-950">{post.title}</h3>
                        <i className="ri-external-link-line shrink-0 text-foreground-400" aria-hidden="true" />
                      </div>
                      <p className="mt-2 text-sm text-foreground-500">
                        {post.assignedAt ? `Patrocinio aplicado: ${formatDate(post.assignedAt)}` : post.publishedAt ? `Publicada: ${formatDate(post.publishedAt)}` : 'Fecha no registrada'}
                      </p>
                      {post.category && <p className="mt-2 text-xs font-medium text-foreground-400">{displayTag(post.category)}</p>}
                    </a>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
      {toast && (
        <div className={`fixed right-4 top-4 z-[120] flex max-w-[380px] items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-xl ${
          toast.variant === 'error'
            ? 'border-red-200 bg-red-50 text-red-700'
            : toast.variant === 'warning'
              ? 'border-amber-200 bg-amber-50 text-amber-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
        }`}>
          <i className={`${toast.variant === 'error' ? 'ri-error-warning-line' : 'ri-check-line'} text-lg`} aria-hidden="true" />
          <span className="min-w-0 flex-1">{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="text-current/60 transition hover:text-current" aria-label="Cerrar aviso">
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>
      )}
      {confirmDialog && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-foreground-950/45 px-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h2 className="font-heading text-2xl font-bold text-foreground-950">{confirmDialog.title}</h2>
            <p className="mt-3 text-sm leading-6 text-foreground-600">{confirmDialog.body}</p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="inline-flex h-10 items-center justify-center rounded-full bg-background-100 px-4 text-sm font-semibold text-foreground-700 transition hover:bg-background-200"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  void action();
                }}
                className={`inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-semibold text-white transition ${
                  confirmDialog.tone === 'danger' ? 'bg-red-600 hover:bg-red-700' : 'bg-foreground-950 hover:bg-foreground-800'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
      <ReaderAuthModal open={authOpen} initialMode={authMode} onClose={() => setAuthOpen(false)} onAuthenticated={handleAuthenticated} />
      {!embedded && <Footer />}
    </div>
  );
}
