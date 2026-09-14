import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function postJsonWithTimeout(url: string, payload: unknown, headers: Record<string, string>, timeoutMs = 180000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(payload || {}),
    });
    const body = await response.json().catch(async () => ({ text: await response.text().catch(() => "") }));
    return { ok: response.ok, status: response.status, body };
  } finally {
    clearTimeout(timeout);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") {
    return json({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const cronSecret = Deno.env.get("SCHEDULED_POSTS_CRON_SECRET") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceKey);
    const serviceAuthorized = authHeader === `Bearer ${serviceKey}`;
    const cronAuthorized = Boolean(cronSecret && req.headers.get("x-cron-secret") === cronSecret);
    let adminAuthorized = false;

    if (!serviceAuthorized && !cronAuthorized && authHeader) {
      const callerClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData } = await callerClient.auth.getUser();
      if (userData.user) {
        const { data: callerProfile } = await supabase
          .from("editorial_profiles")
          .select("role, active")
          .eq("id", userData.user.id)
          .maybeSingle();
        adminAuthorized = callerProfile?.active === true && callerProfile.role === "admin";
      }
    }

    if (!serviceAuthorized && !cronAuthorized && !adminAuthorized) {
      return json({ success: false, error: "Não autorizado" }, 401);
    }

    const { data: publishedPosts, error } = await supabase.rpc("publish_due_scheduled_posts");
    if (error) throw error;

    const postIds = (publishedPosts || [])
      .map((item: { id?: string } | string) => typeof item === "string" ? item : item.id)
      .filter(Boolean) as string[];

    const notified: string[] = [];
    const failedNotifications: string[] = [];
    const socialProcessed: Array<{ postId: string; processed: number }> = [];
    const failedSocial: string[] = [];
    const portalUrl = (Deno.env.get("PORTAL_PUBLIC_URL") || Deno.env.get("SITE_URL") || "https://asnoticias.es").replace(/\/+$/, "");

    for (const postId of postIds) {
      try {
        const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/functions/v1/notify-new-post`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ post_id: postId }),
        });
        if (response.ok) notified.push(postId);
        else failedNotifications.push(postId);
      } catch {
        failedNotifications.push(postId);
      }

      try {
        const endpoint = new URL("/api/portal-social-publish", portalUrl);
        endpoint.searchParams.set("post_id", postId);
        endpoint.searchParams.set("limit", "10");
        const social = await postJsonWithTimeout(
          endpoint.toString(),
          { source: "scheduled-post-immediate-dispatch", post_id: postId },
          { Authorization: `Bearer ${serviceKey}` },
          240000,
        );
        if (social.ok && social.body?.success !== false) {
          socialProcessed.push({ postId, processed: Number(social.body?.processed || 0) });
        } else {
          failedSocial.push(postId);
        }
      } catch {
        failedSocial.push(postId);
      }
    }

    return json({
      success: true,
      published: postIds.length,
      notified: notified.length,
      failed_notifications: failedNotifications.length,
      social_processed: socialProcessed.reduce((total, item) => total + item.processed, 0),
      failed_social: failedSocial.length,
    });
  } catch (error) {
    console.error("publish-scheduled-posts error", error);
    return json({ success: false, error: "Falha ao publicar posts agendados" }, 500);
  }
});
