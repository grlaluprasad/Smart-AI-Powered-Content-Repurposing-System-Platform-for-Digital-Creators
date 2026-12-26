# Multi-Clip to Long Video Creator

100% free, open-source, CPU-safe FFmpeg/FFprobe multi-clip video editor integrated into Repurpose AI.

## Architecture
- **Frontend:** `/multi-clip` (`AI Video Editor` sidebar item) — [page.tsx](frontend/app/(dashboard)/multi-clip/page.tsx)
- **Backend API:** `/api/v1/multi-clip/*` — [multi_clip.py](backend/app/api/v1/endpoints/multi_clip.py)
- **FFmpeg Service:** [multi_clip_service.py](backend/app/services/multi_clip_service.py)
- **Celery Task:** [multi_clip_tasks.py](backend/app/tasks/multi_clip_tasks.py)
- **Whisper Subtitles:** Reuses existing `VideoHighlightService.transcribe_speech()` (zero duplicate STT code).

## Endpoints
- `POST /api/v1/multi-clip/upload-clips` — stream-upload 1–20 video/image/audio files, FFprobe metadata & JPEG thumbnails.
- `POST /api/v1/multi-clip/probe` — inspect duration, resolution, FPS, codecs.
- `POST /api/v1/multi-clip/transcribe` — generate subtitles using local Whisper.
- `POST /api/v1/multi-clip/srt-export` — export downloadable `.srt`.
- `POST /api/v1/multi-clip/render` — start FFmpeg long-video render (duplicate-safe per `project_id`).
- `GET /api/v1/multi-clip/jobs/{job_id}` — poll progress (0–100%).
- `GET /api/v1/multi-clip/download/{filename}` — safe MP4/SRT download with path-traversal protection.

## Requirements
- `ffmpeg` and `ffprobe` on `PATH` (free, open-source).
- Existing Python backend venv & Next.js frontend. No paid APIs or external SDKs.
