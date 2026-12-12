import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const appId = Deno.env.get("META_APP_ID");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!appId || !supabaseUrl || !serviceRoleKey) {
      throw new Error("Missing META_APP_ID or Supabase Edge Function configuration.");
    }

    const state = crypto.randomUUID();
    const redirectUri = `${supabaseUrl}/functions/v1/facebook-callback`;
    const authUrl = new URL("https://www.facebook.com/v21.0/dialog/oauth");
    authUrl.searchParams.set("client_id", appId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set(
      "scope",
      "pages_show_list,pages_read_engagement,pages_manage_posts,business_management",
    );
    authUrl.searchParams.set("state", state);

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const { error } = await supabase.from("facebook_tokens").insert({
      access_token: state,
      page_id: "",
      page_name: "",
      token_type: "pending",
    });
    if (error) throw error;

    return new Response(JSON.stringify({ url: authUrl.toString() }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
