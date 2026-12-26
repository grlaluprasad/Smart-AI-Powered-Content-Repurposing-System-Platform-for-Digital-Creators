import React, { ReactElement } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import { Button, Skeleton } from "@mantine/core";
import { useQuery } from "react-query";
import { ThumbUp } from "tabler-icons-react";
import { getLikedVideos } from "../api";
import { useMe } from "../context/me";
import HomePageLayout from "../layout/Home";
import VideoTeaser from "../components/VideoTeaser";
import { QueryKeys } from "../types";
import styles from "../styles/YouTube.module.css";

function LikedPage() {
  const router = useRouter();
  const { user } = useMe();

  const { data, isLoading } = useQuery(QueryKeys.likedVideos, getLikedVideos, {
    enabled: Boolean(user),
    retry: false,
  });

  if (!user) {
    return (
      <div className={styles.emptyState}>
        <ThumbUp size={42} color="#909090" />
        <p className={styles.emptyTitle}>Enjoy your favorite videos</p>
        <p className={styles.emptyText}>
          Sign in to access videos you have liked.
        </p>
        <Button color="red" onClick={() => router.push("/auth/login")}>
          Sign in
        </Button>
      </div>
    );
  }

  const list = Array.isArray(data) ? data : [];

  return (
    <>
      <Head>
        <title>Liked videos — StreamTube</title>
      </Head>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 20px" }}>
        Liked videos
      </h1>

      {isLoading ? (
        <div className={styles.videoGrid}>
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} height={220} radius={12} />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className={styles.emptyState}>
          <ThumbUp size={42} color="#909090" />
          <p className={styles.emptyTitle}>No liked videos yet</p>
          <p className={styles.emptyText}>
            Videos you like while watching will appear here.
          </p>
        </div>
      ) : (
        <div className={styles.videoGrid}>
          {list.map((video) => (
            <VideoTeaser key={video.videoId} video={video} />
          ))}
        </div>
      )}
    </>
  );
}

LikedPage.getLayout = function getLayout(page: ReactElement) {
  return <HomePageLayout>{page}</HomePageLayout>;
};

export default LikedPage;
