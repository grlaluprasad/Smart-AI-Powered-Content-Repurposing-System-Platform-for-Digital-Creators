import React, { useState } from "react";
import Link from "next/link";
import { PlayerPlay } from "tabler-icons-react";
import { Video } from "../types";
import {
  formatDuration,
  formatRelativeDate,
  formatViews,
  getAvatarColor,
  getVideoThumbnailUrl,
} from "../api";
import styles from "../styles/YouTube.module.css";

function VideoTeaser({
  video,
  showStatusBadge = false,
}: {
  video: Video;
  showStatusBadge?: boolean;
}) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const durationLabel = formatDuration(video.duration);
  const ownerName = video.owner?.username || "Creator";
  const ownerId = video.owner?._id;
  const thumbSrc = video.thumbnailUrl
    ? getVideoThumbnailUrl(video.videoId)
    : getVideoThumbnailUrl(video.videoId);

  return (
    <article className={styles.card}>
      <Link href={`/watch/${video.videoId}`} passHref>
        <a className={styles.thumbWrap} aria-label={video.title}>
          {!thumbFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbSrc}
              alt={video.title}
              className={styles.thumbImg}
              onError={() => setThumbFailed(true)}
              loading="lazy"
            />
          ) : (
            <div className={styles.thumbFallback}>
              <PlayerPlay size={34} />
              <span>{video.extension?.toUpperCase() || "VIDEO"}</span>
            </div>
          )}

          {showStatusBadge && (!video.published || video.privacy === "private") && (
            <span className={styles.statusBadge}>
              {!video.published ? "Draft" : "Private"}
            </span>
          )}

          {durationLabel && (
            <span className={styles.durationBadge}>{durationLabel}</span>
          )}
        </a>
      </Link>

      <div className={styles.cardMeta}>
        {ownerId ? (
          <Link href={`/channel/${ownerId}`} passHref>
            <a
              className={styles.cardAvatar}
              style={{ background: getAvatarColor(ownerName) }}
              title={ownerName}
            >
              {ownerName.charAt(0).toUpperCase()}
            </a>
          </Link>
        ) : (
          <span
            className={styles.cardAvatar}
            style={{ background: getAvatarColor(ownerName) }}
          >
            {ownerName.charAt(0).toUpperCase()}
          </span>
        )}

        <div className={styles.cardInfo}>
          <Link href={`/watch/${video.videoId}`} passHref>
            <a>
              <h3 className={styles.cardTitle}>
                {video.title || "Untitled Video"}
              </h3>
            </a>
          </Link>

          {ownerId ? (
            <Link href={`/channel/${ownerId}`} passHref>
              <a className={styles.cardChannel}>{ownerName}</a>
            </Link>
          ) : (
            <span className={styles.cardChannel}>{ownerName}</span>
          )}

          <div className={styles.cardStats}>
            {formatViews(video.views)} • {formatRelativeDate(video.createdAt)}
          </div>
        </div>
      </div>
    </article>
  );
}

export default VideoTeaser;
