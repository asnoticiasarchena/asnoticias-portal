import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webPush from "npm:web-push@3.6.7";

const MAX_NOTIFICATION_AGE_MS = 20 * 60 * 1000;
const SITE_URL = (Deno.env.get("SITE_URL") || "https://asnoticias.es").replace(/\/+$/, "");
const FROM_EMAIL = Deno.env.get("SENDGRID_FROM_EMAIL") || "noreply@asnoticias.es";
const FROM_NAME = "AS Noticias";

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

function compactText(value: unknown) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function truncateText(value: unknown, maxLength: number) {
  const text = compactText(value);
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function absolutePortalUrl(value: unknown) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const storageMatch = raw.match(/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/(.+)$/i);
  if (storageMatch?.[1]) return `${SITE_URL}/storage/${storageMatch[1]}`;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("/")) return `${SITE_URL}${raw}`;
  return `${SITE_URL}/${raw}`;
}

function isFreshPublication(value: unknown) {
  const publishedAt = new Date(String(value || ""));
  if (Number.isNaN(publishedAt.getTime())) return false;
  const age = Date.now() - publishedAt.getTime();
  return age >= 0 && age <= MAX_NOTIFICATION_AGE_MS;
}

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

async function hmacSha256Hex(message: string, secret: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function createUnsubscribeUrl(email: string, type = "newsletter") {
  const secret = Deno.env.get("NEWSLETTER_UNSUBSCRIBE_SECRET")
    || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    || Deno.env.get("SENDGRID_API_KEY")
    || "asnoticias-newsletter-unsubscribe";
  const normalizedEmail = normalizeEmail(email);
  const token = await hmacSha256Hex(`${normalizedEmail}:${type}`, secret);
  const url = new URL(`${SITE_URL}/api/newsletter-unsubscribe`);
  url.searchParams.set("email", normalizedEmail);
  url.searchParams.set("type", type);
  url.searchParams.set("token", token);
  return url.toString();
}

function sendgridUnsubscribeTracking(unsubscribeUrl: string) {
  const escapedUrl = unsubscribeUrl.replace(/"/g, "%22");
  return {
    enable: true,
    text: `Recibes este email porque estás suscrito a AS Noticias. Para darte de baja, entra en ${unsubscribeUrl}`,
    html: `<p style="margin:24px 0 0;padding:16px 0 0;border-top:1px solid #e5e7eb;color:#6b7280;font-family:Arial,sans-serif;font-size:12px;line-height:18px;text-align:center;">Recibes este email porque estás suscrito a AS Noticias.<br><a href="${escapedUrl}" style="color:#087ea4;text-decoration:underline;">Darte de baja de estos emails</a></p>`,
  };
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

async function assertAuthorized(req: Request, supabase: any, anonKey: string, serviceKey: string) {
  const authHeader = req.headers.get("Authorization") || "";
  if (authHeader === `Bearer ${serviceKey}` || isServiceRoleJwt(authHeader)) return;

  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData } = await userClient.auth.getUser();
  if (!userData.user) throw new Response(JSON.stringify({ success: false, error: "No autorizado" }), { status: 401 });

  const { data: profile } = await supabase
    .from("editorial_profiles")
    .select("id, active")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (!profile?.active) throw new Response(JSON.stringify({ success: false, error: "No autorizado" }), { status: 403 });
}

async function sendEmail(email: string, post: any) {
  const sendgridKey = Deno.env.get("SENDGRID_API_KEY");
  const templateId = Deno.env.get("SENDGRID_TEMPLATE_NEW_POST");
  if (!sendgridKey) throw new Error("SENDGRID_API_KEY no configurada");
  if (!templateId) throw new Error("SENDGRID_TEMPLATE_NEW_POST no configurado");

  const subject = compactText(post.title);
  const postUrl = `${SITE_URL}/noticia/${post.slug}`;
  const unsubscribeUrl = await createUnsubscribeUrl(email, "newsletter");
  const imageUrl = absolutePortalUrl(post.image_url);
  const publishedAt = post.published_at
    ? new Date(post.published_at).toLocaleString("es-ES", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Madrid" })
    : "";

  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sendgridKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      headers: {
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      subject,
      personalizations: [{
        to: [{ email }],
        subject,
        dynamic_template_data: {
          subject,
          preheader: truncateText(post.summary || post.subtitle || post.title, 140),
          eyebrow: post.is_breaking ? "Última hora" : post.category || "AS Noticias",
          title: post.title,
          summary: post.summary || post.subtitle || "",
          post_url: postUrl,
          image_url: imageUrl,
          image_alt: post.image_alt || post.title,
          category: post.category || "",
          published_at: publishedAt,
          button_label: "Leer en AS Noticias",
          site_url: SITE_URL,
          unsubscribe_url: unsubscribeUrl,
        },
      }],
      from: { email: FROM_EMAIL, name: FROM_NAME },
      template_id: templateId,
      tracking_settings: {
        click_tracking: { enable: false, enable_text: false },
        open_tracking: { enable: false },
        subscription_tracking: sendgridUnsubscribeTracking(unsubscribeUrl),
      },
    }),
  });
  if (!response.ok) throw new Error(`SendGrid ${response.status}: ${await response.text()}`);
  return response.headers.get("x-message-id");
}

