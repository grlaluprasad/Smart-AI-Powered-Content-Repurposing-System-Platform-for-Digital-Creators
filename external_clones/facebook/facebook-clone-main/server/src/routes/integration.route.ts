import busboy from "busboy";
import express, { Request, Response } from "express";
import fs from "fs";
import path from "path";
import { requireUser } from "../middleware/auth";
import { PostModel } from "../models/post.model";
import { UserModel } from "../models/user.model";
import { signUserToken } from "../utils/jwt";
import {
  ALLOWED_IMAGE_MIMES,
  ALLOWED_VIDEO_MIMES,
  MAX_VIDEO_BYTES,
  THUMB_DIR,
  VIDEO_DIR,
  ensureUploadDirs,
  formatPublicUser,
  generateVideoMeta,
} from "../utils/media";

const router = express.Router();

// POST /api/integrations/v1/auth/token — Exchange credentials once for scoped integration token
router.post("/auth/token", async (req: Request, res: Response) => {
  const loginId = String(req.body?.login || req.body?.email || req.body?.username || "")
    .trim()
    .toLowerCase();
  const password = String(req.body?.password || "");

  if (!loginId || !password) {
    return res.status(400).json({ message: "Login identifier and password are required." });
  }

  const user = await UserModel.findOne({
    $or: [{ email: loginId }, { username: loginId }],
  });
  if (!user || !user.comparePassword(password)) {
    return res.status(401).json({ message: "Invalid Facebook Clone credentials." });
  }

  const expiresInSeconds = 30 * 24 * 60 * 60; // 30 days
  const token = signUserToken(
    {
      userId: String(user._id),
      username: user.username,
      scope: "integration:publish",
    },
    "30d"
  );

  return res.status(200).json({
    access_token: token,
    token_type: "Bearer",
    scope: "integration:publish",
    expires_at: Date.now() + expiresInSeconds * 1000,
    user: {
      ...formatPublicUser(user),
      email: user.email,
    },
  });
});

// DELETE /api/integrations/v1/auth/token
router.delete("/auth/token", requireUser, (_req: Request, res: Response) => {
  return res.status(200).json({ revoked: true });
});

// GET /api/integrations/v1/me — Verify Bearer token
router.get("/me", requireUser, async (_req: Request, res: Response) => {
  const user = await UserModel.findById(res.locals.user.userId)
    .select("-password -__v")
    .lean();
  if (!user) return res.status(404).json({ message: "User not found" });
  return res.status(200).json({
    user: {
      ...formatPublicUser(user),
      email: (user as any).email,
    },
  });
});

