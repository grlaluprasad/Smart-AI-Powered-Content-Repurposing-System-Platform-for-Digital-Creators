"""Modular FastAPI endpoints for the Multi-Clip to Long Video Creator."""
from __future__ import annotations

import os
import uuid
from pathlib import Path
from typing import List

from fastapi import APIRouter, BackgroundTasks, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from app.core.config import settings
from app.core.exceptions import ValidationException
from app.schemas.common import ResponseEnvelope
from app.schemas.multi_clip import (
    MultiClipJobStatus,
    MultiClipProbeRequest,
    MultiClipRenderRequest,
    MultiClipSrtExportRequest,
    MultiClipTranscribeRequest,
)
from app.services.multi_clip_service import (
    build_srt_content,
    probe_media,
    save_uploaded_file_stream,
)
from app.services.video_editor_service import VideoEditorService
from app.services.video_highlight_service import VideoHighlightService
from app.tasks.multi_clip_tasks import (
    find_active_job_for_project,
    get_job_state,
    render_multi_clip_task,
    set_job_state,
)

router = APIRouter(prefix="/multi-clip", tags=["Multi-Clip Video Creator"])


@router.post("/upload-clips", response_model=ResponseEnvelope[List[dict]])
async def upload_multi_clips(files: List[UploadFile] = File(...)):
    """Upload 1-20 clips (video, image, or audio), stream to disk, FFprobe, and extract thumbnails."""
    if not files:
        raise HTTPException(status_code=400, detail="No files provided.")
    if len(files) > 20:
        raise HTTPException(status_code=400, detail="Maximum 20 files per upload batch.")
    results = []
    try:
        for f in files:
            meta = await run_in_threadpool(save_uploaded_file_stream, f.filename or "clip.mp4", f.file)
            results.append(meta)
        return ResponseEnvelope(message=f"Uploaded {len(results)} file(s).", data=results)
    except ValidationException as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Upload failed: {exc}") from exc


@router.post("/probe", response_model=ResponseEnvelope[dict])
async def probe_clip(payload: MultiClipProbeRequest):
    """Inspect duration, resolution, FPS, and audio/video codecs via FFprobe."""
    try:
        local = await run_in_threadpool(VideoEditorService.resolve_media_path, payload.url)
        info = await run_in_threadpool(probe_media, local)
        return ResponseEnvelope(message="Media probed successfully.", data=info)
    except ValidationException as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/transcribe", response_model=ResponseEnvelope[dict])
async def transcribe_clip_subtitles(payload: MultiClipTranscribeRequest):
    """Reuse existing Whisper transcription pipeline (zero duplicate STT code)."""
    try:
        local = await run_in_threadpool(VideoEditorService.resolve_media_path, payload.url)
        res = await run_in_threadpool(
            VideoHighlightService.transcribe_speech,
            local,
            language=payload.language,
        )
        segments = res.get("segments", [])
        formatted = [
            {
                "id": f"sub-{i + 1}",
                "start": round(float(s.get("start", 0.0)), 2),
                "end": round(float(s.get("end", 0.5)), 2),
                "text": str(s.get("text", "")).strip(),
            }
            for i, s in enumerate(segments)
            if str(s.get("text", "")).strip()
        ]
        return ResponseEnvelope(
            message="Transcription complete." if formatted else "No speech detected.",
            data={
                "transcript": res.get("transcript", ""),
                "language": res.get("language", payload.language or "en"),
                "items": formatted,
            },
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Transcription failed: {exc}") from exc


@router.post("/srt-export", response_model=ResponseEnvelope[dict])
async def export_multi_clip_srt(payload: MultiClipSrtExportRequest):
    """Generate and save a downloadable .srt subtitle file."""
    out_dir = Path(settings.UPLOAD_DIR) / "multi_clip"
    out_dir.mkdir(parents=True, exist_ok=True)
    safe_base = "".join(c for c in payload.filename if c.isalnum() or c in ("-", "_")).strip() or "subtitles"
    fname = f"{safe_base}_{uuid.uuid4().hex[:8]}.srt"
    srt_path = out_dir / fname
    content = build_srt_content([i.model_dump() for i in payload.items])
    srt_path.write_text(content, encoding="utf-8")
    return ResponseEnvelope(
        message="SRT file generated.",
        data={
            "filename": fname,
            "srt_text": content,
            "download_url": f"/api/v1/multi-clip/download/{fname}",
        },
    )


@router.post("/render", response_model=ResponseEnvelope[MultiClipJobStatus])
async def start_multi_clip_render(payload: MultiClipRenderRequest, background_tasks: BackgroundTasks):
    """Queue a Multi-Clip long video render (prevents duplicate active jobs per project_id)."""
    proj_id = str(payload.project_id) if payload.project_id else None
    if proj_id:
        active = find_active_job_for_project(proj_id)
        if active:
            return ResponseEnvelope(
                message="A render job is already running for this project.",
                data=MultiClipJobStatus(**active),
            )

    job_id = uuid.uuid4().hex[:12]
    initial = set_job_state(
        job_id,
        project_id=proj_id,
        status="queued",
        progress=0,
        stage="queued",
        message="Queued for FFmpeg rendering...",
    )
    data_dict = payload.model_dump(mode="json")

    def _run_job():
        # Works identically with Celery eager mode or without a Redis broker running.
        render_multi_clip_task.apply(args=[job_id, data_dict])

    background_tasks.add_task(_run_job)
    return ResponseEnvelope(
        message="Render job started.",
        data=MultiClipJobStatus(**initial),
    )


@router.get("/jobs/{job_id}", response_model=ResponseEnvelope[MultiClipJobStatus])
async def get_multi_clip_job(job_id: str):
    state = get_job_state(job_id)
    if not state:
        raise HTTPException(status_code=404, detail="Render job not found.")
    return ResponseEnvelope(message=state.get("message", ""), data=MultiClipJobStatus(**state))


@router.get("/download/{filename}")
async def download_multi_clip_file(filename: str):
    """Safe download endpoint with strict path-traversal protection."""
    clean = os.path.basename(filename)
    if clean != filename or ".." in filename or "/" in filename or "\\" in filename:
        raise HTTPException(status_code=400, detail="Invalid filename.")
    target = Path(settings.UPLOAD_DIR) / "multi_clip" / clean
    if not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    media_type = "application/x-subrip" if clean.endswith(".srt") else "video/mp4"
    return FileResponse(str(target), media_type=media_type, filename=clean)
