export type FormiPortalRole = 'admin' | 'partner' | 'editor' | 'reader';

export interface FormiAppSessionUser extends Record<string, unknown> {
  uid?: string;
  email?: string;
  name?: string;
  username?: string;
  role?: string;
  avatarUrl?: string | null;
  profession?: string | null;
  bio?: string | null;
  websiteUrl?: string | null;
  linkedinUrl?: string | null;
  instagramUrl?: string | null;
  xUrl?: string | null;
  youtubeUrl?: string | null;
  publicEmail?: string | null;
}

function normalizeRoleValue(value: unknown) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');
}

export function mapFormiAppRoleToPortalRole(value: unknown): FormiPortalRole | null {
  const role = normalizeRoleValue(value);

  if (!role) return null;
  if (role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin') return 'admin';
  if (
    role === 'creative_partner'
    || role === 'parceiro_criativo'
    || role === 'parceiro'
    || role === 'partner'
    || role === 'partner_editorial'
    || role === 'parceiro_editorial'
  ) return 'partner';
  if (
    role === 'editor'
    || role === 'editorial_editor'
    || role === 'redactor'
    || role === 'redator'
    || role === 'periodista'
    || role === 'jornalista'
    || role === 'guest_editor'
    || role === 'editor_convidado'
  ) return 'editor';
  if (
    role === 'collaborator'
    || role === 'creative_director'
    || role === 'reader'
    || role === 'user'
    || role === 'cliente'
    || role === 'client'
    || role === 'ondemand'
    || role === 'on_demand'
    || role === 'on_demand_user'
    || role === 'customer'
    || role === 'consumer'
    || role === 'investor'
  ) {
    return 'reader';
  }

  return null;
}

export async function fetchFormiAppSessionUser(): Promise<FormiAppSessionUser | null> {
  return null;
}
