import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

type PlatformId = "youtube" | "instagram" | "facebook";

interface PlatformMetrics {
  views: number | null;
  likes: number | null;
  comments: number | null;
  error: string | null;
}

interface TokenState {
  accessToken: string | null;
  error: string | null;
}

interface NumericMetrics {
  views: number | null;
  likes: number | null;
  comments: number | null;
}

const PLATFORMS: PlatformId[] = ["youtube", "instagram", "facebook"];
type AnalyticsSupabaseClient = SupabaseClient;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toCount(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const count = Number(value);
  return Number.isFinite(count) ? count : null;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function responseJson(response: Response, provider: string): Promise<Record<string, unknown>> {
  const text = await response.text();
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }

  if (!response.ok || (isRecord(value) && value.error)) {
    const message = isRecord(value) && isRecord(value.error) &&
      typeof value.error.message === "string"
      ? value.error.message
      : text || response.statusText;
    throw new Error(`${provider} API error (${response.status}): ${message}`);
  }
  if (!isRecord(value)) {
    throw new Error(`${provider} returned an invalid response.`);
  }
  return value;
}

async function loadYouTubeToken(supabase: AnalyticsSupabaseClient): Promise<TokenState> {
  try {
    const { data, error } = await supabase
      .from("youtube_tokens")
      .select("*")
      .neq("token_type", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return { accessToken: null, error: `Could not load YouTube token: ${error.message}` };
    if (!data) return { accessToken: null, error: "YouTube account is not connected." };

    const expiresAt = data.expires_at ? new Date(data.expires_at).getTime() : 0;
    if (expiresAt > 0 && expiresAt <= Date.now() + 60_000) {
      if (!data.refresh_token) {
        return { accessToken: null, error: "YouTube access token expired. Reconnect YouTube." };
      }
      const clientId = Deno.env.get("YOUTUBE_CLIENT_ID") ?? "";
      const clientSecret = Deno.env.get("YOUTUBE_CLIENT_SECRET") ?? "";
      if (!clientId || !clientSecret) {
        return { accessToken: null, error: "YouTube OAuth refresh credentials are not configured." };
      }

      const refreshResponse = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: data.refresh_token,
          grant_type: "refresh_token",
        }),
      });
      const refreshed = await responseJson(refreshResponse, "YouTube token refresh");
      if (typeof refreshed.access_token !== "string") {
        return { accessToken: null, error: "YouTube did not return a refreshed access token." };
      }
      const { error: updateError } = await supabase
        .from("youtube_tokens")
        .update({
          access_token: refreshed.access_token,
          expires_at: typeof refreshed.expires_in === "number"
            ? new Date(Date.now() + refreshed.expires_in * 1000).toISOString()
            : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.id);
      if (updateError) console.error("Could not save refreshed YouTube token:", updateError.message);
      return { accessToken: refreshed.access_token, error: null };
    }

    return { accessToken: data.access_token, error: null };
  } catch (error) {
    return { accessToken: null, error: errorMessage(error) };
  }
}

