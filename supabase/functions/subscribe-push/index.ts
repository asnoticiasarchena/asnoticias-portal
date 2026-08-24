import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webPush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isServiceRoleJwt(authHeader: string) {
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const [, payload] = token.split(".");
  if (!payload) return false;
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const normalized = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const decoded = JSON.parse(atob(normalized));
    return decoded?.role === "service_role";
  } catch {
    return false;
  }
}

async function sendPush(subscription: { endpoint: string; p256dh: string; auth: string }, payload: Record<string, unknown>) {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) return false;

  webPush.setVapidDetails("mailto:news@asnoticias.es", publicKey, privateKey);
  await webPush.sendNotification({
    endpoint: subscription.endpoint,
    keys: {
      p256dh: subscription.p256dh,
      auth: subscription.auth,
    },
  }, JSON.stringify(payload));
  return true;
}

const welcomePush = {
  title: "Alertas de AS Noticias activadas",
  body: "Recibirás solo avisos relevantes sobre Archena, Valle de Ricote, Murcia y noticias importantes.",
  url: "https://asnoticias.es/",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || serviceKey;
    const supabase = createClient(supabaseUrl, serviceKey);
    const authHeader = req.headers.get("Authorization") || "";
    const bearerToken = authHeader.replace(/^Bearer\s+/i, "");
    let authenticatedUser: { id: string; email?: string | null } | null = null;
    if (bearerToken && !isServiceRoleJwt(authHeader)) {
      const authClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData } = await authClient.auth.getUser(bearerToken).catch(() => ({ data: { user: null } } as any));
      authenticatedUser = userData?.user ? { id: userData.user.id, email: userData.user.email } : null;
    }

    if (body.test_latest === true) {
      const isServiceRoleCall = authHeader === `Bearer ${serviceKey}` || isServiceRoleJwt(authHeader);
      if (!isServiceRoleCall) return json({ success: false, error: "No autorizado" }, 401);

      const { data: latest, error: latestError } = await supabase
        .from("push_subscriptions")
        .select("id, endpoint, p256dh, auth")
        .eq("status", "active")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latestError) throw latestError;
      if (!latest) return json({ success: false, error: "No hay ninguna suscripción push activa" }, 404);

      const sent = await sendPush(latest, {
        title: "Teste AS Noticias",
        body: "Push recibido. Tus alertas de AS Noticias están activas.",
        url: "https://asnoticias.es/",
      });

      if (sent) {
        await supabase
          .from("push_subscriptions")
          .update({ last_notified_at: new Date().toISOString(), status: "active" })
          .eq("id", latest.id);
      }

      return json({ success: true, pushSent: sent ? 1 : 0 });
    }

    const subscription = body.subscription || {};
    const endpoint = String(subscription.endpoint || "").trim();
    const p256dh = String(subscription.keys?.p256dh || "").trim();
    const auth = String(subscription.keys?.auth || "").trim();

    if (!endpoint.startsWith("https://") || !p256dh || !auth) {
      return json({ success: false, error: "Suscripción inválida" }, 400);
    }

    const { data: existingSubscription, error: existingError } = await supabase
      .from("push_subscriptions")
      .select("id")
      .eq("endpoint", endpoint)
      .maybeSingle();
    if (existingError) throw existingError;

    const { error } = await supabase
      .from("push_subscriptions")
      .upsert({
        endpoint,
        p256dh,
        auth,
        user_id: authenticatedUser?.id || null,
        email: authenticatedUser?.email || null,
        user_agent: String(body.user_agent || "").slice(0, 500),
        source: String(body.source || "site").slice(0, 80),
        status: "active",
      }, { onConflict: "endpoint" });

    if (error) throw error;

    let welcomeSent = false;
    const shouldSendWelcome = body.send_welcome === true && !existingSubscription?.id;
    try {
      if (!shouldSendWelcome) {
        return json({ success: true, welcomeSent, synced: true });
      }
      welcomeSent = await sendPush({ endpoint, p256dh, auth }, welcomePush);
      if (welcomeSent) {
        await supabase
          .from("push_subscriptions")
          .update({ last_notified_at: new Date().toISOString(), status: "active" })
          .eq("endpoint", endpoint);
      }
    } catch (pushError) {
      const statusCode = (pushError as any)?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await supabase
          .from("push_subscriptions")
          .update({ status: "revoked" })
          .eq("endpoint", endpoint);
      } else {
        console.error("welcome push error", pushError);
      }
    }

    return json({ success: true, welcomeSent });
  } catch (error) {
    console.error("subscribe-push error", error);
    return json({ success: false, error: "No se pudieron activar las notificaciones" }, 500);
  }
});
