export interface CountryOption {
  iso: string;
  flag: string;
  name: string;
  dial: string;
  maxDigits: number;
  minDigits?: number;
}

const countryDialRows: Array<[string, string]> = [
  ['ES', '+34'],
  ['AF', '+93'], ['AL', '+355'], ['DZ', '+213'], ['AS', '+1'], ['AD', '+376'], ['AO', '+244'], ['AI', '+1'], ['AG', '+1'], ['AR', '+54'], ['AM', '+374'], ['AW', '+297'], ['AU', '+61'], ['AT', '+43'], ['AZ', '+994'],
  ['BS', '+1'], ['BH', '+973'], ['BD', '+880'], ['BB', '+1'], ['BY', '+375'], ['BE', '+32'], ['BZ', '+501'], ['BJ', '+229'], ['BM', '+1'], ['BT', '+975'], ['BO', '+591'], ['BA', '+387'], ['BW', '+267'], ['BR', '+55'], ['IO', '+246'], ['VG', '+1'], ['BN', '+673'], ['BG', '+359'], ['BF', '+226'], ['BI', '+257'],
  ['KH', '+855'], ['CM', '+237'], ['CA', '+1'], ['CV', '+238'], ['BQ', '+599'], ['KY', '+1'], ['CF', '+236'], ['TD', '+235'], ['CL', '+56'], ['CN', '+86'], ['CX', '+61'], ['CC', '+61'], ['CO', '+57'], ['KM', '+269'], ['CG', '+242'], ['CD', '+243'], ['CK', '+682'], ['CR', '+506'], ['CI', '+225'], ['HR', '+385'], ['CU', '+53'], ['CW', '+599'], ['CY', '+357'], ['CZ', '+420'],
  ['DK', '+45'], ['DJ', '+253'], ['DM', '+1'], ['DO', '+1'],
  ['EC', '+593'], ['EG', '+20'], ['SV', '+503'], ['GQ', '+240'], ['ER', '+291'], ['EE', '+372'], ['SZ', '+268'], ['ET', '+251'],
  ['FK', '+500'], ['FO', '+298'], ['FJ', '+679'], ['FI', '+358'], ['FR', '+33'], ['GF', '+594'], ['PF', '+689'],
  ['GA', '+241'], ['GM', '+220'], ['GE', '+995'], ['DE', '+49'], ['GH', '+233'], ['GI', '+350'], ['GR', '+30'], ['GL', '+299'], ['GD', '+1'], ['GP', '+590'], ['GU', '+1'], ['GT', '+502'], ['GG', '+44'], ['GN', '+224'], ['GW', '+245'], ['GY', '+592'],
  ['HT', '+509'], ['HN', '+504'], ['HK', '+852'], ['HU', '+36'],
  ['IS', '+354'], ['IN', '+91'], ['ID', '+62'], ['IR', '+98'], ['IQ', '+964'], ['IE', '+353'], ['IM', '+44'], ['IL', '+972'], ['IT', '+39'],
  ['JM', '+1'], ['JP', '+81'], ['JE', '+44'], ['JO', '+962'], ['KZ', '+7'], ['KE', '+254'], ['KI', '+686'], ['XK', '+383'], ['KW', '+965'], ['KG', '+996'],
  ['LA', '+856'], ['LV', '+371'], ['LB', '+961'], ['LS', '+266'], ['LR', '+231'], ['LY', '+218'], ['LI', '+423'], ['LT', '+370'], ['LU', '+352'],
  ['MO', '+853'], ['MG', '+261'], ['MW', '+265'], ['MY', '+60'], ['MV', '+960'], ['ML', '+223'], ['MT', '+356'], ['MH', '+692'], ['MQ', '+596'], ['MR', '+222'], ['MU', '+230'], ['YT', '+262'], ['MX', '+52'], ['FM', '+691'], ['MD', '+373'], ['MC', '+377'], ['MN', '+976'], ['ME', '+382'], ['MS', '+1'], ['MA', '+212'], ['MZ', '+258'], ['MM', '+95'],
  ['NA', '+264'], ['NR', '+674'], ['NP', '+977'], ['NL', '+31'], ['NC', '+687'], ['NZ', '+64'], ['NI', '+505'], ['NE', '+227'], ['NG', '+234'], ['NU', '+683'], ['NF', '+672'], ['KP', '+850'], ['MK', '+389'], ['MP', '+1'], ['NO', '+47'],
  ['OM', '+968'], ['PK', '+92'], ['PW', '+680'], ['PS', '+970'], ['PA', '+507'], ['PG', '+675'], ['PY', '+595'], ['PE', '+51'], ['PH', '+63'], ['PL', '+48'], ['PT', '+351'], ['PR', '+1'],
  ['QA', '+974'], ['RE', '+262'], ['RO', '+40'], ['RU', '+7'], ['RW', '+250'],
  ['BL', '+590'], ['SH', '+290'], ['KN', '+1'], ['LC', '+1'], ['MF', '+590'], ['PM', '+508'], ['VC', '+1'], ['WS', '+685'], ['SM', '+378'], ['ST', '+239'], ['SA', '+966'], ['SN', '+221'], ['RS', '+381'], ['SC', '+248'], ['SL', '+232'], ['SG', '+65'], ['SX', '+1'], ['SK', '+421'], ['SI', '+386'], ['SB', '+677'], ['SO', '+252'], ['ZA', '+27'], ['KR', '+82'], ['SS', '+211'], ['LK', '+94'], ['SD', '+249'], ['SR', '+597'], ['SJ', '+47'], ['SE', '+46'], ['CH', '+41'], ['SY', '+963'],
  ['TW', '+886'], ['TJ', '+992'], ['TZ', '+255'], ['TH', '+66'], ['TL', '+670'], ['TG', '+228'], ['TK', '+690'], ['TO', '+676'], ['TT', '+1'], ['TN', '+216'], ['TR', '+90'], ['TM', '+993'], ['TC', '+1'], ['TV', '+688'],
  ['UG', '+256'], ['UA', '+380'], ['AE', '+971'], ['GB', '+44'], ['US', '+1'], ['UY', '+598'], ['VI', '+1'], ['UZ', '+998'],
  ['VU', '+678'], ['VA', '+39'], ['VE', '+58'], ['VN', '+84'],
  ['WF', '+681'], ['EH', '+212'], ['YE', '+967'], ['ZM', '+260'], ['ZW', '+263'],
];

