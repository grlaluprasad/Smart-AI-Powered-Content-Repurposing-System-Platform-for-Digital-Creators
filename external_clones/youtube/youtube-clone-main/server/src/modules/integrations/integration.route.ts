import busboy from "busboy";
import express, { Request, Response } from "express";
import fs from "fs";
import path from "path";
import { StatusCodes } from "http-status-codes";
import requireUser from "../../middleware/requireUser";
import { VideoModel } from "../videos/video.model";

const router = express.Router();

const VIDEO_DIR = path.join(process.cwd(), "videos");
const THUMB_DIR = path.join(VIDEO_DIR, "thumbnails");
const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB
const ALLOWED_VIDEO_MIMES = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

function ensureDirs() {
  fs.mkdirSync(VIDEO_DIR, { recursive: true });
  fs.mkdirSync(THUMB_DIR, { recursive: true });
}

// GET /api/integrations/v1/me — Verify Bearer JWT from Repurpose.ai
router.get("/me", requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user;
  return res.status(StatusCodes.OK).json({
    user: {
      id: String(user._id),
      username: user.username,
      email: user.email,
    },
  });
});

// POST /api/integrations/v1/videos — Stream multipart upload into YouTube Clone
router.post("/videos", requireUser, async (req: Request, res: Response) => {
  ensureDirs();
  const user = res.locals.user;

  const bb = busboy({
    headers: req.headers,
    limits: { fileSize: MAX_VIDEO_BYTES, files: 2 },
  });

  const fields: Record<string, string> = {};
  let videoRecord: any = null;
  let savedVideoPath = "";
  let savedThumbPath = "";
  let fileError: string | null = null;
  let writePromises: Promise<void>[] = [];

  bb.on("field", (name, val) => {
    fields[name] = String(val || "").trim();
  });

  bb.on("file", (fieldName, file, info) => {
    const mime = (info.mimeType || "").toLowerCase();

    if (fieldName === "video" || fieldName === "file") {
      if (!ALLOWED_VIDEO_MIMES.has(mime)) {
        fileError = `Unsupported video MIME type: ${mime}. Allowed: mp4, webm, mov.`;
        file.resume();
        return;
      }
      const ext = mime === "video/webm" ? "webm" : mime === "video/quicktime" ? "mov" : "mp4";
      videoRecord = new VideoModel({ owner: user._id, extension: ext === "mp4" ? "mp4" : "mp4" });
      savedVideoPath = path.join(VIDEO_DIR, `${videoRecord.videoId}.mp4`);

      const out = fs.createWriteStream(savedVideoPath);
      const p = new Promise<void>((resolve, reject) => {
        file.on("limit", () => {
          fileError = "Video exceeds 200 MB limit.";
          out.destroy();
          fs.rm(savedVideoPath, { force: true }, () => resolve());
        });
        out.on("finish", () => resolve());
        out.on("error", reject);
        file.on("error", reject);
      });
      writePromises.push(p);
      file.pipe(out);
    } else if (fieldName === "thumbnail") {
      if (!ALLOWED_IMAGE_MIMES.has(mime)) {
        file.resume();
        return;
      }
      const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
      const thumbName = `thumb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      savedThumbPath = path.join(THUMB_DIR, thumbName);
      const out = fs.createWriteStream(savedThumbPath);
      writePromises.push(
        new Promise<void>((resolve, reject) => {
          out.on("finish", () => resolve());
          out.on("error", reject);
          file.on("error", reject);
        }),
      );
      file.pipe(out);
    } else {
      file.resume();
    }
  });

  bb.on("close", async () => {
    try {
      await Promise.all(writePromises);

      const idempotencyKey = (fields.idempotencyKey || fields.idempotency_key || "").slice(0, 128);
      if (idempotencyKey) {
        const existing = await VideoModel.findOne({
          owner: user._id,
          idempotencyKey,
        }).lean();
        if (existing) {
          if (savedVideoPath && fs.existsSync(savedVideoPath)) fs.rmSync(savedVideoPath, { force: true });
          if (savedThumbPath && fs.existsSync(savedThumbPath)) fs.rmSync(savedThumbPath, { force: true });
          return res.status(StatusCodes.OK).json({
            video_id: existing.videoId,
            status: "published",
            duplicate_prevented: true,
            video_url: `/watch/${existing.videoId}`,
            stream_url: `/api/videos/${existing.videoId}`,
          });
        }
      }

      if (fileError) {
        if (savedVideoPath && fs.existsSync(savedVideoPath)) fs.rmSync(savedVideoPath, { force: true });
        return res.status(StatusCodes.BAD_REQUEST).json({ message: fileError });
      }
      if (!videoRecord || !savedVideoPath) {
        return res.status(StatusCodes.BAD_REQUEST).json({ message: "Missing video file in field 'video'." });
      }

      const privacy = ["public", "unlisted", "private"].includes((fields.privacy || "").toLowerCase())
        ? fields.privacy.toLowerCase()
        : "public";

      videoRecord.title = (fields.title || "Untitled Video").slice(0, 150);
      videoRecord.description = (fields.description || "").slice(0, 5000);
      videoRecord.tags = (fields.tags || "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 30);
      videoRecord.privacy = privacy;
      videoRecord.published = privacy === "public";
      if (savedThumbPath) {
        videoRecord.thumbnailPath = path.basename(savedThumbPath);
      }
      if (idempotencyKey) {
        videoRecord.idempotencyKey = idempotencyKey;
      }

      await videoRecord.save();

      return res.status(StatusCodes.CREATED).json({
        video_id: videoRecord.videoId,
        status: "published",
        duplicate_prevented: false,
        title: videoRecord.title,
        privacy: videoRecord.privacy,
        video_url: `/watch/${videoRecord.videoId}`,
        stream_url: `/api/videos/${videoRecord.videoId}`,
        thumbnail_url: videoRecord.thumbnailPath
          ? `/api/integrations/v1/thumbnails/${videoRecord.videoId}`
          : null,
      });
    } catch (err: any) {
      if (savedVideoPath && fs.existsSync(savedVideoPath)) fs.rmSync(savedVideoPath, { force: true });
      return res
        .status(StatusCodes.INTERNAL_SERVER_ERROR)
        .json({ message: err?.message || "Failed to save video." });
    }
  });

  req.pipe(bb);
});

// GET /api/integrations/v1/thumbnails/:videoId
router.get("/thumbnails/:videoId", async (req: Request, res: Response) => {
  const video = await VideoModel.findOne({ videoId: req.params.videoId }).lean();
  if (!video || !video.thumbnailPath) {
    return res.status(StatusCodes.NOT_FOUND).send("Thumbnail not found");
  }
  const safeName = path.basename(video.thumbnailPath);
  const full = path.join(THUMB_DIR, safeName);
  if (!fs.existsSync(full)) {
    return res.status(StatusCodes.NOT_FOUND).send("Thumbnail missing");
  }
  return res.sendFile(full);
});

export default router;
