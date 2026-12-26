import "server-only";
import crypto from "node:crypto";
import { get, run, now, db } from "./db";
import { HttpError } from "./http";
import type { UserRow } from "./auth";

function ensureIntegrationTable() {
  db().exec(`
    CREATE TABLE IF NOT EXISTS integration_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL DEFAULT 'repurpose-ai',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS integration_idempotency (
      idempotency_key TEXT PRIMARY KEY,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );
  `);
}

function sha256(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function issueIntegrationToken(userId: number, label = "repurpose-ai") {
  ensureIntegrationTable();
  const rawToken = `sg_int_${crypto.randomBytes(32).toString("hex")}`;
  const expiresAt = now() + 1000 * 60 * 60 * 24 * 30; // 30 days
  run(
    "INSERT INTO integration_tokens (token_hash, user_id, label, created_at, expires_at, revoked) VALUES (?, ?, ?, ?, ?, 0)",
    sha256(rawToken),
    userId,
    label,
    now(),
    expiresAt,
  );
  return { token: rawToken, expires_at: expiresAt };
}

export function revokeIntegrationToken(rawToken: string) {
  ensureIntegrationTable();
  run("UPDATE integration_tokens SET revoked = 1 WHERE token_hash = ?", sha256(rawToken));
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.get("authorization") || "";
  if (!auth.toLowerCase().startsWith("bearer ")) return null;
  return auth.slice(7).trim() || null;
}

export function requireIntegrationUser(req: Request): { user: UserRow; token: string } {
  ensureIntegrationTable();
  const token = extractBearerToken(req);
  if (!token) throw new HttpError(401, "Missing Bearer integration token.");

  const row = get<UserRow & { expires_at: number; revoked: number }>(
    `SELECT u.id, u.username, u.email, u.name, u.bio, u.website, u.avatar, u.verified, u.created_at,
            t.expires_at, t.revoked
     FROM integration_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ?`,
    sha256(token),
  );

  if (!row || row.revoked) throw new HttpError(401, "Invalid or revoked integration token.");
  if (row.expires_at <= now()) throw new HttpError(401, "Integration token expired. Please reconnect.");

  const { expires_at: _e, revoked: _r, ...user } = row;
  return { user, token };
}

export function findIdempotentPost(key: string, userId: number): number | null {
  ensureIntegrationTable();
  const row = get<{ post_id: number; user_id: number }>(
    "SELECT post_id, user_id FROM integration_idempotency WHERE idempotency_key = ?",
    key,
  );
  if (!row || row.user_id !== userId) return null;
  return row.post_id;
}

export function recordIdempotentPost(key: string, postId: number, userId: number) {
  ensureIntegrationTable();
  run(
    "INSERT OR IGNORE INTO integration_idempotency (idempotency_key, post_id, user_id, created_at) VALUES (?, ?, ?, ?)",
    key,
    postId,
    userId,
    now(),
  );
}
