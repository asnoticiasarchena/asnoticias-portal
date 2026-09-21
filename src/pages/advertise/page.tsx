import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { Session, User } from '@supabase/supabase-js';
import Navbar from '@/components/feature/Navbar';
import ReaderAuthModal from '@/components/feature/ReaderAuthModal';
import Footer from '@/pages/home/components/Footer';
import { useSEO } from '@/hooks/useSEO';
import { supabase } from '@/lib/supabase';
import { countries, getPhoneMinDigits, maskPhone, onlyDigits, phonePlaceholder, type CountryOption } from '@/lib/phoneCountries';

interface CatalogCategory {
  slug: string;
  label: string;
}

interface CatalogResponse {
  success?: boolean;
  categories?: CatalogCategory[];
  territories?: string[];
  audienceBenchmarks?: AudienceBenchmarks;
  currency?: string;
}

type SubmitState = 'idle' | 'sending' | 'sent' | 'error';
type AuthMode = 'login' | 'signup';
type BuyerType = 'company' | 'individual';
type AdvertisingProductType = 'contextual' | 'fixed';
type PremiumPlacement = 'home' | 'article';
type PreviewMode =
  | 'article'
  | 'instagram'
  | 'facebook'
  | 'tiktok_video'
  | 'youtube_video'
  | 'whatsapp_channel'
  | 'x_twitter'
  | 'linkedin'
  | 'threads'
  | 'home'
  | 'reading';
type PreviewDevice = 'desktop' | 'mobile';
type PreviewGroup = 'portal' | 'social' | 'fixed';
type PreviewFormat = 'desktop' | 'mobile' | '1:1' | '4:5' | '16:9' | '9:16';

interface PreviewOption {
  value: PreviewMode;
  label: string;
  icon: string;
  group: PreviewGroup;
  format: PreviewFormat;
}

interface SocialCreativeVariant {
  label: string;
  format: PreviewFormat;
  icon?: string;
}

interface AudienceBenchmark {
  key: string;
  label?: string;
  posts?: number;
  views?: number;
}

interface AudienceBenchmarks {
  windowDays: number;
  totalPosts: number;
  totalViews: number;
  categories: AudienceBenchmark[];
  territories: AudienceBenchmark[];
}

const ARTALY_TARGET = 'https://api.whatsapp.com/send/?phone=34656985900&text=Hola%2C+vengo+del+portal+AS+Noticias.+Me+pongo+en+contacto+en+respuesta+al+anuncio+de+Artaly+Energy.+Me+gustar%C3%ADa+que+revisaran+mis+facturas+de+suministros+para+saber+si+puedo+ahorrar.+%C2%BFPodr%C3%ADan+darme+m%C3%A1s+informaci%C3%B3n%3F&type=phone_number&app_absent=0';
const CONTRACT_VERSION = 'Condiciones publicitarias AS Noticias - septiembre 2026';
const AS_REEL_LOGO = '/brand/video-template/as-logo-white-blue.png';
const AS_PROFILE_AVATAR = '/brand/asnoticias-profile-blue.jpg';
const TARGET_URL_DEFAULT = 'https://';
const BRAND_VISIBLE_MAX_LENGTH = 24;
const SPONSOR_PHRASE_MAX_LENGTH = 36;
const PREVIEW_ARTICLE = {
  title: 'Archena refuerza la vida local con una nueva agenda de comercio, cultura y barrio',
  summary: 'La actividad reúne propuestas de proximidad, espacios abiertos y participación vecinal en el centro del municipio.',
  category: 'Cultura',
  territory: 'Archena',
  coverUrl: '/advertising/preview-cover.webp',
  urlLabel: 'asnoticias.es',
};

const steps = [
  { id: 0, label: 'Identidad' },
  { id: 1, label: 'Contacto' },
  { id: 2, label: 'Dirección' },
  { id: 3, label: 'Campaña' },
  { id: 4, label: 'Creatividad' },
  { id: 5, label: 'Contrato' },
];

const defaultCountry = countries.find((item) => item.iso === 'ES') || countries[0];
const DAY_MS = 24 * 60 * 60 * 1000;
const categoryLabelByKey: Record<string, string> = {
  noticias: 'Noticias',
  cultura: 'Cultura',
  musica: 'Música',
  deporte: 'Deporte',
  salud: 'Salud',
  educacion: 'Educación',
  tecnologia: 'Tecnología',
  comercio: 'Comercio',
  curiosidad: 'Curiosidad',
  curiosidade: 'Curiosidad',
  juegos: 'Juegos',
  agro: 'Agro',
  economia: 'Economía',
  empresas: 'Empresas',
  entretenimiento: 'Entretenimiento',
};
const fallbackAdvertisingCategories: CatalogCategory[] = [
  { slug: 'noticias', label: 'Noticias' },
  { slug: 'cultura', label: 'Cultura' },
  { slug: 'musica', label: 'Música' },
  { slug: 'deporte', label: 'Deporte' },
  { slug: 'salud', label: 'Salud' },
  { slug: 'educacion', label: 'Educación' },
  { slug: 'tecnologia', label: 'Tecnología' },
  { slug: 'comercio', label: 'Comercio' },
  { slug: 'curiosidade', label: 'Curiosidad' },
  { slug: 'juegos', label: 'Juegos' },
  { slug: 'agro', label: 'Agro' },
  { slug: 'economia', label: 'Economía' },
  { slug: 'empresas', label: 'Empresas' },
  { slug: 'entretenimiento', label: 'Entretenimiento' },
];
const fallbackAdvertisingTerritories = [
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
  'Valle del Segura',
  'Valle de Ricote',
];
const premiumPlacementOptions: Array<{ value: PremiumPlacement; label: string; description: string; priceCents: number }> = [
  { value: 'home', label: 'Home', description: 'El espacio visual fijo de la portada.', priceCents: 14900 },
  { value: 'article', label: 'Lectura', description: 'El espacio fijo de la página de noticia.', priceCents: 12900 },
];
const dniLetters = 'TRWAGMYFPDXBNJZSQVHLCKE';
const cifControlLetters = 'JABCDEFGHI';
const spanishProvinceByPostalPrefix: Record<string, string> = {
  '01': 'Álava',
  '02': 'Albacete',
  '03': 'Alicante',
  '04': 'Almería',
  '05': 'Ávila',
  '06': 'Badajoz',
  '07': 'Illes Balears',
  '08': 'Barcelona',
  '09': 'Burgos',
  '10': 'Cáceres',
  '11': 'Cádiz',
  '12': 'Castellón',
  '13': 'Ciudad Real',
  '14': 'Córdoba',
  '15': 'A Coruña',
  '16': 'Cuenca',
  '17': 'Girona',
  '18': 'Granada',
  '19': 'Guadalajara',
  '20': 'Gipuzkoa',
  '21': 'Huelva',
  '22': 'Huesca',
  '23': 'Jaén',
  '24': 'León',
  '25': 'Lleida',
  '26': 'La Rioja',
  '27': 'Lugo',
  '28': 'Madrid',
  '29': 'Málaga',
  '30': 'Murcia',
  '31': 'Navarra',
  '32': 'Ourense',
  '33': 'Asturias',
  '34': 'Palencia',
  '35': 'Las Palmas',
  '36': 'Pontevedra',
  '37': 'Salamanca',
  '38': 'Santa Cruz de Tenerife',
  '39': 'Cantabria',
  '40': 'Segovia',
  '41': 'Sevilla',
  '42': 'Soria',
  '43': 'Tarragona',
  '44': 'Teruel',
  '45': 'Toledo',
  '46': 'Valencia',
  '47': 'Valladolid',
  '48': 'Bizkaia',
  '49': 'Zamora',
  '50': 'Zaragoza',
  '51': 'Ceuta',
  '52': 'Melilla',
};
const spanishProvinceOptions = Array.from(new Set(Object.values(spanishProvinceByPostalPrefix))).sort((a, b) => a.localeCompare(b, 'es'));

const contractSections = [
  ['1. Partes', 'Este contrato se celebra entre el anunciante identificado en el formulario de contratación y Formi, operador comercial responsable de la gestión publicitaria de AS Noticias desde Brasil, con canal de contacto support@asnoticias.es. Los datos fiscales completos del prestador se reflejarán en la factura o documentación comercial aplicable.'],
  ['2. Objeto', 'El objeto es la contratación de publicidad en AS Noticias, ya sea mediante cota publicitaria contextual o mediante reserva de espacios visuales fijos como Home, página de lectura u otros formatos disponibles. La marca del anunciante podrá aparecer en espacios web, piezas sociales, formatos verticales, newsletters, canales de mensajería o soportes equivalentes cuando exista compatibilidad editorial, técnica y comercial.'],
  ['3. Naturaleza del servicio', 'La contratación puede consistir en una reserva contextual gestionada por reglas editoriales o en un espacio visual fijo sujeto a disponibilidad, revisión, duración y condiciones de entrega. Salvo pacto escrito específico, no garantiza aparición junto a una noticia concreta ni volumen mínimo de impresiones, clics o conversiones.'],
  ['4. Segmentación', 'La segmentación por categoría, territorio o duración define preferencias de entrega. AS Noticias podrá adaptar la entrega cuando una noticia resulte sensible, inadecuada, insuficiente, duplicada, fuera de cobertura, con riesgo reputacional o incompatible con el anunciante.'],
  ['5. Revisión editorial', 'AS Noticias conserva plena independencia editorial y podrá aceptar, rechazar, pausar, retirar, recolocar o limitar una campaña antes o después del pago cuando considere que existe riesgo legal, reputacional, de confusión informativa, de conflicto de intereses o de asociación inadecuada.'],
  ['6. Contenidos excluidos', 'Quedan excluidas de inserción automática las noticias sobre fallecimientos, accidentes, delitos, violencia, sucesos graves, alertas meteorológicas severas, política especialmente conflictiva, investigaciones, denuncias, conflictos sociales o cualquier pieza cuya naturaleza pueda hacer improcedente un patrocinio.'],
  ['7. Materiales del anunciante', 'El anunciante declara que dispone de derechos suficientes sobre logo, marca, textos, enlaces, imágenes, vídeos, nombres comerciales, claims, dominios y cualquier material enviado. También garantiza que dichos materiales no infringen derechos de terceros, normativa de consumo, publicidad, privacidad ni propiedad intelectual.'],
  ['8. Veracidad', 'El anunciante responde de la veracidad de su identidad, datos fiscales, actividad, producto, servicio, promociones, precios, afirmaciones publicitarias y enlaces de destino. AS Noticias podrá solicitar documentación adicional antes de activar, mantener o renovar una campaña.'],
  ['9. Diseño y adaptación', 'AS Noticias podrá adaptar formato, tamaño, recorte, contraste, composición, frase, llamada a la acción o ubicación para mantener coherencia visual con el portal y redes sociales, sin alterar sustancialmente la identidad de marca ni el mensaje aprobado.'],
  ['10. Pago', 'El pago se procesa mediante Stripe u otro proveedor habilitado. La activación puede quedar condicionada a pago confirmado, ausencia de revisión pendiente y disponibilidad técnica. Los importes se expresan en euros salvo indicación distinta y podrán estar sujetos a impuestos según corresponda.'],
  ['11. Facturación', 'El anunciante autoriza el uso de los datos suministrados para emitir factura, justificante o documento comercial. Si los datos fiscales son incompletos o incorrectos, el anunciante deberá corregirlos antes de reclamar una rectificación documental.'],
  ['12. Duración', 'La duración contratada se computa desde la activación efectiva o desde la fecha registrada en la campaña, según configuración operativa. En espacios fijos, la activación queda sujeta a disponibilidad real del inventario. Pausas imputables a revisión editorial, incidencias legales o incumplimientos del anunciante no generan automáticamente ampliación del periodo.'],
  ['13. Entrega mínima y métricas', 'La cota contextual incluye la entrega mínima de publicaciones con marca indicada en el resumen aceptado. AS Noticias podrá superar esa cifra cuando exista inventario editorial compatible. Si por falta de noticias aptas, revisión editorial o causa técnica no se alcanza la entrega mínima dentro del periodo, AS Noticias podrá extender la campaña o compensar inserciones equivalentes. Las métricas de impresiones, clics, apariciones, entregas sociales o renders tienen carácter informativo y pueden estar sujetas a bloqueadores, cachés, limitaciones de plataformas, errores de terceros o variaciones técnicas.'],
  ['14. Redes sociales y terceros', 'Cuando la campaña se adapte a redes sociales o servicios externos, su publicación depende de políticas, APIs, tiempos de procesamiento y disponibilidad de terceros. AS Noticias no responde por rechazos, demoras o cambios realizados por plataformas externas.'],
  ['15. Reembolsos y estornos', 'Las devoluciones se revisarán caso por caso. Cuando proceda un estorno de una campaña pagada, el importe será proporcional al periodo no utilizado desde el momento efectivo de cancelación o archivo. La parte ya transcurrida, publicada, reservada, mostrada, gestionada o técnicamente ejecutada se considera consumida y no se estorna. Si la campaña no ha comenzado ni se ha ejecutado ninguna prestación, podrá estornarse el importe completo. Si el periodo contratado ya finalizó, no habrá estorno automático. No procederá devolución automática por cambios razonables de formato, pausas justificadas, rechazo por incumplimiento del anunciante, falta de documentación, enlaces inseguros, materiales ilícitos o causas atribuibles a plataformas externas.'],
  ['16. Cancelación', 'El anunciante puede solicitar cancelación desde su panel o por contacto autorizado. La cancelación detiene o archiva la campaña según su estado operativo, pero no implica por sí sola devolución total. Si la campaña ya fue activada, AS Noticias calculará la parte consumida y, si corresponde, solo podrá devolver la parte proporcional no utilizada, descontando importes ya devengados, costes técnicos, comisiones de pago, reservas de inventario y trabajo realizado cuando sean aplicables.'],
  ['17. Responsabilidad', 'AS Noticias y Formi no serán responsables de lucro cesante, pérdida de oportunidades, daños indirectos, reputacionales, interrupciones de terceros, fallos de conectividad, errores de proveedores, decisiones de plataformas externas o expectativas comerciales no garantizadas expresamente.'],
  ['18. Protección de datos', 'Los datos personales y fiscales se tratarán para gestionar cuenta, contrato, pago, facturación, soporte, auditoría, seguridad y cumplimiento legal. El anunciante puede ejercer derechos de acceso, rectificación o supresión cuando proceda escribiendo a support@asnoticias.es.'],
  ['19. Registro de aceptación', 'Al aceptar, el sistema puede registrar fecha, hora, zona horaria, versión contractual, identificador de usuario, email, IP, user agent, hash del contrato, campaña, importe, segmentación y evidencias técnicas de aceptación para fines probatorios y de auditoría.'],
  ['20. Comunicaciones', 'El anunciante acepta recibir comunicaciones transaccionales sobre contratación, revisión, pago, aprobación, rechazo, incidencias, factura, copia contractual y estado de campaña. Estas comunicaciones no equivalen a suscripción editorial o promocional.'],
  ['21. Ley aplicable y jurisdicción', 'La relación se interpretará conforme a las condiciones aceptadas, la normativa aplicable a la prestación digital y los mecanismos de resolución que correspondan según domicilio, consumo, contratación mercantil y país del prestador. Cualquier conflicto deberá intentarse resolver primero por vía amistosa.'],
  ['22. Integridad del acuerdo', 'Este contrato, el resumen aceptado, la factura, la campaña creada, los registros técnicos y las comunicaciones transaccionales conforman el acuerdo íntegro, salvo pacto posterior escrito y verificable entre las partes.'],
];

