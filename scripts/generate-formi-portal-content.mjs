import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';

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
  } catch {
    // Keep the original value if it is not URL-like.
  }
  return value;
}

const OPENAI_API_KEY = readEnv('OPENAI_API_KEY', 'OPENAI_KEY', 'OPEN_AI_API_KEY', 'OPEN_AI_KEY');
const OPENAI_CHAT_MODEL = readEnv('OPENAI_CHAT_MODEL', 'OPENAI_TEXT_MODEL') || 'gpt-5.6-terra';
const OPENAI_IMAGE_MAIN_MODEL = readEnv('OPENAI_IMAGE_MAIN_MODEL', 'OPENAI_IMAGE_RESPONSES_MODEL') || OPENAI_CHAT_MODEL || 'gpt-5';
const OPENAI_IMAGE_MODEL_LABEL = readEnv('OPENAI_IMAGE_MODEL') || 'hosted-image-generation';
const OPENAI_IMAGE_SIZE = readEnv('OPENAI_IMAGE_SIZE') || '1024x1024';
const OPENAI_IMAGE_QUALITY = ['low', 'medium', 'high'].includes(String(readEnv('OPENAI_IMAGE_QUALITY')).toLowerCase())
  ? String(readEnv('OPENAI_IMAGE_QUALITY')).toLowerCase()
  : 'high';
const OPENAI_TEXT_RETRY_ATTEMPTS = Number.parseInt(process.env.OPENAI_TEXT_RETRY_ATTEMPTS || '1', 10);
const OPENAI_IMAGE_RETRY_ATTEMPTS = Number.parseInt(process.env.OPENAI_IMAGE_RETRY_ATTEMPTS || '1', 10);
const DATABASE_URL = normalizeDatabaseUrlForPool(readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL'));
const SUPABASE_URL = readEnv('SUPABASE_URL', 'VITE_PUBLIC_SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const MIN_INTERVAL_MINUTES = Number.parseInt(process.env.AUTOMATION_MIN_INTERVAL_MINUTES || '10', 10);
const EDITORIAL_MAX_ATTEMPTS = Number.parseInt(process.env.EDITORIAL_MAX_ATTEMPTS || '5', 10);
const EDITORIAL_ATTEMPT_BATCH_SIZE = Number.parseInt(process.env.EDITORIAL_ATTEMPT_BATCH_SIZE || '5', 10);
const DB_QUERY_RETRY_ATTEMPTS = Number.parseInt(process.env.DB_QUERY_RETRY_ATTEMPTS || '5', 10);
const RECENT_NEWS_WINDOW_MINUTES = Number.parseInt(process.env.RECENT_NEWS_WINDOW_MINUTES || '60', 10);
const RECENT_NEWS_FALLBACK_WINDOW_MINUTES = Number.parseInt(process.env.RECENT_NEWS_FALLBACK_WINDOW_MINUTES || '1440', 10);
const { Pool } = pg;
const GENERATED_ARTICLE_MANIFEST = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal', 'latest-generated-post.json');
const PORTAL_ORIGIN = (process.env.PORTAL_PUBLIC_URL || 'https://asnoticias.es').replace(/\/+$/, '');
const COVER_TARGET_WIDTH = 1024;
const COVER_TARGET_HEIGHT = 576;
const COVER_TARGET_RATIO = COVER_TARGET_WIDTH / COVER_TARGET_HEIGHT;
const EDITORIAL_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36 ASNoticias/1.0';
let activeRecentNewsWindowMinutes = Number.isFinite(RECENT_NEWS_WINDOW_MINUTES) && RECENT_NEWS_WINDOW_MINUTES > 0
  ? RECENT_NEWS_WINDOW_MINUTES
  : 60;

const SOURCE_TIER_SCORE = {
  executive_business: 28,
  business_brand: 22,
  brand_marketing: 12,
  creative_market: -4,
  agency_trade: -24,
};

const EXECUTIVE_BUSINESS_SOURCES = [
  ['Exame Marketing', 'https://exame.com/marketing/', 'executive_business'],
  ['Exame Negocios', 'https://exame.com/negocios/', 'executive_business'],
  ['Exame Tecnologia', 'https://exame.com/tecnologia/', 'executive_business'],
  ['Brazil Journal', 'https://braziljournal.com/', 'executive_business'],
  ['NeoFeed', 'https://neofeed.com.br/', 'executive_business'],
  ['Pipeline Valor', 'https://pipelinevalor.globo.com/', 'executive_business'],
  ['Mercado & Consumo', 'https://mercadoeconsumo.com.br/', 'business_brand'],
  ['E-Commerce Archena, Murcia', 'https://www.ecommercebrasil.com.br/', 'business_brand'],
  ['Consumidor Moderno', 'https://consumidormoderno.com.br/', 'business_brand'],
  ['StartSe', 'https://www.startse.com/', 'business_brand'],
  ['Fast Company', 'https://www.fastcompany.com/', 'business_brand'],
  ['Modern Retail', 'https://www.modernretail.co/', 'business_brand'],
  ['Retail Dive', 'https://www.retaildive.com/', 'business_brand'],
  ['Marketing Dive', 'https://www.marketingdive.com/', 'business_brand'],
  ['Glossy', 'https://www.glossy.co/', 'business_brand'],
  ['Business of Fashion', 'https://www.businessoffashion.com/', 'business_brand'],
  ['TechCrunch', 'https://techcrunch.com/', 'business_brand'],
  ['The Verge', 'https://www.theverge.com/', 'business_brand'],
  ['AdExchanger', 'https://www.adexchanger.com/', 'business_brand'],
  ['Skift', 'https://skift.com/', 'business_brand'],
];

const BRAND_MARKETING_SOURCES = [
  ['Meio & Mensagem', 'https://www.meioemensagem.com.br/', 'brand_marketing'],
  ['Mundo do Marketing', 'https://mundodomarketing.com.br/', 'brand_marketing'],
  ['AdNews', 'https://adnews.com.br/', 'brand_marketing'],
  ['Promoview', 'https://www.promoview.com.br/', 'brand_marketing'],
  ['Ad Age', 'https://adage.com/', 'brand_marketing'],
  ['Adweek', 'https://www.adweek.com/', 'brand_marketing'],
  ['WARC', 'https://www.warc.com/', 'business_brand'],
  ['Digiday', 'https://digiday.com/', 'business_brand'],
  ['Marketing Week', 'https://www.marketingweek.com/', 'brand_marketing'],
  ['Marketing Brew', 'https://www.marketingbrew.com/', 'brand_marketing'],
  ['Strategy', 'https://strategyonline.ca/', 'brand_marketing'],
  ['Merca2.0', 'https://www.merca20.com/', 'brand_marketing'],
  ['Marketing-Interactive', 'https://www.marketing-interactive.com/', 'brand_marketing'],
  ['afaqs!', 'https://www.afaqs.com/', 'brand_marketing'],
  ['Exchange4media', 'https://www.exchange4media.com/', 'brand_marketing'],
  ['MARKETECH APAC', 'https://marketech-apac.com/', 'brand_marketing'],
  ['MARKETING Magazine Asia', 'https://marketingmagazine.com.my/', 'brand_marketing'],
  ['Mi3', 'https://www.mi-3.com.au/', 'business_brand'],
  ['B&T', 'https://www.bandt.com.au/', 'brand_marketing'],
  ['The Stable', 'https://www.thestable.com.au/', 'brand_marketing'],
];

const CREATIVE_MARKET_SOURCES = [
  ['B9', 'https://www.b9.com.br/', 'creative_market'],
  ['GKPB', 'https://gkpb.com.br/', 'creative_market'],
  ['Update or Die', 'https://updateordie.com/', 'creative_market'],
  ['Brandingmag', 'https://www.brandingmag.com/', 'creative_market'],
  ['Brand New', 'https://www.underconsideration.com/brandnew/', 'creative_market'],
  ['Transform Magazine', 'https://www.transformmagazine.net/', 'creative_market'],
  ['Design Week', 'https://www.designweek.co.uk/', 'creative_market'],
  ['Fast Company Design', 'https://www.fastcompany.com/design', 'creative_market'],
  ['Creative Review', 'https://www.creativereview.co.uk/', 'creative_market'],
  ['Creative Boom', 'https://www.creativeboom.com/', 'creative_market'],
  ['Communication Arts', 'https://www.commarts.com/', 'creative_market'],
  ['PRINT Magazine', 'https://www.printmag.com/', 'creative_market'],
  ['Branding in Asia', 'https://www.brandinginasia.com/', 'creative_market'],
  ['Mad Over Marketing', 'https://www.madovermarketing.com/', 'creative_market'],
];

const AGENCY_TRADE_SOURCES = [
  ['Propmark', 'https://propmark.com.br/', 'agency_trade'],
  ['Clube de Criação', 'https://www.clubedecriacao.com.br/', 'agency_trade'],
  ['Grandes Nomes da Propaganda', 'https://grandesnomesdapropaganda.com.br/', 'agency_trade'],
  ['Portal da Propaganda', 'https://www.portaldapropaganda.com.br/', 'agency_trade'],
  ['Campaign', 'https://www.campaignlive.com/', 'agency_trade'],
  ['The Drum', 'https://www.thedrum.com/', 'agency_trade'],
  ['Little Black Book', 'https://lbbonline.com/', 'agency_trade'],
  ['shots', 'https://www.shots.net/', 'agency_trade'],
  ['Ads of the World', 'https://www.adsoftheworld.com/', 'agency_trade'],
  ['D&AD', 'https://www.dandad.org/', 'agency_trade'],
  ['Cannes Lions', 'https://www.canneslions.com/', 'agency_trade'],
  ['Campaign Canada', 'https://campaigncanada.ca/', 'agency_trade'],
  ['Adlatina', 'https://www.adlatina.com/', 'agency_trade'],
  ['LatinSpots', 'https://www.latinspots.com/', 'agency_trade'],
  ['DossierNet', 'https://dossiernet.com/', 'agency_trade'],
  ['Mercado Negro', 'https://www.mercadonegro.pe/', 'agency_trade'],
  ['P&M', 'https://www.revistapym.com.co/', 'agency_trade'],
  ['Bulb!', 'https://bulb.cl/', 'agency_trade'],
  ['ANDA Chile', 'https://anda.cl/', 'agency_trade'],
  ['Campaign UK', 'https://www.campaignlive.co.uk/', 'agency_trade'],
  ['Contagious', 'https://www.contagious.com/', 'agency_trade'],
  ['Creativepool', 'https://creativepool.com/', 'agency_trade'],
  ['Campaign Asia', 'https://www.campaignasia.com/', 'agency_trade'],
  ['Campaign India', 'https://www.campaignindia.in/', 'agency_trade'],
  ['Social Samosa', 'https://www.socialsamosa.com/', 'agency_trade'],
  ['Bizcommunity', 'https://www.bizcommunity.com/', 'agency_trade'],
  ['MarkLives', 'https://www.marklives.com/', 'agency_trade'],
  ['Brand Communicator', 'https://brandcom.ng/', 'agency_trade'],
  ['Marketing Edge', 'https://marketingedge.com.ng/', 'agency_trade'],
  ['The Media Online', 'https://themediaonline.co.za/', 'agency_trade'],
  ['African Marketing Confederation', 'https://africanmarketingconfederation.org/', 'agency_trade'],
  ['Marketing Spread', 'https://marketingspread.co.za/', 'agency_trade'],
  ['Modern Marketing', 'https://modernmarketing.co.za/', 'agency_trade'],
  ['Mumbrella', 'https://mumbrella.com.au/', 'agency_trade'],
  ['AdNews Australia', 'https://www.adnews.com.au/', 'agency_trade'],
  ['Campaign Brief', 'https://campaignbrief.com/', 'agency_trade'],
  ['StopPress', 'https://stoppress.co.nz/', 'agency_trade'],
];

const SOURCES = [
  ...EXECUTIVE_BUSINESS_SOURCES,
  ...BRAND_MARKETING_SOURCES,
  ...CREATIVE_MARKET_SOURCES,
  ...AGENCY_TRADE_SOURCES,
];

function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110) || 'noticia';
}

const STOP_WORDS = new Set([
  'sobre',
  'para',
  'como',
  'mais',
  'menos',
  'marca',
  'marcas',
  'visual',
  'plataforma',
  'plataformas',
  'marketing',
  'branding',
  'design',
  'conteudo',
  'conteúdo',
  'campanha',
  'campanhas',
  'novo',
  'nova',
  'revela',
  'reforca',
  'reforça',
  'amplia',
  'pressiona',
  'disputa',
]);

const KNOWN_SUBJECTS = [
  'instagram',
  'google',
  'waymo',
  'kantar',
  'coca-cola',
  'coca cola',
  'openai',
  'chatgpt',
  'meta',
  'tiktok',
  'youtube',
  'linkedin',
  'adobe',
  'canva',
  'figma',
  'ray-ban',
  'ray ban',
  'netflix',
  'spotify',
  'nike',
  'adidas',
  'apple',
  'microsoft',
  'amazon',
  'amazon ads',
  'shopify',
  'salesforce',
  'oracle',
  'sap',
  'nvidia',
  'intel',
  'samsung',
  'sony',
  'disney',
  'warner',
  'paramount',
  'globo',
  'globoplay',
  'mercado livre',
  'meli',
  'magalu',
  'nubank',
  'itau',
  'itaú',
  'bradesco',
  'santander',
  'banco do brasil',
  'pix',
  'ifood',
  'rappi',
  'uber',
  'airbnb',
  'shein',
  'temu',
  'shopee',
  'aliexpress',
  'walmart',
  'target',
  'costco',
  'carrefour',
  'assai',
  'assaí',
  'pao de acucar',
  'pão de açúcar',
  'natura',
  'avon',
  'boticario',
  'o boticário',
  'ambev',
  'heineken',
  'nestle',
  'nestlé',
  'unilever',
  'p&g',
  'procter',
  'loreal',
  "l'oreal",
  'mcdonalds',
  "mcdonald's",
  'burger king',
  'starbucks',
  'kfc',
  'pepsico',
  'pepsi',
  'lego',
  'zara',
  'h&m',
  'louis vuitton',
  'lvmh',
  'prada',
  'gucci',
  'byd',
  'tesla',
  'toyota',
  'volkswagen',
  'gm',
  'ford',
  'volvo',
  'cannes lions',
  'd&ad',
  'super bowl',
];

