import { route, jsonBody, HttpError } from "@/lib/server/http";
import { get } from "@/lib/server/db";
import { verifyPassword } from "@/lib/server/auth";
import {
  extractBearerToken,
  issueIntegrationToken,
  revokeIntegrationToken,
} from "@/lib/server/integration";

// Issue a scoped integration Bearer token for external apps (e.g., Repurpose.ai).
// Verifies credentials once; the external app stores only the hashed-server-side token, never the password.
export const POST = route(async (req) => {
  const body = await jsonBody<{ login?: string; email?: string; password?: string; label?: string }>(req);
  const login = String(body.login || body.email || "").trim();
  const password = String(body.password || "");
  if (!login || !password) throw new HttpError(400, "Username/email and password are required.");

  const user = get<{ id: number; username: string; email: string; name: string; password_hash: string }>(
    "SELECT id, username, email, name, password_hash FROM users WHERE username = ? OR email = ?",
    login,
    login,
  );
  if (!user || !verifyPassword(password, user.password_hash)) {
    throw new HttpError(401, "Invalid Instagram Clone credentials.");
  }

  const { token, expires_at } = issueIntegrationToken(user.id, String(body.label || "repurpose-ai").slice(0, 64));
  return {
    access_token: token,
    token_type: "bearer",
    expires_at,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      name: user.name,
    },
  };
});

export const DELETE = route(async (req) => {
  const token = extractBearerToken(req);
  if (!token) throw new HttpError(401, "Missing Bearer integration token.");
  revokeIntegrationToken(token);
  return { revoked: true };
});
