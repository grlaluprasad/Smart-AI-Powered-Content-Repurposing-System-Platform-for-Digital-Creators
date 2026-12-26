"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { contentApi, integrationsApi, extractApiErrorMessage } from "@/lib/api";
import {
  loadPendingPublishSelection,
  normalizePublishMediaUrl,
  savePendingPublishSelection,
} from "@/lib/publish";
import {
  Instagram,
  Youtube,
  Facebook,
  Link2,
  Unlink,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Clock,
  Film,
} from "lucide-react";

interface CloneAccount {
  id: string;
  platform: string;
  username: string;
  email?: string | null;
  base_url: string;
}

interface IntegrationsStatus {
  instagram_clone: { default_base_url: string; connected: boolean; account?: CloneAccount | null };
  youtube_clone: { default_base_url: string; web_url: string; connected: boolean; account?: CloneAccount | null };
  facebook_clone: { default_base_url: string; web_url: string; connected: boolean; account?: CloneAccount | null };
}

interface PublishJob {
  id: string;
  platform: string;
  source_video_url: string;
  title: string;
  caption: string;
  status: string;
  progress: number;
  external_post_id?: string | null;
  external_url?: string | null;
  error_message?: string | null;
  created_at?: string | null;
}

interface AvailableVideo {
  id: string;
  url: string;
  prompt: string;
}

function formatMediaUrl(raw?: string | null): string {
  if (!raw) return "";
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  const base = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8001/api/v1").replace(/\/api\/v1\/?$/, "");
  return `${base}${raw.startsWith("/") ? "" : "/"}${raw}`;
}

