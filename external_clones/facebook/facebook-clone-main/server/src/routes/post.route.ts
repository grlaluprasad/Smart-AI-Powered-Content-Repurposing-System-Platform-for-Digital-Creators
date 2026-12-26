import busboy from "busboy";
import express, { Request, Response } from "express";
import fs from "fs";
import mongoose from "mongoose";
import path from "path";
import { requireUser } from "../middleware/auth";
import { PostModel } from "../models/post.model";
import {
  ALLOWED_IMAGE_MIMES,
  ALLOWED_VIDEO_MIMES,
  IMAGE_DIR,
  MAX_VIDEO_BYTES,
  THUMB_DIR,
  VIDEO_DIR,
  ensureUploadDirs,
  formatPost,
  generateVideoMeta,
  getVideoMime,
} from "../utils/media";

const router = express.Router();
const CHUNK_SIZE = 1024 * 1024;

// GET /api/posts (Home Feed — supports ?search=&type=video|image|text)
router.get("/", async (req: Request, res: Response) => {
  const requesterId = res.locals.user?.userId || null;
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const type = typeof req.query.type === "string" ? req.query.type.trim().toLowerCase() : "";

  const query: Record<string, any> = requesterId
    ? { $or: [{ privacy: "public" }, { author: new mongoose.Types.ObjectId(requesterId) }] }
    : { privacy: "public" };

  if (["text", "image", "video"].includes(type)) {
    query.postType = type;
  }

  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp(escaped, "i");
    const searchClause = { $or: [{ title: rx }, { content: rx }] };
    query.$and = query.$and ? [...query.$and, searchClause] : [searchClause];
  }

  const posts = await PostModel.find(query)
    .sort({ createdAt: -1 })
    .limit(60)
    .populate("author", "_id name username bio location work avatarPath coverPath createdAt")
    .populate("comments.author", "_id name username avatarPath")
    .lean();

  return res.json(posts.map((p) => formatPost(p, requesterId)));
});

// GET /api/posts/videos (Watch feed — videos only)
router.get("/videos", async (_req: Request, res: Response) => {
  const requesterId = res.locals.user?.userId || null;
  const query: Record<string, any> = requesterId
    ? {
        postType: "video",
        $or: [{ privacy: "public" }, { author: new mongoose.Types.ObjectId(requesterId) }],
      }
    : { postType: "video", privacy: "public" };

  const posts = await PostModel.find(query)
    .sort({ createdAt: -1 })
    .limit(60)
    .populate("author", "_id name username avatarPath")
    .populate("comments.author", "_id name username avatarPath")
    .lean();

  return res.json(posts.map((p) => formatPost(p, requesterId)));
});

// GET /api/posts/user/:userId (Profile posts/videos — strict owner vs public)
router.get("/user/:userId", async (req: Request, res: Response) => {
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.json([]);
  }
  const requesterId = res.locals.user?.userId || null;
  const isOwner = requesterId === userId;
  const type = typeof req.query.type === "string" ? req.query.type.trim().toLowerCase() : "";

  const query: Record<string, any> = {
    author: new mongoose.Types.ObjectId(userId),
  };
  if (!isOwner) {
    query.privacy = "public";
  }
  if (["text", "image", "video"].includes(type)) {
    query.postType = type;
  }

  const posts = await PostModel.find(query)
    .sort({ createdAt: -1 })
    .populate("author", "_id name username bio avatarPath coverPath")
    .populate("comments.author", "_id name username avatarPath")
    .lean();

  return res.json(posts.map((p) => formatPost(p, requesterId)));
});

