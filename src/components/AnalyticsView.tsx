import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Calendar,
  Eye,
  Film,
  Heart,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  RefreshCw,
  Trophy,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { PLATFORMS } from "@/lib/platforms";
import type { PlatformAnalytics, PlatformId, PostAnalyticsResult, PostRecord } from "@/types";

type AnalyticsResponse = {
  posts: PostAnalyticsResult[];
  syncedAt: string;
};

export function AnalyticsView() {
  const [posts, setPosts] = useState<PostRecord[]>([]);
  const [syncResults, setSyncResults] = useState<Record<string, PostAnalyticsResult>>({});
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [syncError, setSyncError] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  async function loadPosts() {
    setLoading(true);
    setLoadError("");
    const { data, error } = await supabase
      .from("posts")
      .select("*")
      .in("status", ["published", "failed"])
      .order("created_at", { ascending: false });
    if (error) {
      setLoadError(error.message);
      setPosts([]);
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as PostRecord[];
    setPosts(rows);
    const timestamps = rows
      .map((post) => post.analytics_synced_at)
      .filter((timestamp): timestamp is string => Boolean(timestamp))
      .sort();
    if (timestamps.length > 0) setLastSyncedAt(timestamps[timestamps.length - 1]);
    setLoading(false);
  }

  useEffect(() => {
    void loadPosts();
  }, []);

  async function syncAnalytics() {
    setSyncing(true);
    setSyncError("");
    try {
      const { data, error } = await supabase.functions.invoke<AnalyticsResponse>(
        "fetch-analytics",
      );
      if (error) throw new Error(await getFunctionError(error));
      if (!data || !Array.isArray(data.posts) || typeof data.syncedAt !== "string") {
        throw new Error("The analytics function returned an invalid response.");
      }

      setSyncResults(Object.fromEntries(data.posts.map((post) => [post.post_id, post])));
      await loadPosts();
      setLastSyncedAt(data.syncedAt);
    } catch (error) {
      setSyncError(
        error instanceof Error ? error.message : "Could not sync analytics. Please try again.",
      );
    } finally {
      setSyncing(false);
    }
  }

  const totals = useMemo(() => {
    const result = {
      views: 0,
      likes: 0,
      comments: 0,
      hasMetrics: false,
      platform: {
        youtube: { views: 0, likes: 0, comments: 0 },
        instagram: { views: 0, likes: 0, comments: 0 },
        facebook: { views: 0, likes: 0, comments: 0 },
      } satisfies Record<PlatformId, { views: number; likes: number; comments: number }>,
    };

    for (const post of posts) {
      for (const platform of PLATFORMS) {
        const metrics = getPostMetrics(post, platform.id, syncResults);
        for (const key of ["views", "likes", "comments"] as const) {
          if (metrics[key] !== null) {
            result.platform[platform.id][key] += metrics[key] ?? 0;
            result[key] += metrics[key] ?? 0;
            result.hasMetrics = true;
          }
        }
      }
    }

    const viewTotals = Object.values(result.platform).map((platform) => platform.views);
    const useViews = viewTotals.some((value) => value > 0);
    const topPlatform = PLATFORMS
      .map((platform) => ({
        ...platform,
        score: useViews
          ? result.platform[platform.id].views
          : result.platform[platform.id].likes + result.platform[platform.id].comments,
      }))
      .sort((a, b) => b.score - a.score)[0];

    return {
      ...result,
      topPlatform: result.hasMetrics && topPlatform?.score ? topPlatform.name : "—",
    };
  }, [posts, syncResults]);

  return (
    <div className="mx-auto max-w-6xl">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-gray-100">
            Analytics
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Live performance across your published YouTube, Instagram, and Facebook posts.
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <button
            type="button"
            onClick={syncAnalytics}
            disabled={syncing || loading}
            className="inline-flex items-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
          >
            {syncing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {syncing ? "Syncing…" : "🔄 Sync Live Stats"}
          </button>
          <p className="text-xs text-gray-400 dark:text-gray-500">
            {lastSyncedAt
              ? `Last synced ${new Date(lastSyncedAt).toLocaleString()}`
              : "Not synced yet"}
          </p>
        </div>
      </header>

      {syncError && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
          {syncError}
        </p>
      )}
      {loadError && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
          Could not load post history: {loadError}
        </p>
      )}

      <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Views" value={totals.views} icon={<Eye className="h-4 w-4" />} />
        <KpiCard label="Total Likes" value={totals.likes} icon={<Heart className="h-4 w-4" />} />
        <KpiCard label="Total Comments" value={totals.comments} icon={<MessageCircle className="h-4 w-4" />} />
        <KpiCard
          label="Top Performing Platform"
          value={totals.topPlatform}
          icon={<Trophy className="h-4 w-4" />}
          textual
        />
      </section>

      <section>
        <div className="mb-3 flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-gray-400" />
          <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Per-post performance
          </h2>
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-200 py-16 text-center dark:border-gray-700">
            <p className="text-sm text-gray-400 dark:text-gray-500">No published posts to analyze.</p>
            <p className="mt-1 text-xs text-gray-400 dark:text-gray-600">
              Publish to a platform, then sync live stats.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {posts.map((post) => (
              <AnalyticsPost
                key={post.id}
                post={post}
                result={syncResults[post.id]}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function getPostMetrics(
  post: PostRecord,
  platform: PlatformId,
  results: Record<string, PostAnalyticsResult>,
): PlatformAnalytics {
  const live = results[post.id]?.[platform];
  if (live) return live;
  return {
    youtube: {
      views: post.youtube_views ?? null,
      likes: post.youtube_likes ?? null,
      comments: post.youtube_comments ?? null,
      error: null,
    },
    instagram: {
      views: post.instagram_views ?? null,
      likes: post.instagram_likes ?? null,
      comments: post.instagram_comments ?? null,
      error: null,
    },
    facebook: {
      views: post.facebook_views ?? null,
      likes: post.facebook_likes ?? null,
      comments: post.facebook_comments ?? null,
      error: null,
    },
  }[platform];
}

function AnalyticsPost({
  post,
  result,
}: {
  post: PostRecord;
  result?: PostAnalyticsResult;
}) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const created = new Date(post.created_at);
  const title = getAnalyticsTitle(post);
  const thumbnailUrl = post.youtube_video_id
    ? `https://i.ytimg.com/vi/${encodeURIComponent(post.youtube_video_id)}/mqdefault.jpg`
    : null;
  return (
    <article className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">
          {thumbnailUrl && !thumbnailFailed ? (
            <img
              src={thumbnailUrl}
              alt={`${title} thumbnail`}
              onError={() => setThumbnailFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : post.media_type === "video" ? (
            <Film className="h-5 w-5" />
          ) : (
            <ImageIcon className="h-5 w-5" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
            {title}
          </h3>
          <p className="mt-1 flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
            <Calendar className="h-3 w-3" />
            {created.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
          </p>
        </div>
      </div>
      <div className="grid gap-2 md:grid-cols-3">
        {PLATFORMS.map((platform) => (
          <PlatformStats
            key={platform.id}
            label={platform.name}
            metrics={result?.[platform.id] ?? getPostMetrics(post, platform.id, {})}
          />
        ))}
      </div>
      {result?.persistence_error && (
        <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
          Live stats fetched but not saved: {result.persistence_error}
        </p>
      )}
    </article>
  );
}

function getAnalyticsTitle(post: PostRecord) {
  const youtubeTitle = post.caption.match(/(?:^|\n)YouTube:\s*([^\n]+)/)?.[1]?.trim();
  return youtubeTitle || post.media_name || "Untitled post";
}

function PlatformStats({ label, metrics }: { label: string; metrics: PlatformAnalytics }) {
  return (
    <div className="rounded-xl bg-gray-50 p-3 dark:bg-gray-800/70">
      <p className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-200">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        <MetricBadge icon={<Eye className="h-3 w-3" />} label="Views" value={metrics.views} />
        <MetricBadge icon={<Heart className="h-3 w-3" />} label="Likes" value={metrics.likes} />
        <MetricBadge icon={<MessageCircle className="h-3 w-3" />} label="Comments" value={metrics.comments} />
      </div>
      {metrics.error && (
        <p className="mt-2 text-[11px] leading-4 text-amber-700 dark:text-amber-400">
          {metrics.error}
        </p>
      )}
      {!metrics.error && metrics.views === null && metrics.likes === null && metrics.comments === null && (
        <p className="mt-2 text-[11px] text-gray-400 dark:text-gray-500">No live stats available.</p>
      )}
    </div>
  );
}

function MetricBadge({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | null;
}) {
  return (
    <span
      title={`${label}: ${value === null ? "unavailable" : value.toLocaleString()}`}
      className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-[10px] text-gray-600 dark:bg-gray-900 dark:text-gray-300"
    >
      {icon}
      {value === null ? "—" : value.toLocaleString()}
    </span>
  );
}

function KpiCard({
  label,
  value,
  icon,
  textual = false,
}: {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  textual?: boolean;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
      <div className="flex items-center gap-1.5 text-xs text-gray-400 dark:text-gray-500">
        {icon}
        {label}
      </div>
      <p className={`mt-1 font-semibold text-gray-900 dark:text-gray-100 ${textual ? "text-lg" : "text-xl"}`}>
        {typeof value === "number" ? value.toLocaleString() : value}
      </p>
    </div>
  );
}

async function getFunctionError(error: { message: string; context?: unknown }) {
  if (error.context instanceof Response) {
    const body: unknown = await error.context.clone().json().catch(() => null);
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "string"
    ) {
      return body.error;
    }
  }
  return error.message;
}
