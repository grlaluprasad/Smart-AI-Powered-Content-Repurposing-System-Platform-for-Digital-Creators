import React, { useEffect, useState } from "react";
import { Image as ImageIcon, Smile, Video, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { fbApi, FbPost } from "../lib/api";
import { UserAvatar } from "./Layout";
import styles from "../styles/Facebook.module.css";

export default function CreatePostBox({
  onCreated,
  defaultOpen = false,
}: {
  onCreated: (post: FbPost) => void;
  defaultOpen?: boolean;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(defaultOpen);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [privacy, setPrivacy] = useState<"public" | "friends" | "private">("public");
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (defaultOpen && user) setOpen(true);
  }, [defaultOpen, user]);

  useEffect(() => {
    if (!mediaFile) {
      setPreviewUrl("");
      return;
    }
    const u = URL.createObjectURL(mediaFile);
    setPreviewUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [mediaFile]);

  if (!user) return null;

  const isVideo = Boolean(mediaFile && mediaFile.type.startsWith("video/"));

  const reset = () => {
    setTitle("");
    setContent("");
    setPrivacy("public");
    setMediaFile(null);
    setThumbFile(null);
    setError("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaFile && !content.trim() && !title.trim()) {
      setError("Write something or attach an image/video.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      let created: FbPost;
      if (mediaFile) {
        const fd = new FormData();
        fd.append(isVideo ? "video" : "image", mediaFile);
        if (thumbFile && isVideo) fd.append("thumbnail", thumbFile);
        fd.append("title", title.trim());
        fd.append("content", content.trim());
        fd.append("privacy", privacy);
        created = await fbApi.createMediaPost(fd);
      } else {
        created = await fbApi.createTextPost({
          title: title.trim(),
          content: content.trim(),
          privacy,
        });
      }
      onCreated(created);
      reset();
      setOpen(false);
    } catch (err: any) {
      setError(err?.message || "Failed to publish post.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className={styles.card}>
        <div className={styles.composerTop}>
          <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size={40} />
          <button
            type="button"
            className={styles.composerInputBtn}
            onClick={() => setOpen(true)}
          >
            What&apos;s on your mind, {user.name.split(" ")[0]}?
          </button>
        </div>
        <div className={styles.composerActions}>
          <button
            type="button"
            className={styles.composerActionBtn}
            onClick={() => setOpen(true)}
          >
            <Video size={20} color="#f3425f" />
            <span>Video</span>
          </button>
          <button
            type="button"
            className={styles.composerActionBtn}
            onClick={() => setOpen(true)}
          >
            <ImageIcon size={20} color="#45bd62" />
            <span>Photo</span>
          </button>
          <button
            type="button"
            className={styles.composerActionBtn}
            onClick={() => setOpen(true)}
          >
            <Smile size={20} color="#f7b928" />
            <span>Post</span>
          </button>
        </div>
      </div>

      {open && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
          <div className={styles.modalCard}>
            <div className={styles.modalHeader}>
              <span>Create post</span>
              <button
                type="button"
                className={styles.circleBtn}
                onClick={() => {
                  setOpen(false);
                  reset();
                }}
              >
                <X size={18} />
              </button>
            </div>
            <form className={styles.modalBody} onSubmit={handleSubmit}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size={40} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>{user.name}</div>
                  <select
                    value={privacy}
                    onChange={(e) => setPrivacy(e.target.value as any)}
                    style={{
                      fontSize: 12,
                      padding: "2px 6px",
                      borderRadius: 4,
                      border: "1px solid #ccd0d5",
                    }}
                  >
                    <option value="public">Public</option>
                    <option value="friends">Friends</option>
                    <option value="private">Only me</option>
                  </select>
                </div>
              </div>

              {error && <div className={styles.alertError}>{error}</div>}

              <div>
                <label className={styles.fieldLabel} htmlFor="fb-post-title">
                  Title (optional)
                </label>
                <input
                  id="fb-post-title"
                  className={styles.input}
                  placeholder="Add a title for your video or post"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div>
                <label className={styles.fieldLabel} htmlFor="fb-post-content">
                  Description / Post text
                </label>
                <textarea
                  id="fb-post-content"
                  className={styles.textarea}
                  placeholder={`What's on your mind, ${user.name.split(" ")[0]}?`}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                />
              </div>

              <div>
                <label className={styles.fieldLabel} htmlFor="fb-post-media">
                  Photo or Video (MP4, WebM, MOV, JPG, PNG, WebP)
                </label>
                <input
                  id="fb-post-media"
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp,image/gif"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setMediaFile(f);
                  }}
                />
              </div>

              {isVideo && (
                <div>
                  <label className={styles.fieldLabel} htmlFor="fb-post-thumb">
                    Custom Thumbnail (optional — auto-generated if empty)
                  </label>
                  <input
                    id="fb-post-thumb"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setThumbFile(e.target.files?.[0] || null)}
                  />
                </div>
              )}

              {previewUrl && (
                <div
                  style={{
                    borderRadius: 8,
                    overflow: "hidden",
                    border: "1px solid #e4e6eb",
                    background: "#000",
                  }}
                >
                  {isVideo ? (
                    <video
                      src={previewUrl}
                      controls
                      style={{ width: "100%", maxHeight: 260, display: "block" }}
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={previewUrl}
                      alt="Preview"
                      style={{ width: "100%", maxHeight: 260, objectFit: "contain", display: "block" }}
                    />
                  )}
                </div>
              )}

              <button
                type="submit"
                className={styles.primaryBtn}
                disabled={submitting}
                style={{ width: "100%", height: 40 }}
              >
                {submitting ? "Publishing..." : "Post"}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
