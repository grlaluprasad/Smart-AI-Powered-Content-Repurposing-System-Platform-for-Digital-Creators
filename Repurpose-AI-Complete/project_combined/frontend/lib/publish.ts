/**
 * Common Publish navigation & selection persistence helper.
 * Used by all six video-producing sections:
 *   Upload, Video Summarizer, Workflow, AI Video, Video Editor, AI Video Editor.
 */

export type PublishSourceSection =
  | "upload"
  | "video-summarizer"
  | "workflow"
  | "ai-video"
  | "video-editor"
  | "multi-clip"
  | "shorts-clipper";

export interface PublishVideoPayload {
  videoId?: string;
  videoUrl: string;
  filename?: string;
  title?: string;
  caption?: string;
  hashtags?: string;
  tags?: string;
  duration?: number;
  source?: PublishSourceSection;
}

const STORAGE_KEY = "repurpose_pending_publish_video_v1";

export function normalizePublishMediaUrl(raw?: string | null): string {
  if (!raw) return "";
  if (raw.startsWith("http://") || raw.startsWith("https://") || raw.startsWith("blob:")) {
    return raw;
  }
  const base = (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8001/api/v1").replace(/\/api\/v1\/?$/, "");
  return `${base}${raw.startsWith("/") ? "" : "/"}${raw}`;
}

export function savePendingPublishSelection(payload: PublishVideoPayload): void {
  if (typeof window === "undefined") return;
  try {
    const normalized: PublishVideoPayload = {
      ...payload,
      videoUrl: normalizePublishMediaUrl(payload.videoUrl),
    };
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
}

export function loadPendingPublishSelection(): PublishVideoPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.videoUrl) return null;
    return parsed as PublishVideoPayload;
  } catch {
    return null;
  }
}

export function buildPublishUrl(payload: PublishVideoPayload): string {
  const params = new URLSearchParams();
  const vid = payload.videoId || "";
  if (vid) params.set("video_id", vid);
  params.set("videoUrl", normalizePublishMediaUrl(payload.videoUrl));
  if (payload.filename) params.set("filename", payload.filename);
  if (payload.title) params.set("title", payload.title.slice(0, 120));
  if (payload.caption) params.set("caption", payload.caption.slice(0, 1000));
  if (payload.hashtags) params.set("hashtags", payload.hashtags.slice(0, 300));
  if (payload.tags) params.set("tags", payload.tags.slice(0, 300));
  if (payload.duration && payload.duration > 0) params.set("duration", String(Number(payload.duration).toFixed(2)));
  if (payload.source) params.set("source", payload.source);
  return `/publish?${params.toString()}`;
}
