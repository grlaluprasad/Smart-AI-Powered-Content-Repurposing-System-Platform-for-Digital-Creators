# Local Instagram Clone (Demo Publishing)

Repurpose.ai includes a built-in, Instagram-style local social section at **`/instagram`** backed directly by your existing FastAPI backend, SQLite/PostgreSQL database, and user authentication.

> **Important:** This is a **local demo feed**. It does **not** use the Meta Graph API, does **not** require `META_APP_ID`, `META_APP_SECRET`, or `INSTAGRAM_PUBLIC_BASE_URL`, and does **not** publish to real Instagram accounts.

## Features
- **Feed (`/instagram`)** — Instagram-style home feed cards with looping video preview, interactive like/unlike, comments drawer, clickable hashtags, and share-link copy.
- **Reels** — Vertical `9:16` viewer with mute/unmute toggle, right-side action rail (likes, comments, share), and caption overlay.
- **Profile** — User-specific profile showing posts, reels, total likes, total comments, and a 3-column preview grid with delete support for own posts.
- **Publish Reel (Local Demo)** — Click **Publish to Instagram** after generating a video in `/ai-video`. The selected video loads automatically with an editable caption (`2,200` char counter) and hashtag editor. Posts store only the video reference URL (zero file duplication).

## Database Tables
Defined in `backend/app/models/instagram.py` and migrated in `backend/alembic/versions/0003_local_instagram_clone.py`:
- `instagram_posts` — post metadata, video reference URL, caption, hashtags, media type, like counter.
- `instagram_post_likes` — unique `(post_id, user_id)` rows powering like/unlike toggling.
- `instagram_post_comments` — user comments per post.

## API Endpoints (`/api/v1/instagram`)
- `GET /feed` — list all local posts (newest first)
- `GET /reels` — list local Reels
- `GET /profile` — current user's profile & stats
- `POST /posts` — publish a video reference to the local feed/Reels
- `DELETE /posts/{post_id}` — delete own post
- `POST /posts/{post_id}/like` — toggle like/unlike
- `GET /posts/{post_id}/comments` — list comments
- `POST /posts/{post_id}/comments` — add comment

## Running Tests
```bash
cd backend
pytest tests/test_instagram_clone.py
```
