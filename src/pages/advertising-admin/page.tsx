import { useCallback, useEffect, useMemo, useState } from 'react';
import Navbar from '@/components/feature/Navbar';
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
  stripe_payment_intent_id?: string;
  stripe_checkout_session_id?: string;
  contract_accepted_at?: string;
  contract_version?: string;
  contract_hash?: string;
  contract_email?: string;
  metadata?: Record<string, unknown>;
  sponsor_metadata?: Record<string, unknown>;
}

interface CampaignsResponse {
  success?: boolean;
  campaigns?: CampaignRow[];
  error?: string;
}

type ToastState = { text: string; variant: 'success' | 'error' } | null;
type ConfirmState = {
  title: string;
  body: string;
  confirmLabel: string;
  tone?: 'danger' | 'default';
  onConfirm: () => void | Promise<void>;
} | null;

type FilterValue = 'all' | 'pending' | 'active' | 'paused' | 'billing' | 'archived';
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
  pending_review: 'Revisión',
  active: 'Activa',
  paused: 'Pausada',
  expired: 'Finalizada',
  rejected: 'Rechazada',
  archived: 'Archivada',
};

const PAYMENT_LABELS: Record<string, string> = {
  complimentary: 'Cortesía',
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

function isComplimentaryCampaign(campaign: CampaignRow) {
  const value = campaign.metadata?.complimentary;
  return value === true || value === 'true' || value === 1 || value === '1';
}

function campaignAmountLabel(campaign: CampaignRow) {
  return isComplimentaryCampaign(campaign) ? 'Cortesía' : formatCurrency(campaign.price_cents, campaign.currency);
}

function campaignReference(campaign: CampaignRow) {
  return campaign.public_reference || `AD-${campaign.id.replace(/[^a-f0-9]/gi, '').slice(0, 8).toUpperCase()}`;
}

function canOpenInvoice(campaign: CampaignRow) {
  return Boolean(campaign.invoice_available);
}

function selectedProductTypes(campaign: CampaignRow) {
  const metadata = campaign.metadata || {};
  const raw = campaign.metadata?.productTypes;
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

function badgeTone(value: string) {
  if (value === 'active' || value === 'paid' || value === 'manual' || value === 'complimentary') return 'bg-emerald-50 text-emerald-700 ring-emerald-100';
  if (value === 'rejected' || value === 'archived' || value === 'refunded' || value === 'partially_refunded' || value === 'canceled') return 'bg-red-50 text-red-700 ring-red-100';
  if (value === 'paused' || value === 'pending_payment' || value === 'pending') return 'bg-amber-50 text-amber-700 ring-amber-100';
  return 'bg-background-100 text-foreground-600 ring-background-200';
}

function Badge({ value, labels = STATUS_LABELS }: { value: string; labels?: Record<string, string> }) {
  return (
    <span className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold ring-1 ${badgeTone(value)}`}>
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
  if (isComplimentaryCampaign(campaign)) return { value: 'complimentary', labels: PAYMENT_LABELS };
  if (['pending', 'failed', 'refunded', 'partially_refunded', 'canceled'].includes(campaign.payment_status)) {
    return { value: campaign.payment_status, labels: PAYMENT_LABELS };
  }
  return { value: campaign.status, labels: STATUS_LABELS };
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

function cleanAdvertisingError(value: unknown) {
  const message = value instanceof Error ? value.message : String(value || '');
  if (/failed to fetch|networkerror|load failed|fetch failed/i.test(message)) {
    return 'No se pudo conectar con el servidor. Inténtalo de nuevo en unos segundos.';
  }
  if (/\badmin\b|administrador/i.test(message)) return 'No se pudieron cargar las campañas.';
  return message || 'No se pudieron cargar campañas.';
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

export default function AdvertisingAdminPage({ embedded = false }: { embedded?: boolean }) {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastState>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmState>(null);
  const [savingId, setSavingId] = useState('');
  const [filter, setFilter] = useState<FilterValue>('all');
  const [expandedId, setExpandedId] = useState('');
  const [openActionsId, setOpenActionsId] = useState('');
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
    title: 'Publicidad',
    description: 'Gestión de campañas publicitarias de AS Noticias.',
    canonicalUrl: 'https://asnoticias.es/conta/publicidad',
    noIndex: true,
  });

  const summary = useMemo(() => campaigns.reduce(
    (acc, campaign) => ({
      pending: acc.pending + (['pending_payment', 'pending_review'].includes(campaign.status) ? 1 : 0),
      active: acc.active + (campaign.status === 'active' ? 1 : 0),
      paused: acc.paused + (campaign.status === 'paused' ? 1 : 0),
      billing: acc.billing + (['pending', 'failed'].includes(campaign.payment_status) ? 1 : 0),
      revenue: acc.revenue + (!isComplimentaryCampaign(campaign) && ['paid', 'manual'].includes(campaign.payment_status) ? Number(campaign.price_cents || 0) : 0),
    }),
    { pending: 0, active: 0, paused: 0, billing: 0, revenue: 0 },
  ), [campaigns]);

  const filteredCampaigns = useMemo(() => campaigns.filter((campaign) => {
    if (filter === 'all') return true;
    if (filter === 'pending') return ['pending_payment', 'pending_review'].includes(campaign.status);
    if (filter === 'billing') return ['pending', 'failed'].includes(campaign.payment_status);
    if (filter === 'archived') return ['archived', 'rejected', 'expired'].includes(campaign.status) || ['refunded', 'canceled'].includes(campaign.payment_status);
    return campaign.status === filter;
  }), [campaigns, filter]);

  const showToast = useCallback((text: string, variant: 'success' | 'error' = 'success') => {
    setToast({ text, variant });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => setToast(null), toast.variant === 'error' ? 5600 : 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Inicia sesión como admin para ver campañas.');
      const response = await fetch('/api/advertising-campaigns?admin=1', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await response.json().catch(() => null) as CampaignsResponse | null;
      if (!response.ok || payload?.success === false) throw new Error(cleanAdvertisingError(payload?.error || 'No se pudieron cargar campañas.'));
      setCampaigns(payload?.campaigns || []);
    } catch (error) {
      showToast(cleanAdvertisingError(error), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadCampaigns();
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

  const postAction = async (body: Record<string, unknown>, campaignId?: string) => {
    setSavingId(campaignId || String(body.campaignId || 'global'));
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sesión expirada.');
      const response = await fetch('/api/advertising-campaigns', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => null) as { success?: boolean; error?: string; checkoutUrl?: string } | null;
      if (!response.ok || payload?.success === false) throw new Error(cleanAdvertisingError(payload?.error || 'No se pudo actualizar la campaña.'));
      if (payload?.checkoutUrl) {
        window.location.assign(payload.checkoutUrl);
        return;
      }
      if (body.action === 'create-checkout') {
        throw new Error('No se pudo abrir el pago en Stripe.');
      }
      setEditing(null);
      await loadCampaigns();
      showToast('Cambios guardados.');
    } catch (error) {
      showToast(cleanAdvertisingError(error), 'error');
    } finally {
      setSavingId('');
    }
  };

  const confirmAction = (nextDialog: NonNullable<ConfirmState>) => {
    setOpenActionsId('');
    setConfirmDialog(nextDialog);
  };

  const updateStatus = (campaign: CampaignRow, status: string, label: string, tone: 'danger' | 'default' = 'default') => {
    confirmAction({
      title: `${label} campaña`,
      body: `Se aplicará este cambio a ${campaign.company_name}.`,
      confirmLabel: label,
      tone,
      onConfirm: () => postAction({ action: 'update-status', campaignId: campaign.id, status }, campaign.id),
    });
  };

  const downloadContract = async (campaign: CampaignRow) => {
    if (!campaign.contract_accepted_at) return;
    setSavingId(campaign.id);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sesión expirada.');
      const response = await fetch(`/api/advertising-contract?campaignId=${encodeURIComponent(campaign.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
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
      setSavingId('');
    }
  };

  const openInvoice = async (campaign: CampaignRow) => {
    if (!canOpenInvoice(campaign)) return;
    setSavingId(campaign.id);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sesión expirada.');
      const response = await fetch(`/api/advertising-invoice?campaignId=${encodeURIComponent(campaign.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await response.json().catch(() => null) as { success?: boolean; invoiceUrl?: string; error?: string } | null;
      if (!response.ok || payload?.success === false || !payload?.invoiceUrl) throw new Error(payload?.error || 'Factura no disponible.');
      window.open(payload.invoiceUrl, '_blank', 'noopener,noreferrer');
    } catch (error) {
      showToast(cleanAdvertisingError(error), 'error');
    } finally {
      setSavingId('');
    }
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
    if (!editing) return;
    confirmAction({
      title: 'Guardar cambios',
      body: `Se actualizarán los datos comerciales de ${editing.company_name}.`,
      confirmLabel: 'Guardar',
      onConfirm: () => postAction({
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
      }, editing.id),
    });
  };

  const deleteCampaign = (campaign: CampaignRow) => {
    confirmAction({
      title: 'Borrar campaña',
      body: `Se eliminará definitivamente la campaña de ${campaign.company_name}.`,
      confirmLabel: 'Borrar',
      tone: 'danger',
      onConfirm: () => postAction({ action: 'delete-campaign', campaignId: campaign.id, confirmDelete: true }, campaign.id),
    });
  };

  const refundCampaign = (campaign: CampaignRow) => {
    confirmAction({
      title: 'Estornar pago',
      body: `Se intentará estornar solo el periodo no utilizado de ${campaign.company_name}. Si la campaña aún no empezó, será el importe completo; si ya terminó, no habrá estorno automático.`,
      confirmLabel: 'Estornar',
      tone: 'danger',
      onConfirm: () => postAction({ action: 'refund-campaign', campaignId: campaign.id }, campaign.id),
    });
  };

  const editingProductTypes = editing ? selectedProductTypes(editing) : [];
  const editingPlacements = editing ? premiumPlacements(editing) : [];
  const editingHasContextual = editingProductTypes.includes('contextual');
  const editingHasFixed = editingProductTypes.includes('fixed');

  return (
    <div className={embedded ? 'h-full min-h-0 bg-background-50' : 'min-h-screen bg-background-50'}>
      {!embedded && <header><Navbar /></header>}
      <main className={embedded ? 'h-full min-h-0 overflow-auto px-4 py-5 md:px-6' : 'px-4 pb-16 pt-28 md:px-6'}>
        <section className="mx-auto max-w-[1180px]">
          <div className="inline-flex max-w-full flex-wrap gap-1 rounded-full bg-white p-1 ring-1 ring-background-200">
            {[
              ['all', 'Todas'],
              ['pending', 'Demandas'],
              ['active', 'Activas'],
              ['paused', 'Pausadas'],
              ['billing', 'Cobros'],
              ['archived', 'Cerradas'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value as FilterValue)}
                className={`h-9 rounded-full px-4 text-sm font-medium transition ${filter === value ? 'bg-foreground-950 text-white shadow-sm' : 'text-foreground-500 hover:bg-background-50 hover:text-foreground-950'}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mt-6 overflow-x-auto pb-px">
            <div className="min-w-[720px] overflow-hidden rounded-2xl border border-background-200 bg-white shadow-[0_1px_0_rgba(15,23,42,0.02)]">
              <div className="grid grid-cols-5 divide-x divide-background-100">
                {[
                  ['Pendientes', summary.pending],
                  ['Activas', summary.active],
                  ['Pausadas', summary.paused],
                  ['Cobros', summary.billing],
                  ['Ingresos', formatCurrency(summary.revenue)],
                ].map(([label, value]) => (
                  <div key={label} className="px-5 py-4">
                    <p className="text-sm font-medium text-foreground-500">{label}</p>
                    <p className="mt-1 font-heading text-2xl font-bold text-foreground-950">{value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {editing && (
            <section className="mt-7 rounded-2xl border border-background-200 bg-white p-5 shadow-sm">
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
                <button type="button" disabled={savingId === editing.id} onClick={() => void submitEdit()} className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#087ea4] px-4 text-sm font-bold text-white transition hover:bg-[#066b8d] disabled:opacity-50">
                  {savingId === editing.id && <i className="ri-loader-4-line animate-spin" />}
                  Guardar cambios
                </button>
              </div>
            </section>
          )}

          <div className="mt-7">
            {loading ? (
              <div className="flex min-h-[260px] items-center justify-center gap-3 rounded-2xl bg-white text-sm font-medium text-foreground-500 ring-1 ring-background-200">
                <i className="ri-loader-4-line animate-spin text-[#087ea4]" />
                Cargando campañas...
              </div>
            ) : filteredCampaigns.length === 0 ? (
              <div className="rounded-2xl bg-white p-8 text-center ring-1 ring-background-200">
                <p className="font-heading text-2xl font-bold text-foreground-950">Sin campañas en este filtro</p>
                <p className="mt-2 text-sm text-foreground-500">Cambia el filtro o actualiza el panel.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredCampaigns.map((campaign) => {
                  const ctr = campaign.impressions > 0 ? `${((campaign.clicks / campaign.impressions) * 100).toFixed(1)}%` : '0%';
                  const canPay = ['pending', 'failed', 'canceled'].includes(campaign.payment_status);
                  const canRefund = campaign.payment_status === 'paid' && Boolean(campaign.stripe_payment_intent_id);
                  const productValues = selectedProductTypes(campaign);
                  const isFixed = productValues.includes('fixed');
                  const isFixedOnly = isFixed && !productValues.includes('contextual');
                  const fixedPlacements = premiumPlacements(campaign);
                  const territories = compactItems(campaign.territories || []);
                  const isExpanded = expandedId === campaign.id;
                  const actionButtonClass = 'flex h-9 w-full items-center justify-between rounded-xl px-3 text-sm font-medium text-foreground-700 transition hover:bg-background-50 hover:text-foreground-950 disabled:opacity-40';
                  const status = consolidatedStatus(campaign);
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
                              disabled={savingId === campaign.id}
                              onClick={() => void postAction({ action: 'create-checkout', campaignId: campaign.id }, campaign.id)}
                              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {savingId === campaign.id ? <i className="ri-loader-4-line animate-spin" aria-hidden="true" /> : <i className="ri-bank-card-line" aria-hidden="true" />}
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
                              <div className="my-1 h-px bg-background-100" />
                              <button type="button" disabled={savingId === campaign.id} onClick={() => updateStatus(campaign, 'active', 'Activar')} className={actionButtonClass}>Activar <i className="ri-check-line text-emerald-600" /></button>
                              <button type="button" disabled={savingId === campaign.id} onClick={() => updateStatus(campaign, 'paused', 'Pausar')} className={actionButtonClass}>Pausar <i className="ri-pause-line text-amber-600" /></button>
                              <button type="button" onClick={() => { setOpenActionsId(''); startEditing(campaign); }} className={actionButtonClass}>Editar <i className="ri-pencil-line" /></button>
                              <button type="button" disabled={savingId === campaign.id} onClick={() => confirmAction({ title: 'Cancelar campaña', body: `Se cancelará la campaña de ${campaign.company_name}.`, confirmLabel: 'Cancelar', tone: 'danger', onConfirm: () => postAction({ action: 'cancel-campaign', campaignId: campaign.id }, campaign.id) })} className={actionButtonClass}>Cancelar <i className="ri-close-line" /></button>
                              <button type="button" disabled={savingId === campaign.id || !canRefund} onClick={() => refundCampaign(campaign)} className={actionButtonClass}>Estornar <i className="ri-refund-2-line" /></button>
                              <div className="my-1 h-px bg-background-100" />
                              <button type="button" disabled={savingId === campaign.id} onClick={() => updateStatus(campaign, 'rejected', 'Rechazar', 'danger')} className={`${actionButtonClass} text-red-600 hover:text-red-700`}>Rechazar <i className="ri-forbid-2-line" /></button>
                              <button type="button" disabled={savingId === campaign.id} onClick={() => deleteCampaign(campaign)} className={`${actionButtonClass} text-red-600 hover:text-red-700`}>Borrar <i className="ri-delete-bin-line" /></button>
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
                              {territories.remaining > 0 && (
                                <span className="rounded-full bg-background-50 px-2.5 py-1">+{territories.remaining}</span>
                              )}
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setExpandedId((current) => current === campaign.id ? '' : campaign.id)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-sm font-medium text-foreground-500 transition hover:bg-background-50 hover:text-foreground-950"
                        >
                          Detalles
                          <i className={`ri-arrow-down-s-line transition ${isExpanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                        </button>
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
                              <div className="flex gap-2"><dt className="w-28 shrink-0 text-foreground-400">Tipo</dt><dd>{productLabel(campaign)}</dd></div>
                              <div className="flex gap-2"><dt className="w-28 shrink-0 text-foreground-400">Importe</dt><dd>{campaignAmountLabel(campaign)}</dd></div>
                              <div className="flex gap-2"><dt className="w-28 shrink-0 text-foreground-400">Contrato</dt><dd>{campaign.contract_accepted_at ? formatDate(campaign.contract_accepted_at) : 'Pendiente'}</dd></div>
                              <div className="flex gap-2"><dt className="w-28 shrink-0 text-foreground-400">Email</dt><dd className="min-w-0 break-all">{campaign.contract_email || campaign.contact_email}</dd></div>
                              <div className="flex gap-2"><dt className="w-28 shrink-0 text-foreground-400">Código</dt><dd className="font-semibold tracking-wide text-foreground-900">{campaignReference(campaign)}</dd></div>
                            </dl>
                            <div className="mt-4 flex flex-wrap gap-2">
                              {campaign.contract_accepted_at && (
                                <button
                                  type="button"
                                  disabled={savingId === campaign.id}
                                  onClick={() => void downloadContract(campaign)}
                                  className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-3 text-sm font-semibold text-foreground-800 ring-1 ring-background-200 transition hover:text-[#087ea4] disabled:opacity-50"
                                >
                                  <i className="ri-file-download-line" aria-hidden="true" />
                                  Contrato PDF
                                </button>
                              )}
                              {canOpenInvoice(campaign) && (
                                <button
                                  type="button"
                                  disabled={savingId === campaign.id}
                                  onClick={() => void openInvoice(campaign)}
                                  className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-3 text-sm font-semibold text-foreground-800 ring-1 ring-background-200 transition hover:text-[#087ea4] disabled:opacity-50"
                                >
                                  <i className="ri-bill-line" aria-hidden="true" />
                                  Factura
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </main>
      {toast && (
        <div className={`fixed right-4 top-4 z-[120] flex max-w-[380px] items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-xl ${
          toast.variant === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'
        }`}>
          <i className={toast.variant === 'error' ? 'ri-error-warning-line text-lg' : 'ri-check-line text-lg'} aria-hidden="true" />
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
      {!embedded && <Footer />}
    </div>
  );
}
