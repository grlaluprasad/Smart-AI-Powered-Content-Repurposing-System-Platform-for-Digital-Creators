export const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"
).replace(/\/$/, "");

export interface FbUser {
  id: string;
  name: string;
  username: string;
  email?: string;
  bio: string;
  location: string;
  work: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  createdAt?: string;
  isOwner?: boolean;
  postsCount?: number;
  videosCount?: number;
}

export interface FbComment {
  id: string;
  text: string;
  createdAt: string;
  author: FbUser;
}

export interface FbPost {
  id: string;
  postId: string;
  postType: "text" | "image" | "video";
  title: string;
  content: string;
  privacy: "public" | "friends" | "private";
  source: "web" | "repurpose_ai";
  duration: number;
  likesCount: number;
  isLiked: boolean;
  shares: number;
  commentsCount: number;
  comments: FbComment[];
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  author: FbUser;
  createdAt: string;
  updatedAt: string;
}

export function mediaFullUrl(rel?: string | null): string {
  if (!rel) return "";
  if (rel.startsWith("http://") || rel.startsWith("https://")) return rel;
  return `${API_BASE}${rel.startsWith("/") ? "" : "/"}${rel}`;
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string>) || {}),
  };
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers["Content-Type"]
  ) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const j = await res.json();
      msg = j.message || j.error || msg;
    } catch {
      const txt = await res.text().catch(() => "");
      if (txt) msg = txt;
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const fbApi = {
  getSession: () =>
    apiFetch<{ authenticated: boolean; user: FbUser | null }>("/api/auth/session").catch(
      () => ({ authenticated: false, user: null })
    ),
  login: (payload: { identifier: string; password: string }) =>
    apiFetch<{ token: string; user: FbUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  register: (payload: {
    name: string;
    username: string;
    email: string;
    password: string;
  }) =>
    apiFetch<{ token: string; user: FbUser }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  logout: () => apiFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),

  getProfile: (userId: string) => apiFetch<FbUser>(`/api/users/${userId}`),
  updateMyProfile: (data: FormData | Record<string, string>) =>
    apiFetch<FbUser>("/api/users/me", {
      method: "PATCH",
      body: data instanceof FormData ? data : JSON.stringify(data),
    }),
  searchUsers: (q: string) =>
    apiFetch<FbUser[]>(`/api/users/search?q=${encodeURIComponent(q)}`),

  getFeed: (params?: { search?: string; type?: string }) => {
    const sp = new URLSearchParams();
    if (params?.search) sp.set("search", params.search);
    if (params?.type) sp.set("type", params.type);
    const qs = sp.toString();
    return apiFetch<FbPost[]>(`/api/posts${qs ? `?${qs}` : ""}`);
  },
  getWatchVideos: () => apiFetch<FbPost[]>("/api/posts/videos"),
  getUserPosts: (userId: string, type?: string) =>
    apiFetch<FbPost[]>(
      `/api/posts/user/${userId}${type ? `?type=${encodeURIComponent(type)}` : ""}`
    ),
  getPost: (postId: string) => apiFetch<FbPost>(`/api/posts/${postId}`),
  createTextPost: (payload: { title?: string; content: string; privacy: string }) =>
    apiFetch<FbPost>("/api/posts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  createMediaPost: (formData: FormData) =>
    apiFetch<FbPost>("/api/posts", {
      method: "POST",
      body: formData,
    }),
  toggleLike: (postId: string) =>
    apiFetch<{ liked: boolean; likesCount: number }>(`/api/posts/${postId}/like`, {
      method: "POST",
    }),
  addComment: (postId: string, text: string) =>
    apiFetch<FbPost>(`/api/posts/${postId}/comments`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  sharePost: (postId: string) =>
    apiFetch<{ shares: number }>(`/api/posts/${postId}/share`, { method: "POST" }),
  deletePost: (postId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/posts/${postId}`, { method: "DELETE" }),
};

export function formatTimeAgo(dateStr?: string): string {
  if (!dateStr) return "Just now";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "Just now";
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return "Just now";
  const m = Math.floor(diff / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days}d`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatDuration(seconds?: number): string | null {
  if (!seconds || seconds <= 0) return null;
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
