import axios from "axios";

export function resolveApiBaseUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1").trim();
  if (typeof window !== "undefined") {
    try {
      const parsed = new URL(configured);
      const winHost = window.location.hostname;
      if (
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
        (winHost === "localhost" || winHost === "127.0.0.1" || winHost.startsWith("192.168.") || winHost.startsWith("10.")) &&
        parsed.hostname !== winHost
      ) {
        parsed.hostname = winHost;
        return parsed.toString().replace(/\/$/, "");
      }
    } catch {
      // ignore invalid URL and fall back cleanly
    }
  }
  return configured.replace(/\/$/, "");
}

export function resolveBackendOrigin(): string {
  return resolveApiBaseUrl().replace(/\/api\/v1\/?$/, "");
}

export function extractApiErrorMessage(err: any, fallback: string = "An unexpected error occurred."): string {
  if (!err) return fallback;
  const data = err?.response?.data;
  if (data && typeof data === "object" && !(data instanceof Blob)) {
    if (typeof data.message === "string" && data.message.trim()) return data.message.trim();
    if (typeof data.detail === "string" && data.detail.trim()) return data.detail.trim();
    if (Array.isArray(data.detail) && data.detail.length > 0) {
      const first = data.detail[0];
      if (typeof first?.msg === "string") return first.msg;
    }
    if (typeof data.error === "string" && data.error.trim()) return data.error.trim();
  }
  if (err?.code === "ERR_CANCELED" || err?.name === "CanceledError") {
    return "Upload cancelled by user.";
  }
  if (err?.message === "Network Error") {
    return `Cannot reach the backend server (${resolveBackendOrigin()}). Make sure FastAPI is running on port 8000.`;
  }
  if (typeof err?.message === "string" && err.message.trim()) return err.message.trim();
  return fallback;
}

