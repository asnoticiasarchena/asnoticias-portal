import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type EditorialRole = "admin" | "editor" | "partner";
type EditorialAction = "update_role" | "revoke_access" | "restore_access" | "delete_account";

const roleSet = new Set<EditorialRole>(["admin", "editor", "partner"]);
const actionSet = new Set<EditorialAction>(["update_role", "revoke_access", "restore_access", "delete_account"]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeUuid(value: unknown) {
  const text = String(value || "").trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)
    ? text
    : "";
}

function normalizeRole(value: unknown) {
  const role = String(value || "").trim() as EditorialRole;
  return roleSet.has(role) ? role : null;
}

function normalizeAction(value: unknown) {
  const action = String(value || "").trim() as EditorialAction;
  return actionSet.has(action) ? action : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido." }, 405);

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const body = await req.json().catch(() => ({}));
    const userId = normalizeUuid(body.user_id);
    const action = normalizeAction(body.action);
    const nextRole = normalizeRole(body.role);

    if (!userId) return json({ success: false, error: "Acesso editorial inválido." }, 400);
    if (!action) return json({ success: false, error: "Ação inválida." }, 400);
    if (action === "update_role" && !nextRole) return json({ success: false, error: "Permissão inválida." }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const service = createClient(supabaseUrl, serviceKey);

    const { data: authData, error: authError } = await callerClient.auth.getUser();
    if (authError || !authData.user) return json({ success: false, error: "Não autorizado." }, 401);

    const { data: callerProfile } = await service
      .from("editorial_profiles")
      .select("role, active")
      .eq("id", authData.user.id)
      .maybeSingle();

    if (!callerProfile?.active || callerProfile.role !== "admin") {
      return json({ success: false, error: "Apenas administradores podem alterar acessos." }, 403);
    }

    const { data: targetProfile, error: targetError } = await service
      .from("editorial_profiles")
      .select("id, email, display_name, role, active")
      .eq("id", userId)
      .maybeSingle();

    if (targetError) throw targetError;
    if (!targetProfile) return json({ success: false, error: "Acesso editorial não encontrado." }, 404);

    const isSelf = userId === authData.user.id;
    if (isSelf && (action === "update_role" || action === "revoke_access" || action === "delete_account")) {
      return json({ success: false, error: "Use outro administrador para alterar seu próprio acesso." }, 400);
    }

    const removesAdmin = targetProfile.active
      && targetProfile.role === "admin"
      && (
        action === "revoke_access"
        || action === "delete_account"
        || (action === "update_role" && nextRole !== "admin")
      );

    if (removesAdmin) {
      const { count, error: countError } = await service
        .from("editorial_profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin")
        .eq("active", true)
        .neq("id", userId);
      if (countError) throw countError;
      if (!count) return json({ success: false, error: "Mantenha ao menos um administrador ativo." }, 400);
    }

    if (action === "update_role") {
      const { error } = await service
        .from("editorial_profiles")
        .update({ role: nextRole, active: true })
        .eq("id", userId);
      if (error) throw error;

      await service.auth.admin.updateUserById(userId, {
        user_metadata: {
          display_name: targetProfile.display_name,
          editorial_role: nextRole,
        },
      });

      return json({ success: true, action, role: nextRole });
    }

    if (action === "revoke_access" || action === "restore_access") {
      const { error } = await service
        .from("editorial_profiles")
        .update({ active: action === "restore_access" })
        .eq("id", userId);
      if (error) throw error;
      return json({ success: true, action });
    }

    const { error: deleteError } = await service.auth.admin.deleteUser(userId);
    if (deleteError) throw deleteError;

    return json({ success: true, action });
  } catch (error) {
    console.error("manage-editorial-user error", error);
    return json({ success: false, error: "Não foi possível atualizar este acesso agora." }, 500);
  }
});
