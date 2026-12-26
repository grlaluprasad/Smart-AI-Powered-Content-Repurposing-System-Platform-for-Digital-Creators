import React, { ReactElement, useEffect, useRef, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button, Skeleton } from "@mantine/core";
import { showNotification } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "react-query";
import {
  PlayerPlay,
  Share,
  ThumbUp,
  Trash,
} from "tabler-icons-react";
import {
  deleteVideo,
  formatDuration,
  formatRelativeDate,
  formatViews,
  getAvatarColor,
  getVideoMeta,
  getVideoStreamUrl,
  getVideoThumbnailUrl,
  recordView,
  toggleLike,
  toggleSubscribe,
} from "../../api";
import { useMe } from "../../context/me";
import { useVideo } from "../../context/videos";
import HomePageLayout from "../../layout/Home";
import { QueryKeys } from "../../types";
import styles from "../../styles/YouTube.module.css";

function RecommendedItem({
  video,
}: {
  video: ReturnType<typeof useVideo>["videos"][number];
}) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const durationLabel = formatDuration(video.duration);

  return (
    <Link href={`/watch/${video.videoId}`} passHref>
      <a className={styles.recItem}>
        <div className={styles.recThumbWrap}>
          {!thumbFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={getVideoThumbnailUrl(video.videoId)}
              alt={video.title}
              className={styles.thumbImg}
              onError={() => setThumbFailed(true)}
              loading="lazy"
            />
          ) : (
            <div className={styles.thumbFallback}>
              <PlayerPlay size={22} />
            </div>
          )}
          {durationLabel && (
            <span className={styles.durationBadge}>{durationLabel}</span>
          )}
        </div>
        <div className={styles.recInfo}>
          <div className={styles.recTitle}>{video.title}</div>
          <div className={styles.recMeta}>{video.owner?.username || "Creator"}</div>
          <div className={styles.recMeta}>
            {formatViews(video.views)} • {formatRelativeDate(video.createdAt)}
          </div>
        </div>
      </a>
    </Link>
  );
}

function WatchVideoPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useMe();
  const { videos } = useVideo();
  const videoId =
    typeof router.query.videoId === "string" ? router.query.videoId : "";
  const viewedRef = useRef<string>("");

  const {
    data: video,
    isLoading,
    isError,
    refetch,
  } = useQuery(["videoMeta", videoId], () => getVideoMeta(videoId), {
    enabled: Boolean(videoId),
    retry: false,
  });

  useEffect(() => {
    if (!videoId || viewedRef.current === videoId) return;
    viewedRef.current = videoId;
    recordView(videoId)
      .then(() => {
        refetch();
      })
      .catch(() => undefined);
  }, [videoId, refetch]);

  const likeMutation = useMutation(() => toggleLike(videoId), {
    onSuccess: () => {
      refetch();
      queryClient.invalidateQueries(QueryKeys.likedVideos);
    },
    onError: () => {
      showNotification({
        title: "Sign in required",
        message: "Please sign in to like videos.",
        color: "yellow",
      });
      router.push("/auth/login");
    },
  });

  const subMutation = useMutation(
    (ownerId: string) => toggleSubscribe(ownerId),
    {
      onSuccess: () => {
        refetch();
        queryClient.invalidateQueries(QueryKeys.subscriptions);
        if (video?.owner?._id) {
          queryClient.invalidateQueries(["channelProfile", video.owner._id]);
        }
      },
      onError: () => {
        showNotification({
          title: "Sign in required",
          message: "Please sign in to subscribe to channels.",
          color: "yellow",
        });
        router.push("/auth/login");
      },
    }
  );

  const deleteMutation = useMutation(() => deleteVideo(videoId), {
    onSuccess: () => {
      queryClient.invalidateQueries(QueryKeys.videos);
      queryClient.invalidateQueries(QueryKeys.myVideos);
      if (user?._id) {
        queryClient.invalidateQueries(["channelVideos", user._id]);
      }
      showNotification({
        title: "Video deleted",
        message: "The video was removed.",
        color: "green",
      });
      router.push(user?._id ? `/channel/${user._id}` : "/");
    },
    onError: (err: any) => {
      showNotification({
        title: "Delete failed",
        message: err?.response?.data?.message || "Could not delete video.",
        color: "red",
      });
    },
  });

  const handleShare = () => {
    if (typeof window !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href).then(() => {
        showNotification({
          title: "Link copied",
          message: "Video link copied to clipboard.",
          color: "blue",
        });
      });
    }
  };

  const recommended = (videos || []).filter((v) => v.videoId !== videoId);
  const isOwner = Boolean(
    user && video?.owner?._id && String(user._id) === String(video.owner._id)
  );

  return (
    <>
      <Head>
        <title>
          {video?.title ? `${video.title} — StreamTube` : "Watch — StreamTube"}
        </title>
      </Head>

      <div className={styles.watchLayout}>
        {/* Primary Player Column */}
        <div>
          {!videoId || isLoading ? (
            <>
              <Skeleton height={420} radius={12} mb={16} />
              <Skeleton height={24} width="65%" mb={12} />
              <Skeleton height={48} width="100%" />
            </>
          ) : isError || !video ? (
            <div className={styles.emptyState}>
              <p className={styles.emptyTitle}>Video unavailable</p>
              <p className={styles.emptyText}>
                This video may have been removed or is set to private.
              </p>
              <Button variant="default" onClick={() => router.push("/")}>
                Back to Home
              </Button>
            </div>
          ) : (
            <>
              <div className={styles.playerWrap}>
                <video
                  key={video.videoId}
                  src={getVideoStreamUrl(video.videoId)}
                  poster={getVideoThumbnailUrl(video.videoId)}
                  className={styles.playerVideo}
                  controls
                  playsInline
                  autoPlay
                  id="video-player"
                />
              </div>

              <h1 className={styles.watchTitle}>
                {video.title || "Untitled Video"}
              </h1>

              <div className={styles.watchActionsBar}>
                <div className={styles.channelRow}>
                  <Link href={`/channel/${video.owner._id}`} passHref>
                    <a
                      className={styles.cardAvatar}
                      style={{
                        width: 42,
                        height: 42,
                        background: getAvatarColor(video.owner.username),
                      }}
                    >
                      {video.owner.username.charAt(0).toUpperCase()}
                    </a>
                  </Link>

                  <div>
                    <Link href={`/channel/${video.owner._id}`} passHref>
                      <a
                        style={{
                          fontSize: 16,
                          fontWeight: 600,
                          color: "#0f0f0f",
                          display: "block",
                        }}
                      >
                        {video.owner.username}
                      </a>
                    </Link>
                    <span style={{ fontSize: 12, color: "#606060" }}>
                      {video.owner.subscribersCount || 0}{" "}
                      {video.owner.subscribersCount === 1
                        ? "subscriber"
                        : "subscribers"}
                    </span>
                  </div>

                  {!isOwner && (
                    <button
                      type="button"
                      className={`${styles.subscribeBtn} ${
                        video.owner.isSubscribed ? styles.subscribedBtn : ""
                      }`}
                      onClick={() => subMutation.mutate(video.owner._id)}
                      disabled={subMutation.isLoading}
                    >
                      {video.owner.isSubscribed ? "Subscribed" : "Subscribe"}
                    </button>
                  )}
                </div>

                <div className={styles.actionGroup}>
                  <button
                    type="button"
                    className={`${styles.pillAction} ${
                      video.isLiked ? styles.pillActionActive : ""
                    }`}
                    onClick={() => likeMutation.mutate()}
                    disabled={likeMutation.isLoading}
                  >
                    <ThumbUp size={18} />
                    <span>{video.likesCount || 0}</span>
                  </button>

                  <button
                    type="button"
                    className={styles.pillAction}
                    onClick={handleShare}
                  >
                    <Share size={18} />
                    <span>Share</span>
                  </button>

                  {isOwner && (
                    <button
                      type="button"
                      className={styles.pillAction}
                      style={{ color: "#c92a2a" }}
                      onClick={() => deleteMutation.mutate()}
                      disabled={deleteMutation.isLoading}
                    >
                      <Trash size={17} />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </div>

              <div className={styles.descBox}>
                <div className={styles.descMeta}>
                  {formatViews(video.views)} •{" "}
                  {formatRelativeDate(video.createdAt)}
                </div>
                <div>
                  {video.description || "No description provided for this video."}
                </div>
                {video.tags && video.tags.length > 0 && (
                  <div className={styles.tagRow}>
                    {video.tags.map((tag) => (
                      <span key={tag} className={styles.tagPill}>
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Up Next Sidebar */}
        <aside>
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              marginBottom: 12,
              color: "#0f0f0f",
            }}
          >
            Up next
          </div>
          {recommended.length === 0 ? (
            <div style={{ fontSize: 13, color: "#606060" }}>
              No other videos available yet.
            </div>
          ) : (
            <div className={styles.recList}>
              {recommended.map((rec) => (
                <RecommendedItem key={rec.videoId} video={rec} />
              ))}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

WatchVideoPage.getLayout = function getLayout(page: ReactElement) {
  return <HomePageLayout>{page}</HomePageLayout>;
};

export default WatchVideoPage;