export const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: 120000,
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config: any) => {
  // Always keep baseURL aligned with browser host (localhost vs 127.0.0.1 vs LAN)
  config.baseURL = resolveApiBaseUrl();

  // Critical fix for multipart FormData uploads: let browser set Content-Type + boundary!
  if (typeof FormData !== "undefined" && config.data instanceof FormData && config.headers) {
    if (typeof config.headers.delete === "function") {
      config.headers.delete("Content-Type");
    } else {
      delete config.headers["Content-Type"];
      delete config.headers["content-type"];
    }
  }

  if (typeof window !== "undefined") {
    const token = localStorage.getItem("access_token");
    if (token && config.headers && !config._retriedWithoutToken) {
      if (typeof config.headers.set === "function") {
        config.headers.set("Authorization", `Bearer ${token}`);
      } else {
        config.headers.Authorization = `Bearer ${token}`;
      }
      config._sentAuthToken = true;
    } else if (config._retriedWithoutToken && config.headers) {
      if (typeof config.headers.delete === "function") {
        config.headers.delete("Authorization");
      } else {
        delete config.headers.Authorization;
        delete config.headers.authorization;
      }
    }
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    if (error?.response?.status === 401 && typeof window !== "undefined") {
      localStorage.removeItem("access_token");
      if (!window.location.pathname.startsWith("/login")) {
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);

// --- Endpoint helpers -------------------------------------------------
export const authApi = {
  login: (data: { email: string; password: string }) => api.post("/auth/login", data),
  register: (data: { name: string; email: string; password: string }) => api.post("/auth/register", data),
  forgotPassword: (data: { email: string }) => api.post("/auth/forgot-password", data),
  sendVerificationCode: (data: { email: string; smtp_user?: string; smtp_pass?: string }) =>
    api.post("/auth/send-verification-code", data),
  verifyCode: (data: { email: string; code: string }) =>
    api.post("/auth/verify-code", data),
  resetPasswordWithCode: (data: { email: string; code: string; new_password: string }) =>
    api.post("/auth/reset-password-with-code", data),
};

export const contentApi = {
  upload: (formData: FormData, onProgress?: (pct: number) => void) =>
    api.post("/content/upload", formData, {
      timeout: 600000,
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
      },
    }),
  transcribe: (contentId: string) => api.post(`/content/${contentId}/transcribe`),
  generate: (contentId: string, type: "summary" | "caption" | "hashtags" | "social" | "translate") =>
    api.post(`/content/${contentId}/generate`, { type }),
  generateVideo: (prompt: string, duration: number = 5, aspect_ratio: string = "16:9", keyframe_url?: string, generation_mode: string = "text_to_video") =>
    api.post("/video/generate", { prompt, duration_seconds: duration, aspect_ratio, keyframe_url, generation_mode }),
  generateImage: (prompt: string, aspect_ratio: string = "1:1", negative_prompt: string = "") =>
    api.post("/image/generate", { prompt, aspect_ratio, negative_prompt }),
  generateIdeaSuite: (payload: {
    idea: string;
    target_audience?: string;
    tone?: string;
    duration?: number;
    language?: string;
    platforms?: string[];
    video_style?: string;
  }) => api.post("/generation/idea-suite", payload),
  getJob: (jobId: string) => api.get(`/jobs/${jobId}`),
  getQuota: () => api.get("/generation/quota"),
  getGenerationHistory: (type?: string, limit: number = 20) =>
    api.get(`/generation/history?limit=${limit}${type ? `&job_type=${type}` : ""}`),
  history: () => api.get("/content/history"),
  library: () => api.get("/content/library"),
};

export const dashboardApi = {
  getStats: () => api.get("/dashboard"),
};

export const userApi = {
  getProfile: () => api.get("/users/me"),
  updateProfile: (data: { name?: string; avatar_url?: string }) => api.patch("/users/me", data),
};

export const adminApi = {
  getStats: () => api.get("/admin/stats"),
  getUsers: (params?: { q?: string; role?: string; is_active?: boolean; page?: number; page_size?: number }) =>
    api.get("/admin/users", { params }),
  updateUser: (userId: string, data: { role?: string; is_active?: boolean; plan?: string }) =>
    api.patch(`/admin/users/${userId}`, data),
  deactivateUser: (userId: string) => api.delete(`/admin/users/${userId}`),
  getActivityLogs: (params?: { page?: number; page_size?: number }) =>
    api.get("/admin/activity-logs", { params }),
};

export const analyticsApi = {
  overview: (range: string = "30d") => api.get(`/analytics/overview?range=${range}`),
  usage: (range: string) => api.get(`/analytics/usage?range=${range}`),
};

export const copilotApi = {
  chat: (
    message: string,
    history: Array<{ sender: "user" | "bot"; text: string }> = [],
    signal?: AbortSignal
  ) => api.post("/copilot/chat", { message, history }, { signal, timeout: 60000 }),
};

export const billingApi = {
  invoices: () => api.get("/billing/invoices"),
  subscribe: (planId: string) => api.post("/billing/subscribe", { planId }),
};

export const videoEditorApi = {
  listProjects: () => api.get("/video-editor/projects"),
  createProject: (data: any) => api.post("/video-editor/projects", data),
  getProject: (id: string) => api.get(`/video-editor/projects/${id}`),
  updateProject: (id: string, data: any) => api.put(`/video-editor/projects/${id}`, data),
  deleteProject: (id: string) => api.delete(`/video-editor/projects/${id}`),

  uploadMedia: (formData: FormData, onProgress?: (pct: number) => void) =>
    api.post("/video-editor/upload", formData, {
      timeout: 600000,
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
      },
    }),

  trim: (data: { video_url: string; start_time: number; end_time: number }) =>
    api.post("/video-editor/process/trim", data),
  split: (data: { video_url: string; split_time: number }) =>
    api.post("/video-editor/process/split", data),
  merge: (data: { video_urls: string[]; transition?: string }) =>
    api.post("/video-editor/process/merge", data),
  crop: (data: { video_url: string; x: number; y: number; width: number; height: number; aspect_ratio?: string }) =>
    api.post("/video-editor/process/crop", data),
  transform: (data: { video_url: string; rotate_deg?: number; flip_h?: boolean; flip_v?: boolean }) =>
    api.post("/video-editor/process/transform", data),
  changeSpeed: (data: { video_url: string; speed: number }) =>
    api.post("/video-editor/process/speed", data),
  reverse: (data: { video_url: string }) =>
    api.post("/video-editor/process/reverse", data),
  freezeFrame: (data: { video_url: string; timestamp: number; duration?: number }) =>
    api.post("/video-editor/process/freeze-frame", data),
  removeSilence: (data: { video_url: string; threshold_db?: number; min_duration?: number }) =>
    api.post("/video-editor/process/remove-silence", data),
  detectScenes: (data: { video_url: string; threshold?: number }) =>
    api.post("/video-editor/process/detect-scenes", data),
  extractAudio: (data: { video_url: string; format?: string }) =>
    api.post("/video-editor/process/extract-audio", data),

  getVoices: () => api.get("/video-editor/ai/voices"),
  generateVoiceover: (data: { text: string; voice?: string; rate?: string }) =>
    api.post("/video-editor/ai/voiceover", data),
  transcribe: (data: { video_url: string; language?: string }) =>
    api.post("/video-editor/ai/transcribe", data),
  translateCaptions: (data: { subtitles: any[]; target_language: string }) =>
    api.post("/video-editor/ai/translate-captions", data),
  parseSrt: (data: { srt_content: string }) =>
    api.post("/video-editor/ai/srt-parse", data),
  exportSrt: (data: { subtitles: any[] }) =>
    api.post("/video-editor/ai/srt-export", data),

  exportComposition: (data: any) =>
    api.post("/video-editor/export", data),
  getExportStatus: (jobId: string) =>
    api.get(`/video-editor/export/status/${jobId}`),

  detectHighlights: (data: {
    video_url: string;
    language?: string;
    custom_instructions?: string;
    min_duration?: number;
    max_duration?: number;
    target_count?: number;
    max_scan_duration?: number;
  }) => api.post("/video-editor/highlights/detect", data),

  startHighlightJob: (data: {
    video_url: string;
    language?: string;
    custom_instructions?: string;
    min_duration?: number;
    max_duration?: number;
    target_count?: number;
    max_scan_duration?: number;
  }) => api.post("/video-editor/highlights/analyze-job", data),

  getHighlightJobStatus: (jobId: string) =>
    api.get(`/video-editor/highlights/job-status/${jobId}`),

  cancelHighlightJob: (jobId: string) =>
    api.post(`/video-editor/highlights/cancel-job/${jobId}`),

  renderHighlightClip: (data: {
    video_url: string;
    start_time: number;
    end_time: number;
    title?: string;
    aspect_ratio?: "9:16" | "1:1" | "16:9";
    crop_mode?: "smart_crop" | "blur" | "pad";
    burn_subtitles?: boolean;
    subtitles?: any[];
    subtitle_style?: "hormozi" | "karaoke" | "clean" | "default" | "mrbeast" | "minimal" | "tiktok" | "neon";
    subtitle_color?: string;
    subtitle_position?: "bottom" | "center" | "top";
  }) => api.post("/video-editor/highlights/render-clip", data, { timeout: 300000 }),

  autoGenerateClips: (data: {
    video_url: string;
    aspect_ratio?: "9:16" | "1:1" | "16:9";
    crop_mode?: "smart_crop" | "blur" | "pad";
    burn_subtitles?: boolean;
    subtitle_style?: "hormozi" | "karaoke" | "clean" | "default" | "mrbeast" | "minimal" | "tiktok" | "neon";
    subtitle_color?: string;
    subtitle_position?: "bottom" | "center" | "top";
    custom_instructions?: string;
    target_count?: number;
  }) => api.post("/video-editor/highlights/auto-clips", data, { timeout: 300000 }),
};

export const videoSummarizerApi = {
  getProviderStatus: () => api.get("/video-summarizer/provider-status"),

  uploadMedia: (
    formData: FormData,
    onProgress?: (pct: number) => void,
    signal?: AbortSignal
  ) =>
    api.post("/video-summarizer/upload", formData, {
      timeout: 600000,
      signal,
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
      },
    }),

  inspectYouTube: (url: string) =>
    api.post("/video-summarizer/youtube/inspect", { url }, { timeout: 45000 }),

  startJob: (data: {
    source_type?: "upload" | "youtube";
    video_url: string;
    source_url?: string;
    youtube_video_id?: string;
    title_override?: string;
    thumbnail_url?: string;
    file_name?: string;
    media_type?: "video" | "audio";
    summary_mode?: "short" | "detailed";
    summary_language?: string;
    source_language?: string;
    provider_preference?: "ollama" | "auto" | "local_nlp" | "external_only" | "openai" | "huggingface";
    force_retranscribe?: boolean;
    force_reanalyze?: boolean;
    transcript_id?: string;
    generate_summarized_video?: boolean;
    target_duration_seconds?: number;
    burn_subtitles?: boolean;
    subtitle_style?: "clean" | "hormozi" | "minimal";
    transition?: "none" | "crossfade";
    aspect_ratio?: "original" | "16:9" | "9:16" | "1:1";
    generate_video_from_audio?: boolean;
  }) => api.post("/video-summarizer/jobs", data),

  regenerateVideo: (
    summaryId: string,
    data: {
      selected_segments?: Array<{
        id: string;
        start_time: number;
        end_time: number;
        duration: number;
        title?: string;
        topic?: string;
        reason?: string;
        excerpt?: string;
        score?: number;
        included: boolean;
      }>;
      auto_select_for_duration?: boolean;
      target_duration_seconds?: number;
      burn_subtitles?: boolean;
      subtitle_style?: "clean" | "hormozi" | "minimal";
      transition?: "none" | "crossfade";
      aspect_ratio?: "original" | "16:9" | "9:16" | "1:1";
      generate_video_from_audio?: boolean;
    }
  ) => api.post(`/video-summarizer/summaries/${summaryId}/regenerate-video`, data),

  getJobStatus: (jobId: string) => api.get(`/video-summarizer/jobs/${jobId}`),

  cancelJob: (jobId: string) => api.post(`/video-summarizer/jobs/${jobId}/cancel`),

  listSummaries: (limit: number = 30) => api.get(`/video-summarizer/summaries?limit=${limit}`),

  getSummary: (summaryId: string) => api.get(`/video-summarizer/summaries/${summaryId}`),

  deleteSummary: (summaryId: string) => api.delete(`/video-summarizer/summaries/${summaryId}`),

  exportSummary: (summaryId: string, format: "txt" | "pdf") =>
    api.get(`/video-summarizer/summaries/${summaryId}/export?format=${format}`, {
      responseType: "blob",
    }),
};