function PublishDashboardInner() {
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const paramUrl = searchParams.get("videoUrl") || searchParams.get("video_url") || "";
  const paramId = searchParams.get("video_id") || searchParams.get("videoId") || "";
  const paramPrompt = searchParams.get("prompt") || "";
  const paramTitle = searchParams.get("title") || "";
  const paramCaption = searchParams.get("caption") || paramPrompt;
  const paramHashtags = searchParams.get("hashtags") || "";
  const paramTags = searchParams.get("tags") || "";
  const paramFilename = searchParams.get("filename") || "";
  const paramDuration = Number(searchParams.get("duration") || 0) || 0;
  const paramSource = searchParams.get("source") || "";

  const [status, setStatus] = useState<IntegrationsStatus | null>(null);
  const [jobs, setJobs] = useState<PublishJob[]>([]);
  const [videos, setVideos] = useState<AvailableVideo[]>([]);
  const [loading, setLoading] = useState(true);

  // Selected video (persisted via sessionStorage so refresh preserves selection)
  const [selectedUrl, setSelectedUrl] = useState(paramUrl ? normalizePublishMediaUrl(paramUrl) : "");
  const [selectedId, setSelectedId] = useState(paramId);
  const [selectedFilename, setSelectedFilename] = useState(paramFilename);
  const [selectedDuration, setSelectedDuration] = useState<number>(paramDuration);
  const [selectedSource, setSelectedSource] = useState(paramSource);

  // Instagram Clone composer
  const [igCaption, setIgCaption] = useState(paramCaption);
  const [igHashtags, setIgHashtags] = useState(paramHashtags || "#reels #repurposeai #creator");
  const [igPublishing, setIgPublishing] = useState(false);

  // YouTube Clone composer
  const [ytTitle, setYtTitle] = useState((paramTitle || paramPrompt || "").slice(0, 100));
  const [ytDesc, setYtDesc] = useState(paramCaption || paramPrompt);
  const [ytTags, setYtTags] = useState(paramTags || "ai, video, repurpose");
  const [ytPrivacy, setYtPrivacy] = useState<"public" | "unlisted" | "private">("public");
  const [ytPublishing, setYtPublishing] = useState(false);

  // Facebook Clone composer
  const [fbTitle, setFbTitle] = useState((paramTitle || paramPrompt || "").slice(0, 120));
  const [fbDesc, setFbDesc] = useState(paramCaption || paramPrompt);
  const [fbPrivacy, setFbPrivacy] = useState<"public" | "friends" | "private">("public");
  const [fbPublishing, setFbPublishing] = useState(false);

  // Restore from query params or sessionStorage on mount/refresh
  useEffect(() => {
    if (paramUrl) {
      const norm = normalizePublishMediaUrl(paramUrl);
      setSelectedUrl(norm);
      if (paramId) setSelectedId(paramId);
      if (paramFilename) setSelectedFilename(paramFilename);
      if (paramDuration > 0) setSelectedDuration(paramDuration);
      if (paramSource) setSelectedSource(paramSource);
      if (paramCaption) setIgCaption(paramCaption);
      if (paramHashtags) setIgHashtags(paramHashtags);
      if (paramTitle || paramPrompt) {
        setYtTitle((paramTitle || paramPrompt).slice(0, 100));
        setFbTitle((paramTitle || paramPrompt).slice(0, 120));
      }
      if (paramCaption || paramPrompt) {
        setYtDesc(paramCaption || paramPrompt);
        setFbDesc(paramCaption || paramPrompt);
      }
      if (paramTags) setYtTags(paramTags);
      savePendingPublishSelection({
        videoId: paramId || undefined,
        videoUrl: norm,
        filename: paramFilename || undefined,
        title: paramTitle || undefined,
        caption: paramCaption || undefined,
        hashtags: paramHashtags || undefined,
        tags: paramTags || undefined,
        duration: paramDuration || undefined,
        source: (paramSource as any) || undefined,
      });
    } else {
      const saved = loadPendingPublishSelection();
      if (saved?.videoUrl) {
        setSelectedUrl(saved.videoUrl);
        if (saved.videoId) setSelectedId(saved.videoId);
        if (saved.filename) setSelectedFilename(saved.filename);
        if (saved.duration) setSelectedDuration(saved.duration);
        if (saved.source) setSelectedSource(saved.source);
        if (saved.caption) setIgCaption(saved.caption);
        if (saved.hashtags) setIgHashtags(saved.hashtags);
        if (saved.title) {
          setYtTitle(saved.title.slice(0, 100));
          setFbTitle(saved.title.slice(0, 120));
        }
        if (saved.caption) {
          setYtDesc(saved.caption);
          setFbDesc(saved.caption);
        }
        if (saved.tags) setYtTags(saved.tags);
      }
    }
  }, [paramUrl, paramId, paramTitle, paramCaption, paramHashtags, paramTags, paramFilename, paramDuration, paramSource]);

  // Connect modal
  const [connectModal, setConnectModal] = useState<"instagram_clone" | "youtube_clone" | "facebook_clone" | null>(null);
  const [connIdentifier, setConnIdentifier] = useState("");
  const [connPassword, setConnPassword] = useState("");
  const [connBaseUrl, setConnBaseUrl] = useState("");
  const [connecting, setConnecting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [stRes, jobsRes] = await Promise.all([
        integrationsApi.getStatus(),
        integrationsApi.listJobs(),
      ]);
      if (stRes.data?.data) setStatus(stRes.data.data);
      setJobs(jobsRes.data?.data || []);
    } catch {
      // ignore
    }

    try {
      const hist = await contentApi.getGenerationHistory("video", 20);
      const list: AvailableVideo[] = (hist.data?.data || [])
        .filter((j: any) => j.status === "completed" && j.result_json?.video_url)
        .map((j: any) => ({
          id: j.id,
          url: formatMediaUrl(j.result_json.video_url),
          prompt: j.input_text || j.result_json?.prompt || "Generated Video",
        }));
      setVideos(list);
      if (!paramUrl && !selectedUrl && list.length > 0) {
        setSelectedUrl(list[0].url);
        setSelectedId(list[0].id);
        if (!igCaption) setIgCaption(list[0].prompt);
        if (!ytTitle) setYtTitle(list[0].prompt.slice(0, 100));
        if (!ytDesc) setYtDesc(list[0].prompt);
        if (!fbTitle) setFbTitle(list[0].prompt.slice(0, 120));
        if (!fbDesc) setFbDesc(list[0].prompt);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [paramUrl, selectedUrl, igCaption, ytTitle, ytDesc]);

  // Auto-poll active upload jobs so status transitions (pending -> uploading -> published) update live
  useEffect(() => {
    const hasActive = jobs.some((j) => ["pending", "uploading", "processing"].includes(j.status));
    if (!hasActive) return;
    const t = window.setInterval(() => {
      integrationsApi.listJobs().then((res) => {
        if (res.data?.data) setJobs(res.data.data);
      }).catch(() => {});
    }, 2000);
    return () => window.clearInterval(t);
  }, [jobs]);

  useEffect(() => {
    loadAll();
  }, []);

  const openConnect = (platform: "instagram_clone" | "youtube_clone" | "facebook_clone") => {
    setConnectModal(platform);
    setConnIdentifier("");
    setConnPassword("");
    setConnBaseUrl(
      platform === "instagram_clone"
        ? status?.instagram_clone.default_base_url || "http://localhost:3001"
        : platform === "youtube_clone"
        ? status?.youtube_clone.default_base_url || "http://localhost:4000"
        : status?.facebook_clone?.default_base_url || "http://localhost:5000"
    );
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectModal) return;
    setConnecting(true);
    try {
      if (connectModal === "instagram_clone") {
        await integrationsApi.connectInstagramClone({
          identifier: connIdentifier.trim(),
          password: connPassword,
          base_url: connBaseUrl.trim(),
        });
        toast({ title: "Instagram Clone Connected", variant: "success" });
      } else if (connectModal === "youtube_clone") {
        await integrationsApi.connectYouTubeClone({
          identifier: connIdentifier.trim(),
          password: connPassword,
          base_url: connBaseUrl.trim(),
        });
        toast({ title: "YouTube Clone Connected", variant: "success" });
      } else {
        await integrationsApi.connectFacebookClone({
          identifier: connIdentifier.trim(),
          password: connPassword,
          base_url: connBaseUrl.trim(),
        });
        toast({ title: "Facebook Clone Connected", variant: "success" });
      }
      setConnectModal(null);
      await loadAll();
    } catch (err) {
      toast({
        title: "Connection failed",
        description: extractApiErrorMessage(err, "Could not connect to clone server."),
        variant: "destructive",
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async (accountId: string) => {
    try {
      await integrationsApi.disconnectAccount(accountId);
      toast({ title: "Account disconnected" });
      await loadAll();
    } catch (err) {
      toast({ title: "Disconnect failed", description: extractApiErrorMessage(err), variant: "destructive" });
    }
  };

  const handlePublishIG = async () => {
    if (!selectedUrl) {
      toast({ title: "Select a video first", variant: "destructive" });
      return;
    }
    setIgPublishing(true);
    try {
      await integrationsApi.publishInstagramClone({
        video_url: selectedUrl,
        video_reference_id: selectedId || undefined,
        caption: igCaption,
        hashtags: igHashtags,
      });
      toast({ title: "Queued upload to Instagram Clone", variant: "success" });
      setTimeout(loadAll, 1500);
    } catch (err) {
      toast({ title: "Publish failed", description: extractApiErrorMessage(err), variant: "destructive" });
    } finally {
      setIgPublishing(false);
    }
  };

  const handlePublishYT = async () => {
    if (!selectedUrl) {
      toast({ title: "Select a video first", variant: "destructive" });
      return;
    }
    if (!ytTitle.trim()) {
      toast({ title: "Title is required", variant: "destructive" });
      return;
    }
    setYtPublishing(true);
    try {
      await integrationsApi.publishYouTubeClone({
        video_url: selectedUrl,
        video_reference_id: selectedId || undefined,
        title: ytTitle.trim(),
        description: ytDesc,
        tags: ytTags,
        privacy: ytPrivacy,
      });
      toast({ title: "Queued upload to YouTube Clone", variant: "success" });
      setTimeout(loadAll, 1500);
    } catch (err) {
      toast({ title: "Publish failed", description: extractApiErrorMessage(err), variant: "destructive" });
    } finally {
      setYtPublishing(false);
    }
  };

  const handlePublishFB = async () => {
    if (!selectedUrl) {
      toast({ title: "Select a video first", variant: "destructive" });
      return;
    }
    setFbPublishing(true);
    try {
      await integrationsApi.publishFacebookClone({
        video_url: selectedUrl,
        video_reference_id: selectedId || undefined,
        title: fbTitle.trim(),
        description: fbDesc,
        privacy: fbPrivacy,
      });
      toast({ title: "Queued upload to Facebook Clone", variant: "success" });
      setTimeout(loadAll, 1500);
    } catch (err) {
      toast({ title: "Publish failed", description: extractApiErrorMessage(err), variant: "destructive" });
    } finally {
      setFbPublishing(false);
    }
  };

  const igAcc = status?.instagram_clone.account;
  const ytAcc = status?.youtube_clone.account;
  const fbAcc = status?.facebook_clone?.account;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="External Distribution"
        title="Publish Dashboard"
        description="Stream generated videos directly via multipart upload to your independent Instagram Clone, YouTube Clone, or Facebook Clone servers."
        actions={
          <Button variant="outline" size="sm" onClick={loadAll} disabled={loading} className="gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {/* Shared Video Selector */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Film className="h-4 w-4 text-accent" /> Selected Video
          </CardTitle>
          <CardDescription>Choose any generated video to publish to Instagram Clone, YouTube Clone, or Facebook Clone.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {selectedUrl && (
            <div className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3 sm:flex-row sm:items-center">
              <video
                key={selectedUrl}
                src={selectedUrl}
                controls
                className="h-32 w-full shrink-0 rounded-lg bg-black object-contain sm:w-56"
              />
              <div className="min-w-0 flex-1 space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[10px] uppercase">
                    {selectedSource ? `From ${selectedSource}` : "Selected"}
                  </Badge>
                  {selectedDuration > 0 && (
                    <span className="font-mono text-muted-foreground">{selectedDuration.toFixed(1)}s</span>
                  )}
                </div>
                <p className="truncate font-semibold text-foreground">
                  {selectedFilename || ytTitle || igCaption || selectedUrl.split("/").pop() || "Selected Video"}
                </p>
                {selectedId && (
                  <p className="font-mono text-[10px] text-muted-foreground truncate">ID: {selectedId}</p>
                )}
              </div>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {videos.map((v) => {
              const active = selectedUrl === v.url;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setSelectedUrl(v.url);
                    setSelectedId(v.id);
                    setSelectedFilename(v.prompt.slice(0, 60));
                    setSelectedDuration(0);
                    setSelectedSource("ai-video");
                    setIgCaption(v.prompt);
                    setYtTitle(v.prompt.slice(0, 100));
                    setYtDesc(v.prompt);
                    setFbTitle(v.prompt.slice(0, 120));
                    setFbDesc(v.prompt);
                    savePendingPublishSelection({
                      videoId: v.id,
                      videoUrl: v.url,
                      filename: v.prompt.slice(0, 60),
                      title: v.prompt.slice(0, 100),
                      caption: v.prompt,
                      source: "ai-video",
                    });
                  }}
                  className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition-colors ${
                    active ? "border-primary bg-secondary" : "border-border hover:bg-secondary/50"
                  }`}
                >
                  <video src={v.url} className="h-12 w-12 shrink-0 rounded-lg bg-black object-cover" />
                  <p className="line-clamp-2 text-xs font-medium text-foreground">{v.prompt}</p>
                </button>
              );
            })}
            {videos.length === 0 && (
              <p className="text-xs text-muted-foreground col-span-full">
                No generated videos found yet. Generate one in AI Video Studio first.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* THREE-CARD PUBLISH GRID */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* CARD 1: INSTAGRAM CLONE */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-white">
                  <Instagram className="h-4 w-4" />
                </span>
                <div>
                  <CardTitle className="text-base">Instagram Clone</CardTitle>
                  <CardDescription className="font-mono text-[10px]">
                    {igAcc?.base_url || status?.instagram_clone.default_base_url || "http://localhost:3001"}
                  </CardDescription>
                </div>
              </div>
              {igAcc ? (
                <div className="flex items-center gap-1.5">
                  <Badge variant="success">@{igAcc.username}</Badge>
                  <Button size="sm" variant="ghost" onClick={() => handleDisconnect(igAcc.id)} className="h-7 px-2 text-xs">
                    <Unlink className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="outline" onClick={() => openConnect("instagram_clone")} className="gap-1.5 text-xs">
                  <Link2 className="h-3.5 w-3.5" /> Connect Account
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Caption</Label>
              <Textarea rows={3} value={igCaption} onChange={(e) => setIgCaption(e.target.value)} className="text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Hashtags</Label>
              <Input value={igHashtags} onChange={(e) => setIgHashtags(e.target.value)} className="h-9 text-xs" />
            </div>
            <Button onClick={handlePublishIG} disabled={igPublishing || !igAcc || !selectedUrl} className="w-full gap-2">
              {igPublishing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Publish Reel to Instagram Clone
            </Button>
          </CardContent>
        </Card>

        {/* CARD 2: YOUTUBE CLONE */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-white">
                  <Youtube className="h-4 w-4" />
                </span>
                <div>
                  <CardTitle className="text-base">YouTube Clone</CardTitle>
                  <CardDescription className="font-mono text-[10px]">
                    {ytAcc?.base_url || status?.youtube_clone.default_base_url || "http://localhost:4000"}
                  </CardDescription>
                </div>
              </div>
              {ytAcc ? (
                <div className="flex items-center gap-1.5">
                  <Badge variant="success">{ytAcc.username}</Badge>
                  <Button size="sm" variant="ghost" onClick={() => handleDisconnect(ytAcc.id)} className="h-7 px-2 text-xs">
                    <Unlink className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="outline" onClick={() => openConnect("youtube_clone")} className="gap-1.5 text-xs">
                  <Link2 className="h-3.5 w-3.5" /> Connect Account
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Title</Label>
              <Input value={ytTitle} onChange={(e) => setYtTitle(e.target.value)} className="h-9 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Description</Label>
              <Textarea rows={2} value={ytDesc} onChange={(e) => setYtDesc(e.target.value)} className="text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Tags (comma-separated)</Label>
                <Input value={ytTags} onChange={(e) => setYtTags(e.target.value)} className="h-9 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Privacy</Label>
                <select
                  value={ytPrivacy}
                  onChange={(e) => setYtPrivacy(e.target.value as any)}
                  className="h-9 w-full rounded-xl border border-input bg-card px-3 text-xs text-foreground"
                >
                  <option value="public">Public</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
              </div>
            </div>
            <Button onClick={handlePublishYT} disabled={ytPublishing || !ytAcc || !selectedUrl} className="w-full gap-2">
              {ytPublishing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Publish Video to YouTube Clone
            </Button>
          </CardContent>
        </Card>

        {/* CARD 3: FACEBOOK CLONE */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1877F2] text-white">
                  <Facebook className="h-4 w-4" />
                </span>
                <div>
                  <CardTitle className="text-base">Facebook Clone</CardTitle>
                  <CardDescription className="font-mono text-[10px]">
                    {fbAcc?.base_url || status?.facebook_clone?.default_base_url || "http://localhost:5000"}
                  </CardDescription>
                </div>
              </div>
              {fbAcc ? (
                <div className="flex items-center gap-1.5">
                  <Badge variant="success">@{fbAcc.username}</Badge>
                  <Button size="sm" variant="ghost" onClick={() => handleDisconnect(fbAcc.id)} className="h-7 px-2 text-xs">
                    <Unlink className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="outline" onClick={() => openConnect("facebook_clone")} className="gap-1.5 text-xs">
                  <Link2 className="h-3.5 w-3.5" /> Connect Account
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Post Title</Label>
              <Input value={fbTitle} onChange={(e) => setFbTitle(e.target.value)} className="h-9 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Post Text / Description</Label>
              <Textarea rows={2} value={fbDesc} onChange={(e) => setFbDesc(e.target.value)} className="text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Audience</Label>
              <select
                value={fbPrivacy}
                onChange={(e) => setFbPrivacy(e.target.value as any)}
                className="h-9 w-full rounded-xl border border-input bg-card px-3 text-xs text-foreground"
              >
                <option value="public">Public</option>
                <option value="friends">Friends</option>
                <option value="private">Only me</option>
              </select>
            </div>
            <Button onClick={handlePublishFB} disabled={fbPublishing || !fbAcc || !selectedUrl} className="w-full gap-2">
              {fbPublishing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Publish Video to Facebook Clone
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Publishing History */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Clock className="h-4 w-4 text-muted-foreground" /> Publishing Jobs &amp; Status
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {jobs.length === 0 ? (
            <p className="text-xs text-muted-foreground">No external publishing jobs yet.</p>
          ) : (
            jobs.map((job) => (
              <div key={job.id} className="space-y-2 rounded-xl border border-border bg-secondary/25 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px]">
                      {job.platform === "instagram_clone"
                        ? "Instagram Clone"
                        : job.platform === "youtube_clone"
                        ? "YouTube Clone"
                        : "Facebook Clone"}
                    </Badge>
                    <Badge
                      variant={
                        job.status === "published"
                          ? "success"
                          : job.status === "failed"
                          ? "destructive"
                          : "warning"
                      }
                      className="capitalize"
                    >
                      {job.status}
                    </Badge>
                    <span className="truncate font-medium text-foreground max-w-xs">
                      {job.title || job.caption || job.source_video_url}
                    </span>
                  </div>
                  {job.external_url && job.status === "published" && (
                    <a
                      href={job.external_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-success underline underline-offset-4"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Open Post <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <Progress value={job.progress} className="h-1" />
                {job.error_message && (
                  <p className="flex items-center gap-1 text-[11px] text-destructive">
                    <AlertCircle className="h-3 w-3 shrink-0" /> {job.error_message}
                  </p>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Connect Clone Account Modal */}
      <Dialog open={Boolean(connectModal)} onOpenChange={(o) => !o && setConnectModal(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">
              Connect{" "}
              {connectModal === "instagram_clone"
                ? "Instagram Clone"
                : connectModal === "youtube_clone"
                ? "YouTube Clone"
                : "Facebook Clone"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Credentials are exchanged once for a scoped integration token, which is encrypted with Fernet in the AI backend. Your password is never stored.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConnectSubmit} className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Server URL</Label>
              <Input value={connBaseUrl} onChange={(e) => setConnBaseUrl(e.target.value)} className="h-9 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">
                {connectModal === "youtube_clone" ? "Email" : "Username or Email"}
              </Label>
              <Input value={connIdentifier} onChange={(e) => setConnIdentifier(e.target.value)} className="h-9 text-xs" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Password</Label>
              <Input type="password" value={connPassword} onChange={(e) => setConnPassword(e.target.value)} className="h-9 text-xs" required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setConnectModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={connecting}>
                {connecting ? "Connecting..." : "Authorize & Connect"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function PublishPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading Publish Dashboard...</div>}>
      <PublishDashboardInner />
    </Suspense>
  );
}
