import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Missing Supabase Edge Function configuration.");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const { data: tokenRow, error: tokenError } = await supabase
      .from("facebook_tokens")
      .select("access_token, page_id")
      .eq("token_type", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (tokenError) throw tokenError;
    if (!tokenRow) {
      return jsonResponse({ error: "Facebook Page is not connected. Connect it first." }, 400);
    }

    const requestData = await req.formData();
    const media = requestData.get("media");
    const caption = requestData.get("caption");
    const title = requestData.get("title");
    const requestedFormat = requestData.get("format");
    if (!(media instanceof File)) {
      return jsonResponse({ error: "A photo or video file is required." }, 400);
    }
    if (typeof caption !== "string" || typeof title !== "string") {
      return jsonResponse({ error: "Caption and title must be strings." }, 400);
    }
    if (requestedFormat !== null && requestedFormat !== "reel" && requestedFormat !== "video") {
      return jsonResponse({ error: "Format must be either 'reel' or 'video'." }, 400);
    }
    const format = requestedFormat === "reel" ? "reel" : "video";

    const isVideo = media.type.startsWith("video/");
    if (!isVideo && !media.type.startsWith("image/")) {
      return jsonResponse({ error: "Facebook supports image and video uploads only." }, 400);
    }
    if (format === "reel" && !isVideo) {
      return jsonResponse({ error: "Facebook Reels require a video file." }, 400);
    }

    if (format === "reel") {
      const startParams = new URLSearchParams({
        upload_phase: "start",
        access_token: tokenRow.access_token,
      });
      const startResponse = await fetch(
        `https://graph.facebook.com/v21.0/${tokenRow.page_id}/video_reels`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: startParams,
        },
      );
      const startData = await startResponse.json();
      if (!startResponse.ok || startData.error || !startData.video_id) {
        return jsonResponse({
          error: startData.error?.message ?? "Facebook Reel upload could not be started.",
        }, startResponse.status || 502);
      }

      const reelId = String(startData.video_id);
      const uploadResponse = await fetch(
        `https://rupload.facebook.com/video-upload/v21.0/${reelId}`,
        {
          method: "POST",
          headers: {
            Authorization: `OAuth ${tokenRow.access_token}`,
            offset: "0",
            file_size: String(media.size),
            "Content-Type": media.type || "application/octet-stream",
          },
          body: media,
        },
      );
      const uploadData = await uploadResponse.json();
      if (!uploadResponse.ok || uploadData.error) {
        return jsonResponse({
          error: uploadData.error?.message ?? "Facebook Reel video upload failed.",
        }, uploadResponse.status || 502);
      }

      const finishParams = new URLSearchParams({
        upload_phase: "finish",
        video_id: reelId,
        video_state: "PUBLISHED",
        description: caption,
        access_token: tokenRow.access_token,
      });
      const finishResponse = await fetch(
        `https://graph.facebook.com/v21.0/${tokenRow.page_id}/video_reels`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: finishParams,
        },
      );
      const finishData = await finishResponse.json();
      if (!finishResponse.ok || finishData.error) {
        return jsonResponse({
          error: finishData.error?.message ?? "Facebook Reel could not be published.",
        }, finishResponse.status || 502);
      }

      const publishedReelId = String(finishData.id ?? reelId);
      return jsonResponse({
        success: true,
        postId: publishedReelId,
        mediaId: publishedReelId,
      });
    }

    const graphForm = new FormData();
    graphForm.append("source", media, media.name);
    graphForm.append("access_token", tokenRow.access_token);
    graphForm.append(isVideo ? "description" : "caption", caption);
    if (isVideo && title) graphForm.append("title", title);

    const endpoint = isVideo ? "videos" : "photos";
    const graphResponse = await fetch(
      `https://graph.facebook.com/v21.0/${tokenRow.page_id}/${endpoint}`,
      { method: "POST", body: graphForm },
    );
    const graphData = await graphResponse.json();
    if (!graphResponse.ok || graphData.error) {
      return jsonResponse({
        error: graphData.error?.message ?? "Facebook Graph API publication failed.",
      }, graphResponse.status || 502);
    }
    if (!graphData.id) {
      return jsonResponse({ error: "Facebook did not return a published media ID." }, 502);
    }

    return jsonResponse({
      success: true,
      postId: graphData.post_id ?? graphData.id,
      mediaId: graphData.id,
    });
  } catch (err) {
    return jsonResponse({ error: (err as Error).message }, 500);
  }
});