export const instagramApi = {
  getFeed: (limit: number = 40) => api.get(`/instagram/feed?limit=${limit}`),
  getReels: (limit: number = 40) => api.get(`/instagram/reels?limit=${limit}`),
  getProfile: () => api.get("/instagram/profile"),
  createPost: (data: {
    video_url: string;
    video_reference_id?: string;
    thumbnail_url?: string | null;
    caption: string;
    hashtags: string;
    media_type?: "reel" | "video";
  }) => api.post("/instagram/posts", data),
  deletePost: (postId: string) => api.delete(`/instagram/posts/${postId}`),
  toggleLike: (postId: string) => api.post(`/instagram/posts/${postId}/like`),
  listComments: (postId: string) => api.get(`/instagram/posts/${postId}/comments`),
  addComment: (postId: string, text: string) => api.post(`/instagram/posts/${postId}/comments`, { text }),
};

export const integrationsApi = {
  getStatus: () => api.get("/integrations/status"),
  connectInstagramClone: (data: { identifier: string; password: string; base_url?: string }) =>
    api.post("/integrations/instagram-clone/connect", data),
  connectYouTubeClone: (data: { identifier: string; password: string; base_url?: string }) =>
    api.post("/integrations/youtube-clone/connect", data),
  connectFacebookClone: (data: { identifier: string; password: string; base_url?: string }) =>
    api.post("/integrations/facebook-clone/connect", data),
  disconnectAccount: (accountId: string) => api.delete(`/integrations/accounts/${accountId}`),
  publishInstagramClone: (data: {
    video_url: string;
    video_reference_id?: string;
    caption: string;
    hashtags: string;
    idempotency_key?: string;
  }) => api.post("/integrations/instagram-clone/publish", data),
  publishYouTubeClone: (data: {
    video_url: string;
    video_reference_id?: string;
    title: string;
    description: string;
    tags: string;
    privacy: "public" | "unlisted" | "private";
    idempotency_key?: string;
  }) => api.post("/integrations/youtube-clone/publish", data),
  publishFacebookClone: (data: {
    video_url: string;
    video_reference_id?: string;
    title?: string;
    description: string;
    privacy: "public" | "friends" | "private";
    idempotency_key?: string;
  }) => api.post("/integrations/facebook-clone/publish", data),
  listJobs: () => api.get("/integrations/jobs"),
};

export const multiClipApi = {
  uploadClips: (formData: FormData, onProgress?: (pct: number) => void) =>
    api.post("/multi-clip/upload-clips", formData, {
      timeout: 600000,
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
      },
    }),
  probe: (url: string) => api.post("/multi-clip/probe", { url }),
  transcribe: (url: string, language?: string) =>
    api.post("/multi-clip/transcribe", { url, language }, { timeout: 300000 }),
  exportSrt: (items: { id: string; start: number; end: number; text: string }[], filename?: string) =>
    api.post("/multi-clip/srt-export", { items, filename: filename || "subtitles" }),
  render: (payload: any) => api.post("/multi-clip/render", payload),
  getJob: (jobId: string) => api.get(`/multi-clip/jobs/${jobId}`),
};

