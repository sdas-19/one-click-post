export type PlatformId =
  | "facebook"
  | "instagram"
  | "youtube";

export type AspectRatio = "original" | "9:16" | "16:9" | "1:1";
export type VideoFormat = "full" | "short" | "reel";
export type VideoFormatMap = Record<PlatformId, VideoFormat>;

export type ConnectionStatus = "connected" | "disconnected";

export interface PlatformAccount {
  connected: boolean;
  handle: string;
}

export type PlatformMap = Record<PlatformId, PlatformAccount>;

export interface PlatformConfig {
  id: PlatformId;
  name: string;
  /** Short label for the account handle, e.g. "Page", "Channel" */
  handleLabel: string;
  brand: string;
  /** Fields this platform accepts as overrides */
  fields: ("title" | "caption" | "hashtags")[];
}

export type PostStatus =
  | "idle"
  | "queued"
  | "uploading"
  | "posting"
  | "success"
  | "error";

export interface PlatformOverride {
  title: string;
  caption: string;
  hashtags: string;
}

export type OverrideMap = Record<PlatformId, PlatformOverride>;

export type ViewId = "accounts" | "create" | "history" | "analytics";

export interface PlatformAnalytics {
  views: number | null;
  likes: number | null;
  comments: number | null;
  error: string | null;
}

export interface PostAnalyticsResult {
  post_id: string;
  youtube: PlatformAnalytics;
  instagram: PlatformAnalytics;
  facebook: PlatformAnalytics;
  analytics_synced_at: string;
  persistence_error?: string;
}

export interface PostRecord {
  id: string;
  media_name: string;
  media_type: string;
  caption: string;
  platforms: string[];
  status: string;
  views: number;
  likes?: number | null;
  comments?: number | null;
  youtube_video_id?: string | null;
  instagram_media_id?: string | null;
  facebook_post_id?: string | null;
  youtube_views?: number | null;
  youtube_likes?: number | null;
  youtube_comments?: number | null;
  instagram_views?: number | null;
  instagram_likes?: number | null;
  instagram_comments?: number | null;
  facebook_views?: number | null;
  facebook_likes?: number | null;
  facebook_comments?: number | null;
  analytics_synced_at?: string | null;
  scheduled_for: string | null;
  created_at: string;
}
