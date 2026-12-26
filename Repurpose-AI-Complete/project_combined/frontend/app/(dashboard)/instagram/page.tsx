"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { contentApi, instagramApi, extractApiErrorMessage } from "@/lib/api";
import {
  Instagram,
  Home,
  Clapperboard,
  User as UserIcon,
  PlusSquare,
  Heart,
  MessageCircle,
  Send,
  Bookmark,
  Trash2,
  Volume2,
  VolumeX,
  RefreshCw,
  Film,
  Sparkles,
  CheckCircle2,
  Info,
} from "lucide-react";

interface CommentItem {
  id: string;
  post_id: string;
  username: string;
  text: string;
  created_at: string;
}

interface IgPost {
  id: string;
  user_id: string;
  username: string;
  author_name: string;
  video_reference_id?: string | null;
  video_url: string;
  thumbnail_url?: string | null;
  caption: string;
  hashtags: string;
  media_type: "reel" | "video" | string;
  likes_count: number;
  comments_count: number;
  liked_by_me: boolean;
  is_owner: boolean;
  recent_comments: CommentItem[];
  created_at: string;
}

interface IgProfile {
  username: string;
  display_name: string;
  bio: string;
  posts_count: number;
  reels_count: number;
  total_likes: number;
  total_comments: number;
  posts: IgPost[];
}

interface AvailableVideo {
  id: string;
  url: string;
  prompt: string;
  thumbnailUrl?: string | null;
  durationSeconds?: number;
}

const CAPTION_LIMIT = 2200;

function formatMediaUrl(raw?: string | null): string {
  if (!raw) return "";
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  const base = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8001/api/v1").replace(/\/api\/v1\/?$/, "");
  return `${base}${raw.startsWith("/") ? "" : "/"}${raw}`;
}

