/**
 * Calcula o tempo relativo de uma data em relação ao momento atual.
 * Ex: "há 5 minutos", "há 2 horas", "há 3 dias"
 * Funciona em tempo real — quanto mais tempo passar, mais atualizado o display.
 */
export function getRelativeTime(publishedAt: string | Date): string {
  const now = new Date();
  const published = typeof publishedAt === 'string' ? new Date(publishedAt) : publishedAt;
  const diffMs = now.getTime() - published.getTime();
  const diffSeconds = Math.floor(diffMs / 1000);
  const diffMinutes = Math.floor(diffSeconds / 60);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);
  const diffWeeks = Math.floor(diffDays / 7);
  const diffMonths = Math.floor(diffDays / 30);
  const diffYears = Math.floor(diffDays / 365);

  if (diffSeconds < 60) {
    return 'AGORA';
  }
  if (diffMinutes < 60) {
    return diffMinutes === 1 ? 'Há 1 minuto' : `Há ${diffMinutes} minutos`;
  }
  if (diffHours < 24) {
    return diffHours === 1 ? 'Há 1 hora' : `Há ${diffHours} horas`;
  }
  if (diffDays < 7) {
    return diffDays === 1 ? 'Há 1 dia' : `Há ${diffDays} dias`;
  }
  if (diffWeeks < 5) {
    return diffWeeks === 1 ? 'Há 1 semana' : `Há ${diffWeeks} semanas`;
  }
  if (diffMonths < 12) {
    return diffMonths === 1 ? 'Há 1 mês' : `Há ${diffMonths} meses`;
  }
  return diffYears === 1 ? 'Há 1 ano' : `Há ${diffYears} anos`;
}

function parseTimeToMinutes(timeStr: string): number {
  if (!timeStr) return Infinity;
  const t = timeStr.toLowerCase().trim();

  if (t === 'agora' || t.includes('agora')) return 0;

  const minMatch = t.match(/h[aá]\s+(\d+)\s*min/);
  if (minMatch) return parseInt(minMatch[1], 10);

  const hourMatch = t.match(/h[aá]\s+(\d+)\s*hor?a?/);
  if (hourMatch) return parseInt(hourMatch[1], 10) * 60;

  const hMatch = t.match(/h[aá]\s+(\d+)\s*h/);
  if (hMatch) return parseInt(hMatch[1], 10) * 60;

  const dayMatch = t.match(/h[aá]\s+(\d+)\s*dia/);
  if (dayMatch) return parseInt(dayMatch[1], 10) * 1440;

  const weekMatch = t.match(/h[aá]\s+(\d+)\s*semana/);
  if (weekMatch) return parseInt(weekMatch[1], 10) * 10080;

  const dateMatch = t.match(/(\d{1,2})\s+([a-z]{3,})\s+(\d{4})/i);
  if (dateMatch) {
    const months: Record<string, number> = {
      jan: 0, fev: 1, 'fév': 1, mar: 2, abr: 3, mai: 4, jun: 5, jul: 6,
      ago: 7, 'aôu': 7, set: 8, out: 9, nov: 10, dez: 11,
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
