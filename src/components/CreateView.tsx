import { useEffect, useRef, useState } from "react";
import { Send, Loader2, CheckCircle2, AlertCircle, CalendarClock, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { uploadToYouTube } from "@/lib/youtube";
import { publishInstagramReel } from "@/lib/instagram";
import { publishToFacebook } from "@/lib/facebook";
import { PLATFORMS, PLATFORM_ICONS, emptyOverride } from "@/lib/platforms";
import { MediaUploader, type MediaItem } from "@/components/MediaUploader";
import { PlatformToggle } from "@/components/PlatformToggle";
import { OverrideCard } from "@/components/OverrideCard";
import type {
  AspectRatio,
  OverrideMap,
  PlatformId,
  PlatformMap,
  PostStatus,
  VideoFormat,
  VideoFormatMap,
} from "@/types";

interface CreateViewProps {
  accounts: PlatformMap;
  selected: Set<PlatformId>;
  onToggle: (id: PlatformId) => void;
  onPublished: () => void;
}

interface PostState {
  status: PostStatus;
  message: string;
}

interface PublishedPlatformIds {
  youtube_video_id: string | null;
  instagram_media_id: string | null;
  facebook_post_id: string | null;
}

interface GeneratedCaptions {
  youtube: { title: string; description: string };
  instagram: { caption: string };
  facebook: { caption: string };
}

const CAPTION_PLATFORM_ORDER: PlatformId[] = ["youtube", "instagram", "facebook"];
type VideoPreset = "everywhere" | "landscape" | "custom";

const EMPTY_PUBLISHED_PLATFORM_IDS: PublishedPlatformIds = {
  youtube_video_id: null,
  instagram_media_id: null,
  facebook_post_id: null,
};

export function CreateView({ accounts, selected, onToggle, onPublished }: CreateViewProps) {
  const [media, setMedia] = useState<MediaItem | null>(null);
  const [videoFormats, setVideoFormats] = useState<VideoFormatMap>({
    youtube: "short",
    instagram: "reel",
    facebook: "reel",
  });
  const [videoPreset, setVideoPreset] = useState<VideoPreset>("everywhere");
  const [activePlatform, setActivePlatform] = useState<PlatformId>("youtube");
  const [generationPrompt, setGenerationPrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState("");
  const [overrides, setOverrides] = useState<OverrideMap>(() => ({
    facebook: emptyOverride(),
    instagram: emptyOverride(),
    youtube: emptyOverride(),
  }));
  const [postStates, setPostStates] = useState<Record<PlatformId, PostState>>(
    () => emptyPostStates(),
  );
  const [publishing, setPublishing] = useState(false);
  const [publishNotice, setPublishNotice] = useState("");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const timers = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timers.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    if (media?.type !== "video") return;
    if (media.aspectRatio === "9:16") {
      setVideoPreset("everywhere");
      setVideoFormats({ youtube: "short", instagram: "reel", facebook: "reel" });
    } else if (media.aspectRatio === "16:9") {
      setVideoPreset("landscape");
      setVideoFormats({ youtube: "full", instagram: "reel", facebook: "full" });
    }
  }, [media]);

  const selectedList = PLATFORMS.filter((p) => selected.has(p.id));
  const hasMedia = media !== null;
  const hasImage = media?.file.type.startsWith("image/") ?? false;
  const canPublish = selectedList.length > 0 && hasMedia && !publishing;
  const isScheduled = scheduleEnabled && scheduleAt.length > 0;
  const canGenerate = !isGenerating && (hasMedia || generationPrompt.trim().length > 0);

  function setOverride(id: PlatformId, next: (typeof overrides)[PlatformId]) {
    setOverrides((prev) => ({ ...prev, [id]: next }));
  }

  function applyVideoPreset(preset: Exclude<VideoPreset, "custom">) {
    setVideoPreset(preset);
    setVideoFormats(
      preset === "everywhere"
        ? { youtube: "short", instagram: "reel", facebook: "reel" }
        : { youtube: "full", instagram: "reel", facebook: "full" },
    );
  }

  function setPlatformVideoFormat(id: PlatformId, format: VideoFormat) {
    setVideoFormats((previous) => ({ ...previous, [id]: format }));
    setVideoPreset("custom");
  }

  async function generateCaptions() {
    if (!canGenerate) return;

    setIsGenerating(true);
    setGenerationError("");
    try {
      let imageBase64: string | undefined;
      let mimeType: string | undefined;
      if (hasImage && media) {
        if (media.file.size > 10 * 1024 * 1024) {
          throw new Error("Please use an image smaller than 10 MB.");
        }
        imageBase64 = await fileToBase64(media.file);
        mimeType = media.file.type || "image/jpeg";
      }

      const prompt = generationPrompt.trim();
      const { data, error } = await supabase.functions.invoke<unknown>(
        "generate-captions",
        {
          body: {
            prompt,
            imageBase64,
            mimeType,
            mediaType: media?.type,
            filename: media?.name,
          },
        },
      );
      if (error) {
        if (error.context instanceof Response) {
          const errorBody: unknown = await error.context.clone().json().catch(() => null);
          if (
            typeof errorBody === "object" &&
            errorBody !== null &&
            "error" in errorBody &&
            typeof errorBody.error === "string"
          ) {
            throw new Error(errorBody.error);
          }
        }
        throw new Error(error.message);
      }

      const generated = parseGeneratedCaptions(data);
      const youtube = splitTrailingHashtags(generated.youtube.description);
      const instagram = splitTrailingHashtags(generated.instagram.caption);
      const facebook = splitTrailingHashtags(generated.facebook.caption);

      setOverrides((previous) => ({
        ...previous,
        youtube: {
          title: generated.youtube.title,
          caption: youtube.caption,
          hashtags: youtube.hashtags,
        },
        instagram: {
          ...previous.instagram,
          caption: instagram.caption,
          hashtags: instagram.hashtags,
        },
        facebook: {
          ...previous.facebook,
          caption: facebook.caption,
          hashtags: facebook.hashtags,
        },
      }));
      setActivePlatform("youtube");
    } catch (error) {
      setGenerationError(
        error instanceof Error ? error.message : "Could not generate captions. Please try again.",
      );
    } finally {
      setIsGenerating(false);
    }
  }

  async function savePost(
    status: "published" | "scheduled" | "failed",
    publishedIds: PublishedPlatformIds = EMPTY_PUBLISHED_PLATFORM_IDS,
  ) {
    const platforms = selectedList.map((p) => p.id);
    const savedCaption = selectedList
      .map((platform) => {
        const text = getPlatformPostText(platform.id, overrides[platform.id]);
        return text ? `${platform.name}: ${text}` : "";
      })
      .filter(Boolean)
      .join("\n\n");
    const record = {
      media_name: media?.name ?? "",
      media_type: media?.type ?? "image",
      caption: savedCaption,
      platforms,
      status,
      views: status === "published" ? Math.floor(Math.random() * 5000) + 100 : 0,
      scheduled_for: isScheduled ? new Date(scheduleAt).toISOString() : null,
    };
    const analyticsFields = Object.values(publishedIds).some(Boolean) ? publishedIds : {};
    const { error } = await supabase.from("posts").insert({ ...record, ...analyticsFields });
    if (error) {
      if (!isMissingAnalyticsColumns(error)) throw error;
      const { error: fallbackError } = await supabase.from("posts").insert(record);
      if (fallbackError) throw fallbackError;
      setPublishNotice(
        "Post saved, but platform IDs could not be recorded. Apply the post analytics migration to enable live stats.",
      );
    } else {
      setPublishNotice("");
    }
    onPublished();
  }

  async function publish() {
    if (!canPublish) return;

    if (isScheduled) {
      setPublishNotice("");
      void savePost("scheduled").catch((error: unknown) => {
        setPublishNotice(
          `Scheduled post could not be saved to history: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
      setPostStates(() => ({
        ...emptyPostStates(),
        facebook: { status: "success", message: `Scheduled for ${formatSchedule(scheduleAt)}` },
      }));
      window.setTimeout(() => setPostStates(emptyPostStates()), 3000);
      return;
    }

    setPublishing(true);
    setPostStates(emptyPostStates());
    setPublishNotice("");
    let publishFailed = false;
    const publishedIds = { ...EMPTY_PUBLISHED_PLATFORM_IDS };

    const ytPlatform = selectedList.find((p) => p.id === "youtube");
    const igPlatform = selectedList.find((p) => p.id === "instagram");
    const fbPlatform = selectedList.find((p) => p.id === "facebook");
    let temporaryFilePath: string | null = null;

    try {
      if (fbPlatform && media?.file) {
        setPostStates((s) => ({
          ...s,
          facebook: {
            status: "uploading",
            message: "Uploading media to Facebook…",
          },
        }));

        try {
          const fbOverride = overrides.facebook;
          const facebookFile = media.type === "image"
            ? await cropImageForUpload(media)
            : media.file;
          const result = await publishToFacebook(
            facebookFile,
            fbOverride.title || media.name,
            appendHashtags(fbOverride.caption, fbOverride.hashtags),
            media.type === "video" && videoFormats.facebook === "reel" ? "reel" : "video",
          );
          publishedIds.facebook_post_id = result.postId;
          setPostStates((s) => ({
            ...s,
            facebook: {
              status: "success",
              message: `Published to Facebook (post ID: ${result.postId})`,
            },
          }));
        } catch (err) {
          publishFailed = true;
          setPostStates((s) => ({
            ...s,
            facebook: {
              status: "error",
              message: `Facebook post failed: ${(err as Error).message}`,
            },
          }));
        }
      }

      // Real YouTube upload
      if (ytPlatform && media?.file) {
        setPostStates((s) => ({
          ...s,
          youtube: {
            status: "uploading",
            message: "Uploading video to YouTube…",
          },
        }));

        try {
          const ytOverride = overrides.youtube;
          let title = ytOverride.title || media.name || "Untitled Video";
          let description = appendHashtags(ytOverride.caption, ytOverride.hashtags);
          if (videoFormats.youtube === "short") {
            title = includeShortsHashtag(title, 100);
            description = includeShortsHashtag(description);
          }

          const result = await uploadToYouTube(media.file, title, description);
          publishedIds.youtube_video_id = result.videoId;
          setPostStates((s) => ({
            ...s,
            youtube: {
              status: "success",
              message: `Uploaded to YouTube (video ID: ${result.videoId})`,
            },
          }));
        } catch (err) {
          publishFailed = true;
          setPostStates((s) => ({
            ...s,
            youtube: {
              status: "error",
              message: `YouTube upload failed: ${(err as Error).message}`,
            },
          }));
        }
      }

      // Real Instagram Reels upload
      if (igPlatform && media?.file) {
        setPostStates((s) => ({
          ...s,
          instagram: {
            status: "uploading",
            message: "Uploading video to storage…",
          },
        }));

        try {
          // Upload video to Supabase Storage for a public URL
          temporaryFilePath = `reels/${Date.now()}-${media.name.replace(/\s/g, "-")}`;
          const { error: uploadErr } = await supabase.storage
            .from("reels")
            .upload(temporaryFilePath, media.file);

          if (uploadErr) throw new Error(`Storage upload failed: ${uploadErr.message}`);

          const { data: publicUrlData } = supabase.storage
            .from("reels")
            .getPublicUrl(temporaryFilePath);

          const videoUrl = publicUrlData.publicUrl;

          setPostStates((s) => ({
            ...s,
            instagram: { status: "posting", message: "Creating Instagram Reels container…" },
          }));

          const igOverride = overrides.instagram;
          const reelCaption = appendHashtags(igOverride.caption, igOverride.hashtags);

          const result = await publishInstagramReel(videoUrl, reelCaption);
          publishedIds.instagram_media_id = result.mediaId;
          setPostStates((s) => ({
            ...s,
            instagram: {
              status: "success",
              message: `Reel published to Instagram (media ID: ${result.mediaId})`,
            },
          }));
        } catch (err) {
          publishFailed = true;
          setPostStates((s) => ({
            ...s,
            instagram: {
              status: "error",
              message: `Instagram upload failed: ${(err as Error).message}`,
            },
          }));
        }
      }
    } finally {
      if (temporaryFilePath) {
        try {
          const { error: cleanupError } = await supabase.storage
            .from("reels")
            .remove([temporaryFilePath]);
          if (cleanupError) {
            console.warn("Failed to remove temporary Instagram media from Supabase Storage.", cleanupError);
          }
        } catch (cleanupError) {
          console.warn("Failed to remove temporary Instagram media from Supabase Storage.", cleanupError);
        }
      }
    }

    void savePost(publishFailed ? "failed" : "published", publishedIds).catch((error: unknown) => {
      setPublishNotice(
        `Published post could not be saved to history: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    timers.current.push(
      window.setTimeout(() => {
        setPublishing(false);
      }, 2000),
    );
  }

  const publishLabel = publishing
    ? "Publishing…"
    : isScheduled
      ? `Schedule for ${selectedList.length} Selected`
      : `Publish to ${selectedList.length || "All"} Selected`;
  const activePlatformConfig = PLATFORMS.find((item) => item.id === activePlatform);

  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-gray-100">
          Create a Post
        </h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Upload one media file, tailor your copy for each platform, and publish everywhere at once.
        </p>
      </header>

      {/* Media */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-3 flex items-center justify-between gap-3">
          <SectionTitle>Media</SectionTitle>
          <button
            type="button"
            onClick={generateCaptions}
            disabled={!canGenerate}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors",
              canGenerate
                ? "bg-violet-600 text-white hover:bg-violet-700"
                : "cursor-not-allowed bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-600",
            )}
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {isGenerating ? "Generating…" : "✨ Generate AI Captions & #"}
          </button>
        </div>
        <MediaUploader media={media} onMedia={setMedia} />
        {media?.type === "video" && (
          <>
            <p className="mt-2 text-xs text-gray-400 dark:text-gray-500">
              Video bytes are not sent to the AI. Captions use the filename and any context you provide.
            </p>
            <div className="mt-4 rounded-xl border border-gray-200 p-3 dark:border-gray-700">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                  Video Publishing Mode
                </span>
                {videoPreset === "custom" && (
                  <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500">
                    Custom per-platform formats
                  </span>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  aria-pressed={videoPreset === "everywhere"}
                  onClick={() => applyVideoPreset("everywhere")}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors",
                    videoPreset === "everywhere"
                      ? "border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900"
                      : "border-gray-200 text-gray-600 hover:border-gray-300 dark:border-gray-700 dark:text-gray-300 dark:hover:border-gray-600",
                  )}
                >
                  Reel / Short Everywhere
                </button>
                <button
                  type="button"
                  aria-pressed={videoPreset === "landscape"}
                  onClick={() => applyVideoPreset("landscape")}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors",
                    videoPreset === "landscape"
                      ? "border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900"
                      : "border-gray-200 text-gray-600 hover:border-gray-300 dark:border-gray-700 dark:text-gray-300 dark:hover:border-gray-600",
                  )}
                >
                  Reel on Insta + Full Video on FB &amp; YT
                </button>
              </div>
              <p className="mt-2 text-[11px] text-gray-400 dark:text-gray-500">
                Fine-tune YouTube and Facebook formats in each platform’s caption tab.
              </p>
            </div>
          </>
        )}
        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">
            Optional context for the AI
          </span>
          <input
            value={generationPrompt}
            onChange={(event) => setGenerationPrompt(event.target.value)}
            placeholder={
              media?.type === "video"
                ? "Describe the video and what the post should emphasize…"
                : "Describe what the post should emphasize…"
            }
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-500 dark:focus:border-gray-500"
          />
        </label>
        {generationError && (
          <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
            {generationError}
          </p>
        )}
      </section>

      {/* Per-platform captions */}
      <section className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-3 flex items-center justify-between">
          <SectionTitle>Platform captions</SectionTitle>
          <span className="text-xs text-gray-400 dark:text-gray-500">Each platform is independent</span>
        </div>
        <div
          role="tablist"
          aria-label="Platform caption editor"
          className="mb-4 flex gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-800"
        >
          {CAPTION_PLATFORM_ORDER.map((id) => {
            const platform = PLATFORMS.find((item) => item.id === id);
            if (!platform) return null;
            const Icon = PLATFORM_ICONS[id];
            const active = activePlatform === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActivePlatform(id)}
                className={cn(
                  "flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-gray-100"
                    : "text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200",
                )}
              >
                <Icon className="h-4 w-4" />
                {platform.name}
              </button>
            );
          })}
        </div>
        {activePlatformConfig && (
          <OverrideCard
            platform={activePlatformConfig}
            override={overrides[activePlatform]}
            onChange={(next) => setOverride(activePlatform, next)}
            isVideo={media?.type === "video"}
            videoFormat={videoFormats[activePlatform]}
            onVideoFormatChange={(format) => setPlatformVideoFormat(activePlatform, format)}
            aspectRatio={media?.aspectRatio ?? "original"}
          />
        )}
      </section>

      {/* Platform selection */}
      <section className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <SectionTitle>Post to</SectionTitle>
        <div className="flex flex-wrap gap-2.5">
          {PLATFORMS.map((p) => {
            const connected = accounts[p.id].connected;
            return (
              <PlatformToggle
                key={p.id}
                platform={p}
                selected={selected.has(p.id)}
                disabled={!connected}
                onToggle={() => onToggle(p.id)}
              />
            );
          })}
        </div>
        {selectedList.length === 0 && (
          <p className="mt-3 text-xs text-gray-400 dark:text-gray-500">
            Connect and select at least one platform to publish.
          </p>
        )}
      </section>

      {/* Schedule */}
      <section className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <SectionTitle>Schedule</SectionTitle>
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={scheduleEnabled}
            onChange={(e) => setScheduleEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300 text-gray-900 focus:ring-gray-400 dark:border-gray-600 dark:bg-gray-800"
          />
          <span className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <CalendarClock className="h-4 w-4" />
            Schedule for a future date &amp; time
          </span>
        </label>
        {scheduleEnabled && (
          <div className="mt-3 flex items-center gap-2">
            <input
              type="datetime-local"
              value={scheduleAt}
              onChange={(e) => setScheduleAt(e.target.value)}
              className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:border-gray-400 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:focus:border-gray-500 [color-scheme:light] dark:[color-scheme:dark]"
            />
            {scheduleAt && (
              <button
                onClick={() => setScheduleAt("")}
                className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
                aria-label="Clear date"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </section>

      {/* Publish + status */}
      <section className="sticky bottom-4 mt-4 rounded-2xl border border-gray-200 bg-white/90 p-4 shadow-sm backdrop-blur dark:border-gray-800 dark:bg-gray-900/90">
        <button
          onClick={publish}
          disabled={!canPublish}
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-all",
            canPublish
              ? "bg-gray-900 text-white hover:bg-gray-800 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
              : "cursor-not-allowed bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-600",
          )}
        >
          {publishing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isScheduled ? (
            <CalendarClock className="h-4 w-4" />
          ) : (
            <Send className="h-4 w-4" />
          )}
          {publishLabel}
        </button>

        {!hasMedia && (
          <p className="mt-2 text-center text-xs text-gray-400 dark:text-gray-500">
            Add media to enable publishing.
          </p>
        )}
        {publishNotice && (
          <p role="alert" className="mt-2 text-center text-xs text-amber-700 dark:text-amber-400">
            {publishNotice}
          </p>
        )}

        {(publishing ||
          Object.values(postStates).some((s) => s.status !== "idle")) && (
            <div className="mt-3 space-y-1.5">
              {selectedList.map((p) => {
                const st = postStates[p.id];
                if (st.status === "idle") return null;
                const Icon = PLATFORM_ICONS[p.id];
                return (
                  <div
                    key={p.id}
                    className="flex items-center gap-2.5 rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-800"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
                    <span className="flex-1 text-xs text-gray-600 dark:text-gray-300">
                      {st.message}
                    </span>
                    <StatusIcon status={st.status} />
                  </div>
                );
              })}
            </div>
          )}
      </section>
    </div>
  );
}

function formatSchedule(value: string) {
  const d = new Date(value);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
      {children}
    </h2>
  );
}

