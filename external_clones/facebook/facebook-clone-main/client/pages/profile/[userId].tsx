import React, { useCallback, useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { Briefcase, Edit3, MapPin, Play, X } from "lucide-react";
import Layout from "../../components/Layout";
import PostCard from "../../components/PostCard";
import { useAuth } from "../../context/AuthContext";
import { fbApi, FbPost, FbUser, formatDuration, mediaFullUrl } from "../../lib/api";
import styles from "../../styles/Facebook.module.css";

export default function ProfilePage() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const rawId = typeof router.query.userId === "string" ? router.query.userId : "";
  const resolvedId = rawId === "me" ? user?.id || "" : rawId;

  const [profile, setProfile] = useState<FbUser | null>(null);
  const [posts, setPosts] = useState<FbPost[]>([]);
  const [tab, setTab] = useState<"posts" | "videos">("posts");
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);

  // Edit profile form
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [work, setWork] = useState("");
  const [location, setLocation] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!resolvedId) return;
    setLoading(true);
    try {
      const [p, list] = await Promise.all([
        fbApi.getProfile(resolvedId),
        fbApi.getUserPosts(resolvedId),
      ]);
      setProfile(p);
      setPosts(list);
      setName(p.name || "");
      setBio(p.bio || "");
      setWork(p.work || "");
      setLocation(p.location || "");
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [resolvedId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append("name", name.trim());
      fd.append("bio", bio.trim());
      fd.append("work", work.trim());
      fd.append("location", location.trim());
      if (avatarFile) fd.append("avatar", avatarFile);
      if (coverFile) fd.append("cover", coverFile);
      await fbApi.updateMyProfile(fd);
      await refreshUser();
      await loadProfile();
      setEditOpen(false);
      setAvatarFile(null);
      setCoverFile(null);
    } finally {
      setSaving(false);
    }
  };

  const videosOnly = posts.filter((p) => p.postType === "video");
  const isOwner = Boolean(user && profile && user.id === profile.id);

  return (
    <Layout wide>
      <Head>
        <title>{profile ? `${profile.name} — FaceBook` : "Profile — FaceBook"}</title>
      </Head>

      {loading ? (
        <div className={styles.emptyCard}>Loading profile...</div>
      ) : !profile ? (
        <div className={styles.emptyCard}>
          <h3 style={{ margin: "0 0 8px", color: "#050505" }}>Profile not found</h3>
          <Link href="/" className={styles.secondaryBtn}>
            Back to Home
          </Link>
        </div>
      ) : (
        <>
          <div className={styles.profileCard}>
            <div className={styles.coverPhoto}>
              {profile.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={mediaFullUrl(profile.coverUrl)} alt="Cover" />
              )}
            </div>

            <div className={styles.profileInfoBar}>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 18, flexWrap: "wrap" }}>
                <div className={styles.profileAvatarWrap}>
                  {profile.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={mediaFullUrl(profile.avatarUrl)} alt={profile.name} />
                  ) : (
                    profile.name.charAt(0).toUpperCase()
                  )}
                </div>
                <div style={{ paddingBottom: 8 }}>
                  <h1 className={styles.profileName}>{profile.name}</h1>
                  <div style={{ fontSize: 14, color: "#65676b" }}>
                    @{profile.username} • {posts.length} posts • {videosOnly.length} videos
                  </div>
                  {profile.bio && (
                    <div style={{ fontSize: 14, color: "#050505", marginTop: 4 }}>
                      {profile.bio}
                    </div>
                  )}
                  <div style={{ display: "flex", gap: 14, marginTop: 6, fontSize: 13, color: "#65676b" }}>
                    {profile.work && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <Briefcase size={14} /> {profile.work}
                      </span>
                    )}
                    {profile.location && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <MapPin size={14} /> {profile.location}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {isOwner && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setEditOpen(true)}
                >
                  <Edit3 size={16} /> Edit profile
                </button>
              )}
            </div>

            <div className={styles.profileTabs}>
              <button
                type="button"
                className={`${styles.profileTab} ${
                  tab === "posts" ? styles.profileTabActive : ""
                }`}
                onClick={() => setTab("posts")}
              >
                Posts ({posts.length})
              </button>
              <button
                type="button"
                className={`${styles.profileTab} ${
                  tab === "videos" ? styles.profileTabActive : ""
                }`}
                onClick={() => setTab("videos")}
              >
                Videos ({videosOnly.length})
              </button>
            </div>
          </div>

          {tab === "posts" ? (
            posts.length === 0 ? (
              <div className={styles.emptyCard}>
                No posts on this profile yet.
              </div>
            ) : (
              <div style={{ maxWidth: 680, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
                {posts.map((post) => (
                  <PostCard
                    key={post.postId}
                    post={post}
                    onDeleted={(id) => setPosts((prev) => prev.filter((p) => p.postId !== id))}
                  />
                ))}
              </div>
            )
          ) : videosOnly.length === 0 ? (
            <div className={styles.emptyCard}>
              No videos uploaded yet.
            </div>
          ) : (
            <div className={styles.videoGrid}>
              {videosOnly.map((v) => (
                <Link key={v.postId} href={`/post/${v.postId}`} className={styles.videoTile}>
                  <div className={styles.videoThumbWrap}>
                    {v.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={mediaFullUrl(v.thumbnailUrl)} alt={v.title || "Video"} />
                    ) : (
                      <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}>
                        <Play size={32} />
                      </div>
                    )}
                    {formatDuration(v.duration) && (
                      <span className={styles.durationTag}>{formatDuration(v.duration)}</span>
                    )}
                  </div>
                  <div style={{ padding: "10px 12px" }}>
                    <div style={{ fontWeight: 600, fontSize: 14, color: "#050505" }}>
                      {v.title || "Untitled Video"}
                    </div>
                    <div style={{ fontSize: 12, color: "#65676b", marginTop: 2 }}>
                      {v.likesCount} likes • {v.commentsCount} comments
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </>
      )}

      {editOpen && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
          <div className={styles.modalCard}>
            <div className={styles.modalHeader}>
              <span>Edit profile</span>
              <button type="button" className={styles.circleBtn} onClick={() => setEditOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form className={styles.modalBody} onSubmit={handleSaveProfile}>
              <div>
                <label className={styles.fieldLabel}>Full name</label>
                <input className={styles.input} value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <label className={styles.fieldLabel}>Bio</label>
                <textarea className={styles.textarea} value={bio} onChange={(e) => setBio(e.target.value)} />
              </div>
              <div>
                <label className={styles.fieldLabel}>Work</label>
                <input className={styles.input} value={work} onChange={(e) => setWork(e.target.value)} />
              </div>
              <div>
                <label className={styles.fieldLabel}>Location</label>
                <input className={styles.input} value={location} onChange={(e) => setLocation(e.target.value)} />
              </div>
              <div>
                <label className={styles.fieldLabel}>Profile picture</label>
                <input type="file" accept="image/*" onChange={(e) => setAvatarFile(e.target.files?.[0] || null)} />
              </div>
              <div>
                <label className={styles.fieldLabel}>Cover image</label>
                <input type="file" accept="image/*" onChange={(e) => setCoverFile(e.target.files?.[0] || null)} />
              </div>
              <button type="submit" className={styles.primaryBtn} disabled={saving}>
                {saving ? "Saving..." : "Save changes"}
              </button>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}