function contractTextSnapshot() {
  return contractSections.map(([title, body]) => `${title}\n${body}`).join('\n\n');
}

function dateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateInput(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
}

function addDays(value: string, days: number) {
  const date = parseDateInput(value) || new Date();
  date.setDate(date.getDate() + days);
  return dateInputValue(date);
}

function campaignDays(startDate: string, endDate: string) {
  const start = parseDateInput(startDate);
  const end = parseDateInput(endDate);
  if (!start || !end) return 0;
  return Math.ceil((end.getTime() - start.getTime()) / DAY_MS);
}

function durationDiscountPct(days: number) {
  if (days >= 365) return 25;
  if (days >= 180) return 15;
  if (days >= 90) return 8;
  return 0;
}

function durationMultiplier(days: number) {
  const periodFactor = Math.max(7 / 30, days / 30);
  return periodFactor * (1 - durationDiscountPct(days) / 100);
}

function priceCents(
  categories: string[],
  territories: string[],
  days: number,
  productTypes: AdvertisingProductType[],
  premiumPlacements: PremiumPlacement[],
) {
  let monthlyTotal = 0;
  if (productTypes.includes('fixed')) {
    const selected = premiumPlacementOptions.filter((item) => premiumPlacements.includes(item.value));
    const base = selected.reduce((total, item) => total + item.priceCents, 0);
    const comboDiscount = premiumPlacements.length > 1 ? 3900 : 0;
    monthlyTotal += Math.max(9900, base - comboDiscount);
  }
  if (productTypes.includes('contextual')) {
    const categoryUnits = Math.max(1, categories.length);
    const territoryUnits = Math.max(1, territories.length);
    const base = 8900;
    const categoryExtra = Math.max(0, categoryUnits - 1) * 3200;
    const territoryExtra = Math.max(0, territoryUnits - 1) * 3900;
    const comboPremium = categoryUnits > 0 && territoryUnits > 0 ? 2100 : 0;
    monthlyTotal += base + categoryExtra + territoryExtra + comboPremium;
  }
  return Math.round(monthlyTotal * durationMultiplier(days));
}

function productSelectionLabel(productTypes: AdvertisingProductType[]) {
  const labels = [];
  if (productTypes.includes('contextual')) labels.push('Contextual');
  if (productTypes.includes('fixed')) labels.push('Espacio fijo');
  return labels.join(' + ') || 'Sin seleccionar';
}

function guaranteedBrandedPosts(days: number, hasContextualProduct: boolean) {
  if (!hasContextualProduct) return 0;
  return Math.max(10, Math.floor(days / 7) * 10);
}

function formatInteger(value: number) {
  return new Intl.NumberFormat('es-ES').format(Math.max(0, Math.round(value)));
}

function estimateAudienceReach(
  benchmarks: AudienceBenchmarks | null,
  categories: string[],
  territories: string[],
  days: number,
) {
  if (!benchmarks?.totalViews) return 0;
  const windowDays = Math.max(1, benchmarks.windowDays || 30);
  const categoryMap = new Map(benchmarks.categories.map((item) => [item.key, Number(item.views || 0)]));
  const territoryMap = new Map(benchmarks.territories.map((item) => [item.key, Number(item.views || 0)]));
  const categoryViews = categories.reduce((total, key) => total + (categoryMap.get(key) || 0), 0);
  const territoryViews = territories.reduce((total, key) => total + (territoryMap.get(key) || 0), 0);
  let baseViews = Number(benchmarks.totalViews || 0);

  if (categoryViews > 0 && territoryViews > 0) {
    baseViews = Math.round((categoryViews + territoryViews) / 2);
  } else if (categoryViews > 0) {
    baseViews = categoryViews;
  } else if (territoryViews > 0) {
    baseViews = territoryViews;
  }

  return Math.round(baseViews * (days / windowDays));
}

function formatCurrency(cents: number) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

function formatShortDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'sin fecha';
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short' }).format(date);
}

