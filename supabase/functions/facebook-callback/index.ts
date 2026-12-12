import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const APP_URL = Deno.env.get("APP_URL") ?? "http://localhost:5173";

function redirectWithError(error: string) {
  return Response.redirect(`${APP_URL}?fb_error=${encodeURIComponent(error)}`);
}

Deno.serve(async (req: Request) => {
  try {
    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const error = url.searchParams.get("error");

    if (error) return redirectWithError(error);
    if (!code || !state) return redirectWithError("missing_params");

    const appId = Deno.env.get("META_APP_ID");
    const appSecret = Deno.env.get("META_APP_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!appId || !appSecret || !supabaseUrl || !serviceRoleKey) {
      return redirectWithError("missing_server_configuration");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const { data: pendingRow, error: pendingError } = await supabase
      .from("facebook_tokens")
      .select("id")
      .eq("access_token", state)
      .eq("token_type", "pending")
      .maybeSingle();
    if (pendingError) throw pendingError;
    if (!pendingRow) return redirectWithError("invalid_state");

    const redirectUri = `${supabaseUrl}/functions/v1/facebook-callback`;
    const tokenUrl = new URL("https://graph.facebook.com/v21.0/oauth/access_token");
    tokenUrl.search = new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: redirectUri,
      code,
    }).toString();
    const tokenResponse = await fetch(tokenUrl);
    if (!tokenResponse.ok) return redirectWithError("token_exchange_failed");
    const tokenData = await tokenResponse.json();
    const userAccessToken = tokenData.access_token as string | undefined;
    if (!userAccessToken) return redirectWithError("missing_access_token");

    const extendedTokenUrl = new URL("https://graph.facebook.com/v21.0/oauth/access_token");
    extendedTokenUrl.search = new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: userAccessToken,
    }).toString();
    const extendedTokenResponse = await fetch(extendedTokenUrl);
    if (!extendedTokenResponse.ok) return redirectWithError("token_extension_failed");
    const extendedTokenData = await extendedTokenResponse.json();
    const extendedUserToken = extendedTokenData.access_token as string | undefined;
    if (!extendedUserToken) return redirectWithError("missing_extended_access_token");

    const pagesUrl = new URL("https://graph.facebook.com/v21.0/me/accounts");
    pagesUrl.search = new URLSearchParams({
      fields: "id,name,access_token",
      access_token: extendedUserToken,
    }).toString();
    const pagesResponse = await fetch(pagesUrl);
    if (!pagesResponse.ok) return redirectWithError("pages_fetch_failed");
    const pagesData = await pagesResponse.json();
   
    const page = pagesData.data?.[0];
    if (!page?.id || !page.access_token) {
      return redirectWithError("no_manageable_facebook_page_found");
    }

    const { error: deleteError } = await supabase
      .from("facebook_tokens")
      .delete()
      .eq("id", pendingRow.id);
    if (deleteError) throw deleteError;

    const { error: insertError } = await supabase.from("facebook_tokens").insert({
      access_token: page.access_token,
      page_id: page.id,
      page_name: page.name ?? "Facebook Page",
      token_type: "active",
    });
    if (insertError) throw insertError;

    return Response.redirect(`${APP_URL}?fb_connected=true`);
  } catch {
    return redirectWithError("callback_failed");
  }
});
