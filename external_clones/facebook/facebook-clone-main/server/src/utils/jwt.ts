import jwt from "jsonwebtoken";

const JWT_SECRET =
  process.env.JWT_SECRET || "fb-clone-dev-secret-change-in-production";

export interface TokenPayload {
  userId: string;
  username: string;
  scope?: string;
}

export function signUserToken(payload: TokenPayload, expiresIn: string = "7d") {
  return jwt.sign(payload, JWT_SECRET, { expiresIn } as jwt.SignOptions);
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as TokenPayload;
    if (!decoded || !decoded.userId) return null;
    return decoded;
  } catch {
    return null;
  }
}
