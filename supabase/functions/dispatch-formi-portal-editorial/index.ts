import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const GITHUB_OWNER = Deno.env.get("ASNOTICIAS_GITHUB_OWNER") || Deno.env.get("FORMI_PORTAL_GITHUB_OWNER") || "asnoticiasarchena";
const GITHUB_REPO = Deno.env.get("ASNOTICIAS_GITHUB_REPO") || Deno.env.get("FORMI_PORTAL_GITHUB_REPO") || "asnoticias-portal";
const GITHUB_WORKFLOW = Deno.env.get("ASNOTICIAS_GITHUB_WORKFLOW") || Deno.env.get("FORMI_PORTAL_GITHUB_WORKFLOW") || "asnoticias-portal-editorial-hourly.yml";
const GITHUB_REF = Deno.env.get("ASNOTICIAS_GITHUB_REF") || Deno.env.get("FORMI_PORTAL_GITHUB_REF") || "main";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isAuthorized(req: Request) {
  const authHeader = req.headers.get("Authorization") || "";
  const cronSecret = Deno.env.get("SCHEDULED_POSTS_CRON_SECRET") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const serviceAuthorized = Boolean(serviceKey && authHeader === `Bearer ${serviceKey}`);
  const cronAuthorized = Boolean(cronSecret && req.headers.get("x-cron-secret") === cronSecret);
  return serviceAuthorized || cronAuthorized;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") {
    return json({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    if (!isAuthorized(req)) {
      return json({ success: false, error: "Nao autorizado" }, 401);
    }

    const dispatchToken = Deno.env.get("GITHUB_ACTIONS_DISPATCH_TOKEN") || "";
    if (!dispatchToken) {
      return json({ success: false, error: "Token de disparo nao configurado" }, 500);
    }

    const response = await fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/actions/workflows/${GITHUB_WORKFLOW}/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${dispatchToken}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "AS-Noticias-Supabase-Cron",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        body: JSON.stringify({ ref: GITHUB_REF }),
      },
    );

    const text = await response.text();
    if (!response.ok) {
      console.error("dispatch-asnoticias-portal-editorial github error", response.status, text);
      return json({ success: false, error: "Falha ao acionar automacao editorial" }, 502);
    }

    return json({
      success: true,
      queued: true,
      workflow: GITHUB_WORKFLOW,
      ref: GITHUB_REF,
    }, 202);
  } catch (error) {
    console.error("dispatch-asnoticias-portal-editorial error", error);
    return json({ success: false, error: "Falha ao acionar automacao editorial" }, 500);
  }
});
