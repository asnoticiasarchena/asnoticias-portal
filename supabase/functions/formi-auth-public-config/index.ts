import "jsr:@supabase/functions-js/edge-runtime.d.ts";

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

Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  return json({
    google_client_id: Deno.env.get("GOOGLE_CLIENT_ID") || Deno.env.get("VITE_GOOGLE_CLIENT_ID") || "",
    facebook_app_id: Deno.env.get("FACEBOOK_APP_ID") || Deno.env.get("VITE_FACEBOOK_APP_ID") || "",
  });
});

