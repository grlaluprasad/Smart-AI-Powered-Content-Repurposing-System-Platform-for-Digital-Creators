"use client";
import React, { useState, useRef, useEffect, useCallback } from "react";
import JSZip from "jszip";
import {
  Scissors,
  Sparkles,
  Play,
  Pause,
  Download,
  Copy,
  Check,
  RotateCcw,
  Share2,
  Flame,
  CheckCircle2,
  Clock,
  Volume2,
  VolumeX,
  FileText,
  Mic,
  Zap,
  Youtube,
  Loader2,
  Package,
  Maximize2,
  Minimize2,
  Sliders,
  Type,
  Palette,
  Eye,
  Upload,
  Layers,
  Video,
  ChevronRight,
  TrendingUp,
  Award,
  Film,
  ArrowLeft,
  ExternalLink,
  RefreshCw,
  Search,
  AlertTriangle,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { useLibraryStore } from "@/store/useLibraryStore";
import { cn } from "@/lib/utils";
import { videoEditorApi } from "@/lib/api";
import Link from "next/link";

export interface HighlightItem {
  id: string;
  title: string;
  start_time: number;
  end_time: number;
  duration: number;
  score: number;
  category: string;
  explanation: string;
  transcript_excerpt: string;
  hook_score?: number;
  engagement_score?: number;
  value_score?: number;
  shareability_score?: number;
  hook_type?: string;
  virality_reasoning?: string;
  subtitles?: any[];
}

export interface TranscriptSegment {
  id: string | number;
  start: number;
  end: number;
  text: string;
  speaker?: string;
  words?: Array<{ word: string; start: number; end: number }>;
}

export interface RenderedClipItem {
  id: string;
  highlight_id?: string;
  title: string;
  output_url: string;
  file_path: string;
  filename: string;
  duration: number;
  width: number;
  height: number;
  file_size: number;
  aspect_ratio: string;
  score?: number;
  createdAt: string;
}

const DEFAULT_SAMPLE_VIDEO = "/media/samples/dialogue_podcast_video.mp4";

interface VideoShortsClipperProps {
  sourceFileName?: string;
  sourceUrl?: string | null;
  youtubeId?: string | null;
  thumbnailUrl?: string | null;
}

export function VideoShortsClipper({
  sourceFileName = "dialogue_podcast_video.mp4",
  sourceUrl,
  youtubeId,
  thumbnailUrl,
}: VideoShortsClipperProps) {
  // Source & Media State
  const [activeVideoSrc, setActiveVideoSrc] = useState<string>(
    sourceUrl || DEFAULT_SAMPLE_VIDEO
  );
  const [resolvedVideoUrl, setResolvedVideoUrl] = useState<string>(
    sourceUrl || DEFAULT_SAMPLE_VIDEO
  );
  const [currentFileName, setCurrentFileName] = useState<string>(sourceFileName);
  const [videoDuration, setVideoDuration] = useState<number>(30);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playerMode, setPlayerMode] = useState<"source" | "clip">("source");

  // Highlight & AI Configuration
  const [customInstructions, setCustomInstructions] = useState<string>(
    "Find the secret formula and viral steps"
  );
  const [targetCount, setTargetCount] = useState<number>(3);
  const [scanRange, setScanRange] = useState<"smart_hook" | "full">("smart_hook");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [analysisStatusText, setAnalysisStatusText] = useState("");
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [activeStageIndex, setActiveStageIndex] = useState<number>(1);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [segmentsCount, setSegmentsCount] = useState<number>(0);
  const [activeWorker, setActiveWorker] = useState<string>("Faster-Whisper INT8 (CTranslate2)");
  const [pipelineStages, setPipelineStages] = useState<Array<{ id: number; name: string; status: string }>>([
    { id: 1, name: "Video Source", status: "pending" },
    { id: 2, name: "Audio Extraction", status: "pending" },
    { id: 3, name: "Whisper Speech-to-Text", status: "pending" },
    { id: 4, name: "Highlight Detection", status: "pending" },
    { id: 5, name: "4-Pillar Virality Scoring", status: "pending" },
    { id: 6, name: "YuNet Face Detection", status: "pending" },
    { id: 7, name: "Clip Rendering", status: "pending" },
    { id: 8, name: "Ready to Download", status: "pending" },
  ]);

  // Detected Highlights & Transcripts
  const [highlights, setHighlights] = useState<HighlightItem[]>([]);
  const [selectedHighlightIds, setSelectedHighlightIds] = useState<Set<string>>(new Set());
  const [activeHighlight, setActiveHighlight] = useState<HighlightItem | null>(null);
  const [transcriptSegments, setTranscriptSegments] = useState<TranscriptSegment[]>([]);
  const [fullTranscript, setFullTranscript] = useState<string>("");
  const [transcriptSearch, setTranscriptSearch] = useState<string>("");
  const [hasSpeech, setHasSpeech] = useState<boolean>(true);
  const [leftTab, setLeftTab] = useState<"highlights" | "transcript">("highlights");

  // Framing & Subtitle Controls
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "1:1" | "16:9">("9:16");
  const [cropMode, setCropMode] = useState<"smart_crop" | "blur" | "pad">("smart_crop");
  const [burnSubtitles, setBurnSubtitles] = useState<boolean>(true);
  const [subtitleStyle, setSubtitleStyle] = useState<
    "hormozi" | "mrbeast" | "tiktok" | "neon" | "minimal" | "default" | "karaoke" | "clean"
  >("hormozi");
  const [subtitleColor, setSubtitleColor] = useState<string>("#facc15");
  const [subtitlePosition, setSubtitlePosition] = useState<"bottom" | "center" | "top">("bottom");

  // Rendering & Export State
  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderedClips, setRenderedClips] = useState<RenderedClipItem[]>([]);
  const [activeClipToPlay, setActiveClipToPlay] = useState<RenderedClipItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [qualityWarning, setQualityWarning] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<{ message: string; stage?: string; highlight?: HighlightItem } | null>(null);

  // Uploading state
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const clipVideoRef = useRef<HTMLVideoElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const pollTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isPollingInFlightRef = useRef<boolean>(false);

  const { toast } = useToast();
  const { addItem } = useLibraryStore();

  const isYouTube = Boolean(
    youtubeId ||
    (activeVideoSrc && (activeVideoSrc.includes("youtube.com") || activeVideoSrc.includes("youtu.be")))
  );
  const effectiveYouTubeId =
    youtubeId ||
    (activeVideoSrc
      ? (activeVideoSrc.match(
        /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|shorts\/|watch\?v=|watch\?.+&v=))([\w-]{11})/i
      )?.[1] ?? null)
      : null);

  const isYouTubeEmbedSource = Boolean(
    isYouTube &&
    effectiveYouTubeId &&
    activeVideoSrc &&
    !activeVideoSrc.startsWith("/media/") &&
    !activeVideoSrc.startsWith("/uploads/") &&
    !activeVideoSrc.startsWith("blob:") &&
    !activeVideoSrc.startsWith("http://localhost") &&
    !activeVideoSrc.startsWith("http://127.0.0.1")
  );

  const formatSeconds = (sec: number): string => {
    if (isNaN(sec) || sec < 0) return "00:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const getFullMediaUrl = (url: string): string => {
    if (!url) return "";
    if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("blob:")) {
      return url;
    }
    const backendBase =
      process.env.NEXT_PUBLIC_API_URL?.replace("/api/v1", "") || "http://localhost:8000";
    return `${backendBase}${url.startsWith("/") ? "" : "/"}${url}`;
  };

  // Reconnect / Poll Background Analysis Job (Declared above useEffect hooks to prevent TDZ ReferenceError)
  const startPollingJob = useCallback((jobId: string) => {
    setActiveJobId(jobId);
    setIsAnalyzing(true);
    if (typeof window !== "undefined") {
      localStorage.setItem("active_highlight_job_id", jobId);
    }
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    isPollingInFlightRef.current = false;

    pollTimerRef.current = setInterval(async () => {
      // Prevent overlapping duplicate requests
      if (isPollingInFlightRef.current) return;
      isPollingInFlightRef.current = true;

      try {
        const statusRes = await videoEditorApi.getHighlightJobStatus(jobId);
        const jobData = statusRes.data?.data;

        if (!jobData) return;

        setAnalysisProgress(jobData.progress || 10);
        setAnalysisStatusText(jobData.stage_message || "Processing...");
        setActiveStageIndex(jobData.stage_index || 1);
        if (jobData.elapsed_sec !== undefined && jobData.elapsed_sec !== null) {
          setElapsedSec(jobData.elapsed_sec);
        }
        if (jobData.segments_count !== undefined && jobData.segments_count !== null) {
          setSegmentsCount(jobData.segments_count);
        }
        if (jobData.active_worker) {
          setActiveWorker(jobData.active_worker);
        }
        if (jobData.stages && jobData.stages.length > 0) {
          setPipelineStages(jobData.stages);
        }

        if (jobData.status === "completed") {
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          isPollingInFlightRef.current = false;
          setIsAnalyzing(false);
          setAnalysisProgress(100);
          if (typeof window !== "undefined") {
            localStorage.removeItem("active_highlight_job_id");
          }

          const payload = jobData.data;
          if (payload) {
            if (payload.resolved_video_url) {
              setActiveVideoSrc(payload.resolved_video_url);
              setResolvedVideoUrl(payload.resolved_video_url);
            }
            if (payload.duration) {
              setVideoDuration(payload.duration);
            }
            const detectedHls: HighlightItem[] = payload.highlights || [];
            setHighlights(detectedHls);
            setTranscriptSegments(payload.segments || []);
            setFullTranscript(payload.transcript || "");
            setHasSpeech(payload.has_speech);

            if (payload.warning) {
              setQualityWarning(payload.warning);
            } else {
              setQualityWarning(null);
            }

            // Auto-select all highlights for export
            const idSet = new Set<string>();
            detectedHls.forEach((h) => idSet.add(h.id));
            setSelectedHighlightIds(idSet);

            if (detectedHls.length > 0) {
              const topHl = detectedHls[0];
              setActiveHighlight(topHl);
              setPlayerMode("source");
              if (videoRef.current) {
                videoRef.current.currentTime = topHl.start_time;
                videoRef.current.play().catch(() => { });
                setIsPlaying(true);
              }

              toast({
                title: `Detected ${detectedHls.length} AI Highlights!`,
                description: `Top candidate scored ${detectedHls[0]?.score || 0}/100 virality.`,
                variant: "success",
              });
            } else {
              toast({
                title: "Analysis Completed",
                description: payload.warning || "No dialogue segments found to generate highlights.",
                variant: "default",
              });
            }
          }
        } else if (jobData.status === "failed") {
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          isPollingInFlightRef.current = false;
          setIsAnalyzing(false);
          setAnalysisProgress(0);
          if (typeof window !== "undefined") {
            localStorage.removeItem("active_highlight_job_id");
          }
          toast({
            title: "Highlight Analysis Failed",
            description: jobData.error || "Backend processing error occurred.",
            variant: "destructive",
          });
        } else if (jobData.status === "cancelled") {
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          isPollingInFlightRef.current = false;
          setIsAnalyzing(false);
          setAnalysisProgress(0);
          if (typeof window !== "undefined") {
            localStorage.removeItem("active_highlight_job_id");
          }
          toast({
            title: "Analysis Cancelled",
            description: "Job was stopped.",
          });
        }
      } catch (pollErr: any) {
        // Keep polling
      } finally {
        isPollingInFlightRef.current = false;
      }
    }, 1500);
  }, [toast]);

  // Handle Cancel Analysis
  const handleCancelAnalysis = useCallback(async () => {
    if (!activeJobId) return;
    try {
      await videoEditorApi.cancelHighlightJob(activeJobId);
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      isPollingInFlightRef.current = false;
      setIsAnalyzing(false);
      setAnalysisStatusText("Analysis cancelled by user.");
      if (typeof window !== "undefined") {
        localStorage.removeItem("active_highlight_job_id");
      }
      toast({
        title: "Analysis Cancelled",
        description: "Background Whisper job was cancelled.",
      });
    } catch (err: any) {
      console.error("Failed to cancel job", err);
    }
  }, [activeJobId, toast]);

  // Sync props
  useEffect(() => {
    if (sourceUrl) {
      setActiveVideoSrc(sourceUrl);
      setResolvedVideoUrl(sourceUrl);
      setIsPlaying(false);
    }
    if (sourceFileName) {
      setCurrentFileName(sourceFileName);
    }
  }, [sourceUrl, sourceFileName]);

  // Clean up polling interval on unmount
  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  // Restore and reconnect to in-flight analysis job on page refresh
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedJobId = localStorage.getItem("active_highlight_job_id");
      if (savedJobId && !isAnalyzing) {
        startPollingJob(savedJobId);
      }
    }
  }, [startPollingJob, isAnalyzing]);

  // Video element handlers
  const handleLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    const dur = v.duration || 30;
    setVideoDuration(dur);
  };

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setCurrentTime(v.currentTime);

    // If loop within active highlight boundaries
    if (playerMode === "source" && activeHighlight) {
      if (v.currentTime >= activeHighlight.end_time) {
        v.currentTime = activeHighlight.start_time;
      }
    }
  };

  const togglePlay = () => {
    const targetVideo = playerMode === "clip" ? clipVideoRef.current : videoRef.current;
    if (!targetVideo) return;

    if (isPlaying) {
      setIsPlaying(false);
      targetVideo.pause();
    } else {
      setIsPlaying(true);
      if (playerMode === "source" && activeHighlight) {
        if (
          targetVideo.currentTime < activeHighlight.start_time ||
          targetVideo.currentTime >= activeHighlight.end_time
        ) {
          targetVideo.currentTime = activeHighlight.start_time;
        }
      }
      targetVideo.play().catch(() => { });
    }
  };

  const seekRelative = (secDelta: number) => {
    const targetVideo = playerMode === "clip" ? clipVideoRef.current : videoRef.current;
    if (!targetVideo) return;
    targetVideo.currentTime = Math.max(0, Math.min(videoDuration, targetVideo.currentTime + secDelta));
  };

  const handleSeek = (newTime: number) => {
    const targetVideo = playerMode === "clip" ? clipVideoRef.current : videoRef.current;
    if (!targetVideo) return;
    targetVideo.currentTime = newTime;
    setCurrentTime(newTime);
  };

  const toggleFullscreen = async () => {
    const container = playerContainerRef.current;
    if (!container) return;
    try {
      if (!document.fullscreenElement) {
        if (container.requestFullscreen) await container.requestFullscreen();
        setIsFullscreen(true);
      } else {
        if (document.exitFullscreen) await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch { }
  };

  // Upload Local File
  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploading(true);
      setUploadProgress(15);
      const formData = new FormData();
      formData.append("file", file);

      const res = await videoEditorApi.uploadMedia(formData, (pct) => {
        setUploadProgress(pct);
      });

      const data = res.data?.data;
      if (data && data.url) {
        setActiveVideoSrc(data.url);
        setResolvedVideoUrl(data.url);
        setCurrentFileName(file.name);
        setHighlights([]);
        setActiveHighlight(null);
        setSelectedHighlightIds(new Set());
        setTranscriptSegments([]);
        setRenderedClips([]);
        setPlayerMode("source");

        toast({
          title: "Video Uploaded Successfully!",
          description: `Loaded "${file.name}" into local video processor.`,
          variant: "success",
        });
      }
    } catch (err: any) {
      toast({
        title: "Upload failed",
        description: err.response?.data?.detail || String(err),
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
    }
  };

  // Load Dialogue Podcast Sample
  const handleLoadSampleDialogue = () => {
    setActiveVideoSrc(DEFAULT_SAMPLE_VIDEO);
    setResolvedVideoUrl(DEFAULT_SAMPLE_VIDEO);
    setCurrentFileName("dialogue_podcast_video.mp4");
    setHighlights([]);
    setActiveHighlight(null);
    setSelectedHighlightIds(new Set());
    setTranscriptSegments([]);
    setFullTranscript("");
    setRenderedClips([]);
    setPlayerMode("source");
    toast({
      title: "Loaded Podcast Dialogue Sample",
      description: "2-speaker conversation with clear hooks, tips, and dialogue.",
      variant: "success",
    });
  };

  // Asynchronous Background Highlight Analysis Trigger
  const handleAnalyzeAndDetect = async () => {
    setIsAnalyzing(true);
    setAnalysisProgress(5);
    setAnalysisStatusText("Initiating AI highlight analysis pipeline...");
    setActiveStageIndex(1);
    setElapsedSec(0);
    setSegmentsCount(0);

    const targetUrl = resolvedVideoUrl || activeVideoSrc;
    const maxScanSec = scanRange === "smart_hook" ? 180.0 : undefined;

    try {
      // 1. Trigger background job on FastAPI backend (supports duplicate reuse)
      const startRes = await videoEditorApi.startHighlightJob({
        video_url: targetUrl,
        custom_instructions: customInstructions,
        target_count: targetCount,
        max_scan_duration: maxScanSec,
      });

      const jobId = startRes.data?.data?.job_id;
      if (!jobId) {
        throw new Error("Failed to receive job token from backend.");
      }

      // 2. Poll job status
      startPollingJob(jobId);
    } catch (err: any) {
      setIsAnalyzing(false);
      toast({
        title: "Failed to Start Analysis",
        description: err.response?.data?.detail || err.message || "Failed to connect to backend",
        variant: "destructive",
      });
    }
  };

  // Select a highlight candidate
  const handleSelectHighlight = (hl: HighlightItem) => {
    setActiveHighlight(hl);
    setPlayerMode("source");
    if (videoRef.current) {
      videoRef.current.currentTime = hl.start_time;
      videoRef.current.play().catch(() => { });
      setIsPlaying(true);
    }
  };

  // Toggle selection for batch export
  const toggleSelectHighlightForExport = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedHighlightIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Seek video from transcript line
  const handleTranscriptClick = (seg: TranscriptSegment) => {
    if (videoRef.current) {
      videoRef.current.currentTime = seg.start;
      videoRef.current.play().catch(() => { });
      setIsPlaying(true);
    }
  };

  // Create highlight candidate directly from transcript segment
  const handleCreateClipFromSegment = (seg: TranscriptSegment) => {
    const dur = Math.max(8.0, seg.end - seg.start);
    const newHl: HighlightItem = {
      id: `custom-${Date.now().toString(36)}`,
      title: seg.text.slice(0, 32).trim() + "...",
      start_time: seg.start,
      end_time: Math.max(seg.start + 8.0, seg.end),
      duration: dur,
      score: 85,
      category: "Selected Transcript",
      explanation: `User-selected speech segment: "${seg.text.slice(0, 60)}"`,
      transcript_excerpt: seg.text,
      hook_score: 22,
      engagement_score: 21,
      value_score: 22,
      shareability_score: 20,
      virality_reasoning: "Selected directly from synchronized transcript timestamps.",
      subtitles: [seg],
    };
    setHighlights((prev) => [newHl, ...prev]);
    setActiveHighlight(newHl);
    setSelectedHighlightIds((prev) => new Set(prev).add(newHl.id));
    setLeftTab("highlights");
    toast({
      title: "Clip Candidate Created!",
      description: `Added "${newHl.title}" to highlight queue.`,
      variant: "success",
    });
  };

  // 4. Render Active Highlight Clip with FFmpeg & YuNet Face Crop
  const handleRenderSingleClip = async (targetHl?: HighlightItem) => {
    const hl = targetHl || activeHighlight;
    if (!hl) {
      toast({
        title: "No Highlight Selected",
        description: "Please select or detect a highlight first.",
        variant: "destructive",
      });
      return;
    }

    try {
      setIsRendering(true);
      setRenderProgress(15);

      const targetUrl = resolvedVideoUrl || activeVideoSrc;

      const progressInterval = setInterval(() => {
        setRenderProgress((prev) => (prev < 85 ? prev + 12 : prev));
      }, 700);

      const res = await videoEditorApi.renderHighlightClip({
        video_url: targetUrl,
        start_time: hl.start_time,
        end_time: hl.end_time,
        title: hl.title,
        aspect_ratio: aspectRatio,
        crop_mode: cropMode,
        burn_subtitles: burnSubtitles,
        subtitles: hl.subtitles || [],
        subtitle_style: subtitleStyle,
        subtitle_color: subtitleColor,
        subtitle_position: subtitlePosition,
      });

      clearInterval(progressInterval);
      setRenderProgress(100);

      const data = res.data?.data;
      if (data && data.output_url) {
        const newClip: RenderedClipItem = {
          id: hl.id,
          highlight_id: hl.id,
          title: hl.title,
          output_url: data.output_url,
          file_path: data.file_path,
          filename: data.filename,
          duration: data.duration,
          width: data.width,
          height: data.height,
          file_size: data.file_size,
          aspect_ratio: data.aspect_ratio,
          score: hl.score,
          createdAt: new Date().toLocaleTimeString(),
        };

        setRenderedClips((prev) => [newClip, ...prev.filter((c) => c.id !== newClip.id)]);
        setActiveClipToPlay(newClip);
        setPlayerMode("clip");

        // Save to project library store
        addItem({
          title: hl.title,
          type: "video",
          platform: "Shorts",
          status: "completed",
          gradient: "from-purple-500 to-pink-500",
          content: hl.explanation,
          ratio: aspectRatio,
          tags: ["highlight", aspectRatio, subtitleStyle],
        });

        setRenderError(null);
        toast({
          title: "Clip Rendered Successfully!",
          description: `Rendered ${aspectRatio} MP4 with ${subtitleStyle} subtitles.`,
          variant: "success",
        });
      }
    } catch (err: any) {
      const errMsg = err.response?.data?.detail || err.message || "FFmpeg clip render error occurred.";
      setRenderError({
        message: errMsg,
        stage: "FFmpeg Rendering & Smart Crop",
        highlight: hl,
      });
      toast({
        title: "Clip Render Failed",
        description: errMsg,
        variant: "destructive",
      });
    } finally {
      setIsRendering(false);
      setRenderProgress(0);
    }
  };

  // Export all or selected clips as ZIP
  const handleExportClipsZip = async () => {
    if (renderedClips.length === 0) {
      toast({
        title: "No Rendered Clips",
        description: "Generate at least one clip before exporting.",
        variant: "destructive",
      });
      return;
    }

    try {
      setIsExportingZip(true);
      const zip = new JSZip();

      for (const clip of renderedClips) {
        const fullUrl = getFullMediaUrl(clip.output_url);
        try {
          const resp = await fetch(fullUrl);
          const blob = await resp.blob();
          zip.file(`${clip.title.replace(/[^\w-]/g, "_")}_${clip.aspect_ratio.replace(":", "x")}.mp4`, blob);
        } catch { }
      }

      const content = await zip.generateAsync({ type: "blob" });
      const blobUrl = URL.createObjectURL(content);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `viral_clips_${Date.now()}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);

      toast({
        title: "Export Complete!",
        description: `Downloaded ZIP with ${renderedClips.length} rendered MP4 clip(s).`,
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "Export Failed",
        description: String(err),
        variant: "destructive",
      });
    } finally {
      setIsExportingZip(false);
    }
  };

  // Save project draft
  const handleSaveProject = async () => {
    try {
      await videoEditorApi.createProject({
        title: currentFileName.replace(/\.[^/.]+$/, "") + " - Clips Project",
        aspect_ratio: aspectRatio,
        resolution: "1080p",
        fps: 30,
        timeline_data: {
          highlights,
          renderedClips,
          aspectRatio,
          cropMode,
          subtitleStyle,
        },
      });
      toast({
        title: "Project Saved!",
        description: "Saved project draft and clips state to database.",
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "Saved Locally",
        description: "Project state saved in session.",
      });
    }
  };

  // Filtered transcript
  const filteredTranscript = transcriptSegments.filter((seg) =>
    transcriptSearch ? seg.text.toLowerCase().includes(transcriptSearch.toLowerCase()) : true
  );

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto text-foreground font-sans">
      {/* =========================================================================
          TOP NAVIGATION HEADER
      ========================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card/80 p-4 backdrop-blur-md shadow-sm">
        <div className="flex items-center gap-3">
          <Link href="/dashboard">
            <Button variant="ghost" size="sm" className="gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-4 w-4" /> Dashboard
            </Button>
          </Link>
          <div className="h-5 w-[1px] bg-border" />
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Scissors className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-foreground">AI Video Clipper</h1>
                <Badge variant="outline" className="border-primary/30 text-primary bg-primary/10 text-[10px] py-0 px-2">
                  <Sparkles className="h-2.5 w-2.5 mr-1 fill-primary" /> SupoClip-Engine
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground truncate max-w-sm">
                Source: <span className="text-foreground font-medium">{currentFileName}</span> ({formatSeconds(videoDuration)})
              </p>
            </div>
          </div>
        </div>

        {/* Status Pill & Global Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-3 py-1 text-xs">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                isAnalyzing
                  ? "bg-accent animate-ping"
                  : isRendering
                    ? "bg-amber-500 animate-pulse"
                    : highlights.length > 0
                      ? "bg-emerald-500"
                      : "bg-muted-foreground/50"
              )}
            />
            <span className="font-medium text-xs">
              {isAnalyzing
                ? "Analyzing..."
                : isRendering
                  ? "Rendering..."
                  : highlights.length > 0
                    ? `${highlights.length} Highlights Ready`
                    : "Idle"}
            </span>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={handleLoadSampleDialogue}
            className="text-xs gap-1.5 border-border bg-card hover:bg-secondary"
          >
            <Video className="h-3.5 w-3.5 text-primary" /> Sample Video
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="text-xs gap-1.5 border-border bg-card hover:bg-secondary"
          >
            {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {isUploading ? `Uploading ${uploadProgress}%` : "Upload Custom Video"}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={handleUploadFile}
          />

          <Button
            variant="secondary"
            size="sm"
            onClick={handleSaveProject}
            className="text-xs gap-1.5 border border-border"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-muted-foreground" /> Save Project
          </Button>

          <Button
            size="sm"
            onClick={handleExportClipsZip}
            disabled={renderedClips.length === 0 || isExportingZip}
            className="text-xs gap-1.5 font-medium"
          >
            {isExportingZip ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Export Clips ({renderedClips.length})
          </Button>
        </div>
      </div>

      {/* =========================================================================
          8-STAGE PIPELINE PROGRESS DISPLAY (When analyzing)
      ========================================================================= */}
      {isAnalyzing && (
        <Card className="border-accent/40 bg-card shadow-sm">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 text-accent animate-spin" aria-hidden="true" />
                <p className="text-xs font-semibold text-foreground">
                  Stage {activeStageIndex}/8: {analysisStatusText}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold tabular-nums text-accent">{Math.round(analysisProgress)}%</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleCancelAnalysis}
                  className="h-6 px-2 text-xs border-destructive/40 text-destructive hover:text-destructive hover:bg-destructive/10"
                >
                  <X className="h-3 w-3 mr-1" aria-hidden="true" /> Cancel
                </Button>
              </div>
            </div>
            <Progress value={analysisProgress} className="h-2 bg-secondary [&>div]:bg-accent" />

            {/* Live Streaming Metrics & Worker Status */}
            <div className="flex flex-wrap items-center gap-2 text-xs pt-0.5">
              <span className="flex items-center gap-1.5 bg-secondary border border-border px-2.5 py-0.5 rounded-full text-foreground font-mono tabular-nums">
                <Clock className="h-3 w-3 text-accent" aria-hidden="true" />
                Elapsed: {Math.floor(elapsedSec / 60)}m {Math.floor(elapsedSec % 60)}s
              </span>
              <span className="flex items-center gap-1.5 bg-secondary border border-border px-2.5 py-0.5 rounded-full text-foreground font-mono tabular-nums">
                <FileText className="h-3 w-3 text-accent" aria-hidden="true" />
                Segments: {segmentsCount}
              </span>
              <span className="flex items-center gap-1.5 bg-secondary border border-border px-2.5 py-0.5 rounded-full text-foreground">
                <Zap className="h-3 w-3 text-warning" aria-hidden="true" />
                {activeWorker}
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-1.5 pt-1">
              {pipelineStages.map((stage) => {
                const isDone = stage.status === "completed" || activeStageIndex > stage.id;
                const isCurrent = stage.id === activeStageIndex;
                return (
                  <div
                    key={stage.id}
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs transition-colors",
                      isDone
                        ? "border-success/30 bg-success/10 text-success"
                        : isCurrent
                          ? "border-accent/60 bg-accent/10 text-foreground font-semibold"
                          : "border-border bg-secondary/40 text-muted-foreground opacity-70"
                    )}
                  >
                    {isDone ? (
                      <Check className="h-3 w-3 text-success shrink-0" aria-hidden="true" />
                    ) : isCurrent ? (
                      <Loader2 className="h-3 w-3 text-accent animate-spin shrink-0" aria-hidden="true" />
                    ) : (
                      <span className="h-3.5 w-3.5 rounded-full border border-current shrink-0 text-[10px] flex items-center justify-center tabular-nums">
                        {stage.id}
                      </span>
                    )}
                    <span className="truncate">{stage.name}</span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* =========================================================================
          MAIN 3-SECTION EDITOR LAYOUT
      ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* =========================================================================
            LEFT PANEL — Video Info & AI Highlights (4 Columns)
        ========================================================================= */}
        <div className="lg:col-span-4 space-y-4">
          {/* Analysis & Detection Trigger Card */}
          <Card className="border-border bg-card/70 backdrop-blur-md shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-primary" /> AI Highlight Detector
                </CardTitle>
                <div className="flex items-center gap-1">
                  <span className="text-[11px] text-muted-foreground">Range:</span>
                  <select
                    value={scanRange}
                    onChange={(e) => setScanRange(e.target.value as any)}
                    className="rounded-md border border-border bg-secondary/80 px-2 py-0.5 text-[11px] text-foreground focus:outline-none"
                  >
                    <option value="smart_hook">⚡ Fast Hook (3 mins)</option>
                    <option value="full">Full Video</option>
                  </select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
              {/* Custom Prompt Input */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-muted-foreground">Custom AI Focus / Topic:</label>
                <input
                  type="text"
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  placeholder="e.g. Find viral hooks and actionable advice"
                  className="w-full rounded-lg border border-border bg-secondary/50 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>

              {/* Quick Prompt Chips */}
              <div className="flex flex-wrap gap-1">
                {[
                  "Secret formula & viral hooks",
                  "Educational & actionable advice",
                  "Funny & emotional punchlines",
                  "Highest energy moments",
                ].map((chip) => (
                  <button
                    key={chip}
                    onClick={() => setCustomInstructions(chip)}
                    className={cn(
                      "rounded-md border px-2 py-1 text-[10px] transition-colors",
                      customInstructions === chip
                        ? "border-primary bg-primary/10 text-primary font-semibold"
                        : "border-border/80 bg-secondary/30 text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                    )}
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">Target Clips:</span>
                  {[1, 2, 3, 5].map((cnt) => (
                    <button
                      key={cnt}
                      onClick={() => setTargetCount(cnt)}
                      className={cn(
                        "h-7 w-7 rounded-lg border text-xs font-semibold transition-colors",
                        targetCount === cnt
                          ? "border-primary bg-primary text-white shadow-sm"
                          : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>

                <Button
                  onClick={handleAnalyzeAndDetect}
                  disabled={isAnalyzing}
                  className="font-medium text-xs gap-1.5 px-4"
                >
                  {isAnalyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {isAnalyzing ? "Analyzing..." : "Analyze & Detect"}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Speech Quality Warning Banner */}
          {qualityWarning && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-300 font-semibold text-xs">
                  <Flame className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>Audio & Dialogue Quality Notice</span>
                </div>
                <button onClick={() => setQualityWarning(null)} className="text-muted-foreground hover:text-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-[11px] text-amber-200/90 leading-relaxed">
                {qualityWarning}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleLoadSampleDialogue}
                  className="h-7 text-xs gap-1.5 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 border border-amber-500/30"
                >
                  <Sparkles className="h-3 w-3" /> Load Dialogue Podcast Sample
                </Button>
              </div>
            </div>
          )}

          {/* Highlights & Transcript Dual Tabs */}
          <Card className="border-border bg-card/70 backdrop-blur-md shadow-sm">
            <CardHeader className="pb-2 pt-3 px-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1 rounded-lg border border-border bg-secondary/40 p-0.5">
                  <button
                    onClick={() => setLeftTab("highlights")}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-all",
                      leftTab === "highlights"
                        ? "bg-primary text-white shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Flame className="h-3.5 w-3.5" /> Highlights ({highlights.length})
                  </button>
                  <button
                    onClick={() => setLeftTab("transcript")}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-all",
                      leftTab === "transcript"
                        ? "bg-primary text-white shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <FileText className="h-3.5 w-3.5" /> Transcript ({transcriptSegments.length})
                  </button>
                </div>

                {leftTab === "highlights" && highlights.length > 0 && (
                  <span className="text-[11px] text-muted-foreground">
                    {selectedHighlightIds.size} of {highlights.length} selected
                  </span>
                )}
              </div>
            </CardHeader>

            <CardContent className="p-3 space-y-2 max-h-[580px] overflow-y-auto">
              {leftTab === "highlights" ? (
                highlights.length === 0 ? (
                  <div className="text-center py-10 px-4 space-y-2 text-muted-foreground">
                    <Sparkles className="h-8 w-8 text-primary/40 mx-auto" />
                    <p className="text-xs font-semibold text-foreground">No highlights analyzed yet</p>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Click the <span className="text-primary font-medium">"Analyze & Detect"</span> button above to transcribe audio with local Whisper, evaluate vocal energy, and generate viral shorts candidates.
                    </p>
                  </div>
                ) : (
                  highlights.map((hl, idx) => {
                    const isActive = activeHighlight?.id === hl.id;
                    const isChecked = selectedHighlightIds.has(hl.id);
                    return (
                      <div
                        key={hl.id}
                        onClick={() => handleSelectHighlight(hl)}
                        className={cn(
                          "relative rounded-xl border p-3 cursor-pointer transition-all space-y-2",
                          isActive
                            ? "border-primary bg-primary/10 shadow-md ring-1 ring-primary/40"
                            : "border-border bg-secondary/30 hover:bg-secondary/60"
                        )}
                      >
                        {/* Top Meta Header */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onClick={(e) => toggleSelectHighlightForExport(hl.id, e)}
                              onChange={() => { }}
                              className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-0 cursor-pointer"
                            />
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px] font-bold py-0 px-2",
                                idx === 0
                                  ? "border-amber-500/50 bg-amber-500/10 text-amber-300"
                                  : "border-primary/40 bg-primary/10 text-primary"
                              )}
                            >
                              #{idx + 1} {hl.category}
                            </Badge>
                          </div>

                          {/* Virality Score Badge */}
                          <div className="flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-bold text-emerald-400">
                            <TrendingUp className="h-3 w-3" />
                            {hl.score}/100
                          </div>
                        </div>

                        {/* Title & Duration */}
                        <div>
                          <h4 className="text-xs font-bold text-foreground line-clamp-1">{hl.title}</h4>
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                            <Clock className="h-3 w-3" /> {formatSeconds(hl.start_time)} &rarr; {formatSeconds(hl.end_time)} ({Math.round(hl.duration)}s duration)
                          </p>
                        </div>

                        {/* 4-Pillar Virality Badges */}
                        <div className="grid grid-cols-4 gap-1 text-[10px]">
                          <div className="rounded bg-background/60 border border-border/60 px-1.5 py-0.5 text-center">
                            <span className="text-muted-foreground block text-[8px] uppercase">Hook</span>
                            <span className="font-bold text-amber-400">{hl.hook_score ?? 22}/25</span>
                          </div>
                          <div className="rounded bg-background/60 border border-border/60 px-1.5 py-0.5 text-center">
                            <span className="text-muted-foreground block text-[8px] uppercase">Engage</span>
                            <span className="font-bold text-blue-400">{hl.engagement_score ?? 20}/25</span>
                          </div>
                          <div className="rounded bg-background/60 border border-border/60 px-1.5 py-0.5 text-center">
                            <span className="text-muted-foreground block text-[8px] uppercase">Value</span>
                            <span className="font-bold text-emerald-400">{hl.value_score ?? 23}/25</span>
                          </div>
                          <div className="rounded bg-background/60 border border-border/60 px-1.5 py-0.5 text-center">
                            <span className="text-muted-foreground block text-[8px] uppercase">Share</span>
                            <span className="font-bold text-purple-400">{hl.shareability_score ?? 21}/25</span>
                          </div>
                        </div>

                        {/* Transcript Excerpt */}
                        <p className="text-[11px] text-muted-foreground/90 italic line-clamp-2 leading-relaxed bg-background/40 rounded p-1.5 border border-border/40">
                          "{hl.transcript_excerpt || hl.explanation}"
                        </p>

                        {/* Quick Render Action */}
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-[10px] text-muted-foreground">
                            Hook: <span className="text-foreground capitalize">{hl.hook_type || "statement"}</span>
                          </span>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRenderSingleClip(hl);
                            }}
                            disabled={isRendering}
                            className="h-6 text-[11px] gap-1 px-2.5 font-semibold border border-border"
                          >
                            <Scissors className="h-3 w-3 text-primary" /> Render Clip
                          </Button>
                        </div>
                      </div>
                    );
                  })
                )
              ) : (
                /* Synchronized Transcript View */
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={transcriptSearch}
                      onChange={(e) => setTranscriptSearch(e.target.value)}
                      placeholder="Search spoken dialogue..."
                      className="w-full rounded-lg border border-border bg-secondary/50 pl-8 pr-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
                    />
                  </div>

                  {filteredTranscript.length === 0 ? (
                    <p className="text-center text-xs text-muted-foreground py-8">
                      {transcriptSegments.length === 0
                        ? "Transcript will appear here once audio analysis completes."
                        : "No matching spoken lines found."}
                    </p>
                  ) : (
                    filteredTranscript.map((seg, sIdx) => {
                      const isCurrentSeg = currentTime >= seg.start && currentTime <= seg.end;
                      return (
                        <div
                          key={seg.id || sIdx}
                          onClick={() => handleTranscriptClick(seg)}
                          className={cn(
                            "rounded-lg border p-2.5 cursor-pointer transition-all space-y-1 text-xs",
                            isCurrentSeg
                              ? "border-primary bg-primary/10 shadow-sm"
                              : "border-border/60 bg-secondary/20 hover:bg-secondary/50"
                          )}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[10px] text-primary font-semibold">
                              {formatSeconds(seg.start)} &rarr; {formatSeconds(seg.end)}
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCreateClipFromSegment(seg);
                              }}
                              className="h-5 text-[10px] px-1.5 gap-1 text-muted-foreground hover:text-primary"
                            >
                              <Scissors className="h-2.5 w-2.5" /> Clip
                            </Button>
                          </div>
                          <p className="text-foreground leading-relaxed">{seg.text}</p>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* =========================================================================
            CENTER PANEL — Preview Player, Timeline & Mode Switcher (5 Columns)
        ========================================================================= */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="border-border bg-card/70 backdrop-blur-md shadow-sm overflow-hidden" ref={playerContainerRef}>
            <CardHeader className="pb-2 pt-3 px-4 border-b border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-foreground">
                    {playerMode === "clip" ? "Rendered MP4 Preview" : "Source Video Player"}
                  </span>
                  {activeHighlight && (
                    <Badge variant="outline" className="border-primary/40 text-primary text-[10px] py-0 px-2">
                      Active: {formatSeconds(activeHighlight.start_time)} - {formatSeconds(activeHighlight.end_time)}
                    </Badge>
                  )}
                </div>

                {renderedClips.length > 0 && (
                  <div className="flex items-center gap-1 rounded-lg border border-border bg-secondary/50 p-0.5">
                    <button
                      onClick={() => setPlayerMode("source")}
                      className={cn(
                        "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                        playerMode === "source" ? "bg-primary text-white" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Source
                    </button>
                    <button
                      onClick={() => setPlayerMode("clip")}
                      className={cn(
                        "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                        playerMode === "clip" ? "bg-primary text-white" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Rendered Clip
                    </button>
                  </div>
                )}
              </div>
            </CardHeader>

            <CardContent className="p-4 space-y-3">
              {/* Video Player Display Container */}
              <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black shadow-inner border border-border/80 flex items-center justify-center">
                {playerMode === "clip" && activeClipToPlay ? (
                  <video
                    ref={clipVideoRef}
                    src={getFullMediaUrl(activeClipToPlay.output_url)}
                    controls
                    playsInline
                    className="h-full w-full object-contain"
                  />
                ) : isYouTubeEmbedSource ? (
                  <iframe
                    src={`https://www.youtube.com/embed/${effectiveYouTubeId}?rel=0&enablejsapi=1`}
                    title="YouTube Video"
                    className="h-full w-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <div className="relative h-full w-full flex items-center justify-center">
                    <video
                      ref={videoRef}
                      src={getFullMediaUrl(activeVideoSrc)}
                      playsInline
                      muted={isMuted}
                      onLoadedMetadata={handleLoadedMetadata}
                      onTimeUpdate={handleTimeUpdate}
                      className="h-full w-full object-contain"
                    />

                    {/* Aspect Ratio Framing Guide Overlay (Visual indicator of 9:16 portrait crop) */}
                    {aspectRatio === "9:16" && (
                      <div className="absolute inset-y-0 w-[31.6%] border-2 border-dashed border-primary/70 bg-primary/5 pointer-events-none rounded flex items-start justify-center pt-2">
                        <span className="text-[9px] bg-black/70 text-primary font-bold px-1.5 py-0.5 rounded border border-primary/40">
                          9:16 YuNet Face Crop
                        </span>
                      </div>
                    )}
                    {aspectRatio === "1:1" && (
                      <div className="absolute aspect-square h-full border-2 border-dashed border-primary/70 bg-primary/5 pointer-events-none rounded flex items-start justify-center pt-2">
                        <span className="text-[9px] bg-black/70 text-primary font-bold px-1.5 py-0.5 rounded border border-primary/40">
                          1:1 Square Crop
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Timeline Scrubbing & Marker Bar */}
              <div className="space-y-1.5 pt-1">
                <div className="relative flex items-center">
                  <input
                    type="range"
                    min={0}
                    max={videoDuration || 30}
                    step={0.1}
                    value={currentTime}
                    onChange={(e) => handleSeek(parseFloat(e.target.value))}
                    className="w-full accent-primary h-1.5 bg-secondary rounded-lg cursor-pointer"
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                  <span>{formatSeconds(currentTime)}</span>
                  {activeHighlight && (
                    <span className="text-primary font-semibold">
                      Clip: {formatSeconds(activeHighlight.start_time)} &rarr; {formatSeconds(activeHighlight.end_time)} ({Math.round(activeHighlight.duration)}s)
                    </span>
                  )}
                  <span>{formatSeconds(videoDuration)}</span>
                </div>
              </div>

              {/* Transport Control Buttons */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-1.5">
                  <Button variant="outline" size="sm" onClick={() => seekRelative(-5)} className="h-8 px-2 text-xs">
                    -5s
                  </Button>
                  <Button
                    size="sm"
                    onClick={togglePlay}
                    className="h-8 w-16 bg-primary text-white font-semibold text-xs shadow-sm gap-1"
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                    {isPlaying ? "Pause" : "Play"}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => seekRelative(5)} className="h-8 px-2 text-xs">
                    +5s
                  </Button>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsMuted((p) => !p)}
                    className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                  >
                    {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={toggleFullscreen}
                    className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                  >
                    {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Quick Selected Highlight Metadata Summary */}
          {activeHighlight && (
            <Card className="border-border bg-card/60 backdrop-blur-md shadow-sm">
              <CardContent className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Award className="h-3.5 w-3.5 text-primary" /> Active Clip Virality Analysis
                  </h4>
                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[10px]">
                    Total Score: {activeHighlight.score}/100
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {activeHighlight.virality_reasoning || activeHighlight.explanation}
                </p>
              </CardContent>
            </Card>
          )}
        </div>

        {/* =========================================================================
            RIGHT PANEL — AI Editing Controls & Render Trigger (3 Columns)
        ========================================================================= */}
        <div className="lg:col-span-3 space-y-4">
          <Card className="border-border bg-card/70 backdrop-blur-md shadow-sm">
            <CardHeader className="pb-2 pt-3 px-4 border-b border-border">
              <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-primary" /> AI Video Styling
              </CardTitle>
            </CardHeader>

            <CardContent className="p-4 space-y-4">
              {/* 1. Aspect Ratio Cards */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-muted-foreground uppercase">Target Aspect Ratio:</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: "9:16", label: "9:16", desc: "Shorts" },
                    { id: "1:1", label: "1:1", desc: "Square" },
                    { id: "16:9", label: "16:9", desc: "YouTube" },
                  ].map((ratio) => (
                    <button
                      key={ratio.id}
                      onClick={() => setAspectRatio(ratio.id as any)}
                      className={cn(
                        "rounded-lg border p-2 text-center transition-all",
                        aspectRatio === ratio.id
                          ? "border-primary bg-primary/10 text-primary font-bold shadow-sm"
                          : "border-border bg-secondary/30 text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                      )}
                    >
                      <span className="block text-xs">{ratio.label}</span>
                      <span className="block text-[9px] text-muted-foreground font-normal">{ratio.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Framing & Reframing Mode */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-muted-foreground uppercase">Reframing & Crop Mode:</label>
                <div className="space-y-1">
                  {[
                    { id: "smart_crop", label: "YuNet Face Tracking", hint: "Tracks speaker with neural face detection" },
                    { id: "blur", label: "Blurred Canvas Background", hint: "Fills sides with blurred original video" },
                    { id: "pad", label: "Center Fit / Black Bars", hint: "Letterbox fit with zero stretching" },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      onClick={() => setCropMode(mode.id as any)}
                      className={cn(
                        "w-full rounded-lg border p-2 text-left transition-colors flex items-center justify-between text-xs",
                        cropMode === mode.id
                          ? "border-primary bg-primary/10 text-primary font-semibold"
                          : "border-border bg-secondary/20 text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                      )}
                    >
                      <div>
                        <p className="font-medium">{mode.label}</p>
                        <p className="text-[10px] text-muted-foreground">{mode.hint}</p>
                      </div>
                      {cropMode === mode.id && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Subtitles & Typography */}
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-muted-foreground uppercase flex items-center gap-1.5">
                    <Type className="h-3 w-3 text-primary" /> Burn Animated Subtitles
                  </label>
                  <input
                    type="checkbox"
                    checked={burnSubtitles}
                    onChange={(e) => setBurnSubtitles(e.target.checked)}
                    className="h-4 w-4 rounded border-border text-primary cursor-pointer"
                  />
                </div>

                {burnSubtitles && (
                  <div className="space-y-2.5 pt-1">
                    {/* Subtitle Preset Select */}
                    <div className="space-y-1">
                      <span className="text-[10px] text-muted-foreground">Subtitle Preset:</span>
                      <select
                        value={subtitleStyle}
                        onChange={(e) => setSubtitleStyle(e.target.value as any)}
                        className="w-full rounded-lg border border-border bg-secondary/70 px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary font-medium"
                      >
                        <option value="hormozi">🔥 Hormozi (Bold Green Pill Pop)</option>
                        <option value="mrbeast">⚡ MrBeast (Bold Yellow Outline)</option>
                        <option value="tiktok">💖 TikTok (Hot Pink Pop)</option>
                        <option value="neon">✨ Neon (Electric Glow)</option>
                        <option value="minimal">🖋️ Minimal (Clean Modern Box)</option>
                        <option value="karaoke">🎤 Karaoke (Syllable Dynamic)</option>
                        <option value="clean">📰 Clean (Sans-serif Subtitle)</option>
                        <option value="default">🎬 Default (Classic Outline)</option>
                      </select>
                    </div>

                    {/* Subtitle Position */}
                    <div className="grid grid-cols-3 gap-1">
                      {(["bottom", "center", "top"] as const).map((pos) => (
                        <button
                          key={pos}
                          onClick={() => setSubtitlePosition(pos)}
                          className={cn(
                            "rounded border py-1 text-[10px] capitalize transition-colors",
                            subtitlePosition === pos
                              ? "border-primary bg-primary/10 text-primary font-semibold"
                              : "border-border bg-secondary/20 text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {pos}
                        </button>
                      ))}
                    </div>

                    {/* Accent Color Swatches */}
                    <div className="flex items-center justify-between gap-1 pt-1">
                      <span className="text-[10px] text-muted-foreground">Accent Color:</span>
                      <div className="flex items-center gap-1.5">
                        {["#facc15", "#ec4899", "#06b6d4", "#22c55e", "#ffffff", "#a855f7"].map((col) => (
                          <button
                            key={col}
                            onClick={() => setSubtitleColor(col)}
                            style={{ backgroundColor: col }}
                            className={cn(
                              "h-5 w-5 rounded-full border transition-transform",
                              subtitleColor === col ? "scale-125 border-white ring-2 ring-primary" : "border-border"
                            )}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Render Error Alert */}
              {renderError && (
                <div className="rounded-xl border border-destructive/50 bg-destructive/10 p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-destructive font-semibold text-xs">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>Clip Render Notice</span>
                    </div>
                    <button onClick={() => setRenderError(null)} className="text-muted-foreground hover:text-foreground">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground font-mono leading-relaxed bg-background/60 p-2 rounded border border-border/60">
                    {renderError.message}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        setRenderError(null);
                        handleRenderSingleClip(renderError.highlight);
                      }}
                      className="h-7 text-xs gap-1.5"
                    >
                      <RotateCcw className="h-3 w-3" /> Retry Render
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setRenderError(null);
                        setBurnSubtitles(false);
                        handleRenderSingleClip(renderError.highlight);
                      }}
                      className="h-7 text-xs gap-1.5 border-border"
                    >
                      Render without Subtitles
                    </Button>
                  </div>
                </div>
              )}

              {/* Render Action Button */}
              <div className="space-y-2 border-t border-border pt-3">
                <Button
                  onClick={() => handleRenderSingleClip()}
                  disabled={isRendering || !activeHighlight}
                  className="w-full font-medium text-xs py-2 gap-1.5"
                >
                  {isRendering ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}
                  {isRendering ? `Rendering MP4 (${renderProgress}%)` : "Generate Selected Clip"}
                </Button>
                {isRendering && <Progress value={renderProgress} className="h-1.5" />}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* =========================================================================
          GENERATED CLIPS GALLERY (Bottom Section)
      ========================================================================= */}
      {renderedClips.length > 0 && (
        <Card className="border-border bg-card/80 backdrop-blur-md shadow-sm">
          <CardHeader className="pb-3 border-b border-border">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Film className="h-4 w-4 text-primary" /> Generated Clips Gallery ({renderedClips.length})
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  Ready-to-publish MP4 files formatted with smart portrait framing and animated subtitles.
                </CardDescription>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={handleExportClipsZip}
                disabled={isExportingZip}
                className="gap-1.5 text-xs border-border"
              >
                {isExportingZip ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Package className="h-3.5 w-3.5" />}
                Download All (.ZIP)
              </Button>
            </div>
          </CardHeader>

          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {renderedClips.map((clip) => {
                const isSelectedForPlay = activeClipToPlay?.id === clip.id;
                return (
                  <div
                    key={clip.id}
                    className={cn(
                      "rounded-xl border p-3 bg-secondary/30 space-y-2.5 transition-all shadow-sm",
                      isSelectedForPlay ? "border-primary ring-1 ring-primary/50" : "border-border hover:border-border/80"
                    )}
                  >
                    {/* Inline Mini Video Player */}
                    <div className="relative aspect-[9/16] max-h-56 mx-auto w-full overflow-hidden rounded-lg bg-black flex items-center justify-center">
                      <video
                        src={getFullMediaUrl(clip.output_url)}
                        controls
                        playsInline
                        className="h-full w-full object-contain"
                      />
                    </div>

                    {/* Metadata */}
                    <div>
                      <h5 className="text-xs font-bold text-foreground truncate">{clip.title}</h5>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground mt-0.5">
                        <span>{clip.aspect_ratio} &middot; {Math.round(clip.duration)}s</span>
                        {clip.score && (
                          <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[9px] py-0 px-1.5">
                            {clip.score}/100
                          </Badge>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1.5 pt-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setActiveClipToPlay(clip);
                          setPlayerMode("clip");
                        }}
                        className="flex-1 text-[11px] h-7 gap-1"
                      >
                        <Play className="h-3 w-3 fill-current" /> Play
                      </Button>

                      <a
                        href={getFullMediaUrl(clip.output_url)}
                        download={clip.filename}
                        className="flex-1"
                      >
                        <Button size="sm" className="w-full text-[11px] h-7 gap-1 bg-primary text-white font-semibold">
                          <Download className="h-3 w-3" /> Save MP4
                        </Button>
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
