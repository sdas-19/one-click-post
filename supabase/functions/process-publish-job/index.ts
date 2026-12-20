import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

type Platform = "youtube" | "instagram" | "facebook";
type PublishPayload = {
  media_url: string;
  caption: string;
  title?: string;
  format?: "reel" | "video";
  media_name?: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function isPlatform(value: unknown): value is Platform {
  return value === "youtube" || value === "instagram" || value === "facebook";
}

function validatePayload(value: unknown, platform: Platform): PublishPayload {
  if (!isRecord(value)) {
    throw new Error("Publish job payload must be a JSON object.");
  }
  if (typeof value.media_url !== "string" || typeof value.caption !== "string") {
    throw new Error("Publish job payload requires string media_url and caption fields.");
  }
  if (typeof value.title !== "string" && platform !== "instagram") {
    throw new Error("Publish job payload requires a string title for this platform.");
  }
  if (value.media_name !== undefined && typeof value.media_name !== "string") {
    throw new Error("Publish job payload media_name must be a string.");
  }
  if (value.format !== undefined && value.format !== "reel" && value.format !== "video") {
    throw new Error("Publish job payload format must be 'reel' or 'video'.");
  }

  const mediaUrl = new URL(value.media_url);
  if (mediaUrl.protocol !== "https:") {
    throw new Error("Publish job media_url must use HTTPS.");
  }

  return {
    media_url: value.media_url,
    caption: value.caption,
    title: typeof value.title === "string" ? value.title : undefined,
    format: value.format === "reel" || value.format === "video" ? value.format : undefined,
    media_name: typeof value.media_name === "string" ? value.media_name : undefined,
  };
}

async function downloadMedia(payload: PublishPayload): Promise<File> {
  const response = await fetch(payload.media_url);
  if (!response.ok) {
    throw new Error(`Media download failed (${response.status}): ${await response.text()}`);
  }

  const contentType = response.headers.get("content-type")?.split(";")[0] || "application/octet-stream";
  const mediaName = payload.media_name || new URL(payload.media_url).pathname.split("/").pop() || "media.bin";
  return new File([await response.blob()], mediaName, { type: contentType });
}

async function responseData(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(text || `Platform upload returned invalid JSON (${response.status}).`);
  }

  if (!isRecord(value)) {
    throw new Error(`Platform upload returned an invalid response (${response.status}).`);
  }
  if (!response.ok || value.error) {
    throw new Error(
      typeof value.error === "string"
        ? value.error
        : `Platform upload failed (${response.status}).`,
    );
  }
  if (value.success !== true) {
    throw new Error("Platform upload did not confirm success.");
  }
  return value;
}

async function publish(
  platform: Platform,
  payload: PublishPayload,
  supabaseUrl: string,
  serviceRoleKey: string,
): Promise<string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${serviceRoleKey}`,
    apikey: serviceRoleKey,
  };
  let body: BodyInit;

  if (platform === "instagram") {
    body = JSON.stringify({ video_url: payload.media_url, caption: payload.caption });
    headers["Content-Type"] = "application/json";
  } else {
    const media = await downloadMedia(payload);
    const formData = new FormData();
    if (platform === "youtube") {
      formData.append("video", media);
      formData.append("title", payload.title ?? "");
      formData.append("description", payload.caption);
    } else {
      formData.append("media", media);
      formData.append("title", payload.title ?? "");
      formData.append("caption", payload.caption);
      formData.append("format", payload.format ?? "video");
    }
    body = formData;
  }

  const response = await fetch(
    `${supabaseUrl.replace(/\/$/, "")}/functions/v1/${platform}-upload`,
    { method: "POST", headers, body },
  );
  const result = await responseData(response);
  const externalPostId = platform === "youtube"
    ? result.videoId
    : platform === "instagram"
    ? result.mediaId
    : result.postId;

  if (typeof externalPostId !== "string" || !externalPostId) {
    throw new Error(`The ${platform} upload response did not include a post ID.`);
  }
  return externalPostId;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Missing Supabase Edge Function configuration." }, 500);
  }
  if (req.headers.get("Authorization") !== `Bearer ${serviceRoleKey}`) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "Request body must be valid JSON." }, 400);
    }
    if (!isRecord(body) || typeof body.job_id !== "string" || !UUID_PATTERN.test(body.job_id)) {
      return jsonResponse({ error: "A valid UUID job_id is required." }, 400);
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const { data: job, error: fetchError } = await supabase
      .from("publish_jobs")
      .select("id, platform, status, attempts, max_attempts, next_retry_at, payload")
      .eq("id", body.job_id)
      .maybeSingle();
    if (fetchError) throw fetchError;
    if (!job || job.status === "published") {
      return jsonResponse({ skipped: true });
    }
    if (!isPlatform(job.platform)) {
      throw new Error("Publish job has an unsupported platform.");
    }
    if (job.status !== "pending" && job.status !== "failed") {
      return jsonResponse({ skipped: true, reason: "job_not_retryable" });
    }
    if (job.attempts >= job.max_attempts) {
      return jsonResponse({ skipped: true, reason: "max_attempts_reached" });
    }
    if (job.next_retry_at && new Date(job.next_retry_at).getTime() > Date.now()) {
      return jsonResponse({ skipped: true, reason: "retry_not_due" });
    }

    const { data: claimedJob, error: claimError } = await supabase
      .from("publish_jobs")
      .update({ status: "processing", attempts: job.attempts + 1 })
      .eq("id", job.id)
      .eq("status", job.status)
      .eq("attempts", job.attempts)
      .select("id, platform, attempts, payload")
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claimedJob) {
      return jsonResponse({ skipped: true, reason: "job_already_claimed" });
    }

    let externalPostId: string;
    try {
      if (!isPlatform(claimedJob.platform)) {
        throw new Error("Claimed publish job has an unsupported platform.");
      }
      externalPostId = await publish(
        claimedJob.platform,
        validatePayload(claimedJob.payload, claimedJob.platform),
        supabaseUrl,
        serviceRoleKey,
      );
    } catch (publishError) {
      const message = errorMessage(publishError);
      const retryMinutes = claimedJob.attempts === 1 ? 1 : claimedJob.attempts === 2 ? 5 : 15;
      const nextRetryAt = new Date(Date.now() + retryMinutes * 60_000).toISOString();
      const { error: updateError } = await supabase
        .from("publish_jobs")
        .update({
          status: "failed",
          error_message: message,
          next_retry_at: nextRetryAt,
        })
        .eq("id", claimedJob.id)
        .eq("status", "processing");
      if (updateError) {
        throw new Error(`Could not record publish failure: ${errorMessage(updateError)}. ${message}`);
      }
      return jsonResponse({
        error: message,
        attempts: claimedJob.attempts,
        next_retry_at: nextRetryAt,
      }, 502);
    }

    const { error: publishUpdateError } = await supabase
      .from("publish_jobs")
      .update({
        status: "published",
        external_post_id: externalPostId,
        error_message: null,
        next_retry_at: null,
      })
      .eq("id", claimedJob.id)
      .eq("status", "processing");
    if (publishUpdateError) throw publishUpdateError;

    return jsonResponse({ published: true, external_post_id: externalPostId });
  } catch (error) {
    return jsonResponse({ error: errorMessage(error) }, 500);
  }
});