function StatusIcon({ status }: { status: PostStatus }) {
  if (status === "success")
    return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
  if (status === "error")
    return <AlertCircle className="h-4 w-4 text-red-500" />;
  return <Loader2 className="h-4 w-4 animate-spin text-gray-400 dark:text-gray-500" />;
}

function emptyPostStates(): Record<PlatformId, PostState> {
  return {
    facebook: { status: "idle", message: "" },
    instagram: { status: "idle", message: "" },
    youtube: { status: "idle", message: "" },
  };
}

function isMissingAnalyticsColumns(error: { code?: string; message: string }) {
  const referencesAnalyticsColumn =
    /youtube_video_id|instagram_media_id|facebook_post_id|analytics_synced_at|youtube_views|instagram_views|facebook_views/i.test(
      error.message,
    );
  return referencesAnalyticsColumn && (error.code === "42703" || error.code === "PGRST204");
}

function appendHashtags(text: string, hashtags: string) {
  const body = text.trim();
  const tags = hashtags.trim();
  if (!body) return tags;
  return tags ? `${body}\n\n${tags}` : body;
}

function includeShortsHashtag(value: string, maxLength?: number) {
  let text = value.trim();
  if (/#shorts\b/i.test(text) && (!maxLength || text.length <= maxLength)) {
    return text;
  }
  if (/#shorts\b/i.test(text)) {
    text = text.replace(/#shorts\b/gi, "").trim();
  }
  if (!maxLength) return text ? `${text}\n\n#Shorts` : "#Shorts";

  const suffix = " #Shorts";
  if (text.length + suffix.length <= maxLength) return `${text}${suffix}`.trim();
  return `${text.slice(0, maxLength - suffix.length).trimEnd()}${suffix}`;
}

async function cropImageForUpload(media: MediaItem): Promise<File> {
  if (media.aspectRatio === "original") return media.file;

  const image = new Image();
  const imageLoaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Could not load the image for cropping."));
  });
  image.src = media.url;
  await imageLoaded;

  const targetRatio = aspectRatioValue(media.aspectRatio);
  const sourceRatio = image.naturalWidth / image.naturalHeight;
  let sourceX = 0;
  let sourceY = 0;
  let sourceWidth = image.naturalWidth;
  let sourceHeight = image.naturalHeight;
  if (sourceRatio > targetRatio) {
    sourceWidth = image.naturalHeight * targetRatio;
    sourceX = (image.naturalWidth - sourceWidth) / 2;
  } else {
    sourceHeight = image.naturalWidth / targetRatio;
    sourceY = (image.naturalHeight - sourceHeight) / 2;
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sourceWidth));
  canvas.height = Math.max(1, Math.round(sourceHeight));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser could not prepare the cropped image.");
  context.drawImage(
    image,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => result
        ? resolve(result)
        : reject(new Error("The browser could not export the cropped image.")),
      media.file.type,
    );
  });
  return new File([blob], media.file.name, { type: blob.type });
}

