import React, { ReactElement } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import { Button, Skeleton } from "@mantine/core";
import { showNotification } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "react-query";
import { Video as VideoIcon } from "tabler-icons-react";
import {
  getAvatarColor,
  getChannelProfile,
  getChannelVideos,
  getMyVideos,
  toggleSubscribe,
} from "../../api";
import { useMe } from "../../context/me";
import HomePageLayout from "../../layout/Home";
import VideoTeaser from "../../components/VideoTeaser";
import { QueryKeys } from "../../types";
import styles from "../../styles/YouTube.module.css";

function ChannelPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useMe();

  const rawId =
    typeof router.query.userId === "string" ? router.query.userId : "";
  const isMeAlias = rawId === "me";
  const resolvedUserId = isMeAlias ? user?._id || "" : rawId;
  const isOwner = Boolean(
    user && resolvedUserId && String(user._id) === String(resolvedUserId)
  );

  const {
    data: profile,
    isLoading: profileLoading,
    isError: profileError,
    refetch: refetchProfile,
  } = useQuery(
    ["channelProfile", resolvedUserId],
    () => getChannelProfile(resolvedUserId),
    {
      enabled: Boolean(resolvedUserId),
      retry: false,
    }
  );

  const {
    data: videos,
    isLoading: videosLoading,
    isError: videosError,
  } = useQuery(
    isOwner ? [QueryKeys.myVideos, resolvedUserId] : ["channelVideos", resolvedUserId],
    () => (isOwner ? getMyVideos() : getChannelVideos(resolvedUserId)),
    {
      enabled: Boolean(resolvedUserId),
      retry: false,
    }
  );

  const subMutation = useMutation(
    () => toggleSubscribe(resolvedUserId),
    {
      onSuccess: () => {
        refetchProfile();
        queryClient.invalidateQueries(QueryKeys.subscriptions);
      },
      onError: () => {
        showNotification({
          title: "Sign in required",
          message: "Please sign in to subscribe.",
          color: "yellow",
        });
        router.push("/auth/login");
      },
    }
  );

  if (isMeAlias && !user) {
    return (
      <div className={styles.emptyState}>
        <p className={styles.emptyTitle}>Sign in to view your channel</p>
        <p className={styles.emptyText}>
          Access your uploaded videos, drafts, and channel details.
        </p>
        <Button color="red" onClick={() => router.push("/auth/login")}>
          Sign in
        </Button>
      </div>
    );
  }

  if (profileLoading || !resolvedUserId) {
    return (
      <div className={styles.channelContainer}>
        <Skeleton height={160} radius={16} mb={20} />
        <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
          <Skeleton height={112} width={112} circle />
          <div style={{ flex: 1 }}>
            <Skeleton height={28} width={220} mb={10} />
            <Skeleton height={16} width={300} />
          </div>
        </div>
      </div>
    );
  }

  if (profileError || !profile) {
    return (
      <div className={styles.emptyState}>
        <p className={styles.emptyTitle}>Channel not found</p>
        <p className={styles.emptyText}>
          This channel does not exist or could not be loaded.
        </p>
        <Button variant="default" onClick={() => router.push("/")}>
          Back to Home
        </Button>
      </div>
    );
  }

  const list = Array.isArray(videos) ? videos : [];

  return (
    <>
      <Head>
        <title>{profile.username} — StreamTube</title>
      </Head>

      <div className={styles.channelContainer}>
        <div className={styles.channelBanner} />

        <div className={styles.channelHeader}>
          <div className={styles.channelIdentity}>
            <div
              className={styles.channelAvatarLg}
              style={{ background: getAvatarColor(profile.username) }}
            >
              {profile.username.charAt(0).toUpperCase()}
            </div>

            <div>
              <h1 className={styles.channelName}>{profile.username}</h1>
              <div className={styles.channelMeta}>
                @{profile.username.toLowerCase().replace(/\s+/g, "")} •{" "}
                {profile.subscribersCount}{" "}
                {profile.subscribersCount === 1 ? "subscriber" : "subscribers"}{" "}
                • {list.length} {list.length === 1 ? "video" : "videos"}
              </div>
              <div className={styles.channelBio}>
                {profile.bio ||
                  (isOwner
                    ? "Your creator channel on StreamTube."
                    : `Videos uploaded by ${profile.username}.`)}
              </div>
            </div>
          </div>

          {!isOwner && (
            <button
              type="button"
              className={`${styles.subscribeBtn} ${
                profile.isSubscribed ? styles.subscribedBtn : ""
              }`}
              onClick={() => subMutation.mutate()}
              disabled={subMutation.isLoading}
            >
              {profile.isSubscribed ? "Subscribed" : "Subscribe"}
            </button>
          )}
        </div>

        <div className={styles.channelTabs}>
          <div className={`${styles.channelTab} ${styles.channelTabActive}`}>
            Videos ({list.length})
          </div>
        </div>

        {videosLoading ? (
          <div className={styles.videoGrid}>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i}>
                <Skeleton height={180} radius={12} mb={10} />
                <Skeleton height={14} width="80%" mb={6} />
                <Skeleton height={12} width="50%" />
              </div>
            ))}
          </div>
        ) : videosError ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>Could not load channel videos</p>
          </div>
        ) : list.length === 0 ? (
          <div className={styles.emptyState}>
            <VideoIcon size={44} color="#909090" />
            <p className={styles.emptyTitle}>No videos uploaded yet</p>
            <p className={styles.emptyText}>
              {isOwner
                ? "Click Create in the top right to upload your first video."
                : "This creator has not published any public videos yet."}
            </p>
          </div>
        ) : (
          <div className={styles.videoGrid}>
            {list.map((video) => (
              <VideoTeaser
                key={video.videoId}
                video={video}
                showStatusBadge={isOwner}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

ChannelPage.getLayout = function getLayout(page: ReactElement) {
  return <HomePageLayout>{page}</HomePageLayout>;
};

export default ChannelPage;