const AGENCY_SUBJECTS = new Set([
  'david',
  'galeria',
  'africa',
  'africa-creative',
  'almapbbdo',
  'almap',
  'bbdo',
  'ogilvy',
  'dentsu',
  'publicis',
  'wmccann',
  'mccann',
  'havas',
  'lew-lara',
  'lewlara',
  'grey',
  'tbwa',
  'betc',
  'fcb',
  'gut',
  'artplan',
  'suno',
  'ampfy',
  'sunsetddb',
  'wieden-kennedy',
  'w-k',
  'wk',
  'akqa',
  'r-ga',
  'rga',
  'droga5',
  'mother',
  '72andsunny',
  '72-and-sunny',
  'bbh',
  'saatchi',
  'leo-burnett',
  'burnett',
  'jwt',
  'vmly-r',
  'vml',
  'yr',
  'ddb',
]);

const NON_ENTERPRISE_SUBJECTS = new Set([
  'cannes-lions',
  'd&ad',
  'super-bowl',
]);

const ENTITY_STOP_WORDS = new Set([
  'portal',
  'formi',
  'redacao',
  'redação',
  'brasil',
  'brazil',
  'latam',
  'america',
  'américa',
  'latina',
  'latin',
  'global',
  'grupo',
  'company',
  'nacional',
  'marketing',
  'branding',
  'design',
  'experience',
  'creative',
  'review',
  'week',
  'campaign',
  'adweek',
  'digiday',
  'brandingmag',
  'brand',
  'new',
  'the',
  'drum',
  'bulb',
  'marca',
  'marcas',
  'empresa',
  'empresas',
  'novo',
  'nova',
  'quando',
  'como',
  'para',
  'uma',
  'dos',
  'das',
  'com',
  'sem',
]);

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getContentTokens(value) {
  return normalizeText(value)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 4 && !STOP_WORDS.has(word));
}

function extractNamedSubjects(value) {
  const normalized = normalizeText(value);
  const subjects = KNOWN_SUBJECTS.filter((subject) => normalized.includes(subject));
  const properNouns = String(value || '').match(/\b(?:[A-ZÀ-Ý][\wÀ-ÿ&.-]{2,}|[A-Z0-9&.-]{2,})(?:\s+(?:[A-ZÀ-Ý][\wÀ-ÿ&.-]{2,}|[A-Z0-9&.-]{2,})){0,3}\b/g) || [];
  for (const noun of properNouns) {
    const clean = normalizeText(noun)
      .replace(/[^a-z0-9&\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean || clean.length < 3) continue;
    const words = clean.split(/\s+/).filter((word) => !ENTITY_STOP_WORDS.has(word));
    if (!words.length) continue;
    const normalizedSubject = words.join('-');
    if (AGENCY_SUBJECTS.has(normalizedSubject)) continue;
    subjects.push(normalizedSubject);
  }
  return [...new Set(subjects.map((subject) => subject.replace(/\s+/g, '-')))];
}

const STRATEGIC_AUDIENCE_SIGNALS = [
  { pattern: /\b(ceo|cmo|chief marketing officer|diretor(?:a)? de marketing|vp de marketing|lideran[cç]a|lideres|líderes|executivo(?:s)?|executiva(?:s)?)\b/i, points: 30 },
  { pattern: /\b(receita|faturamento|lucro|margem|ebitda|resultado(?:s)?|venda(?:s)?|market share|participa[cç][aã]o de mercado|crescimento|expans[aã]o|turnaround|escala|rentabilidade)\b/i, points: 28 },
  { pattern: /\b(neg[oó]cio(?:s)?|empresa(?:s)?|companhia(?:s)?|categoria(?:s)?|setor|mercado|opera[cç][aã]o|unidade de neg[oó]cio|modelo de neg[oó]cio)\b/i, points: 22 },
  { pattern: /\b(varejo|retail|consumo|consumer|cliente(?:s)?|consumidor(?:es)?|loyalty|fidelidade|crm|retail media|e-?commerce|marketplace|omnichannel|loja(?:s)?|shopping)\b/i, points: 22 },
  { pattern: /\b(produto(?:s)?|servi[cç]o(?:s)?|plataforma(?:s)?|app|aplicativo|assinatura|pricing|pre[cç]o(?:s)?|embalagem|packaging|interface|experi[eê]ncia do cliente|cx)\b/i, points: 20 },
  { pattern: /\b(marca(?:s)?|brand(?:s)?|branding|reposicionamento|posicionamento|identidade|rebrand|redesign|brand refresh|brand strategy|arquitetura de marca|reputa[cç][aã]o)\b/i, points: 18 },
  { pattern: /\b(dado(?:s)?|pesquisa|relat[oó]rio|estudo|ranking|insight(?:s)?|tend[eê]ncia(?:s)?|kantar|nielsen|gartner|forrester|ipsos|datafolha|mckinsey|bain|bcg)\b/i, points: 18 },
  { pattern: /\b(intelig[eê]ncia artificial| IA\b| AI\b|automa[cç][aã]o|martech|adtech|dados first-party|privacidade|cookie(?:s)?|creator economy|social commerce|streaming|m[ií]dia digital)\b/i, points: 16 },
  { pattern: /\b(aquisi[cç][aã]o|fus[aã]o|m&a|parceria estrat[eé]gica|joint venture|investimento|capta[cç][aã]o|spin-?off|reestrutura[cç][aã]o)\b/i, points: 16 },
];

const ENTERPRISE_ACTION_SIGNALS = /\b(lan[cç]a|lan[cç]amento|estreia|apresenta|anuncia|revela|testa|muda|altera|expande|abre|fecha|remove|atualiza|transforma|integra|vende|compra|adota|investe|cria|renova)\b/i;

const AGENCY_TRADE_SIGNALS = [
  { pattern: /\b(ag[eê]ncia|agency|holding criativa|rede criativa|shop criativo)\b/i, points: 26 },
  { pattern: /\b(cco|ccos|chief creative officer|diretor(?:a)?(?: executivo(?:a)?)? de cria[cç][aã]o|head de cria[cç][aã]o|comando criativo|lideran[cç]a criativa)\b/i, points: 34 },
  { pattern: /\b(cria[cç][aã]o|criativo(?:s)?|criativa(?:s)?|redator(?:a)?|diretor(?:a)? de arte|planner|planejamento|atendimento|conta publicit[aá]ria|conquista conta)\b/i, points: 18 },
  { pattern: /\b(produtora|filme publicit[aá]rio|comercial|case|portf[oó]lio|campanha assinada|assina campanha|pe[cç]a publicit[aá]ria)\b/i, points: 16 },
  { pattern: /\b(j[úu]ri|jurado(?:s)?|festival|pr[eê]mio(?:s)?|awards?|cannes lions|d&ad|effie|clio|one show)\b/i, points: 14 },
  { pattern: /\b(contrata|nomeia|chega(?:m)?|promove|refor[cç]a|muda comando|novo comando|lideran[cç]a executiva)\b/i, points: 18 },
];

function scoreSourceTier(sourceTier) {
  return SOURCE_TIER_SCORE[sourceTier] || 0;
}

function scorePatternList(text, patterns) {
  return patterns.reduce((total, signal) => total + (signal.pattern.test(text) ? signal.points : 0), 0);
}

function hasKnownEnterpriseSubject(text) {
  const normalized = normalizeText(text);
  return KNOWN_SUBJECTS
    .filter((subject) => !AGENCY_SUBJECTS.has(subject.replace(/\s+/g, '-')))
    .filter((subject) => !NON_ENTERPRISE_SUBJECTS.has(subject.replace(/\s+/g, '-')))
    .some((subject) => normalized.includes(normalizeText(subject)));
}

function hasNamedNonAgencySubject(text) {
  return extractNamedSubjects(text).some((subject) => (
    !AGENCY_SUBJECTS.has(subject)
    && !NON_ENTERPRISE_SUBJECTS.has(subject)
  ));
}

function scoreStrategicAudienceRelevance(text) {
  let score = scorePatternList(text, STRATEGIC_AUDIENCE_SIGNALS);
  if (hasKnownEnterpriseSubject(text) && ENTERPRISE_ACTION_SIGNALS.test(text)) score += 22;
  if (hasKnownEnterpriseSubject(text) && /\b(campanha|ativa[cç][aã]o|publicidade|propaganda|conte[uú]do|creator|influenciador(?:es)?)\b/i.test(text)) score += 12;
  if (hasNamedNonAgencySubject(text) && ENTERPRISE_ACTION_SIGNALS.test(text) && /\b(marca(?:s)?|brand(?:s)?|produto(?:s)?|servi[cç]o(?:s)?|plataforma(?:s)?|empresa(?:s)?|neg[oó]cio(?:s)?|varejo|consumo|cliente(?:s)?|loja(?:s)?|app|campanha|tecnologia|IA\b|AI\b)\b/i.test(text)) score += 14;
  return score;
}

function scoreAgencyTradeRelevance(text) {
  let score = scorePatternList(text, AGENCY_TRADE_SIGNALS);
  const normalizedSubjects = extractNamedSubjects(text);
  if (normalizedSubjects.some((subject) => AGENCY_SUBJECTS.has(subject))) score += 18;
  return score;
}

function isAgencyOnlyTopic(text) {
  const strategicScore = scoreStrategicAudienceRelevance(text);
  const agencyScore = scoreAgencyTradeRelevance(text);
  if (agencyScore < 30) return false;
  return strategicScore < 34;
}

function hasStrategicPortalRelevance(text) {
  if (isAgencyOnlyTopic(text)) return false;
  return scoreStrategicAudienceRelevance(text) >= 28 || (hasKnownEnterpriseSubject(text) && ENTERPRISE_ACTION_SIGNALS.test(text));
}

function isSimilarTopic(candidateText, existingText) {
  const candidateSubjects = extractNamedSubjects(candidateText);
  const existingSubjects = extractNamedSubjects(existingText);
  if (candidateSubjects.some((subject) => existingSubjects.includes(subject))) {
    const visualTopic = /(logo|logotipo|wordmark|identidade|assinatura|visual|rebrand|redesign|plataforma|plataformas)/i;
    if (visualTopic.test(candidateText) && visualTopic.test(existingText)) return true;
  }

  const candidateTokens = new Set(getContentTokens(candidateText));
  if (candidateTokens.size < 3) return false;
  const existingTokens = new Set(getContentTokens(existingText));
  let overlap = 0;
  for (const token of candidateTokens) {
    if (existingTokens.has(token)) overlap += 1;
  }
  return overlap >= 5 || overlap / Math.max(candidateTokens.size, 1) >= 0.45;
}

function isClearlyDuplicateTopic(candidateText, existingText) {
  const normalizedCandidate = normalizeText(candidateText);
  const normalizedExisting = normalizeText(existingText);
  if (!normalizedCandidate || !normalizedExisting) return false;
  if (normalizedCandidate === normalizedExisting) return true;

  const candidateSubjects = extractNamedSubjects(candidateText);
  const existingSubjects = extractNamedSubjects(existingText);
  const sharedSubjects = candidateSubjects.filter((subject) => existingSubjects.includes(subject));
  const hasSharedSubject = sharedSubjects.length > 0;
  if (sharedSubjects.length >= 2) return true;
  const visualTopic = /(logo|logotipo|wordmark|identidade|assinatura|visual|rebrand|redesign|brand-refresh)/i;
  if (hasSharedSubject && visualTopic.test(candidateText) && visualTopic.test(existingText)) {
    return true;
  }

  const candidateTokens = new Set(getContentTokens(candidateText));
  const existingTokens = new Set(getContentTokens(existingText));
  if (candidateTokens.size < 4 || existingTokens.size < 4) return false;

  let overlap = 0;
  for (const token of candidateTokens) {
    if (existingTokens.has(token)) overlap += 1;
  }

  const smallerSetSize = Math.min(candidateTokens.size, existingTokens.size);
  const overlapRatio = overlap / Math.max(smallerSetSize, 1);
  if (hasSharedSubject) {
    const leadershipTopic = /(ceo|cmo|cco|diretor|diretora|executivo|executiva|fundador|fundadora|lideran[cç]a|presidente|nomeia|contrata|promove|assume|comando)/i;
    if (leadershipTopic.test(candidateText) && leadershipTopic.test(existingText) && overlap >= 3) return true;
    return overlap >= 7 && overlapRatio >= 0.5;
  }

  return overlap >= 12 && overlapRatio >= 0.78;
}

function buildAttemptItems(anchor, rankedItems) {
  const batchSize = Number.isFinite(EDITORIAL_ATTEMPT_BATCH_SIZE) && EDITORIAL_ATTEMPT_BATCH_SIZE > 0
    ? EDITORIAL_ATTEMPT_BATCH_SIZE
    : 5;
  const selected = [anchor];
  const selectedUrls = new Set([normalizePublicUrl(anchor.link)]);

  for (const item of rankedItems) {
    const url = normalizePublicUrl(item.link);
    if (!url || selectedUrls.has(url)) continue;

    selected.push(item);
    selectedUrls.add(url);
    if (selected.length >= batchSize) break;
  }

  return selected;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getOpenAiRetryAfterMs(response) {
  const header = response?.headers?.get?.('retry-after');
  if (!header) return 0;

  const seconds = Number.parseFloat(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(300000, Math.ceil(seconds * 1000));
  }

  const retryDate = Date.parse(header);
  if (Number.isFinite(retryDate)) {
    return Math.min(300000, Math.max(0, retryDate - Date.now()));
  }

  return 0;
}

function isNonRetryableOpenAiLimit(errorCode = '', errorType = '', errorMessage = '') {
  const value = `${errorCode} ${errorType} ${errorMessage}`;
  return /(credit_balance_exhausted|spend_limit|usage_limit|insufficient_quota|billing|quota)/i.test(value);
}

function isOpenAiQuotaError(error) {
  return Boolean(error?.openAiQuotaExhausted);
}

async function readOpenAiError(response) {
  if (!response) return { code: '', type: '', message: '' };
  const text = await response.text().catch(() => '');
  if (!text) return { code: '', type: '', message: '' };

  try {
    const parsed = JSON.parse(text);
    const error = parsed?.error || parsed;
    return {
      code: String(error?.code || ''),
      type: String(error?.type || ''),
      message: String(error?.message || text).slice(0, 500),
    };
  } catch {
    return { code: '', type: '', message: text.slice(0, 500) };
  }
}

async function fetchOpenAiWithRetry(label, url, options, attemptsValue) {
  const retryAttempts = Number.isFinite(attemptsValue) && attemptsValue > 0 ? attemptsValue : 5;
  let response = null;

  for (let attempt = 1; attempt <= retryAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 180000);
    try {
      response = await fetch(url, {
        ...options,
        signal: controller.signal,
      });
    } catch (error) {
      console.warn(`Falha ao chamar OpenAI para ${label} (tentativa ${attempt}/${retryAttempts}): ${error.message}`);
      response = null;
    } finally {
      clearTimeout(timeout);
    }

    if (response?.ok) return response;

    const status = response?.status || 0;
    const openAiError = await readOpenAiError(response);
    const retryable = status === 0
      || status >= 500
      || (status === 429 && !isNonRetryableOpenAiLimit(openAiError.code, openAiError.type, openAiError.message));
    const codeLabel = openAiError.code || openAiError.type || openAiError.message || 'sem detalhe';
    console.warn(`Falha OpenAI ${label}: ${status || 'network'} (${codeLabel}) tentativa ${attempt}/${retryAttempts}`);

    if (!retryable || attempt === retryAttempts) {
      const error = new Error(`OpenAI ${label} ${status || 'network'} (${codeLabel})`);
      if (status === 429 && isNonRetryableOpenAiLimit(openAiError.code, openAiError.type, openAiError.message)) {
        error.openAiQuotaExhausted = true;
      }
      throw error;
    }

    const waitMs = Math.max(
      getOpenAiRetryAfterMs(response),
      (attempt * 15000) + crypto.randomInt(1000, 5000),
    );
    await sleep(waitMs);
  }

  throw new Error(`OpenAI ${label} falhou sem resposta.`);
}

async function normalizeImageToSixteenByNine(inputBuffer, source = 'imagem') {
  try {
    if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length < 1024) return null;

    const sourceImage = sharp(inputBuffer);
    const metadata = await sourceImage.metadata();
    if (!metadata.width || !metadata.height) return null;
    const sourceRatio = metadata.width / metadata.height;
    const ratioDelta = Math.abs(sourceRatio - COVER_TARGET_RATIO);

    if (metadata.width < 420 || metadata.height < 240) {
      console.warn(`Imagem descartada por tamanho insuficiente (${metadata.width}x${metadata.height}) em ${source}.`);
      return null;
    }
    if (ratioDelta > 1.0) {
      console.warn(`Imagem com proporção inválida/extraída (${metadata.width}x${metadata.height}) em ${source}.`);
    }

    const normalizedBuffer = await sourceImage
      .rotate()
      .resize(COVER_TARGET_WIDTH, COVER_TARGET_HEIGHT, {
        fit: 'cover',
        position: 'entropy',
      })
      .webp({ quality: 88, effort: 5 })
      .toBuffer();

    return normalizedBuffer;
  } catch (error) {
    console.warn(`Falha ao normalizar imagem (${source}): ${error.message}`);
    return null;
  }
}

