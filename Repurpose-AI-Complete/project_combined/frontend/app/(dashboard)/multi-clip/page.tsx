"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Clapperboard,
  Copy,
  Download,
  Film,
  GripVertical,
  Loader2,
  Music,
  Plus,
  Subtitles,
  Trash2,
  Type,
  UploadCloud,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { multiClipApi } from "@/lib/api";
import { PublishVideoButton } from "@/components/shared/publish-button";

type ClipItem = {
  id: string;
  name: string;
  url: string;
  thumbnail_url?: string;
  duration: number;
  width: number;
  height: number;
  fps?: number;
  trim_start: number;
  trim_end: number;
  volume: number;
  muted: boolean;
};

type SubtitleRow = {
  id: string;
  start: number;
  end: number;
  text: string;
};

type OverlayRow = {
  id: string;
  text: string;
  role: "title" | "subtitle" | "custom";
  font_size: number;
  color: string;
  bg_color: string;
  bg_opacity: number;
  position: "top" | "center" | "bottom";
  start_time: number;
  end_time: number;
};

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8001/api/v1").replace(/\/api\/v1\/?$/, "");
const mediaSrc = (url?: string) => (!url ? "" : url.startsWith("http") ? url : `${API_BASE}${url}`);

export default function MultiClipCreatorPage() {
  const { toast } = useToast();
  const clipInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const introInputRef = useRef<HTMLInputElement>(null);
  const outroInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState("My Long Video Project");
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);

  // Transition
  const [transitionType, setTransitionType] = useState<"cut" | "fade_in" | "fade_out" | "cross_dissolve" | "fade_to_black">("cross_dissolve");
  const [transitionDur, setTransitionDur] = useState(0.5);

  // Background Music
  const [musicUrl, setMusicUrl] = useState("");
  const [musicName, setMusicName] = useState("");
  const [musicVolume, setMusicVolume] = useState(0.3);
  const [originalVolume, setOriginalVolume] = useState(1.0);
  const [musicFadeIn, setMusicFadeIn] = useState(1.0);
  const [musicFadeOut, setMusicFadeOut] = useState(1.5);
  const [musicLoop, setMusicLoop] = useState(true);

  // Intro / Outro
  const [introEnabled, setIntroEnabled] = useState(false);
  const [introText, setIntroText] = useState("Welcome to the Video");
  const [introUrl, setIntroUrl] = useState("");
  const [introDur, setIntroDur] = useState(3);
  const [outroEnabled, setOutroEnabled] = useState(false);
  const [outroText, setOutroText] = useState("Thanks for Watching!");
  const [outroUrl, setOutroUrl] = useState("");
  const [outroDur, setOutroDur] = useState(3);

  // Subtitles
  const [subEnabled, setSubEnabled] = useState(false);
  const [subBurnIn, setSubBurnIn] = useState(true);
  const [subFontSize, setSubFontSize] = useState(22);
  const [subPos, setSubPos] = useState<"bottom" | "center" | "top">("bottom");
  const [subtitles, setSubtitles] = useState<SubtitleRow[]>([]);
  const [transcribing, setTranscribing] = useState(false);
  const [srtDownloadUrl, setSrtDownloadUrl] = useState("");

  // Text Overlays
  const [overlays, setOverlays] = useState<OverlayRow[]>([]);

  // Export settings
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16" | "1:1">("16:9");
  const [resolution, setResolution] = useState<"720p" | "1080p">("1080p");
  const [fps, setFps] = useState(30);

  // Render job
  const [rendering, setRendering] = useState(false);
  const [jobProgress, setJobProgress] = useState(0);
  const [jobMessage, setJobMessage] = useState("");
  const [jobError, setJobError] = useState("");
  const [outputUrl, setOutputUrl] = useState("");
  const [downloadUrl, setDownloadUrl] = useState("");
  const [outputMeta, setOutputMeta] = useState<any>(null);

  const selectedClip = useMemo(() => clips.find((c) => c.id === selectedId) || clips[0] || null, [clips, selectedId]);

  const totalDuration = useMemo(() => {
    const clipSum = clips.reduce((acc, c) => acc + Math.max(0.2, c.trim_end - c.trim_start), 0);
    const introD = introEnabled ? introDur : 0;
    const outroD = outroEnabled ? outroDur : 0;
    const overlap = transitionType === "cross_dissolve" && clips.length > 1 ? (clips.length - 1) * transitionDur : 0;
    return Math.max(0, clipSum + introD + outroD - overlap);
  }, [clips, introEnabled, introDur, outroEnabled, outroDur, transitionType, transitionDur]);

  const estFileSizeMB = useMemo(() => {
    const mbps = resolution === "1080p" ? 4.2 : 2.1;
    return ((totalDuration * mbps) / 8).toFixed(1);
  }, [totalDuration, resolution]);

  async function handleClipUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    if (clips.length + files.length > 20) {
      toast({ title: "Clip limit reached", description: "You can add up to 20 clips per project.", variant: "destructive" });
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append("files", f));
      const res = await multiClipApi.uploadClips(fd);
      const uploaded: ClipItem[] = (res.data?.data || [])
        .filter((item: any) => item.kind === "video")
        .map((item: any) => ({
          id: item.id,
          name: item.name,
          url: item.url,
          thumbnail_url: item.thumbnail_url,
          duration: Number(item.duration || 0),
          width: Number(item.width || 0),
          height: Number(item.height || 0),
          fps: Number(item.fps || 30),
          trim_start: 0,
          trim_end: Math.max(0.2, Number(item.duration || 1)),
          volume: 1.0,
          muted: false,
        }));
      setClips((prev) => {
        const next = [...prev, ...uploaded];
        if (!selectedId && next[0]) setSelectedId(next[0].id);
        return next;
      });
      toast({ title: "Clips uploaded", description: `Added ${uploaded.length} clip(s) to timeline.` });
    } catch (err: any) {
      toast({ title: "Upload failed", description: err?.response?.data?.detail || err?.message || "Error", variant: "destructive" });
    } finally {
      setUploading(false);
    }
  }

  async function handleAuxUpload(file: File | undefined, target: "music" | "intro" | "outro") {
    if (!file) return;
    const fd = new FormData();
    fd.append("files", file);
    try {
      const res = await multiClipApi.uploadClips(fd);
      const item = res.data?.data?.[0];
      if (!item) return;
      if (target === "music") {
        setMusicUrl(item.url);
        setMusicName(item.name);
      } else if (target === "intro") {
        setIntroUrl(item.url);
        setIntroEnabled(true);
      } else {
        setOutroUrl(item.url);
        setOutroEnabled(true);
      }
      toast({ title: "Uploaded", description: `${item.name} attached.` });
    } catch (err: any) {
      toast({ title: "Upload failed", description: err?.response?.data?.detail || err?.message, variant: "destructive" });
    }
  }

  function updateClip(id: string, patch: Partial<ClipItem>) {
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function duplicateClip(id: string) {
    setClips((prev) => {
      if (prev.length >= 20) return prev;
      const idx = prev.findIndex((c) => c.id === id);
      if (idx === -1) return prev;
      const copy = { ...prev[idx], id: `${prev[idx].id}_copy_${Date.now()}`, name: `${prev[idx].name} (Copy)` };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  }

  function removeClip(id: string) {
    setClips((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (selectedId === id) setSelectedId(next[0]?.id || null);
      return next;
    });
  }

  function handleDrop(targetIdx: number) {
    if (dragIdx === null || dragIdx === targetIdx) return;
    setClips((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setDragIdx(null);
  }

  async function handleGenerateSubtitles() {
    if (!selectedClip) {
      toast({ title: "Select a clip first", description: "Upload and select a clip to transcribe with local Whisper." });
      return;
    }
    setTranscribing(true);
    try {
      const res = await multiClipApi.transcribe(selectedClip.url);
      const items: SubtitleRow[] = res.data?.data?.items || [];
      setSubtitles(items);
      setSubEnabled(items.length > 0);
      toast({ title: "Subtitles generated", description: `Found ${items.length} segment(s) via local Whisper.` });
    } catch (err: any) {
      toast({ title: "Transcription failed", description: err?.response?.data?.detail || err?.message, variant: "destructive" });
    } finally {
      setTranscribing(false);
    }
  }

  async function handleDownloadSrt() {
    if (subtitles.length === 0) return;
    try {
      const res = await multiClipApi.exportSrt(subtitles, title.replace(/\s+/g, "_").toLowerCase());
      const dl = res.data?.data?.download_url;
      if (dl) {
        setSrtDownloadUrl(dl);
        window.open(`${API_BASE}${dl}`, "_blank");
      }
    } catch (err: any) {
      toast({ title: "SRT export failed", description: err?.message, variant: "destructive" });
    }
  }

  function addOverlay(role: "title" | "subtitle" | "custom") {
    setOverlays((prev) => [
      ...prev,
      {
        id: `ov_${Date.now()}`,
        text: role === "title" ? title : role === "subtitle" ? "Created with Repurpose.ai" : "Custom Overlay",
        role,
        font_size: role === "title" ? 48 : 32,
        color: "#FFFFFF",
        bg_color: "#000000",
        bg_opacity: 0.55,
        position: role === "title" ? "top" : role === "subtitle" ? "bottom" : "center",
        start_time: 0,
        end_time: Math.max(2, Math.min(5, totalDuration || 4)),
      },
    ]);
  }

  async function handleRender() {
    if (clips.length < 2) {
      toast({ title: "Add at least 2 clips", description: "Upload 2–20 short clips to combine into a long video.", variant: "destructive" });
      return;
    }
    setRendering(true);
    setJobError("");
    setJobProgress(5);
    setJobMessage("Starting FFmpeg render...");
    setOutputUrl("");
    setDownloadUrl("");
    setOutputMeta(null);

    try {
      const payload = {
        title,
        clips: clips.map((c) => ({
          id: c.id,
          url: c.url,
          name: c.name,
          trim_start: c.trim_start,
          trim_end: c.trim_end,
          volume: c.volume,
          muted: c.muted,
          duration: c.duration,
        })),
        transition: { type: transitionType, duration: transitionDur },
        music: {
          url: musicUrl || null,
          volume: musicVolume,
          original_volume: originalVolume,
          fade_in: musicFadeIn,
          fade_out: musicFadeOut,
          loop: musicLoop,
        },
        subtitles: {
          enabled: subEnabled && subtitles.length > 0,
          burn_in: subBurnIn,
          items: subtitles,
          font_size: subFontSize,
          position: subPos,
        },
        overlays,
        intro: { enabled: introEnabled, media_url: introUrl || null, text: introText, duration: introDur, transition: "fade" },
        outro: { enabled: outroEnabled, media_url: outroUrl || null, text: outroText, duration: outroDur, transition: "fade" },
        export: { aspect_ratio: aspectRatio, resolution, fps, crf: 23 },
      };

      const startRes = await multiClipApi.render(payload);
      const jobId = startRes.data?.data?.job_id;
      if (!jobId) throw new Error("No job_id returned from backend.");

      const poll = async () => {
        const res = await multiClipApi.getJob(jobId);
        const st = res.data?.data;
        if (!st) return;
        setJobProgress(st.progress || 0);
        setJobMessage(st.message || st.stage || "Rendering...");
        if (st.status === "completed") {
          setOutputUrl(st.output_url || "");
          setDownloadUrl(st.download_url || "");
          if (st.srt_url) setSrtDownloadUrl(st.srt_url);
          setOutputMeta(st.metadata || null);
          setRendering(false);
          toast({ title: "Video ready!", description: "Final long video rendered and verified via FFprobe." });
          return;
        }
        if (st.status === "failed") {
          setJobError(st.error || "FFmpeg render failed.");
          setRendering(false);
          return;
        }
        setTimeout(poll, 1200);
      };
      setTimeout(poll, 800);
    } catch (err: any) {
      setJobError(err?.response?.data?.detail || err?.message || "Render failed.");
      setRendering(false);
    }
  }

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-primary">100% Free Local FFmpeg • Open-Source Pipeline</p>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Clapperboard className="h-6 w-6 text-primary" />
            AI Video Editor — Multi-Clip to Long Video
          </h1>
          <p className="text-sm text-muted-foreground">
            Upload 2–20 short clips, arrange on the timeline, trim, add transitions, music, Whisper subtitles, intro/outro, and export MP4.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} className="w-56" placeholder="Project title" />
          <Button onClick={handleRender} disabled={rendering || clips.length < 2}>
            {rendering ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Film className="mr-2 h-4 w-4" />}
            Generate Final Video
          </Button>
        </div>
      </div>

      {/* Top row: Upload & Timeline + Preview */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base">1. Upload Clips ({clips.length}/20)</CardTitle>
                  <CardDescription>MP4, MOV, MKV, WEBM supported • Source clips preserved untouched</CardDescription>
                </div>
                <Button size="sm" variant="outline" onClick={() => clipInputRef.current?.click()} disabled={uploading}>
                  {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UploadCloud className="mr-2 h-4 w-4" />}
                  Add Clips
                </Button>
                <input ref={clipInputRef} type="file" multiple accept="video/*" className="hidden" onChange={(e) => handleClipUpload(e.target.files)} />
              </div>
            </CardHeader>
            <CardContent>
              {clips.length === 0 ? (
                <button
                  type="button"
                  onClick={() => clipInputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center rounded-lg border border-dashed border-border py-10 text-center hover:bg-secondary/40 transition-colors"
                >
                  <UploadCloud className="h-8 w-8 text-muted-foreground mb-2" />
                  <p className="text-sm font-medium">Click to upload 2–20 short clips</p>
                  <p className="text-xs text-muted-foreground mt-1">FFprobe automatically inspects duration, resolution & codecs</p>
                </button>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
                    <span>Drag rows to reorder timeline</span>
                    <span>Estimated total: <strong className="text-foreground">{totalDuration.toFixed(1)}s</strong></span>
                  </div>
                  {clips.map((clip, idx) => (
                    <div
                      key={clip.id}
                      draggable
                      onDragStart={() => setDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleDrop(idx)}
                      onClick={() => setSelectedId(clip.id)}
                      className={`flex items-center gap-3 rounded-lg border p-2.5 cursor-pointer transition-colors ${
                        selectedClip?.id === clip.id ? "border-primary bg-primary/5" : "border-border hover:bg-secondary/30"
                      }`}
                    >
                      <GripVertical className="h-4 w-4 text-muted-foreground shrink-0 cursor-grab" />
                      {clip.thumbnail_url ? (
                        <img src={mediaSrc(clip.thumbnail_url)} alt={clip.name} className="h-12 w-20 rounded object-cover shrink-0 bg-black" />
                      ) : (
                        <div className="flex h-12 w-20 items-center justify-center rounded bg-secondary shrink-0">
                          <Film className="h-4 w-4 text-muted-foreground" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">{idx + 1}. {clip.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {clip.width}×{clip.height} • {clip.duration.toFixed(1)}s • Trim: {clip.trim_start.toFixed(1)}s–{clip.trim_end.toFixed(1)}s
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); updateClip(clip.id, { muted: !clip.muted }); }}>
                          {clip.muted ? <VolumeX className="h-3.5 w-3.5 text-destructive" /> : <Volume2 className="h-3.5 w-3.5" />}
                        </Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); duplicateClip(clip.id); }}>
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={(e) => { e.stopPropagation(); removeClip(clip.id); }}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {selectedClip && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">2. Trim & Audio — {selectedClip.name}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div>
                  <Label className="text-xs">Trim Start (s)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={Math.max(0, selectedClip.trim_end - 0.2)}
                    step={0.1}
                    value={selectedClip.trim_start}
                    onChange={(e) => updateClip(selectedClip.id, { trim_start: Math.max(0, Number(e.target.value)) })}
                  />
                </div>
                <div>
                  <Label className="text-xs">Trim End (s)</Label>
                  <Input
                    type="number"
                    min={selectedClip.trim_start + 0.2}
                    max={selectedClip.duration}
                    step={0.1}
                    value={selectedClip.trim_end}
                    onChange={(e) => updateClip(selectedClip.id, { trim_end: Math.min(selectedClip.duration, Number(e.target.value)) })}
                  />
                </div>
                <div>
                  <Label className="text-xs">Clip Volume ({Math.round(selectedClip.volume * 100)}%)</Label>
                  <Input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={selectedClip.volume}
                    onChange={(e) => updateClip(selectedClip.id, { volume: Number(e.target.value) })}
                  />
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Preview & Render status */}
        <div className="space-y-4 lg:col-span-5">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{outputUrl ? "Final Rendered Video" : "3. Clip Preview"}</CardTitle>
              <CardDescription>{outputUrl ? "Verified via FFprobe" : selectedClip ? selectedClip.name : "Upload clips to preview"}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {outputUrl ? (
                <video controls src={mediaSrc(outputUrl)} className="w-full rounded-lg bg-black max-h-[300px]" />
              ) : selectedClip ? (
                <video controls src={mediaSrc(selectedClip.url)} className="w-full rounded-lg bg-black max-h-[300px]" />
              ) : (
                <div className="flex h-48 items-center justify-center rounded-lg bg-secondary/50 text-xs text-muted-foreground">
                  No clip selected
                </div>
              )}

              {(rendering || jobProgress > 0) && (
                <div className="space-y-1.5 pt-2">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">{jobMessage}</span>
                    <span className="font-mono">{jobProgress}%</span>
                  </div>
                  <Progress value={jobProgress} />
                </div>
              )}

              {jobError && <p className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">{jobError}</p>}

              {outputUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="text-xs">
                    <p className="font-medium text-emerald-400">Ready to download</p>
                    {outputMeta && (
                      <p className="text-muted-foreground">
                        {outputMeta.width}×{outputMeta.height} • {Number(outputMeta.duration).toFixed(1)}s • {(outputMeta.file_size / 1048576).toFixed(2)} MB
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {srtDownloadUrl && (
                      <Button size="sm" variant="outline" asChild>
                        <a href={`${API_BASE}${srtDownloadUrl}`} download>SRT</a>
                      </Button>
                    )}
                    <Button size="sm" asChild>
                      <a href={`${API_BASE}${downloadUrl}`} download>
                        <Download className="mr-1.5 h-3.5 w-3.5" />
                        Download MP4
                      </a>
                    </Button>
                    <PublishVideoButton
                      videoUrl={mediaSrc(outputUrl)}
                      filename={`${title.replace(/\s+/g, "_").toLowerCase() || "long_video"}.mp4`}
                      title={title}
                      duration={outputMeta?.duration ? Number(outputMeta.duration) : totalDuration}
                      source="multi-clip"
                      label="Publish Video"
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Settings Tabs: Transitions, Music, Subtitles, Overlays, Intro/Outro, Export */}
      <Tabs defaultValue="transitions" className="w-full">
        <TabsList className="grid w-full grid-cols-3 sm:grid-cols-6">
          <TabsTrigger value="transitions">Transitions</TabsTrigger>
          <TabsTrigger value="music"><Music className="mr-1 h-3.5 w-3.5" />Music</TabsTrigger>
          <TabsTrigger value="subtitles"><Subtitles className="mr-1 h-3.5 w-3.5" />Subtitles</TabsTrigger>
          <TabsTrigger value="overlays"><Type className="mr-1 h-3.5 w-3.5" />Overlays</TabsTrigger>
          <TabsTrigger value="cards">Intro/Outro</TabsTrigger>
          <TabsTrigger value="export">Export</TabsTrigger>
        </TabsList>

        <TabsContent value="transitions">
          <Card>
            <CardContent className="grid gap-4 pt-5 sm:grid-cols-2">
              <div>
                <Label>Transition Type</Label>
                <Select value={transitionType} onValueChange={(v: any) => setTransitionType(v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cut">Direct Cut</SelectItem>
                    <SelectItem value="fade_in">Fade In</SelectItem>
                    <SelectItem value="fade_out">Fade Out</SelectItem>
                    <SelectItem value="cross_dissolve">Cross Dissolve</SelectItem>
                    <SelectItem value="fade_to_black">Fade to Black</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Duration ({transitionDur.toFixed(1)}s)</Label>
                <Input type="range" min={0.1} max={3.0} step={0.1} value={transitionDur} onChange={(e) => setTransitionDur(Number(e.target.value))} />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="music">
          <Card>
            <CardContent className="space-y-4 pt-5">
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="outline" onClick={() => musicInputRef.current?.click()}>
                  <UploadCloud className="mr-2 h-4 w-4" />Upload Background Music
                </Button>
                <input ref={musicInputRef} type="file" accept="audio/*" className="hidden" onChange={(e) => handleAuxUpload(e.target.files?.[0], "music")} />
                <span className="text-xs text-muted-foreground">{musicName || "No music uploaded"}</span>
              </div>
              {musicUrl && <audio controls src={mediaSrc(musicUrl)} className="w-full h-9" />}
              <div className="grid gap-4 sm:grid-cols-4">
                <div>
                  <Label className="text-xs">Music Vol ({Math.round(musicVolume * 100)}%)</Label>
                  <Input type="range" min={0} max={2} step={0.05} value={musicVolume} onChange={(e) => setMusicVolume(Number(e.target.value))} />
                </div>
                <div>
                  <Label className="text-xs">Original Audio ({Math.round(originalVolume * 100)}%)</Label>
                  <Input type="range" min={0} max={2} step={0.05} value={originalVolume} onChange={(e) => setOriginalVolume(Number(e.target.value))} />
                </div>
                <div>
                  <Label className="text-xs">Fade In (s)</Label>
                  <Input type="number" min={0} max={10} step={0.5} value={musicFadeIn} onChange={(e) => setMusicFadeIn(Number(e.target.value))} />
                </div>
                <div>
                  <Label className="text-xs">Fade Out (s)</Label>
                  <Input type="number" min={0} max={10} step={0.5} value={musicFadeOut} onChange={(e) => setMusicFadeOut(Number(e.target.value))} />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Switch checked={musicLoop} onCheckedChange={setMusicLoop} />
                <Label className="text-xs">Loop background music to match full video length</Label>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="subtitles">
          <Card>
            <CardContent className="space-y-4 pt-5">
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" onClick={handleGenerateSubtitles} disabled={transcribing || !selectedClip}>
                  {transcribing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Subtitles className="mr-2 h-4 w-4" />}
                  Auto-Generate (Local Whisper)
                </Button>
                <Button size="sm" variant="outline" onClick={handleDownloadSrt} disabled={subtitles.length === 0}>
                  <Download className="mr-2 h-4 w-4" />Download SRT
                </Button>
                <div className="flex items-center gap-2 ml-auto">
                  <Switch checked={subEnabled} onCheckedChange={setSubEnabled} />
                  <Label className="text-xs">Enable</Label>
                  <Switch checked={subBurnIn} onCheckedChange={setSubBurnIn} />
                  <Label className="text-xs">Burn-in</Label>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label className="text-xs">Font Size</Label>
                  <Input type="number" min={12} max={60} value={subFontSize} onChange={(e) => setSubFontSize(Number(e.target.value))} />
                </div>
                <div>
                  <Label className="text-xs">Position</Label>
                  <Select value={subPos} onValueChange={(v: any) => setSubPos(v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bottom">Bottom</SelectItem>
                      <SelectItem value="center">Center</SelectItem>
                      <SelectItem value="top">Top</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {subtitles.map((s) => (
                <div key={s.id} className="grid grid-cols-12 gap-2 items-center">
                  <Input type="number" step={0.1} className="col-span-2 text-xs" value={s.start} onChange={(e) => setSubtitles((p) => p.map((r) => r.id === s.id ? { ...r, start: Number(e.target.value) } : r))} />
                  <Input type="number" step={0.1} className="col-span-2 text-xs" value={s.end} onChange={(e) => setSubtitles((p) => p.map((r) => r.id === s.id ? { ...r, end: Number(e.target.value) } : r))} />
                  <Input className="col-span-7 text-xs" value={s.text} onChange={(e) => setSubtitles((p) => p.map((r) => r.id === s.id ? { ...r, text: e.target.value } : r))} />
                  <Button size="icon" variant="ghost" className="col-span-1 h-8 w-8 text-destructive" onClick={() => setSubtitles((p) => p.filter((r) => r.id !== s.id))}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="overlays">
          <Card>
            <CardContent className="space-y-3 pt-5">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => addOverlay("title")}><Plus className="mr-1 h-3.5 w-3.5" />Add Main Title</Button>
                <Button size="sm" variant="outline" onClick={() => addOverlay("subtitle")}><Plus className="mr-1 h-3.5 w-3.5" />Add Subtitle</Button>
                <Button size="sm" variant="outline" onClick={() => addOverlay("custom")}><Plus className="mr-1 h-3.5 w-3.5" />Add Custom Text</Button>
              </div>
              {overlays.map((ov) => (
                <div key={ov.id} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-6 items-end">
                  <div className="sm:col-span-2">
                    <Label className="text-xs">Text</Label>
                    <Input value={ov.text} onChange={(e) => setOverlays((p) => p.map((r) => r.id === ov.id ? { ...r, text: e.target.value } : r))} />
                  </div>
                  <div>
                    <Label className="text-xs">Size</Label>
                    <Input type="number" min={14} max={100} value={ov.font_size} onChange={(e) => setOverlays((p) => p.map((r) => r.id === ov.id ? { ...r, font_size: Number(e.target.value) } : r))} />
                  </div>
                  <div>
                    <Label className="text-xs">Color</Label>
                    <Input type="color" value={ov.color} onChange={(e) => setOverlays((p) => p.map((r) => r.id === ov.id ? { ...r, color: e.target.value } : r))} />
                  </div>
                  <div>
                    <Label className="text-xs">Start–End (s)</Label>
                    <div className="flex gap-1">
                      <Input type="number" min={0} step={0.5} value={ov.start_time} onChange={(e) => setOverlays((p) => p.map((r) => r.id === ov.id ? { ...r, start_time: Number(e.target.value) } : r))} />
                      <Input type="number" min={0.5} step={0.5} value={ov.end_time} onChange={(e) => setOverlays((p) => p.map((r) => r.id === ov.id ? { ...r, end_time: Number(e.target.value) } : r))} />
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Select value={ov.position} onValueChange={(v: any) => setOverlays((p) => p.map((r) => r.id === ov.id ? { ...r, position: v } : r))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="top">Top</SelectItem>
                        <SelectItem value="center">Center</SelectItem>
                        <SelectItem value="bottom">Bottom</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button size="icon" variant="ghost" className="text-destructive shrink-0" onClick={() => setOverlays((p) => p.filter((r) => r.id !== ov.id))}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="cards">
          <Card>
            <CardContent className="grid gap-6 pt-5 sm:grid-cols-2">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="font-semibold">Intro Card</Label>
                  <Switch checked={introEnabled} onCheckedChange={setIntroEnabled} />
                </div>
                <Input placeholder="Intro text" value={introText} onChange={(e) => setIntroText(e.target.value)} />
                <div className="flex gap-2">
                  <Input type="number" min={1} max={15} value={introDur} onChange={(e) => setIntroDur(Number(e.target.value))} className="w-24" />
                  <Button size="sm" variant="outline" onClick={() => introInputRef.current?.click()}>Upload Image/Video</Button>
                  <input ref={introInputRef} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => handleAuxUpload(e.target.files?.[0], "intro")} />
                </div>
              </div>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="font-semibold">Outro Card</Label>
                  <Switch checked={outroEnabled} onCheckedChange={setOutroEnabled} />
                </div>
                <Input placeholder="Outro text" value={outroText} onChange={(e) => setOutroText(e.target.value)} />
                <div className="flex gap-2">
                  <Input type="number" min={1} max={15} value={outroDur} onChange={(e) => setOutroDur(Number(e.target.value))} className="w-24" />
                  <Button size="sm" variant="outline" onClick={() => outroInputRef.current?.click()}>Upload Image/Video</Button>
                  <input ref={outroInputRef} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => handleAuxUpload(e.target.files?.[0], "outro")} />
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="export">
          <Card>
            <CardContent className="grid gap-4 pt-5 sm:grid-cols-4">
              <div>
                <Label>Aspect Ratio</Label>
                <Select value={aspectRatio} onValueChange={(v: any) => setAspectRatio(v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="16:9">Landscape 16:9</SelectItem>
                    <SelectItem value="9:16">Portrait 9:16</SelectItem>
                    <SelectItem value="1:1">Square 1:1</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Resolution</Label>
                <Select value={resolution} onValueChange={(v: any) => setResolution(v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="720p">720p HD</SelectItem>
                    <SelectItem value="1080p">1080p Full HD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Frame Rate</Label>
                <Select value={String(fps)} onValueChange={(v) => setFps(Number(v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="24">24 fps</SelectItem>
                    <SelectItem value="30">30 fps</SelectItem>
                    <SelectItem value="60">60 fps</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col justify-center rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs">
                <span>Codec: <strong>H.264 / AAC MP4</strong></span>
                <span>Est. duration: <strong>{totalDuration.toFixed(1)}s</strong></span>
                <span>Est. size: <strong>~{estFileSizeMB} MB</strong></span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
