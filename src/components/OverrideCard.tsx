import { RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PlatformConfig, PlatformOverride } from "@/types";

interface OverrideCardProps {
  platform: PlatformConfig;
  override: PlatformOverride;
  onChange: (next: PlatformOverride) => void;
}

export function OverrideCard({
  platform,
  override,
  onChange,
}: OverrideCardProps) {
  const hasCustom = Object.values(override).some((value) => value.trim().length > 0);
  const isYouTube = platform.id === "youtube";

  function reset() {
    onChange({ title: "", caption: "", hashtags: "" });
  }

  return (
    <div className="space-y-3">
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