function configureWebPush() {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) return false;
  webPush.setVapidDetails("mailto:noreply@asnoticias.es", publicKey, privateKey);
  return true;
}

async function sendPush(subscription: any, post: any) {
  if (!configureWebPush()) return false;
  await webPush.sendNotification({
    endpoint: subscription.endpoint,
    keys: { p256dh: subscription.p256dh, auth: subscription.auth },
  }, JSON.stringify({
    title: post.is_breaking ? "Última hora en AS Noticias" : "Nueva noticia en AS Noticias",
    body: post.summary || "Nueva noticia publicada en AS Noticias.",
    url: `${SITE_URL}/noticia/${post.slug}`,
    image: absolutePortalUrl(post.image_url),
  }));
  return true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceKey);

    await assertAuthorized(req, supabase, anonKey, serviceKey);

    const body = await req.json().catch(() => ({}));
    const postId = String(body.post_id || body.id || "").trim();
    const force = body.force === true;
    if (!postId) return json({ success: false, error: "post_id obligatorio" }, 400);

    const { data: post, error: postError } = await supabase
      .from("posts")
      .select("*")
      .eq("id", postId)
      .eq("status", "published")
      .is("deleted_at", null)
      .maybeSingle();
    if (postError) throw postError;
    if (!post) return json({ success: false, error: "Post publicado nao encontrado" }, 404);

    const publishedAtMs = post.published_at ? new Date(post.published_at).getTime() : NaN;
    if (Number.isFinite(publishedAtMs) && publishedAtMs > Date.now()) {
      return json({ success: true, sent: 0, pushSent: 0, skipped: "publicacao_futura" });
    }
    if (!force && !isFreshPublication(post.published_at)) {
      return json({ success: true, sent: 0, pushSent: 0, skipped: "publicacao_antiga" });
    }

    const publicationChannels = post.editorial_meta?.publicationChannels && typeof post.editorial_meta.publicationChannels === "object"
      ? post.editorial_meta.publicationChannels as Record<string, unknown>
      : {};
    const hasChannelPreferences = Object.keys(publicationChannels).length > 0;
    const shouldSendEmail = !hasChannelPreferences || publicationChannels.email !== false;
    const shouldSendPush = !hasChannelPreferences || publicationChannels.push !== false;
    if (!shouldSendEmail && !shouldSendPush) {
      return json({ success: true, sent: 0, pushSent: 0, skipped: "notifications_disabled_for_post" });
    }

    let sent = 0;
    if (shouldSendEmail) {
    const { data: subscribers, error: subscribersError } = await supabase
      .from("newsletter_subscribers")
      .select("id, email")
      .eq("status", "active")
      .contains("subscription_types", ["newsletter"])
      .limit(1000);
    if (subscribersError) throw subscribersError;

    for (const subscriber of subscribers || []) {
      const { data: reserved, error: reservationError } = await supabase
        .from("post_notifications")
        .insert({
          post_id: post.id,
          subscriber_id: subscriber.id,
        })
        .select("id")
        .single();

      if (reservationError) {
        if (reservationError.code === "23505") continue;
        throw reservationError;
      }

      try {
        const providerId = await sendEmail(subscriber.email, post);
        await supabase
          .from("post_notifications")
          .update({ provider_id: providerId })
          .eq("id", reserved.id);
      } catch (emailError) {
        await supabase
          .from("post_notifications")
          .delete()
          .eq("id", reserved.id);
        throw emailError;
      }

      sent += 1;
    }
    }

    let pushSent = 0;
    if (shouldSendPush) {
    const { data: pushSubscribers, error: pushError } = await supabase
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("status", "active")
      .limit(5000);
    if (pushError) throw pushError;

    for (const subscription of pushSubscribers || []) {
      const { data: reservedPush, error: pushReservationError } = await supabase
        .from("post_push_notifications")
        .insert({
          post_id: post.id,
          push_subscription_id: subscription.id,
        })
        .select("id")
        .single();

      if (pushReservationError) {
        if (pushReservationError.code === "23505") continue;
        throw pushReservationError;
      }

      try {
        const ok = await sendPush(subscription, post);
        if (ok) {
          pushSent += 1;
          await supabase
            .from("push_subscriptions")
            .update({ last_notified_at: new Date().toISOString(), status: "active" })
            .eq("id", subscription.id);
        } else {
          await supabase
            .from("post_push_notifications")
            .delete()
            .eq("id", reservedPush.id);
        }
      } catch (pushSendError) {
        const statusCode = (pushSendError as any)?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await supabase
            .from("push_subscriptions")
            .update({ status: "revoked" })
            .eq("id", subscription.id);
        } else {
          await supabase
            .from("post_push_notifications")
            .delete()
            .eq("id", reservedPush.id);
          console.error("push send error", pushSendError);
        }
      }
    }
    }

    return json({ success: true, sent, pushSent });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("notify-new-post error", error);
    return json({ success: false, error: "No se pudo notificar a los suscriptores" }, 500);
  }
});
