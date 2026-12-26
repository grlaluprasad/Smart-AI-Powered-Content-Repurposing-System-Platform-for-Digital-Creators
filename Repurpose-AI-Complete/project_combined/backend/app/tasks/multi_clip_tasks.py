"""Celery background task for Multi-Clip to Long Video rendering."""
from __future__ import annotations

import threading
from typing import Any, Dict

from app.core.logging import get_logger
from app.services.multi_clip_service import render_multi_clip_project
from app.tasks.celery_app import celery_app

logger = get_logger(__name__)

# Thread-safe in-memory status store (used alongside Celery in local/dev eager mode).
_JOB_LOCK = threading.Lock()
MULTI_CLIP_JOBS: Dict[str, Dict[str, Any]] = {}


def set_job_state(job_id: str, **updates: Any) -> Dict[str, Any]:
    with _JOB_LOCK:
        entry = MULTI_CLIP_JOBS.setdefault(
            job_id,
            {
                "job_id": job_id,
                "project_id": None,
                "status": "queued",
                "progress": 0,
                "stage": "queued",
                "message": "Queued",
                "output_url": None,
                "download_url": None,
                "srt_url": None,
                "file_path": None,
                "metadata": None,
                "error": None,
            },
        )
        entry.update(updates)
        return dict(entry)


def get_job_state(job_id: str) -> Dict[str, Any] | None:
    with _JOB_LOCK:
        entry = MULTI_CLIP_JOBS.get(job_id)
        return dict(entry) if entry else None


def find_active_job_for_project(project_id: str) -> Dict[str, Any] | None:
    with _JOB_LOCK:
        for entry in MULTI_CLIP_JOBS.values():
            if entry.get("project_id") == project_id and entry.get("status") in ("queued", "processing"):
                return dict(entry)
    return None


@celery_app.task(name="multi_clip.render_long_video", bind=True)
def render_multi_clip_task(self, job_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    set_job_state(job_id, status="processing", progress=2, stage="starting", message="Starting render job...")

    def on_progress(pct: int, stage: str, msg: str) -> None:
        set_job_state(job_id, status="processing", progress=pct, stage=stage, message=msg)

    try:
        result = render_multi_clip_project(payload, progress_cb=on_progress)
        return set_job_state(
            job_id,
            status="completed",
            progress=100,
            stage="completed",
            message="Long video rendered successfully.",
            output_url=result["output_url"],
            download_url=result["download_url"],
            srt_url=result.get("srt_url"),
            file_path=result["file_path"],
            metadata=result["metadata"],
            error=None,
        )
    except Exception as exc:
        logger.error("multi_clip_render_failed", job_id=job_id, error=str(exc))
        return set_job_state(
            job_id,
            status="failed",
            stage="failed",
            message=f"Render failed: {exc}",
            error=str(exc),
        )
