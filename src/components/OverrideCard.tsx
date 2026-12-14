import { RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AspectRatio, PlatformConfig, PlatformOverride, VideoFormat } from "@/types";

interface OverrideCardProps {
  platform: PlatformConfig;
  override: PlatformOverride;
  onChange: (next: PlatformOverride) => void;
  isVideo: boolean;
  videoFormat: VideoFormat;
  onVideoFormatChange: (format: VideoFormat) => void;
  aspectRatio: AspectRatio;
}

export function OverrideCard({
  platform,
  override,
  onChange,
  isVideo,
  videoFormat,
  onVideoFormatChange,
  aspectRatio,
}: OverrideCardProps) {
  const hasCustom = Object.values(override).some((value) => value.trim().length > 0);
  const isYouTube = platform.id === "youtube";

  function reset() {
    onChange({ title: "", caption: "", hashtags: "" });
  }

  return (
    <div className="space-y-3">
      {isVideo && (
        <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
              Video format
            </span>
            <span className="rounded-full bg-gray-100 px-2 py-1 text-[11px] font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300">
              {platform.id === "youtube"
                ? videoFormat === "short" ? "YouTube Short" : "Full Video"
                : platform.id === "facebook"
                  ? videoFormat === "reel" ? "Facebook Reel" : "Full Video"
                  : "Instagram Reel"}
            </span>
          </div>
          {platform.id === "instagram" ? (
            <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              Instagram publishes all single videos as Reels
              {aspectRatio === "16:9" ? ", including landscape 16:9 videos." : "."}
            </p>
          ) : (
            <div className="flex gap-2">
              {(platform.id === "youtube"
                ? [
                    { value: "full" as const, label: "Full Video" },
                    { value: "short" as const, label: "YouTube Short" },
                  ]
                : [
                    { value: "full" as const, label: "Full Video" },
                    { value: "reel" as const, label: "Facebook Reel" },
                  ]
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={videoFormat === option.value}
                  onClick={() => onVideoFormatChange(option.value)}
                  className={cn(
                    "flex-1 rounded-lg border px-2 py-2 text-xs font-medium transition-colors",
                    videoFormat === option.value
                      ? "border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900"
                      : "border-gray-200 text-gray-600 hover:border-gray-300 dark:border-gray-700 dark:text-gray-300 dark:hover:border-gray-600",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {isYouTube && (
        <InputField
          label="Title"
          placeholder="Add a video title…"
          value={override.title}
          onChange={(value) => onChange({ ...override, title: value })}
        />
      )}
      <TextAreaField
        label={isYouTube ? "Description" : "Caption"}
        placeholder={isYouTube ? "Write a video description…" : "Write a caption…"}
        value={override.caption}
        onChange={(value) => onChange({ ...override, caption: value })}
      />
      <TextAreaField
        label="Hashtags"
        placeholder="#hashtag #another"
        value={override.hashtags}
        onChange={(value) => onChange({ ...override, hashtags: value })}
      />
      {hasCustom && (
        <button
          onClick={reset}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-400 transition-colors hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
        >
          <RotateCcw className="h-3 w-3" />
          Clear this platform
        </button>
      )}
    </div>
  );
}

const fieldClass =
  "w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-500 dark:focus:border-gray-500";

function InputField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">{label}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={fieldClass}
      />
    </label>
  );
}

function TextAreaField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">{label}</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={4}
        className={cn("resize-none", fieldClass)}
      />
    </label>
  );
}