// POST /api/integrations/v1/posts — Multipart video post upload from AI platform
router.post("/posts", requireUser, async (req: Request, res: Response) => {
  ensureUploadDirs();
  const userId = res.locals.user.userId;

  const bb = busboy({
    headers: req.headers,
    limits: { fileSize: MAX_VIDEO_BYTES, files: 2 },
  });

  const fields: Record<string, string> = {};
  const post = new PostModel({
    author: userId,
    postType: "video",
    privacy: "public",
    source: "repurpose_ai",
  });

  let savedVideoFull = "";
  let savedThumbFull = "";
  let fileError: string | null = null;
  let hasVideo = false;
  const writes: Promise<void>[] = [];

  bb.on("field", (k, v) => {
    fields[k] = String(v || "").trim();
  });

  bb.on("file", (fieldName, file, info) => {
    const mime = (info.mimeType || "").toLowerCase();

    if (fieldName === "video" || fieldName === "file") {
      const ext = ALLOWED_VIDEO_MIMES[mime];
      if (!ext) {
        fileError = `Unsupported video MIME type: ${mime}. Allowed: mp4, webm, mov.`;
        file.resume();
        return;
      }
      hasVideo = true;
      const fname = `${post.postId}.${ext}`;
      savedVideoFull = path.join(VIDEO_DIR, fname);
      post.mediaPath = fname;
      post.mediaMime = mime;

      const out = fs.createWriteStream(savedVideoFull);
      writes.push(
        new Promise<void>((resolve, reject) => {
          file.on("limit", () => {
            fileError = "Video exceeds 250 MB limit.";
            out.destroy();
            resolve();
          });
          out.on("finish", resolve);
          out.on("error", reject);
          file.on("error", reject);
        })
      );
      file.pipe(out);
    } else if (fieldName === "thumbnail") {
      const ext = ALLOWED_IMAGE_MIMES[mime];
      if (!ext) {
        file.resume();
        return;
      }
      const fname = `${post.postId}_thumb.${ext}`;
      savedThumbFull = path.join(THUMB_DIR, fname);
      post.thumbnailPath = fname;
      const out = fs.createWriteStream(savedThumbFull);
      writes.push(
        new Promise<void>((resolve, reject) => {
          out.on("finish", resolve);
          out.on("error", reject);
          file.on("error", reject);
        })
      );
      file.pipe(out);
    } else {
      file.resume();
    }
  });

  bb.on("close", async () => {
    try {
      await Promise.all(writes);

      const idempotencyKey = (
        fields.idempotency_key ||
        fields.idempotencyKey ||
        ""
      ).slice(0, 128);

      if (idempotencyKey) {
        const existing = await PostModel.findOne({
          author: userId,
          idempotencyKey,
        }).lean();
        if (existing) {
          if (savedVideoFull && fs.existsSync(savedVideoFull)) fs.rmSync(savedVideoFull, { force: true });
          if (savedThumbFull && fs.existsSync(savedThumbFull)) fs.rmSync(savedThumbFull, { force: true });
          return res.status(200).json({
            post_id: existing.postId,
            status: "published",
            duplicate_prevented: true,
            post_url: `/post/${existing.postId}`,
            stream_url: `/api/posts/media/${existing.postId}`,
            thumbnail_url: existing.thumbnailPath
              ? `/api/posts/thumbnail/${existing.postId}`
              : null,
          });
        }
      }

      if (fileError) {
        if (savedVideoFull && fs.existsSync(savedVideoFull)) fs.rmSync(savedVideoFull, { force: true });
        if (savedThumbFull && fs.existsSync(savedThumbFull)) fs.rmSync(savedThumbFull, { force: true });
        return res.status(400).json({ message: fileError });
      }
      if (!hasVideo || !savedVideoFull || !fs.existsSync(savedVideoFull)) {
        return res.status(400).json({ message: "Missing video file in field 'video'." });
      }

      post.title = (fields.title || "").slice(0, 180);
      post.content = (fields.description || fields.caption || fields.content || "").slice(0, 5000);
      post.privacy = ["public", "friends", "private"].includes((fields.privacy || "").toLowerCase())
        ? (fields.privacy.toLowerCase() as any)
        : "public";
      if (idempotencyKey) {
        post.idempotencyKey = idempotencyKey;
      }

      const meta = await generateVideoMeta(savedVideoFull, post.postId);
      if (!post.thumbnailPath && meta.thumbnailName) {
        post.thumbnailPath = meta.thumbnailName;
      }
      if (meta.duration) {
        post.duration = meta.duration;
      }

      await post.save();

      return res.status(201).json({
        post_id: post.postId,
        status: "published",
        duplicate_prevented: false,
        title: post.title,
        privacy: post.privacy,
        post_url: `/post/${post.postId}`,
        stream_url: `/api/posts/media/${post.postId}`,
        thumbnail_url: post.thumbnailPath
          ? `/api/posts/thumbnail/${post.postId}`
          : null,
      });
    } catch (err: any) {
      if (savedVideoFull && fs.existsSync(savedVideoFull)) fs.rmSync(savedVideoFull, { force: true });
      return res.status(500).json({ message: err?.message || "Failed to publish video post." });
    }
  });

  req.pipe(bb);
});

// GET /api/integrations/v1/posts/:postId — Status check
router.get("/posts/:postId", requireUser, async (req: Request, res: Response) => {
  const post = await PostModel.findOne({
    postId: req.params.postId,
    author: res.locals.user.userId,
  }).lean();
  if (!post) return res.status(404).json({ message: "Post not found" });
  return res.json({
    post_id: post.postId,
    status: "published",
    title: post.title,
    privacy: post.privacy,
    post_url: `/post/${post.postId}`,
    stream_url: `/api/posts/media/${post.postId}`,
    thumbnail_url: post.thumbnailPath ? `/api/posts/thumbnail/${post.postId}` : null,
  });
});

export default router;
