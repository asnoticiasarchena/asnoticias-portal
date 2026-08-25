import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchFormiAppSessionUser, mapFormiAppRoleToPortalRole } from '@/lib/formiAppSession';

let cachedCanEdit: boolean | null = null;
let pendingCheck: Promise<boolean> | null = null;

export function resetEditorialAccessCache() {
  cachedCanEdit = null;
  pendingCheck = null;
}

function canEditFromRole(value: unknown) {
  const role = mapFormiAppRoleToPortalRole(value);
  return role === 'admin' || role === 'partner' || role === 'editor';
}

async function checkFormiAccountApiAccess(accessToken: string) {
  try {
    const response = await fetch('/api/formi-account-profile', {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!response.ok) return null;
    const payload = await response.json() as { role?: string; formi_role?: string; profile?: { role?: string } };
    return canEditFromRole(payload.role || payload.profile?.role || payload.formi_role);
  } catch {
    return null;
  }
}

async function checkEditorialAccess() {
  const { data: sessionData } = await supabase.auth.getSession();
  const user = sessionData.session?.user;

  const appSessionUser = await fetchFormiAppSessionUser();
  if (canEditFromRole(appSessionUser?.role)) return true;

  if (!user) return false;

  let roleData: unknown = null;
  try {
    const result = await supabase.rpc('current_asnoticias_portal_role_text');
    roleData = result.data;
  } catch {
    roleData = null;
  }

  if (canEditFromRole(roleData)) return true;

  const apiAccess = sessionData.session?.access_token
    ? await checkFormiAccountApiAccess(sessionData.session.access_token)
    : null;
  if (apiAccess !== null) return apiAccess;

  let data: { role?: string } | null = null;
  try {
    const result = await supabase
      .from('users')
      .select('role')
      .eq('supabase_auth_id', user.id)
      .maybeSingle();
    data = result.data as { role?: string } | null;
  } catch {
    data = null;
  }
  const role = String((data as { role?: string } | null)?.role || '').toLowerCase();
  return canEditFromRole(role);
}

function loadEditorialAccess() {
  if (cachedCanEdit !== null) return Promise.resolve(cachedCanEdit);
  if (!pendingCheck) {
    pendingCheck = checkEditorialAccess()
      .then((allowed) => {
        cachedCanEdit = allowed;
        return allowed;
      })
      .catch(() => {
        cachedCanEdit = false;
        return false;
      })
      .finally(() => {
        pendingCheck = null;
      });
  }
  return pendingCheck;
}

export function useEditorialAccess() {
  const [canEdit, setCanEdit] = useState(Boolean(cachedCanEdit));

  useEffect(() => {
    let active = true;

    loadEditorialAccess().then((allowed) => {
      if (active) setCanEdit(allowed);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      resetEditorialAccessCache();
      loadEditorialAccess().then((allowed) => {
        if (active) setCanEdit(allowed);
      });
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  return canEdit;
}
