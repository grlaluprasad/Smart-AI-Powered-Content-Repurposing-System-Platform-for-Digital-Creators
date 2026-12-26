"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PublishVideoButton } from "@/components/shared/publish-button";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Captions,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileAudio,
  FileText,
  FileVideo,
  Film,
  History,
  Info,
  KeyRound,
  Layers,
  ListChecks,
  Loader2,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  UploadCloud,
  Volume2,
  XCircle,
  Youtube,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn, formatBytes } from "@/lib/utils";
import { extractApiErrorMessage, resolveBackendOrigin, videoSummarizerApi } from "@/lib/api";

export interface SummaryChapter {
  title: string;
  start_time: number;
  end_time: number;
  summary: string;
}

export interface ImportantMoment {
  title: string;
  timestamp: number;
  end_time?: number | null;
  reason: string;
  quote?: string;
}

export interface TranscriptSegment {
  id: string | number;
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface SummarizedSegmentItem {
  id: string;
  start_time: number;
  end_time: number;
  duration: number;
  title: string;
  topic?: string;
  reason?: string;
  excerpt?: string;
  score?: number;
  included: boolean;
}

export interface YouTubeInspectMeta {
  video_id: string;
  canonical_url: string;
  title: string;
  thumbnail_url?: string | null;
  duration: number;
  channel?: string | null;
  upload_date?: string | null;
  view_count?: number | null;
  description_preview: string;
  is_available: boolean;
  has_cached_download: boolean;
  cached_video_url?: string | null;
  has_cached_transcript: boolean;
  cached_transcript_id?: string | null;
  cached_language?: string | null;
  cached_segments_count: number;
}

export interface VideoSummaryData {
  id: string;
  owner_id: string;
  transcript_id?: string | null;
  source_hash: string;
  source_type: "upload" | "youtube" | string;
  source_url?: string | null;
  youtube_video_id?: string | null;
  thumbnail_url?: string | null;
  title: string;
  video_url: string;
  file_name: string;
  media_type: "video" | "audio" | string;
  duration_seconds: number;
  detected_language: string;
  transcription_quality: string;
  transcription_warning?: string | null;
  has_speech: boolean;
  summary_mode: "short" | "detailed" | string;
  summary_language: string;
  provider_requested: string;
  provider_used: string;
  provider_notice?: string | null;
  short_summary: string;
  detailed_summary: string;
  key_points: string[];
  chapters: SummaryChapter[];
  important_moments: ImportantMoment[];
  action_items: string[];
  topics: string[];
  keywords: string[];
  transcript_text: string;
  transcript_segments: TranscriptSegment[];
  target_duration_seconds: number;
  selected_segments: SummarizedSegmentItem[];
  summarized_video_url?: string | null;
  summarized_audio_url?: string | null;
  summarized_duration_seconds: number;
  time_saved_seconds: number;
  video_render_settings?: Record<string, any>;
  video_status: string;
  video_error?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SavedSummaryItem {
  id: string;
  title: string;
  file_name: string;
  video_url: string;
  source_type?: string;
  source_url?: string | null;
  youtube_video_id?: string | null;
  thumbnail_url?: string | null;
  media_type: string;
  duration_seconds: number;
  detected_language: string;
  transcription_quality: string;
  has_speech: boolean;
  summary_mode: string;
  summary_language: string;
  provider_used: string;
  short_summary: string;
  chapters_count: number;
  key_points_count: number;
  summarized_video_url?: string | null;
  summarized_audio_url?: string | null;
  summarized_duration_seconds?: number;
  time_saved_seconds?: number;
  video_status?: string;
  created_at: string;
  updated_at: string;
}

export interface ProviderStatus {
  ai_provider_mode: string;
  ai_provider_label?: string;
  ollama_installed?: boolean;
  ollama_connected?: boolean;
  ollama_base_url?: string;
  ollama_model?: string;
  ollama_model_downloaded?: boolean;
  available_models?: string[];
  transcription_engine?: string;
  external_billing_required?: boolean;
  external_llm_available: boolean;
  recommended_provider: string;
  active_provider_label: string;
  setup_required_message?: string | null;
  setup_instructions: string[];
  providers: Array<{
    id: string;
    name: string;
    available: boolean;
    configured: boolean;
    status_message: string;
  }>;
}

const STORAGE_ACTIVE_SUMMARY_KEY = "vs_active_summary_id";
const STORAGE_ACTIVE_JOB_KEY = "vs_active_job_id";
const STORAGE_ACTIVE_JOB_KIND_KEY = "vs_active_job_kind";

const SUMMARY_LANGUAGES = [
  "Auto",
  "English",
  "Telugu",
  "Kannada",
  "Hindi",
  "Spanish",
  "French",
  "German",
  "Portuguese",
  "Japanese",
];

const DURATION_PRESETS: Array<{ label: string; seconds: number; key: "60" | "180" | "300" | "600" }> = [
  { label: "1 min", seconds: 60, key: "60" },
  { label: "3 min", seconds: 180, key: "180" },
  { label: "5 min", seconds: 300, key: "300" },
  { label: "10 min", seconds: 600, key: "600" },
];

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("blob:")) {
    return url;
  }
  const backendBase = resolveBackendOrigin();
  return `${backendBase}${url.startsWith("/") ? "" : "/"}${url}`;
}

