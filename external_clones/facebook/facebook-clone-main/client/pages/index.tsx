import React, { useCallback, useEffect, useState } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import Layout from "../components/Layout";
import CreatePostBox from "../components/CreatePostBox";
import PostCard from "../components/PostCard";
import { fbApi, FbPost } from "../lib/api";
import styles from "../styles/Facebook.module.css";

export default function HomePage() {
  const router = useRouter();
  const [posts, setPosts] = useState<FbPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const loadFeed = useCallback(async (query?: string) => {
    setLoading(true);
    setError("");
    try {
      const data = await fbApi.getFeed(query ? { search: query } : undefined);
      setPosts(data);
    } catch (err: any) {
      setError(err?.message || "Could not load feed.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const q = typeof router.query.search === "string" ? router.query.search : "";
    setSearch(q);
    loadFeed(q);
  }, [router.query.search, loadFeed]);

  const handleCreated = (newPost: FbPost) => {
    setPosts((prev) => [newPost, ...prev]);
  };

  const handleDeleted = (postId: string) => {
    setPosts((prev) => prev.filter((p) => p.postId !== postId));
  };

  return (
    <Layout
      onSearch={(q) => {
        setSearch(q);
        loadFeed(q);
      }}
    >
      <Head>
        <title>Home — FaceBook</title>
      </Head>

      <CreatePostBox
        onCreated={handleCreated}
        defaultOpen={router.query.create === "1"}
      />

      {search && (
        <div
          className={styles.card}
          style={{ padding: "10px 16px", fontSize: 13, color: "#65676b" }}
        >
          Showing results for <strong>&ldquo;{search}&rdquo;</strong>
        </div>
      )}

      {loading ? (
        <div className={styles.emptyCard}>Loading feed...</div>
      ) : error ? (
        <div className={styles.emptyCard}>
          <p style={{ color: "#b42318", margin: "0 0 12px" }}>{error}</p>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => loadFeed(search)}
          >
            Retry
          </button>
        </div>
      ) : posts.length === 0 ? (
        <div className={styles.emptyCard}>
          <h3 style={{ margin: "0 0 6px", color: "#050505" }}>No posts yet</h3>
          <p style={{ margin: 0, fontSize: 14 }}>
            Create a post or publish a video from Repurpose.ai to get started.
          </p>
        </div>
      ) : (
        posts.map((post) => (
          <PostCard key={post.postId} post={post} onDeleted={handleDeleted} />
        ))
      )}
    </Layout>
  );
}
