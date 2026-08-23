import crypto from 'node:crypto';
import pg from 'pg';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

function normalizeDatabaseUrlForPool(value) {
  if (!value || process.env.SUPABASE_FORCE_SESSION_POOLER === '1') return value;
  try {
    const url = new URL(value);
    if (/\.pooler\.supabase\.com$/i.test(url.hostname) && url.port === '5432') {
      url.port = '6543';
      return url.toString();
    }
  } catch {}
  return value;
}

const DATABASE_URL = normalizeDatabaseUrlForPool(readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL'));
const SUPABASE_ACCESS_TOKEN = readEnv('SUPABASE_ACCESS_TOKEN');
const SUPABASE_PROJECT_REF = readEnv('SUPABASE_PROJECT_REF', 'SUPABASE_PROJECT_ID') || 'ruhstkkmkzxttxhowhjs';
const { Pool } = pg;

const SOURCES = [
  ['Ayuntamiento de Archena', 'https://www.archena.es/'],
  ['Comunidad Autónoma Región de Murcia', 'https://www.carm.es/'],
  ['112 Región de Murcia', 'https://www.112rmurcia.es/'],
  ['Murcia.com Archena', 'https://www.murcia.com/archena/'],
  ['Murcia.com Región', 'https://www.murcia.com/region/'],
  ['Murcia.com Murcia', 'https://www.murcia.com/murcia/'],
  ['Murcia.com Cieza', 'https://www.murcia.com/cieza/'],
  ['Murcia.com Blanca', 'https://www.murcia.com/blanca/'],
  ['Murcia.com Abarán', 'https://www.murcia.com/abaran/'],
  ['Murcia.com Molina de Segura', 'https://www.murcia.com/molinadesegura/'],
  ['Murcia.com Ceutí', 'https://www.murcia.com/ceuti/'],
  ['Murcia.com Alguazas', 'https://www.murcia.com/alguazas/'],
  ['Murcia.com Lorquí', 'https://www.murcia.com/lorqui/'],
  ['Onda Regional últimas noticias', 'https://www.orm.es/ultimas-noticias/'],
  ['Onda Regional informativos', 'https://www.orm.es/informativos/'],
  ['Onda Regional deportes', 'https://www.orm.es/deportes/'],
  ['La 7 Región de Murcia', 'https://www.la7tv.es/'],
  ['La Opinión de Murcia Archena', 'https://www.laopiniondemurcia.es/tags/archena/'],
  ['La Opinión de Murcia', 'https://www.laopiniondemurcia.es/murcia/'],
  ['La Verdad Archena', 'https://www.laverdad.es/murcia/archena/'],
  ['La Verdad Región de Murcia', 'https://www.laverdad.es/murcia/'],
  ['Cadena SER Murcia', 'https://cadenaser.com/murcia/'],
  ['Europa Press Murcia', 'https://www.europapress.es/murcia/'],
  ['MurciaEconomía', 'https://murciaeconomia.com/'],
  ['RTVE últimas noticias', 'https://www.rtve.es/noticias/ultimas-noticias/'],
  ['RTVE Región de Murcia', 'https://www.rtve.es/temas/region-de-murcia/1467/'],
  ['El País España', 'https://elpais.com/espana/'],
  ['EFE España', 'https://efe.com/espana/'],
  ['Comisión Europea', 'https://ec.europa.eu/commission/presscorner/home/es'],
  ['Consejo Europeo', 'https://www.consilium.europa.eu/es/press/press-releases/'],
  ['Eurostat', 'https://ec.europa.eu/eurostat/web/products-eurostat-news'],
  ['Ayuntamiento de Ricote', 'https://www.ricote.es/'],
  ['Ayuntamiento de Villanueva del Río Segura', 'https://www.villanuevadelsegura.es/'],
  ['Ayuntamiento de Ojós', 'https://www.ojos.es/'],
  ['Ayuntamiento de Ulea', 'https://www.ulea.es/'],
  ['Ayuntamiento de Blanca', 'https://www.blanca.es/'],
  ['Ayuntamiento de Abarán', 'https://abaran.es/'],
  ['Ayuntamiento de Cieza', 'https://www.cieza.es/'],
  ['Ayuntamiento de Ceutí', 'https://www.ceuti.es/'],
  ['Ayuntamiento de Alguazas', 'https://www.alguazas.es/'],
  ['Ayuntamiento de Lorquí', 'https://www.lorqui.es/'],
  ['Ayuntamiento de Molina de Segura', 'https://www.molinadesegura.es/'],
  ['Ayuntamiento de Murcia', 'https://www.murcia.es/'],
];

const LOCAL_TERMS = [
  'archena', 'valle de ricote', 'ricote', 'villanueva del rio segura', 'villanueva del río segura',
  'ojos', 'ojós', 'ulea', 'blanca', 'abaran', 'abará', 'cieza', 'ceutí', 'ceuti', 'alguazas',
  'lorquí', 'lorqui', 'molina de segura', 'vega media', 'murcia', 'region de murcia', 'región de murcia',
  'españa', 'europa', 'unión europea', 'union europea', 'segura',
];

const CATEGORY_RULES = [
  ['economia', /deporte|fútbol|baloncesto|club|campeonato|carrera|torneo|liga/i],
  ['empresas', /salud|sanidad|médic|hospital|farmacia|bienestar|alerta sanitaria/i],
  ['geopolitica', /comercio|empresa|hosteler|empleo|mercado|tienda|negocio/i],
  ['agro', /fiesta|agenda|cultura|evento|feria|concierto|procesión|turismo/i],
  ['mercados', /suceso|policía|guardia civil|ayuntamiento|obra|tráfico|servicio|aviso|pleno|municipal/i],
];

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreText(text) {
  const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let score = 0;
  for (const term of LOCAL_TERMS) {
    const normalizedTerm = term.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (normalized.includes(normalizedTerm)) score += 18;
  }
  if (/última hora|urgente|aviso|convocatoria|abierto|corte|alerta|fallece|detenido|incendio|accidente|rescate|terremoto|112|policía|guardia civil/i.test(text)) score += 18;
  if (/programa|agenda|fiesta|campeonato|curso|ayuda|empleo|obra|servicio|salud|sanidad|comercio|turismo|colegio|educación/i.test(text)) score += 10;
  if (/cookie|privacy|newsletter|login|publicidad|contactar|aviso legal/i.test(text)) score -= 60;
  return Math.min(score, 100);
}

function categorize(text) {
  for (const [category, pattern] of CATEGORY_RULES) {
    if (pattern.test(text)) return category;
  }
  return 'mercados';
}

function candidateId(url, title) {
  return crypto.createHash('sha1').update(`${url}\n${title}`).digest('hex').slice(0, 12);
}

function sqlLiteral(value) {
  return `'${String(value ?? '').replace(/'/g, "''")}'`;
}

function sqlArray(values) {
  const safeValues = Array.isArray(values) ? values : [];
  return `array[${safeValues.map(sqlLiteral).join(',')}]::text[]`;
}

function extractCandidates(sourceName, sourceUrl, html) {
  const anchors = [...String(html || '').matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const candidates = [];
  for (const match of anchors) {
    const href = match[1];
    const title = stripHtml(match[2]);
    if (title.length < 28 || title.length > 180) continue;
    let url;
    try {
      url = new URL(href, sourceUrl).toString();
    } catch {
      continue;
    }
    const text = `${title} ${sourceName}`;
    const score = scoreText(text);
    if (score < 18) continue;
    candidates.push({
      title,
      summary: `Posible pauta detectada por el radar local de AS Noticias en ${sourceName}. Revisar la fuente, contrastar la información y redactar una pieza propia con referencias al final.`,
      category: categorize(text),
      source_name: sourceName,
      source_url: url,
      score,
      reason: `Coincidencia local detectada (${score}/100).`,
      tags: [...new Set(['Archena', 'Valle de Ricote', sourceName.split(/\s+/)[0]].filter(Boolean))],
      id: candidateId(url, title),
    });
  }
  return candidates;
}

async function fetchSource(source) {
  const [name, url] = source;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'ASNoticias/1.0 (+https://asnoticias.es)',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!response.ok) return [];
    return extractCandidates(name, url, await response.text());
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function main() {
  const batches = await Promise.all(SOURCES.map(fetchSource));
  const seen = new Set();
  const candidates = batches.flat()
    .filter((candidate) => {
      const key = candidate.source_url.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 30);

  let inserted = 0;
  if (DATABASE_URL) {
    const pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
      max: 1,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 5000,
      allowExitOnIdle: true,
    });

    for (const candidate of candidates) {
      const result = await pool.query(
        `
        insert into public.editorial_suggestions
          (title, summary, category, source_name, source_url, score, reason, tags)
        values ($1, $2, $3, $4, $5, $6, $7, $8)
        on conflict (lower(source_url)) where source_url <> '' do nothing
        `,
        [
          candidate.title,
          candidate.summary,
          candidate.category,
          candidate.source_name,
          candidate.source_url,
          candidate.score,
          candidate.reason,
          candidate.tags,
        ],
      );
      inserted += result.rowCount || 0;
    }
    await pool.end();
  } else if (SUPABASE_ACCESS_TOKEN) {
    for (const candidate of candidates) {
      const sql = `
        insert into public.editorial_suggestions
          (title, summary, category, source_name, source_url, score, reason, tags)
        values (
          ${sqlLiteral(candidate.title)},
          ${sqlLiteral(candidate.summary)},
          ${sqlLiteral(candidate.category)},
          ${sqlLiteral(candidate.source_name)},
          ${sqlLiteral(candidate.source_url)},
          ${Number(candidate.score) || 0},
          ${sqlLiteral(candidate.reason)},
          ${sqlArray(candidate.tags)}
        )
        on conflict (lower(source_url)) where source_url <> '' do nothing
        returning id;
      `
      const response = await fetch(`https://api.supabase.com/v1/projects/${SUPABASE_PROJECT_REF}/database/query`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${SUPABASE_ACCESS_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: sql }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(`Supabase query failed: ${response.status}`);
      inserted += Array.isArray(data) ? data.length : 0;
    }
  } else {
    throw new Error('DATABASE_URL ou SUPABASE_ACCESS_TOKEN ausente.');
  }

  console.log(`Radar AS Noticias: ${inserted} pautas novas de ${candidates.length} candidatas.`);
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