async function loadMetaToken(
  supabase: AnalyticsSupabaseClient,
  table: "instagram_tokens" | "facebook_tokens",
  platform: "Instagram" | "Facebook",
): Promise<TokenState> {
  try {
    const { data, error } = await supabase
      .from(table)
      .select("access_token, token_type")
      .eq("token_type", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return { accessToken: null, error: `Could not load ${platform} token: ${error.message}` };
    if (!data?.access_token) return { accessToken: null, error: `${platform} account is not connected.` };
    return { accessToken: data.access_token, error: null };
  } catch (error) {
    return { accessToken: null, error: errorMessage(error) };
  }
}

async function fetchYouTubeStats(videoId: string, accessToken: string): Promise<NumericMetrics> {
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.searchParams.set("part", "statistics");
  url.searchParams.set("id", videoId);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await responseJson(response, "YouTube");
  const video = Array.isArray(data.items) ? data.items[0] : null;
  if (!isRecord(video) || !isRecord(video.statistics)) {
    throw new Error("YouTube video was not found or has no statistics.");
  }
  return {
    views: toCount(video.statistics.viewCount),
    likes: toCount(video.statistics.likeCount),
    comments: toCount(video.statistics.commentCount),
  };
}

function graphUrl(path: string, token: string, fields: string) {
  const url = new URL(`https://graph.facebook.com/v21.0/${path}`);
  url.searchParams.set("fields", fields);
  url.searchParams.set("access_token", token);
  return url;
}

function graphInsightsUrl(path: string, token: string, metric: string) {
  const url = new URL(`https://graph.facebook.com/v21.0/${path}`);
  url.searchParams.set("metric", metric);
  url.searchParams.set("access_token", token);
  return url;
}

async function fetchInstagramStats(mediaId: string, accessToken: string): Promise<NumericMetrics> {
  const detailResponse = await fetch(
    graphUrl(encodeURIComponent(mediaId), accessToken, "like_count,comments_count,media_type"),
  );
  const details = await responseJson(detailResponse, "Instagram");
  let views: number | null = null;
  if (details.media_type === "REEL" || details.media_type === "VIDEO") {
    try {
      const insightsResponse = await fetch(
        graphInsightsUrl(`${encodeURIComponent(mediaId)}/insights`, accessToken, "views"),
      );
      const insights = await responseJson(insightsResponse, "Instagram insights");
      const viewMetric = Array.isArray(insights.data)
        ? insights.data.find((item) => isRecord(item) && item.name === "views")
        : null;
      if (isRecord(viewMetric)) {
        const values = Array.isArray(viewMetric.values) ? viewMetric.values[0] : null;
        views = isRecord(values) ? toCount(values.value) : toCount(viewMetric.value);
      }
    } catch {
      views = null;
    }
  }
  return {
    views,
    likes: toCount(details.like_count),
    comments: toCount(details.comments_count),
  };
}

async function fetchFacebookStats(
  postId: string,
  accessToken: string,
  mediaType: unknown,
): Promise<NumericMetrics> {
  const response = await fetch(
    graphUrl(
      encodeURIComponent(postId),
      accessToken,
      "likes.summary(true),comments.summary(true)",
    ),
  );
  const details = await responseJson(response, "Facebook");
  const likes = isRecord(details.likes) && isRecord(details.likes.summary)
    ? toCount(details.likes.summary.total_count)
    : null;
  const comments = isRecord(details.comments) && isRecord(details.comments.summary)
    ? toCount(details.comments.summary.total_count)
    : null;

  let views: number | null = null;
  if (mediaType === "video") {
    try {
      const insightsResponse = await fetch(
        graphInsightsUrl(`${encodeURIComponent(postId)}/insights`, accessToken, "post_video_views"),
      );
      const insights = await responseJson(insightsResponse, "Facebook video insights");
      const viewMetric = Array.isArray(insights.data)
        ? insights.data.find((item) => isRecord(item) && item.name === "post_video_views")
        : null;
      if (isRecord(viewMetric)) {
        const values = Array.isArray(viewMetric.values) ? viewMetric.values[0] : null;
        views = isRecord(values) ? toCount(values.value) : toCount(viewMetric.value);
      }
    } catch {
      views = null;
    }
  }
  return { views, likes, comments };
}

function postPlatforms(value: unknown) {
  if (Array.isArray(value)) return new Set(value.filter((item): item is string => typeof item === "string"));
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((item): item is string => typeof item === "string"));
      }
    } catch {
      return new Set<string>();
    }
  }
  return new Set<string>();
}

function postIdForPlatform(post: Record<string, unknown>, platform: PlatformId) {
  const column = {
    youtube: "youtube_video_id",
    instagram: "instagram_media_id",
    facebook: "facebook_post_id",
  }[platform];
  const value = post[column];
  return typeof value === "string" ? value : "";
}

function cachedMetrics(post: Record<string, unknown>, platform: PlatformId): NumericMetrics {
  return {
    views: toCount(post[`${platform}_views`]),
    likes: toCount(post[`${platform}_likes`]),
    comments: toCount(post[`${platform}_comments`]),
  };
}

