import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Globe, MessageCircle, Share2, ThumbsUp, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { fbApi, FbPost, formatTimeAgo, mediaFullUrl } from "../lib/api";
import { UserAvatar } from "./Layout";
import styles from "../styles/Facebook.module.css";

export default function PostCard({
  post: initialPost,
  onDeleted,
}: {
  post: FbPost;
  onDeleted?: (postId: string) => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const [post, setPost] = useState<FbPost>(initialPost);
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [commenting, setCommenting] = useState(false);
  const [copied, setCopied] = useState(false);

  const isOwner = Boolean(user && post.author?.id === user.id);

  const handleLike = async () => {
    if (!user) {
      router.push("/auth/login");
      return;
    }
    try {
      const res = await fbApi.toggleLike(post.postId);
      setPost((p) => ({
        ...p,
        isLiked: res.liked,
        likesCount: res.likesCount,
      }));
    } catch {
      // ignore
    }
  };

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      router.push("/auth/login");
      return;
    }
    if (!commentText.trim()) return;
    setCommenting(true);
    try {
      const updated = await fbApi.addComment(post.postId, commentText.trim());
      setPost(updated);
      setCommentText("");
      setShowComments(true);
    } finally {
      setCommenting(false);
    }
  };

  const handleShare = async () => {
    try {
      const res = await fbApi.sharePost(post.postId);
      setPost((p) => ({ ...p, shares: res.shares }));
      if (typeof window !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(`${window.location.origin}/post/${post.postId}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // ignore
    }
  };

  const handleDelete = async () => {
    try {
      await fbApi.deletePost(post.postId);
      onDeleted?.(post.postId);
    } catch {
      // ignore
    }
  };

  return (
    <article className={styles.card}>
      <div className={styles.postHeader}>
        <div className={styles.postAuthorRow}>
          <Link href={`/profile/${post.author?.id || ""}`}>
            <UserAvatar
              name={post.author?.name}
              avatarUrl={post.author?.avatarUrl}
              size={40}
            />
          </Link>
          <div>
            <Link
              href={`/profile/${post.author?.id || ""}`}
              className={styles.postAuthorName}
            >
              {post.author?.name || "User"}
            </Link>
            <div className={styles.postMeta}>
              <Link href={`/post/${post.postId}`}>{formatTimeAgo(post.createdAt)}</Link>
              <span>•</span>
              <Globe size={12} />
              {post.source === "repurpose_ai" && (
                <span className={styles.sourceTag}>Repurpose.ai</span>
              )}
              {post.privacy !== "public" && (
                <span style={{ textTransform: "capitalize" }}>({post.privacy})</span>
              )}
            </div>
          </div>
        </div>

        {isOwner && (
          <button
            type="button"
            className={styles.circleBtn}
            style={{ width: 32, height: 32, background: "transparent" }}
            onClick={handleDelete}
            title="Delete post"
            aria-label="Delete post"
          >
            <Trash2 size={16} color="#65676b" />
          </button>
        )}
      </div>

      {(post.title || post.content) && (
        <div className={styles.postBody}>
          {post.title && <h3 className={styles.postTitle}>{post.title}</h3>}
          {post.content && <p className={styles.postText}>{post.content}</p>}
        </div>
      )}

      {post.postType === "video" && post.mediaUrl && (
        <video
          src={mediaFullUrl(post.mediaUrl)}
          poster={post.thumbnailUrl ? mediaFullUrl(post.thumbnailUrl) : undefined}
          controls
          playsInline
          preload="metadata"
          className={styles.postMedia}
        />
      )}

      {post.postType === "image" && post.mediaUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={mediaFullUrl(post.mediaUrl)}
          alt={post.title || "Post image"}
          className={styles.postMedia}
          style={{ objectFit: "cover", background: "#f0f2f5" }}
        />
      )}

      <div className={styles.postStats}>
        <span>{post.likesCount} {post.likesCount === 1 ? "like" : "likes"}</span>
        <span>
          {post.commentsCount} {post.commentsCount === 1 ? "comment" : "comments"} •{" "}
          {post.shares} {post.shares === 1 ? "share" : "shares"}
        </span>
      </div>

      <div className={styles.postButtons}>
        <button
          type="button"
          className={`${styles.postActionBtn} ${
            post.isLiked ? styles.postActionLiked : ""
          }`}
          onClick={handleLike}
        >
          <ThumbsUp size={18} />
          <span>{post.isLiked ? "Liked" : "Like"}</span>
        </button>

        <button
          type="button"
          className={styles.postActionBtn}
          onClick={() => setShowComments((v) => !v)}
        >
          <MessageCircle size={18} />
          <span>Comment</span>
        </button>

        <button type="button" className={styles.postActionBtn} onClick={handleShare}>
          <Share2 size={18} />
          <span>{copied ? "Copied!" : "Share"}</span>
        </button>
      </div>

      {showComments && (
        <div className={styles.commentsSection}>
          {post.comments.map((c) => (
            <div key={c.id} className={styles.commentRow}>
              <UserAvatar
                name={c.author?.name}
                avatarUrl={c.author?.avatarUrl}
                size={30}
              />
              <div className={styles.commentBubble}>
                <Link
                  href={`/profile/${c.author?.id || ""}`}
                  style={{ fontWeight: 600, display: "block" }}
                >
                  {c.author?.name || "User"}
                </Link>
                <span>{c.text}</span>
              </div>
            </div>
          ))}

          {user && (
            <form className={styles.commentForm} onSubmit={handleComment}>
              <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size={30} />
              <input
                type="text"
                className={styles.commentInput}
                placeholder="Write a comment..."
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
              />
              <button
                type="submit"
                className={styles.primaryBtn}
                style={{ height: 34, padding: "0 12px", fontSize: 13 }}
                disabled={commenting || !commentText.trim()}
              >
                Send
              </button>
            </form>
          )}
        </div>
      )}
    </article>
  );
}
