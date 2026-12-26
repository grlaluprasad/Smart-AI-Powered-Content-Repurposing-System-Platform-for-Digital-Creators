import axios from "axios";
import { ChannelProfile, Me, Video } from "../types";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_ENDPOINT || "http://localhost:4000";

const userBase = `${API_BASE}/api/users`;
const authBase = `${API_BASE}/api/auth`;
const videosBase = `${API_BASE}/api/videos`;

export function getVideoStreamUrl(videoId: string) {
  return `${videosBase}/${videoId}`;
}

export function getVideoThumbnailUrl(videoId: string) {
  return `${videosBase}/thumbnail/${videoId}`;
}

export function registerUser(payload: {
  username: string;
  password: string;
  email: string;
  confirmPassword: string;
}) {
  return axios.post(userBase, payload).then((res) => res.data);
}

export function login(payload: { email: string; password: string }) {
  return axios
    .post<string>(authBase, payload, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function logoutUser() {
  return axios
    .post(`${authBase}/logout`, {}, { withCredentials: true })
    .then((res) => res.data);
}

/**
 * Checks the current session without throwing a 403 Forbidden error
 * when unauthenticated. Keeps GET /api/users strictly protected.
 */
export function getSession(): Promise<Me | null> {
  return axios
    .get<{ authenticated: boolean; user: Me | null }>(`${authBase}/session`, {
      withCredentials: true,
    })
    .then((res) => (res.data?.authenticated ? res.data.user : null))
    .catch(() => null);
}

/**
 * Strictly protected user profile endpoint (requires valid auth).
 */
export function getMe(): Promise<Me> {
  return axios
    .get<Me>(userBase, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function getChannelProfile(userId: string): Promise<ChannelProfile> {
  return axios
    .get<ChannelProfile>(`${userBase}/${userId}`, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function toggleSubscribe(
  userId: string
): Promise<{ subscribed: boolean; subscribersCount: number }> {
  return axios
    .post(
      `${userBase}/${userId}/subscribe`,
      {},
      { withCredentials: true }
    )
    .then((res) => res.data);
}

export function uploadVideo({
  formData,
  config,
}: {
  formData: FormData;
  config: { onUploadProgress: (progressEvent: any) => void };
}): Promise<Video> {
  return axios
    .post<Video>(videosBase, formData, {
      withCredentials: true,
      ...config,
      headers: {
        "Content-Type": "multipart/form-data",
      },
    })
    .then((res) => res.data);
}

export function updateVideo({
  videoId,
  ...payload
}: {
  videoId: string;
  title: string;
  description: string;
  published: boolean;
}) {
  return axios
    .patch<Video>(`${videosBase}/${videoId}`, payload, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function deleteVideo(videoId: string) {
  return axios
    .delete(`${videosBase}/${videoId}`, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function getVideos(params?: {
  search?: string;
  tag?: string;
}): Promise<Video[]> {
  return axios
    .get<Video[]>(videosBase, {
      params,
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function getMyVideos(): Promise<Video[]> {
  return axios
    .get<Video[]>(`${videosBase}/me`, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function getChannelVideos(userId: string): Promise<Video[]> {
  return axios
    .get<Video[]>(`${videosBase}/channel/${userId}`, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function getLikedVideos(): Promise<Video[]> {
  return axios
    .get<Video[]>(`${videosBase}/liked`, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function getSubscriptionsFeed(): Promise<Video[]> {
  return axios
    .get<Video[]>(`${videosBase}/subscriptions`, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function getVideoMeta(videoId: string): Promise<Video> {
  return axios
    .get<Video>(`${videosBase}/meta/${videoId}`, {
      withCredentials: true,
    })
    .then((res) => res.data);
}

export function recordView(videoId: string): Promise<{ views: number }> {
  return axios
    .post<{ views: number }>(`${videosBase}/${videoId}/view`)
    .then((res) => res.data);
}

export function toggleLike(
  videoId: string
): Promise<{ liked: boolean; likesCount: number }> {
  return axios
    .post(
      `${videosBase}/${videoId}/like`,
      {},
      { withCredentials: true }
    )
    .then((res) => res.data);
}

export function formatViews(views: number): string {
  if (!views || views <= 0) return "No views";
  if (views === 1) return "1 view";
  if (views < 1000) return `${views} views`;
  if (views < 1_000_000) return `${(views / 1000).toFixed(views < 10_000 ? 1 : 0)}K views`;
  return `${(views / 1_000_000).toFixed(1)}M views`;
}

export function formatDuration(seconds: number | null): string | null {
  if (!seconds || seconds <= 0 || !Number.isFinite(seconds)) return null;
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatRelativeDate(dateInput?: string): string {
  if (!dateInput) return "Recently";
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return "Recently";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} ${diffMin === 1 ? "minute" : "minutes"} ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ${diffHr === 1 ? "hour" : "hours"} ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} ${diffDay === 1 ? "day" : "days"} ago`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth} ${diffMonth === 1 ? "month" : "months"} ago`;
  const diffYear = Math.floor(diffMonth / 12);
  return `${diffYear} ${diffYear === 1 ? "year" : "years"} ago`;
}

export function getAvatarColor(name?: string): string {
  const palette = [
    "#27272a",
    "#3f3f46",
    "#334155",
    "#475569",
    "#44403c",
    "#52525b",
  ];
  const s = name || "C";
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = s.charCodeAt(i) + ((hash << 5) - hash);
  }
  return palette[Math.abs(hash) % palette.length];
}