function aspectRatioValue(ratio: Exclude<AspectRatio, "original">) {
  const [width, height] = ratio.split(":").map(Number);
  return width / height;
}

function getPlatformPostText(platformId: PlatformId, override: OverrideMap[PlatformId]) {
  const body = appendHashtags(override.caption, override.hashtags);
  return platformId === "youtube"
    ? [override.title.trim(), body].filter(Boolean).join("\n\n")
    : body;
}

function splitTrailingHashtags(value: string) {
  const match = value.match(/(?:^|\s)((?:#[\p{L}\p{N}_]+\s*)+)$/u);
  if (!match || match.index === undefined) {
    return { caption: value.trim(), hashtags: "" };
  }
  return {
    caption: value.slice(0, match.index).trim(),
    hashtags: match[1].trim(),
  };
}

function parseGeneratedCaptions(value: unknown): GeneratedCaptions {
  if (typeof value !== "object" || value === null) {
    throw new Error("The caption generator returned an invalid response.");
  }
  const result = value as Record<string, unknown>;
  const youtube = result.youtube;
  const instagram = result.instagram;
  const facebook = result.facebook;
  if (
    typeof youtube !== "object" ||
    youtube === null ||
    typeof instagram !== "object" ||
    instagram === null ||
    typeof facebook !== "object" ||
    facebook === null
  ) {
    throw new Error("The caption generator returned an incomplete response.");
  }

  const youtubeResult = youtube as Record<string, unknown>;
  const instagramResult = instagram as Record<string, unknown>;
  const facebookResult = facebook as Record<string, unknown>;
  if (
    typeof youtubeResult.title !== "string" ||
    typeof youtubeResult.description !== "string" ||
    typeof instagramResult.caption !== "string" ||
    typeof facebookResult.caption !== "string"
  ) {
    throw new Error("The caption generator returned invalid platform captions.");
  }
  return {
    youtube: {
      title: youtubeResult.title,
      description: youtubeResult.description,
    },
    instagram: { caption: instagramResult.caption },
    facebook: { caption: facebookResult.caption },
  };
}

async function fileToBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}
