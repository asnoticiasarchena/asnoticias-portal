export interface CountryOption {
  iso: string;
  flag: string;
  name: string;
  dial: string;
  maxDigits: number;
}

export const countries: CountryOption[] = [
  { iso: 'BR', flag: '🇧🇷', name: 'Archena, Murcia', dial: '+55', maxDigits: 11 },
  { iso: 'US', flag: '🇺🇸', name: 'Estados Unidos', dial: '+1', maxDigits: 10 },
  { iso: 'CA', flag: '🇨🇦', name: 'Canadá', dial: '+1', maxDigits: 10 },
  { iso: 'PT', flag: '🇵🇹', name: 'Portugal', dial: '+351', maxDigits: 9 },
  { iso: 'ES', flag: '🇪🇸', name: 'Espanha', dial: '+34', maxDigits: 9 },
  { iso: 'GB', flag: '🇬🇧', name: 'Reino Unido', dial: '+44', maxDigits: 10 },
  { iso: 'DE', flag: '🇩🇪', name: 'Alemanha', dial: '+49', maxDigits: 11 },
  { iso: 'FR', flag: '🇫🇷', name: 'França', dial: '+33', maxDigits: 9 },
  { iso: 'IT', flag: '🇮🇹', name: 'Itália', dial: '+39', maxDigits: 10 },
  { iso: 'CH', flag: '🇨🇭', name: 'Suíça', dial: '+41', maxDigits: 9 },
  { iso: 'NL', flag: '🇳🇱', name: 'Holanda', dial: '+31', maxDigits: 9 },
  { iso: 'CN', flag: '🇨🇳', name: 'China', dial: '+86', maxDigits: 11 },
  { iso: 'HK', flag: '🇭🇰', name: 'Hong Kong', dial: '+852', maxDigits: 8 },
  { iso: 'JP', flag: '🇯🇵', name: 'Japão', dial: '+81', maxDigits: 10 },
  { iso: 'KR', flag: '🇰🇷', name: 'Coreia do Sul', dial: '+82', maxDigits: 10 },
  { iso: 'IN', flag: '🇮🇳', name: 'Índia', dial: '+91', maxDigits: 10 },
  { iso: 'AE', flag: '🇦🇪', name: 'Emirados Árabes', dial: '+971', maxDigits: 9 },
  { iso: 'AR', flag: '🇦🇷', name: 'Argentina', dial: '+54', maxDigits: 10 },
  { iso: 'CL', flag: '🇨🇱', name: 'Chile', dial: '+56', maxDigits: 9 },
  { iso: 'CO', flag: '🇨🇴', name: 'Colômbia', dial: '+57', maxDigits: 10 },
  { iso: 'MX', flag: '🇲🇽', name: 'México', dial: '+52', maxDigits: 10 },
];

export function onlyDigits(value: string, limit: number) {
  return value.replace(/\D/g, '').slice(0, limit);
}

export function maskPhone(digits: string, country: CountryOption) {
  if (country.iso === 'BR') {
    if (digits.length <= 2) return digits;
    if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
  }

  if (country.iso === 'US' || country.iso === 'CA') {
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
  }

  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 10)} ${digits.slice(10)}`;
}

export function getPhoneMinDigits(country: CountryOption) {
  if (country.iso === 'BR' || country.iso === 'US' || country.iso === 'CA') return 10;
  return Math.min(8, country.maxDigits);
}
