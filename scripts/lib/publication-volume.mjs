// How many automatic articles may go out and when: active hours in Madrid, a daily
// cap, and a few extra slots for urgent news, which may also run outside active hours.
// Editors' own manual suggestions are not limited here.

const TIME_ZONE = 'Europe/Madrid';

// Same family of terms the radar uses to rank emergencies first.
const URGENT_PATTERN = /(muere|muerte|fallece|fallecid[oa]|muert[oa]s?\b|sin vida|cad[aá]ver|herid[oa]s? graves?|grave(?:mente)? herid[oa]|accidente|atropell|colisi[oó]n|incendio|explosi[oó]n|\b112\b|emergencia|evacua|alerta roja|alerta naranja|\bdana\b|inundaci[oó]n|riesgo extremo|desaparecid[oa])/i;

function readInt(value, fallback, min) {
  const parsed = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function readHours(value, fallback) {
  const match = String(value || '').trim().match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
  if (!match) return fallback;
  const start = Number(match[1]);
  const end = Number(match[2]);
  return start <= 23 && end <= 23 && start <= end ? [start, end] : fallback;
}

export function readVolumePolicy(env = process.env) {
  const [start, end] = readHours(env.EDITORIAL_ACTIVE_HOURS, [7, 23]);
  return {
    maxPerDay: readInt(env.EDITORIAL_DAILY_MAX_POSTS, 10, 1),
    urgentExtra: readInt(env.EDITORIAL_URGENT_EXTRA_POSTS, 3, 0),
    activeStart: start,
    activeEnd: end,
  };
}

export function madridHour(date = new Date()) {
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(date);
  return Number(hour);
}

export function isUrgentEditorialText(...parts) {
  return URGENT_PATTERN.test(parts.map((part) => String(part || '')).join(' '));
}

/**
 * How many automatic articles the day allows up to this Madrid hour (user rule 2026-12-15:
 * spread the daily cap over the active hours instead of spending it all in the morning).
 * The quota grows hour by hour and reaches the cap in the last hours; a slot not used in
 * one hour carries over to the next. With 10 a day from 7h to 23h: 1 at 7h, 2 at 9h, 5 at 14h, 10 at 22h.
 */
export function allowedByHour(policy, hour) {
  if (hour < policy.activeStart) return 0;
  if (hour > policy.activeEnd) return policy.maxPerDay;
  const span = policy.activeEnd - policy.activeStart + 1;
  return Math.min(policy.maxPerDay, Math.ceil((policy.maxPerDay * (hour - policy.activeStart + 1)) / span));
}

// First Madrid hour after this one with a free slot, or null if none is left today.
export function nextSlotHour(policy, { hour, publishedToday }) {
  for (let next = Math.max(hour + 1, policy.activeStart); next <= policy.activeEnd; next += 1) {
    if (allowedByHour(policy, next) > publishedToday) return next;
  }
  return null;
}

/**
 * open: any story may be published.
 * urgent_only: only urgent stories (outside active hours, daily cap reached, or this hour's share already used).
 * closed: nothing more today, urgent included.
 */
export function volumeMode(policy, { hour, publishedToday }) {
  if (publishedToday >= policy.maxPerDay + policy.urgentExtra) {
    return { mode: 'closed', reason: 'daily_cap_reached' };
  }
  if (hour < policy.activeStart || hour > policy.activeEnd) {
    return { mode: 'urgent_only', reason: 'outside_active_hours' };
  }
  if (publishedToday >= policy.maxPerDay) {
    return { mode: 'urgent_only', reason: 'daily_cap_reached' };
  }
  if (publishedToday >= allowedByHour(policy, hour)) {
    return { mode: 'urgent_only', reason: 'hourly_pace', nextHour: nextSlotHour(policy, { hour, publishedToday }) };
  }
  return { mode: 'open', reason: '' };
}

export function volumeReasonText(volume) {
  if (volume.reason === 'outside_active_hours') return 'fora do horário ativo';
  if (volume.reason === 'hourly_pace') return `a cota até esta hora já saiu${volume.nextHour != null ? ` (próxima vaga às ${volume.nextHour}h)` : ''}`;
  return 'limite diário atingido';
}

// Automatic articles already out today (Madrid calendar day).
export async function countAutomaticPostsToday(pool) {
  const { rows } = await pool.query(
    `
    select count(*)::int as total
    from public.posts
    where source_kind = 'automation'::public.post_source_kind
      and status in ('published'::public.post_status, 'scheduled'::public.post_status)
      and deleted_at is null
      and published_at >= (date_trunc('day', now() at time zone '${TIME_ZONE}') at time zone '${TIME_ZONE}')
    `,
  );
  return rows[0]?.total || 0;
}