// GET /api/posts/media/:postId (streams video with HTTP Range 206 or image)
router.get("/media/:postId", async (req: Request, res: Response) => {
  const post = await PostModel.findOne({ postId: req.params.postId }).lean();
  if (!post || !post.mediaPath) {
    return res.status(404).send("Media not found");
  }
  if (post.privacy === "private") {
    const requesterId = res.locals.user?.userId || null;
    if (!requesterId || String(post.author) !== requesterId) {
      return res.status(403).send("Private post");
    }
  }

  const safeName = path.basename(post.mediaPath);
  const fullPath =
    post.postType === "video"
      ? path.join(VIDEO_DIR, safeName)
      : path.join(IMAGE_DIR, safeName);

  if (!fs.existsSync(fullPath)) {
    return res.status(404).send("Media file missing");
  }

  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

  if (post.postType !== "video") {
    return res.sendFile(fullPath);
  }

  const fileSize = fs.statSync(fullPath).size;
  const contentType = post.mediaMime || getVideoMime(safeName);
  const range = req.headers.range;

  if (!range) {
    res.writeHead(200, {
      "Content-Length": fileSize,
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    return fs.createReadStream(fullPath).pipe(res);
  }

  const [startStr, endStr] = range.replace(/bytes=/i, "").split("-");
  const start = Math.max(0, Number(startStr) || 0);
  const requestedEnd = endStr ? Number(endStr) : start + CHUNK_SIZE;
  const end = Math.min(
    Number.isFinite(requestedEnd) ? requestedEnd : start + CHUNK_SIZE,
    fileSize - 1
  );

  if (start >= fileSize) {
    res.writeHead(416, { "Content-Range": `bytes */${fileSize}` });
    return res.end();
  }

  res.writeHead(206, {
    "Content-Range": `bytes ${start}-${end}/${fileSize}`,
    "Accept-Ranges": "bytes",
    "Content-Length": end - start + 1,
    "Content-Type": contentType,
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  return fs.createReadStream(fullPath, { start, end }).pipe(res);
});

// GET /api/posts/thumbnail/:postId
router.get("/thumbnail/:postId", async (req: Request, res: Response) => {
  const post = await PostModel.findOne({ postId: req.params.postId }).lean();
  if (!post || !post.thumbnailPath) {
    return res.status(404).send("Thumbnail not found");
  }
  const full = path.join(THUMB_DIR, path.basename(post.thumbnailPath));
  if (!fs.existsSync(full)) {
    return res.status(404).send("Thumbnail missing");
  }
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader("Cache-Control", "public, max-age=3600");
  return res.sendFile(full);
});

// POST /api/posts (text JSON or multipart with video/image/thumbnail)
router.post("/", requireUser, async (req: Request, res: Response) => {
  ensureUploadDirs();
  const userId = res.locals.user.userId;
  const ct = req.headers["content-type"] || "";

  if (!ct.includes("multipart/form-data")) {
    const content = String(req.body?.content || "").trim();
    const title = String(req.body?.title || "").trim();
    const privacy = ["public", "friends", "private"].includes(req.body?.privacy)
      ? req.body.privacy
      : "public";
    if (!content && !title) {
      return res.status(400).json({ message: "Post content is required" });
    }
    const created = await PostModel.create({
      author: userId,
      postType: "text",
      title: title.slice(0, 180),
      content: content.slice(0, 5000),
      privacy,
      source: "web",
    });
    const populated = await PostModel.findById(created._id)
      .populate("author", "_id name username avatarPath")
      .lean();
    return res.status(201).json(formatPost(populated, userId));
  }

  const bb = busboy({
    headers: req.headers,
    limits: { fileSize: MAX_VIDEO_BYTES, files: 2 },
  });

  const post = new PostModel({
    author: userId,
    postType: "text",
    privacy: "public",
    source: "web",
  });
  const fields: Record<string, string> = {};
  const writes: Promise<void>[] = [];
  let savedMediaFull = "";
  let savedThumbFull = "";
  let fileError: string | null = null;

  bb.on("field", (k, v) => {
    fields[k] = String(v || "").trim();
  });

  bb.on("file", (fieldName, file, info) => {
    const mime = (info.mimeType || "").toLowerCase();

    if (fieldName === "video" || fieldName === "media") {
      if (ALLOWED_VIDEO_MIMES[mime]) {
        const ext = ALLOWED_VIDEO_MIMES[mime];
        const fname = `${post.postId}.${ext}`;
        savedMediaFull = path.join(VIDEO_DIR, fname);
        post.postType = "video";
        post.mediaPath = fname;
        post.mediaMime = mime;
      } else if (ALLOWED_IMAGE_MIMES[mime]) {
        const ext = ALLOWED_IMAGE_MIMES[mime];
        const fname = `${post.postId}.${ext}`;
        savedMediaFull = path.join(IMAGE_DIR, fname);
        post.postType = "image";
        post.mediaPath = fname;
        post.mediaMime = mime;
      } else {
        fileError = `Unsupported file type: ${mime}`;
        file.resume();
        return;
      }

      const out = fs.createWriteStream(savedMediaFull);
      writes.push(
        new Promise<void>((resolve, reject) => {
          file.on("limit", () => {
            fileError = "File exceeds 250 MB limit";
            out.destroy();
            resolve();
          });
          out.on("finish", resolve);
          out.on("error", reject);
          file.on("error", reject);
        })
      );
      file.pipe(out);
    } else if (fieldName === "image") {
      const ext = ALLOWED_IMAGE_MIMES[mime];
      if (!ext) {
        fileError = `Unsupported image type: ${mime}`;
        file.resume();
        return;
      }
      const fname = `${post.postId}.${ext}`;
      savedMediaFull = path.join(IMAGE_DIR, fname);
      post.postType = "image";
      post.mediaPath = fname;
      post.mediaMime = mime;
      const out = fs.createWriteStream(savedMediaFull);
      writes.push(
        new Promise<void>((resolve, reject) => {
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

      if (fileError) {
        if (savedMediaFull && fs.existsSync(savedMediaFull)) fs.rmSync(savedMediaFull, { force: true });
        if (savedThumbFull && fs.existsSync(savedThumbFull)) fs.rmSync(savedThumbFull, { force: true });
        return res.status(400).json({ message: fileError });
      }

      post.title = (fields.title || "").slice(0, 180);
      post.content = (fields.content || fields.description || "").slice(0, 5000);
      post.privacy = ["public", "friends", "private"].includes(fields.privacy)
        ? (fields.privacy as any)
        : "public";

      if (!post.mediaPath && !post.content && !post.title) {
        return res.status(400).json({ message: "Add text or attach media to post" });
      }

      if (post.postType === "video" && savedMediaFull && fs.existsSync(savedMediaFull)) {
        const meta = await generateVideoMeta(savedMediaFull, post.postId);
        if (!post.thumbnailPath && meta.thumbnailName) {
          post.thumbnailPath = meta.thumbnailName;
        }
        if (meta.duration) {
          post.duration = meta.duration;
        }
      }

      await post.save();

      const populated = await PostModel.findById(post._id)
        .populate("author", "_id name username avatarPath")
        .lean();
      return res.status(201).json(formatPost(populated, userId));
    } catch (err: any) {
      if (savedMediaFull && fs.existsSync(savedMediaFull)) fs.rmSync(savedMediaFull, { force: true });
      return res.status(500).json({ message: err?.message || "Failed to create post" });
    }
  });

  req.pipe(bb);
});

// GET /api/posts/:postId
router.get("/:postId", async (req: Request, res: Response) => {
  const requesterId = res.locals.user?.userId || null;
  const post = await PostModel.findOne({ postId: req.params.postId })
    .populate("author", "_id name username bio avatarPath coverPath")
    .populate("comments.author", "_id name username avatarPath")
    .lean();
  if (!post) return res.status(404).json({ message: "Post not found" });
  if (post.privacy === "private" && String((post.author as any)?._id || post.author) !== requesterId) {
    return res.status(403).json({ message: "Private post" });
  }
  return res.json(formatPost(post, requesterId));
});

// POST /api/posts/:postId/like
router.post("/:postId/like", requireUser, async (req: Request, res: Response) => {
  const userId = res.locals.user.userId;
  const post = await PostModel.findOne({ postId: req.params.postId });
  if (!post) return res.status(404).json({ message: "Post not found" });

  const exists = post.likes.includes(userId);
  post.likes = exists ? post.likes.filter((id) => id !== userId) : [...post.likes, userId];
  await post.save();

  return res.json({ liked: !exists, likesCount: post.likes.length });
});

// POST /api/posts/:postId/comments
router.post("/:postId/comments", requireUser, async (req: Request, res: Response) => {
  const userId = res.locals.user.userId;
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ message: "Comment cannot be empty" });

  const post = await PostModel.findOne({ postId: req.params.postId });
  if (!post) return res.status(404).json({ message: "Post not found" });

  post.comments.push({
    _id: new mongoose.Types.ObjectId(),
    author: new mongoose.Types.ObjectId(userId),
    text: text.slice(0, 1000),
    createdAt: new Date(),
  });
  await post.save();

  const populated = await PostModel.findById(post._id)
    .populate("author", "_id name username avatarPath")
    .populate("comments.author", "_id name username avatarPath")
    .lean();
  return res.status(201).json(formatPost(populated, userId));
});

// POST /api/posts/:postId/share
router.post("/:postId/share", async (req: Request, res: Response) => {
  const updated = await PostModel.findOneAndUpdate(
    { postId: req.params.postId },
    { $inc: { shares: 1 } },
    { new: true }
  ).lean();
  if (!updated) return res.status(404).json({ message: "Post not found" });
  return res.json({ shares: updated.shares || 0 });
});

// DELETE /api/posts/:postId
router.delete("/:postId", requireUser, async (req: Request, res: Response) => {
  const userId = res.locals.user.userId;
  const post = await PostModel.findOne({ postId: req.params.postId });
  if (!post) return res.status(404).json({ message: "Post not found" });
  if (String(post.author) !== userId) {
    return res.status(403).json({ message: "You can only delete your own posts" });
  }

  if (post.mediaPath) {
    const mediaFull =
      post.postType === "video"
        ? path.join(VIDEO_DIR, path.basename(post.mediaPath))
        : path.join(IMAGE_DIR, path.basename(post.mediaPath));
    if (fs.existsSync(mediaFull)) fs.rmSync(mediaFull, { force: true });
  }
  if (post.thumbnailPath) {
    const thumbFull = path.join(THUMB_DIR, path.basename(post.thumbnailPath));
    if (fs.existsSync(thumbFull)) fs.rmSync(thumbFull, { force: true });
  }

  await post.deleteOne();
  return res.json({ deleted: true, postId: req.params.postId });
});

export default router;
