import busboy from "busboy";
import express, { Request, Response } from "express";
import fs from "fs";
import mongoose from "mongoose";
import path from "path";
import { requireUser } from "../middleware/auth";
import { UserModel } from "../models/user.model";
import { PostModel } from "../models/post.model";
import {
  ALLOWED_IMAGE_MIMES,
  AVATAR_DIR,
  MAX_IMAGE_BYTES,
  ensureUploadDirs,
  formatPublicUser,
} from "../utils/media";

const router = express.Router();

// GET /api/users/me (protected)
router.get("/me", requireUser, async (_req: Request, res: Response) => {
  const user = await UserModel.findById(res.locals.user.userId)
    .select("-password -__v")
    .lean();
  if (!user) return res.status(404).json({ message: "User not found" });
  return res.json({ ...formatPublicUser(user), email: (user as any).email });
});

// GET /api/users/avatar/:userId
router.get("/avatar/:userId", async (req: Request, res: Response) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
    return res.status(404).send("Not found");
  }
  const user = await UserModel.findById(req.params.userId).select("avatarPath").lean();
  if (!user || !(user as any).avatarPath) return res.status(404).send("Not found");
  const full = path.join(AVATAR_DIR, path.basename((user as any).avatarPath));
  if (!fs.existsSync(full)) return res.status(404).send("Not found");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  return res.sendFile(full);
});

// GET /api/users/cover/:userId
router.get("/cover/:userId", async (req: Request, res: Response) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
    return res.status(404).send("Not found");
  }
  const user = await UserModel.findById(req.params.userId).select("coverPath").lean();
  if (!user || !(user as any).coverPath) return res.status(404).send("Not found");
  const full = path.join(AVATAR_DIR, path.basename((user as any).coverPath));
  if (!fs.existsSync(full)) return res.status(404).send("Not found");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  return res.sendFile(full);
});

// PATCH /api/users/me (JSON or multipart for avatar/cover)
router.patch("/me", requireUser, async (req: Request, res: Response) => {
  ensureUploadDirs();
  const user = await UserModel.findById(res.locals.user.userId);
  if (!user) return res.status(404).json({ message: "User not found" });

  const contentType = req.headers["content-type"] || "";
  if (!contentType.includes("multipart/form-data")) {
    const { name, bio, location, work } = req.body || {};
    if (typeof name === "string" && name.trim()) user.name = name.trim().slice(0, 100);
    if (typeof bio === "string") user.bio = bio.trim().slice(0, 400);
    if (typeof location === "string") user.location = location.trim().slice(0, 120);
    if (typeof work === "string") user.work = work.trim().slice(0, 120);
    await user.save();
    return res.json({ ...formatPublicUser(user), email: user.email });
  }

  const bb = busboy({ headers: req.headers, limits: { fileSize: MAX_IMAGE_BYTES, files: 2 } });
  const fields: Record<string, string> = {};
  const writes: Promise<void>[] = [];

  bb.on("field", (k, v) => {
    fields[k] = String(v || "").trim();
  });

  bb.on("file", (fieldName, file, info) => {
    const ext = ALLOWED_IMAGE_MIMES[(info.mimeType || "").toLowerCase()];
    if (!ext || (fieldName !== "avatar" && fieldName !== "cover")) {
      file.resume();
      return;
    }
    const fname = `${fieldName}_${user._id}_${Date.now()}.${ext}`;
    const target = path.join(AVATAR_DIR, fname);
    const out = fs.createWriteStream(target);
    writes.push(
      new Promise<void>((resolve, reject) => {
        out.on("finish", () => {
          if (fieldName === "avatar") user.avatarPath = fname;
          if (fieldName === "cover") user.coverPath = fname;
          resolve();
        });
        out.on("error", reject);
        file.on("error", reject);
      })
    );
    file.pipe(out);
  });

  bb.on("close", async () => {
    try {
      await Promise.all(writes);
      if (fields.name) user.name = fields.name.slice(0, 100);
      if (fields.bio !== undefined) user.bio = fields.bio.slice(0, 400);
      if (fields.location !== undefined) user.location = fields.location.slice(0, 120);
      if (fields.work !== undefined) user.work = fields.work.slice(0, 120);
      await user.save();
      return res.json({ ...formatPublicUser(user), email: user.email });
    } catch (err: any) {
      return res.status(500).json({ message: err?.message || "Failed to update profile" });
    }
  });

  req.pipe(bb);
});

// GET /api/users/search?q=...
router.get("/search", async (req: Request, res: Response) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!q) {
    const list = await UserModel.find().select("-password -__v").limit(8).lean();
    return res.json(list.map(formatPublicUser));
  }
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rx = new RegExp(escaped, "i");
  const list = await UserModel.find({ $or: [{ name: rx }, { username: rx }] })
    .select("-password -__v")
    .limit(12)
    .lean();
  return res.json(list.map(formatPublicUser));
});

// GET /api/users/:userId (public profile, no email/password)
router.get("/:userId", async (req: Request, res: Response) => {
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(404).json({ message: "User not found" });
  }
  const user = await UserModel.findById(userId).select("-password -__v").lean();
  if (!user) return res.status(404).json({ message: "User not found" });

  const requesterId = res.locals.user?.userId || null;
  const isOwner = requesterId === String((user as any)._id);
  const postsCount = await PostModel.countDocuments(
    isOwner ? { author: userId } : { author: userId, privacy: "public" }
  );
  const videosCount = await PostModel.countDocuments(
    isOwner
      ? { author: userId, postType: "video" }
      : { author: userId, postType: "video", privacy: "public" }
  );

  return res.json({
    ...formatPublicUser(user),
    isOwner,
    postsCount,
    videosCount,
  });
});

export default router;
