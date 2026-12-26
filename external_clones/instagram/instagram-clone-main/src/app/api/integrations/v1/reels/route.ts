import { route, HttpError } from "@/lib/server/http";
import { run, now, tx } from "@/lib/server/db";
import { saveUpload } from "@/lib/server/media";
import {
  findIdempotentPost,
  recordIdempotentPost,
  requireIntegrationUser,
} from "@/lib/server/integration";

// POST /api/integrations/v1/reels
// External publishing endpoint for Repurpose.ai.
// Accepts multipart/form-data: video (File), caption, hashtags, optional location, optional idempotency_key.
export const POST = route(async (req) => {
  const { user } = requireIntegrationUser(req);
  const form = await req.formData();

  const idempotencyKey = String(form.get("idempotency_key") ?? "").trim().slice(0, 128);
  if (idempotencyKey) {
    const existingPostId = findIdempotentPost(idempotencyKey, user.id);
    if (existingPostId) {
      return {
        post_id: existingPostId,
        reel_id: existingPostId,
        status: "published",
        duplicate_prevented: true,
        reel_url: `/reels?post=${existingPostId}`,
        post_url: `/p/${existingPostId}`,
      };
    }
  }

  const file = form.get("video") ?? form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new HttpError(400, "Missing video file in form field 'video'.");
  }
  if (!file.type.startsWith("video/")) {
    throw new HttpError(400, "Only MP4/WebM/MOV video files are accepted for Reels.");
  }

  const saved = await saveUpload(file, "any");

  const rawCaption = String(form.get("caption") ?? "").trim();
  const rawHashtags = String(form.get("hashtags") ?? "").trim();
  const combinedCaption = [rawCaption, rawHashtags].filter(Boolean).join("\n\n").slice(0, 2200);
  const location = String(form.get("location") ?? "").trim().slice(0, 100);

  const postId = tx(() => {
    const { id } = run(
      "INSERT INTO posts (user_id, type, caption, location, created_at) VALUES (?, 'reel', ?, ?, ?)",
      user.id,
      combinedCaption,
      location,
      now(),
    );
    run(
      "INSERT INTO post_media (post_id, url, kind, position) VALUES (?, ?, 'video', 0)",
      id,
      saved.url,
    );
    return id;
  });

  if (idempotencyKey) {
    recordIdempotentPost(idempotencyKey, postId, user.id);
  }

  return {
    post_id: postId,
    reel_id: postId,
    status: "published",
    duplicate_prevented: false,
    media_url: saved.url,
    reel_url: `/reels?post=${postId}`,
    post_url: `/p/${postId}`,
    username: user.username,
  };
});