function isLikelyWeakCoverImageCandidate(candidateUrl = '', candidateCaption = '') {
  const text = normalizeText(`${candidateUrl} ${candidateCaption}`);
  return /(placeholder|default|favicon|avatar|icone|icon|perfil|profile|author|image not found|not found|generic|stock|template|newsletter)/i.test(text);
}

function isTransientDatabaseError(error) {
  const message = String(error?.message || error || '');
  return /(EMAXCONNSESSION|max clients|too many clients|connection terminated|timeout|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|57P01|53300|08006)/i.test(message);
}

function normalizeNewsWindowMinutes(value, fallback = 60) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function getPrimaryRecentNewsWindowMinutes() {
  return normalizeNewsWindowMinutes(RECENT_NEWS_WINDOW_MINUTES, 60);
}

function getFallbackRecentNewsWindowMinutes() {
  const primaryMinutes = getPrimaryRecentNewsWindowMinutes();
  return Math.max(
    primaryMinutes,
    normalizeNewsWindowMinutes(RECENT_NEWS_FALLBACK_WINDOW_MINUTES, primaryMinutes),
  );
}

function getRecentNewsWindowMs(minutes = activeRecentNewsWindowMinutes) {
  minutes = normalizeNewsWindowMinutes(minutes, getPrimaryRecentNewsWindowMinutes());
  return minutes * 60 * 1000;
}

function formatRecentNewsWindowLabel(minutes = activeRecentNewsWindowMinutes) {
  minutes = normalizeNewsWindowMinutes(minutes, getPrimaryRecentNewsWindowMinutes());
  if (minutes < 60) return `últimos ${minutes} minutos`;
  if (minutes === 60) return 'última hora';

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  const hoursLabel = hours === 1 ? 'última hora' : `últimas ${hours} horas`;
  if (remainingMinutes === 0) return hoursLabel;
  if (remainingMinutes === 1) return `${hoursLabel} e 1 minuto`;
  return `${hoursLabel} e ${remainingMinutes} minutos`;
}

function parsePublishedAt(value) {
  const raw = decodeBasicEntities(value).trim();
  if (!raw) return null;
  const timestamp = Date.parse(raw);
  if (!Number.isFinite(timestamp)) return null;
  return timestamp;
}

function isFromNewsWindow(item, minutes = activeRecentNewsWindowMinutes) {
  const timestamp = parsePublishedAt(item?.publishedAt);
  if (!timestamp) return false;
  const ageMs = Date.now() - timestamp;
  return ageMs >= 0 && ageMs <= getRecentNewsWindowMs(minutes);
}

function dedupeAndRankResearchItems(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = slugify(`${item.sourceName}-${item.title}`);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => scoreResearchItem(b) - scoreResearchItem(a));
}

function scoreResearchItem(item) {
  const timestamp = parsePublishedAt(item?.publishedAt) || 0;
  const ageMinutes = timestamp ? Math.max(0, (Date.now() - timestamp) / 60000) : 9999;
  const rawText = [
    item?.title,
    item?.description,
    item?.link,
    item?.sourceName,
  ].join(' ');
  const text = normalizeText(rawText);
  let score = Math.max(0, 90 - ageMinutes);

  const subjects = extractNamedSubjects(`${item?.title || ''} ${item?.description || ''}`);
  score += Math.min(subjects.length, 3) * 22;
  score += scoreSourceTier(item?.sourceTier);
  score += scoreStrategicAudienceRelevance(rawText);
  score -= scoreAgencyTradeRelevance(rawText);

  const relevanceSignals = [
    /lan[cç]amento|estreia|apresenta|anuncia|revela|lan[cç]a/i,
    /campanha|ativa[cç][aã]o|publicidade|propaganda/i,
    /marca|branding|identidade|logo|logotipo|wordmark|rebrand|redesign/i,
    /produto|plataforma|app|interface|embalagem|loja|sede|escrit[oó]rio/i,
    /pesquisa|relat[oó]rio|estudo|dados|ranking/i,
    /parceria|aquisi[cç][aã]o|fus[aã]o|contrata|nomeia/i,
  ];
  for (const signal of relevanceSignals) {
    if (signal.test(text)) score += 12;
  }

  if (AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text)) score -= 45;
  if (isAgencyOnlyTopic(rawText)) score -= 120;
  if (/newsletter|opini[aã]o|coluna|podcast|agenda|evento ao vivo/i.test(text)) score -= 20;
  if (item?.imageUrl) score += 10;

  return score;
}