function formatPickerDate(value: string) {
  const date = parseDateInput(value);
  if (!date) return 'Seleccionar fecha';
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

function monthLabel(date: Date) {
  return new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(date);
}

function isBeforeDate(value: string, min?: string) {
  const date = parseDateInput(value)?.getTime();
  const minDate = min ? parseDateInput(min)?.getTime() : null;
  return Boolean(date && minDate && date < minDate);
}

function isAfterDate(value: string, max?: string) {
  const date = parseDateInput(value)?.getTime();
  const maxDate = max ? parseDateInput(max)?.getTime() : null;
  return Boolean(date && maxDate && date > maxDate);
}

function CalendarDateField({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const initialDate = parseDateInput(value) || parseDateInput(min || '') || new Date();
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => new Date(initialDate.getFullYear(), initialDate.getMonth(), 1));

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    const nextDate = parseDateInput(value);
    if (nextDate) setVisibleMonth(new Date(nextDate.getFullYear(), nextDate.getMonth(), 1));
  }, [value]);

  const monthStart = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
  const gridStart = new Date(monthStart);
  gridStart.setDate(monthStart.getDate() - ((monthStart.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(gridStart);
    day.setDate(gridStart.getDate() + index);
    return day;
  });
  const selected = parseDateInput(value);
  const previousMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1);
  const nextMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1);
  const previousDisabled = Boolean(min && isBeforeDate(dateInputValue(new Date(previousMonth.getFullYear(), previousMonth.getMonth() + 1, 0)), min));
  const nextDisabled = Boolean(max && isAfterDate(dateInputValue(nextMonth), max));

  return (
    <div ref={rootRef} className="relative">
      <span className="mb-1.5 block text-xs font-medium text-foreground-400">{label}</span>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex h-12 w-full items-center gap-2 rounded-xl bg-background-100 px-3 text-left text-sm font-semibold text-foreground-900 outline-none transition hover:bg-background-150 focus:bg-white focus:ring-2 focus:ring-[#087ea4]/25"
      >
        <i className="ri-calendar-line text-base text-[#087ea4]" aria-hidden="true" />
        <span>{formatPickerDate(value)}</span>
      </button>
      {open && (
        <div className="absolute left-0 top-[calc(100%+8px)] z-[90] w-[300px] rounded-2xl border border-background-200 bg-white p-3 shadow-2xl">
          <div className="mb-3 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={previousDisabled}
              onClick={() => setVisibleMonth(previousMonth)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-foreground-500 transition hover:bg-background-100 hover:text-foreground-950 disabled:opacity-30"
              aria-label="Mes anterior"
            >
              <i className="ri-arrow-left-s-line" />
            </button>
            <span className="text-sm font-semibold capitalize text-foreground-950">{monthLabel(visibleMonth)}</span>
            <button
              type="button"
              disabled={nextDisabled}
              onClick={() => setVisibleMonth(nextMonth)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-foreground-500 transition hover:bg-background-100 hover:text-foreground-950 disabled:opacity-30"
              aria-label="Mes siguiente"
            >
              <i className="ri-arrow-right-s-line" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-foreground-400">
            {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((day) => <span key={day}>{day}</span>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {days.map((day) => {
              const dayValue = dateInputValue(day);
              const outsideMonth = day.getMonth() !== visibleMonth.getMonth();
              const disabled = isBeforeDate(dayValue, min) || isAfterDate(dayValue, max);
              const active = selected?.toDateString() === day.toDateString();
              return (
                <button
                  key={dayValue}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onChange(dayValue);
                    setOpen(false);
                  }}
                  className={`flex h-9 items-center justify-center rounded-full text-xs font-semibold transition ${
                    active
                      ? 'bg-foreground-950 text-white'
                      : outsideMonth
                        ? 'text-foreground-300 hover:bg-background-100'
                        : 'text-foreground-800 hover:bg-background-100'
                  } disabled:pointer-events-none disabled:text-foreground-200`}
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function categoryLookupKey(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function formatCategoryLabel(category: CatalogCategory) {
  const key = categoryLookupKey(category.slug || category.label);
  const labelKey = categoryLookupKey(category.label || category.slug);
  const mapped = categoryLabelByKey[key] || categoryLabelByKey[labelKey];
  if (mapped) return mapped;
  const fallback = (category.label || category.slug).replace(/[-_]+/g, ' ').trim();
  return fallback ? `${fallback.charAt(0).toUpperCase()}${fallback.slice(1).toLowerCase()}` : '';
}

function readFileAsDataUrl(file: File, onProgress?: (progress: number) => void) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el logo.'));
    reader.onprogress = (event) => {
      if (!onProgress || !event.lengthComputable) return;
      onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    reader.readAsDataURL(file);
  });
}

function isValidUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) && value.trim().length <= 254;
}

function normalizeTaxId(value: string) {
  return value.toUpperCase().replace(/[\s.-]/g, '');
}

function isValidDniOrNie(value: string) {
  const normalized = normalizeTaxId(value);
  const nie = normalized.match(/^([XYZ])(\d{7})([A-Z])$/);
  const dni = normalized.match(/^(\d{8})([A-Z])$/);
  const number = nie
    ? Number(`${{ X: '0', Y: '1', Z: '2' }[nie[1] as 'X' | 'Y' | 'Z']}${nie[2]}`)
    : dni
      ? Number(dni[1])
      : Number.NaN;
  const control = nie?.[3] || dni?.[2];
  return Number.isFinite(number) && control === dniLetters[number % 23];
}

function isValidCif(value: string) {
  const normalized = normalizeTaxId(value);
  const match = normalized.match(/^([ABCDEFGHJKLMNPQRSUVW])(\d{7})([0-9A-J])$/);
  if (!match) return false;
  const [, type, digits, control] = match;
  const sum = digits.split('').reduce((total, digit, index) => {
    const number = Number(digit);
    if (index % 2 === 0) {
      const doubled = number * 2;
      return total + Math.floor(doubled / 10) + (doubled % 10);
    }
    return total + number;
  }, 0);
  const controlNumber = (10 - (sum % 10)) % 10;
  const expectedDigit = String(controlNumber);
  const expectedLetter = cifControlLetters[controlNumber];
  if ('ABEH'.includes(type)) return control === expectedDigit;
  if ('KPQS'.includes(type)) return control === expectedLetter;
  return control === expectedDigit || control === expectedLetter;
}

function isValidSpanishTaxId(value: string) {
  return isValidDniOrNie(value) || isValidCif(value);
}

function isAcceptableTaxId(value: string) {
  const normalized = normalizeTaxId(value);
  if (isValidSpanishTaxId(normalized)) return true;
  return /^[A-Z0-9]{4,32}$/.test(normalized);
}

function countryMatches(country: CountryOption, query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return [
    country.name,
    country.iso,
    country.dial,
    country.dial.replace(/\D/g, ''),
  ].some((item) => String(item || '').toLowerCase().includes(normalized));
}

function ToggleChip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-9 rounded-full px-3 text-xs font-semibold transition ${
        active
          ? 'bg-foreground-950 text-white shadow-sm'
          : 'bg-background-100 text-foreground-600 opacity-70 hover:bg-background-200 hover:text-foreground-950 hover:opacity-100'
      }`}
    >
      {label}
    </button>
  );
}

function characterCounterClass(value: string, maxLength: number) {
  return value.length >= maxLength ? 'text-red-600' : 'text-emerald-600';
}

function InputField({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  required = false,
  className = '',
  autoComplete,
  maxLength,
  showCounter = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  required?: boolean;
  className?: string;
  autoComplete?: string;
  maxLength?: number;
  showCounter?: boolean;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 flex items-center justify-between gap-3 text-xs font-semibold text-foreground-500">
        <span>{label}</span>
        {showCounter && maxLength ? (
          <span className={`font-medium tabular-nums ${characterCounterClass(value, maxLength)}`}>{value.length}/{maxLength}</span>
        ) : null}
      </span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        placeholder={placeholder}
        autoComplete={autoComplete}
        maxLength={maxLength}
        className="h-11 w-full rounded-lg bg-background-100 px-3 text-sm text-foreground-900 outline-none ring-1 ring-transparent transition placeholder:text-foreground-300 focus:bg-white focus:ring-[#087ea4]"
      />
    </label>
  );
}

function socialVariantsForPreview(mode: PreviewMode): SocialCreativeVariant[] {
  switch (mode) {
    case 'instagram':
      return [
        { label: 'Feed', format: '4:5', icon: 'ri-image-line' },
        { label: 'Stories', format: '9:16', icon: 'ri-smartphone-line' },
        { label: 'Reels', format: '9:16', icon: 'ri-video-line' },
      ];
    case 'facebook':
      return [
        { label: 'Feed', format: '16:9', icon: 'ri-image-line' },
        { label: 'Stories', format: '9:16', icon: 'ri-smartphone-line' },
      ];
    case 'tiktok_video':
      return [{ label: 'TikTok', format: '9:16', icon: 'ri-tiktok-line' }];
    case 'youtube_video':
      return [{ label: 'Shorts', format: '9:16', icon: 'ri-youtube-line' }];
    case 'whatsapp_channel':
      return [{ label: 'Canal', format: '16:9', icon: 'ri-whatsapp-line' }];
    case 'x_twitter':
      return [{ label: 'Post', format: '16:9', icon: 'ri-twitter-x-line' }];
    case 'linkedin':
      return [{ label: 'Post', format: '16:9', icon: 'ri-linkedin-box-line' }];
    case 'threads':
      return [{ label: 'Post', format: '16:9', icon: 'ri-threads-line' }];
    default:
      return [];
  }
}

export default function AdvertisePage() {
  const location = useLocation();
  const demo = new URLSearchParams(location.search).get('demo')?.toLowerCase() === 'artaly';
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('article');
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>('desktop');
  const [step, setStep] = useState(0);
  const [categories, setCategories] = useState<CatalogCategory[]>(fallbackAdvertisingCategories);
  const [territories, setTerritories] = useState<string[]>(fallbackAdvertisingTerritories);
  const [audienceBenchmarks, setAudienceBenchmarks] = useState<AudienceBenchmarks | null>(null);
  const [buyerType, setBuyerType] = useState<BuyerType | ''>('');
  const [legalName, setLegalName] = useState(demo ? 'Artaly Energy' : '');
  const [tradeName, setTradeName] = useState(demo ? 'Artaly Energy' : '');
  const [taxId, setTaxId] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneCountry, setPhoneCountry] = useState<CountryOption>(defaultCountry);
  const [phoneCountryOpen, setPhoneCountryOpen] = useState(false);
  const [phoneCountrySearch, setPhoneCountrySearch] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [city, setCity] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [addressCountry, setAddressCountry] = useState<CountryOption>(defaultCountry);
  const [contactName, setContactName] = useState('');
  const [productTypes, setProductTypes] = useState<AdvertisingProductType[]>(['contextual']);
  const [premiumPlacements, setPremiumPlacements] = useState<PremiumPlacement[]>(['home', 'article']);
  const [tagline, setTagline] = useState(demo ? 'Paga menos en tus suministros' : '');
  const [targetUrl, setTargetUrl] = useState(demo ? ARTALY_TARGET : TARGET_URL_DEFAULT);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedTerritories, setSelectedTerritories] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(() => dateInputValue());
  const [endDate, setEndDate] = useState(() => addDays(dateInputValue(), 30));
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [logoName, setLogoName] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoUploadProgress, setLogoUploadProgress] = useState(0);
  const [logoDeleteOpen, setLogoDeleteOpen] = useState(false);
  const [homeAdImageDataUrl, setHomeAdImageDataUrl] = useState('');
  const [homeAdImageName, setHomeAdImageName] = useState('');
  const [articleAdImageDataUrl, setArticleAdImageDataUrl] = useState('');
  const [articleAdImageName, setArticleAdImageName] = useState('');
  const [acceptedContract, setAcceptedContract] = useState(false);
  const [acceptedContractSignature, setAcceptedContractSignature] = useState('');
  const [contractOpen, setContractOpen] = useState(false);
  const [contractPanelVisible, setContractPanelVisible] = useState(false);
  const [status, setStatus] = useState<SubmitState>('idle');
  const [message, setMessage] = useState('');
  const phoneCountryMenuRef = useRef<HTMLDivElement | null>(null);
  const advertisingFlowRef = useRef<HTMLElement | null>(null);
  const summaryRailRef = useRef<HTMLElement | null>(null);
  const summaryCardRef = useRef<HTMLDivElement | null>(null);
  const summaryStyleKeyRef = useRef('');
  const [summaryStyle, setSummaryStyle] = useState<CSSProperties>({});
  const country = addressCountry.name;
  const isSpanishAddress = addressCountry.iso === 'ES';

  useSEO({
    title: 'Anunciarse en AS Noticias',
    description: 'Contrata publicidad contextual o espacios visuales fijos en AS Noticias.',
    canonicalUrl: 'https://asnoticias.es/anunciar',
  });

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setAuthReady(true);
      const email = data.session?.user?.email || '';
      if (email) {
        setBillingEmail((current) => current || email);
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      const email = nextSession?.user?.email || '';
      if (email) {
        setBillingEmail((current) => current || email);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch('/api/advertising-campaigns')
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as CatalogResponse | null;
	        if (!active || !response.ok || !payload?.success) return;
	        if (payload.categories?.length) {
	          setCategories(payload.categories.map((category) => ({ ...category, label: formatCategoryLabel(category) })));
	        }
	        if (payload.territories?.length) {
	          setTerritories(payload.territories);
	        }
	        setAudienceBenchmarks(payload.audienceBenchmarks || null);
	      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const selectedDurationDays = useMemo(() => campaignDays(startDate, endDate), [endDate, startDate]);
  const dateRangeIsValid = selectedDurationDays >= 7 && selectedDurationDays <= 365;
  const days = Math.max(7, Math.min(365, selectedDurationDays || 0));
  const price = useMemo(
    () => priceCents(selectedCategories, selectedTerritories, days, productTypes, premiumPlacements),
    [days, premiumPlacements, productTypes, selectedCategories, selectedTerritories],
  );
  const hasContextualProduct = productTypes.includes('contextual');
  const hasFixedProduct = productTypes.includes('fixed');
  const effectivePremiumPlacements = useMemo(
    () => hasFixedProduct ? premiumPlacements : [],
    [hasFixedProduct, premiumPlacements],
  );
  const firstAvailableStartDate = useMemo(() => dateInputValue(), []);
  const minimumPosts = useMemo(() => guaranteedBrandedPosts(days, hasContextualProduct), [days, hasContextualProduct]);
  const estimatedReach = useMemo(
    () => estimateAudienceReach(audienceBenchmarks, selectedCategories, selectedTerritories, days),
    [audienceBenchmarks, days, selectedCategories, selectedTerritories],
  );
  const selectedCategoryLabels = useMemo(() => {
    const labelBySlug = new Map(categories.map((category) => [category.slug, category.label]));
    return selectedCategories.map((slug) => labelBySlug.get(slug) || formatCategoryLabel({ slug, label: slug }));
  }, [categories, selectedCategories]);
  const previewOptions = useMemo<PreviewOption[]>(() => {
    const options: PreviewOption[] = [];
    if (hasContextualProduct) {
      options.push(
        { value: 'article', label: 'Artículo', icon: 'ri-article-line', group: 'portal', format: 'desktop' },
        { value: 'instagram', label: 'Instagram', icon: 'ri-instagram-line', group: 'social', format: 'mobile' },
        { value: 'facebook', label: 'Facebook', icon: 'ri-facebook-circle-line', group: 'social', format: 'mobile' },
        { value: 'tiktok_video', label: 'TikTok', icon: 'ri-tiktok-line', group: 'social', format: '9:16' },
        { value: 'youtube_video', label: 'YouTube Shorts', icon: 'ri-youtube-line', group: 'social', format: '9:16' },
        { value: 'whatsapp_channel', label: 'WhatsApp', icon: 'ri-whatsapp-line', group: 'social', format: '16:9' },
        { value: 'x_twitter', label: 'X', icon: 'ri-twitter-x-line', group: 'social', format: '16:9' },
        { value: 'linkedin', label: 'LinkedIn', icon: 'ri-linkedin-box-line', group: 'social', format: '16:9' },
        { value: 'threads', label: 'Threads', icon: 'ri-threads-line', group: 'social', format: '16:9' },
      );
    }
    if (effectivePremiumPlacements.includes('home')) {
      options.push(
        { value: 'home', label: 'Home', icon: 'ri-layout-top-line', group: 'fixed', format: 'desktop' },
      );
    }
    if (effectivePremiumPlacements.includes('article')) {
      options.push(
        { value: 'reading', label: 'Lectura', icon: 'ri-layout-right-line', group: 'fixed', format: 'desktop' },
      );
    }
    return options.length ? options : [{ value: 'article', label: 'Artículo', icon: 'ri-article-line', group: 'portal', format: 'desktop' }];
  }, [effectivePremiumPlacements, hasContextualProduct]);
  const selectedPreviewOption = useMemo(
    () => previewOptions.find((option) => option.value === previewMode) || previewOptions[0],
    [previewMode, previewOptions],
  );
  const contextualPreviewOptions = useMemo(
    () => previewOptions.filter((option) => option.group !== 'fixed'),
    [previewOptions],
  );
  const fixedPreviewOptions = useMemo(
    () => previewOptions.filter((option) => option.group === 'fixed'),
    [previewOptions],
  );
  const activePreviewStyle: 'contextual' | 'fixed' = selectedPreviewOption?.group === 'fixed' ? 'fixed' : 'contextual';
  const visiblePreviewOptions = useMemo(() => {
    const nextOptions = activePreviewStyle === 'fixed' ? fixedPreviewOptions : contextualPreviewOptions;
    const deviceOptions = previewDevice === 'desktop'
      ? nextOptions.filter((option) => option.group !== 'social')
      : nextOptions;
    return deviceOptions.length ? deviceOptions : (nextOptions.length ? nextOptions : previewOptions);
  }, [activePreviewStyle, contextualPreviewOptions, fixedPreviewOptions, previewDevice, previewOptions]);
  const needsHomeArt = effectivePremiumPlacements.includes('home');
  const needsArticleArt = effectivePremiumPlacements.includes('article');
  const contractSnapshot = useMemo(() => [
    contractTextSnapshot(),
    'Resumen comercial aceptado',
    `Producto: ${productSelectionLabel(productTypes)}`,
    `Periodo: ${startDate} a ${endDate}`,
    `Duración: ${days} días`,
    `Entrega mínima contextual: ${minimumPosts ? `${minimumPosts} publicaciones con marca` : 'No aplica'}`,
    `Alcance estimado: ${estimatedReach ? `${formatInteger(estimatedReach)} personas` : 'Sin datos suficientes'}`,
    `Categorías: ${selectedCategoryLabels.length ? selectedCategoryLabels.join(', ') : 'Todas si aplica'}`,
    `Territorios: ${selectedTerritories.length ? selectedTerritories.join(', ') : 'General'}`,
    `Espacios fijos: ${effectivePremiumPlacements.map((item) => item === 'home' ? 'Home' : 'Lectura').join(', ') || 'No aplica'}`,
    `Importe: ${formatCurrency(price)} · IVA no incluido si procede`,
    'Estorno: proporcional al periodo no utilizado; total solo si la campaña no ha comenzado ni se ha ejecutado prestación alguna.',
  ].join('\n\n'), [days, effectivePremiumPlacements, endDate, estimatedReach, minimumPosts, price, productTypes, selectedCategoryLabels, selectedTerritories, startDate]);
  const contractEditableSignature = useMemo(() => JSON.stringify({
    buyerType,
    legalName,
    tradeName,
    taxId: normalizeTaxId(taxId),
    billingEmail,
    phone,
    phoneCountry: phoneCountry.iso,
    billingAddress,
    city,
    province,
    postalCode,
    country,
    contactName,
    tagline,
    targetUrl,
    selectedCategories,
    selectedTerritories,
    productTypes,
    premiumPlacements: effectivePremiumPlacements,
    startDate,
    endDate,
    days,
    logoName,
    homeAdImageName,
    articleAdImageName,
  }), [
    articleAdImageName,
    billingAddress,
    billingEmail,
    buyerType,
    city,
    contactName,
    country,
    days,
    homeAdImageName,
    legalName,
    logoName,
    phone,
    phoneCountry.iso,
    postalCode,
    effectivePremiumPlacements,
    productTypes,
    province,
    selectedCategories,
    selectedTerritories,
    startDate,
    endDate,
    tagline,
    targetUrl,
    taxId,
    tradeName,
  ]);
  const contractIsAccepted = acceptedContract && acceptedContractSignature === contractEditableSignature;
  const canSubmit = contractIsAccepted;
  const phoneDigits = useMemo(() => onlyDigits(phone, phoneCountry.maxDigits), [phone, phoneCountry.maxDigits]);
  const maskedPhone = useMemo(() => maskPhone(phoneDigits, phoneCountry), [phoneCountry, phoneDigits]);
  const filteredPhoneCountries = useMemo(
    () => countries.filter((item) => countryMatches(item, phoneCountrySearch)).slice(0, 240),
    [phoneCountrySearch],
  );

  useEffect(() => {
    if (!acceptedContract) return;
    if (acceptedContractSignature !== contractEditableSignature) {
      setAcceptedContract(false);
      setAcceptedContractSignature('');
    }
  }, [acceptedContract, acceptedContractSignature, contractEditableSignature]);

  useEffect(() => {
    if (!message) return undefined;
    const timeout = window.setTimeout(() => {
      setMessage('');
      setStatus('idle');
    }, status === 'error' ? 5600 : 4200);
    return () => window.clearTimeout(timeout);
  }, [message, status]);

  useEffect(() => {
    if (!previewOptions.some((option) => option.value === previewMode)) {
      setPreviewMode(previewOptions[0]?.value || 'article');
    }
  }, [previewMode, previewOptions]);

  useEffect(() => {
    if (!visiblePreviewOptions.some((option) => option.value === previewMode)) {
      setPreviewMode(visiblePreviewOptions[0]?.value || 'article');
    }
  }, [previewMode, visiblePreviewOptions]);

  const openContractDrawer = () => {
    setContractOpen(true);
    window.requestAnimationFrame(() => setContractPanelVisible(true));
  };

  const closeContractDrawer = () => {
    setContractPanelVisible(false);
    window.setTimeout(() => setContractOpen(false), 240);
  };

  const openPreviewBoard = () => {
    setPreviewOpen(true);
    window.requestAnimationFrame(() => setPreviewVisible(true));
  };

  const closePreviewBoard = () => {
    setPreviewVisible(false);
    window.setTimeout(() => setPreviewOpen(false), 220);
  };

  useEffect(() => {
    if (!phoneCountryOpen) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (!phoneCountryMenuRef.current?.contains(event.target as Node)) setPhoneCountryOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPhoneCountryOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [phoneCountryOpen]);

  useEffect(() => {
    const updateSummaryPosition = () => {
      const section = advertisingFlowRef.current;
      const rail = summaryRailRef.current;
      const card = summaryCardRef.current;
      if (!section || !rail || !card || window.innerWidth < 1024) {
        if (summaryStyleKeyRef.current) {
          summaryStyleKeyRef.current = '';
          setSummaryStyle({});
        }
        return;
      }

      const offset = 96;
      const scrollY = window.scrollY || window.pageYOffset;
      const sectionRect = section.getBoundingClientRect();
      const railRect = rail.getBoundingClientRect();
      const sectionTop = sectionRect.top + scrollY;
      const sectionBottom = sectionRect.bottom + scrollY;
      const cardHeight = card.offsetHeight;
      const stopAt = sectionBottom - cardHeight - offset;
      let nextStyle: CSSProperties = {};

      if (scrollY + offset >= stopAt) {
        nextStyle = {
          position: 'absolute',
          top: Math.max(0, stopAt - sectionTop),
          left: 0,
          right: 0,
          width: '100%',
        };
      } else if (scrollY + offset >= sectionTop) {
        nextStyle = {
          position: 'fixed',
          top: offset,
          left: railRect.left,
          width: railRect.width,
          zIndex: 30,
        };
      }

      const key = JSON.stringify(nextStyle);
      if (summaryStyleKeyRef.current !== key) {
        summaryStyleKeyRef.current = key;
        setSummaryStyle(nextStyle);
      }
    };

    updateSummaryPosition();
    window.addEventListener('scroll', updateSummaryPosition, { passive: true });
    window.addEventListener('resize', updateSummaryPosition);
    return () => {
      window.removeEventListener('scroll', updateSummaryPosition);
      window.removeEventListener('resize', updateSummaryPosition);
    };
  }, [
    authReady,
    session,
    step,
    price,
    minimumPosts,
    estimatedReach,
    hasContextualProduct,
    hasFixedProduct,
    premiumPlacements,
    selectedCategories.length,
    selectedTerritories.length,
  ]);

  useEffect(() => {
    if (!isSpanishAddress) return undefined;
    const cleanPostalCode = postalCode.replace(/\D/g, '').slice(0, 5);
    if (cleanPostalCode.length !== 5) {
      return undefined;
    }

    const prefix = cleanPostalCode.slice(0, 2);
    const provinceName = spanishProvinceByPostalPrefix[prefix];
    if (provinceName) setProvince(provinceName);

    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      void fetch(`https://api.zippopotam.us/es/${cleanPostalCode}`, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error('postal_not_found');
          const payload = await response.json() as { places?: Array<{ 'place name'?: string; state?: string }> };
          const place = payload.places?.[0];
          if (place?.['place name']) setCity(place['place name']);
          if (place?.state) setProvince(place.state);
        })
        .catch((error) => {
          if (error instanceof DOMException && error.name === 'AbortError') return;
        });
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [isSpanishAddress, postalCode]);

  const toggleCategory = (slug: string) => {
    setSelectedCategories((current) => current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug]);
  };

  const toggleTerritory = (territory: string) => {
    setSelectedTerritories((current) => current.includes(territory) ? current.filter((item) => item !== territory) : [...current, territory]);
  };

  const selectAllCategories = () => {
    setSelectedCategories(categories.map((category) => category.slug));
  };

  const selectAllTerritories = () => {
    setSelectedTerritories(territories);
  };

  const togglePremiumPlacement = (placement: PremiumPlacement) => {
    setPremiumPlacements((current) => current.includes(placement) ? current.filter((item) => item !== placement) : [...current, placement]);
  };

  const updateStartDate = (value: string) => {
    setStartDate(value);
    if (campaignDays(value, endDate) < 7) {
      setEndDate(addDays(value, 7));
    }
  };

  const updateEndDate = (value: string) => {
    setEndDate(value);
  };

  const toggleProductType = (nextProductType: AdvertisingProductType) => {
    setProductTypes((current) => {
      if (current.includes(nextProductType)) {
        const next = current.filter((item) => item !== nextProductType);
        return next.length ? next : current;
      }
      return [...current, nextProductType];
    });
  };

  const openAuth = (mode: AuthMode) => {
    setAuthMode(mode);
    setAuthOpen(true);
  };

  const handleAuthenticated = (user: User) => {
    const email = user.email || '';
    if (email) {
      setBillingEmail((current) => current || email);
    }
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
  };

  const selectPhoneCountry = (nextCountry: CountryOption) => {
    setPhoneCountry(nextCountry);
    setPhone((current) => onlyDigits(current, nextCountry.maxDigits));
    setPhoneCountryOpen(false);
    setPhoneCountrySearch('');
  };

  const validateStep = (targetStep = step) => {
    if (targetStep === 0) {
      if (!buyerType) {
        setMessage('Elige si contratas como empresa o particular.');
        setStatus('error');
        return false;
      }
      if (!legalName.trim() || !tradeName.trim() || !taxId.trim()) {
        setMessage('Completa la identidad fiscal para continuar.');
        setStatus('error');
        return false;
      }
      if (!isAcceptableTaxId(taxId)) {
        setMessage('Introduce un ID number válido.');
        setStatus('error');
        return false;
      }
    }
    if (targetStep === 1) {
      if (!billingEmail.trim() || !phoneDigits.length || (buyerType === 'company' && !contactName.trim())) {
        setMessage('Completa los datos de contacto para continuar.');
        setStatus('error');
        return false;
      }
      if (!isValidEmail(billingEmail)) {
        setMessage('Introduce un email válido.');
        setStatus('error');
        return false;
      }
      if (phoneDigits.length < getPhoneMinDigits(phoneCountry)) {
        setMessage('Introduce un teléfono válido.');
        setStatus('error');
        return false;
      }
    }
    if (targetStep === 2 && (!billingAddress.trim() || !city.trim() || !province.trim() || !postalCode.trim() || !country.trim())) {
      setMessage('Completa la dirección fiscal para continuar.');
      setStatus('error');
      return false;
    }
    if (targetStep === 2 && isSpanishAddress && !/^\d{5}$/.test(postalCode)) {
      setMessage('Introduce un código postal válido.');
      setStatus('error');
      return false;
    }
    if (targetStep === 3 && !productTypes.length) {
      setMessage('Elige al menos un tipo de campaña.');
      setStatus('error');
      return false;
    }
    if (targetStep === 3 && !dateRangeIsValid) {
      setMessage('Elige una fecha de salida posterior a la entrada, con un periodo entre 7 y 365 días.');
      setStatus('error');
      return false;
    }
    if (targetStep === 3 && hasContextualProduct && !selectedCategories.length && !selectedTerritories.length) {
      setMessage('Elige al menos una categoría o territorio.');
      setStatus('error');
      return false;
    }
    if (targetStep === 3 && hasFixedProduct && !premiumPlacements.length) {
      setMessage('Elige al menos un espacio premium.');
      setStatus('error');
      return false;
    }
    if (targetStep === 4) {
      if (!tradeName.trim() || !tagline.trim() || !targetUrl.trim() || !logoDataUrl) {
        setMessage('Completa marca, enlace y logo antes del contrato.');
        setStatus('error');
        return false;
      }
      if (needsHomeArt && !homeAdImageDataUrl) {
        setMessage('Sube la imagen horizontal para el espacio Home.');
        setStatus('error');
        return false;
      }
      if (needsArticleArt && !articleAdImageDataUrl) {
        setMessage('Sube la imagen para la página de lectura.');
        setStatus('error');
        return false;
      }
      if (!isValidUrl(targetUrl)) {
        setMessage('Introduce un enlace válido.');
        setStatus('error');
        return false;
      }
    }
    setMessage('');
    setStatus('idle');
    return true;
  };

  const goNext = () => {
    if (!validateStep()) return;
    setStep((current) => Math.min(steps.length - 1, current + 1));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session?.access_token) {
      openAuth('login');
      return;
    }
    for (let index = 0; index <= 4; index += 1) {
      if (!validateStep(index)) {
        setStep(index);
        return;
      }
    }
    if (!canSubmit) {
      setStatus('error');
      setMessage('Revisa y acepta las condiciones antes de pasar al pago.');
      return;
    }
    setStatus('sending');
    setMessage('');
    try {
      const response = await fetch('/api/advertising-campaigns', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personType: buyerType || 'company',
          legalName,
          tradeName,
          taxId: normalizeTaxId(taxId),
          billingEmail,
          phone: `${phoneCountry.dial} ${maskedPhone}`.trim(),
          billingAddress,
          city,
          province,
          postalCode,
          country,
          companyName: tradeName || legalName,
          contactName,
          contactEmail: billingEmail,
          tagline,
          targetUrl,
          categories: selectedCategories,
          territories: selectedTerritories,
          productType: productTypes.length > 1 ? 'bundle' : productTypes[0],
          productTypes,
          premiumPlacements: effectivePremiumPlacements,
          startDate,
          endDate,
          days,
          logoDataUrl,
          homeAdImageDataUrl,
          articleAdImageDataUrl,
          guaranteedPosts: minimumPosts,
          estimatedReach,
          acceptedContract: canSubmit,
          contractVersion: CONTRACT_VERSION,
          contractText: contractSnapshot,
          contractLocale: 'es-ES',
        }),
      });
      const responseText = await response.text();
      let payload: { success?: boolean; error?: string; checkoutUrl?: string; stripeConfigured?: boolean } | null = null;
      try {
        payload = responseText ? JSON.parse(responseText) : null;
      } catch {
        payload = null;
      }
      if (!response.ok || payload?.success === false) {
        throw new Error(payload?.error || (responseText && responseText.length < 220 ? responseText : '') || 'No se pudo crear la campaña.');
      }
      if (payload?.checkoutUrl) {
        window.location.assign(payload.checkoutUrl);
        return;
      }
      setStatus('sent');
      setMessage(payload?.stripeConfigured === false
        ? 'Campaña creada para revisión. Falta configurar Stripe para activar el pago automático.'
        : 'Campaña enviada para revisión.');
    } catch (error) {
      setStatus('error');
      setMessage(error instanceof Error ? error.message : 'No se pudo crear la campaña.');
    }
  };

  const sponsorName = (tradeName || legalName || 'Tu marca').slice(0, BRAND_VISIBLE_MAX_LENGTH);
  const sponsorPhrase = (tagline || 'Frase breve de la campaña').slice(0, SPONSOR_PHRASE_MAX_LENGTH);
  const sponsorLogo = logoDataUrl;

  const renderSponsorLogoBox = (className = 'h-16 w-16') => (
    <div className={`flex aspect-square shrink-0 items-center justify-center overflow-hidden ${className}`}>
      {sponsorLogo ? (
        <img src={sponsorLogo} alt="" className="h-full w-full object-contain mix-blend-multiply" />
      ) : (
        <span className="flex flex-col items-center justify-center gap-1" aria-hidden="true">
          <span className="h-1 w-8 rounded-full bg-foreground-300" />
          <span className="h-1 w-10 rounded-full bg-foreground-300" />
          <span className="h-1 w-6 rounded-full bg-foreground-300" />
        </span>
      )}
    </div>
  );

  const renderContextualSponsorBlock = (compact = false) => (
    <aside className={`relative overflow-hidden rounded-lg border border-background-200 bg-white shadow-sm ${compact ? 'my-4' : 'my-5'}`} aria-label="Patrocinio contextual">
      {compact && (
        <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-background-100 text-[12px] text-foreground-700" aria-label="Abrir enlace">
          <i className="ri-arrow-right-up-line" aria-hidden="true" />
        </span>
      )}
      <div className={compact ? 'flex items-center gap-2.5 p-2.5 pr-8' : 'grid gap-3 p-4 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:items-center'}>
        {renderSponsorLogoBox(compact ? 'h-10 w-10' : 'h-16 w-16')}
        <div className="min-w-0">
          <p className={`${compact ? 'text-[8px] leading-none' : 'text-[9px] leading-none'} font-medium text-foreground-400`}>
            Patrocinado
          </p>
          <h4 className={`mt-0.5 font-heading font-bold leading-tight text-foreground-950 ${compact ? 'text-xs' : 'text-base'}`}>{sponsorName}</h4>
          <p className={`mt-0.5 font-medium text-foreground-500 opacity-80 ${compact ? 'text-[9px] leading-3' : 'text-[10px] leading-4'}`}>{sponsorPhrase}</p>
        </div>
        {!compact && (
          <span className="inline-flex h-9 w-fit items-center justify-center gap-2 rounded-md bg-foreground-950 px-3 text-xs font-bold text-white">
            Conocer más
            <i className="ri-arrow-right-line" aria-hidden="true" />
          </span>
        )}
      </div>
    </aside>
  );

  const renderPortalTopbar = (url: string) => (
    <div className="flex h-9 items-center justify-between border-b border-background-200 bg-foreground-950 px-3 text-white">
      <img src={AS_REEL_LOGO} alt="AS Noticias" className="h-7 w-7 object-contain" />
      <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-white/70">{url}</span>
      <i className="ri-search-line text-base text-white/70" aria-hidden="true" />
    </div>
  );

  const renderArticleBody = (compact = false) => (
    <article className={compact ? 'px-4 py-4' : 'mx-auto max-w-3xl px-8 py-8'}>
      <div className="flex gap-2" aria-hidden="true">
        <span className="h-2.5 w-16 rounded-full bg-background-200/70" />
        <span className="h-2.5 w-20 rounded-full bg-background-200/70" />
      </div>
      <div className={`mt-3 space-y-2 ${compact ? 'max-w-[210px]' : 'max-w-[600px]'}`} aria-hidden="true">
        <span className={`block rounded-full bg-background-200 ${compact ? 'h-4' : 'h-5'}`} />
        <span className={`block rounded-full bg-background-200 ${compact ? 'h-4 w-10/12' : 'h-5 w-11/12'}`} />
        <span className={`block rounded-full bg-background-200 ${compact ? 'h-4 w-8/12' : 'h-5 w-7/12'}`} />
      </div>
      <div className="mt-4 space-y-2" aria-hidden="true">
        <span className="block h-2.5 rounded-full bg-background-200/80" />
        <span className="block h-2.5 w-11/12 rounded-full bg-background-200/80" />
        <span className="block h-2.5 w-9/12 rounded-full bg-background-200/80" />
      </div>
      {renderContextualSponsorBlock(compact)}
    </article>
  );

  const renderArticlePreview = (mobile = false) => {
    if (mobile) {
      return (
        <div className="mx-auto aspect-[9/19.5] w-[260px] max-w-full rounded-[1.85rem] border-[8px] border-foreground-950 bg-foreground-950 shadow-xl">
          <div className="h-full overflow-hidden rounded-[1.45rem] bg-white">
            {renderPortalTopbar('asnoticias.es')}
            {renderArticleBody(true)}
          </div>
        </div>
      );
    }
    return (
      <div className="mx-auto w-full max-w-[820px] overflow-hidden rounded-2xl border border-background-200 bg-white shadow-sm">
        {renderPortalTopbar('asnoticias.es')}
        {renderArticleBody(false)}
      </div>
    );
  };

  const renderFixedBanner = (placement: PremiumPlacement, compact = false) => {
    const imageUrl = placement === 'home' ? homeAdImageDataUrl : articleAdImageDataUrl;
    const label = placement === 'home' ? 'Arte Home 1340 x 470' : 'Banner lectura 1:1';
    const aspectClass = placement === 'home' ? 'aspect-[1340/470]' : 'aspect-square';
    return (
      <div className={`overflow-hidden rounded-lg bg-foreground-950 ${aspectClass} ${compact ? 'w-full' : ''}`}>
        {imageUrl ? (
          <img src={imageUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center p-5 text-center text-sm font-semibold text-white/60">{label}</div>
        )}
      </div>
    );
  };

  const renderFixedPortalPreview = (placement: PremiumPlacement, mobile = false) => {
    if (mobile) {
      return (
        <div className="mx-auto aspect-[9/19.5] w-[280px] max-w-full rounded-[1.85rem] border-[8px] border-foreground-950 bg-foreground-950 shadow-xl">
          <div className="h-full overflow-hidden rounded-[1.45rem] bg-white">
            {renderPortalTopbar('asnoticias.es')}
            <div className="p-5">
              <h3 className="font-heading text-2xl font-bold leading-tight text-foreground-950">
                {placement === 'home' ? 'Portada AS Noticias' : 'Lectura de noticia'}
              </h3>
              <div className="mt-4 space-y-2">
                <span className="block h-3 rounded-full bg-background-200" />
                <span className="block h-3 w-10/12 rounded-full bg-background-200" />
              </div>
              <div className="mt-5">{renderFixedBanner(placement, true)}</div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-background-200 bg-white shadow-sm">
        {renderPortalTopbar('asnoticias.es')}
        {placement === 'home' ? (
          <div className="p-6">
            {renderFixedBanner('home')}
            <div className="mt-6 grid gap-4 md:grid-cols-3">
              <span className="h-24 rounded-lg bg-background-100" />
              <span className="h-24 rounded-lg bg-background-100" />
              <span className="h-24 rounded-lg bg-background-100" />
            </div>
          </div>
        ) : (
          <div className="grid gap-8 p-7 md:grid-cols-[minmax(0,1fr)_280px]">
            <article>
              <p className="text-xs font-semibold text-[#087ea4]">Artículo</p>
              <h3 className="mt-3 font-heading text-4xl font-bold leading-tight text-foreground-950">Lectura de noticia</h3>
              <div className="mt-6 space-y-3">
                <span className="block h-3 rounded-full bg-background-200" />
                <span className="block h-3 w-11/12 rounded-full bg-background-200" />
                <span className="block h-3 w-10/12 rounded-full bg-background-200" />
                <span className="block h-3 w-9/12 rounded-full bg-background-200" />
              </div>
            </article>
            <aside className="self-start">{renderFixedBanner('article')}</aside>
          </div>
        )}
      </div>
    );
  };

  const renderSocialCreativeVariant = (option: PreviewOption, variant: SocialCreativeVariant) => {
    const isVertical = variant.format === '9:16';
    const isWide = variant.format === '16:9';
    const isStory = /stories/i.test(variant.label);
    const isFeed = /feed/i.test(variant.label);
    const isInstagramFeed = option.value === 'instagram' && isFeed;
    const isVerticalVideo = isVertical && !isStory;
    const aspectClass = variant.format === '9:16'
      ? 'aspect-[9/16]'
      : variant.format === '4:5'
        ? 'aspect-[4/5]'
        : 'aspect-video';
    const sizeClass = variant.format === '9:16'
      ? 'w-[clamp(136px,15vw,178px)]'
      : variant.format === '16:9'
        ? 'w-[clamp(300px,34vw,460px)]'
        : 'w-[clamp(168px,17vw,216px)]';
    const mobileSizeClass = variant.format === '9:16'
      ? 'w-[188px]'
      : variant.format === '16:9'
        ? 'w-full'
        : 'w-[218px]';
    const asLogoTopClass = isStory ? 'top-[58px]' : isVertical ? 'top-[30px]' : 'top-4';
    const asLogoSizeClass = isVertical ? 'h-8 w-8' : 'h-7 w-7';
    const sponsorTopClass = isStory ? 'top-[58px]' : isVertical ? 'top-[30px]' : 'top-[14px]';
    const sponsorLogoClass = isVertical ? 'h-[24px] w-[24px]' : isWide ? 'h-4 w-4' : 'h-5 w-5';
    const sponsorCardMaxWidthClass = isVertical ? 'max-w-[188px]' : isWide ? 'max-w-[162px]' : 'max-w-[178px]';
    const sponsorCardHeightClass = isVertical ? 'h-[42px]' : isWide ? 'h-[27px]' : 'h-[34px]';
    const headlineClass = isVertical ? 'text-[10.5px]' : 'text-[10px]';
    const textBottomClass = isStory ? 'bottom-[76px]' : isVerticalVideo ? 'bottom-7' : 'bottom-6';
    const variantTitle = `${option.label} · ${variant.label}`;

    const sponsorOverlayCard = (
      <div className={`absolute left-0 ${sponsorTopClass} z-10 inline-grid ${sponsorCardHeightClass} ${sponsorCardMaxWidthClass} grid-cols-[auto_auto] items-center gap-1.5 overflow-hidden rounded-r-[10px] bg-black/72 py-1 pl-1.5 pr-2.5 text-white shadow-[0_12px_28px_rgba(0,0,0,0.38)] backdrop-blur-lg`}>
        {sponsorLogo ? (
          <img src={sponsorLogo} alt="" className={`${sponsorLogoClass} object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]`} />
        ) : (
          <span className={`${sponsorLogoClass} flex flex-col items-center justify-center gap-0.5`}>
            <span className="h-0.5 w-3 rounded-full bg-white/70" />
            <span className="h-0.5 w-4 rounded-full bg-white/70" />
            <span className="h-0.5 w-2.5 rounded-full bg-white/70" />
          </span>
        )}
        <div className="min-w-0">
          <p className={`${isVertical ? 'text-[5.8px]' : isWide ? 'text-[3.6px]' : 'text-[4.8px]'} whitespace-nowrap font-medium leading-none text-white/72`}>Patrocinado</p>
          <p className={`${isVertical ? 'text-[8.1px]' : isWide ? 'text-[5.5px]' : 'text-[6.9px]'} whitespace-nowrap font-heading font-bold leading-tight text-white`}>{sponsorName}</p>
          <p className={`${isVertical ? 'text-[5.8px]' : isWide ? 'text-[4px]' : 'text-[5px]'} whitespace-nowrap font-medium leading-[1.05] text-white/72`}>{sponsorPhrase}</p>
        </div>
      </div>
    );

    const renderCreative = (fill = false) => {
      const frameClass = fill ? 'h-full w-full rounded-none' : `${aspectClass} rounded-lg`;
      return isWide ? (
        <div className={`relative overflow-hidden bg-foreground-950 ${frameClass}`}>
          <img src={PREVIEW_ARTICLE.coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-center" />
          {sponsorOverlayCard}
        </div>
      ) : (
        <div className={`relative overflow-hidden bg-foreground-950 text-white ${frameClass}`}>
          <img src={PREVIEW_ARTICLE.coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-center" />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.05),rgba(0,0,0,0.18)_44%,rgba(0,0,0,0.88))]" />
          <img src={AS_REEL_LOGO} alt="AS Noticias" className={`absolute right-4 ${asLogoTopClass} object-contain ${asLogoSizeClass}`} />
          {sponsorOverlayCard}
          <img src={AS_REEL_LOGO} alt="" className={`absolute -left-7 opacity-[0.105] ${isVertical ? 'bottom-[-8px] h-48 w-48 rotate-[25deg]' : 'bottom-[-8px] h-36 w-36 rotate-[25deg]'}`} />
          <div className={`absolute left-4 right-4 ${textBottomClass}`}>
            <div className="mb-1 flex gap-1">
              <span className="rounded-full bg-[#087ea4] px-1.5 py-0.5 text-[6px] font-semibold leading-none text-white">{PREVIEW_ARTICLE.category}</span>
              <span className="rounded-full bg-[#159947] px-1.5 py-0.5 text-[6px] font-semibold leading-none text-white">{PREVIEW_ARTICLE.territory}</span>
            </div>
            <h3 className={`line-clamp-4 font-heading font-bold leading-[1.06] tracking-normal ${headlineClass}`}>{PREVIEW_ARTICLE.title}</h3>
            {!isVertical && <p className="mt-1.5 text-[7px] font-medium text-white/90">Saber más en <strong>asnoticias.es</strong></p>}
          </div>
          {isStory && (
            <div className="absolute bottom-[50px] left-4 inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-[8px] font-bold uppercase leading-none text-foreground-950 shadow-sm">
              <i className="ri-link" aria-hidden="true" />
              Saber más
            </div>
          )}
        </div>
      );
    };
    const creative = renderCreative();

    const labelRow = (
      <div className="mb-1.5 flex items-center justify-between px-1 text-[10px] font-semibold text-foreground-500">
        <span className="inline-flex items-center gap-1.5"><i className={variant.icon || option.icon} aria-hidden="true" />{variantTitle}</span>
        <span>{variant.format}</span>
      </div>
    );

    const phoneStatus = (
      <div className="flex h-5 items-center justify-between px-3 text-[9px] font-semibold text-white/75">
        <span>9:41</span>
        <span className="h-1 w-12 rounded-full bg-white/30" aria-hidden="true" />
        <span className="inline-flex items-center gap-1">
          <i className="ri-signal-wifi-line" aria-hidden="true" />
          <i className="ri-battery-2-charge-line" aria-hidden="true" />
        </span>
      </div>
    );

    const phoneFrame = (children: ReactNode, tone: 'dark' | 'light' = 'dark') => (
      <section className="w-fit">
        {labelRow}
        <div className="rounded-[1.7rem] border-[7px] border-foreground-950 bg-foreground-950 p-1 shadow-xl">
          <div className={`aspect-[9/16] w-[250px] overflow-hidden rounded-[1.15rem] ${tone === 'dark' ? 'bg-[#05080a] text-white' : 'bg-white text-foreground-950'}`}>
            {phoneStatus}
            {children}
          </div>
        </div>
      </section>
    );

    if (previewDevice === 'mobile') {
      if (isInstagramFeed) {
        return phoneFrame(
          <div className="px-3 pb-3 pt-2">
            <div className="mb-3 rounded-lg bg-white/[0.07] p-2">
              <span className="block h-2 w-24 rounded-full bg-white/15" />
              <span className="mt-1.5 block h-2 w-36 rounded-full bg-white/10" />
            </div>
            <div className="mb-2 flex items-center gap-2">
              <img src={AS_PROFILE_AVATAR} alt="" className="h-7 w-7 rounded-full object-cover" />
              <div className="min-w-0 flex-1">
                <span className="block h-2.5 w-24 rounded-full bg-white/70" />
                <span className="mt-1 block h-2 w-16 rounded-full bg-white/25" />
              </div>
              <i className="ri-more-fill text-white/80" aria-hidden="true" />
            </div>
            <div className="mx-auto w-full overflow-hidden rounded-md bg-black">{creative}</div>
            <div className="mt-2 flex items-center justify-between text-lg text-white">
              <span className="flex items-center gap-3">
                <i className="ri-heart-line" aria-hidden="true" />
                <i className="ri-chat-3-line" aria-hidden="true" />
                <i className="ri-send-plane-line" aria-hidden="true" />
              </span>
              <i className="ri-bookmark-line" aria-hidden="true" />
            </div>
            <div className="mt-2 space-y-1.5">
              <span className="block h-2 w-44 rounded-full bg-white/35" />
              <span className="block h-2 w-32 rounded-full bg-white/18" />
            </div>
            <div className="mt-4 rounded-lg bg-white/[0.07] p-2">
              <span className="block h-2 w-28 rounded-full bg-white/15" />
              <span className="mt-1.5 block h-2 w-40 rounded-full bg-white/10" />
            </div>
          </div>,
        );
      }

      if (isVertical) {
        return (
          <section className="w-fit">
            {labelRow}
            <div className="rounded-[1.7rem] border-[7px] border-foreground-950 bg-foreground-950 p-1 shadow-xl">
              <div className="relative aspect-[9/16] w-[250px] overflow-hidden rounded-[1.15rem] bg-foreground-950">
                {renderCreative(true)}
                {isStory && (
                  <div className="pointer-events-none absolute inset-x-3 top-3 z-30">
                    <div className="flex items-center justify-between text-[10px] font-semibold text-white drop-shadow">
                      <span className="inline-flex items-center gap-1.5"><img src={AS_PROFILE_AVATAR} alt="" className="h-5 w-5 rounded-full object-cover" />asnoticias.es</span>
                      <i className="ri-close-line text-lg" aria-hidden="true" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      }

      return phoneFrame(
        <div className="bg-white px-3 pb-4 pt-3">
          <div className="mb-2 flex items-center gap-2">
            <img src={AS_PROFILE_AVATAR} alt="" className="h-7 w-7 rounded-full object-cover" />
            <div className="flex-1">
              <span className="block h-2.5 w-24 rounded-full bg-background-200" />
              <span className="mt-1 block h-2 w-16 rounded-full bg-background-100" />
            </div>
          </div>
          <div className={mobileSizeClass}>{creative}</div>
          <div className="mt-3 space-y-1.5">
            <span className="block h-2 w-40 rounded-full bg-background-200" />
            <span className="block h-2 w-28 rounded-full bg-background-100" />
          </div>
        </div>,
        'light',
      );
    }

    return (
      <section className={variant.format === '9:16' ? 'w-[238px] max-w-full' : 'w-fit max-w-full'}>
        {labelRow}
        <div className="overflow-hidden rounded-2xl border border-background-200 bg-white shadow-xl">
          <div className="flex h-8 items-center gap-2 border-b border-background-200 bg-white px-3">
            <span className="h-2.5 w-2.5 rounded-full bg-red-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-yellow-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
            <span className="ml-2 flex min-w-0 flex-1 items-center justify-center rounded-full bg-background-100 px-3 py-1 text-[10px] font-semibold text-foreground-400">
              asnoticias.es
            </span>
          </div>
          <div className="flex justify-center bg-background-50 p-3">
            {isInstagramFeed ? (
              <div className="w-[300px] rounded-xl bg-[#05080a] p-3 text-white">
                <div className="mb-2 flex items-center gap-2">
                  <img src={AS_PROFILE_AVATAR} alt="" className="h-7 w-7 rounded-full object-cover" />
                  <span className="h-2.5 w-28 rounded-full bg-white/65" />
                </div>
                {creative}
                <div className="mt-2 flex items-center justify-between text-base">
                  <span className="flex gap-3"><i className="ri-heart-line" /><i className="ri-chat-3-line" /><i className="ri-send-plane-line" /></span>
                  <i className="ri-bookmark-line" />
                </div>
              </div>
            ) : (
              <div className={sizeClass}>{creative}</div>
            )}
          </div>
        </div>
      </section>
    );
  };

  const renderSocialCreative = (option: PreviewOption) => {
    const variants = socialVariantsForPreview(option.value);
    return (
      <div className="mx-auto flex max-w-6xl flex-wrap items-start justify-center gap-4">
        {variants.map((variant) => (
          <div key={`${option.value}-${variant.label}-${variant.format}`}>
            {renderSocialCreativeVariant(option, variant)}
          </div>
        ))}
      </div>
    );
  };

  const renderPreviewContent = () => {
    const isMobilePreview = previewDevice === 'mobile';
    if (previewMode === 'article') return renderArticlePreview(isMobilePreview);
    if (previewMode === 'home') return renderFixedPortalPreview('home', isMobilePreview);
    if (previewMode === 'reading') return renderFixedPortalPreview('article', isMobilePreview);
    if (selectedPreviewOption?.group === 'social') {
      return isMobilePreview ? renderSocialCreative(selectedPreviewOption) : renderArticlePreview(false);
    }
    return renderArticlePreview(false);
  };

  const loginGate = (
    <section className="mx-auto w-full max-w-[1120px] px-4 py-10 md:px-6">
      <div className="grid w-full items-center gap-10 lg:grid-cols-[0.95fr_1.05fr]">
        <div>
          <p className="text-sm font-semibold text-[#087ea4]">Publicidad local</p>
          <h1 className="mt-4 max-w-2xl font-heading text-4xl font-bold leading-tight text-foreground-950 md:text-6xl">
            Tu marca donde la gente de la zona ya está mirando.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-foreground-600">
            Llega a lectores de Archena, el Valle de Ricote y la Región de Murcia en el momento en que se informan, eligen planes, descubren comercios y toman decisiones cercanas.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button type="button" onClick={() => openAuth('signup')} className="inline-flex h-11 items-center justify-center rounded-full bg-foreground-950 px-6 text-sm font-semibold text-white transition hover:bg-foreground-800">
              Comenzar
            </button>
          </div>
        </div>
        <div className="rounded-[28px] border border-background-200 bg-white p-6 shadow-sm md:p-8">
          <div className="flex items-start justify-between gap-6">
            <div>
              <p className="text-sm font-semibold text-foreground-500">Para marcas, comercios y eventos</p>
              <h2 className="mt-2 font-heading text-3xl font-bold text-foreground-950">Visibilidad útil, no ruido</h2>
            </div>
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#087ea4] text-xl text-white">
              <i className="ri-megaphone-line" />
            </span>
          </div>
          <div className="mt-8 grid gap-4">
            {[
              ['Público local', 'Vecinos, familias, profesionales y comercios que siguen lo que pasa cerca y confían en la información de proximidad.'],
              ['Contexto adecuado', 'Elige territorio y temática para aparecer junto a contenidos compatibles con tu negocio, servicio o iniciativa.'],
              ['Marca, campaña o evento', 'Da visibilidad a una apertura, una promoción, una cita cultural, un servicio local o una acción comercial concreta.'],
              ['Control transparente', 'Desde tu cuenta ves estado, entregas, impresiones, clics, pagos y contrato con una trazabilidad clara de la campaña.'],
            ].map(([title, text]) => (
              <div key={title} className="flex gap-4 border-t border-background-200 pt-4 first:border-t-0 first:pt-0">
                <i className="ri-check-line mt-0.5 text-lg text-[#087ea4]" />
                <p className="text-sm leading-6 text-foreground-600">
                  <strong className="block text-foreground-950">{title}</strong>
                  {text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <div className="min-h-screen bg-background-50">
      <header><Navbar /></header>
      {!authReady ? (
        <main className="flex min-h-[100dvh] items-center justify-center pt-16">
          <div className="flex items-center gap-3 text-sm font-semibold text-foreground-500">
            <i className="ri-loader-4-line animate-spin text-[#087ea4]" />
            Cargando contratación...
          </div>
        </main>
      ) : !session ? (
        <main className="grid min-h-[100dvh] place-items-center pt-[5.5rem]">
          {loginGate}
        </main>
      ) : (
        <main className="min-h-[100dvh] px-4 pb-16 pt-28 md:px-6">
          <section ref={advertisingFlowRef} className="mx-auto max-w-[1180px]">
            <div className="grid min-h-[calc(100dvh-7rem)] items-stretch gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
              <form onSubmit={submit} className="min-w-0">
                <div className="mb-8 overflow-x-auto">
                  <ol className="flex min-w-[540px] items-center px-2">
                    {steps.map((item, index) => {
                      const active = step === item.id;
                      const done = item.id < step;
                      return (
                        <li key={item.id} className="flex flex-1 items-center last:flex-none">
                          <button
                            type="button"
                            onClick={() => {
                              if (item.id <= step || validateStep()) setStep(item.id);
                            }}
                            className={`flex items-center gap-2 whitespace-nowrap py-1 pr-2 text-[11px] font-medium transition ${
                              active || done ? 'text-foreground-950' : 'text-foreground-400 hover:text-foreground-700'
                            }`}
                          >
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-4 transition ${
                                active
                                  ? 'bg-foreground-950 text-white ring-foreground-950/10'
                                  : done
                                    ? 'bg-emerald-500 text-white ring-emerald-500/10'
                                    : 'bg-background-200 text-transparent ring-background-100'
                              }`}
                            >
                              {done && (
                                <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" aria-hidden="true">
                                  <path d="M3.5 8.2 6.6 11.1 12.5 4.9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              )}
                            </span>
                            {item.label}
                          </button>
                          {index < steps.length - 1 && (
                            <span className={`mx-2 h-px flex-1 ${done ? 'bg-emerald-500/45' : 'bg-background-200'}`} />
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>

                {step === 0 && (
                  <section className="rounded-2xl border border-background-200 bg-white p-5 md:p-7">
                    <div className="mb-6">
                      <h2 className="font-heading text-2xl font-bold text-foreground-950">Identidad</h2>
                      <p className="mt-2 text-sm leading-6 text-foreground-500">Define quién contrata y con qué nombre debe aparecer la marca.</p>
                    </div>
                    <div className="mb-5 grid gap-3 sm:grid-cols-2">
                      {[
                        { value: 'company', label: 'Empresa', icon: 'ri-building-4-line', text: 'Para marcas, comercios, sociedades y profesionales.' },
                        { value: 'individual', label: 'Particular', icon: 'ri-user-3-line', text: 'Para una contratación a título personal.' },
                      ].map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setBuyerType(option.value as BuyerType)}
                          className={`rounded-xl p-4 text-left ring-1 transition ${
                            buyerType === option.value
                              ? 'bg-[#087ea4]/5 text-foreground-950 ring-[#087ea4]'
                              : 'bg-background-100 text-foreground-600 ring-transparent hover:bg-background-150 hover:text-foreground-950 hover:ring-[#087ea4]/40'
                          }`}
                        >
                          <span className="flex items-center gap-2 text-sm font-medium">
                            <i className={`${option.icon} text-base text-[#087ea4]`} />
                            {option.label}
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-foreground-500">{option.text}</span>
                        </button>
                      ))}
                    </div>
                    {buyerType && (
                      <div className="grid gap-4 md:grid-cols-2">
                        <InputField
                          label={buyerType === 'company' ? 'Razón social' : 'Nombre completo'}
                          value={legalName}
                          onChange={setLegalName}
                          placeholder={buyerType === 'company' ? 'Ej. Artaly Energy S.L.' : 'Ej. María García López'}
                          required
                        />
                        <InputField
                          label={buyerType === 'company' ? 'Nombre comercial' : 'Nombre visible'}
                          value={tradeName}
                          onChange={(value) => setTradeName(value.slice(0, BRAND_VISIBLE_MAX_LENGTH))}
                          placeholder={buyerType === 'company' ? 'Ej. Artaly Energy' : 'Ej. María García / Comercio local'}
                          maxLength={BRAND_VISIBLE_MAX_LENGTH}
                          showCounter
                          required
                        />
                        <InputField
                          label="ID number"
                          value={taxId}
                          onChange={setTaxId}
                          placeholder="Ej. B12345678 / 12345678Z"
                          className="md:col-span-2"
                          required
                        />
                      </div>
                    )}
                  </section>
                )}

                {step === 1 && (
                  <section className="rounded-2xl border border-background-200 bg-white p-5 md:p-7">
                    <div className="mb-6">
                      <h2 className="font-heading text-2xl font-bold text-foreground-950">Contacto</h2>
                      <p className="mt-2 text-sm leading-6 text-foreground-500">A quién contactamos para revisar, facturar o resolver cualquier incidencia.</p>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      {buyerType === 'company' && (
                        <InputField label="Persona de contacto" value={contactName} onChange={setContactName} placeholder="Nombre y apellidos" required />
                      )}
                      <InputField label="Email" type="email" value={billingEmail} onChange={setBillingEmail} placeholder="facturacion@ejemplo.com" className={buyerType === 'company' ? '' : 'md:col-span-2'} required />
                      <label className="block md:col-span-2">
                        <span className="mb-1.5 block text-xs font-semibold text-foreground-500">Teléfono</span>
                        <div className="flex rounded-lg bg-background-100 ring-1 ring-transparent transition focus-within:bg-white focus-within:ring-[#087ea4]">
                          <div ref={phoneCountryMenuRef} className="relative shrink-0">
                            <button
                              type="button"
                              onClick={() => setPhoneCountryOpen((current) => !current)}
                              className="flex h-11 min-w-[92px] items-center justify-center gap-1 rounded-l-lg px-2 text-sm font-semibold text-foreground-900 outline-none hover:bg-background-200/70"
                              aria-label="Seleccionar país del teléfono"
                              aria-expanded={phoneCountryOpen}
                            >
                              <span>{phoneCountry.flag}</span>
                              <span>{phoneCountry.dial}</span>
                              <i className="ri-arrow-down-s-line text-foreground-400" aria-hidden="true" />
                            </button>
                            {phoneCountryOpen && (
                              <div className="absolute left-0 top-[calc(100%+8px)] z-[90] w-[320px] max-w-[calc(100vw-48px)] overflow-hidden rounded-xl border border-background-200 bg-white shadow-2xl">
                                <div className="border-b border-background-200 p-2">
                                  <input
                                    value={phoneCountrySearch}
                                    onChange={(event) => setPhoneCountrySearch(event.target.value)}
                                    placeholder="Buscar país o prefijo"
                                    className="h-9 w-full rounded-lg bg-background-100 px-3 text-sm outline-none focus:bg-white"
                                    autoFocus
                                  />
                                </div>
                                <div className="max-h-64 overflow-y-auto py-1">
                                  {filteredPhoneCountries.length ? filteredPhoneCountries.map((item) => (
                                    <button
                                      key={item.iso}
                                      type="button"
                                      onClick={() => selectPhoneCountry(item)}
                                      className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm ${item.iso === phoneCountry.iso ? 'bg-[#087ea4]/10 text-[#075f7b]' : 'text-foreground-800 hover:bg-background-100'}`}
                                    >
                                      <span className="min-w-0 truncate">
                                        <span className="mr-2">{item.flag}</span>
                                        {item.name}
                                      </span>
                                      <span className="shrink-0 font-semibold text-foreground-500">{item.dial}</span>
                                    </button>
                                  )) : (
                                    <p className="px-3 py-4 text-sm text-foreground-500">No se encontró ningún país.</p>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                          <input
                            inputMode="numeric"
                            value={maskedPhone}
                            onChange={(event) => setPhone(onlyDigits(event.target.value, phoneCountry.maxDigits))}
                            placeholder={phonePlaceholder(phoneCountry)}
                            className="min-w-0 flex-1 rounded-r-lg bg-transparent px-3 text-sm text-foreground-900 outline-none placeholder:text-foreground-300"
                            required
                          />
                        </div>
                      </label>
                    </div>
                  </section>
                )}

                {step === 2 && (
                  <section className="rounded-2xl border border-background-200 bg-white p-5 md:p-7">
                    <div className="mb-6">
                      <h2 className="font-heading text-2xl font-bold text-foreground-950">Dirección fiscal</h2>
                      <p className="mt-2 text-sm leading-6 text-foreground-500">Datos necesarios para factura y contrato.</p>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold text-foreground-500">País</span>
                        <select
                          value={addressCountry.iso}
                          onChange={(event) => {
                            const nextCountry = countries.find((item) => item.iso === event.target.value) || defaultCountry;
                            setAddressCountry(nextCountry);
                            setProvince('');
                            setPostalCode('');
                            setCity('');
                          }}
                          required
                          className="h-11 w-full rounded-lg bg-background-100 px-3 text-sm text-foreground-900 outline-none ring-1 ring-transparent transition focus:bg-white focus:ring-[#087ea4]"
                        >
                          {countries.map((item) => (
                            <option key={item.iso} value={item.iso}>{item.name}</option>
                          ))}
                        </select>
                      </label>
                      <InputField
                        label="Código postal"
                        value={postalCode}
                        onChange={(value) => setPostalCode(isSpanishAddress ? value.replace(/\D/g, '').slice(0, 5) : value.slice(0, 16))}
                        placeholder="Código postal"
                        autoComplete="postal-code"
                        required
                      />
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold text-foreground-500">{isSpanishAddress ? 'Provincia' : 'Provincia / región'}</span>
                        {isSpanishAddress ? (
                          <select
                            value={province}
                            onChange={(event) => setProvince(event.target.value)}
                            required
                            className="h-11 w-full rounded-lg bg-background-100 px-3 text-sm text-foreground-900 outline-none ring-1 ring-transparent transition focus:bg-white focus:ring-[#087ea4]"
                          >
                            <option value="" disabled>Selecciona provincia</option>
                            {spanishProvinceOptions.map((item) => (
                              <option key={item} value={item}>{item}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={province}
                            onChange={(event) => setProvince(event.target.value)}
                            required
                            placeholder="Provincia o región"
                            autoComplete="address-level1"
                            className="h-11 w-full rounded-lg bg-background-100 px-3 text-sm text-foreground-900 outline-none ring-1 ring-transparent transition placeholder:text-foreground-300 focus:bg-white focus:ring-[#087ea4]"
                          />
                        )}
                      </label>
                      <InputField label="Ciudad" value={city} onChange={setCity} placeholder="Ciudad" autoComplete="address-level2" required />
                      <InputField label="Dirección fiscal" value={billingAddress} onChange={setBillingAddress} placeholder="Dirección fiscal" autoComplete="street-address" className="md:col-span-2" required />
                    </div>
                  </section>
                )}

                {step === 3 && (
                  <section className="rounded-2xl border border-background-200 bg-white p-5 md:p-7">
                    <div className="mb-6">
                      <h2 className="font-heading text-2xl font-bold text-foreground-950">Campaña</h2>
                      <p className="mt-2 text-sm leading-6 text-foreground-500">Elige si quieres presencia por contexto editorial o reservar un espacio visual fijo del portal.</p>
                    </div>
                    <div className="mb-6 grid gap-3 md:grid-cols-2">
                      {[
                        {
                          value: 'contextual',
                          icon: 'ri-node-tree',
                          title: 'Contextual',
                          text: 'Aparece en artículos compatibles por categoría, territorio y revisión editorial.',
                        },
                        {
                          value: 'fixed',
                          icon: 'ri-layout-5-line',
                          title: 'Espacio fijo',
                          text: 'Aparece en una posición destacada del portal durante el periodo contratado.',
                        },
                      ].map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => toggleProductType(option.value as AdvertisingProductType)}
                          className="rounded-xl bg-background-100 p-4 text-left text-foreground-650 transition hover:bg-background-200"
                        >
                          <span className="flex items-center gap-2 text-sm font-medium">
                            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
                              productTypes.includes(option.value as AdvertisingProductType)
                                ? 'bg-emerald-500 text-white'
                                : 'bg-white text-transparent ring-1 ring-background-300'
                            }`}>
                              <i className="ri-check-line text-sm" aria-hidden="true" />
                            </span>
                            <i className={`${option.icon} text-base text-[#087ea4]`} />
                            {option.title}
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-foreground-500">{option.text}</span>
                        </button>
                      ))}
                    </div>
                    {hasFixedProduct && (
                      <div className="mb-6">
                        <div className="mb-3 flex items-center justify-between">
                          <span className="text-xs font-semibold text-foreground-500">Espacios</span>
                          <button type="button" onClick={() => setPremiumPlacements(['home', 'article'])} className="text-xs font-semibold text-foreground-400 hover:text-[#087ea4]">Restaurar</button>
                        </div>
                        <div className="grid gap-3 md:grid-cols-2">
                          {premiumPlacementOptions.map((option) => (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() => togglePremiumPlacement(option.value)}
                              className="rounded-xl bg-background-100 p-4 text-left text-foreground-650 transition hover:bg-background-200"
                            >
                              <span className="flex items-center justify-between gap-3">
                                <span className="flex min-w-0 items-center gap-3">
                                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
                                    premiumPlacements.includes(option.value)
                                      ? 'bg-emerald-500 text-white'
                                      : 'bg-white text-transparent ring-1 ring-background-300'
                                  }`}>
                                    <i className="ri-check-line text-sm" aria-hidden="true" />
                                  </span>
                                  <span className="text-sm font-semibold text-foreground-950">{option.label}</span>
                                </span>
                              </span>
                              <span className="mt-2 block text-xs leading-5 text-foreground-500">{option.description}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
	                    <div className="mb-6">
	                      <span className="mb-2 block text-xs font-semibold text-foreground-500">Periodo</span>
	                      <div className="grid gap-3 md:grid-cols-2">
	                        <CalendarDateField label="Entrada" min={firstAvailableStartDate} value={startDate} onChange={updateStartDate} />
	                        <CalendarDateField label="Salida" min={addDays(startDate, 7)} max={addDays(startDate, 365)} value={endDate} onChange={updateEndDate} />
	                      </div>
	                      {dateRangeIsValid && durationDiscountPct(days) > 0 && (
	                        <div className="mt-3 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white">
	                          <i className="ri-price-tag-3-line" aria-hidden="true" />
	                          -{durationDiscountPct(days)}%
	                        </div>
	                      )}
                    </div>
	                    {hasContextualProduct && (
	                      <>
	                        <div>
	                          <div className="mb-3 flex items-center justify-between">
	                            <span className="text-xs font-semibold text-foreground-500">Categorías</span>
	                            <div className="flex items-center gap-3">
	                              <button type="button" onClick={selectAllCategories} className="inline-flex items-center gap-1 text-xs font-semibold text-foreground-400 hover:text-foreground-950"><i className="ri-check-double-line" aria-hidden="true" />Todo</button>
	                              <button type="button" onClick={() => setSelectedCategories([])} className="inline-flex items-center gap-1 text-xs font-semibold text-foreground-400 hover:text-foreground-950"><i className="ri-close-circle-line" aria-hidden="true" />Limpiar</button>
	                            </div>
	                          </div>
	                          <div className="flex flex-wrap gap-2">
	                            {categories.map((category) => (
	                              <ToggleChip key={category.slug} label={category.label} active={selectedCategories.includes(category.slug)} onClick={() => toggleCategory(category.slug)} />
	                            ))}
	                          </div>
	                        </div>
	                        <div className="mt-7">
	                          <div className="mb-3 flex items-center justify-between">
	                            <span className="text-xs font-semibold text-foreground-500">Territorios</span>
	                            <div className="flex items-center gap-3">
	                              <button type="button" onClick={selectAllTerritories} className="inline-flex items-center gap-1 text-xs font-semibold text-foreground-400 hover:text-foreground-950"><i className="ri-check-double-line" aria-hidden="true" />Todo</button>
	                              <button type="button" onClick={() => setSelectedTerritories([])} className="inline-flex items-center gap-1 text-xs font-semibold text-foreground-400 hover:text-foreground-950"><i className="ri-close-circle-line" aria-hidden="true" />Limpiar</button>
	                            </div>
	                          </div>
	                          <div className="flex flex-wrap gap-2">
	                            {territories.map((territory) => (
                              <ToggleChip key={territory} label={territory} active={selectedTerritories.includes(territory)} onClick={() => toggleTerritory(territory)} />
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </section>
                )}

                {step === 4 && (
                  <section className="rounded-2xl border border-background-200 bg-white p-5 md:p-7">
                    <div className="mb-6">
                      <h2 className="font-heading text-2xl font-bold text-foreground-950">Creatividad</h2>
                      <p className="mt-2 text-sm leading-6 text-foreground-500">
                        {hasFixedProduct
                          ? 'Logo, frase, destino y arte visual para los espacios reservados.'
                          : 'Logo, frase corta y destino que aparecerán en web y piezas sociales compatibles.'}
                      </p>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      <InputField
                        label="Marca visible"
                        value={tradeName}
                        onChange={(value) => setTradeName(value.slice(0, BRAND_VISIBLE_MAX_LENGTH))}
                        placeholder="Ej. Artaly Energy"
                        maxLength={BRAND_VISIBLE_MAX_LENGTH}
                        showCounter
                        required
                      />
                      <InputField
                        label="Frase corta"
                        value={tagline}
                        onChange={(value) => setTagline(value.slice(0, SPONSOR_PHRASE_MAX_LENGTH))}
                        placeholder="Paga menos en tus suministros"
                        maxLength={SPONSOR_PHRASE_MAX_LENGTH}
                        showCounter
                        required
                      />
                    </div>
                    <div className="mt-4 grid gap-4">
                      <InputField label="Enlace de destino" type="url" value={targetUrl} onChange={setTargetUrl} placeholder="https://..." required />
                    </div>
                    <div className="mt-5">
                      <span className="mb-1.5 block text-xs font-semibold text-foreground-500">Logo</span>
                      {(!logoDataUrl || logoUploading) && (
                        <label className={`flex min-h-[150px] flex-col items-center justify-center rounded-xl border border-dashed border-background-300 bg-background-100 p-5 text-center transition hover:border-[#087ea4]/60 hover:bg-background-200/70 ${logoUploading ? 'cursor-progress' : 'cursor-pointer'}`}>
                          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-2xl text-[#087ea4] shadow-sm">
                            <i className={logoUploading ? 'ri-loader-4-line animate-spin' : 'ri-image-add-line'} />
                          </span>
                          <span className="mt-3 min-w-0">
                            <span className="block text-sm font-semibold text-foreground-900">
                              {logoUploading ? `Subiendo logo ${logoUploadProgress}%` : 'Upload logo para patrocinio'}
                            </span>
                            <span className="mx-auto mt-1 block max-w-sm text-xs leading-5 text-foreground-500">
                              Solo logo en PNG transparente, sin fondo blanco.
                            </span>
                          </span>
                          {logoUploading && (
                            <span className="mt-4 h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-white">
                              <span className="block h-full rounded-full bg-[#087ea4] transition-all" style={{ width: `${logoUploadProgress}%` }} />
                            </span>
                          )}
                          <input
                            type="file"
                            accept="image/png"
                            required={!logoDataUrl}
                            disabled={logoUploading}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (!file) return;
                              setStatus('idle');
                              setMessage('');
                              setLogoUploading(false);
                              setLogoUploadProgress(0);
                              if (file.type !== 'image/png') {
                                event.currentTarget.value = '';
                                setLogoName('');
                                setLogoDataUrl('');
                                setStatus('error');
                                setMessage('El logo debe ser un PNG transparente, sin fondo blanco.');
                                return;
                              }
                              setLogoName('');
                              setLogoDataUrl('');
                              setLogoUploading(true);
                              setLogoUploadProgress(1);
                              void readFileAsDataUrl(file, setLogoUploadProgress)
                                .then((dataUrl) => {
                                  setLogoDataUrl(dataUrl);
                                  setLogoName(file.name);
                                  setLogoUploadProgress(100);
                                })
                                .catch((error) => {
                                  setStatus('error');
                                  setMessage(error instanceof Error ? error.message : 'No se pudo leer el logo.');
                                })
                                .finally(() => setLogoUploading(false));
                            }}
                            className="sr-only"
                          />
                        </label>
                      )}
                      {!logoUploading && logoDataUrl && (
                        <div className="flex items-center justify-between gap-3 rounded-xl bg-background-100 px-4 py-3">
                          <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground-900">
                            <i className="ri-upload-cloud-2-fill shrink-0 text-lg text-emerald-600" aria-hidden="true" />
                            <span className="truncate">{logoName}</span>
                          </span>
                          <button type="button" onClick={() => setLogoDeleteOpen(true)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-400 transition hover:bg-red-50 hover:text-red-600" aria-label="Eliminar logo">
                            <i className="ri-delete-bin-line text-lg" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                    {needsHomeArt && (
                      <label className="mt-5 flex min-h-[96px] cursor-pointer items-center gap-4 rounded-xl bg-background-100 p-4 transition hover:bg-background-200/70">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-xl text-[#087ea4]">
                          <i className="ri-layout-top-line" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-foreground-800">{homeAdImageName || 'Upload arte Home 17:6'}</span>
                          <span className="mt-1 block text-xs leading-5 text-foreground-500">Formato recomendado: 1340 x 470 px.</span>
                        </span>
                        {homeAdImageDataUrl && <img src={homeAdImageDataUrl} alt="" className="h-16 w-28 rounded-lg bg-white object-cover" />}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/avif,image/svg+xml"
                          required={!homeAdImageDataUrl}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (!file) return;
                            setHomeAdImageName(file.name);
                            void readFileAsDataUrl(file).then(setHomeAdImageDataUrl).catch((error) => {
                              setStatus('error');
                              setMessage(error instanceof Error ? error.message : 'No se pudo leer la imagen del anuncio.');
                            });
                          }}
                          className="sr-only"
                        />
                      </label>
                    )}
                    {needsArticleArt && (
                      <label className="mt-5 flex min-h-[96px] cursor-pointer items-center gap-4 rounded-xl bg-background-100 p-4 transition hover:bg-background-200/70">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-xl text-[#087ea4]">
                          <i className="ri-article-line" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-foreground-800">{articleAdImageName || 'Upload arte lectura 1:1'}</span>
                          <span className="mt-1 block text-xs leading-5 text-foreground-500">Formato recomendado: 1000 x 1000 px.</span>
                        </span>
                        {articleAdImageDataUrl && <img src={articleAdImageDataUrl} alt="" className="h-16 w-16 rounded-lg bg-white object-cover" />}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/avif,image/svg+xml"
                          required={!articleAdImageDataUrl}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (!file) return;
                            setArticleAdImageName(file.name);
                            void readFileAsDataUrl(file).then(setArticleAdImageDataUrl).catch((error) => {
                              setStatus('error');
                              setMessage(error instanceof Error ? error.message : 'No se pudo leer la imagen del anuncio.');
                            });
                          }}
                          className="sr-only"
                        />
                      </label>
                    )}
                  </section>
                )}

                {step === 5 && (
                  <section className="rounded-2xl border border-background-200 bg-white p-5 md:p-7">
                    <div className="mb-6">
                      <h2 className="font-heading text-2xl font-bold text-foreground-950">Confirmación</h2>
                      <p className="mt-2 text-sm leading-6 text-foreground-500">Revisa el resumen antes de aceptar el contrato completo y pasar al pago seguro.</p>
                    </div>
                    <div className="grid gap-3 text-sm md:grid-cols-2">
                      {[
                        ['Contratante', legalName || 'Sin completar'],
                        ['Marca', tradeName || 'Sin completar'],
                        ['Producto', productSelectionLabel(productTypes)],
                        ['Email', billingEmail || 'Sin completar'],
	                        ['Teléfono', `${phoneCountry.dial} ${maskedPhone}`.trim()],
	                        ['Periodo', `${startDate} - ${endDate}`],
	                        ['Duración', `${days} días`],
	                        ['Importe', `${formatCurrency(price)} · IVA no incluido si procede`],
	                        ...(hasContextualProduct ? [
	                          ['Entrega mínima', `${minimumPosts} publicaciones con marca`],
	                          ['Alcance estimado', estimatedReach ? `${formatInteger(estimatedReach)} personas` : 'Sin datos suficientes'],
	                        ] : []),
	                        ...(hasContextualProduct ? [
	                          ['Categorías', selectedCategoryLabels.length ? selectedCategoryLabels.join(', ') : 'Todas si aplica'],
	                          ['Territorios', selectedTerritories.length ? selectedTerritories.join(', ') : 'General'],
	                        ] : []),
	                        ...(hasFixedProduct ? [
	                          ['Espacios', premiumPlacements.map((item) => item === 'home' ? 'Home' : 'Lectura').join(', ') || 'Sin completar'],
	                          ['Arte Home', needsHomeArt ? homeAdImageName || 'Sin completar' : 'No aplica'],
	                          ['Arte lectura', needsArticleArt ? articleAdImageName || 'Sin completar' : 'No aplica'],
	                        ] : []),
	                      ].map(([label, value]) => (
                        <div key={label} className="rounded-xl bg-background-100 p-4">
                          <p className="text-xs font-semibold text-foreground-400">{label}</p>
                          <p className="mt-1 break-words text-sm font-semibold text-foreground-900">{value}</p>
                        </div>
                      ))}
                    </div>
	                    <button type="button" onClick={openContractDrawer} className={`mt-5 flex w-full items-center justify-start gap-3 rounded-xl p-4 text-left text-sm font-semibold transition ${
	                      contractIsAccepted ? 'bg-emerald-50 text-emerald-800' : 'bg-background-100 text-foreground-700 hover:bg-background-200'
	                    }`}>
	                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition ${
	                        contractIsAccepted ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-background-300 bg-white text-transparent'
	                      }`}>
	                        <i className="ri-check-line text-sm" aria-hidden="true" />
	                      </span>
	                      <span>
	                        {contractIsAccepted
	                          ? 'Contrato aceptado'
	                          : 'Revisar y aceptar el contrato completo para poder pasar al pago.'}
	                      </span>
	                    </button>
                  </section>
                )}

                <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
                  <button type="button" onClick={() => setStep((current) => Math.max(0, current - 1))} disabled={step === 0} className="inline-flex h-11 items-center justify-center rounded-full border border-background-300 bg-white px-5 text-sm font-semibold text-foreground-700 transition hover:border-[#087ea4] hover:text-[#087ea4] disabled:cursor-not-allowed disabled:opacity-40">
                    Volver
                  </button>
                  {step < 5 ? (
                    <button type="button" onClick={goNext} className="inline-flex h-11 items-center justify-center rounded-full bg-foreground-950 px-5 text-sm font-semibold text-white transition hover:bg-foreground-800">
                      Continuar
                    </button>
                  ) : (
                    <button disabled={status === 'sending' || !canSubmit} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#087ea4] px-5 text-sm font-bold text-white transition hover:bg-[#066b8d] disabled:cursor-not-allowed disabled:opacity-50">
                      {status === 'sending' && <i className="ri-loader-4-line animate-spin" />}
                      Continuar al pago
                    </button>
                  )}
                </div>
              </form>

              <aside ref={summaryRailRef} className="relative">
                <div ref={summaryCardRef} className="sticky top-24 rounded-2xl border border-background-200 bg-white p-5 shadow-sm" style={summaryStyle}>
                  <p className="text-xs font-semibold text-foreground-400">Resumen</p>
                  <p className="mt-4 font-heading text-4xl font-bold text-foreground-950">{formatCurrency(price)}</p>
                  <p className="mt-1 text-xs font-semibold text-foreground-400">IVA no incluido si procede</p>
                  <div className="mt-5 space-y-3 text-sm text-foreground-600">
                    <p className="flex justify-between gap-4"><span>Producto</span><strong className="text-right text-foreground-950">{productSelectionLabel(productTypes)}</strong></p>
                    <p className="flex justify-between gap-4"><span>Periodo</span><strong className="text-right text-foreground-950">{startDate} - {endDate}</strong></p>
                    <p className="flex justify-between gap-4"><span>Duración</span><strong className="text-foreground-950">{days} días</strong></p>
                    {hasContextualProduct && (
                      <>
                        <p className="flex justify-between gap-4"><span>Categorías</span><strong className="text-right text-foreground-950">{selectedCategories.length || 'Todas si aplica'}</strong></p>
                        <p className="flex justify-between gap-4"><span>Territorios</span><strong className="text-right text-foreground-950">{selectedTerritories.length || 'General'}</strong></p>
                      </>
                    )}
	                    {hasFixedProduct && (
	                      <p className="flex justify-between gap-4"><span>Espacios</span><strong className="text-right text-foreground-950">{premiumPlacements.map((item) => item === 'home' ? 'Home' : 'Lectura').join(' + ') || 'Sin completar'}</strong></p>
	                    )}
	                    {hasContextualProduct && (
	                      <>
	                        <p className="flex justify-between gap-4"><span>Artículos patrocinados</span><strong className="text-right text-foreground-950">{minimumPosts} mínimos</strong></p>
	                        <p className="flex justify-between gap-4"><span>Alcance estimado</span><strong className="text-right text-foreground-950">{estimatedReach ? `${formatInteger(estimatedReach)} personas` : 'Sin datos'}</strong></p>
	                      </>
	                    )}
	                    <p className="flex justify-between gap-4"><span>Estado inicial</span><strong className="text-right text-foreground-950">Pago + revisión</strong></p>
	                  </div>
	                  {hasContextualProduct && (
	                    <div className="mt-4">
	                      <span className="mb-1.5 block text-[11px] font-semibold text-foreground-500">Mínimo contratado</span>
	                      <div className="flex w-full items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold leading-5 text-emerald-900">
	                        <i className="ri-verified-badge-line text-sm text-emerald-600" aria-hidden="true" />
	                        {minimumPosts} artículos patrocinados
	                      </div>
	                    </div>
	                  )}
	                  <button type="button" onClick={openPreviewBoard} className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-foreground-950 px-4 text-sm font-semibold text-white transition hover:bg-foreground-800">
	                    <i className="ri-eye-line" />
	                    Preview
	                  </button>
	                </div>
	              </aside>
            </div>
          </section>
        </main>
      )}
      {logoDeleteOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-foreground-950/55 px-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="logo-delete-title">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-center shadow-2xl">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-xl text-red-600">
              <i className="ri-delete-bin-line" aria-hidden="true" />
            </span>
            <h2 id="logo-delete-title" className="mt-4 font-heading text-xl font-bold text-foreground-950">Eliminar logo</h2>
            <p className="mt-2 text-sm leading-6 text-foreground-500">
              Se quitará el archivo cargado y podrás subir otro logo.
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button type="button" onClick={() => setLogoDeleteOpen(false)} className="inline-flex h-10 items-center justify-center rounded-full bg-background-100 px-4 text-sm font-semibold text-foreground-700 transition hover:bg-background-200">
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogoDataUrl('');
                  setLogoName('');
                  setLogoUploadProgress(0);
                  setLogoDeleteOpen(false);
                  setStatus('idle');
                  setMessage('');
                }}
                className="inline-flex h-10 items-center justify-center rounded-full bg-red-600 px-4 text-sm font-semibold text-white transition hover:bg-red-700"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
      {previewOpen && (
        <div
          className={`fixed inset-0 z-[115] flex flex-col bg-white transition-opacity duration-300 ease-out ${previewVisible ? 'opacity-100' : 'opacity-0'}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="advertising-preview-title"
        >
          <div className="sticky top-0 z-10 border-b border-background-200 bg-white/95 backdrop-blur">
            <div className="flex items-center justify-between gap-4 px-4 py-4 md:px-8">
              <div className="min-w-0">
                <h2 id="advertising-preview-title" className="truncate font-heading text-xl font-bold text-foreground-950 md:text-2xl">Preview de campaña</h2>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <div className="relative grid h-11 w-[96px] grid-cols-2 rounded-full bg-background-100 p-1">
                  <span
                    className={`absolute left-1 top-1 h-9 w-11 rounded-full bg-foreground-950 shadow-sm transition-transform duration-300 ease-out ${previewDevice === 'mobile' ? 'translate-x-11' : 'translate-x-0'}`}
                    aria-hidden="true"
                  />
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`relative z-10 flex h-9 items-center justify-center rounded-full text-base transition ${previewDevice === 'desktop' ? 'text-white' : 'text-foreground-500 hover:text-foreground-950'}`}
                    aria-label="Ver desktop"
                  >
                    <i className="ri-computer-line" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`relative z-10 flex h-9 items-center justify-center rounded-full text-base transition ${previewDevice === 'mobile' ? 'text-white' : 'text-foreground-500 hover:text-foreground-950'}`}
                    aria-label="Ver mobile"
                  >
                    <i className="ri-smartphone-line" aria-hidden="true" />
                  </button>
                </div>
                <button type="button" onClick={closePreviewBoard} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-background-100 text-xl text-foreground-600 transition hover:bg-background-200 hover:text-foreground-950" aria-label="Cerrar preview">
                  <i className="ri-close-line" />
                </button>
              </div>
            </div>
            <div className="space-y-3 px-4 pb-4 md:px-8">
              {contextualPreviewOptions.length > 0 && fixedPreviewOptions.length > 0 && (
                <div className="inline-flex rounded-full bg-background-100 p-1">
                  {[
                    { key: 'contextual' as const, label: 'Patrocinio', icon: 'ri-hand-heart-line', options: contextualPreviewOptions },
                    { key: 'fixed' as const, label: 'Fijo', icon: 'ri-layout-5-line', options: fixedPreviewOptions },
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setPreviewMode(item.options[0]?.value || 'article')}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${
                        activePreviewStyle === item.key
                          ? 'bg-foreground-950 text-white shadow-sm'
                          : 'text-foreground-500 hover:text-foreground-950'
                      }`}
                    >
                      <i className={item.icon} aria-hidden="true" />
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="overflow-x-auto">
                <div className="flex min-w-max gap-2">
                {visiblePreviewOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setPreviewMode(option.value)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${
                      previewMode === option.value
                        ? 'bg-foreground-950 text-white'
                        : 'bg-background-100 text-foreground-600 opacity-80 hover:bg-background-200 hover:text-foreground-950 hover:opacity-100'
                    }`}
                  >
                    <i className={option.icon} aria-hidden="true" />
                    {option.label}
                  </button>
                ))}
                </div>
              </div>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-background-50 px-4 py-4 md:px-8">
            {renderPreviewContent()}
          </div>
        </div>
      )}
      {contractOpen && (
        <div className={`fixed inset-0 z-[120] bg-foreground-950/55 backdrop-blur-sm transition-opacity duration-200 ${contractPanelVisible ? 'opacity-100' : 'opacity-0'}`} role="dialog" aria-modal="true" aria-labelledby="advertising-contract-title">
          <div className={`ml-auto flex h-full w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl transition-transform duration-300 ease-out ${contractPanelVisible ? 'translate-x-0' : 'translate-x-full'}`}>
            <div className="flex items-start justify-between gap-4 border-b border-background-200 p-5">
              <div>
                <h2 id="advertising-contract-title" className="font-heading text-2xl font-bold text-foreground-950">Contrato publicitario AS Noticias</h2>
                <p className="mt-1 text-xs text-foreground-500">Lectura completa antes de aceptar y pasar al pago.</p>
              </div>
              <button type="button" onClick={closeContractDrawer} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-background-100 text-xl text-foreground-600 transition hover:bg-background-200 hover:text-foreground-950" aria-label="Cerrar contrato">
                <i className="ri-close-line" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5 md:p-7">
              <div className="mb-6 grid gap-3 rounded-xl bg-background-100 p-4 text-sm md:grid-cols-2">
                <p><strong className="text-foreground-950">Anunciante:</strong> {legalName || 'Sin completar'}</p>
                <p><strong className="text-foreground-950">Marca:</strong> {tradeName || 'Sin completar'}</p>
                <p><strong className="text-foreground-950">ID:</strong> {normalizeTaxId(taxId) || 'Sin completar'}</p>
                <p><strong className="text-foreground-950">Email:</strong> {billingEmail || 'Sin completar'}</p>
	                <p><strong className="text-foreground-950">Producto:</strong> {productSelectionLabel(productTypes)}</p>
	                <p><strong className="text-foreground-950">Importe:</strong> {formatCurrency(price)}</p>
	                <p><strong className="text-foreground-950">Periodo:</strong> {startDate} - {endDate}</p>
	                <p><strong className="text-foreground-950">Duración:</strong> {days} días</p>
	                <p><strong className="text-foreground-950">Entrega mínima:</strong> {minimumPosts ? `${minimumPosts} publicaciones con marca` : 'No aplica'}</p>
	                <p><strong className="text-foreground-950">Alcance estimado:</strong> {estimatedReach ? `${formatInteger(estimatedReach)} personas` : 'Sin datos suficientes'}</p>
	              </div>
              <div className="space-y-5 text-sm leading-7 text-foreground-650">
                {contractSections.map(([title, body]) => (
                  <section key={title}>
                    <h3 className="font-heading text-lg font-bold text-foreground-950">{title}</h3>
                    <p className="mt-1 text-foreground-600">{body}</p>
                  </section>
                ))}
              </div>
            </div>
	            <div className="flex flex-col gap-3 border-t border-background-200 p-5 sm:flex-row sm:items-center sm:justify-end">
	              <button
                type="button"
                onClick={() => {
                  setAcceptedContract(true);
                  setAcceptedContractSignature(contractEditableSignature);
                  closeContractDrawer();
                }}
                className="inline-flex h-10 items-center justify-center rounded-full bg-foreground-950 px-4 text-sm font-semibold text-white transition hover:bg-foreground-800"
              >
                Aceptar contrato
              </button>
            </div>
	          </div>
	        </div>
	      )}
	      {message && (
	        <div
	          className={`fixed right-4 top-4 z-[160] flex max-w-[380px] items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold shadow-xl ${
	            status === 'error'
	              ? 'border-red-200 bg-red-50 text-red-700'
	              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
	          }`}
	          role="status"
	          aria-live="polite"
	        >
	          <i className={`${status === 'error' ? 'ri-error-warning-line' : 'ri-check-line'} text-lg`} aria-hidden="true" />
	          <span className="min-w-0 flex-1">{message}</span>
	          <button type="button" onClick={() => setMessage('')} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-black/5" aria-label="Cerrar aviso">
	            <i className="ri-close-line" aria-hidden="true" />
	          </button>
	        </div>
	      )}
	      <ReaderAuthModal open={authOpen} initialMode={authMode} onClose={() => setAuthOpen(false)} onAuthenticated={handleAuthenticated} />
	      <Footer />
	    </div>
  );
}
