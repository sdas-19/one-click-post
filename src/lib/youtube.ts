import { supabase, SUPABASE_URL } from "@/lib/supabase";

const FUNCTION_BASE = `${SUPABASE_URL}/functions/v1`;
const FUNCTION_HEADERS = {
  Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
  apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
};

export async function startYouTubeAuth(): Promise<void> {
  const res = await fetch(`${FUNCTION_BASE}/youtube-auth`, {
    headers: FUNCTION_HEADERS,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data.message ?? data.error ?? `Failed to start YouTube authentication (${res.status})`,
    );
  }
  if (!data.url) {
    throw new Error("No auth URL returned");
  }
  window.location.href = data.url;
}

export async function checkYouTubeConnected(): Promise<boolean> {
  const { data, error } = await supabase
    .from("youtube_tokens")
    .select("id")
    .neq("token_type", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return false;
  return data !== null;
}

export async function disconnectYouTube(): Promise<void> {
  await supabase.from("youtube_tokens").delete().neq("token_type", "pending");
}

export async function uploadToYouTube(
  file: File,
  title: string,
  description: string,
): Promise<{ videoId: string }> {
  const formData = new FormData();
  formData.append("video", file);
  formData.append("title", title);
  formData.append("description", description);

  const res = await fetch(`${FUNCTION_BASE}/youtube-upload`, {
    method: "POST",
    headers: FUNCTION_HEADERS,
    body: formData,
  });

  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error ?? `Upload failed (${res.status})`);
  }
  return { videoId: data.videoId };
}
