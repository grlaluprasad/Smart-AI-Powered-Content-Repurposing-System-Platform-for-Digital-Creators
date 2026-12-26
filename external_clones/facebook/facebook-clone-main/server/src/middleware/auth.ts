import { NextFunction, Request, Response } from "express";
import { verifyToken } from "../utils/jwt";

export function deserializeUser(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || "";
  const cookieToken = req.cookies?.fb_access_token || "";
  const raw = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : cookieToken;

  if (!raw) return next();

  const decoded = verifyToken(raw);
  if (decoded) {
    res.locals.user = decoded;
  }
  return next();
}

export function requireUser(_req: Request, res: Response, next: NextFunction) {
  if (!res.locals.user?.userId) {
    return res.status(401).json({ message: "Authentication required" });
  }
  return next();
}
