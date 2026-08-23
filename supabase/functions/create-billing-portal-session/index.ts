import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "npm:stripe@^22";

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

function siteUrl() {
  return Deno.env.get("SITE_URL") || "https://asnoticias.es";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) return json({ success: false, error: "Pagamento não configurado" }, 500);

    const authHeader = req.headers.get("Authorization") || "";
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData } = await userClient.auth.getUser();
    const user = userData.user;
    if (!user) return json({ success: false, error: "Faça login para gerenciar a assinatura" }, 401);

    const { data: subscription, error } = await supabase
      .from("opinion_subscriptions")
      .select("stripe_customer_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (!subscription?.stripe_customer_id) {
      return json({ success: false, error: "Assinatura não encontrada" }, 404);
    }

    const stripe = new Stripe(stripeKey);
    const configuration = Deno.env.get("STRIPE_BILLING_PORTAL_CONFIGURATION_ID") || undefined;
    const portal = await stripe.billingPortal.sessions.create({
      customer: subscription.stripe_customer_id,
      return_url: `${siteUrl()}/perfil`,
      ...(configuration ? { configuration } : {}),
    });

    return json({ success: true, url: portal.url });
  } catch (error) {
    console.error("create-billing-portal-session error", error);
    return json({ success: false, error: "Não foi possível abrir o portal de assinatura" }, 500);
  }
});