function platformTask(
  post: Record<string, unknown>,
  platform: PlatformId,
  externalId: string,
  includedPlatforms: Set<string>,
  token: TokenState,
): Promise<NumericMetrics | null> {
  if (!externalId) {
    return includedPlatforms.has(platform)
      ? Promise.reject(new Error(`No saved ${platform} post ID is available.`))
      : Promise.resolve(null);
  }
  if (!token.accessToken) {
    return Promise.reject(new Error(token.error ?? `${platform} account is not connected.`));
  }

  if (platform === "youtube") return fetchYouTubeStats(externalId, token.accessToken);
  if (platform === "instagram") return fetchInstagramStats(externalId, token.accessToken);
  return fetchFacebookStats(externalId, token.accessToken, post.media_type);
}

function normalizePlatformResult(
  result: PromiseSettledResult<NumericMetrics | null>,
  cached: NumericMetrics,
): PlatformMetrics {
  if (result.status === "rejected") {
    return { ...cached, error: errorMessage(result.reason) };
  }
  return {
    ...(result.value ?? cached),
    error: null,
  };
}

function totalMetric(metrics: Record<PlatformId, PlatformMetrics>, key: keyof NumericMetrics) {
  const values = PLATFORMS.map((platform) => metrics[platform][key])
    .filter((value): value is number => value !== null);
  return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Only POST requests are supported." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Supabase Edge Function configuration is missing." }, 500);
    }
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const [postsResult, youtubeToken, instagramToken, facebookToken] = await Promise.all([
      supabase
        .from("posts")
        .select("*")
        .in("status", ["published", "failed"])
        .order("created_at", { ascending: false }),
      loadYouTubeToken(supabase),
      loadMetaToken(supabase, "instagram_tokens", "Instagram"),
      loadMetaToken(supabase, "facebook_tokens", "Facebook"),
    ]);
    if (postsResult.error) {
      return jsonResponse({ error: `Could not load published posts: ${postsResult.error.message}` }, 500);
    }

    const posts = (postsResult.data ?? []) as Record<string, unknown>[];
    const syncedAt = new Date().toISOString();
    const postResults = await Promise.all(posts.map(async (post) => {
      const includedPlatforms = postPlatforms(post.platforms);
      const ids = {
        youtube: postIdForPlatform(post, "youtube"),
        instagram: postIdForPlatform(post, "instagram"),
        facebook: postIdForPlatform(post, "facebook"),
      };
      const [youtubeResult, instagramResult, facebookResult] = await Promise.allSettled([
        platformTask(post, "youtube", ids.youtube, includedPlatforms, youtubeToken),
        platformTask(post, "instagram", ids.instagram, includedPlatforms, instagramToken),
        platformTask(post, "facebook", ids.facebook, includedPlatforms, facebookToken),
      ]);
      const platformMetrics: Record<PlatformId, PlatformMetrics> = {
        youtube: normalizePlatformResult(youtubeResult, cachedMetrics(post, "youtube")),
        instagram: normalizePlatformResult(instagramResult, cachedMetrics(post, "instagram")),
        facebook: normalizePlatformResult(facebookResult, cachedMetrics(post, "facebook")),
      };

      const update: Record<string, unknown> = { analytics_synced_at: syncedAt };
      for (const platform of PLATFORMS) {
        if (ids[platform] && !platformMetrics[platform].error) {
          update[`${platform}_views`] = platformMetrics[platform].views;
          update[`${platform}_likes`] = platformMetrics[platform].likes;
          update[`${platform}_comments`] = platformMetrics[platform].comments;
        }
      }
      const totalViews = totalMetric(platformMetrics, "views");
      const totalLikes = totalMetric(platformMetrics, "likes");
      const totalComments = totalMetric(platformMetrics, "comments");
      if (totalViews !== null) update.views = totalViews;
      if (totalLikes !== null) update.likes = totalLikes;
      if (totalComments !== null) update.comments = totalComments;

      const { error: updateError } = await supabase
        .from("posts")
        .update(update)
        .eq("id", post.id);
      let persistenceError: string | undefined;
      if (updateError) {
        persistenceError =
          updateError.code === "42703" || updateError.code === "PGRST204"
            ? "Apply the post analytics migration to save live stats."
            : updateError.message;
      }

      return {
        post_id: String(post.id),
        ...platformMetrics,
        analytics_synced_at: syncedAt,
        ...(persistenceError ? { persistence_error: persistenceError } : {}),
      };
    }));

    return jsonResponse({ posts: postResults, syncedAt });
  } catch (error) {
    return jsonResponse({ error: errorMessage(error) }, 500);
  }
});
