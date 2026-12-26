import express, { Request, Response } from "express";
import { z } from "zod";
import { UserModel } from "../models/user.model";
import { signUserToken } from "../utils/jwt";
import { formatPublicUser } from "../utils/media";

const router = express.Router();

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  username: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/, "Username may contain letters, numbers, . _ -"),
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(128),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1),
  password: z.string().min(1),
});

function setAuthCookie(res: Response, token: string) {
  res.cookie("fb_access_token", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

// POST /api/auth/register
router.post("/register", async (req: Request, res: Response) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: parsed.error.issues[0]?.message || "Invalid registration details",
    });
  }
  const { name, username, email, password } = parsed.data;
  const exists = await UserModel.findOne({
    $or: [{ email: email.toLowerCase() }, { username: username.toLowerCase() }],
  });
  if (exists) {
    return res.status(409).json({ message: "Email or username already exists" });
  }

  const user = await UserModel.create({
    name,
    username: username.toLowerCase(),
    email: email.toLowerCase(),
    password,
  });
  const token = signUserToken({ userId: String(user._id), username: user.username });
  setAuthCookie(res, token);

  return res.status(201).json({
    token,
    user: { ...formatPublicUser(user), email: user.email },
  });
});

// POST /api/auth/login
router.post("/login", async (req: Request, res: Response) => {
  const rawId = String(req.body?.identifier || req.body?.email || "").trim().toLowerCase();
  const rawPass = String(req.body?.password || "");
  const parsed = loginSchema.safeParse({ identifier: rawId, password: rawPass });
  if (!parsed.success) {
    return res.status(400).json({ message: "Email/username and password required" });
  }

  const user = await UserModel.findOne({
    $or: [{ email: rawId }, { username: rawId }],
  });
  if (!user || !user.comparePassword(rawPass)) {
    return res.status(401).json({ message: "Invalid credentials" });
  }

  const token = signUserToken({ userId: String(user._id), username: user.username });
  setAuthCookie(res, token);

  return res.status(200).json({
    token,
    user: { ...formatPublicUser(user), email: user.email },
  });
});

// POST /api/auth/logout
router.post("/logout", (_req: Request, res: Response) => {
  res.clearCookie("fb_access_token", { path: "/", httpOnly: true, sameSite: "lax" });
  return res.status(200).json({ ok: true });
});

// GET /api/auth/session (safe 200 check — no 401/403 console noise)
router.get("/session", async (_req: Request, res: Response) => {
  const userId = res.locals.user?.userId;
  if (!userId) {
    return res.status(200).json({ authenticated: false, user: null });
  }
  const user = await UserModel.findById(userId).select("-password -__v").lean();
  if (!user) {
    return res.status(200).json({ authenticated: false, user: null });
  }
  return res.status(200).json({
    authenticated: true,
    user: { ...formatPublicUser(user), email: (user as any).email },
  });
});

export default router;