export function VideoSummarizerWorkspace() {
  const { toast } = useToast();

  // Top-level input tab: "upload" | "youtube" | "saved"
  const [inputTab, setInputTab] = useState<"upload" | "youtube" | "saved">("upload");

  // Source media state (populated by either Upload or YouTube Inspect or Saved Project)
  const [sourceType, setSourceType] = useState<"upload" | "youtube">("upload");
  const [mediaUrl, setMediaUrl] = useState<string>("");
  const [sourceUrl, setSourceUrl] = useState<string>("");
  const [youtubeVideoId, setYoutubeVideoId] = useState<string | null>(null);
  const [youtubeMeta, setYoutubeMeta] = useState<YouTubeInspectMeta | null>(null);
  const [youtubeInputUrl, setYoutubeInputUrl] = useState<string>("");
  const [isInspectingYouTube, setIsInspectingYouTube] = useState<boolean>(false);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);

  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [mediaType, setMediaType] = useState<"video" | "audio">("video");
  const [mediaDuration, setMediaDuration] = useState<number>(0);
  const [fileSize, setFileSize] = useState<number>(0);
  const [cachedTranscriptId, setCachedTranscriptId] = useState<string | null>(null);
  const [hasCachedTranscript, setHasCachedTranscript] = useState<boolean>(false);
  const [cachedSegmentsCount, setCachedSegmentsCount] = useState<number>(0);

  // Upload states + AbortController for responsive cancellation & crisp errors
  const [dragOver, setDragOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  // Written summary settings
  const [summaryMode, setSummaryMode] = useState<"short" | "detailed">("short");
  const [summaryLanguage, setSummaryLanguage] = useState<string>("Auto");
  const [sourceLanguage, setSourceLanguage] = useState<string>("auto");
  const [providerPref, setProviderPref] = useState<
    "ollama" | "auto" | "local_nlp" | "external_only" | "openai" | "huggingface"
  >("ollama");
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [isRefreshingProvider, setIsRefreshingProvider] = useState<boolean>(false);
  const [showProviderStatus, setShowProviderStatus] = useState<boolean>(false);

  // Summarized Video settings
  const [durationPreset, setDurationPreset] = useState<"60" | "180" | "300" | "600" | "custom">("60");
  const [customDurationSec, setCustomDurationSec] = useState<number>(45);
  const [burnSubtitles, setBurnSubtitles] = useState<boolean>(true);
  const [subtitleStyle, setSubtitleStyle] = useState<"clean" | "hormozi" | "minimal">("clean");
  const [transitionStyle, setTransitionStyle] = useState<"crossfade" | "none">("crossfade");
  const [aspectRatio, setAspectRatio] = useState<"original" | "16:9" | "9:16" | "1:1">("original");
  const [generateVideoFromAudio, setGenerateVideoFromAudio] = useState<boolean>(false);

  // Job processing / progress state
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [activeJobKind, setActiveJobKind] = useState<"full" | "video">("full");
  const [isProcessing, setIsProcessing] = useState(false);
  const [jobProgress, setJobProgress] = useState(0);
  const [jobStageMsg, setJobStageMsg] = useState("");
  const [jobElapsedSec, setJobElapsedSec] = useState(0);
  const [jobSegmentsCount, setJobSegmentsCount] = useState(0);
  const [jobReusedCache, setJobReusedCache] = useState(false);
  const [jobStages, setJobStages] = useState<Array<{ id: number; name: string; status: string }>>([]);
  const [jobModelStatus, setJobModelStatus] = useState<string>("idle");
  const [jobFailedStage, setJobFailedStage] = useState<string | null>(null);
  const [jobStreamingText, setJobStreamingText] = useState<string>("");
  const [jobChunkProgress, setJobChunkProgress] = useState<{ index: number; total: number }>({
    index: 0,
    total: 0,
  });
  const [jobTokenStats, setJobTokenStats] = useState<{
    tokens: number;
    tps: number;
    loadSec: number;
  }>({ tokens: 0, tps: 0, loadSec: 0 });
  const [jobError, setJobError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<{ message: string; instructions: string[] } | null>(null);

  // Results & saved projects state
  const [activeSummary, setActiveSummary] = useState<VideoSummaryData | null>(null);
  const [savedSummaries, setSavedSummaries] = useState<SavedSummaryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [resultTopTab, setResultTopTab] = useState<"text" | "video">("text");
  const [textSubTab, setTextSubTab] = useState<string>("overview");
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [copiedSection, setCopiedSection] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<"txt" | "pdf" | "mp4" | "mp3" | null>(null);

  // Editable segments inside SUMMARIZED VIDEO tab
  const [editableSegments, setEditableSegments] = useState<SummarizedSegmentItem[]>([]);
  const [newSegStart, setNewSegStart] = useState<string>("0");
  const [newSegEnd, setNewSegEnd] = useState<string>("10");
  const [newSegTitle, setNewSegTitle] = useState<string>("");

  // Player refs & time tracking
  const [currentPlayTime, setCurrentPlayTime] = useState<number>(0);
  const textOrigVideoRef = useRef<HTMLVideoElement | null>(null);
  const textOrigAudioRef = useRef<HTMLAudioElement | null>(null);
  const compareOrigVideoRef = useRef<HTMLVideoElement | null>(null);
  const compareOrigAudioRef = useRef<HTMLAudioElement | null>(null);
  const summarizedVideoRef = useRef<HTMLVideoElement | null>(null);
  const summarizedAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isPollingInFlightRef = useRef<boolean>(false);
  const generateClickLockRef = useRef<boolean>(false);

  const effectiveTargetDuration = useMemo(() => {
    if (durationPreset === "custom") {
      return Math.max(5, Math.min(3600, Number(customDurationSec) || 30));
    }
    return Number(durationPreset);
  }, [durationPreset, customDurationSec]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    isPollingInFlightRef.current = false;
  }, []);

  const applyLoadedSummary = useCallback((summary: VideoSummaryData) => {
    setActiveSummary(summary);
    setSourceType(summary.source_type === "youtube" ? "youtube" : "upload");
    setMediaUrl(summary.video_url);
    setSourceUrl(summary.source_url || "");
    setYoutubeVideoId(summary.youtube_video_id || null);
    setThumbnailUrl(summary.thumbnail_url || null);
    setTitleOverride(summary.source_type === "youtube" ? summary.title : null);
    setFileName(summary.file_name);
    setMediaType(summary.media_type === "audio" ? "audio" : "video");
    setMediaDuration(summary.duration_seconds || 0);
    setCachedTranscriptId(summary.transcript_id || null);
    setHasCachedTranscript(Boolean(summary.transcript_id));
    setCachedSegmentsCount(summary.transcript_segments?.length || 0);
    setSummaryMode(summary.summary_mode === "detailed" ? "detailed" : "short");
    if (summary.summary_language) {
      setSummaryLanguage(summary.summary_language);
    }

    // Sync Summarized Video controls from saved project settings
    const rs = summary.video_render_settings || {};
    const tgt = Number(rs.target_duration_seconds || summary.target_duration_seconds || 60);
    if ([60, 180, 300, 600].includes(tgt)) {
      setDurationPreset(String(tgt) as "60" | "180" | "300" | "600");
    } else {
      setDurationPreset("custom");
      setCustomDurationSec(tgt);
    }
    if (typeof rs.burn_subtitles === "boolean") setBurnSubtitles(rs.burn_subtitles);
    if (rs.subtitle_style) setSubtitleStyle(rs.subtitle_style);
    if (rs.transition) setTransitionStyle(rs.transition);
    if (rs.aspect_ratio) setAspectRatio(rs.aspect_ratio);
    if (typeof rs.generate_video_from_audio === "boolean") {
      setGenerateVideoFromAudio(rs.generate_video_from_audio);
    }

    setEditableSegments(
      (summary.selected_segments || []).map((seg, i) => ({
        ...seg,
        id: seg.id || `seg-${i + 1}`,
        included: seg.included !== false,
      }))
    );

    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_ACTIVE_SUMMARY_KEY, summary.id);
    }
  }, []);

  const refreshSavedSummaries = useCallback(async (): Promise<SavedSummaryItem[]> => {
    try {
      const res = await videoSummarizerApi.listSummaries(30);
      const list: SavedSummaryItem[] = res.data?.data || [];
      setSavedSummaries(list);
      return list;
    } catch {
      return [];
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  const loadSummaryDetail = useCallback(
    async (summaryId: string) => {
      try {
        const res = await videoSummarizerApi.getSummary(summaryId);
        const data: VideoSummaryData | undefined = res.data?.data;
        if (data) {
          applyLoadedSummary(data);
          setSetupError(null);
          setJobError(null);
          setJobFailedStage(null);
        }
      } catch (err: any) {
        toast({
          title: "Could not load summary",
          description: extractApiErrorMessage(err, "The saved project may have been deleted."),
          variant: "destructive",
        });
      }
    },
    [applyLoadedSummary, toast]
  );

  const startPollingJob = useCallback(
    (jobId: string, kind: "full" | "video" = "full") => {
      stopPolling();
      generateClickLockRef.current = true;
      setActiveJobId(jobId);
      setActiveJobKind(kind);
      setIsProcessing(true);
      setSetupError(null);
      setJobError(null);
      setJobFailedStage(null);
      if (typeof window !== "undefined") {
        localStorage.setItem(STORAGE_ACTIVE_JOB_KEY, jobId);
        localStorage.setItem(STORAGE_ACTIVE_JOB_KIND_KEY, kind);
      }

      const pollOnce = async () => {
        if (isPollingInFlightRef.current) return;
        isPollingInFlightRef.current = true;
        try {
          const res = await videoSummarizerApi.getJobStatus(jobId);
          const job = res.data?.data;
          if (!job) return;

          setJobProgress(job.progress ?? 0);
          setJobStageMsg(job.stage_message || "Processing...");
          setJobElapsedSec(job.elapsed_sec ?? 0);
          setJobSegmentsCount(job.segments_count ?? 0);
          setJobReusedCache(Boolean(job.reused_cached_transcript));
          setJobModelStatus(job.model_status || "idle");
          setJobStreamingText(job.streaming_text || "");
          setJobChunkProgress({
            index: Number(job.chunk_index || 0),
            total: Number(job.total_chunks || 0),
          });
          setJobTokenStats({
            tokens: Number(job.tokens_generated || 0),
            tps: Number(job.tokens_per_sec || 0),
            loadSec: Number(job.model_load_sec || 0),
          });
          if (job.transcript_id) {
            setCachedTranscriptId(job.transcript_id);
            setHasCachedTranscript(true);
          }
          if (job.failed_stage) {
            setJobFailedStage(job.failed_stage);
          }
          if (Array.isArray(job.stages)) {
            setJobStages(job.stages);
          }

          if (job.status === "completed") {
            stopPolling();
            generateClickLockRef.current = false;
            setIsProcessing(false);
            setActiveJobId(null);
            setJobModelStatus("idle");
            setJobStreamingText("");
            if (typeof window !== "undefined") {
              localStorage.removeItem(STORAGE_ACTIVE_JOB_KEY);
              localStorage.removeItem(STORAGE_ACTIVE_JOB_KIND_KEY);
            }
            if (job.summary) {
              applyLoadedSummary(job.summary);
              if (kind === "video") {
                setResultTopTab("video");
              } else {
                setTextSubTab(job.summary.summary_mode === "detailed" ? "detailed" : "overview");
              }
            }
            refreshSavedSummaries();
            toast({
              title:
                kind === "video"
                  ? "Summarized Media Updated"
                  : job.reused_cached_transcript
                    ? "Summary & Video Ready (Cached Transcript Reused)"
                    : "Text Summary & Summarized Video Ready",
              description: job.stage_message || "Your results are ready below.",
              variant: "success",
            });
          } else if (job.status === "setup_required") {
            stopPolling();
            generateClickLockRef.current = false;
            setIsProcessing(false);
            setActiveJobId(null);
            setJobModelStatus("error");
            setJobFailedStage(job.failed_stage || "Provider Readiness");
            if (typeof window !== "undefined") {
              localStorage.removeItem(STORAGE_ACTIVE_JOB_KEY);
              localStorage.removeItem(STORAGE_ACTIVE_JOB_KIND_KEY);
            }
            setSetupError({
              message: job.error || "No external AI text-generation provider is configured.",
              instructions: job.setup_instructions || [],
            });
          } else if (job.status === "failed" || job.status === "cancelled") {
            stopPolling();
            generateClickLockRef.current = false;
            setIsProcessing(false);
            setActiveJobId(null);
            setJobModelStatus(job.status === "failed" ? "error" : "idle");
            if (typeof window !== "undefined") {
              localStorage.removeItem(STORAGE_ACTIVE_JOB_KEY);
              localStorage.removeItem(STORAGE_ACTIVE_JOB_KIND_KEY);
            }
            const errMsg = job.error || job.stage_message || "Processing did not complete.";
            if (job.status === "failed") {
              setJobFailedStage(job.failed_stage || "Processing Pipeline");
              setJobError(errMsg);
            } else {
              setJobStreamingText("");
            }
            toast({
              title: job.status === "cancelled" ? "Processing Cancelled" : "Processing Failed",
              description: errMsg,
              variant: job.status === "cancelled" ? "default" : "destructive",
            });
          }
        } catch (err: any) {
          if (err?.response?.status === 404) {
            stopPolling();
            generateClickLockRef.current = false;
            setIsProcessing(false);
            setActiveJobId(null);
            setJobModelStatus("idle");
            if (typeof window !== "undefined") {
              localStorage.removeItem(STORAGE_ACTIVE_JOB_KEY);
              localStorage.removeItem(STORAGE_ACTIVE_JOB_KIND_KEY);
            }
          }
        } finally {
          isPollingInFlightRef.current = false;
        }
      };

      pollOnce();
      pollTimerRef.current = setInterval(pollOnce, 900);
    },
    [applyLoadedSummary, refreshSavedSummaries, stopPolling, toast]
  );

  const refreshProviderStatus = useCallback(async (showToast: boolean = false) => {
    setIsRefreshingProvider(true);
    try {
      const provRes = await videoSummarizerApi.getProviderStatus();
      const statusData = provRes.data?.data as ProviderStatus | undefined;
      if (statusData) {
        setProviderStatus(statusData);
        if (showToast) {
          const ready = Boolean(statusData.ollama_connected && statusData.ollama_model_downloaded);
          toast({
            title: ready ? "Ollama Local Connected" : "Ollama Setup Check",
            description: statusData.active_provider_label,
            variant: ready ? "success" : "default",
          });
        }
      }
    } catch {
      if (showToast) {
        toast({
          title: "Could not reach backend provider check",
          description: "Verify the FastAPI server is running on port 8000.",
          variant: "destructive",
        });
      }
    } finally {
      setIsRefreshingProvider(false);
    }
  }, [toast]);

  // Initial load: provider status, saved projects, and restore persisted project/job
  useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      const provPromise = videoSummarizerApi
        .getProviderStatus()
        .then((provRes) => {
          if (mounted && provRes.data?.data) {
            setProviderStatus(provRes.data.data);
          }
        })
        .catch(() => {
          // non-fatal
        });

      const [saved] = await Promise.all([refreshSavedSummaries(), provPromise]);
      if (!mounted) return;

      const storedJobId =
        typeof window !== "undefined" ? localStorage.getItem(STORAGE_ACTIVE_JOB_KEY) : null;
      const storedKind =
        typeof window !== "undefined" && localStorage.getItem(STORAGE_ACTIVE_JOB_KIND_KEY) === "video"
          ? "video"
          : "full";
      if (storedJobId) {
        startPollingJob(storedJobId, storedKind);
      }

      const storedSummaryId =
        typeof window !== "undefined" ? localStorage.getItem(STORAGE_ACTIVE_SUMMARY_KEY) : null;
      const targetId =
        (storedSummaryId && saved.some((s) => s.id === storedSummaryId) ? storedSummaryId : null) ||
        (saved.length > 0 ? saved[0].id : null);

      if (targetId) {
        await loadSummaryDetail(targetId);
      }
    };

    bootstrap();

    return () => {
      mounted = false;
      stopPolling();
      uploadAbortRef.current?.abort();
    };
  }, [loadSummaryDetail, refreshSavedSummaries, startPollingJob, stopPolling]);

  const handleFileUpload = async (file: File | undefined | null) => {
    if (!file) return;
    setUploadError(null);
    setYoutubeError(null);
    setJobError(null);
    setSetupError(null);
    setIsUploading(true);
    setUploadProgress(0);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await videoSummarizerApi.uploadMedia(
        formData,
        (pct) => setUploadProgress(pct),
        controller.signal
      );
      const data = res.data?.data;
      if (!data) {
        throw new Error("Server did not return uploaded file metadata.");
      }

      setSourceType("upload");
      setMediaUrl(data.file_url);
      setSourceUrl("");
      setYoutubeVideoId(null);
      setYoutubeMeta(null);
      setThumbnailUrl(data.thumbnail_url || null);
      setTitleOverride(null);
      setFileName(data.file_name);
      setMediaType(data.media_type === "audio" ? "audio" : "video");
      setMediaDuration(Number(data.duration || 0));
      setFileSize(Number(data.file_size || file.size));
      setHasCachedTranscript(Boolean(data.has_cached_transcript));
      setCachedTranscriptId(data.cached_transcript_id || null);
      setCachedSegmentsCount(Number(data.cached_segments_count || 0));
      setActiveSummary(null);
      if (typeof window !== "undefined") {
        localStorage.removeItem(STORAGE_ACTIVE_SUMMARY_KEY);
      }

      toast({
        title: "Media Uploaded",
        description: data.has_cached_transcript
          ? `${data.file_name} ready — cached Whisper transcript detected (${data.cached_segments_count} segments).`
          : `${data.file_name} (${formatDuration(Number(data.duration || 0))}) ready to summarize.`,
        variant: "success",
      });
    } catch (err: any) {
      const msg = extractApiErrorMessage(err, "Could not upload media file.");
      if (err?.code !== "ERR_CANCELED" && err?.name !== "CanceledError") {
        setUploadError(msg);
        toast({
          title: "Upload Failed",
          description: msg,
          variant: "destructive",
        });
      } else {
        toast({ title: "Upload Cancelled", description: "File upload was aborted." });
      }
    } finally {
      setIsUploading(false);
      uploadAbortRef.current = null;
    }
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleInspectYouTube = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = youtubeInputUrl.trim();
    if (!raw) {
      setYoutubeError("Please enter a valid YouTube link (youtube.com/watch?v=... or youtu.be/...).");
      return;
    }

    setYoutubeError(null);
    setUploadError(null);
    setJobError(null);
    setSetupError(null);
    setIsInspectingYouTube(true);

    try {
      const res = await videoSummarizerApi.inspectYouTube(raw);
      const meta: YouTubeInspectMeta | undefined = res.data?.data;
      if (!meta) {
        throw new Error("YouTube metadata response was empty.");
      }
      setYoutubeMeta(meta);
      setSourceType("youtube");
      setSourceUrl(meta.canonical_url);
      setMediaUrl(meta.cached_video_url || meta.canonical_url);
      setYoutubeVideoId(meta.video_id);
      setThumbnailUrl(meta.thumbnail_url || null);
      setTitleOverride(meta.title);
      setFileName(`${meta.title}.mp4`);
      setMediaType("video");
      setMediaDuration(Number(meta.duration || 0));
      setFileSize(0);
      setHasCachedTranscript(Boolean(meta.has_cached_transcript));
      setCachedTranscriptId(meta.cached_transcript_id || null);
      setCachedSegmentsCount(Number(meta.cached_segments_count || 0));
      setActiveSummary(null);
      if (typeof window !== "undefined") {
        localStorage.removeItem(STORAGE_ACTIVE_SUMMARY_KEY);
      }
      toast({
        title: "YouTube Video Loaded",
        description: `${meta.title} (${formatDuration(meta.duration)})`,
        variant: "success",
      });
    } catch (err: any) {
      const msg = extractApiErrorMessage(
        err,
        "Could not inspect YouTube video. Verify the link is a permitted public video."
      );
      setYoutubeMeta(null);
      setYoutubeError(msg);
      toast({
        title: "YouTube Video Unavailable",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setIsInspectingYouTube(false);
    }
  };

  const handleGenerateAll = async (opts?: {
    overrideMode?: "short" | "detailed";
    forceRetranscribe?: boolean;
  }) => {
    if (generateClickLockRef.current || isProcessing) {
      return;
    }
    if (!mediaUrl && !sourceUrl) {
      toast({
        title: "No video or URL ready",
        description: "Upload a media file or load a YouTube video first.",
        variant: "destructive",
      });
      return;
    }

    // Lock immediately before awaiting startJob to prevent duplicate requests on double-click
    generateClickLockRef.current = true;
    const chosenMode = opts?.overrideMode ?? summaryMode;
    setSummaryMode(chosenMode);
    setIsProcessing(true);
    setSetupError(null);
    setJobError(null);
    setJobFailedStage(null);
    setJobProgress(0);
    setJobElapsedSec(0);
    setJobModelStatus("checking");
    setJobStreamingText("");
    setJobChunkProgress({ index: 0, total: 0 });
    setJobTokenStats({ tokens: 0, tps: 0, loadSec: 0 });
    setJobStages([]);
    setJobStageMsg(
      !opts?.forceRetranscribe && cachedTranscriptId
        ? "Reusing saved transcript and preparing Ollama summary..."
        : sourceType === "youtube"
          ? "Starting YouTube download, transcription, summary & video condensation..."
          : "Starting Faster-Whisper transcription & Ollama summarization..."
    );
    setJobReusedCache(Boolean(!opts?.forceRetranscribe && cachedTranscriptId));

    try {
      const res = await videoSummarizerApi.startJob({
        source_type: sourceType,
        video_url: mediaUrl || sourceUrl,
        source_url: sourceType === "youtube" ? sourceUrl || youtubeMeta?.canonical_url : undefined,
        youtube_video_id: sourceType === "youtube" ? youtubeVideoId || youtubeMeta?.video_id : undefined,
        title_override: titleOverride || undefined,
        thumbnail_url: thumbnailUrl || undefined,
        file_name: fileName || undefined,
        media_type: mediaType,
        summary_mode: chosenMode,
        summary_language: summaryLanguage,
        source_language: sourceLanguage === "auto" ? undefined : sourceLanguage,
        provider_preference: providerPref,
        force_retranscribe: Boolean(opts?.forceRetranscribe),
        transcript_id: !opts?.forceRetranscribe ? cachedTranscriptId || undefined : undefined,
        generate_summarized_video: true,
        target_duration_seconds: effectiveTargetDuration,
        burn_subtitles: burnSubtitles,
        subtitle_style: subtitleStyle,
        transition: transitionStyle,
        aspect_ratio: aspectRatio,
        generate_video_from_audio: generateVideoFromAudio,
      });

      const jobId = res.data?.data?.job_id;
      if (!jobId) {
        throw new Error("Backend did not return a job ID.");
      }
      startPollingJob(jobId, "full");
    } catch (err: any) {
      generateClickLockRef.current = false;
      setIsProcessing(false);
      setJobModelStatus("error");
      setJobFailedStage("Job Initialization");
      const msg = extractApiErrorMessage(err, "Could not start summarization job.");
      setJobError(msg);
      toast({
        title: "Failed to Start Job",
        description: msg,
        variant: "destructive",
      });
    }
  };

  const handleRegenerateSummarizedVideo = async (autoSelectForDuration: boolean = false) => {
    if (!activeSummary || generateClickLockRef.current || isProcessing) return;
    generateClickLockRef.current = true;
    setIsProcessing(true);
    setJobError(null);
    setJobFailedStage(null);
    setJobProgress(0);
    setJobStreamingText("");
    setJobStageMsg(
      autoSelectForDuration
        ? "Auto-selecting segments for new target duration and rendering MP4..."
        : "Rendering updated summarized video from your selected segments..."
    );

    try {
      const res = await videoSummarizerApi.regenerateVideo(activeSummary.id, {
        selected_segments: autoSelectForDuration ? undefined : editableSegments,
        auto_select_for_duration: autoSelectForDuration,
        target_duration_seconds: effectiveTargetDuration,
        burn_subtitles: burnSubtitles,
        subtitle_style: subtitleStyle,
        transition: transitionStyle,
        aspect_ratio: aspectRatio,
        generate_video_from_audio: generateVideoFromAudio,
      });
      const jobId = res.data?.data?.job_id;
      if (!jobId) throw new Error("Backend did not return a regeneration job ID.");
      startPollingJob(jobId, "video");
    } catch (err: any) {
      generateClickLockRef.current = false;
      setIsProcessing(false);
      setJobFailedStage("Video Rendering");
      const msg = extractApiErrorMessage(err, "Failed to regenerate summarized video.");
      setJobError(msg);
      toast({
        title: "Regeneration Failed",
        description: msg,
        variant: "destructive",
      });
    }
  };

  const handleCancelJob = async () => {
    if (!activeJobId) {
      generateClickLockRef.current = false;
      setIsProcessing(false);
      return;
    }
    try {
      await videoSummarizerApi.cancelJob(activeJobId);
    } catch {
      // ignore if already finished
    } finally {
      stopPolling();
      generateClickLockRef.current = false;
      setIsProcessing(false);
      setActiveJobId(null);
      setJobModelStatus("idle");
      setJobStreamingText("");
      if (typeof window !== "undefined") {
        localStorage.removeItem(STORAGE_ACTIVE_JOB_KEY);
        localStorage.removeItem(STORAGE_ACTIVE_JOB_KIND_KEY);
      }
      toast({ title: "Cancelled", description: "Processing was cancelled." });
    }
  };

  const handleDeleteSavedSummary = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await videoSummarizerApi.deleteSummary(id);
      const updated = savedSummaries.filter((s) => s.id !== id);
      setSavedSummaries(updated);
      if (activeSummary?.id === id) {
        if (updated.length > 0) {
          await loadSummaryDetail(updated[0].id);
        } else {
          setActiveSummary(null);
          if (typeof window !== "undefined") {
            localStorage.removeItem(STORAGE_ACTIVE_SUMMARY_KEY);
          }
        }
      }
      toast({ title: "Deleted", description: "Saved project removed." });
    } catch (err: any) {
      toast({
        title: "Delete failed",
        description: extractApiErrorMessage(err),
        variant: "destructive",
      });
    }
  };

  const seekToTimestamp = (seconds: number) => {
    const target = Math.max(0, Number(seconds) || 0);
    setCurrentPlayTime(target);

    const targets =
      mediaType === "audio"
        ? [compareOrigAudioRef.current, textOrigAudioRef.current]
        : [compareOrigVideoRef.current, textOrigVideoRef.current];

    for (const el of targets) {
      if (el) {
        el.currentTime = target;
        el.play().catch(() => { });
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  };

  const handleCopy = async (key: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSection(key);
      setTimeout(() => setCopiedSection((prev) => (prev === key ? null : prev)), 2000);
      toast({ title: "Copied to clipboard", variant: "success" });
    } catch {
      toast({ title: "Clipboard unavailable", variant: "destructive" });
    }
  };

  const handleDownloadExport = async (format: "txt" | "pdf") => {
    if (!activeSummary) return;
    setIsExporting(format);
    try {
      const res = await videoSummarizerApi.exportSummary(activeSummary.id, format);
      const blob = new Blob([res.data], {
        type: format === "pdf" ? "application/pdf" : "text/plain;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeTitle = (activeSummary.title || "video_summary")
        .replace(/[^a-zA-Z0-9._-]+/g, "_")
        .slice(0, 60);
      a.href = url;
      a.download = `${safeTitle}_summary.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({
        title: `${format.toUpperCase()} Downloaded`,
        description: `Saved ${safeTitle}_summary.${format}`,
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "Export Failed",
        description: extractApiErrorMessage(err, `Could not download ${format.toUpperCase()} file.`),
        variant: "destructive",
      });
    } finally {
      setIsExporting(null);
    }
  };

  const handleDownloadBinaryMedia = async (relUrl: string, kind: "mp4" | "mp3") => {
    if (!activeSummary || !relUrl) return;
    setIsExporting(kind);
    try {
      const fullUrl = resolveMediaUrl(relUrl);
      const resp = await fetch(fullUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeTitle = (activeSummary.title || "summarized_media")
        .replace(/[^a-zA-Z0-9._-]+/g, "_")
        .slice(0, 55);
      a.href = objUrl;
      a.download = `${safeTitle}_summary.${kind}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objUrl);
      toast({
        title: `Summarized ${kind.toUpperCase()} Downloaded`,
        description: `${safeTitle}_summary.${kind}`,
        variant: "success",
      });
    } catch {
      window.open(resolveMediaUrl(relUrl), "_blank", "noopener,noreferrer");
    } finally {
      setIsExporting(null);
    }
  };

  // Segment editor handlers
  const toggleSegmentIncluded = (idx: number) => {
    setEditableSegments((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, included: !s.included } : s))
    );
  };

  const updateSegmentBounds = (idx: number, field: "start_time" | "end_time", val: string) => {
    const num = Math.max(0, Number(val) || 0);
    const maxBound = Math.max(1, activeSummary?.duration_seconds || mediaDuration || 3600);
    setEditableSegments((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s;
        let st = field === "start_time" ? Math.min(num, maxBound) : s.start_time;
        let et = field === "end_time" ? Math.min(num, maxBound) : s.end_time;
        if (field === "start_time" && st >= et) et = Math.min(maxBound, st + 1);
        if (field === "end_time" && et <= st) st = Math.max(0, et - 1);
        return {
          ...s,
          start_time: Number(st.toFixed(2)),
          end_time: Number(et.toFixed(2)),
          duration: Number(Math.max(0.2, et - st).toFixed(2)),
        };
      })
    );
  };

  const moveSegment = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    setEditableSegments((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeSegment = (idx: number) => {
    setEditableSegments((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddCustomSegment = () => {
    const maxBound = Math.max(1, activeSummary?.duration_seconds || mediaDuration || 3600);
    const st = Math.max(0, Math.min(maxBound - 0.5, Number(newSegStart) || 0));
    const et = Math.max(st + 0.5, Math.min(maxBound, Number(newSegEnd) || st + 5));
    const title = newSegTitle.trim() || `Custom Clip (${formatDuration(st)} - ${formatDuration(et)})`;

    setEditableSegments((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        start_time: Number(st.toFixed(2)),
        end_time: Number(et.toFixed(2)),
        duration: Number((et - st).toFixed(2)),
        title,
        topic: "Custom Segment",
        reason: "Manually added segment",
        excerpt: "",
        score: 100,
        included: true,
      },
    ]);
    setNewSegTitle("");
  };

  const editedSelectionStats = useMemo(() => {
    const included = editableSegments.filter((s) => s.included && s.end_time > s.start_time + 0.2);
    const totalSec = included.reduce((acc, s) => acc + Math.max(0, s.end_time - s.start_time), 0);
    return { count: included.length, total: editableSegments.length, totalSec };
  }, [editableSegments]);

  const filteredTranscriptSegments = useMemo(() => {
    const segs = activeSummary?.transcript_segments || [];
    if (!transcriptQuery.trim()) return segs;
    const q = transcriptQuery.trim().toLowerCase();
    return segs.filter((s) => (s.text || "").toLowerCase().includes(q));
  }, [activeSummary, transcriptQuery]);

  const buildFullCopyText = (): string => {
    if (!activeSummary) return "";
    const parts = [
      `TITLE: ${activeSummary.title}`,
      activeSummary.source_type === "youtube" && activeSummary.source_url
        ? `YOUTUBE: ${activeSummary.source_url}`
        : `SOURCE FILE: ${activeSummary.file_name}`,
      `DURATION: ${formatDuration(activeSummary.duration_seconds)} | LANGUAGE: ${activeSummary.detected_language}`,
      activeSummary.summarized_duration_seconds > 0
        ? `SUMMARIZED DURATION: ${formatDuration(activeSummary.summarized_duration_seconds)} (Time saved: ${formatDuration(activeSummary.time_saved_seconds)})`
        : "",
      "",
      "SHORT SUMMARY:",
      activeSummary.short_summary || "(None)",
      "",
      "DETAILED SUMMARY:",
      activeSummary.detailed_summary || "(None)",
      "",
      "KEY POINTS:",
      ...(activeSummary.key_points || []).map((k) => `- ${k}`),
      "",
      "CHAPTERS:",
      ...(activeSummary.chapters || []).map(
        (c, i) =>
          `${i + 1}. [${formatDuration(c.start_time)} - ${formatDuration(c.end_time)}] ${c.title}: ${c.summary}`
      ),
      "",
      "IMPORTANT MOMENTS:",
      ...(activeSummary.important_moments || []).map(
        (m) => `[${formatDuration(m.timestamp)}] ${m.title} (${m.reason}) ${m.quote ? `- "${m.quote}"` : ""}`
      ),
      "",
      "ACTION ITEMS & LESSONS:",
      ...(activeSummary.action_items && activeSummary.action_items.length > 0
        ? activeSummary.action_items.map((a) => `- ${a}`)
        : ["(None mentioned)"]),
      "",
      `TOPICS: ${(activeSummary.topics || []).join(", ")}`,
      `KEYWORDS: ${(activeSummary.keywords || []).join(", ")}`,
    ].filter(Boolean);
    return parts.join("\n");
  };

  const hasReadySource = Boolean(mediaUrl || sourceUrl);
  const canRenderVideoPlayerPreview = Boolean(
    mediaUrl && (mediaUrl.startsWith("/media/") || mediaUrl.startsWith("http://localhost") || mediaUrl.startsWith("http://127.0.0.1"))
  );

  return (
    <div className="space-y-6">
      {/* LOCAL AI ENGINE STATUS BAR (Collapsible toggle — hidden by default) */}
      <div className="space-y-3">
        <div className="flex items-center justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={showProviderStatus}
            aria-controls="ai-provider-status-panel"
            onClick={() => setShowProviderStatus((prev) => !prev)}
            className="h-8 gap-2 rounded-full text-xs"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                providerStatus?.ollama_connected ? "bg-success" : "bg-warning"
              }`}
              aria-hidden="true"
            />
            <Sparkles className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span>AI Engine Status</span>
            {showProviderStatus ? (
              <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            )}
          </Button>
        </div>

        {(showProviderStatus ||
          (providerStatus && (!providerStatus.ollama_connected || !providerStatus.ollama_model_downloaded))) && (
          <Card id="ai-provider-status-panel" className="border-border bg-card/80">
            <CardContent className="p-4">
              {showProviderStatus && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span>AI Provider:</span>
                      <Badge variant="outline" className="font-mono text-xs">
                        {providerStatus?.ai_provider_label || "Ollama Local"}
                      </Badge>
                    </div>
                    <span className="text-muted-foreground" aria-hidden="true">•</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">Model:</span>
                      <Badge variant="secondary" className="font-mono text-xs">
                        {providerStatus?.ollama_model || "qwen2.5:3b"}
                      </Badge>
                      {providerStatus && (
                        <Badge
                          variant={providerStatus.ollama_model_downloaded ? "success" : "secondary"}
                          className="text-xs"
                        >
                          {providerStatus.ollama_model_downloaded ? "Downloaded" : "Not Downloaded"}
                        </Badge>
                      )}
                    </div>
                    <span className="text-muted-foreground" aria-hidden="true">•</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">Ollama connection:</span>
                      <Badge
                        variant={providerStatus?.ollama_connected ? "success" : "destructive"}
                        className="text-xs"
                      >
                        {providerStatus?.ollama_connected ? "Connected" : "Disconnected"}
                      </Badge>
                    </div>
                    <span className="text-muted-foreground" aria-hidden="true">•</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">Transcription:</span>
                      <span className="font-medium text-foreground">
                        {providerStatus?.transcription_engine || "Faster-Whisper Local"}
                      </span>
                    </div>
                    <span className="text-muted-foreground" aria-hidden="true">•</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">External API billing:</span>
                      <Badge variant="success" className="text-xs">
                        {providerStatus?.external_billing_required ? "Optional" : "Not required"}
                      </Badge>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isRefreshingProvider}
                    onClick={() => refreshProviderStatus(true)}
                    className="h-8 text-xs"
                  >
                    {isRefreshingProvider ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Refresh Status
                  </Button>
                </div>
              )}

              {providerStatus && (!providerStatus.ollama_connected || !providerStatus.ollama_model_downloaded) && (
                <div className={`${showProviderStatus ? "mt-3" : ""} rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs`}>
                  <div className="flex items-start gap-2 font-semibold text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>Local Ollama Setup Needed for LLM Summarization</span>
                  </div>
              <p className="mt-1 text-muted-foreground">{providerStatus.setup_required_message}</p>
              {providerStatus.setup_instructions.length > 0 && (
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-muted-foreground">
                  {providerStatus.setup_instructions.map((ins, i) => (
                    <li key={i}>{ins}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </CardContent>
      </Card>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: 3 INPUT METHODS + GENERATION CONTROLS */}
        <div className="space-y-5 lg:col-span-5">
          {/* 3-TAB INPUT CARD */}
          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Film className="h-4 w-4 text-primary" />
                Choose Media Source
              </CardTitle>
              <CardDescription className="text-xs">
                Upload a video/audio file, paste a public YouTube link, or reopen a saved project
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Tabs
                value={inputTab}
                onValueChange={(v) => setInputTab(v as "upload" | "youtube" | "saved")}
                className="w-full"
              >
                <TabsList className="grid h-auto w-full grid-cols-3 bg-secondary/60 p-1">
                  <TabsTrigger value="upload" className="gap-1.5 py-2 text-xs">
                    <UploadCloud className="h-3.5 w-3.5" />
                    Upload
                  </TabsTrigger>
                  <TabsTrigger value="youtube" className="gap-1.5 py-2 text-xs">
                    <Youtube className="h-3.5 w-3.5" />
                    YouTube URL
                  </TabsTrigger>
                  <TabsTrigger value="saved" className="gap-1.5 py-2 text-xs">
                    <History className="h-3.5 w-3.5" />
                    Saved ({savedSummaries.length})
                  </TabsTrigger>
                </TabsList>

                {/* TAB A: UPLOAD FROM DEVICE */}
                <TabsContent value="upload" className="mt-4 space-y-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/mp4,video/quicktime,video/x-matroska,video/webm,.mp4,.mov,.mkv,.webm,.avi,audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleFileUpload(file);
                      e.target.value = "";
                    }}
                  />

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleFileUpload(file);
                    }}
                    onClick={() => !isUploading && !isProcessing && fileInputRef.current?.click()}
                    className={cn(
                      "cursor-pointer rounded-xl border-2 border-dashed p-5 text-center transition-all",
                      dragOver
                        ? "border-primary bg-primary/10"
                        : "border-border bg-secondary/20 hover:border-primary/50 hover:bg-secondary/40",
                      (isUploading || isProcessing) && "cursor-not-allowed opacity-70"
                    )}
                  >
                    {isUploading ? (
                      <div className="space-y-2.5 py-1">
                        <Loader2 className="mx-auto h-7 w-7 animate-spin text-primary" />
                        <p className="text-sm font-medium">Uploading media... {uploadProgress}%</p>
                        <Progress value={uploadProgress} className="h-2" />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCancelUpload();
                          }}
                        >
                          Cancel Upload
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <UploadCloud className="mx-auto h-7 w-7 text-primary" />
                        <p className="text-sm font-medium">
                          {sourceType === "upload" && mediaUrl
                            ? "Drop another file or click to replace"
                            : "Drag & drop video/audio here, or click to browse"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Video: MP4, MOV, MKV, WebM • Audio: MP3, WAV, M4A, OGG, AAC, FLAC
                        </p>
                      </div>
                    )}
                  </div>

                  {uploadError && (
                    <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-semibold">Upload Error</p>
                        <p className="mt-0.5">{uploadError}</p>
                      </div>
                    </div>
                  )}

                  {/* Active uploaded media badge/preview */}
                  {sourceType === "upload" && mediaUrl && (
                    <div className="space-y-2.5 rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {mediaType === "audio" ? (
                            <FileAudio className="h-4 w-4 shrink-0 text-primary" />
                          ) : (
                            <FileVideo className="h-4 w-4 shrink-0 text-primary" />
                          )}
                          <span className="truncate text-xs font-semibold" title={fileName}>
                            {fileName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className="text-[11px]">
                            <Clock className="mr-1 h-3 w-3" />
                            {formatDuration(mediaDuration)}
                          </Badge>
                          {fileSize > 0 && (
                            <Badge variant="secondary" className="text-[11px]">
                              {formatBytes(fileSize)}
                            </Badge>
                          )}
                        </div>
                      </div>

                      {mediaType === "audio" ? (
                        <audio
                          controls
                          preload="metadata"
                          src={resolveMediaUrl(mediaUrl)}
                          className="w-full"
                        />
                      ) : canRenderVideoPlayerPreview ? (
                        <video
                          controls
                          playsInline
                          preload="metadata"
                          src={resolveMediaUrl(mediaUrl)}
                          className="aspect-video w-full rounded-lg border border-border bg-black object-contain"
                        />
                      ) : null}
                    </div>
                  )}
                </TabsContent>

                {/* TAB B: YOUTUBE URL */}
                <TabsContent value="youtube" className="mt-4 space-y-3">
                  <form onSubmit={handleInspectYouTube} className="space-y-2.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Public YouTube Video Link (youtube.com or youtu.be)
                    </label>
                    <div className="flex gap-2">
                      <Input
                        type="url"
                        placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                        value={youtubeInputUrl}
                        onChange={(e) => setYoutubeInputUrl(e.target.value)}
                        disabled={isInspectingYouTube || isProcessing}
                        className="h-9 text-xs"
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={isInspectingYouTube || isProcessing || !youtubeInputUrl.trim()}
                      >
                        {isInspectingYouTube ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Search className="h-3.5 w-3.5" />
                        )}
                        Inspect
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Validates video availability via yt-dlp without bypassing private, DRM, or sign-in restrictions.
                    </p>
                  </form>

                  {youtubeError && (
                    <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-semibold">YouTube Video Unavailable</p>
                        <p className="mt-0.5">{youtubeError}</p>
                      </div>
                    </div>
                  )}

                  {(youtubeMeta || (sourceType === "youtube" && youtubeVideoId)) && (
                    <div className="space-y-2.5 rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="flex gap-3">
                        {(youtubeMeta?.thumbnail_url || thumbnailUrl) && (
                          <img
                            src={youtubeMeta?.thumbnail_url || thumbnailUrl || ""}
                            alt={youtubeMeta?.title || titleOverride || "YouTube thumbnail"}
                            className="h-16 w-28 shrink-0 rounded-md border border-border object-cover"
                          />
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="line-clamp-2 text-xs font-semibold">
                            {youtubeMeta?.title || titleOverride || fileName}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            {youtubeMeta?.channel && <span>{youtubeMeta.channel}</span>}
                            <span>•</span>
                            <Badge variant="outline" className="text-[10px]">
                              <Clock className="mr-1 h-2.5 w-2.5" />
                              {formatDuration(youtubeMeta?.duration ?? mediaDuration)}
                            </Badge>
                            {youtubeMeta?.has_cached_download && (
                              <Badge variant="success" className="text-[10px]">
                                MP4 Cached Locally
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                      {youtubeMeta?.description_preview && (
                        <p className="line-clamp-2 text-[11px] text-muted-foreground">
                          {youtubeMeta.description_preview}
                        </p>
                      )}
                    </div>
                  )}
                </TabsContent>

                {/* TAB C: PREVIOUSLY SAVED PROJECTS */}
                <TabsContent value="saved" className="mt-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Click any project to reopen its summary &amp; summarized video</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => refreshSavedSummaries()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  {isLoadingHistory ? (
                    <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading saved projects...
                    </div>
                  ) : savedSummaries.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No saved projects yet. Upload media or paste a YouTube link to start.
                    </p>
                  ) : (
                    <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                      {savedSummaries.map((item) => {
                        const selected = activeSummary?.id === item.id;
                        const isYt = item.source_type === "youtube";
                        return (
                          <div
                            key={item.id}
                            onClick={() => loadSummaryDetail(item.id)}
                            className={cn(
                              "group flex cursor-pointer items-start justify-between gap-2.5 rounded-lg border p-2.5 text-left transition-all",
                              selected
                                ? "border-primary bg-primary/10"
                                : "border-border bg-secondary/20 hover:bg-secondary/50"
                            )}
                          >
                            {item.thumbnail_url ? (
                              <img
                                src={resolveMediaUrl(item.thumbnail_url)}
                                alt={item.title}
                                className="h-12 w-20 shrink-0 rounded border border-border object-cover"
                              />
                            ) : (
                              <div className="flex h-12 w-14 shrink-0 items-center justify-center rounded border border-border bg-background/60 text-primary">
                                {item.media_type === "audio" ? (
                                  <FileAudio className="h-5 w-5" />
                                ) : (
                                  <FileVideo className="h-5 w-5" />
                                )}
                              </div>
                            )}

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-1.5">
                                {isYt && (
                                  <Badge variant="destructive" className="px-1.5 py-0 text-[9px]">
                                    YT
                                  </Badge>
                                )}
                                <span className="truncate text-xs font-semibold">{item.title}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                <span>Orig {formatDuration(item.duration_seconds)}</span>
                                {item.summarized_duration_seconds && item.summarized_duration_seconds > 0 ? (
                                  <>
                                    <span>→</span>
                                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                      {formatDuration(item.summarized_duration_seconds)}
                                    </span>
                                  </>
                                ) : null}
                                <span>•</span>
                                <span className="uppercase">{item.detected_language}</span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => handleDeleteSavedSummary(item.id, e)}
                              className="rounded p-1 text-muted-foreground opacity-60 transition hover:bg-destructive/15 hover:text-destructive group-hover:opacity-100"
                              title="Delete saved project"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          {/* GENERATION CONTROLS CARD: WRITTEN SUMMARY + SUMMARIZED VIDEO */}
          <Card className="border-border">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-primary" />
                Output Settings
              </CardTitle>
              <CardDescription className="text-xs">
                Generates BOTH the written summary and shorter summarized media in one run
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Written Summary Length */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Written Summary Mode</label>
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-secondary/40 p-1">
                  <button
                    type="button"
                    onClick={() => setSummaryMode("short")}
                    disabled={isProcessing}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                      summaryMode === "short"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Short (5-8 sentences)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSummaryMode("detailed")}
                    disabled={isProcessing}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                      summaryMode === "detailed"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Detailed Breakdown
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">Summary Language</label>
                  <Select value={summaryLanguage} onValueChange={setSummaryLanguage} disabled={isProcessing}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Auto" />
                    </SelectTrigger>
                    <SelectContent>
                      {SUMMARY_LANGUAGES.map((lang) => (
                        <SelectItem key={lang} value={lang}>
                          {lang === "Auto" ? "Auto (Match Transcript)" : lang}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">Spoken Audio Language</label>
                  <Select value={sourceLanguage} onValueChange={setSourceLanguage} disabled={isProcessing}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Auto-Detect" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">Auto-Detect (Whisper)</SelectItem>
                      <SelectItem value="en">English (en)</SelectItem>
                      <SelectItem value="te">Telugu (te)</SelectItem>
                      <SelectItem value="kn">Kannada (kn)</SelectItem>
                      <SelectItem value="hi">Hindi (hi)</SelectItem>
                      <SelectItem value="es">Spanish (es)</SelectItem>
                      <SelectItem value="fr">French (fr)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Target Duration Presets for Summarized Video */}
              <div className="space-y-2 rounded-xl border border-border bg-secondary/20 p-3">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs font-semibold">
                    <Scissors className="h-3.5 w-3.5 text-primary" />
                    Target Summarized Video Length
                  </label>
                  <Badge variant="outline" className="text-[10px]">
                    {effectiveTargetDuration}s goal
                  </Badge>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {DURATION_PRESETS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setDurationPreset(p.key)}
                      className={cn(
                        "rounded-md border px-2 py-1.5 text-[11px] font-semibold transition",
                        durationPreset === p.key
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => setDurationPreset("custom")}
                    className={cn(
                      "rounded-md border px-2 py-1.5 text-[11px] font-semibold transition",
                      durationPreset === "custom"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Custom
                  </button>
                </div>

                {durationPreset === "custom" && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-xs text-muted-foreground">Custom seconds:</span>
                    <Input
                      type="number"
                      min={5}
                      max={3600}
                      value={customDurationSec}
                      onChange={(e) => setCustomDurationSec(Number(e.target.value))}
                      className="h-8 w-24 text-xs"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground">Aspect Ratio</label>
                    <Select
                      value={aspectRatio}
                      onValueChange={(v) => setAspectRatio(v as any)}
                      disabled={isProcessing}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="original">Original Ratio</SelectItem>
                        <SelectItem value="16:9">16:9 Landscape</SelectItem>
                        <SelectItem value="9:16">9:16 Vertical</SelectItem>
                        <SelectItem value="1:1">1:1 Square</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground">Transitions</label>
                    <Select
                      value={transitionStyle}
                      onValueChange={(v) => setTransitionStyle(v as any)}
                      disabled={isProcessing}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="crossfade">Smooth Crossfade</SelectItem>
                        <SelectItem value="none">Direct Cuts</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-medium">Burn Synchronized Subtitles</span>
                  <Switch
                    checked={burnSubtitles}
                    onCheckedChange={setBurnSubtitles}
                    disabled={isProcessing}
                  />
                </div>

                {burnSubtitles && (
                  <Select
                    value={subtitleStyle}
                    onValueChange={(v) => setSubtitleStyle(v as any)}
                    disabled={isProcessing}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Subtitle Style" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="clean">Clean Boxed Subtitles</SelectItem>
                      <SelectItem value="hormozi">Bold Highlight Subtitles</SelectItem>
                      <SelectItem value="minimal">Minimal Subtle Subtitles</SelectItem>
                    </SelectContent>
                  </Select>
                )}

                {mediaType === "audio" && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 p-2 pt-2">
                    <div>
                      <p className="text-xs font-medium">Create captioned visual MP4 from audio</p>
                      <p className="text-[10px] text-muted-foreground">
                        Adds a waveform canvas + burned subtitles alongside the summarized MP3
                      </p>
                    </div>
                    <Switch
                      checked={generateVideoFromAudio}
                      onCheckedChange={setGenerateVideoFromAudio}
                      disabled={isProcessing}
                    />
                  </div>
                )}
              </div>

              {/* AI Summarizer Engine Selection */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">AI Text Summarization Engine</label>
                <Select
                  value={providerPref}
                  onValueChange={(v) => setProviderPref(v as any)}
                  disabled={isProcessing}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ollama">
                      Ollama Local LLM ({providerStatus?.ollama_model || "qwen2.5:3b"}) —{" "}
                      {providerStatus?.ollama_connected && providerStatus?.ollama_model_downloaded
                        ? "Connected"
                        : "Setup Required"}
                    </SelectItem>
                    <SelectItem value="local_nlp">
                      Fallback Local NLP (TextRank, Offline — Not LLM)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Primary Generation CTA */}
              <div className="flex flex-wrap gap-2 pt-1">
                {!isProcessing ? (
                  <>
                    <Button
                      type="button"
                      className="flex-1"
                      disabled={!hasReadySource || isUploading || isInspectingYouTube}
                      onClick={() => handleGenerateAll()}
                    >
                      <Sparkles className="h-4 w-4" />
                      {activeSummary ? "Regenerate Text & Video" : "Generate Summary & Video"}
                    </Button>
                    {activeSummary && (
                      <Button
                        type="button"
                        variant="outline"
                        size="default"
                        disabled={!hasReadySource || isUploading}
                        onClick={() => handleGenerateAll({ forceRetranscribe: true })}
                        title="Re-run local Whisper transcription instead of using cached transcript"
                      >
                        <RefreshCw className="h-4 w-4" />
                        Re-transcribe
                      </Button>
                    )}
                  </>
                ) : (
                  <Button type="button" variant="destructive" className="w-full" onClick={handleCancelJob}>
                    <XCircle className="h-4 w-4" />
                    Cancel Processing
                  </Button>
                )}
              </div>

              {/* Live Job Progress Tracker */}
              {isProcessing && (
                <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="flex items-center gap-1.5 text-primary">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {activeJobKind === "video" ? "Rendering Summarized Media" : "Generating Text & Video Summary"}
                    </span>
                    <span>{jobProgress}%</span>
                  </div>
                  <Progress value={jobProgress} className="h-2" />
                  <p className="text-xs text-muted-foreground">{jobStageMsg}</p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>Elapsed: {jobElapsedSec.toFixed(1)}s</span>
                    <span>•</span>
                    <span>Segments: {jobSegmentsCount}</span>
                    {jobChunkProgress.total > 0 && (
                      <>
                        <span>•</span>
                        <span>
                          Chunk: {Math.max(1, jobChunkProgress.index)}/{jobChunkProgress.total}
                        </span>
                      </>
                    )}
                    {jobTokenStats.tokens > 0 && (
                      <>
                        <span>•</span>
                        <span>
                          {jobTokenStats.tokens} tokens
                          {jobTokenStats.tps > 0 ? ` (${jobTokenStats.tps.toFixed(1)} tok/s)` : ""}
                        </span>
                      </>
                    )}
                    {jobModelStatus && jobModelStatus !== "idle" && (
                      <Badge
                        variant={
                          jobModelStatus === "generating" ||
                          jobModelStatus === "ready" ||
                          jobModelStatus === "cached"
                            ? "success"
                            : "secondary"
                        }
                        className="text-[10px]"
                      >
                        {jobModelStatus === "loading_model"
                          ? "Loading Ollama Model..."
                          : jobModelStatus === "evaluating_prompt"
                            ? "Ollama Evaluating Prompt..."
                            : jobModelStatus === "generating"
                              ? "Streaming Ollama Tokens"
                              : jobModelStatus === "ready"
                                ? `Ollama Ready${jobTokenStats.loadSec > 0 ? ` (${jobTokenStats.loadSec.toFixed(1)}s load)` : ""}`
                                : jobModelStatus === "waiting_lock"
                                  ? "Queued for Local Ollama"
                                  : jobModelStatus === "cached"
                                    ? "Cached Analysis Reused"
                                    : jobModelStatus === "transcribing"
                                      ? "Faster-Whisper Active"
                                      : jobModelStatus === "rendering"
                                        ? "FFmpeg Rendering"
                                        : jobModelStatus === "checking"
                                          ? "Checking Runtime"
                                          : jobModelStatus}
                      </Badge>
                    )}
                    {jobReusedCache && (
                      <Badge variant="success" className="text-[10px]">
                        Cached Transcript Reused
                      </Badge>
                    )}
                  </div>
                  {jobStreamingText && (
                    <div className="space-y-1 rounded-lg border border-border/80 bg-background/80 p-2.5">
                      <div className="flex items-center justify-between text-[10px] font-medium text-muted-foreground">
                        <span>Live AI Output Stream</span>
                        <span>
                          {jobChunkProgress.total > 1 && jobChunkProgress.index > 0
                            ? `Chunk ${jobChunkProgress.index}/${jobChunkProgress.total}`
                            : "Generating"}
                        </span>
                      </div>
                      <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words font-sans text-[11px] leading-relaxed text-foreground/90">
                        {jobStreamingText}
                      </pre>
                    </div>
                  )}
                  {jobStages.length > 0 && (
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {jobStages.map((st) => (
                        <div
                          key={st.id}
                          className={cn(
                            "flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]",
                            st.status === "completed"
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                              : st.status === "in_progress"
                                ? "border-primary/40 bg-primary/10 text-primary"
                                : st.status === "failed"
                                  ? "border-destructive/40 bg-destructive/10 text-destructive"
                                  : "border-border bg-background/40 text-muted-foreground"
                          )}
                        >
                          {st.status === "completed" ? (
                            <Check className="h-3 w-3 shrink-0" />
                          ) : st.status === "in_progress" ? (
                            <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                          ) : st.status === "failed" ? (
                            <XCircle className="h-3 w-3 shrink-0" />
                          ) : (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/40" />
                          )}
                          <span className="truncate">{st.name}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {jobError && (
                <div className="space-y-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        Processing Notice{jobFailedStage ? ` — Failed Stage: ${jobFailedStage}` : ""}
                      </p>
                      <p className="mt-0.5 break-words">{jobError}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pl-6">
                    {(cachedTranscriptId || hasCachedTranscript) && activeJobKind === "full" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isProcessing || !hasReadySource}
                        onClick={() => handleGenerateAll({ forceRetranscribe: false })}
                      >
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                        Retry Summary Only (Keep Saved Transcript)
                      </Button>
                    )}
                    {activeJobKind === "video" && activeSummary ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isProcessing}
                        onClick={() => handleRegenerateSummarizedVideo(false)}
                      >
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                        Retry Video Render
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isProcessing || !hasReadySource}
                        onClick={() => handleGenerateAll({ forceRetranscribe: true })}
                      >
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                        Retry Full Pipeline
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {setupError && (
                <div className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
                  <div className="flex items-start gap-2 font-semibold text-amber-600 dark:text-amber-400">
                    <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>Ollama Local LLM Setup Required</span>
                  </div>
                  <p className="text-muted-foreground">{setupError.message}</p>
                  {setupError.instructions.length > 0 && (
                    <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                      {setupError.instructions.map((ins, i) => (
                        <li key={i}>{ins}</li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isRefreshingProvider}
                      onClick={() => refreshProviderStatus(true)}
                    >
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                      Re-check Ollama
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setProviderPref("local_nlp");
                        setSetupError(null);
                      }}
                    >
                      Use Fallback Local NLP (No LLM)
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* RIGHT COLUMN: SEPARATED TOP-LEVEL OUTPUT TABS (TEXT SUMMARY vs SUMMARIZED VIDEO) */}
        <div className="space-y-5 lg:col-span-7">
          {!activeSummary ? (
            <Card className="flex min-h-[560px] flex-col items-center justify-center border-border p-8 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <BookOpen className="h-7 w-7" />
              </div>
              <h2 className="font-display text-xl font-semibold">Written AI Summary + Summarized Video</h2>
              <p className="mt-2 max-w-lg text-sm text-muted-foreground">
                Upload a video/audio file or paste a public YouTube link on the left, choose your target summary
                video duration, and click{" "}
                <span className="font-semibold text-foreground">Generate Summary &amp; Video</span>. You will get two
                complete outputs: a grounded <span className="font-semibold text-foreground">TEXT SUMMARY</span>{" "}
                (chapters, key points, moments, TXT/PDF) and a shorter condensed{" "}
                <span className="font-semibold text-foreground">SUMMARIZED VIDEO</span> (editable segments + MP4 download).
              </p>
              {providerStatus && (!providerStatus.ollama_connected || !providerStatus.ollama_model_downloaded) && (
                <div className="mt-6 max-w-lg rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-left text-xs text-muted-foreground">
                  <p className="mb-1.5 font-semibold text-foreground">Ollama Local Status</p>
                  <p>{providerStatus.setup_required_message}</p>
                </div>
              )}
            </Card>
          ) : (
            <Card className="border-border">
              {/* GLOBAL PROJECT HEADER */}
              <CardHeader className="border-b border-border pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {activeSummary.source_type === "youtube" ? (
                        <Badge variant="destructive" className="gap-1">
                          <Youtube className="h-3 w-3" /> YouTube
                        </Badge>
                      ) : (
                        <Badge variant="outline">
                          {activeSummary.media_type === "audio" ? "Audio Upload" : "Video Upload"}
                        </Badge>
                      )}
                      <CardTitle className="text-xl">{activeSummary.title}</CardTitle>
                      <Badge variant="outline" className="uppercase">
                        {activeSummary.detected_language}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{activeSummary.file_name}</span>
                      <span>•</span>
                      <span>Original: {formatDuration(activeSummary.duration_seconds)}</span>
                      {activeSummary.summarized_duration_seconds > 0 && (
                        <>
                          <span>•</span>
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            Summarized: {formatDuration(activeSummary.summarized_duration_seconds)} (Saved{" "}
                            {formatDuration(activeSummary.time_saved_seconds)})
                          </span>
                        </>
                      )}
                      <span>•</span>
                      <Badge
                        variant={
                          (activeSummary.provider_used || "").toLowerCase().includes("ollama")
                            ? "success"
                            : "secondary"
                        }
                        className="text-[10px]"
                      >
                        {(activeSummary.provider_used || "").toLowerCase().includes("ollama")
                          ? `Local LLM: ${activeSummary.provider_used}`
                          : `Fallback NLP: ${activeSummary.provider_used}`}
                      </Badge>
                      {activeSummary.source_type === "youtube" && activeSummary.source_url && (
                        <a
                          href={activeSummary.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          Open Original <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Global Copy / TXT / PDF actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleCopy("all", buildFullCopyText())}
                    >
                      {copiedSection === "all" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      Copy All
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isExporting !== null}
                      onClick={() => handleDownloadExport("txt")}
                    >
                      {isExporting === "txt" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      TXT
                    </Button>
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      disabled={isExporting !== null}
                      onClick={() => handleDownloadExport("pdf")}
                    >
                      {isExporting === "pdf" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                      PDF
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="pt-5">
                {/* TOP-LEVEL SEPARATION: TEXT SUMMARY vs SUMMARIZED VIDEO */}
                <Tabs
                  value={resultTopTab}
                  onValueChange={(v) => setResultTopTab(v as "text" | "video")}
                  className="w-full"
                >
                  <TabsList className="mb-5 grid h-auto w-full grid-cols-2 gap-1.5 rounded-xl border border-border bg-secondary/70 p-1.5">
                    <TabsTrigger
                      value="text"
                      className="gap-2 rounded-lg py-2.5 text-sm font-semibold data-[state=active]:bg-card data-[state=active]:shadow-sm"
                    >
                      <FileText className="h-4 w-4 text-primary" />
                      TEXT SUMMARY
                    </TabsTrigger>
                    <TabsTrigger
                      value="video"
                      className="gap-2 rounded-lg py-2.5 text-sm font-semibold data-[state=active]:bg-card data-[state=active]:shadow-sm"
                    >
                      <Film className="h-4 w-4 text-primary" />
                      {activeSummary.media_type === "audio" ? "SUMMARIZED AUDIO & VIDEO" : "SUMMARIZED VIDEO"}
                      {activeSummary.summarized_duration_seconds > 0 && (
                        <Badge variant="success" className="ml-1 text-[10px]">
                          {formatDuration(activeSummary.summarized_duration_seconds)}
                        </Badge>
                      )}
                    </TabsTrigger>
                  </TabsList>

                  {/* ======================================================== */}
                  {/* TAB 1: WRITTEN TEXT SUMMARY                             */}
                  {/* ======================================================== */}
                  <TabsContent value="text" className="space-y-4">
                    {/* Compact interactive playback bar inside TEXT SUMMARY so clicking chapter/moment timestamps works right here */}
                    <div className="rounded-xl border border-border bg-secondary/20 p-3">
                      <div className="mb-2 flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-semibold">
                          <Play className="h-3.5 w-3.5 text-primary" />
                          Interactive Timestamp Player
                        </span>
                        <span className="text-muted-foreground">
                          Position: {formatDuration(currentPlayTime)} / {formatDuration(activeSummary.duration_seconds)}
                        </span>
                      </div>
                      {activeSummary.media_type === "audio" ? (
                        <audio
                          key={activeSummary.video_url}
                          ref={textOrigAudioRef}
                          controls
                          preload="metadata"
                          src={resolveMediaUrl(activeSummary.video_url)}
                          className="w-full"
                          onTimeUpdate={(e) => setCurrentPlayTime(e.currentTarget.currentTime)}
                        />
                      ) : (
                        <video
                          key={activeSummary.video_url}
                          ref={textOrigVideoRef}
                          controls
                          playsInline
                          preload="metadata"
                          src={resolveMediaUrl(activeSummary.video_url)}
                          className="aspect-video max-h-56 w-full rounded-lg border border-border bg-black object-contain"
                          onTimeUpdate={(e) => setCurrentPlayTime(e.currentTarget.currentTime)}
                        />
                      )}
                    </div>

                    <Tabs value={textSubTab} onValueChange={setTextSubTab} className="w-full">
                      <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 bg-secondary/60 p-1">
                        <TabsTrigger value="overview" className="px-3 py-1.5 text-xs">
                          Overview
                        </TabsTrigger>
                        <TabsTrigger value="detailed" className="px-3 py-1.5 text-xs">
                          Detailed Summary
                        </TabsTrigger>
                        <TabsTrigger value="keypoints" className="px-3 py-1.5 text-xs">
                          Key Points ({activeSummary.key_points?.length || 0})
                        </TabsTrigger>
                        <TabsTrigger value="chapters" className="px-3 py-1.5 text-xs">
                          Chapters ({activeSummary.chapters?.length || 0})
                        </TabsTrigger>
                        <TabsTrigger value="moments" className="px-3 py-1.5 text-xs">
                          Important Moments ({activeSummary.important_moments?.length || 0})
                        </TabsTrigger>
                        <TabsTrigger value="actions" className="px-3 py-1.5 text-xs">
                          Action Items ({activeSummary.action_items?.length || 0})
                        </TabsTrigger>
                        <TabsTrigger value="transcript" className="px-3 py-1.5 text-xs">
                          Transcript ({activeSummary.transcript_segments?.length || 0})
                        </TabsTrigger>
                      </TabsList>

                      {/* 1. OVERVIEW */}
                      <TabsContent value="overview" className="mt-4 space-y-4">
                        <div className="rounded-xl border border-border bg-secondary/20 p-4">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-2 text-sm font-semibold">
                              <FileText className="h-4 w-4 text-primary" />
                              Short Summary
                            </h3>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!activeSummary.short_summary}
                              onClick={() => handleCopy("short", activeSummary.short_summary)}
                            >
                              {copiedSection === "short" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              Copy
                            </Button>
                          </div>
                          {activeSummary.short_summary ? (
                            <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
                              {activeSummary.short_summary}
                            </p>
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              No short summary available because no clear spoken dialogue was detected.
                            </p>
                          )}
                        </div>

                        <div className="rounded-xl border border-border bg-secondary/20 p-4">
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-2 text-sm font-semibold">
                              <Tag className="h-4 w-4 text-primary" />
                              Topics &amp; Keywords
                            </h3>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!activeSummary.topics?.length && !activeSummary.keywords?.length}
                              onClick={() =>
                                handleCopy(
                                  "topics",
                                  `Topics: ${(activeSummary.topics || []).join(", ")}\nKeywords: ${(activeSummary.keywords || []).join(", ")}`
                                )
                              }
                            >
                              {copiedSection === "topics" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              Copy
                            </Button>
                          </div>
                          <div className="space-y-3">
                            <div>
                              <p className="mb-1.5 text-xs font-medium text-muted-foreground">Main Topics</p>
                              {activeSummary.topics?.length ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {activeSummary.topics.map((t, i) => (
                                    <Badge key={i} variant="default" className="text-xs">
                                      {t}
                                    </Badge>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-muted-foreground">None detected.</p>
                              )}
                            </div>
                            <div>
                              <p className="mb-1.5 text-xs font-medium text-muted-foreground">Keywords</p>
                              {activeSummary.keywords?.length ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {activeSummary.keywords.map((kw, i) => (
                                    <Badge key={i} variant="outline" className="text-xs">
                                      #{kw}
                                    </Badge>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-muted-foreground">None detected.</p>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <button
                            type="button"
                            onClick={() => setTextSubTab("keypoints")}
                            className="rounded-xl border border-border bg-secondary/20 p-3 text-left transition hover:bg-secondary/50"
                          >
                            <p className="text-xs text-muted-foreground">Key Points</p>
                            <p className="mt-1 text-lg font-bold">{activeSummary.key_points?.length || 0}</p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setTextSubTab("chapters")}
                            className="rounded-xl border border-border bg-secondary/20 p-3 text-left transition hover:bg-secondary/50"
                          >
                            <p className="text-xs text-muted-foreground">Chapters</p>
                            <p className="mt-1 text-lg font-bold">{activeSummary.chapters?.length || 0}</p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setTextSubTab("moments")}
                            className="rounded-xl border border-border bg-secondary/20 p-3 text-left transition hover:bg-secondary/50"
                          >
                            <p className="text-xs text-muted-foreground">Moments</p>
                            <p className="mt-1 text-lg font-bold">{activeSummary.important_moments?.length || 0}</p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setResultTopTab("video")}
                            className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-left transition hover:bg-primary/20"
                          >
                            <p className="text-xs font-medium text-primary">View Video Summary</p>
                            <p className="mt-1 text-lg font-bold text-primary">
                              {activeSummary.summarized_duration_seconds > 0
                                ? formatDuration(activeSummary.summarized_duration_seconds)
                                : "Open"}
                            </p>
                          </button>
                        </div>
                      </TabsContent>

                      {/* 2. DETAILED SUMMARY */}
                      <TabsContent value="detailed" className="mt-4">
                        <div className="rounded-xl border border-border bg-secondary/20 p-4">
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-2 text-sm font-semibold">
                              <BookOpen className="h-4 w-4 text-primary" />
                              Detailed Summary
                            </h3>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!activeSummary.detailed_summary}
                              onClick={() => handleCopy("detailed", activeSummary.detailed_summary)}
                            >
                              {copiedSection === "detailed" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              Copy
                            </Button>
                          </div>
                          {activeSummary.detailed_summary ? (
                            <div className="space-y-3 text-sm leading-relaxed text-foreground/90">
                              {activeSummary.detailed_summary.split(/\n\s*\n/).map((para, i) => (
                                <p key={i}>{para}</p>
                              ))}
                            </div>
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              No detailed summary could be generated from this file.
                            </p>
                          )}
                        </div>
                      </TabsContent>

                      {/* 3. KEY POINTS */}
                      <TabsContent value="keypoints" className="mt-4">
                        <div className="rounded-xl border border-border bg-secondary/20 p-4">
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-2 text-sm font-semibold">
                              <CheckCircle2 className="h-4 w-4 text-primary" />
                              Key Points
                            </h3>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!activeSummary.key_points?.length}
                              onClick={() =>
                                handleCopy(
                                  "keypoints",
                                  (activeSummary.key_points || []).map((k) => `• ${k}`).join("\n")
                                )
                              }
                            >
                              {copiedSection === "keypoints" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              Copy
                            </Button>
                          </div>
                          {activeSummary.key_points?.length ? (
                            <ul className="space-y-2.5">
                              {activeSummary.key_points.map((point, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-3 rounded-lg border border-border/70 bg-background/50 p-3 text-sm"
                                >
                                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-bold text-primary">
                                    {idx + 1}
                                  </span>
                                  <span className="leading-relaxed">{point}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-sm text-muted-foreground">No key points were extracted.</p>
                          )}
                        </div>
                      </TabsContent>

                      {/* 4. CHAPTERS */}
                      <TabsContent value="chapters" className="mt-4">
                        <div className="rounded-xl border border-border bg-secondary/20 p-4">
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-2 text-sm font-semibold">
                              <Layers className="h-4 w-4 text-primary" />
                              Chapter-wise Summary (Click timestamp to play)
                            </h3>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!activeSummary.chapters?.length}
                              onClick={() =>
                                handleCopy(
                                  "chapters",
                                  (activeSummary.chapters || [])
                                    .map(
                                      (c, i) =>
                                        `${i + 1}. [${formatDuration(c.start_time)} - ${formatDuration(c.end_time)}] ${c.title}\n${c.summary}`
                                    )
                                    .join("\n\n")
                                )
                              }
                            >
                              {copiedSection === "chapters" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              Copy
                            </Button>
                          </div>
                          {activeSummary.chapters?.length ? (
                            <div className="space-y-3">
                              {activeSummary.chapters.map((ch, idx) => {
                                const isActiveChapter =
                                  currentPlayTime >= ch.start_time && currentPlayTime <= ch.end_time + 0.1;
                                return (
                                  <div
                                    key={idx}
                                    className={cn(
                                      "rounded-lg border p-3.5 transition-all",
                                      isActiveChapter
                                        ? "border-primary bg-primary/10"
                                        : "border-border bg-background/50 hover:border-primary/40"
                                    )}
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <h4 className="text-sm font-semibold">
                                        {idx + 1}. {ch.title}
                                      </h4>
                                      <button
                                        type="button"
                                        onClick={() => seekToTimestamp(ch.start_time)}
                                        className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold text-primary transition hover:bg-primary hover:text-white"
                                      >
                                        <Play className="h-3 w-3" />
                                        {formatDuration(ch.start_time)} - {formatDuration(ch.end_time)}
                                      </button>
                                    </div>
                                    {ch.summary && (
                                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{ch.summary}</p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="text-sm text-muted-foreground">No chapters generated.</p>
                          )}
                        </div>
                      </TabsContent>

                      {/* 5. IMPORTANT MOMENTS */}
                      <TabsContent value="moments" className="mt-4">
                        <div className="rounded-xl border border-border bg-secondary/20 p-4">
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-2 text-sm font-semibold">
                              <Sparkles className="h-4 w-4 text-primary" />
                              Important Moments (Click timestamp to play)
                            </h3>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!activeSummary.important_moments?.length}
                              onClick={() =>
                                handleCopy(
                                  "moments",
                                  (activeSummary.important_moments || [])
                                    .map(
                                      (m) =>
                                        `[${formatDuration(m.timestamp)}] ${m.title} (${m.reason})${m.quote ? `\n"${m.quote}"` : ""}`
                                    )
                                    .join("\n\n")
                                )
                              }
                            >
                              {copiedSection === "moments" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              Copy
                            </Button>
                          </div>
                          {activeSummary.important_moments?.length ? (
                            <div className="space-y-3">
                              {activeSummary.important_moments.map((moment, idx) => (
                                <div
                                  key={idx}
                                  className="rounded-lg border border-border bg-background/50 p-3.5 transition hover:border-primary/40"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => seekToTimestamp(moment.timestamp)}
                                        className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold text-primary transition hover:bg-primary hover:text-white"
                                      >
                                        <Play className="h-3 w-3" />
                                        {formatDuration(moment.timestamp)}
                                      </button>
                                      <h4 className="text-sm font-semibold">{moment.title}</h4>
                                    </div>
                                    <Badge variant="secondary" className="text-[11px]">
                                      {moment.reason}
                                    </Badge>
                                  </div>
                                  {moment.quote && (
                                    <blockquote className="mt-2 border-l-2 border-primary/40 pl-3 text-xs italic text-muted-foreground">
                                      &ldquo;{moment.quote}&rdquo;
                                    </blockquote>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-sm text-muted-foreground">No important moments extracted.</p>
                          )}
                        </div>
                      </TabsContent>

                      {/* 6. ACTION ITEMS */}
                      <TabsContent value="actions" className="mt-4">
                        <div className="rounded-xl border border-border bg-secondary/20 p-4">
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-2 text-sm font-semibold">
                              <ListChecks className="h-4 w-4 text-primary" />
                              Action Items &amp; Lessons
                            </h3>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!activeSummary.action_items?.length}
                              onClick={() =>
                                handleCopy(
                                  "actions",
                                  (activeSummary.action_items || []).map((a) => `• ${a}`).join("\n")
                                )
                              }
                            >
                              {copiedSection === "actions" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              Copy
                            </Button>
                          </div>
                          {activeSummary.action_items?.length ? (
                            <ul className="space-y-2.5">
                              {activeSummary.action_items.map((item, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-background/50 p-3 text-sm"
                                >
                                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                                  <span className="leading-relaxed">{item}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              No explicit action items or lessons were spoken in the transcript.
                            </p>
                          )}
                        </div>
                      </TabsContent>

                      {/* 7. TRANSCRIPT */}
                      <TabsContent value="transcript" className="mt-4">
                        <div className="rounded-xl border border-border bg-secondary/20 p-4">
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="relative min-w-[200px] flex-1">
                              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                              <Input
                                placeholder="Search spoken transcript..."
                                value={transcriptQuery}
                                onChange={(e) => setTranscriptQuery(e.target.value)}
                                className="h-8 pl-8 text-xs"
                              />
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!activeSummary.transcript_text}
                              onClick={() => handleCopy("transcript", activeSummary.transcript_text)}
                            >
                              {copiedSection === "transcript" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              Copy Transcript
                            </Button>
                          </div>

                          {filteredTranscriptSegments.length > 0 ? (
                            <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                              {filteredTranscriptSegments.map((seg, idx) => {
                                const active =
                                  currentPlayTime >= seg.start && currentPlayTime <= seg.end + 0.1;
                                return (
                                  <div
                                    key={`${seg.id}-${idx}`}
                                    onClick={() => seekToTimestamp(seg.start)}
                                    className={cn(
                                      "flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 text-sm transition",
                                      active
                                        ? "border-primary bg-primary/10"
                                        : "border-border/60 bg-background/50 hover:border-primary/40"
                                    )}
                                  >
                                    <span className="shrink-0 rounded bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">
                                      {formatDuration(seg.start)}
                                    </span>
                                    <p className="leading-relaxed text-foreground/90">{seg.text}</p>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="py-6 text-center text-sm text-muted-foreground">
                              {activeSummary.transcript_segments?.length
                                ? "No segments match your search."
                                : "No spoken dialogue segments were detected in this file."}
                            </p>
                          )}
                        </div>
                      </TabsContent>
                    </Tabs>
                  </TabsContent>

                  {/* ======================================================== */}
                  {/* TAB 2: SUMMARIZED VIDEO / AUDIO & SEGMENT EDITOR        */}
                  {/* ======================================================== */}
                  <TabsContent value="video" className="space-y-5">
                    {/* METRICS BAR: ORIGINAL vs SUMMARIZED vs TIME SAVED */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-xl border border-border bg-secondary/25 p-3">
                        <p className="text-[11px] text-muted-foreground">Original Duration</p>
                        <p className="mt-1 text-lg font-bold">
                          {formatDuration(activeSummary.duration_seconds)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-primary/30 bg-primary/10 p-3">
                        <p className="text-[11px] font-medium text-primary">Summarized Length</p>
                        <p className="mt-1 text-lg font-bold text-primary">
                          {activeSummary.summarized_duration_seconds > 0
                            ? formatDuration(activeSummary.summarized_duration_seconds)
                            : "--:--"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                        <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          Time Saved
                        </p>
                        <p className="mt-1 text-lg font-bold text-emerald-600 dark:text-emerald-400">
                          {activeSummary.time_saved_seconds > 0
                            ? formatDuration(activeSummary.time_saved_seconds)
                            : "00:00"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-secondary/25 p-3">
                        <p className="text-[11px] text-muted-foreground">Selected Segments</p>
                        <p className="mt-1 text-lg font-bold">
                          {editedSelectionStats.count} / {editedSelectionStats.total}
                        </p>
                      </div>
                    </div>

                    {/* COMPARISON PLAYERS: ORIGINAL vs FINAL SUMMARIZED MEDIA */}
                    <div className="grid gap-4 md:grid-cols-2">
                      {/* ORIGINAL MEDIA */}
                      <div className="space-y-2.5 rounded-xl border border-border bg-secondary/20 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-semibold">
                            <FileVideo className="h-3.5 w-3.5 text-muted-foreground" />
                            Original Source Media
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {formatDuration(activeSummary.duration_seconds)}
                          </Badge>
                        </div>

                        {activeSummary.media_type === "audio" ? (
                          <div className="rounded-lg border border-border bg-background/60 p-4">
                            <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
                              <Mic className="h-4 w-4 text-primary" />
                              Original Audio Recording
                            </div>
                            <audio
                              ref={compareOrigAudioRef}
                              controls
                              preload="metadata"
                              src={resolveMediaUrl(activeSummary.video_url)}
                              className="w-full"
                              onTimeUpdate={(e) => setCurrentPlayTime(e.currentTarget.currentTime)}
                            />
                          </div>
                        ) : (
                          <video
                            ref={compareOrigVideoRef}
                            controls
                            playsInline
                            preload="metadata"
                            src={resolveMediaUrl(activeSummary.video_url)}
                            className="aspect-video w-full rounded-lg border border-border bg-black object-contain"
                            onTimeUpdate={(e) => setCurrentPlayTime(e.currentTarget.currentTime)}
                          />
                        )}
                      </div>

                      {/* FINAL SUMMARIZED MEDIA */}
                      <div className="space-y-2.5 rounded-xl border border-primary/35 bg-primary/5 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                            <Sparkles className="h-3.5 w-3.5" />
                            Final Summarized {activeSummary.media_type === "audio" ? "Media" : "Video"}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {activeSummary.video_status === "audio_only" && (
                              <Badge variant="secondary" className="text-[10px]">
                                Audio-Derived Summary
                              </Badge>
                            )}
                            {activeSummary.summarized_duration_seconds > 0 && (
                              <Badge variant="success" className="text-[10px]">
                                {formatDuration(activeSummary.summarized_duration_seconds)}
                              </Badge>
                            )}
                          </div>
                        </div>

                        {activeSummary.summarized_video_url ? (
                          <div className="space-y-2.5">
                            <video
                              ref={summarizedVideoRef}
                              controls
                              playsInline
                              preload="metadata"
                              key={activeSummary.summarized_video_url}
                              src={resolveMediaUrl(activeSummary.summarized_video_url)}
                              className="aspect-video w-full rounded-lg border border-border bg-black object-contain"
                            />
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                className="flex-1"
                                disabled={isExporting !== null}
                                onClick={() =>
                                  handleDownloadBinaryMedia(activeSummary.summarized_video_url!, "mp4")
                                }
                              >
                                {isExporting === "mp4" ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Download className="h-3.5 w-3.5" />
                                )}
                                Download Summarized MP4
                              </Button>
                              <PublishVideoButton
                                videoId={activeSummary.id}
                                videoUrl={resolveMediaUrl(activeSummary.summarized_video_url!)}
                                filename={`${(activeSummary.title || "summary").slice(0, 40)}_summarized.mp4`}
                                title={(activeSummary.title || "Summarized Video").slice(0, 100)}
                                caption={(activeSummary.short_summary || activeSummary.title || "").slice(0, 800)}
                                hashtags="#summary #repurposeai #shorts"
                                source="video-summarizer"
                                label="Publish Video"
                              />
                              {activeSummary.summarized_audio_url && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isExporting !== null}
                                  onClick={() =>
                                    handleDownloadBinaryMedia(activeSummary.summarized_audio_url!, "mp3")
                                  }
                                >
                                  <Volume2 className="h-3.5 w-3.5" />
                                  MP3
                                </Button>
                              )}
                            </div>
                          </div>
                        ) : activeSummary.summarized_audio_url ? (
                          <div className="space-y-3 rounded-lg border border-border bg-background/70 p-4">
                            <div className="flex items-center justify-between text-xs">
                              <span className="flex items-center gap-1.5 font-semibold">
                                <Volume2 className="h-4 w-4 text-primary" />
                                Summarized Audio Track (MP3)
                              </span>
                              <span className="text-muted-foreground">
                                {formatDuration(activeSummary.summarized_duration_seconds)}
                              </span>
                            </div>
                            <audio
                              ref={summarizedAudioRef}
                              controls
                              preload="metadata"
                              key={activeSummary.summarized_audio_url}
                              src={resolveMediaUrl(activeSummary.summarized_audio_url)}
                              className="w-full"
                            />
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                className="flex-1"
                                disabled={isExporting !== null}
                                onClick={() =>
                                  handleDownloadBinaryMedia(activeSummary.summarized_audio_url!, "mp3")
                                }
                              >
                                <Download className="h-3.5 w-3.5" />
                                Download Summarized MP3
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={isProcessing}
                                onClick={() => {
                                  setGenerateVideoFromAudio(true);
                                  videoSummarizerApi
                                    .regenerateVideo(activeSummary.id, {
                                      selected_segments: editableSegments,
                                      target_duration_seconds: effectiveTargetDuration,
                                      burn_subtitles: burnSubtitles,
                                      subtitle_style: subtitleStyle,
                                      transition: transitionStyle,
                                      aspect_ratio: aspectRatio,
                                      generate_video_from_audio: true,
                                    })
                                    .then((r) => {
                                      const jid = r.data?.data?.job_id;
                                      if (jid) startPollingJob(jid, "video");
                                    });
                                }}
                              >
                                <Captions className="h-3.5 w-3.5" />
                                Render Captioned Visual MP4
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex min-h-[175px] flex-col items-center justify-center rounded-lg border border-dashed border-border bg-background/40 p-4 text-center text-xs text-muted-foreground">
                            <AlertTriangle className="mb-2 h-6 w-6 text-amber-500" />
                            <p className="font-semibold text-foreground">No Summarized Video Rendered Yet</p>
                            <p className="mt-1">
                              {activeSummary.video_error ||
                                "Select or add segments below and click Regenerate Summarized Video."}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* EDIT SELECTED SEGMENTS & REGENERATE PANEL */}
                    <div className="space-y-4 rounded-xl border border-border bg-secondary/20 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="flex items-center gap-2 text-sm font-semibold">
                            <Sliders className="h-4 w-4 text-primary" />
                            Selected Summary Segments ({editedSelectionStats.count}/{editedSelectionStats.total} active •{" "}
                            {formatDuration(editedSelectionStats.totalSec)} est.)
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            Aligned with the written summary chapters &amp; moments — toggle, adjust timestamps,
                            reorder, or add custom slices, then regenerate the video.
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isProcessing}
                            onClick={() => handleRegenerateSummarizedVideo(true)}
                            title="Re-run smart segment selection to match target duration"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Auto-Pick for {effectiveTargetDuration}s
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isProcessing || editedSelectionStats.count === 0}
                            onClick={() => handleRegenerateSummarizedVideo(false)}
                          >
                            {isProcessing ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Scissors className="h-3.5 w-3.5" />
                            )}
                            Regenerate Summarized Video
                          </Button>
                        </div>
                      </div>

                      {/* Segment Rows */}
                      {editableSegments.length > 0 ? (
                        <div className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
                          {editableSegments.map((seg, idx) => (
                            <div
                              key={seg.id}
                              className={cn(
                                "rounded-lg border p-3 transition",
                                seg.included
                                  ? "border-border bg-background/70"
                                  : "border-border/50 bg-background/30 opacity-60"
                              )}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex items-start gap-2.5">
                                  <input
                                    type="checkbox"
                                    checked={seg.included}
                                    onChange={() => toggleSegmentIncluded(idx)}
                                    className="mt-1 h-4 w-4 accent-primary"
                                    aria-label={`Include segment ${idx + 1}`}
                                  />
                                  <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-xs font-semibold">
                                        {idx + 1}. {seg.title || "Highlight Segment"}
                                      </span>
                                      {seg.topic && (
                                        <Badge variant="outline" className="text-[10px]">
                                          {seg.topic}
                                        </Badge>
                                      )}
                                      {seg.reason && (
                                        <Badge variant="secondary" className="text-[10px]">
                                          {seg.reason}
                                        </Badge>
                                      )}
                                    </div>
                                    {seg.excerpt && (
                                      <p className="line-clamp-2 text-xs text-muted-foreground">
                                        &ldquo;{seg.excerpt}&rdquo;
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {/* Row controls: preview, reorder, delete */}
                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => seekToTimestamp(seg.start_time)}
                                    title="Preview segment start in original media"
                                    className="h-7 px-2 text-xs text-primary"
                                  >
                                    <Play className="h-3 w-3" />
                                    Preview
                                  </Button>
                                  <button
                                    type="button"
                                    onClick={() => moveSegment(idx, -1)}
                                    disabled={idx === 0}
                                    className="rounded p-1 text-muted-foreground hover:bg-secondary disabled:opacity-30"
                                    title="Move up"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => moveSegment(idx, 1)}
                                    disabled={idx === editableSegments.length - 1}
                                    className="rounded p-1 text-muted-foreground hover:bg-secondary disabled:opacity-30"
                                    title="Move down"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeSegment(idx)}
                                    className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                                    title="Remove segment"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Editable Start / End / Length inputs */}
                              <div className="mt-2.5 flex flex-wrap items-center gap-3 pl-6 text-xs">
                                <label className="flex items-center gap-1.5 text-muted-foreground">
                                  <span>Start (s):</span>
                                  <Input
                                    type="number"
                                    step="0.5"
                                    min={0}
                                    max={activeSummary.duration_seconds}
                                    value={seg.start_time}
                                    onChange={(e) => updateSegmentBounds(idx, "start_time", e.target.value)}
                                    className="h-7 w-20 text-xs"
                                  />
                                </label>
                                <label className="flex items-center gap-1.5 text-muted-foreground">
                                  <span>End (s):</span>
                                  <Input
                                    type="number"
                                    step="0.5"
                                    min={0.5}
                                    max={activeSummary.duration_seconds}
                                    value={seg.end_time}
                                    onChange={(e) => updateSegmentBounds(idx, "end_time", e.target.value)}
                                    className="h-7 w-20 text-xs"
                                  />
                                </label>
                                <Badge variant="outline" className="text-[11px]">
                                  {seg.duration.toFixed(1)}s ({formatDuration(seg.start_time)} →{" "}
                                  {formatDuration(seg.end_time)})
                                </Badge>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                          No segments in timeline. Add a custom range below or click Auto-Pick.
                        </p>
                      )}

                      {/* Add Custom Segment Row */}
                      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border/70 bg-background/50 p-3">
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">Start (s)</label>
                          <Input
                            type="number"
                            step="0.5"
                            min={0}
                            value={newSegStart}
                            onChange={(e) => setNewSegStart(e.target.value)}
                            className="h-8 w-20 text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-muted-foreground">End (s)</label>
                          <Input
                            type="number"
                            step="0.5"
                            min={0.5}
                            value={newSegEnd}
                            onChange={(e) => setNewSegEnd(e.target.value)}
                            className="h-8 w-20 text-xs"
                          />
                        </div>
                        <div className="min-w-[160px] flex-1 space-y-1">
                          <label className="text-[11px] text-muted-foreground">Clip Label (Optional)</label>
                          <Input
                            type="text"
                            placeholder="e.g. Key Demonstration"
                            value={newSegTitle}
                            onChange={(e) => setNewSegTitle(e.target.value)}
                            className="h-8 text-xs"
                          />
                        </div>
                        <Button type="button" variant="outline" size="sm" onClick={handleAddCustomSegment}>
                          <Plus className="h-3.5 w-3.5" />
                          Add Segment
                        </Button>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
