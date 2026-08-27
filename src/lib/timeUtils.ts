export function getRelativeTime(publishedAt: string | Date): string {
  const now = new Date();
  const published = typeof publishedAt === 'string' ? new Date(publishedAt) : publishedAt;
  if (Number.isNaN(published.getTime())) return 'Sin fecha';
  const diffMs = now.getTime() - published.getTime();
  if (diffMs < 0) {
    const futureSeconds = Math.floor(Math.abs(diffMs) / 1000);
    const futureMinutes = Math.floor(futureSeconds / 60);
    const futureHours = Math.floor(futureMinutes / 60);
    const futureDays = Math.floor(futureHours / 24);
    const futureWeeks = Math.floor(futureDays / 7);
    const futureMonths = Math.floor(futureDays / 30);
    const futureYears = Math.floor(futureDays / 365);

    if (futureSeconds < 60) return 'En menos de 1 minuto';
    if (futureMinutes < 60) return futureMinutes === 1 ? 'En 1 minuto' : `En ${futureMinutes} minutos`;
    if (futureHours < 24) return futureHours === 1 ? 'En 1 hora' : `En ${futureHours} horas`;
    if (futureDays < 7) return futureDays === 1 ? 'En 1 día' : `En ${futureDays} días`;
    if (futureWeeks < 5) return futureWeeks === 1 ? 'En 1 semana' : `En ${futureWeeks} semanas`;
    if (futureMonths < 12) return futureMonths === 1 ? 'En 1 mes' : `En ${futureMonths} meses`;
    return futureYears === 1 ? 'En 1 año' : `En ${futureYears} años`;
  }
  const diffSeconds = Math.floor(diffMs / 1000);
  const diffMinutes = Math.floor(diffSeconds / 60);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);
  const diffWeeks = Math.floor(diffDays / 7);
  const diffMonths = Math.floor(diffDays / 30);
  const diffYears = Math.floor(diffDays / 365);

  if (diffSeconds < 60) {
    return 'Hace menos de 1 minuto';
  }
  if (diffMinutes < 60) {
    return diffMinutes === 1 ? 'Hace 1 minuto' : `Hace ${diffMinutes} minutos`;
  }
  if (diffHours < 24) {
    return diffHours === 1 ? 'Hace 1 hora' : `Hace ${diffHours} horas`;
  }
  if (diffDays < 7) {
    return diffDays === 1 ? 'Hace 1 día' : `Hace ${diffDays} días`;
  }
  if (diffWeeks < 5) {
    return diffWeeks === 1 ? 'Hace 1 semana' : `Hace ${diffWeeks} semanas`;
  }
  if (diffMonths < 12) {
    return diffMonths === 1 ? 'Hace 1 mes' : `Hace ${diffMonths} meses`;
  }
  return diffYears === 1 ? 'Hace 1 año' : `Hace ${diffYears} años`;
}

function parseTimeToMinutes(timeStr: string): number {
  if (!timeStr) return Infinity;
  const t = timeStr.toLowerCase().trim();

  if (t === 'ahora' || t.includes('ahora') || t === 'agora' || t.includes('agora')) return 0;

  const minMatch = t.match(/(?:hace|h[aá])\s+(\d+)\s*min/);
  if (minMatch) return parseInt(minMatch[1], 10);

  const hourMatch = t.match(/(?:hace|h[aá])\s+(\d+)\s*hor?a?/);
  if (hourMatch) return parseInt(hourMatch[1], 10) * 60;

  const hMatch = t.match(/(?:hace|h[aá])\s+(\d+)\s*h/);
  if (hMatch) return parseInt(hMatch[1], 10) * 60;

  const dayMatch = t.match(/(?:hace|h[aá])\s+(\d+)\s*d[ií]a/);
  if (dayMatch) return parseInt(dayMatch[1], 10) * 1440;

  const weekMatch = t.match(/(?:hace|h[aá])\s+(\d+)\s*semana/);
  if (weekMatch) return parseInt(weekMatch[1], 10) * 10080;

  const dateMatch = t.match(/(\d{1,2})\s+([a-z]{3,})\s+(\d{4})/i);
  if (dateMatch) {
    const months: Record<string, number> = {
      ene: 0, jan: 0, feb: 1, fev: 1, 'fév': 1, mar: 2, abr: 3, may: 4, mai: 4, jun: 5, jul: 6,
      ago: 7, 'aôu': 7, sep: 8, set: 8, oct: 9, out: 9, nov: 10, dic: 11, dez: 11,
    };
    const day = parseInt(dateMatch[1], 10);
    const monthStr = dateMatch[2].toLowerCase().substring(0, 3);
    const year = parseInt(dateMatch[3], 10);
    const month = months[monthStr];
    if (month !== undefined) {
      const parsedDate = new Date(year, month, day, 12, 0, 0);
      const now = new Date();
      return Math.max(0, Math.floor((now.getTime() - parsedDate.getTime()) / 60000));
    }
  }

  return Infinity;
}

export function getNewsTimeScore(item: { publishedAt?: string; time?: string; priority?: number }): number {
  if (item.publishedAt) {
    try {
      const then = new Date(item.publishedAt).getTime();
      const now = Date.now();
      return Math.max(0, Math.floor((now - then) / 60000));
    } catch {
      return parseTimeToMinutes(item.time || '');
    }
  }
  return parseTimeToMinutes(item.time || '');
}