function stripHtml(value) {
  return String(value || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBasicEntities(value) {
  return String(value || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&ndash;|&#8211;|&#x2013;/gi, '-')
    .replace(/&mdash;|&#8212;|&#x2014;/gi, '-')
    .replace(/&lsquo;|&#8216;|&#x2018;/gi, "'")
    .replace(/&rsquo;|&#8217;|&#x2019;/gi, "'")
    .replace(/&ldquo;|&#8220;|&#x201c;/gi, '"')
    .replace(/&rdquo;|&#8221;|&#x201d;/gi, '"')
    .replace(/&#(\d+);/g, (_, code) => {
      const point = Number.parseInt(code, 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const point = Number.parseInt(code, 16);
      return Number.isFinite(point) ? String.fromCodePoint(point) : '';
    });
}

function normalizePublicUrl(value, baseUrl = '') {
  const raw = decodeBasicEntities(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, baseUrl || undefined);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function isInstagramPermalink(value) {
  const normalizedUrl = normalizePublicUrl(value);
  if (!normalizedUrl) return false;
  try {
    const url = new URL(normalizedUrl);
    return /(^|\.)instagram\.com$/i.test(url.hostname) && /^\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function extractImageUrlFromMarkup(markup, baseUrl) {
  const patterns = [
    /<meta[^>]+(?:property|name|itemprop)=["'](?:og:image(?::secure_url)?|twitter:image|image)["'][^>]+content=["']([^"']+)["'][^>]*>/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["'](?:og:image(?::secure_url)?|twitter:image|image)["'][^>]*>/i,
    /<media:content[^>]+url=["']([^"']+)["'][^>]*>/i,
    /<media:thumbnail[^>]+url=["']([^"']+)["'][^>]*>/i,
    /<enclosure[^>]+url=["']([^"']+)["'][^>]*(?:type=["']image\/[^"']+["'])?[^>]*>/i,
    /<img[^>]+(?:data-src|data-original|data-lazy-src)=["']([^"']+)["'][^>]*>/i,
    /<img[^>]+srcset=["']([^"'\s,]+)[^"']*["'][^>]*>/i,
    /<img[^>]+src=["']([^"']+)["'][^>]*>/i,
  ];
  for (const pattern of patterns) {
    const match = String(markup || '').match(pattern);
    const imageUrl = normalizePublicUrl(match?.[1], baseUrl);
    if (imageUrl) return imageUrl;
  }
  return '';
}

function mapTopicToDbCategory(topic) {
  const normalized = String(topic || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const startsWithTopic = (topicName) => normalized === topicName || normalized.startsWith(`${topicName} `);
  const declaredTopic = ['marketing', 'branding', 'design', 'tecnologia', 'criatividade', 'opiniao']
    .find((topicName) => startsWithTopic(topicName));
  const signalText = declaredTopic ? normalized.slice(declaredTopic.length).trim() : normalized;

  if (declaredTopic === 'opiniao' || /\b(opiniao|coluna|ensaio)\b/i.test(signalText)) return 'opiniao';

  const countSignalMatches = (pattern) => (signalText.match(pattern) || []).length;
  const brandingMatches = countSignalMatches(/\b(branding|brand strategy|brand refresh|brand identity|identidade visual|identidade de marca|sistema de marca|posicionamento|reposicionamento|reposiciona|reposicionar|reputacao|arquitetura de marca|logo|logotipo|wordmark|naming|slogan|tagline|plataforma de marca|ativo de marca|ativos de marca|brand asset|branding sonoro|sonic branding|jingle)\b/gi);
  const techMatches = countSignalMatches(/\b(ia|ai|inteligencia artificial|modelo generativo|tecnologia|tech|plataforma|plataformas|app|aplicativo|software|automacao|algoritmo|dados|data|analytics|cloud|nuvem|chatbot|openai|chatgpt|google|meta|tiktok|youtube|linkedin|adobe|canva|figma|mozilla|firefox|nvidia|microsoft|apple|amazon ads|martech|adtech)\b/gi);
  const marketMatches = countSignalMatches(/\b(marketing|midia|publicidade|varejo|consumo|consumidor|cliente|clientes|vendas|receita|mercado|categoria|preco|loja|lojas|shopping|canal|distribuicao|e-commerce|ecommerce|lanca|pre-lanca|relanca|produto|produtos|linha|portfolio|zero acucar|zero lactose|amplia alcance|expansao|reestruturacao|hard discount|supermercado|foodservice|mobilidade|servicos financeiros|carros eletricos|automotivo|estreia|chega)\b/gi);
  const designMatches = countSignalMatches(/\b(design|ux|ui|interface|experiencia do usuario|layout|tipografia|sistema visual|embalagem|packaging|produto digital)\b/gi);
  const creativeMatches = countSignalMatches(/\b(criatividade|campanha|conteudo|audiovisual|filme|creator|influenciador|social|cultura digital|ativacao|peca|anuncio|festival|cannes)\b/gi);

  const scores = {
    mercados: marketMatches * 12,
    economia: brandingMatches * 24,
    empresas: designMatches * 15,
    geopolitica: techMatches * 16,
    agro: creativeMatches * 14,
  };

  const declaredCategory = {
    marketing: 'mercados',
    branding: 'economia',
    design: 'empresas',
    tecnologia: 'geopolitica',
    criatividade: 'agro',
  }[declaredTopic];
  if (declaredCategory) scores[declaredCategory] += declaredTopic === 'branding' ? 3 : 8;
  if (marketMatches >= 3) scores.mercados += 10;
  if (techMatches >= 2) scores.geopolitica += 8;
  if (brandingMatches && /\b(identidade|rebrand|redesign|logo|logotipo|wordmark|posicionamento|reposicionamento|reposiciona|reposicionar|plataforma de marca|ativo de marca|ativos de marca|branding sonoro|jingle)\b/i.test(signalText)) {
    scores.economia += 14;
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (ranked[0]?.[1] > 0) return ranked[0][0];
  return declaredCategory || 'mercados';
}

function getPool() {
  if (!DATABASE_URL) return null;
  return new Pool({
    connectionString: DATABASE_URL,
    ssl: DATABASE_URL.includes('sslmode=disable') ? undefined : { rejectUnauthorized: false },
    max: 1,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 5000,
    allowExitOnIdle: true,
  });
}

async function queryWithRetry(pool, queryText, params = [], label = 'consulta') {
  const attempts = Number.isFinite(DB_QUERY_RETRY_ATTEMPTS) && DB_QUERY_RETRY_ATTEMPTS > 0
    ? DB_QUERY_RETRY_ATTEMPTS
    : 5;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await pool.query(queryText, params);
    } catch (error) {
      if (attempt >= attempts || !isTransientDatabaseError(error)) {
        throw error;
      }

      const waitMs = (attempt * 1500) + crypto.randomInt(250, 1250);
      console.warn(`Banco ocupado em ${label}; nova tentativa ${attempt + 1}/${attempts} em ${waitMs}ms.`);
      await sleep(waitMs);
    }
  }

  throw new Error(`Falha inesperada ao executar ${label}.`);
}

async function fetchWithTimeout(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/rss+xml, application/xml, text/xml, text/html;q=0.8',
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

function extractFeedItems(xml, sourceName, sourceUrl, sourceTier) {
  const blocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>|<entry\b[\s\S]*?<\/entry>/gi)]
    .map((match) => match[0])
    .slice(0, 8);
  return blocks.map((block) => {
    const title = stripHtml((block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/^<!\[CDATA\[|\]\]>$/g, ''));
    const link = stripHtml(block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i)?.[1] || block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] || sourceUrl);
    const description = stripHtml((block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] || block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i)?.[1] || '').replace(/^<!\[CDATA\[|\]\]>$/g, ''));
    const publishedAt = stripHtml(block.match(/<(pubDate|published|updated)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] || '');
    const imageUrl = extractImageUrlFromMarkup(block, sourceUrl);
    return { sourceName, sourceUrl, sourceTier, title, link, description, publishedAt, imageUrl };
  }).filter((item) => item.title.length > 12);
}

function extractHtmlItems(html, sourceName, sourceUrl, sourceTier) {
  const titleMatches = [...html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]{20,240}?)<\/a>/gi)]
    .slice(0, 60)
    .map((match) => ({
      sourceName,
      sourceUrl,
      sourceTier,
      title: stripHtml(match[2]),
      link: new URL(match[1], sourceUrl).toString(),
      description: '',
      publishedAt: '',
      imageUrl: '',
    }))
    .filter((item) => item.title.length >= 30 && !/cookie|privacy|newsletter|login|subscribe/i.test(item.title));
  const seen = new Set();
  return titleMatches.filter((item) => {
    const key = `${item.title}|${item.link}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 6);
}

async function discoverItemsForSource([sourceName, sourceUrl, sourceTier = 'brand_marketing']) {
  const candidates = [
    `${sourceUrl.replace(/\/+$/, '')}/feed/`,
    `${sourceUrl.replace(/\/+$/, '')}/rss/`,
    `${sourceUrl.replace(/\/+$/, '')}/feed.xml`,
    sourceUrl,
  ];
  for (const candidate of candidates) {
    try {
      const response = await fetchWithTimeout(candidate);
      if (!response.ok) continue;
      const text = await response.text();
      const items = /<rss|<feed|<item|<entry/i.test(text)
        ? extractFeedItems(text, sourceName, sourceUrl, sourceTier)
        : extractHtmlItems(text, sourceName, sourceUrl, sourceTier);
      if (items.length) return items;
    } catch {
      // Segue para a próxima variação de feed.
    }
  }
  return [];
}

async function collectResearchItemWindows() {
  const batches = await Promise.allSettled(SOURCES.map(discoverItemsForSource));
  const items = batches.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  const primaryMinutes = getPrimaryRecentNewsWindowMinutes();
  const fallbackMinutes = getFallbackRecentNewsWindowMinutes();
  const primaryItems = dedupeAndRankResearchItems(items.filter((item) => isFromNewsWindow(item, primaryMinutes)));
  const fallbackItems = fallbackMinutes > primaryMinutes
    ? dedupeAndRankResearchItems(items.filter((item) => isFromNewsWindow(item, fallbackMinutes)))
    : primaryItems;

  console.log(`Fontes visitadas: ${SOURCES.length}. Pautas com data na janela recente (${formatRecentNewsWindowLabel(primaryMinutes)}): ${primaryItems.length}. Fallback (${formatRecentNewsWindowLabel(fallbackMinutes)}): ${fallbackItems.length}.`);
  return {
    primary: { minutes: primaryMinutes, label: formatRecentNewsWindowLabel(primaryMinutes), items: primaryItems },
    fallback: { minutes: fallbackMinutes, label: formatRecentNewsWindowLabel(fallbackMinutes), items: fallbackItems },
  };
}

async function shouldSkipForInterval(pool) {
  if (!pool || !Number.isFinite(MIN_INTERVAL_MINUTES) || MIN_INTERVAL_MINUTES <= 0) return false;
  const { rows } = await queryWithRetry(pool,
    "select max(created_at) as last_created_at from public.posts where source_kind = 'automation' and deleted_at is null",
    [],
    'intervalo da automação',
  );
  const last = rows[0]?.last_created_at ? new Date(rows[0].last_created_at).getTime() : 0;
  return Boolean(last && Date.now() - last < MIN_INTERVAL_MINUTES * 60 * 1000);
}

async function sourceAlreadyUsed(pool, url) {
  if (!pool || !url) return false;
  const { rows } = await queryWithRetry(pool,
    "select 1 from public.posts where editorial_meta->>'primaryUrl' = $1 and deleted_at is null limit 1",
    [url],
    'verificação de fonte usada',
  );
  return rows.length > 0;
}

async function fetchUsedSourceUrls(pool) {
  if (!pool) return new Set();
  const { rows } = await queryWithRetry(pool,
    `
    select distinct editorial_meta->>'primaryUrl' as url
    from public.posts
    where deleted_at is null
      and editorial_meta ? 'primaryUrl'
      and editorial_meta->>'primaryUrl' is not null
      and created_at >= now() - interval '90 days'
    `,
    [],
    'fontes ja usadas',
  );
  return new Set(rows.map((row) => normalizePublicUrl(row.url)).filter(Boolean));
}

async function fetchRecentTopics(pool) {
  if (!pool) return [];
  const { rows } = await queryWithRetry(pool,
    `
    select title
    from public.posts
    where deleted_at is null
      and status in ('published'::public.post_status, 'draft'::public.post_status, 'pending_review'::public.post_status)
      and coalesce(published_at, created_at) >= now() - interval '21 days'
    order by coalesce(published_at, created_at) desc
    limit 80
    `,
    [],
    'temas recentes',
  );
  return rows.map((row) => row.title || '').filter(Boolean);
}

function topicAlreadyCovered(item, recentTopics) {
  const itemText = `${item.title || ''} ${item.description || ''} ${item.sourceName || ''}`;
  return recentTopics.some((topic) => isClearlyDuplicateTopic(itemText, topic));
}

function articleAlreadyCovered(article, recentTopics) {
  const articleText = [
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(article.content) ? article.content : []),
  ].join(' ');
  return recentTopics.some((topic) => isClearlyDuplicateTopic(articleText, topic));
}

const AUTOMATION_CONCRETE_TOPIC_PATTERN = /(marca|brand|empresa|companhia|plataforma|app|aplicativo|produto|campanha|lan[cç]amento|an[uú]ncio|atualiza|mudan[cç]a|novo|nova|rebrand|redesign|identidade|logo|logotipo|wordmark|embalagem|packaging|interface|loja|sede|escrit[oó]rio|evento|festival|pr[eê]mio|pesquisa|relat[oó]rio|estudo|dados|ranking|aquisi[cç][aã]o|fus[aã]o|parceria|contrata|nomeia|expande|chega|apresenta|testa|remove|altera|encerra|abre|fecha)/i;
const AUTOMATION_ABSTRACT_TOPIC_PATTERN = /(hiperfragmenta[cç][aã]o|relev[aâ]ncia cultural|governan[cç]a de marca|planos de rebrand|branding sozinho|estrat[eé]gia de marca|tend[eê]ncias de marketing|futuro da publicidade|reflex[aã]o|opini[aã]o|ensaio|manual|playbook|aprendizados|como marcas devem|desafio das marcas|press[aã]o por performance)/i;

function hasConcreteAutomationSubject(article) {
  const text = [
    article.title,
    article.subtitle,
    article.summary,
    article.primarySourceName,
    article.primarySourceUrl,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].join(' ');
  const subjects = getArticleSubjects(article);
  const hasNamedSubject = subjects.length > 0;
  const hasConcreteTerm = AUTOMATION_CONCRETE_TOPIC_PATTERN.test(text);
  const hasStrategicRelevance = hasStrategicPortalRelevance(text);
  const isAbstract = AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text)
    && !/(google|instagram|coca|kantar|waymo|meta|ray-ban|tiktok|youtube|netflix|spotify|nike|adidas|apple|microsoft|openai|cannes|d&ad|super bowl|superbowl)/i.test(text);
  return hasNamedSubject && hasConcreteTerm && hasStrategicRelevance && !isAbstract;
}

function hasConcreteResearchSubject(item) {
  const text = [
    item.title,
    item.description,
    item.link,
  ].join(' ');
  const subjects = extractNamedSubjects(`${item.title || ''} ${item.description || ''}`);
  const hasNamedSubject = subjects.length > 0;
  const hasConcreteTerm = AUTOMATION_CONCRETE_TOPIC_PATTERN.test(text);
  const hasStrategicRelevance = hasStrategicPortalRelevance(text);
  const isAbstract = AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text);
  return hasNamedSubject && hasConcreteTerm && hasStrategicRelevance && !isAbstract;
}

function hasTriageableResearchSubject(item) {
  const text = [
    item.title,
    item.description,
    item.link,
  ].join(' ');
  const subjects = extractNamedSubjects(`${item.title || ''} ${item.description || ''}`);
  const hasNamedSubject = subjects.length > 0 || hasKnownEnterpriseSubject(text);
  const relevanceScore = scoreStrategicAudienceRelevance(text);
  const hasBusinessSignal = relevanceScore >= 16 || /(marca|brand|empresa|companhia|produto|plataforma|app|varejo|consumo|cliente|dados|pesquisa|relat[oó]rio|IA\b|AI\b|marketing|neg[oó]cio|receita|crescimento|expans[aã]o)/i.test(text);
  const isColdAbstract = AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text) && !hasKnownEnterpriseSubject(text);
  return hasNamedSubject && hasBusinessSignal && !isAgencyOnlyTopic(text) && !isColdAbstract;
}

async function fetchInternalLinkCandidates(pool) {
  if (!pool) return [];
  const { rows } = await queryWithRetry(pool,
    `
    select title, slug, category
    from public.posts
    where deleted_at is null
      and status = 'published'::public.post_status
      and slug is not null
      and title !~* '(^\\s*quando\\b|\\bplaybook\\b|\\bmanual\\s+para\\s+CMOs\\b|\\bCMOs\\s+brasileiros\\b)'
    order by coalesce(published_at, created_at) desc
    limit 24
    `,
    [],
    'links internos',
  );
  return rows
    .map((row) => ({
      title: cleanMarkdownLabel(row.title, 'matéria do AS Noticias'),
      url: `${PORTAL_ORIGIN}/noticia/${row.slug}`,
      category: row.category,
    }))
    .filter((item) => item.title && item.url);
}

function buildEditorialPrompt(items, internalLinks = [], recentTopics = []) {
  const research = items.map((item, index) => `${index + 1}. ${item.sourceName}: ${item.title}\nPublicado: ${item.publishedAt || 'sem data'}\nURL: ${item.link}\nResumo disponível: ${item.description || 'sem resumo'}`).join('\n\n');
  const internalContext = internalLinks.length
    ? internalLinks.map((item, index) => `${index + 1}. ${item.title}\nURL: ${item.url}\nCategoria: ${item.category || 'portal'}`).join('\n\n')
    : 'Nenhuma matéria interna disponível ainda.';
  const recentContext = recentTopics.length
    ? recentTopics.slice(0, 14).map((topic, index) => `${index + 1}. ${cleanMarkdownLabel(String(topic).slice(0, 220), 'tema recente')}`).join('\n')
    : 'Nenhum tema recente registrado.';
  const recentWindowLabel = formatRecentNewsWindowLabel();
  return `
Você é a redação do AS Noticias, um portal local de Archena, Valle de Ricote e Región de Murcia.

Use as pautas abaixo apenas como referência jornalística. Não copie frases, não traduza literalmente e não reescreva matéria de terceiros. Produza uma matéria original em espanhol da Espanha, com foco local, serviço público e impacto real para moradores, comércios, visitantes, associações, clubes, saúde, festas, acontecimentos, ayuntamientos e entorno do Valle de Ricote.

Evite temas nacionais, genéricos ou frios quando não houver impacto claro para Archena e arredores. Se a pauta não tiver relevância local concreta, retorne "skip": true.

Regras obrigatórias do texto:
- Escreva como portal de notícias. Não use fórmula de artigo de opinião, aula, consultoria ou "manual".
- A pauta 1 da lista é a pauta âncora desta tentativa. Use a pauta 1 como assunto principal da matéria. As demais pautas entram apenas como contexto e não podem substituir a pauta âncora.
- O foco editorial é local: noticias, deporte, salud, comercio, novedades, fiestas, sucesos, agenda, avisos públicos, turismo, servicios municipales e temas relevantes para Archena e municípios próximos.
- A automação só deve cobrir fatos concretos, verificáveis e recentes. Não transforme opinião, ensaio, rumor, tendência abstrata ou conteúdo sem data confiável em matéria automática.
- Use somente pautas publicadas na janela recente configurada (${recentWindowLabel}) nas fontes monitoradas. Não use pauta antiga, atemporal ou sem data confiável.
- Se as pautas forem abstratas, frias ou opinativas, retorne uma notícia factual a partir de outra pauta concreta da lista. Se nenhuma pauta concreta existir, retorne JSON com "skip": true e "skipReason": "sem pauta factual concreta".
- Considere duplicidade apenas quando a pauta, o fato ou a manchete forem essencialmente a mesma notícia já publicada. Nunca descarte uma pauta por palavras soltas, tema amplo, categoria parecida ou empresa citada em outro contexto.
- Nunca use títulos com "Quando..." como abertura recorrente, "playbook", "manual para CMOs", "CMOs brasileiros" ou variações desse formato.
- O título precisa parecer manchete factual para negócios: marca/empresa/plataforma + ação/notícia + consequência editorial. Evite agência como sujeito da manchete, exceto quando a notícia tiver impacto de negócio claro.
- Não escreva frases como "a matéria cruza contexto", "a apuração parte de", "segundo [portal concorrente]" ou qualquer fórmula que dê protagonismo editorial a outro veículo. A notícia é do AS Noticias.
- Não cite nomes de veículos concorrentes dentro do texto editorial, exceto quando o próprio veículo for o assunto da notícia. Fontes externas ficam apenas em consultedSources/editorial_meta para aparecerem pequenas no final da página.
- Dentro de "content", inclua pelo menos 3 hiperlinks internos do AS Noticias quando houver matérias internas disponíveis: um no começo, um no meio e um no fim. Use apenas palavras-chave ou frases que já pertencem naturalmente ao parágrafo. Não crie chamada, não escreva "leia também", não direcione o texto e não acrescente uma seção de links.
- Estruture "content" com subtítulos H2 em Markdown usando blocos separados que começam com "## ". Use pelo menos 3 subtítulos objetivos e úteis para SEO.
- Defina uma palavra-chave de foco em espanhol, específica e natural. Use essa palavra-chave no título ou subtítulo quando fizer sentido, no primeiro parágrafo e em pelo menos um H2, sem repetição forçada.
- Crie "metaDescription" entre 135 e 158 caracteres, com a palavra-chave de foco ou variação próxima, escrita para clique no Google.
- Use palavras de sinalização em espanhol para fluidez, como "Además", "Por tanto", "En este sentido", "Finalmente" e "Sin embargo", sem exagerar.
- Não repita a palavra-chave de foco de forma artificial. Prefira sinônimos e variações naturais.
- Toda imagem precisa ter alt SEO descritivo, legenda factual e relação direta com o fato. Nome de arquivo/capa deve ser otimizado em WebP 16:9 quando for publicado.
- Use links externos dentro de "content" apenas para fonte oficial, post oficial, relatório oficial, página pública da marca, campanha, produto ou referência visual citada. Nunca use links externos para frases de muleta editorial.
- Se o assunto citar pessoa pública, liderança, executivo, fundador, CMO/CEO/CCO, marca, empresa, produto, embalagem, logo, nova imagem, nova sede, novo escritório, rebrand, campanha, interface, loja, identidade visual, peça, fachada, showroom, key visual ou imagem pública, inclua em "visualReferences" pelo menos uma referência pública real com sourceUrl e caption. Se houver imageUrl pública nessa página, informe também. Não invente imagem nem use referência genérica.
- A capa nunca pode ser genérica quando a pauta tiver marca, campanha, logo, produto, escritório, interface ou peça visual pública. A capa precisa refletir diretamente a marca, matéria, órgão, empresa ou produto citado.
- Se a notícia for sobre pessoa, use/reimagine a foto pública da fonte como referência. Se for sobre novo logo, wordmark, identidade visual, campanha, embalagem, interface ou produto, use/reimagine uma imagem pública real dessa referência visual. Nesse caso é permitido que o próprio logo/wordmark/peça apareça na imagem, porque ele é o assunto da matéria.
- Para capa, prefira fotografia real, aplicação do sistema visual, produto em uso, campanha, embalagem, interface ou cena oficial da pauta. Evite wordmark/logo isolado ou comparativo com texto quando houver uma aplicação real disponível.
- Não use como capa imagem genérica de mesa, celular, escritório, pessoa usando app, gradiente abstrato ou cena "inspirada" quando existir referência pública real da marca/produto/notícia.
- Para marcas/produtos, a marca/logo/embalagem precisa aparecer aplicada na imagem final, como no padrão aprovado para Eskort. Para pessoas, as pessoas reais precisam aparecer/reaparecer na imagem final, como no padrão aprovado para DAVID.
- Depois de escrever a matéria, avalie caso a caso se uma imagem no meio do texto realmente melhora a compreensão do leitor. Não decida por categoria fixa: pense no fato, no texto, no que a capa já mostra e no que o leitor precisa visualizar. Use inlineVisual.needed=true só quando a ausência da imagem deixaria a matéria menos clara ou menos verificável. Use false quando a imagem seria apenas decoração, contexto genérico, cópia fraca da fonte ou repetição da capa.
- Nunca insira imagem de fonte genérica, contextual, baixa qualidade, cidade, escritório, mesa, celular, ilustração solta ou captions do tipo "Referência visual pública citada pela fonte...". Não mencione esta decisão nem a lógica visual dentro do texto da matéria.
- A capa precisa sair em formato 16:9 no resultado final da publicação.
- Não invente texto artificial, headline ou mockup genérico dentro da imagem. Texto só é aceitável quando faz parte da referência pública real citada.
- Nunca escolha capa com texto excessivo (slogans, cartelas, chamadas em letras grandes, marcas d'água ou arte de apresentação). Busque enquadramento de fotografia real de marca/produto/evento.
- Se a referência visual pública for uma publicação do Instagram, coloque também no array "content" um bloco separado exatamente neste formato: "[instagram](https://www.instagram.com/p/.../)". Esse bloco deve aparecer perto do trecho que comenta a referência visual.
- Use "isBreaking": true apenas para notícia realmente quente: lançamento, mudança oficial de plataforma, atualização de marca, campanha recém-publicada, movimento relevante de mercado ou fato com urgência editorial. Caso seja análise fria, estudo, prêmio, contratação, bastidor de agência ou opinião, use false.
- Use "isFeatured": true apenas quando a matéria realmente merecer chamada de destaque: marca/empresa grande, mudança estratégica, lançamento relevante, rebrand, campanha de alto impacto, produto/plataforma importante, aquisição/parceria estratégica ou dado forte para CMO/CEO. Rotina de agência, prêmio, contratação, estudo frio, tendência genérica ou notícia sem consequência clara deve ser false.
- Classifique "categoryTopic" pelo assunto principal, não por palavras genéricas como "marca" ou "marcas": tecnologia para IA, dados, plataformas, software, apps e automação; marketing para varejo, consumo, mídia, publicidade, produto, lançamento comercial, crescimento, receita e movimentos de mercado; branding apenas quando a notícia for sobre identidade, posicionamento, reputação, rebrand, logo, naming, plataforma/ativo de marca ou arquitetura de marca; design para UX/UI, interface, sistema visual, embalagem ou produto digital; criatividade para campanha, conteúdo, audiovisual, creators, ativações e cultura digital; opiniao apenas para coluna/análise opinativa.

Retorne somente JSON válido, sem texto fora do JSON, neste formato:
{
  "title": "título jornalístico com até 120 caracteres",
  "subtitle": "subtítulo opcional",
  "summary": "resumo entre 130 e 280 caracteres",
  "categoryTopic": "marketing | branding | design | tecnologia | criatividade | opiniao",
  "tags": ["tag1", "tag2"],
  "isBreaking": false,
  "isFeatured": false,
  "primarySourceName": "nome da fonte principal",
  "primarySourceUrl": "url da fonte principal",
  "consultedSources": [{"name":"...", "url":"..."}],
  "focusKeyword": "palavra-chave de foco em espanhol",
  "metaDescription": "meta description entre 135 e 158 caracteres",
  "visualReferences": [{"label":"referência visual citada", "sourceUrl":"url pública da referência", "imageUrl":"url pública da imagem quando houver", "caption":"legenda factual"}],
  "inlineVisual": {"needed": false, "reason": "decisão editorial interna, não publicar no texto", "caption": "legenda factual se needed=true", "placementAfterParagraph": 2, "generateIfMissing": false, "prompt": "prompt em inglês para imagem de apoio se uma imagem no corpo for necessária e nenhuma referência pública boa estiver disponível"},
  "content": ["parágrafo 1 com [hiperlink](https://...)", "parágrafo 2", "parágrafo 3", "parágrafo 4", "parágrafo 5", "parágrafo 6"],
  "imagePrompt": "prompt em inglês para reimaginar a capa a partir das referências públicas da pauta; cite exatamente qual pessoa, marca, produto, logo, sede, embalagem, interface ou aplicação precisa aparecer; sem texto artificial, headline ou metáforas genéricas"
}

Pautas pesquisadas:
${research}

Matérias internas disponíveis para linkagem contextual:
${internalContext}

Manchetes recentes que devem ser evitadas apenas se a nova pauta for a mesma notícia:
${recentContext}
`;
}

const REJECTED_NEWS_TITLE_PATTERN = /(^\s*quando\b|\bplaybook\b|\bmanual\s+para\s+CMOs\b|\bCMOs\s+brasileiros\b)/i;

function isRejectedNewsTitle(title) {
  return REJECTED_NEWS_TITLE_PATTERN.test(String(title || ''));
}

async function generateArticle(items, internalLinks = [], recentTopics = []) {
  if (!OPENAI_API_KEY) throw new Error('OPENAI_API_KEY ausente.');
  const basePrompt = buildEditorialPrompt(items, internalLinks, recentTopics);
  let rejectedTitle = '';

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetchOpenAiWithRetry('texto', 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_CHAT_MODEL,
        messages: [
          { role: 'system', content: 'Escreva como uma redação local do AS Noticias em espanhol da Espanha, com foco em Archena, Valle de Ricote e Región de Murcia.' },
          {
            role: 'user',
            content: rejectedTitle
              ? `${basePrompt}\n\nO título anterior foi rejeitado por parecer artigo/consultoria: "${rejectedTitle}". Gere outra matéria com manchete factual de notícia.`
              : basePrompt,
          },
        ],
        response_format: { type: 'json_object' },
      }),
    }, OPENAI_TEXT_RETRY_ATTEMPTS);
    const payload = await response.json();
    const article = JSON.parse(payload.choices?.[0]?.message?.content || '{}');
    if (!isRejectedNewsTitle(article.title)) return article;
    rejectedTitle = String(article.title || '');
  }

  throw new Error(`Titulo gerado rejeitado por formato editorial inadequado: ${rejectedTitle}`);
}

function classifyCoverSubject(article) {
  const text = normalizeText([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(article.content) ? article.content : []),
  ].join(' '));

  if (/\b(pessoa|executivo|executiva|ceo|cmo|cco|fundador|fundadora|diretor|diretora|lider|lideranca|lideranca|presidente|nomeia|contrata|promove|assume|chaves|pretto)\b/i.test(text)) {
    return 'person';
  }
  if (/\b(produto|embalagem|packaging|linha|sabor|steak|grillers|gloss|app|interface|plataforma|loja|varejo|showroom)\b/i.test(text)) {
    return 'product';
  }
  if (/\b(logo|logotipo|wordmark|identidade|rebrand|redesign|marca|brand|campanha|sede|fachada|escritorio|escritório)\b/i.test(text)) {
    return 'brand';
  }
  return 'business';
}

async function referenceImageToInputDataUrl(imageUrl, source = 'referência') {
  const normalizedUrl = normalizePublicUrl(imageUrl);
  if (!normalizedUrl || /\.svg(?:$|[?#])/i.test(normalizedUrl)) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(normalizedUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        Referer: normalizePublicUrl(source) || PORTAL_ORIGIN,
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
    if (!response.ok) return null;

    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/') || /svg/i.test(contentType)) return null;

    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) return null;

    const image = sharp(buffer).rotate();
    const metadata = await image.metadata();
    if (!metadata.width || !metadata.height || metadata.width < 260 || metadata.height < 180) return null;

    const preparedBuffer = await image
      .resize(1536, 1536, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .png({ compressionLevel: 9 })
      .toBuffer();

    return {
      imageUrl: `data:image/png;base64,${preparedBuffer.toString('base64')}`,
      sourceUrl: normalizedUrl,
      width: metadata.width,
      height: metadata.height,
    };
  } catch (error) {
    console.warn(`Falha ao preparar imagem de referência (${source}): ${error.message}`);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function buildReferenceImageInputs(referenceImages = []) {
  const inputs = [];
  const seen = new Set();
  for (const reference of referenceImages) {
    const url = normalizePublicUrl(reference?.url || reference?.imageUrl || reference?.originalUrl);
    if (!url || seen.has(url) || isLikelyWeakCoverImageCandidate(url, reference?.caption)) continue;
    seen.add(url);
    const prepared = await referenceImageToInputDataUrl(url, reference?.sourceUrl || reference?.sourceName || reference?.caption || 'referência visual');
    if (prepared) inputs.push(prepared);
    if (inputs.length >= 3) break;
  }
  return inputs;
}

function buildGeneratedCoverPrompt(article, referenceInputs = []) {
  const subjectType = classifyCoverSubject(article);
  const articleContext = [
    `Title: ${article.title || ''}`,
    `Summary: ${article.summary || ''}`,
    `Source: ${article.primarySourceName || ''} ${article.primarySourceUrl || ''}`,
    `Tags: ${Array.isArray(article.tags) ? article.tags.join(', ') : ''}`,
  ].join('\n');

  const subjectRule = {
    person: 'If the story is about people, preserve the real public figures from the reference image: facial identity, hair, body type, age range and styling cues. Reimagine them only into a more polished editorial portrait.',
    product: 'If the story is about a product, packaging or retail item, preserve the real product/packaging/brand cues from the reference image and show the product in a credible branded application, like the approved Eskort cover.',
    brand: 'If the story is about a brand, logo, campaign, office, storefront or identity, make the brand application clearly visible in the environment. The named brand/logo must be present as a real application, not a floating headline.',
    business: 'If the story is a broader business move, anchor the image in the named company, public figure, product, platform, office, store, interface or official visual reference from the source.',
  }[subjectType];

  const referenceRule = referenceInputs.length
    ? 'Use the attached public reference image(s) as the factual base. Edit/reimagine from them. Do not replace them with generic business photography.'
    : 'No public image file was available in the payload. Create a concrete, article-specific cover anchored in the named public brand, person, product, company, office, storefront, interface or campaign. Do not use a generic office, generic product, generic meeting, generic hands-with-phone, abstract gradient, chart or stock metaphor.';

  return `${article.imagePrompt || ''}

AS Noticias cover standard:
${articleContext}

${referenceRule}
${subjectRule}

Create a polished, premium editorial news cover in 16:9. The result must look like the approved AS Noticias standard: specific subject, brand/person/product visible, tasteful composition, realistic light, no generic stock look.

Hard requirements:
- Never create a generic scene.
- People stories must show/reimagine the actual people from the source reference.
- Product stories must show/reimagine the actual product, packaging, label, logo or application from the source reference.
- Brand/company stories must show the brand/logo/name applied in a plausible real place: wall sign, packaging, storefront, interface, campaign piece, office plaque or product use.
- No unrelated people, no unrelated logos, no fake company names, no large title cards, no artificial news headline, no abstract gradients, no random charts, no generic office meeting, no generic phone-in-hand.
- Compose for a 16:9 news cover crop with the essential subject centered and enough margin for responsive cropping.`;
}

async function generateImage(article, referenceImages = []) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return '';
  if (!OPENAI_API_KEY || !article.imagePrompt) return '';

  const referenceInputs = await buildReferenceImageInputs(referenceImages);
  const prompt = buildGeneratedCoverPrompt(article, referenceInputs);
  const input = referenceInputs.length
    ? [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: prompt },
          ...referenceInputs.map((reference) => ({
            type: 'input_image',
            image_url: reference.imageUrl,
            detail: 'auto',
          })),
        ],
      },
    ]
    : prompt;

  let response = null;
  const requestBody = {
    model: OPENAI_IMAGE_MAIN_MODEL,
    input,
    tools: [
      {
        type: 'image_generation',
        action: referenceInputs.length ? 'edit' : 'generate',
        size: OPENAI_IMAGE_SIZE,
        quality: OPENAI_IMAGE_QUALITY,
        output_format: 'webp',
      },
    ],
    tool_choice: { type: 'image_generation' },
  };

  const retryAttempts = Number.isFinite(OPENAI_IMAGE_RETRY_ATTEMPTS) && OPENAI_IMAGE_RETRY_ATTEMPTS > 0
    ? OPENAI_IMAGE_RETRY_ATTEMPTS
    : 5;

  for (let attempt = 1; attempt <= retryAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 180000);
    try {
      response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
      });
    } catch (error) {
      console.warn(`Falha ao chamar OpenAI para imagem (tentativa ${attempt}/${retryAttempts}): ${error.message}`);
      response = null;
    } finally {
      clearTimeout(timeout);
    }

    if (response?.ok) break;

    const status = response?.status || 0;
    const openAiError = await readOpenAiError(response);
    const retryable = status === 0
      || status >= 500
      || (status === 429 && !isNonRetryableOpenAiLimit(openAiError.code, openAiError.type, openAiError.message));
    const codeLabel = openAiError.code || openAiError.type || openAiError.message || 'sem detalhe';
    console.warn(`Falha ao gerar imagem: ${status || 'network'} (${codeLabel}) tentativa ${attempt}/${retryAttempts}`);
    if (!retryable || attempt === retryAttempts) {
      if (status === 429 && isNonRetryableOpenAiLimit(openAiError.code, openAiError.type, openAiError.message)) {
        const error = new Error(`OpenAI imagem ${status} (${codeLabel})`);
        error.openAiQuotaExhausted = true;
        throw error;
      }
      return '';
    }
    const waitMs = Math.max(
      getOpenAiRetryAfterMs(response),
      (attempt * 15000) + crypto.randomInt(1000, 5000),
    );
    await sleep(waitMs);
  }

  if (!response?.ok) return '';
  const payload = await response.json();
  const imageOutput = Array.isArray(payload.output)
    ? payload.output.find((item) => item?.type === 'image_generation_call')
    : null;
  const generatedResult = imageOutput?.result || imageOutput?.content?.[0]?.image_url || imageOutput?.content?.[0]?.url || '';

  let generatedBuffer;
  if (typeof generatedResult === 'string' && /^[A-Za-z0-9+/=]+$/.test(generatedResult)) {
    generatedBuffer = Buffer.from(generatedResult, 'base64');
  } else if (typeof generatedResult === 'string' && /^https?:\/\//i.test(generatedResult)) {
    const imageResponse = await fetch(generatedResult, { method: 'GET' });
    if (!imageResponse.ok) return '';
    generatedBuffer = Buffer.from(await imageResponse.arrayBuffer());
  } else {
    return '';
  }

  const normalizedBuffer = await normalizeImageToSixteenByNine(generatedBuffer, 'imagem gerada por IA');
  if (!normalizedBuffer) return '';

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const path = `automation/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${slugify(article.title)}.webp`;
  const { error } = await supabase.storage.from('post-images').upload(path, normalizedBuffer, {
    contentType: 'image/webp',
    upsert: false,
  });
  if (error) {
    console.warn(`Falha ao subir imagem: ${error.message}`);
    return '';
  }
  const { data } = supabase.storage.from('post-images').getPublicUrl(path);
  return data.publicUrl || '';
}

function isSupabasePostImageUrl(url) {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/post-images\/\S+$/i.test(String(url || '').trim());
}

async function mirrorReferenceImageToSupabase(imageUrl, slug) {
  if (!imageUrl || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return imageUrl;
  if (/\.svg(?:$|[?#])/i.test(imageUrl)) return '';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    if (isLikelyWeakCoverImageCandidate(imageUrl)) {
      return '';
    }

    const response = await fetch(imageUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        Referer: PORTAL_ORIGIN,
        'User-Agent': EDITORIAL_USER_AGENT,
      },
    });
    if (!response.ok) return imageUrl;

    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return imageUrl;
    if (/svg/i.test(contentType)) return '';

    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) return imageUrl;
    if (imageUrl.startsWith(`${SUPABASE_URL}/storage/v1/object/public/post-images/`)) {
      const metadata = await sharp(buffer).metadata().catch(() => ({}));
      const ratio = metadata.width && metadata.height ? metadata.width / metadata.height : 0;
      if (metadata.width >= COVER_TARGET_WIDTH && metadata.height >= COVER_TARGET_HEIGHT && Math.abs(ratio - COVER_TARGET_RATIO) <= 0.02) {
        return imageUrl;
      }
    }

    const normalizedBuffer = await normalizeImageToSixteenByNine(buffer, `referência ${slug}`);
    if (!normalizedBuffer) return '';

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const hash = crypto.createHash('sha1').update(imageUrl).digest('hex').slice(0, 12);
    const objectPath = `references/${new Date().toISOString().slice(0, 10)}/${slug}-${hash}.webp`;
    const { error } = await supabase.storage.from('post-images').upload(objectPath, normalizedBuffer, {
      contentType: 'image/webp',
      upsert: true,
    });
    if (error) {
      console.warn(`Referência visual mantida na URL pública (${slug}): ${error.message}`);
      return '';
    }

    const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
    return data.publicUrl || imageUrl;
  } catch (error) {
    console.warn(`Referência visual mantida na URL pública (${slug}): ${error.message}`);
    return '';
  } finally {
    clearTimeout(timeout);
  }
}

function hasPortalLink(blocks) {
  return blocks.some((block) => /\[[^\]]+\]\((?:https:\/\/asnoticias\.es\/noticia\/|https:\/\/portal\.oformi\.com\.br\/noticia\/|\/noticia\/)[^)]+\)/i.test(String(block || '')));
}

function countPortalLinks(blocks) {
  return blocks.reduce((total, block) => {
    const matches = String(block || '').match(/\[[^\]]+\]\((?:https:\/\/asnoticias\.es\/noticia\/|https:\/\/portal\.oformi\.com\.br\/noticia\/|\/noticia\/)[^)]+\)/gi);
    return total + (matches ? matches.length : 0);
  }, 0);
}

function cleanMarkdownLabel(value, fallback = 'fonte') {
  const label = stripHtml(value)
    .replace(/[\[\]()`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (label || fallback).slice(0, 90);
}

function collectSourceLinks(article, researchItems) {
  const links = [];
  const seen = new Set();
  const addLink = (name, url) => {
    const normalizedUrl = normalizePublicUrl(url);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    seen.add(normalizedUrl);
    links.push({ name: cleanMarkdownLabel(name, 'fonte'), url: normalizedUrl });
  };

  addLink(article.primarySourceName, article.primarySourceUrl);
  for (const source of Array.isArray(article.consultedSources) ? article.consultedSources : []) {
    if (typeof source === 'string') {
      const url = normalizePublicUrl(source);
      addLink(url ? new URL(url).hostname.replace(/^www\./, '') : source, source);
    } else if (source && typeof source === 'object') {
      addLink(source.name || source.title || source.sourceName, source.url || source.link);
    }
  }
  for (const item of researchItems) addLink(item.sourceName, item.link);
  return links.slice(0, 6);
}

function ensureHyperlinks(content) {
  return content;
}

function scoreInternalLink(link, article) {
  const haystack = [
    article.title,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(article.content) ? article.content : []),
  ].join(' ').toLowerCase();
  const words = String(link.title || '')
    .toLowerCase()
    .split(/[^a-z0-9áéíóúâêôãõç]+/i)
    .filter((word) => word.length > 4);
  return words.reduce((score, word) => score + (haystack.includes(word) ? 1 : 0), 0);
}

function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const INTERNAL_LINK_FALLBACK_PHRASES = [
  'Archena',
  'Valle de Ricote',
  'Región de Murcia',
  'Murcia',
  'deporte local',
  'servicios públicos',
  'comercio local',
  'turismo',
  'salud',
  'fiestas',
  'agenda local',
  'Ayuntamiento',
  'río Segura',
  'vecinos',
  'visitantes',
];

function deriveInternalLinkPhrases(link) {
  const words = stripHtml(link.title || '')
    .toLowerCase()
    .replace(/[-–—:;,.!?()[\]{}"']/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 4);
  const phrases = [];
  for (let index = 0; index < words.length - 1; index += 1) {
    phrases.push(`${words[index]} ${words[index + 1]}`);
  }
  return [...new Set([...phrases, ...words.slice(0, 4), ...INTERNAL_LINK_FALLBACK_PHRASES])];
}

function linkExistingPhrase(block, link) {
  const value = String(block || '');
  if (/\[[^\]]+\]\([^)]+\)/.test(value)) return value;
  for (const phrase of deriveInternalLinkPhrases(link)) {
    if (!phrase || phrase.length < 4) continue;
    const pattern = new RegExp(`(${escapeRegExp(phrase)})`, 'i');
    if (pattern.test(value)) {
      return value.replace(pattern, `[$1](${link.url})`);
    }
  }
  return value;
}

function ensureInternalPortalLinks(content, article, internalLinks = []) {
  let portalLinkCount = countPortalLinks(content);
  if (portalLinkCount >= 3 || !internalLinks.length) return content;
  const ranked = [...internalLinks]
    .map((link) => ({ ...link, score: scoreInternalLink(link, article) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  if (!ranked.length) return content;
  if (!content.length) return content;

  const nextContent = [...content];
  const slots = [
    0,
    Math.max(0, Math.floor(nextContent.length / 2)),
    Math.max(0, nextContent.length - 1),
  ].filter((slot, index, all) => all.indexOf(slot) === index);
  let linkIndex = 0;
  for (const slot of slots) {
    if (portalLinkCount >= 3 || linkIndex >= ranked.length) break;
    const link = ranked[linkIndex];
    const linkedBlock = linkExistingPhrase(nextContent[slot], link);
    if (linkedBlock !== nextContent[slot]) {
      nextContent[slot] = linkedBlock;
      portalLinkCount += 1;
    }
    linkIndex += 1;
  }
  return nextContent;
}

const VISUAL_REFERENCE_PATTERN = /(novo logo|nova logo|novo logotipo|nova identidade|nova imagem|novo visual|nova sede|novo escritorio|novo escritório|logo|logotipo|redesign|rebrand|brand refresh|identidade visual|assinatura visual|visual identity|branding visual|brand identity|campanha visual|key visual|poster|cartaz|anuncio|anúncio|filme|embalagem|packaging|interface|layout|site|app|office|headquarters|sede|escritorio|escritório|loja|fachada|storefront|showroom|flagship|imagem|visual|peça|peca|outdoor|mupi)/i;

function needsVisualReference(article) {
  return VISUAL_REFERENCE_PATTERN.test([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(article.content) ? article.content : []),
  ].join(' '));
}

function isMarkdownImageBlock(value) {
  return /^!\[[^\]]*\]\(https?:\/\//i.test(String(value || '').trim());
}

function parseMarkdownImageBlock(value) {
  const match = String(value || '').trim().match(/^!\[([^\]]*)\]\((https?:\/\/[^)]+)\)$/i);
  if (!match) return null;
  return { alt: match[1] || '', url: match[2] || '' };
}

function isGenericInlineVisualText(value) {
  const text = normalizeText(value);
  return /(referencia visual publica citada pela fonte|imagem publica relacionada a pauta|imagem relacionada pendente|imagem editorial gerada especificamente|fonte consultada|foto ilustrativa|imagem ilustrativa|imagem generica|generic image|stock image)/i.test(text);
}

function isGenericInlineImageBlock(value) {
  const image = parseMarkdownImageBlock(value);
  if (!image) return false;
  return isGenericInlineVisualText(`${image.alt} ${image.url}`)
    || isLikelyWeakCoverImageCandidate(image.url, image.alt);
}

function normalizeInlineVisualDecision(article) {
  const raw = article?.inlineVisual;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      needed: false,
      reason: '',
      caption: '',
      placementAfterParagraph: 2,
      generateIfMissing: false,
      prompt: '',
    };
  }

  const caption = cleanMarkdownLabel(raw.caption || raw.label || '', '');
  return {
    needed: raw.needed === true,
    reason: cleanMarkdownLabel(raw.reason || '', ''),
    caption: isGenericInlineVisualText(caption) ? '' : caption,
    placementAfterParagraph: Math.max(1, Math.min(Number.parseInt(raw.placementAfterParagraph || '2', 10) || 2, 8)),
    generateIfMissing: raw.generateIfMissing === true,
    prompt: String(raw.prompt || '').trim().slice(0, 1200),
  };
}

function getArticleEditorialDecisionText(article, researchItems = []) {
  return [
    article?.title,
    article?.subtitle,
    article?.summary,
    article?.categoryTopic,
    ...(Array.isArray(article?.tags) ? article.tags : []),
    ...(Array.isArray(researchItems) ? researchItems.slice(0, 3).flatMap((item) => [
      item?.title,
      item?.description,
      item?.sourceName,
    ]) : []),
  ].filter(Boolean).join(' ');
}

function hasColdOrRoutineEditorialSignal(text) {
  return /(estudo|pesquisa|relat[oó]rio|levantamento|dados|ranking|tend[eê]ncia|opini[aã]o|ensaio|coluna|pr[eê]mio|premia[cç][aã]o|awards?|j[uú]ri|festival|contrata|nomeia|promove|chega(?:m)? como|cco|ccos|diretor(?:a)? de cria[cç][aã]o|comando criativo)/i.test(text);
}

function hasHotEditorialSignal(text) {
  return /(lan[cç]a|lan[cç]amento|estreia|apresenta|anuncia|revela|nova identidade|novo logo|novo logotipo|rebrand|redesign|reposiciona|campanha rec[eé]m|campanha nova|ativa[cç][aã]o|atualiza|mudan[cç]a oficial|muda (?:identidade|marca|logo|logotipo|plataforma|produto|app|aplicativo|pre[cç]o|modelo)|altera (?:identidade|marca|logo|logotipo|plataforma|produto|app|aplicativo|pre[cç]o|modelo)|remove|encerra|abre|expande|aquisi[cç][aã]o|fus[aã]o|parceria estrat[eé]gica|reestrutura[cç][aã]o)/i.test(text);
}

function hasFeaturedEditorialSignal(text) {
  return /(lan[cç]a|lan[cç]amento|estreia|apresenta|anuncia|revela|nova identidade|novo logo|novo logotipo|rebrand|redesign|reposiciona|campanha|produto|plataforma|app|interface|embalagem|packaging|aquisi[cç][aã]o|fus[aã]o|parceria estrat[eé]gica|expans[aã]o|reestrutura[cç][aã]o|relat[oó]rio|estudo|pesquisa|dados|ranking)/i.test(text);
}

function shouldMarkBreaking(article, researchItems = []) {
  if (article?.isBreaking !== true) return false;
  const text = getArticleEditorialDecisionText(article, researchItems);
  if (!text || isAgencyOnlyTopic(text)) return false;
  if (AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text) && !hasKnownEnterpriseSubject(text)) return false;
  if (hasColdOrRoutineEditorialSignal(text) && !/(lan[cç]a|lan[cç]amento|estreia|nova identidade|novo logo|novo logotipo|rebrand|redesign|aquisi[cç][aã]o|fus[aã]o|parceria estrat[eé]gica)/i.test(text)) return false;
  const score = scoreStrategicAudienceRelevance(text);
  const hasSubject = hasKnownEnterpriseSubject(text) || hasNamedNonAgencySubject(text);
  return hasSubject && hasHotEditorialSignal(text) && score >= 44;
}

function shouldMarkFeatured(article, researchItems = []) {
  if (article?.isFeatured !== true) return false;
  const text = getArticleEditorialDecisionText(article, researchItems);
  if (!text || isAgencyOnlyTopic(text)) return false;
  if (AUTOMATION_ABSTRACT_TOPIC_PATTERN.test(text) && !hasKnownEnterpriseSubject(text)) return false;
  const score = scoreStrategicAudienceRelevance(text);
  const agencyScore = scoreAgencyTradeRelevance(text);
  const hasSubject = hasKnownEnterpriseSubject(text) || hasNamedNonAgencySubject(text);
  if (!hasSubject || !hasFeaturedEditorialSignal(text) || score < 54) return false;
  if (agencyScore >= score && !/(cliente|anunciante|marca|empresa|categoria|mercado|varejo|consumo|plataforma|produto)/i.test(text)) return false;
  if (/(pr[eê]mio|premia[cç][aã]o|awards?|j[uú]ri|festival|contrata|nomeia|promove|cco|ccos|comando criativo)/i.test(text) && score < 72) return false;
  if (/(estudo|pesquisa|relat[oó]rio|levantamento|dados|ranking|tend[eê]ncia)/i.test(text) && score < 68) return false;
  return true;
}

function sanitizeCoverImageCaption(value) {
  const caption = cleanMarkdownLabel(value || '', '');
  if (!caption) return '';
  if (isGenericInlineVisualText(caption)) return '';
  if (/(capa editorial reimaginada|imagem editorial gerada|imagem relacionada pendente|refer[eê]ncia visual p[uú]blica|imagem p[uú]blica relacionada|fonte consultada|foto ilustrativa|imagem ilustrativa|imagem gen[eé]rica)/i.test(caption)) return '';
  return caption;
}

function shouldKeepContentImageBlock(value, article) {
  if (!isMarkdownImageBlock(value)) return true;
  if (isGenericInlineImageBlock(value)) return false;
  return normalizeInlineVisualDecision(article).needed;
}

function toArticleSourceItems(article) {
  const sources = [];
  const addSource = (source) => {
    if (!source) return;
    if (typeof source === 'string') {
      const url = normalizePublicUrl(source);
      if (!url) return;
      sources.push({
        sourceName: new URL(url).hostname.replace(/^www\./, ''),
        sourceUrl: url,
        title: source,
        link: url,
        description: '',
        publishedAt: '',
        imageUrl: '',
      });
      return;
    }
    const url = normalizePublicUrl(source.url || source.link || source.sourceUrl);
    if (!url) return;
    sources.push({
      sourceName: cleanMarkdownLabel(source.name || source.title || source.sourceName, new URL(url).hostname.replace(/^www\./, '')),
      sourceUrl: url,
      title: cleanMarkdownLabel(source.title || source.name || source.sourceName, new URL(url).hostname.replace(/^www\./, '')),
      link: url,
      description: String(source.description || ''),
      publishedAt: '',
      imageUrl: normalizePublicUrl(source.imageUrl || source.image_url, url),
    });
  };

  addSource({
    name: article.primarySourceName,
    url: article.primarySourceUrl,
    title: article.primarySourceName,
  });
  for (const source of Array.isArray(article.consultedSources) ? article.consultedSources : []) {
    addSource(source);
  }

  const seen = new Set();
  return sources.filter((source) => {
    if (!source.link || seen.has(source.link)) return false;
    seen.add(source.link);
    return true;
  });
}

function getArticleSubjects(article) {
  const subjects = extractNamedSubjects([
    article.title,
    article.subtitle,
    article.summary,
    article.categoryTopic,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].join(' '));
  return subjects.length ? subjects : [];
}

function candidateMatchesArticleSubject(candidate, article) {
  const subjects = getArticleSubjects(article);
  if (!subjects.length) return true;
  const text = normalizeText([candidate.url, candidate.caption, candidate.source, candidate.sourceName].join(' '));
  return subjects.some((subject) => text.includes(subject));
}

function candidateMissesArticleSubject(candidate, article) {
  const subjects = getArticleSubjects(article);
  return subjects.length > 0 && !candidateMatchesArticleSubject(candidate, article);
}

function isLikelySourceBrandingImage(candidate) {
  const text = normalizeText([candidate.url, candidate.caption].join(' '));
  return /(og-image|default|placeholder|logo|logomarca|site-logo|favicon|brand-mark|socialshare)/i.test(text);
}

async function fetchVisualReferenceFromUrl(url) {
  const normalizedUrl = normalizePublicUrl(url);
  if (!normalizedUrl) return '';
  try {
    const response = await fetchWithTimeout(normalizedUrl, 12000);
    if (!response.ok) return '';
    const contentType = response.headers.get('content-type') || '';
    if (contentType.startsWith('image/')) return normalizedUrl;
    const html = await response.text();
    return extractImageUrlFromMarkup(html, normalizedUrl);
  } catch {
    return '';
  }
}

async function resolveVisualReferences(article, researchItems, slug) {
  if (!needsVisualReference(article)) return [];

  const references = [];
  const addReference = async (rawReference, fallbackItem) => {
    const sourceUrl = normalizePublicUrl(rawReference?.sourceUrl || rawReference?.url || fallbackItem?.link);
    const directImageUrl = normalizePublicUrl(rawReference?.imageUrl || rawReference?.image_url || fallbackItem?.imageUrl, sourceUrl || fallbackItem?.sourceUrl);
    const isInstagramReference = isInstagramPermalink(sourceUrl);
    const sourcePageImageUrl = sourceUrl && !isInstagramReference ? await fetchVisualReferenceFromUrl(sourceUrl) : '';
    const discoveredImageUrl = sourcePageImageUrl || directImageUrl;
    if (!discoveredImageUrl && !isInstagramReference) return;

    const mirroredImageUrl = discoveredImageUrl ? await mirrorReferenceImageToSupabase(discoveredImageUrl, slug) : '';
    references.push({
      label: cleanMarkdownLabel(rawReference?.label || fallbackItem?.title || article.title, 'referência visual'),
      sourceUrl,
      imageUrl: mirroredImageUrl,
      embedKind: isInstagramReference ? 'instagram' : 'image',
      caption: cleanMarkdownLabel(rawReference?.caption || `Referência visual pública citada pela fonte ${fallbackItem?.sourceName || article.primarySourceName || 'consultada'}.`, 'Referência visual pública.'),
    });
  };

  for (const reference of Array.isArray(article.visualReferences) ? article.visualReferences : []) {
    await addReference(reference, null);
    if (references.length) return references.slice(0, 2);
  }

  const articleSourceItems = toArticleSourceItems(article);
  const sourcePool = [...articleSourceItems, ...researchItems];

  const primary = sourcePool.find((item) => item.link === article.primarySourceUrl) || sourcePool[0];
  if (primary) await addReference({}, primary);
  if (references.length) return references.slice(0, 2);

  for (const item of sourcePool.slice(0, 8)) {
    await addReference({}, item);
    if (references.length) break;
  }

  return references.slice(0, 2);
}

function shouldInsertInlineVisualReference(article, reference, coverImage = {}) {
  const decision = normalizeInlineVisualDecision(article);
  if (!decision.needed || !reference?.imageUrl) return false;
  const referenceUrl = normalizePublicUrl(reference.imageUrl, reference.sourceUrl);
  if (!referenceUrl) return false;
  const caption = cleanMarkdownLabel(reference.caption || reference.label || '', '');
  if (isGenericInlineVisualText(`${caption} ${referenceUrl}`)) return false;
  if (isLikelyWeakCoverImageCandidate(referenceUrl, caption)) return false;
  if (referenceUrl === normalizePublicUrl(coverImage.url)) return false;
  const candidate = {
    url: referenceUrl,
    caption,
    source: 'visual_reference',
    sourceName: reference.label || '',
  };
  return !candidateMissesArticleSubject(candidate, article);
}

async function generateInlineVisual(article, visualReferences = []) {
  const decision = normalizeInlineVisualDecision(article);
  if (!decision.needed || !decision.generateIfMissing || !decision.prompt || decision.prompt.length < 40) return '';
  const referenceImages = visualReferences
    .filter((reference) => reference?.embedKind === 'image' && reference.imageUrl)
    .map((reference) => ({
      url: reference.imageUrl,
      caption: reference.caption || reference.label || '',
      sourceUrl: reference.sourceUrl,
    }));
  return generateImage({ ...article, imagePrompt: decision.prompt }, referenceImages);
}

async function insertVisualReferenceBlocks(content, visualReferences, article, coverImage = {}) {
  const decision = normalizeInlineVisualDecision(article);
  const hasVisualBlock = content.some((block) => {
    const value = String(block || '').trim();
    return isMarkdownImageBlock(value)
      || /^\[instagram\]\(https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[a-zA-Z0-9_-]+\/?\)/i.test(value);
  });
  if (!decision.needed || hasVisualBlock) return content;
  if (!visualReferences.length) {
    const generatedUrl = await generateInlineVisual(article, visualReferences);
    if (!generatedUrl) return content;
    const alt = decision.caption || cleanMarkdownLabel(article.title || 'Imagem da pauta', 'Imagem da pauta');
    const insertAt = Math.min(decision.placementAfterParagraph, Math.max(1, content.length));
    return [...content.slice(0, insertAt), `![${alt}](${generatedUrl})`, ...content.slice(insertAt)];
  }
  const reference = visualReferences[0];
  if (reference?.embedKind === 'instagram' && isInstagramPermalink(reference.sourceUrl)) {
    const insertAt = Math.min(decision.placementAfterParagraph, Math.max(1, content.length));
    return [...content.slice(0, insertAt), `[instagram](${normalizePublicUrl(reference.sourceUrl)})`, ...content.slice(insertAt)];
  }
  if (shouldInsertInlineVisualReference(article, reference, coverImage)) {
    const referenceUrl = normalizePublicUrl(reference.imageUrl, reference.sourceUrl);
    const alt = decision.caption || cleanMarkdownLabel(reference.caption || reference.label || 'Imagem da pauta', 'Imagem da pauta');
    const insertAt = Math.min(decision.placementAfterParagraph, Math.max(1, content.length));
    return [...content.slice(0, insertAt), `![${alt}](${referenceUrl})`, ...content.slice(insertAt)];
  }
  const generatedUrl = await generateInlineVisual(article, visualReferences);
  if (generatedUrl) {
    const alt = decision.caption || cleanMarkdownLabel(article.title || 'Imagem da pauta', 'Imagem da pauta');
    const insertAt = Math.min(decision.placementAfterParagraph, Math.max(1, content.length));
    return [...content.slice(0, insertAt), `![${alt}](${generatedUrl})`, ...content.slice(insertAt)];
  }
  return content;
}

async function resolveArticleCoverImage(article, researchItems, visualReferences, slug) {
  const candidates = [];
  const seen = new Set();
  const articleText = [
    article.title,
    article.subtitle,
    article.summary,
    ...(Array.isArray(article.tags) ? article.tags : []),
  ].join(' ').toLowerCase();
  const hasConcreteVisualSubject = /(novo logo|novo logotipo|nova identidade|rebrand|redesign|campanha|campaign|embalagem|packaging|interface|produto|product|sede|escrit[oó]rio|loja|showroom|key visual|wordmark|sistema visual|brand refresh)/i.test(articleText);
  const addCandidate = (url, caption, source, baseUrl = '') => {
    const normalizedUrl = normalizePublicUrl(url, baseUrl);
    if (!normalizedUrl || seen.has(normalizedUrl)) return;
    seen.add(normalizedUrl);
    candidates.push({
      url: normalizedUrl,
      caption: cleanMarkdownLabel(caption, 'Imagem pública relacionada à pauta.'),
      source,
      sourceName: '',
      sourceUrl: normalizePublicUrl(baseUrl),
    });
  };

  const addSourceCandidate = (item, sourceKind) => {
    if (!item) return;
    if (item.imageUrl) {
      const normalizedUrl = normalizePublicUrl(item.imageUrl, item.link);
      if (normalizedUrl && !seen.has(normalizedUrl)) {
        seen.add(normalizedUrl);
        candidates.push({
          url: normalizedUrl,
          caption: `Imagem pública relacionada à pauta em ${item.sourceName}.`,
          source: sourceKind,
          sourceName: item.sourceName || '',
          sourceUrl: normalizePublicUrl(item.link || item.sourceUrl),
        });
      }
    }
  };

  for (const reference of visualReferences) {
    if (reference?.embedKind === 'image' && reference.imageUrl) {
      const normalizedUrl = normalizePublicUrl(reference.imageUrl, reference.sourceUrl);
      if (normalizedUrl && !seen.has(normalizedUrl)) {
        seen.add(normalizedUrl);
        candidates.push({
          url: normalizedUrl,
          caption: cleanMarkdownLabel(reference.caption || reference.label || 'Referência visual pública citada na matéria.', 'Referência visual pública citada na matéria.'),
          source: 'visual_reference',
          sourceName: reference.label || '',
          sourceUrl: normalizePublicUrl(reference.sourceUrl),
        });
      }
    }
  }

  const articleSourceItems = toArticleSourceItems(article);
  const sourcePool = [...articleSourceItems, ...researchItems];
  const primary = sourcePool.find((item) => item.link === article.primarySourceUrl) || sourcePool[0];
  addSourceCandidate(primary, 'source_image');

  const primaryDiscovered = primary?.link ? await fetchVisualReferenceFromUrl(primary.link) : '';
  if (primaryDiscovered) {
    const normalizedUrl = normalizePublicUrl(primaryDiscovered, primary.link);
    if (normalizedUrl && !seen.has(normalizedUrl)) {
      seen.add(normalizedUrl);
      candidates.push({
        url: normalizedUrl,
        caption: `Imagem pública relacionada à pauta em ${primary.sourceName}.`,
        source: 'source_og_image',
        sourceName: primary.sourceName || '',
        sourceUrl: normalizePublicUrl(primary.link || primary.sourceUrl),
      });
    }
  }

  for (const item of sourcePool.slice(0, 10)) {
    addSourceCandidate(item, 'source_image');
  }

  const scoreCoverCandidate = (candidate) => {
    const text = [candidate.url, candidate.caption, candidate.source].join(' ').toLowerCase();
    let score = 0;
    if (/source_image|source_og_image/i.test(candidate.source)) score += 8;
    if (/visual_reference/i.test(candidate.source)) score += hasConcreteVisualSubject ? 7 : -4;
    if (candidateMatchesArticleSubject(candidate, article)) score += 12;
    if (!candidateMatchesArticleSubject(candidate, article) && isLikelySourceBrandingImage(candidate)) score -= 18;
    if (!candidateMatchesArticleSubject(candidate, article) && /visual_reference/i.test(candidate.source)) score -= 10;
    if (isLikelyWeakCoverImageCandidate(candidate.url, candidate.caption)) score -= 18;
    if (/(foto|photo|registro|event|evento|retrato|portrait|campanha|campaign|produto|product|embalagem|packaging|interface|aplica|application|uso|sede|escrit[oó]rio|office|loja|store|showroom|key visual|sistema visual|brand system)/i.test(text)) score += 6;
    if (/(oficial|official|p[uú]blica|public|source_image|source_og_image|visual_reference)/i.test(text)) score += 2;
    if (/(award|awards|premia[cç][aã]o|calendar|calend[aá]rio|agenda)/i.test(text) && !/(award|awards|premia[cç][aã]o)/i.test(articleText)) score -= 8;
    if (/(wordmark|logo|logotipo|gradient|gradiente|before|after|comparativo|assinatura isolada)/i.test(text)) score -= 3;
    return score;
  };

  const sortedCandidates = [...candidates].sort((a, b) => scoreCoverCandidate(b) - scoreCoverCandidate(a));
  const concreteReferenceCandidates = sortedCandidates
    .filter((candidate) => !candidateMissesArticleSubject(candidate, article))
    .filter((candidate) => scoreCoverCandidate(candidate) >= 0)
    .slice(0, 3);

  const generatedFromReferenceUrl = await generateImage(article, concreteReferenceCandidates);
  if (generatedFromReferenceUrl) {
    return {
      url: generatedFromReferenceUrl,
      caption: '',
      source: concreteReferenceCandidates.length ? 'generated_from_reference' : 'generated',
      originalUrl: concreteReferenceCandidates[0]?.url || '',
    };
  }

  if (concreteReferenceCandidates.length) {
    console.log(`Capa gerada a partir de referência falhou; foto crua não será usada como capa: ${article.title || 'sem titulo'}`);
    return {
      url: '',
      caption: '',
      source: 'missing',
      originalUrl: concreteReferenceCandidates[0]?.url || '',
    };
  }

  for (const candidate of sortedCandidates.filter((item) => !candidateMissesArticleSubject(item, article))) {
    const mirroredUrl = await mirrorReferenceImageToSupabase(candidate.url, slug);
    if (isSupabasePostImageUrl(mirroredUrl)) {
      return {
        url: mirroredUrl,
        caption: candidate.caption,
        source: candidate.source,
        originalUrl: candidate.url,
      };
    }
  }

  const generatedUrl = await generateImage(article);
  if (generatedUrl) {
    return {
      url: generatedUrl,
      caption: '',
      source: 'generated',
      originalUrl: '',
    };
  }

  return {
    url: '',
    caption: '',
    source: 'missing',
    originalUrl: '',
  };
}

async function normalizeArticle(article, researchItems, internalLinks = []) {
  const title = String(article.title || '').trim();
  const summary = String(article.summary || '').trim();
  const primary = researchItems.find((item) => item.link === article.primarySourceUrl) || researchItems[0];
  const category = mapTopicToDbCategory([article.categoryTopic, title, summary, ...(article.tags || [])].join(' '));
  const slug = `${slugify(title)}-${crypto.randomBytes(3).toString('hex')}`;
  const baseContent = Array.isArray(article.content)
    ? article.content
      .map((item) => String(item).trim())
      .filter((item) => item.length > 24)
      .filter((item) => shouldKeepContentImageBlock(item, article))
      .filter((item) => !/^image\s*prompt/i.test(item))
      .filter((item) => !/^imagePrompt/i.test(item))
      .filter((item) => !/^categoryTopic/i.test(item))
      .slice(0, 12)
    : [summary];
  const visualReferences = await resolveVisualReferences(article, researchItems, slug);
  const coverImage = await resolveArticleCoverImage(article, researchItems, visualReferences, slug);
  const coverWasGenerated = String(coverImage.source || '').startsWith('generated');
  const contentWithReferences = await insertVisualReferenceBlocks(baseContent.length ? baseContent : [summary], visualReferences, article, coverImage);
  const contentWithSourceLinks = ensureHyperlinks(contentWithReferences, article, researchItems);
  const content = ensureInternalPortalLinks(contentWithSourceLinks, article, internalLinks);

  return {
    legacy_id: `formi-auto-${crypto.randomUUID()}`,
    slug,
    title,
    subtitle: String(article.subtitle || '').trim(),
    summary,
    content: content.length ? content : [summary],
    category,
    tags: Array.isArray(article.tags) ? article.tags.map(String).slice(0, 10) : [],
    image_url: coverImage.url,
    image_alt: title,
    image_caption: sanitizeCoverImageCaption(coverImage.caption),
    author_name: 'Redacción AS Noticias',
    author_id: null,
    source_kind: 'automation',
    status: 'draft',
    is_breaking: shouldMarkBreaking(article, researchItems),
    is_featured: shouldMarkFeatured(article, researchItems),
    published_at: new Date().toISOString(),
    editorial_meta: {
      primarySource: article.primarySourceName || primary?.sourceName || '',
      primaryUrl: article.primarySourceUrl || primary?.link || '',
      consultedSources: article.consultedSources || researchItems.slice(0, 6).map((item) => ({ name: item.sourceName, url: item.link })),
      internalLinks: internalLinks.slice(0, 6),
      visualReferences,
      inlineVisual: normalizeInlineVisualDecision(article),
      coverImageSource: coverImage.source,
      coverImageOriginalUrl: coverImage.originalUrl,
      generatedAt: new Date().toISOString(),
      model: OPENAI_CHAT_MODEL,
      imageModel: coverWasGenerated ? OPENAI_IMAGE_MODEL_LABEL : null,
      imageMainModel: coverWasGenerated ? OPENAI_IMAGE_MAIN_MODEL : null,
      imageSize: coverWasGenerated ? OPENAI_IMAGE_SIZE : null,
      imageQuality: coverWasGenerated ? OPENAI_IMAGE_QUALITY : null,
      imageFallback: false,
    },
  };
}

async function insertPost(pool, post) {
  const { rows } = await queryWithRetry(pool,
    `
    insert into public.posts (
      legacy_id, slug, title, subtitle, summary, content, category, tags,
      image_url, image_alt, image_caption, author_name, author_id, source_kind,
      status, is_breaking, is_featured, published_at, editorial_meta
    )
    values (
      $1, $2, $3, $4, $5, $6::jsonb, $7::post_category, $8::text[],
      $9, $10, $11, $12, $13, $14::post_source_kind,
      $15::post_status, $16, $17, $18, $19::jsonb
    )
    returning id, slug, title, status
    `,
    [
      post.legacy_id,
      post.slug,
      post.title,
      post.subtitle,
      post.summary,
      JSON.stringify(post.content),
      post.category,
      post.tags,
      post.image_url,
      post.image_alt,
      post.image_caption,
      post.author_name,
      post.author_id,
      post.source_kind,
      post.status,
      post.is_breaking,
      post.is_featured,
      post.published_at,
      JSON.stringify(post.editorial_meta),
    ],
    'insert do post gerado',
  );
  return rows[0];
}

async function writeManifest(post) {
  await fs.mkdir(path.dirname(GENERATED_ARTICLE_MANIFEST), { recursive: true });
  await fs.writeFile(
    GENERATED_ARTICLE_MANIFEST,
    `${JSON.stringify({
      id: post.id,
      slug: post.slug,
      title: post.title,
      generatedAt: new Date().toISOString(),
    }, null, 2)}\n`,
    'utf8',
  );
}

async function writeSkippedManifest(reason) {
  await fs.mkdir(path.dirname(GENERATED_ARTICLE_MANIFEST), { recursive: true });
  await fs.writeFile(
    GENERATED_ARTICLE_MANIFEST,
    `${JSON.stringify({
      skipped: true,
      reason,
      generatedAt: new Date().toISOString(),
    }, null, 2)}\n`,
    'utf8',
  );
}

async function generatePostFromResearchItems(pool, researchItems, internalLinks, recentTopics, usedSourceUrls, excludedUrls = new Set()) {
  const concreteItems = [];
  const triageFallbackItems = [];
  for (const item of researchItems) {
    const itemUrl = normalizePublicUrl(item.link);
    if (!itemUrl || usedSourceUrls.has(itemUrl) || excludedUrls.has(itemUrl)) continue;
    if (topicAlreadyCovered(item, recentTopics)) continue;
    if (hasConcreteResearchSubject(item)) {
      concreteItems.push(item);
      continue;
    }
    if (hasTriageableResearchSubject(item)) triageFallbackItems.push(item);
  }

  const freshItems = [...concreteItems, ...triageFallbackItems];
  if (!freshItems.length) {
    console.log(`Nenhuma pauta nova publicável na janela ${formatRecentNewsWindowLabel()}.`);
    return { status: 'skipped', reason: 'duplicate_topics' };
  }

  console.log(`Pautas novas para tentativa editorial: ${freshItems.length} (${concreteItems.length} concretas, ${triageFallbackItems.length} para triagem IA).`);
  const rankedFreshItems = freshItems.sort((a, b) => scoreResearchItem(b) - scoreResearchItem(a));
  const attempts = Number.isFinite(EDITORIAL_MAX_ATTEMPTS) && EDITORIAL_MAX_ATTEMPTS > 0
    ? Math.min(EDITORIAL_MAX_ATTEMPTS, rankedFreshItems.length)
    : rankedFreshItems.length;
  const usedAnchorUrls = new Set();
  let lastSkipReason = 'no_publishable_topic';

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const anchor = rankedFreshItems.find((item) => {
      const url = normalizePublicUrl(item.link);
      return url && !usedAnchorUrls.has(url);
    });
    if (!anchor) break;

    usedAnchorUrls.add(normalizePublicUrl(anchor.link));
    const selectedItems = buildAttemptItems(anchor, rankedFreshItems);
    if (!selectedItems.length) continue;
    console.log(`Tentativa ${attempt + 1}/${attempts} com pauta ancora: ${anchor.sourceName} - ${anchor.title}`);

    const article = await generateArticle(selectedItems, internalLinks, recentTopics);
    if (article?.skip === true) {
      lastSkipReason = 'no_concrete_editorial_topic';
      console.log(`Tentativa ${attempt + 1}/${attempts} pulada pela triagem editorial: ${article.skipReason || 'sem pauta factual concreta'}`);
      continue;
    }
    if (!hasConcreteAutomationSubject(article)) {
      lastSkipReason = 'abstract_or_non_factual_topic';
      console.log(`Tentativa ${attempt + 1}/${attempts} sem assunto factual/concreto suficiente: ${article.title || 'sem titulo'}`);
      continue;
    }
    if (articleAlreadyCovered(article, recentTopics)) {
      lastSkipReason = 'duplicate_topic_after_generation';
      console.log(`Tentativa ${attempt + 1}/${attempts} duplicada apos geracao do texto: ${article.title || 'sem titulo'}`);
      continue;
    }

    const post = await normalizeArticle(article, selectedItems, internalLinks);
    if (!post.image_url || ['missing'].includes(String(post.editorial_meta?.coverImageSource || ''))) {
      lastSkipReason = 'missing_concrete_cover_image';
      console.log(`Tentativa ${attempt + 1}/${attempts} sem capa publica concreta aprovada: ${post.title || 'sem titulo'}`);
      continue;
    }

    const inserted = await insertPost(pool, post);
    await writeManifest(inserted);
    console.log(`Rascunho gerado no Supabase: ${inserted.title} (${inserted.slug})`);
    return { status: 'published', reason: '', post: inserted };
  }

  return { status: 'skipped', reason: lastSkipReason };
}

async function main() {
  const pool = getPool();
  if (!pool) throw new Error('DATABASE_URL ausente. A automação do Formi grava no banco Supabase via Postgres.');

  try {
    if (await shouldSkipForInterval(pool)) {
      console.log(`Última automação tem menos de ${MIN_INTERVAL_MINUTES} minutos. Nada a fazer.`);
      await writeSkippedManifest('min_interval');
      return;
    }

    const internalLinks = await fetchInternalLinkCandidates(pool);
    const recentTopics = await fetchRecentTopics(pool);
    const usedSourceUrls = await fetchUsedSourceUrls(pool);
    const researchWindows = await collectResearchItemWindows();
    if (!researchWindows.primary.items.length && !researchWindows.fallback.items.length) {
      activeRecentNewsWindowMinutes = researchWindows.fallback.minutes;
      await writeSkippedManifest('no_recent_window_news');
      console.log(`Nenhuma pauta com data confiável na janela recente (${formatRecentNewsWindowLabel()}) encontrada nas fontes monitoradas. Nada antigo será publicado.`);
      return;
    }

    let lastSkipReason = 'no_publishable_topic';
    const primaryUrls = new Set(researchWindows.primary.items.map((item) => normalizePublicUrl(item.link)).filter(Boolean));
    const fallbackOnlyItems = researchWindows.fallback.items.filter((item) => {
      const url = normalizePublicUrl(item.link);
      return url && !primaryUrls.has(url);
    });
    const windowsToTry = [];
    if (researchWindows.primary.items.length) windowsToTry.push({ ...researchWindows.primary, type: 'primary', excludedUrls: new Set() });
    if (researchWindows.fallback.minutes > researchWindows.primary.minutes && fallbackOnlyItems.length) {
      windowsToTry.push({
        ...researchWindows.fallback,
        type: 'fallback',
        items: fallbackOnlyItems,
        excludedUrls: new Set(),
      });
    } else if (!researchWindows.primary.items.length && researchWindows.fallback.items.length) {
      windowsToTry.push({ ...researchWindows.fallback, type: 'fallback', excludedUrls: new Set() });
    }

    for (const researchWindow of windowsToTry) {
      activeRecentNewsWindowMinutes = researchWindow.minutes;
      if (researchWindow.type === 'fallback') {
        console.log(`Fallback editorial acionado: tentando pautas das ${researchWindow.label} porque a janela curta nao gerou materia publicavel.`);
      }

      const result = await generatePostFromResearchItems(
        pool,
        researchWindow.items,
        internalLinks,
        recentTopics,
        usedSourceUrls,
        researchWindow.excludedUrls,
      );
      if (result.status === 'published') return;
      lastSkipReason = result.reason || lastSkipReason;
    }

    console.log(`Nenhuma tentativa gerou materia publicavel sem duplicar ou usar capa fraca. Motivo final: ${lastSkipReason}`);
    await writeSkippedManifest(lastSkipReason);
  } catch (error) {
    if (!isOpenAiQuotaError(error)) throw error;
    console.warn(`OpenAI sem saldo/quota para gerar conteúdo agora. Automação marcada como pulada: ${error.message}`);
    await writeSkippedManifest('openai_quota_exhausted');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
