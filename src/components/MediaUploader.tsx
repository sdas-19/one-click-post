import { useRef, useState } from "react";
import { ImagePlus, Film, X, UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AspectRatio } from "@/types";

export interface MediaItem {
  url: string;
  type: "image" | "video";
  name: string;
  file: File;
  width: number;
  height: number;
  duration: number | null;
  aspectRatio: AspectRatio;
}

interface MediaUploaderProps {
  media: MediaItem | null;
  onMedia: (m: MediaItem | null) => void;
}

const ASPECT_RATIOS: AspectRatio[] = ["original", "9:16", "16:9", "1:1"];

export function MediaUploader({ media, onMedia }: MediaUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [mediaError, setMediaError] = useState("");

  async function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("video/") && !file.type.startsWith("image/")) {
      setMediaError("Choose an image or video file.");
      return;
    }
    const type = file.type.startsWith("video/") ? "video" : "image";
    const url = URL.createObjectURL(file);
    setMediaError("");
    try {
      const metadata = type === "video"
        ? await readVideoMetadata(url)
        : await readImageMetadata(url);
      if (
        !Number.isFinite(metadata.width) ||
        !Number.isFinite(metadata.height) ||
        metadata.width <= 0 ||
        metadata.height <= 0 ||
        (metadata.duration !== null && !Number.isFinite(metadata.duration))
      ) {
        throw new Error("The selected media has invalid dimensions or duration.");
      }
      onMedia({
        url,
        type,
        name: file.name,
        file,
        ...metadata,
        aspectRatio: "original",
      });
    } catch (error) {
      URL.revokeObjectURL(url);
      setMediaError(error instanceof Error ? error.message : "Could not read the media dimensions.");
    }
  }

  const displayRatio = media && media.aspectRatio !== "original"
    ? ratioValue(media.aspectRatio)
    : media
      ? media.width / media.height
      : 1;
  const ratioClass = media?.aspectRatio === "9:16"
    ? "aspect-[9/16]"
    : media?.aspectRatio === "16:9"
      ? "aspect-video"
      : media?.aspectRatio === "1:1"
        ? "aspect-square"
        : "";

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(event) => {
          void handleFiles(event.target.files);
          event.target.value = "";
        }}
      />
      {!media ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void handleFiles(event.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors",
            dragging
              ? "border-gray-400 bg-gray-50 dark:border-gray-500 dark:bg-gray-800"
              : "border-gray-200 hover:border-gray-300 hover:bg-gray-50/50 dark:border-gray-700 dark:hover:border-gray-600 dark:hover:bg-gray-800/50",
          )}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">
            <UploadCloud className="h-6 w-6" />
          </div>
          <p className="mt-3 text-sm font-medium text-gray-700 dark:text-gray-200">
            Drop a photo or video here
          </p>
          <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">
            or click to browse — one file at a time
          </p>
        </div>
      ) : (
        <div>
          <div className="mb-3">
            <p className="mb-2 text-xs font-medium text-gray-500 dark:text-gray-400">
              Aspect Ratio
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Aspect ratio">
              {ASPECT_RATIOS.map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  aria-pressed={media.aspectRatio === ratio}
                  onClick={() => onMedia({ ...media, aspectRatio: ratio })}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                    media.aspectRatio === ratio
                      ? "border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900"
                      : "border-gray-200 text-gray-600 hover:border-gray-300 dark:border-gray-700 dark:text-gray-300 dark:hover:border-gray-600",
                  )}
                >
                  {aspectRatioLabel(ratio)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex justify-center overflow-hidden rounded-2xl border border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800">
            <div
              className={cn("relative max-w-full overflow-hidden", ratioClass)}
              style={{
                width: `min(100%, ${Math.round(448 * displayRatio)}px)`,
                aspectRatio: `${displayRatio}`,
              }}
            >
              <button
                type="button"
                onClick={() => onMedia(null)}
                className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur transition-colors hover:bg-black/80"
                aria-label="Remove media"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="absolute left-2 top-2 z-10 flex items-center gap-2 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white backdrop-blur">
                {media.type === "video" ? (
                  <Film className="h-3.5 w-3.5" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5" />
                )}
                <span className="capitalize">{media.type}</span>
              </div>
              {media.type === "image" ? (
                <img
                  src={media.url}
                  alt="Preview"
                  className={cn(
                    "h-full w-full",
                    media.aspectRatio === "original" ? "object-contain" : "object-cover",
                  )}
                />
              ) : (
                <video
                  src={media.url}
                  controls
                  className={cn(
                    "h-full w-full",
                    media.aspectRatio === "original" ? "object-contain" : "object-cover",
                  )}
                />
              )}
            </div>
          </div>
          <p className="mt-2 text-xs text-gray-400 dark:text-gray-500">
            {media.width} × {media.height}
            {media.duration !== null && ` · ${formatDuration(media.duration)}`}
          </p>
        </div>
      )}
      {mediaError && (
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
          {mediaError}
        </p>
      )}
    </div>
  );
}

function aspectRatioLabel(ratio: AspectRatio) {
  if (ratio === "original") return "Original";
  if (ratio === "9:16") return "9:16 (Vertical / Reel)";
  if (ratio === "16:9") return "16:9 (Landscape / Full Video)";
  return "1:1 (Square)";
}

function ratioValue(ratio: Exclude<AspectRatio, "original">) {
  const [width, height] = ratio.split(":").map(Number);
  return width / height;
}

function readImageMetadata(url: string): Promise<{ width: number; height: number; duration: null }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({
      width: image.naturalWidth,
      height: image.naturalHeight,
      duration: null,
    });
    image.onerror = () => reject(new Error("Could not load the selected image."));
    image.src = url;
  });
}

function readVideoMetadata(
  url: string,
): Promise<{ width: number; height: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => resolve({
      width: video.videoWidth,
      height: video.videoHeight,
      duration: video.duration,
    });
    video.onerror = () => reject(new Error("Could not read the selected video's dimensions."));
    video.src = url;
  });
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}
