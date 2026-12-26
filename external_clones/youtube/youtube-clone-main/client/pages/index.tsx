import React, { ReactElement } from "react";
import Head from "next/head";
import { Button, Skeleton } from "@mantine/core";
import { PlayerPlay, Refresh } from "tabler-icons-react";
import VideoTeaser from "../components/VideoTeaser";
import { useVideo } from "../context/videos";
import HomePageLayout from "../layout/Home";
import styles from "../styles/YouTube.module.css";

const CATEGORIES = [
  "All",
  "Tech",
  "AI",
  "Tutorial",
  "Music",
  "Gaming",
  "Education",
  "Lifestyle",
  "Vlog",
];

const Home = () => {
  const {
    videos,
    isLoading,
    isError,
    refetch,
    search,
    setSearch,
    selectedCategory,
    setSelectedCategory,
  } = useVideo();

  return (
    <>
      <Head>
        <title>StreamTube — Home</title>
      </Head>

      {/* Category Chips */}
      <div className={styles.chipsBar} role="tablist" aria-label="Categories">
        {CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            role="tab"
            aria-selected={selectedCategory === category}
            className={`${styles.chip} ${
              selectedCategory === category ? styles.chipActive : ""
            }`}
            onClick={() => setSelectedCategory(category)}
          >
            {category}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className={styles.videoGrid}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i}>
              <Skeleton height={180} radius={12} mb={12} />
              <div style={{ display: "flex", gap: 12 }}>
                <Skeleton height={36} width={36} circle />
                <div style={{ flex: 1 }}>
                  <Skeleton height={14} width="90%" mb={8} />
                  <Skeleton height={12} width="55%" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>Could not load videos</p>
          <p className={styles.emptyText}>
            Please make sure the StreamTube API server is running on port 4000.
          </p>
          <Button
            leftIcon={<Refresh size={16} />}
            variant="default"
            onClick={() => refetch()}
          >
            Retry
          </Button>
        </div>
      ) : videos.length === 0 ? (
        <div className={styles.emptyState}>
          <PlayerPlay size={44} color="#909090" />
          <p className={styles.emptyTitle}>
            {search || selectedCategory !== "All"
              ? "No matching videos found"
              : "No videos yet"}
          </p>
          <p className={styles.emptyText}>
            {search || selectedCategory !== "All"
              ? "Try a different search term or clear your active filter."
              : "Sign in and click Create in the top right to upload your first video."}
          </p>
          {(search || selectedCategory !== "All") && (
            <Button
              variant="default"
              onClick={() => {
                setSearch("");
                setSelectedCategory("All");
              }}
            >
              Show all videos
            </Button>
          )}
        </div>
      ) : (
        <div className={styles.videoGrid}>
          {videos.map((video) => (
            <VideoTeaser key={video.videoId} video={video} />
          ))}
        </div>
      )}
    </>
  );
};

Home.getLayout = function getLayout(page: ReactElement) {
  return <HomePageLayout>{page}</HomePageLayout>;
};

export default Home;
