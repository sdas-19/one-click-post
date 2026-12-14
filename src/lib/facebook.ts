import { SUPABASE_URL } from "@/lib/supabase";

const FUNCTION_BASE = `${SUPABASE_URL}/functions/v1`;
const AUTH_HEADERS = {
  Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
  apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
};

async function readFunctionResponse<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(data.error ?? `Facebook request failed (${response.status})`);
  }
  return data as T;
}

export async function startFacebookAuth(): Promise<void> {
  const response = await fetch(`${FUNCTION_BASE}/facebook-auth`, {
    headers: AUTH_HEADERS,
  });
  const data = await readFunctionResponse<{ url: string }>(response);
  if (!data.url) throw new Error("No Facebook authorization URL returned.");
  window.location.href = data.url;
}

export async function getFacebookAccount(): Promise<{
  connected: boolean;
  pageName: string;
}> {
  const response = await fetch(`${FUNCTION_BASE}/facebook-account`, {
    headers: AUTH_HEADERS,
  });
  return readFunctionResponse(response);
}

export async function disconnectFacebook(): Promise<void> {
  const response = await fetch(`${FUNCTION_BASE}/facebook-account`, {
    method: "DELETE",
    headers: AUTH_HEADERS,
  });
  await readFunctionResponse(response);
}

export async function publishToFacebook(
  file: File,
  title: string,
  caption: string,
  format: "reel" | "video" = "video",
): Promise<{ postId: string; mediaId: string }> {
  const formData = new FormData();
  formData.append("media", file);
  formData.append("title", title);
  formData.append("caption", caption);
  formData.append("format", format);

  const response = await fetch(`${FUNCTION_BASE}/facebook-upload`, {
    method: "POST",
    headers: AUTH_HEADERS,
    body: formData,
  });
  return readFunctionResponse(response);
}