function relativeTime(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function InstagramCloneContent() {
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const paramVideoUrl = searchParams.get("videoUrl") || "";
  const paramVideoId = searchParams.get("videoId") || "";
  const paramPrompt = searchParams.get("prompt") || "";

  const [tab, setTab] = useState<"feed" | "reels" | "profile" | "publish">(
    paramVideoUrl ? "publish" : "feed"
  );
  const [feed, setFeed] = useState<IgPost[]>([]);
  const [reels, setReels] = useState<IgPost[]>([]);
  const [profile, setProfile] = useState<IgProfile | null>(null);
  const [availableVideos, setAvailableVideos] = useState<AvailableVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [muted, setMuted] = useState(true);

  // Publish composer state
  const [selectedVideo, setSelectedVideo] = useState<AvailableVideo | null>(() =>
    paramVideoUrl
      ? { id: paramVideoId || "gen-video", url: paramVideoUrl, prompt: paramPrompt }
      : null
  );
  const [caption, setCaption] = useState(paramPrompt || "");
  const [hashtags, setHashtags] = useState("#reels #repurposeai #aivideo #creator");
  const [isPublishing, setIsPublishing] = useState(false);

  // Comments state
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [expandedComments, setExpandedComments] = useState<Record<string, CommentItem[]>>({});

  // Profile preview modal
  const [previewPost, setPreviewPost] = useState<IgPost | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [feedRes, reelsRes, profRes] = await Promise.all([
        instagramApi.getFeed(),
        instagramApi.getReels(),
        instagramApi.getProfile(),
      ]);
      setFeed(feedRes.data?.data || []);
      setReels(reelsRes.data?.data || []);
      setProfile(profRes.data?.data || null);
    } catch (err) {
      toast({
        title: "Could not load Instagram feed",
        description: extractApiErrorMessage(err, "Backend API unreachable."),
        variant: "destructive",
      });
    }

    try {
      const hist = await contentApi.getGenerationHistory("video", 20);
      const raw = hist.data?.data || [];
      const list: AvailableVideo[] = raw
        .filter((j: any) => j.status === "completed" && j.result_json?.video_url)
        .map((j: any) => ({
          id: j.id,
          url: formatMediaUrl(j.result_json.video_url),
          prompt: j.input_text || j.result_json?.prompt || "Generated Video",
          thumbnailUrl: j.result_json?.thumbnail_url ? formatMediaUrl(j.result_json.thumbnail_url) : null,
          durationSeconds: j.result_json?.duration_seconds,
        }));
      setAvailableVideos(list);
      if (!paramVideoUrl && list.length > 0) {
        setSelectedVideo((prev) => prev || list[0]);
      }
    } catch {
      // ignore if empty
    } finally {
      setLoading(false);
    }
  }, [paramVideoUrl, toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleToggleLike = async (postId: string) => {
    try {
      const res = await instagramApi.toggleLike(postId);
      const { liked_by_me, likes_count } = res.data?.data || {};
      const patch = (arr: IgPost[]) =>
        arr.map((p) => (p.id === postId ? { ...p, liked_by_me, likes_count } : p));
      setFeed(patch);
      setReels(patch);
      setProfile((prev) => (prev ? { ...prev, posts: patch(prev.posts) } : prev));
      setPreviewPost((prev) => (prev && prev.id === postId ? { ...prev, liked_by_me, likes_count } : prev));
    } catch (err) {
      toast({ title: "Like failed", description: extractApiErrorMessage(err), variant: "destructive" });
    }
  };

  const handleLoadComments = async (postId: string) => {
    if (openCommentsPostId === postId) {
      setOpenCommentsPostId(null);
      return;
    }
    setOpenCommentsPostId(postId);
    try {
      const res = await instagramApi.listComments(postId);
      setExpandedComments((prev) => ({ ...prev, [postId]: res.data?.data || [] }));
    } catch {
      // ignore
    }
  };

  const handleAddComment = async (postId: string) => {
    const text = (commentInputs[postId] || "").trim();
    if (!text) return;
    try {
      const res = await instagramApi.addComment(postId, text);
      const created: CommentItem = res.data?.data;
      setCommentInputs((prev) => ({ ...prev, [postId]: "" }));
      setExpandedComments((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] || []), created],
      }));
      const patch = (arr: IgPost[]) =>
        arr.map((p) =>
          p.id === postId
            ? {
                ...p,
                comments_count: p.comments_count + 1,
                recent_comments: [...p.recent_comments.slice(-2), created],
              }
            : p
        );
      setFeed(patch);
      setReels(patch);
      setProfile((prev) => (prev ? { ...prev, posts: patch(prev.posts) } : prev));
    } catch (err) {
      toast({ title: "Comment failed", description: extractApiErrorMessage(err), variant: "destructive" });
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await instagramApi.deletePost(postId);
      setFeed((prev) => prev.filter((p) => p.id !== postId));
      setReels((prev) => prev.filter((p) => p.id !== postId));
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              posts_count: Math.max(0, prev.posts_count - 1),
              posts: prev.posts.filter((p) => p.id !== postId),
            }
          : prev
      );
      if (previewPost?.id === postId) setPreviewPost(null);
      toast({ title: "Post deleted from local feed" });
    } catch (err) {
      toast({ title: "Delete failed", description: extractApiErrorMessage(err), variant: "destructive" });
    }
  };

  const handlePublishReel = async () => {
    if (!selectedVideo) {
      toast({ title: "Select a video first", variant: "destructive" });
      return;
    }
    const totalLen = caption.length + (hashtags.trim() ? hashtags.trim().length + 2 : 0);
    if (totalLen > CAPTION_LIMIT) {
      toast({
        title: "Caption too long",
        description: `Keep caption + hashtags under ${CAPTION_LIMIT} characters.`,
        variant: "destructive",
      });
      return;
    }

    setIsPublishing(true);
    try {
      await instagramApi.createPost({
        video_url: selectedVideo.url,
        video_reference_id: selectedVideo.id,
        thumbnail_url: selectedVideo.thumbnailUrl || null,
        caption,
        hashtags,
        media_type: "reel",
      });
      toast({
        title: "Reel Published (Local Demo)!",
        description: "Your Reel is now live in the local Feed, Reels tab, and Profile.",
        variant: "success",
      });
      await loadAll();
      setTab("feed");
    } catch (err) {
      toast({
        title: "Publishing failed",
        description: extractApiErrorMessage(err, "Could not save Reel to database."),
        variant: "destructive",
      });
    } finally {
      setIsPublishing(false);
    }
  };

  const copyShareLink = (post: IgPost) => {
    navigator.clipboard?.writeText(`${window.location.origin}/instagram?post=${post.id}`);
    toast({ title: "Demo link copied!" });
  };

  const combinedLength = caption.length + (hashtags.trim() ? hashtags.trim().length + 2 : 0);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Top Instagram-style Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-white shadow-sm">
            <Instagram className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-xl font-semibold tracking-tight text-foreground">
                Instagram
              </h1>
              <Badge variant="outline" className="text-[10px] font-medium">
                Local Demo Feed
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Preview, simulate publishing, like &amp; comment locally — no Meta API or external login needed.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={loadAll} disabled={loading} className="gap-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setTab("publish")} className="gap-1.5 text-xs">
            <PlusSquare className="h-3.5 w-3.5" /> Publish Reel
          </Button>
        </div>
      </div>

      {/* Clear Demo Notice */}
      <div className="flex items-center gap-2 rounded-lg border border-border bg-secondary/45 px-3.5 py-2 text-[11px] text-muted-foreground">
        <Info className="h-3.5 w-3.5 shrink-0 text-accent" />
        <span>
          <strong>Demo mode:</strong> Posts are saved in your local database for previewing and testing. Nothing is posted to a real Instagram account.
        </span>
      </div>

      {/* Responsive Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-border bg-card p-1.5">
        {[
          { id: "feed" as const, label: "Feed", icon: Home, count: feed.length },
          { id: "reels" as const, label: "Reels", icon: Clapperboard, count: reels.length },
          { id: "profile" as const, label: "Profile", icon: UserIcon, count: profile?.posts_count },
          { id: "publish" as const, label: "Create / Publish", icon: PlusSquare },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
              {typeof item.count === "number" && (
                <span className={`font-mono text-[10px] ${active ? "text-primary-foreground/80" : "text-muted-foreground"}`}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ==================== FEED TAB ==================== */}
      {tab === "feed" && (
        <div className="mx-auto max-w-lg space-y-6">
          {feed.length === 0 ? (
            <Card className="border-dashed p-10 text-center">
              <Instagram className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
              <p className="text-sm font-medium text-foreground">Your local feed is empty</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Publish a generated video as a Reel to see it right here.
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <Button size="sm" onClick={() => setTab("publish")} className="gap-1.5 text-xs">
                  <PlusSquare className="h-3.5 w-3.5" /> Publish Reel
                </Button>
                <Button size="sm" variant="outline" asChild className="gap-1.5 text-xs">
                  <Link href="/ai-video">
                    <Sparkles className="h-3.5 w-3.5" /> Generate Video
                  </Link>
                </Button>
              </div>
            </Card>
          ) : (
            feed.map((post) => {
              const showComments = openCommentsPostId === post.id;
              const commentList = expandedComments[post.id] || post.recent_comments;
              return (
                <Card key={post.id} className="overflow-hidden border-border">
                  {/* Post Header */}
                  <div className="flex items-center justify-between px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 p-[2px]">
                        <div className="flex h-full w-full items-center justify-center rounded-full bg-card text-[11px] font-semibold text-foreground">
                          {post.username.slice(0, 2).toUpperCase()}
                        </div>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-foreground">@{post.username}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {relativeTime(post.created_at)} · Local Reel
                        </p>
                      </div>
                    </div>
                    {post.is_owner && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeletePost(post.id)}
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        title="Delete post"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>

                  {/* Video */}
                  <div className="relative aspect-[4/5] w-full bg-black">
                    <video
                      src={post.video_url}
                      controls
                      loop
                      muted={muted}
                      playsInline
                      className="h-full w-full object-contain"
                    />
                  </div>

                  {/* Actions */}
                  <div className="space-y-2 p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(post.id)}
                          aria-label={post.liked_by_me ? "Unlike post" : "Like post"}
                          className="transition-transform active:scale-90"
                        >
                          <Heart
                            className={`h-6 w-6 ${
                              post.liked_by_me ? "fill-rose-500 text-rose-500" : "text-foreground hover:text-muted-foreground"
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLoadComments(post.id)}
                          aria-label="Comments"
                        >
                          <MessageCircle className="h-6 w-6 text-foreground hover:text-muted-foreground" />
                        </button>
                        <button type="button" onClick={() => copyShareLink(post)} aria-label="Share">
                          <Send className="h-5 w-5 text-foreground hover:text-muted-foreground" />
                        </button>
                      </div>
                      <Bookmark className="h-5 w-5 text-muted-foreground" />
                    </div>

                    <p className="text-xs font-semibold text-foreground tabular-nums">
                      {post.likes_count} {post.likes_count === 1 ? "like" : "likes"}
                    </p>

                    {(post.caption || post.hashtags) && (
                      <div className="space-y-1 text-xs leading-relaxed">
                        <p className="text-foreground">
                          <span className="mr-1.5 font-semibold">@{post.username}</span>
                          {post.caption}
                        </p>
                        {post.hashtags && (
                          <p className="font-medium text-sky-600 dark:text-sky-400">{post.hashtags}</p>
                        )}
                      </div>
                    )}

                    {/* Comments preview / toggle */}
                    {post.comments_count > 0 && !showComments && (
                      <button
                        type="button"
                        onClick={() => handleLoadComments(post.id)}
                        className="text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        View all {post.comments_count} {post.comments_count === 1 ? "comment" : "comments"}
                      </button>
                    )}

                    {showComments && (
                      <div className="space-y-1.5 border-t border-border pt-2">
                        {commentList.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground">No comments yet.</p>
                        ) : (
                          commentList.map((c) => (
                            <p key={c.id} className="text-xs text-foreground">
                              <span className="mr-1.5 font-semibold">@{c.username}</span>
                              {c.text}
                            </p>
                          ))
                        )}
                      </div>
                    )}

                    {/* Add Comment Input */}
                    <div className="flex items-center gap-2 pt-2 border-t border-border">
                      <Input
                        value={commentInputs[post.id] || ""}
                        onChange={(e) => setCommentInputs((prev) => ({ ...prev, [post.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAddComment(post.id);
                        }}
                        placeholder="Add a comment..."
                        className="h-8 border-0 bg-secondary/45 text-xs focus-visible:ring-1"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleAddComment(post.id)}
                        className="h-8 px-2.5 text-xs font-semibold text-accent"
                      >
                        Post
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* ==================== REELS TAB ==================== */}
      {tab === "reels" && (
        <div className="mx-auto max-w-sm space-y-6">
          {reels.length === 0 ? (
            <Card className="border-dashed p-10 text-center">
              <Clapperboard className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
              <p className="text-sm font-medium text-foreground">No Reels published yet</p>
              <Button size="sm" className="mt-4" onClick={() => setTab("publish")}>
                Publish First Reel
              </Button>
            </Card>
          ) : (
            reels.map((post) => (
              <div
                key={post.id}
                className="relative aspect-[9/16] w-full overflow-hidden rounded-2xl border border-border bg-black shadow-lg"
              >
                <video
                  src={post.video_url}
                  autoPlay
                  loop
                  muted={muted}
                  playsInline
                  className="h-full w-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25" />

                {/* Top Mute button */}
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>

                {/* Right Action Rail */}
                <div className="absolute bottom-24 right-3 flex flex-col items-center gap-4 text-white">
                  <button
                    type="button"
                    onClick={() => handleToggleLike(post.id)}
                    className="flex flex-col items-center gap-1"
                  >
                    <Heart className={`h-7 w-7 ${post.liked_by_me ? "fill-rose-500 text-rose-500" : "text-white"}`} />
                    <span className="text-[11px] font-medium tabular-nums">{post.likes_count}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewPost(post)}
                    className="flex flex-col items-center gap-1"
                  >
                    <MessageCircle className="h-7 w-7" />
                    <span className="text-[11px] font-medium tabular-nums">{post.comments_count}</span>
                  </button>
                  <button type="button" onClick={() => copyShareLink(post)}>
                    <Send className="h-6 w-6" />
                  </button>
                </div>

                {/* Bottom Overlay Info */}
                <div className="absolute inset-x-4 bottom-4 pr-12 text-white">
                  <p className="text-xs font-semibold">@{post.username}</p>
                  {post.caption && <p className="mt-1 line-clamp-2 text-xs text-white/90">{post.caption}</p>}
                  {post.hashtags && <p className="mt-1 text-[11px] text-sky-300">{post.hashtags}</p>}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ==================== PROFILE TAB ==================== */}
      {tab === "profile" && (
        <div className="space-y-6">
          <Card className="p-6">
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 p-[3px]">
                <div className="flex h-full w-full items-center justify-center rounded-full bg-card text-xl font-semibold text-foreground">
                  {(profile?.username || "CU").slice(0, 2).toUpperCase()}
                </div>
              </div>
              <div className="flex-1 text-center sm:text-left">
                <h2 className="font-display text-lg font-semibold text-foreground">
                  @{profile?.username || "creator"}
                </h2>
                <p className="text-xs text-muted-foreground">{profile?.bio}</p>
                <div className="mt-3 flex flex-wrap justify-center gap-6 text-xs sm:justify-start">
                  <span><strong className="tabular-nums">{profile?.posts_count || 0}</strong> posts</span>
                  <span><strong className="tabular-nums">{profile?.reels_count || 0}</strong> reels</span>
                  <span><strong className="tabular-nums">{profile?.total_likes || 0}</strong> likes</span>
                  <span><strong className="tabular-nums">{profile?.total_comments || 0}</strong> comments</span>
                </div>
              </div>
              <Button size="sm" onClick={() => setTab("publish")} className="gap-1.5 text-xs">
                <PlusSquare className="h-3.5 w-3.5" /> New Reel
              </Button>
            </div>
          </Card>

          {!profile || profile.posts.length === 0 ? (
            <Card className="border-dashed p-10 text-center text-xs text-muted-foreground">
              No posts on your profile yet.
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {profile.posts.map((post) => (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => setPreviewPost(post)}
                  className="group relative aspect-[9/12] overflow-hidden rounded-xl border border-border bg-black text-left"
                >
                  <video src={post.video_url} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  <div className="absolute inset-0 flex items-center justify-center gap-4 bg-black/50 text-xs font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
                    <span className="flex items-center gap-1"><Heart className="h-4 w-4 fill-white" /> {post.likes_count}</span>
                    <span className="flex items-center gap-1"><MessageCircle className="h-4 w-4 fill-white" /> {post.comments_count}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== PUBLISH REEL TAB ==================== */}
      {tab === "publish" && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Select generated video */}
          <Card className="p-4 lg:col-span-4 space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Film className="h-4 w-4 text-accent" /> Select Generated Video
            </h2>
            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {paramVideoUrl && !availableVideos.some((v) => v.url === paramVideoUrl) && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedVideo({
                      id: paramVideoId || "gen-video",
                      url: paramVideoUrl,
                      prompt: paramPrompt,
                    })
                  }
                  className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left transition-colors ${
                    selectedVideo?.url === paramVideoUrl ? "border-primary bg-secondary" : "border-border hover:bg-secondary/50"
                  }`}
                >
                  <video src={paramVideoUrl} className="h-14 w-14 shrink-0 rounded-lg bg-black object-cover" />
                  <div className="min-w-0">
                    <Badge variant="outline" className="mb-1 text-[10px]">From AI Video</Badge>
                    <p className="truncate text-xs font-medium text-foreground">{paramPrompt || "Selected Video"}</p>
                  </div>
                </button>
              )}

              {availableVideos.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setSelectedVideo(v);
                    if (!caption) setCaption(v.prompt);
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left transition-colors ${
                    selectedVideo?.url === v.url ? "border-primary bg-secondary" : "border-border hover:bg-secondary/50"
                  }`}
                >
                  <video src={v.url} className="h-14 w-14 shrink-0 rounded-lg bg-black object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-foreground">{v.prompt}</p>
                    <p className="font-mono text-[10px] text-muted-foreground">
                      {v.durationSeconds ? `${v.durationSeconds}s · MP4` : "MP4 Ready"}
                    </p>
                  </div>
                </button>
              ))}

              {availableVideos.length === 0 && !paramVideoUrl && (
                <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                  <p>No generated videos yet.</p>
                  <Button variant="outline" size="sm" asChild className="mt-3">
                    <Link href="/ai-video">Generate a Video</Link>
                  </Button>
                </div>
              )}
            </div>
          </Card>

          {/* Right: Preview & Composer */}
          <Card className="p-5 lg:col-span-8 space-y-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <CheckCircle2 className="h-4 w-4 text-success" /> Preview &amp; Publish Reel (Local Demo)
            </h2>

            {selectedVideo ? (
              <div className="grid gap-5 md:grid-cols-12">
                <div className="md:col-span-5">
                  <div className="aspect-[9/16] max-h-[340px] w-full overflow-hidden rounded-xl border border-border bg-black">
                    <video
                      key={selectedVideo.url}
                      src={selectedVideo.url}
                      controls
                      loop
                      playsInline
                      className="h-full w-full object-contain"
                    />
                  </div>
                </div>

                <div className="space-y-4 md:col-span-7">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="ig-clone-caption" className="text-xs font-medium">Caption</Label>
                      <span className={`font-mono text-[11px] tabular-nums ${combinedLength > CAPTION_LIMIT ? "text-destructive" : "text-muted-foreground"}`}>
                        {combinedLength} / {CAPTION_LIMIT}
                      </span>
                    </div>
                    <Textarea
                      id="ig-clone-caption"
                      rows={5}
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder="Write a caption for your Reel..."
                      className="text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ig-clone-tags" className="text-xs font-medium">Hashtags</Label>
                    <Input
                      id="ig-clone-tags"
                      value={hashtags}
                      onChange={(e) => setHashtags(e.target.value)}
                      placeholder="#reels #creator #ai"
                      className="h-9 text-xs"
                    />
                  </div>

                  <Button
                    onClick={handlePublishReel}
                    disabled={isPublishing || combinedLength > CAPTION_LIMIT}
                    className="w-full gap-2"
                  >
                    {isPublishing ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" /> Publishing...
                      </>
                    ) : (
                      <>
                        <Instagram className="h-4 w-4" /> Publish Reel (Local Demo)
                      </>
                    )}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                <Film className="mb-2 h-8 w-8 text-muted-foreground/40" />
                Pick a generated video on the left to preview and publish.
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Post Preview Modal (from Profile/Reels) */}
      <Dialog open={Boolean(previewPost)} onOpenChange={(o) => !o && setPreviewPost(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm">@{previewPost?.username}</DialogTitle>
          </DialogHeader>
          {previewPost && (
            <div className="space-y-3">
              <video
                src={previewPost.video_url}
                controls
                autoPlay
                loop
                className="max-h-[380px] w-full rounded-xl bg-black object-contain"
              />
              <p className="text-xs text-foreground">{previewPost.caption}</p>
              {previewPost.hashtags && (
                <p className="text-xs text-sky-600 dark:text-sky-400">{previewPost.hashtags}</p>
              )}
              <div className="flex items-center justify-between pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => handleToggleLike(previewPost.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium"
                >
                  <Heart className={`h-4 w-4 ${previewPost.liked_by_me ? "fill-rose-500 text-rose-500" : ""}`} />
                  {previewPost.likes_count} likes
                </button>
                {previewPost.is_owner && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => handleDeletePost(previewPost.id)}
                    className="h-8 gap-1 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function InstagramClonePage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-64 w-full items-center justify-center p-8 text-sm text-muted-foreground">
          <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
          Loading Instagram...
        </div>
      }
    >
      <InstagramCloneContent />
    </Suspense>
  );
}