const specificDigitBounds: Record<string, { min: number; max: number }> = {
  AR: { min: 10, max: 10 },
  BR: { min: 10, max: 11 },
  CA: { min: 10, max: 10 },
  ES: { min: 9, max: 9 },
  FR: { min: 9, max: 9 },
  GB: { min: 10, max: 10 },
  IT: { min: 9, max: 10 },
  MX: { min: 10, max: 10 },
  PT: { min: 9, max: 9 },
  US: { min: 10, max: 10 },
};

const specificMasks: Record<string, number[]> = {
  AR: [2, 4, 4],
  BR: [2, 5, 4],
  CA: [3, 3, 4],
  ES: [3, 3, 3],
  FR: [1, 2, 2, 2, 2],
  GB: [4, 3, 3],
  IT: [3, 3, 4],
  MX: [3, 3, 4],
  PT: [3, 3, 3],
  US: [3, 3, 4],
};

const displayNames = typeof Intl !== 'undefined' && 'DisplayNames' in Intl
  ? new Intl.DisplayNames(['es-ES'], { type: 'region' })
  : null;

function flagFromIso(iso: string) {
  if (!/^[A-Z]{2}$/.test(iso)) return '';
  return iso
    .split('')
    .map((letter) => String.fromCodePoint(127397 + letter.charCodeAt(0)))
    .join('');
}

function countryName(iso: string) {
  if (iso === 'XK') return 'Kosovo';
  return displayNames?.of(iso) || iso;
}

function maxDigitsFor(iso: string, dial: string) {
  const specific = specificDigitBounds[iso];
  if (specific) return specific.max;
  return Math.max(6, Math.min(15 - dial.replace(/\D/g, '').length, 12));
}

export const countries: CountryOption[] = countryDialRows
  .map(([iso, dial]) => ({
    iso,
    flag: flagFromIso(iso),
    name: countryName(iso),
    dial,
    maxDigits: maxDigitsFor(iso, dial),
    minDigits: specificDigitBounds[iso]?.min,
  }))
  .sort((a, b) => {
    if (a.iso === 'ES') return -1;
    if (b.iso === 'ES') return 1;
    return a.name.localeCompare(b.name, 'es');
  });

export function onlyDigits(value: string, limit: number) {
  return value.replace(/\D/g, '').slice(0, limit);
}

function groupDigits(digits: string, groups: number[]) {
  const chunks: string[] = [];
  let cursor = 0;
  for (const groupSize of groups) {
    if (cursor >= digits.length) break;
    chunks.push(digits.slice(cursor, cursor + groupSize));
    cursor += groupSize;
  }
  if (cursor < digits.length) chunks.push(digits.slice(cursor));
  return chunks.filter(Boolean).join(' ');
}

export function maskPhone(digits: string, country: CountryOption) {
  const clean = onlyDigits(digits, country.maxDigits);
  const groups = specificMasks[country.iso];
  if (groups) return groupDigits(clean, groups);
  if (clean.length <= 3) return clean;
  if (clean.length <= 6) return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  if (clean.length <= 9) return `${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6)}`;
  return `${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6, 9)} ${clean.slice(9)}`;
}

export function getPhoneMinDigits(country: CountryOption) {
  return country.minDigits || Math.min(8, country.maxDigits);
}

export function phonePlaceholder(country: CountryOption) {
  const placeholders: Record<string, string> = {
    BR: '11 99999 9999',
    CA: '555 123 4567',
    ES: '600 000 000',
    PT: '912 345 678',
    US: '555 123 4567',
  };
  return placeholders[country.iso] || 'Número de teléfono';
}
