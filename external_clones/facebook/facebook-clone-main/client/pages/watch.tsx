import React, { useEffect, useState } from "react";
import Head from "next/head";
import Layout from "../components/Layout";
import PostCard from "../components/PostCard";
import { fbApi, FbPost } from "../lib/api";
import styles from "../styles/Facebook.module.css";

export default function WatchPage() {
  const [videos, setVideos] = useState<FbPost[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fbApi
      .getWatchVideos()
      .then(setVideos)
      .finally(() => setLoading(false));
  }, []);

  return (
    <Layout>
      <Head>
        <title>Watch Videos — FaceBook</title>
      </Head>

      <div className={styles.card} style={{ padding: "14px 18px" }}>
        <h1 style={{ fontSize: 20, margin: 0 }}>Watch Videos</h1>
        <p style={{ fontSize: 13, color: "#65676b", margin: "4px 0 0" }}>
          Videos uploaded directly or published from Repurpose.ai.
        </p>
      </div>

      {loading ? (
        <div className={styles.emptyCard}>Loading videos...</div>
      ) : videos.length === 0 ? (
        <div className={styles.emptyCard}>
          <h3 style={{ margin: "0 0 6px", color: "#050505" }}>No videos yet</h3>
          <p style={{ margin: 0, fontSize: 14 }}>
            Upload a video from the Home feed to see it here.
          </p>
        </div>
      ) : (
        videos.map((v) => (
          <PostCard
            key={v.postId}
            post={v}
            onDeleted={(id) => setVideos((prev) => prev.filter((x) => x.postId !== id))}
          />
        ))
      )}
    </Layout>
  );
}
