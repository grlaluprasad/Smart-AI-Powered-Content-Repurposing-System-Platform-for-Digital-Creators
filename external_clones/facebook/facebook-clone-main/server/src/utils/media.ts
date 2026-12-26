import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export const UPLOAD_ROOT = path.join(process.cwd(), "uploads");
export const VIDEO_DIR = path.join(UPLOAD_ROOT, "videos");
export const IMAGE_DIR = path.join(UPLOAD_ROOT, "images");
export const THUMB_DIR = path.join(UPLOAD_ROOT, "thumbnails");
export const AVATAR_DIR = path.join(UPLOAD_ROOT, "avatars");

export const ALLOWED_VIDEO_MIMES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

export const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const MAX_VIDEO_BYTES = 250 * 1024 * 1024; // 250 MB
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB

export function ensureUploadDirs() {
  [UPLOAD_ROOT, VIDEO_DIR, IMAGE_DIR, THUMB_DIR, AVATAR_DIR].forEach((dir) => {
    fs.mkdirSync(dir, { recursive: true });
  });
}

export function getVideoMime(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".webm") return "video/webm";
  if (ext === ".mov") return "video/quicktime";
  return "video/mp4";
}

export async function generateVideoMeta(
  filePath: string,
  postId: string
): Promise<{ thumbnailName?: string; duration?: number }> {
  ensureUploadDirs();
  let duration: number | undefined;
  let thumbnailName: string | undefined;

  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 10000 }
    );
    const parsed = parseFloat(stdout.trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      duration = Math.round(parsed);
    }
  } catch {
    // ffprobe optional
  }

  try {
    const seek = duration && duration > 2 ? "1" : "0";
    const name = `${postId}.jpg`;
    const target = path.join(THUMB_DIR, name);
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-ss",
        seek,
        "-i",
        filePath,
        "-frames:v",
        "1",
        "-q:v",
        "3",
        "-vf",
        "scale=720:-1",
        target,
      ],
      { timeout: 15000 }
    );
    if (fs.existsSync(target) && fs.statSync(target).size > 0) {
      thumbnailName = name;
    }
  } catch {
    // ffmpeg optional
  }

  return { thumbnailName, duration };
}

export function formatPublicUser(u: any) {
  if (!u) return null;
  const id = String(u._id || u.id || "");
  return {
    id,
    name: u.name || u.username || "User",
    username: u.username || "user",
    bio: u.bio || "",
    location: u.location || "",
    work: u.work || "",
    avatarUrl: u.avatarPath ? `/api/users/avatar/${id}` : null,
    coverUrl: u.coverPath ? `/api/users/cover/${id}` : null,
    createdAt: u.createdAt,
  };
}

export function formatPost(p: any, requesterId?: string | null) {
  const likes = Array.isArray(p.likes) ? p.likes : [];
  const comments = Array.isArray(p.comments) ? p.comments : [];
  return {
    id: String(p._id),
    postId: p.postId,
    postType: p.postType,
    title: p.title || "",
    content: p.content || "",
    privacy: p.privacy || "public",
    source: p.source || "web",
    duration: p.duration || 0,
    likesCount: likes.length,
    isLiked: requesterId ? likes.includes(requesterId) : false,
    shares: p.shares || 0,
    commentsCount: comments.length,
    comments: comments.map((c: any) => ({
      id: String(c._id),
      text: c.text,
      createdAt: c.createdAt,
      author: formatPublicUser(c.author),
    })),
    mediaUrl: p.mediaPath ? `/api/posts/media/${p.postId}` : null,
    thumbnailUrl: p.thumbnailPath ? `/api/posts/thumbnail/${p.postId}` : null,
    author: formatPublicUser(p.author),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}
