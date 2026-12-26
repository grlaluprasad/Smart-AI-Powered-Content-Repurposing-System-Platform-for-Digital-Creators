import asyncio
import os
import re
import time
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.exceptions import ValidationException
from app.core.logging import get_logger
from app.db.session import SyncSessionLocal, get_db
from app.models.user import User
from app.models.video_summary import VideoSummary, VideoTranscript
from app.schemas.common import ResponseEnvelope
from app.schemas.video_summarizer import (
    ProviderStatusResponse,
    RegenerateSummarizedVideoRequest,
    SummaryGenerateRequest,
    SummaryJobCreateResponse,
    SummaryJobStatusResponse,
    SummaryUploadResponse,
    VideoSummaryListItem,
    VideoSummaryResponse,
    YouTubeInspectRequest,
    YouTubeInspectResponse,
)
from app.services.video_editor_service import VideoEditorService
from app.services.video_highlight_service import (
    VideoHighlightService,
    release_whisper_models_if_low_ram,
)
from app.services.video_summarizer_service import (
    ExternalProviderSetupError,
    VideoSummarizerService,
    compute_file_sha256,
)

logger = get_logger(__name__)

router = APIRouter(prefix="/video-summarizer", tags=["Video Summarizer"])

VIDEO_EXTENSIONS = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}
AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".ogg", ".aac", ".flac", ".opus", ".wma"}

MIME_EXTENSION_MAP = {
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/x-matroska": ".mkv",
    "video/webm": ".webm",
    "video/x-msvideo": ".avi",
    "video/x-m4v": ".m4v",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/wave": ".wav",
    "audio/mp4": ".m4a",
    "audio/x-m4a": ".m4a",
    "audio/m4a": ".m4a",
    "audio/ogg": ".ogg",
    "audio/aac": ".aac",
    "audio/x-aac": ".aac",
    "audio/flac": ".flac",
    "audio/opus": ".opus",
    "audio/webm": ".webm",
}

# In-memory job tracker for real-time progress polling, streaming preview, and user cancellation
SUMMARIZATION_JOBS: Dict[str, Dict[str, Any]] = {}
SUMMARIZATION_TASKS: Dict[str, asyncio.Task] = {}


class _JobCancelledAbort(BaseException):
    """Unwinds Whisper/FFmpeg processing cleanly when the user cancels a running job."""


def _init_summary_stages(source_type: str = "upload", include_video_render: bool = True) -> List[Dict[str, Any]]:
    return [
        {
            "id": 1,
            "name": "YouTube Download & Validation" if source_type == "youtube" else "Media Source Validation",
            "status": "pending",
        },
        {"id": 2, "name": "Transcript Cache Lookup", "status": "pending"},
        {"id": 3, "name": "Audio Track Preparation", "status": "pending"},
        {"id": 4, "name": "Local Whisper Speech-to-Text", "status": "pending"},
        {"id": 5, "name": "AI Summarization & Chaptering", "status": "pending"},
        {
            "id": 6,
            "name": "Summarized Media Rendering" if include_video_render else "Finalizing Output",
            "status": "pending",
        },
        {"id": 7, "name": "Saving Project to Database", "status": "pending"},
    ]


def _init_regenerate_stages() -> List[Dict[str, Any]]:
    return [
        {"id": 1, "name": "Loading Source Media", "status": "pending"},
        {"id": 2, "name": "Preparing Segments & Timeline", "status": "pending"},
        {"id": 3, "name": "FFmpeg Segment Trim & Merge", "status": "pending"},
        {"id": 4, "name": "Burning Subtitles & Exporting", "status": "pending"},
        {"id": 5, "name": "Updating Saved Project", "status": "pending"},
    ]


def _set_stage(job: Dict[str, Any], stage_idx: int, progress: int, stage_key: str, message: str, start_time: float):
    job["progress"] = progress
    job["current_stage"] = stage_key
    job["stage_index"] = stage_idx
    job["stage_message"] = message
    job["elapsed_sec"] = round(time.time() - start_time, 1)
    for st in job["stages"]:
        if st["id"] < stage_idx:
            st["status"] = "completed"
        elif st["id"] == stage_idx:
            st["status"] = "in_progress"
        else:
            st["status"] = "pending"


def _is_cancelled(job_id: str) -> bool:
    return SUMMARIZATION_JOBS.get(job_id, {}).get("status") == "cancelled"


def _serialize_summary(row: VideoSummary) -> Dict[str, Any]:
    return VideoSummaryResponse.model_validate(row).model_dump(mode="json")


async def _run_background_summarization_job(
    job_id: str,
    owner_id_str: str,
    payload_data: Dict[str, Any],
):
    job = SUMMARIZATION_JOBS[job_id]
    cancel_event: Optional[asyncio.Event] = job.get("_cancel_event")
    start_time = time.time()
    owner_uuid = uuid.UUID(owner_id_str)

    def _stage_label() -> str:
        idx = int(job.get("stage_index") or 1)
        stages = job.get("stages") or []
        for s in stages:
            if s.get("id") == idx:
                return f"Stage {idx}: {s.get('name')}"
        return f"Stage {idx}: {job.get('current_stage') or 'processing'}"

    try:
        if _is_cancelled(job_id):
            raise _JobCancelledAbort()

        job["status"] = "processing"
        raw_video_url = (payload_data.get("video_url") or "").strip()
        source_type = (payload_data.get("source_type") or "upload").strip().lower()
        source_url = (payload_data.get("source_url") or "").strip() or None
        yt_id = (payload_data.get("youtube_video_id") or "").strip() or None
        thumbnail_url = (payload_data.get("thumbnail_url") or "").strip() or None
        title_override = (payload_data.get("title_override") or "").strip() or None

        if "youtube.com" in raw_video_url or "youtu.be" in raw_video_url:
            source_type = "youtube"
            source_url = source_url or raw_video_url

        # ------------------------------------------------------------------
        # Stage 1: Media Source Validation / YouTube Download
        # ------------------------------------------------------------------
        if source_type == "youtube":
            _set_stage(
                job,
                1,
                5,
                "youtube_download",
                "Validating YouTube video metadata & downloading permitted stream...",
                start_time,
            )

            def _on_yt_progress(pct: float, msg: str):
                if _is_cancelled(job_id):
                    raise RuntimeError("CANCELLED_BY_USER")
                job["progress"] = min(15, 5 + int(max(0.0, min(100.0, pct)) * 0.10))
                job["stage_message"] = msg
                job["elapsed_sec"] = round(time.time() - start_time, 1)

            try:
                dl_info = await asyncio.to_thread(
                    VideoSummarizerService.download_youtube_for_summary,
                    source_url or yt_id or raw_video_url,
                    progress_callback=_on_yt_progress,
                    cancel_check=lambda: _is_cancelled(job_id),
                )
            except InterruptedError as cancel_exc:
                raise _JobCancelledAbort() from cancel_exc

            local_path = dl_info["file_path"]
            video_url = dl_info["video_url"]
            yt_id = dl_info["video_id"]
            source_url = dl_info["canonical_url"]
            thumbnail_url = thumbnail_url or dl_info.get("thumbnail_url")
            title_override = title_override or dl_info.get("title")
            file_name = dl_info.get("file_name") or f"{yt_id}.mp4"
            media_type = "video"
            duration_sec = float(dl_info.get("duration") or 0.0)
            info = await asyncio.to_thread(VideoEditorService.get_media_info, local_path)
            if info.get("duration", 0.0) > 0:
                duration_sec = float(info["duration"])
            ext = os.path.splitext(local_path)[1].lower()
        else:
            _set_stage(
                job,
                1,
                8,
                "media_validation",
                "Validating uploaded media file and probing streams...",
                start_time,
            )
            video_url = raw_video_url
            local_path = await asyncio.to_thread(VideoEditorService.resolve_media_path, video_url)
            if not os.path.exists(local_path):
                raise FileNotFoundError(f"Media file not found on server: {video_url}")

            info = await asyncio.to_thread(VideoEditorService.get_media_info, local_path)
            duration_sec = float(info.get("duration") or 0.0)
            ext = os.path.splitext(local_path)[1].lower()
            media_type = payload_data.get("media_type") or ("audio" if ext in AUDIO_EXTENSIONS else "video")
            file_name = payload_data.get("file_name") or os.path.basename(local_path)

            if media_type == "video" and not thumbnail_url:
                m_uid = re.match(r"^([0-9a-f]{8})_", os.path.basename(local_path))
                if m_uid:
                    thumb_cand = os.path.join(os.path.dirname(local_path), f"thumb_{m_uid.group(1)}.jpg")
                    if os.path.exists(thumb_cand):
                        thumbnail_url = f"/media/uploads/thumb_{m_uid.group(1)}.jpg"

        source_hash = await asyncio.to_thread(compute_file_sha256, local_path)
        requested_source_lang = (payload_data.get("source_language") or "").strip() or None
        lang_cache_key = (requested_source_lang or "auto").lower()
        force_retranscribe = bool(payload_data.get("force_retranscribe", False))
        explicit_transcript_id = payload_data.get("transcript_id")

        if _is_cancelled(job_id):
            raise _JobCancelledAbort()

        # ------------------------------------------------------------------
        # Stage 2: Check Persistent SQLite Transcript Cache
        # ------------------------------------------------------------------
        _set_stage(
            job,
            2,
            18,
            "cache_lookup",
            "Checking saved transcripts for existing Whisper transcription...",
            start_time,
        )

        def _lookup_cached_transcript_sync() -> Optional[Dict[str, Any]]:
            if force_retranscribe:
                return None
            with SyncSessionLocal() as db:
                cached_rec = None
                if explicit_transcript_id:
                    try:
                        t_uuid = uuid.UUID(str(explicit_transcript_id))
                        stmt = select(VideoTranscript).where(
                            VideoTranscript.id == t_uuid,
                            VideoTranscript.owner_id == owner_uuid,
                        )
                        cached_rec = db.execute(stmt).scalar_one_or_none()
                    except Exception:
                        cached_rec = None

                if cached_rec is None:
                    stmt = (
                        select(VideoTranscript)
                        .where(
                            VideoTranscript.owner_id == owner_uuid,
                            VideoTranscript.source_hash == source_hash,
                            VideoTranscript.requested_language == lang_cache_key,
                        )
                        .order_by(VideoTranscript.created_at.desc())
                    )
                    cached_rec = db.execute(stmt).scalars().first()

                if cached_rec is None and yt_id:
                    stmt = (
                        select(VideoTranscript)
                        .where(
                            VideoTranscript.owner_id == owner_uuid,
                            VideoTranscript.youtube_video_id == yt_id,
                            VideoTranscript.requested_language == lang_cache_key,
                        )
                        .order_by(VideoTranscript.created_at.desc())
                    )
                    cached_rec = db.execute(stmt).scalars().first()

                if cached_rec is None:
                    return None
                return {
                    "id": cached_rec.id,
                    "transcript_text": cached_rec.transcript_text or "",
                    "segments": cached_rec.transcript_segments or [],
                    "language": cached_rec.language or "en",
                    "transcription_quality": cached_rec.transcription_quality or "good",
                    "transcription_warning": cached_rec.transcription_warning,
                    "has_speech": bool(cached_rec.has_speech),
                    "duration_seconds": float(cached_rec.duration_seconds or 0.0),
                }

        cached_dict = await asyncio.to_thread(_lookup_cached_transcript_sync)

        transcript_id: Optional[uuid.UUID] = None
        if cached_dict is not None:
            transcript_id = cached_dict["id"]
            job["transcript_id"] = str(transcript_id)
            transcript_text = cached_dict["transcript_text"]
            segments = cached_dict["segments"]
            detected_language = cached_dict["language"]
            transcription_quality = cached_dict["transcription_quality"]
            transcription_warning = cached_dict["transcription_warning"]
            has_speech = cached_dict["has_speech"]
            if duration_sec <= 0 and cached_dict["duration_seconds"] > 0:
                duration_sec = cached_dict["duration_seconds"]

            job["reused_cached_transcript"] = True
            job["segments_count"] = len(segments)
            job["stages"][1]["status"] = "completed"
            job["stages"][2]["status"] = "completed"
            job["stages"][3]["status"] = "completed"
            logger.info(
                "summarizer_transcript_cache_hit",
                job_id=job_id,
                source_hash=source_hash[:12],
                youtube_video_id=yt_id,
                segments=len(segments),
            )
        else:
            # ------------------------------------------------------------------
            # Stage 3: Audio Preparation
            # ------------------------------------------------------------------
            _set_stage(
                job,
                3,
                24,
                "audio_extraction",
                "Extracting 16kHz mono audio for speech transcription...",
                start_time,
            )
            if not info.get("has_audio", True) and ext not in AUDIO_EXTENSIONS:
                transcript_data = {
                    "text": "",
                    "has_speech": False,
                    "language": requested_source_lang or "unknown",
                    "duration": duration_sec,
                    "segments": [],
                    "transcription_quality": "silent_or_no_speech",
                    "warning": "This video file does not contain an audio stream.",
                }
            else:
                audio_file = (
                    local_path
                    if ext == ".wav"
                    else await asyncio.to_thread(VideoHighlightService.extract_clean_audio, local_path)
                )
                if _is_cancelled(job_id):
                    raise _JobCancelledAbort()

                # ------------------------------------------------------------------
                # Stage 4: Local Faster-Whisper Transcription
                # ------------------------------------------------------------------
                _set_stage(
                    job,
                    4,
                    30,
                    "whisper_transcription",
                    "Transcribing spoken dialogue with local Faster-Whisper small model...",
                    start_time,
                )
                job["model_status"] = "transcribing"

                def on_transcribe_progress(current_sec: float, total_sec: float, seg_count: int):
                    if _is_cancelled(job_id):
                        raise _JobCancelledAbort()
                    dur = max(1.0, float(total_sec or duration_sec or 1.0))
                    pct = min(64, 30 + int((float(current_sec) / dur) * 34))
                    elapsed = round(time.time() - start_time, 1)
                    job["progress"] = pct
                    job["segments_count"] = seg_count
                    job["elapsed_sec"] = elapsed
                    job["stage_message"] = (
                        f"Transcribing audio: {int(current_sec)}s / {int(dur)}s "
                        f"({seg_count} segments) • {elapsed:.0f}s elapsed"
                    )

                transcript_data = await asyncio.to_thread(
                    VideoHighlightService.transcribe_speech,
                    audio_or_video_path=audio_file,
                    language=requested_source_lang,
                    progress_callback=on_transcribe_progress,
                )

            if _is_cancelled(job_id):
                raise _JobCancelledAbort()

            transcript_text = transcript_data.get("text", "") or ""
            segments = transcript_data.get("segments", []) or []
            detected_language = transcript_data.get("language", "en") or "en"
            transcription_quality = transcript_data.get("transcription_quality", "good")
            transcription_warning = transcript_data.get("warning")
            has_speech = bool(transcript_data.get("has_speech", False))
            if duration_sec <= 0:
                duration_sec = float(transcript_data.get("duration") or 0.0)

            job["segments_count"] = len(segments)

            def _save_transcript_sync() -> uuid.UUID:
                with SyncSessionLocal() as db:
                    t_row = VideoTranscript(
                        owner_id=owner_uuid,
                        source_hash=source_hash,
                        youtube_video_id=yt_id,
                        video_url=video_url,
                        file_name=file_name,
                        media_type=media_type,
                        duration_seconds=duration_sec,
                        language=detected_language,
                        requested_language=lang_cache_key,
                        transcription_quality=transcription_quality,
                        transcription_warning=transcription_warning,
                        has_speech=has_speech,
                        transcript_text=transcript_text,
                        transcript_segments=segments,
                    )
                    db.add(t_row)
                    db.commit()
                    db.refresh(t_row)
                    return t_row.id

            transcript_id = await asyncio.to_thread(_save_transcript_sync)
            job["transcript_id"] = str(transcript_id)

            # Free ~700MB-1GB Whisper weights before Ollama loads qwen2.5:3b on 8GB hosts
            await asyncio.to_thread(release_whisper_models_if_low_ram)

        if _is_cancelled(job_id):
            raise _JobCancelledAbort()

        # ------------------------------------------------------------------
        # Stage 5: Async Streaming Ollama Summary Generation / Cache
        # ------------------------------------------------------------------
        summary_mode = payload_data.get("summary_mode", "short")
        summary_language = payload_data.get("summary_language", "Auto")
        provider_pref = payload_data.get("provider_preference", "ollama")
        force_reanalyze = bool(payload_data.get("force_reanalyze", False))

        stage5_msg = (
            f"Reusing saved transcript — preparing Ollama Local ({settings.OLLAMA_MODEL})..."
            if job.get("reused_cached_transcript")
            else f"Preparing Ollama Local ({settings.OLLAMA_MODEL}) for transcript summarization..."
        )
        _set_stage(job, 5, 66, "ai_summarization", stage5_msg, start_time)
        job["model_status"] = "checking"

        def _on_summary_progress(pct: int, msg: str):
            if _is_cancelled(job_id):
                raise _JobCancelledAbort()
            job["progress"] = max(job.get("progress", 66), min(74, int(pct)))
            job["stage_message"] = msg
            job["elapsed_sec"] = round(time.time() - start_time, 1)

        def _on_ollama_event(ev: Dict[str, Any]):
            if _is_cancelled(job_id):
                return
            if ev.get("model_status"):
                job["model_status"] = ev["model_status"]
            if ev.get("stage_message"):
                job["stage_message"] = ev["stage_message"]
            if ev.get("streaming_text") is not None:
                job["streaming_text"] = ev["streaming_text"]
            if ev.get("chunk_index"):
                job["chunk_index"] = int(ev["chunk_index"])
            if ev.get("total_chunks"):
                job["total_chunks"] = int(ev["total_chunks"])
            if ev.get("tokens_generated") is not None:
                job["tokens_generated"] = int(ev["tokens_generated"])
            if ev.get("tokens_per_sec") is not None:
                job["tokens_per_sec"] = float(ev["tokens_per_sec"])
            if ev.get("model_load_sec"):
                job["model_load_sec"] = float(ev["model_load_sec"])
            job["elapsed_sec"] = round(time.time() - start_time, 1)

        try:
            summary_payload = await VideoSummarizerService.generate_structured_summary_async(
                transcript_text=transcript_text,
                segments=segments,
                duration=duration_sec,
                detected_language=detected_language,
                has_speech=has_speech,
                transcription_quality=transcription_quality,
                transcription_warning=transcription_warning,
                summary_mode=summary_mode,
                summary_language=summary_language,
                provider_preference=provider_pref,
                progress_callback=_on_summary_progress,
                cancel_check=lambda: _is_cancelled(job_id),
                cancel_event=cancel_event,
                event_callback=_on_ollama_event,
                owner_id=owner_id_str,
                source_hash=source_hash,
                requested_language=lang_cache_key,
                force_reanalyze=force_reanalyze,
            )
            if summary_payload.get("reused_cached_analysis"):
                job["model_status"] = "cached"
                job["stage_message"] = summary_payload.get("provider_notice") or "Reused saved local Ollama analysis cache."
        except InterruptedError as cancel_exc:
            raise _JobCancelledAbort() from cancel_exc

        if _is_cancelled(job_id):
            raise _JobCancelledAbort()

        # ------------------------------------------------------------------
        # Stage 6: Key-Segment Selection & Summarized Video / Audio Rendering
        # ------------------------------------------------------------------
        generate_summarized_video = bool(payload_data.get("generate_summarized_video", True))
        target_dur = float(payload_data.get("target_duration_seconds") or 60.0)
        burn_subtitles = bool(payload_data.get("burn_subtitles", True))
        subtitle_style = str(payload_data.get("subtitle_style") or "clean")
        transition = str(payload_data.get("transition") or "crossfade")
        aspect_ratio = str(payload_data.get("aspect_ratio") or "original")
        gen_video_from_audio = bool(payload_data.get("generate_video_from_audio", False))

        render_settings = {
            "target_duration_seconds": target_dur,
            "burn_subtitles": burn_subtitles,
            "subtitle_style": subtitle_style,
            "transition": transition,
            "aspect_ratio": aspect_ratio,
            "generate_video_from_audio": gen_video_from_audio,
        }

        selected_segments: List[Dict[str, Any]] = []
        summarized_video_url: Optional[str] = None
        summarized_audio_url: Optional[str] = None
        summarized_duration_seconds = 0.0
        time_saved_seconds = 0.0
        video_status = "not_generated"
        video_error: Optional[str] = None

        base_title = title_override or os.path.splitext(file_name)[0]
        if not title_override:
            base_title = re.sub(r"^[0-9a-f]{8}_", "", base_title).replace("_", " ").strip() or file_name

        if generate_summarized_video and has_speech and duration_sec > 0.8 and (summary_payload.get("short_summary") or segments):
            _set_stage(
                job,
                6,
                75,
                "video_rendering",
                "Selecting coherent highlight segments from summary analysis...",
                start_time,
            )
            job["model_status"] = "rendering"
            selected_segments, eff_target = await asyncio.to_thread(
                VideoSummarizerService.select_summary_segments,
                segments=segments,
                transcript_text=transcript_text,
                duration=duration_sec,
                chapters=summary_payload.get("chapters", []),
                important_moments=summary_payload.get("important_moments", []),
                target_duration_seconds=target_dur,
                use_ollama=False,
                key_points=summary_payload.get("key_points", []),
            )

            if _is_cancelled(job_id):
                raise _JobCancelledAbort()

            if selected_segments:
                def _on_render_progress(pct: int, msg: str):
                    if _is_cancelled(job_id):
                        raise _JobCancelledAbort()
                    job["progress"] = min(93, 75 + int(max(0, min(100, pct)) * 0.18))
                    job["stage_message"] = msg
                    job["elapsed_sec"] = round(time.time() - start_time, 1)

                try:
                    render_res = await asyncio.to_thread(
                        VideoSummarizerService.render_summarized_media,
                        source_path=local_path,
                        media_type=media_type,
                        selected_segments=selected_segments,
                        transcript_segments=segments,
                        title=base_title,
                        target_aspect=aspect_ratio,
                        transition=transition,
                        burn_subtitles=burn_subtitles,
                        subtitle_style=subtitle_style,
                        generate_video_from_audio=gen_video_from_audio,
                        progress_callback=_on_render_progress,
                    )
                    summarized_video_url = render_res.get("summarized_video_url")
                    summarized_audio_url = render_res.get("summarized_audio_url")
                    summarized_duration_seconds = float(render_res.get("summarized_duration_seconds") or 0.0)
                    video_status = render_res.get("video_status") or "completed"
                    video_error = render_res.get("video_error")
                    if summarized_duration_seconds > 0:
                        time_saved_seconds = round(max(0.0, duration_sec - summarized_duration_seconds), 2)
                except _JobCancelledAbort:
                    raise
                except Exception as vid_exc:
                    logger.warning("summarized_video_render_failed", job_id=job_id, error=str(vid_exc))
                    video_status = "failed"
                    video_error = f"Summarized video rendering failed: {str(vid_exc)[:240]}"
            else:
                video_status = "not_generated"
                video_error = "No suitable speech segments were identified for summarized video cutting."
        else:
            _set_stage(job, 6, 90, "finalizing", "Finalizing summary outputs...", start_time)
            if not has_speech:
                video_status = "not_generated"
                video_error = "No spoken dialogue detected for video summarization."

        if _is_cancelled(job_id):
            raise _JobCancelledAbort()

        # ------------------------------------------------------------------
        # Stage 7: Persist Complete Project (Text + Summarized Media) in SQLite
        # ------------------------------------------------------------------
        _set_stage(job, 7, 96, "saving_result", "Saving written summary & summarized media project to SQLite...", start_time)

        def _save_project_sync() -> Dict[str, Any]:
            with SyncSessionLocal() as db:
                summary_row = VideoSummary(
                    owner_id=owner_uuid,
                    transcript_id=transcript_id,
                    source_hash=source_hash,
                    source_type=source_type,
                    source_url=source_url,
                    youtube_video_id=yt_id,
                    thumbnail_url=thumbnail_url,
                    title=base_title,
                    video_url=video_url,
                    file_name=file_name,
                    media_type=media_type,
                    duration_seconds=duration_sec,
                    detected_language=detected_language,
                    transcription_quality=transcription_quality,
                    transcription_warning=summary_payload.get("transcription_warning"),
                    has_speech=has_speech,
                    summary_mode=summary_mode,
                    summary_language=summary_language,
                    provider_requested=provider_pref,
                    provider_used=summary_payload["provider_used"],
                    provider_notice=summary_payload.get("provider_notice"),
                    short_summary=summary_payload.get("short_summary", ""),
                    detailed_summary=summary_payload.get("detailed_summary", ""),
                    key_points=summary_payload.get("key_points", []),
                    chapters=summary_payload.get("chapters", []),
                    important_moments=summary_payload.get("important_moments", []),
                    action_items=summary_payload.get("action_items", []),
                    topics=summary_payload.get("topics", []),
                    keywords=summary_payload.get("keywords", []),
                    transcript_text=transcript_text,
                    transcript_segments=segments,
                    target_duration_seconds=target_dur,
                    selected_segments=selected_segments,
                    summarized_video_url=summarized_video_url,
                    summarized_audio_url=summarized_audio_url,
                    summarized_duration_seconds=summarized_duration_seconds,
                    time_saved_seconds=time_saved_seconds,
                    video_render_settings=render_settings,
                    video_status=video_status,
                    video_error=video_error,
                )
                db.add(summary_row)
                db.commit()
                db.refresh(summary_row)
                return _serialize_summary(summary_row)

        serialized = await asyncio.to_thread(_save_project_sync)

        for st in job["stages"]:
            st["status"] = "completed"
        job["progress"] = 100
        job["current_stage"] = "completed"
        job["stage_index"] = len(job["stages"])
        job["elapsed_sec"] = round(time.time() - start_time, 1)
        job["status"] = "completed"
        job["summary"] = serialized
        if not has_speech:
            job["stage_message"] = "Finished: No clear spoken dialogue detected in this media."
        elif video_status == "audio_only":
            job["stage_message"] = "Written summary and summarized audio ready!"
        elif summarized_video_url:
            job["stage_message"] = "Written summary and shorter summarized video generated!"
        else:
            job["stage_message"] = "Written summary generated!"

    except (asyncio.CancelledError, _JobCancelledAbort):
        job["status"] = "cancelled"
        job["model_status"] = "idle"
        job["stage_message"] = "Processing cancelled by user."
        logger.info("summarization_job_cancelled", job_id=job_id)

    except ExternalProviderSetupError as setup_exc:
        logger.warning("summarization_provider_setup_required", job_id=job_id, error=str(setup_exc))
        job["status"] = "setup_required"
        job["model_status"] = "error"
        job["failed_stage"] = _stage_label()
        job["error"] = str(setup_exc)
        job["setup_instructions"] = setup_exc.setup_instructions
        job["stage_message"] = f"Failed at {job['failed_stage']}: {setup_exc}"
        job["elapsed_sec"] = round(time.time() - start_time, 1)

    except Exception as exc:
        logger.error("summarization_job_failed", job_id=job_id, stage=_stage_label(), error=str(exc))
        job["status"] = "failed"
        job["model_status"] = "error"
        job["failed_stage"] = _stage_label()
        job["error"] = str(exc)
        job["stage_message"] = f"Failed at {job['failed_stage']}: {str(exc)}"
        job["elapsed_sec"] = round(time.time() - start_time, 1)
    finally:
        SUMMARIZATION_TASKS.pop(job_id, None)


def _run_background_regenerate_video_job(
    job_id: str,
    owner_id_str: str,
    summary_id_str: str,
    payload_data: Dict[str, Any],
):
    job = SUMMARIZATION_JOBS[job_id]
    start_time = time.time()
    owner_uuid = uuid.UUID(owner_id_str)
    summary_uuid = uuid.UUID(summary_id_str)

    try:
        if _is_cancelled(job_id):
            raise _JobCancelledAbort()

        job["status"] = "processing"
        _set_stage(job, 1, 10, "loading_project", "Loading saved transcript and source media...", start_time)

        with SyncSessionLocal() as db:
            stmt = select(VideoSummary).where(
                VideoSummary.id == summary_uuid,
                VideoSummary.owner_id == owner_uuid,
            )
            row = db.execute(stmt).scalar_one_or_none()
            if not row:
                raise FileNotFoundError("Saved summary project not found.")

            local_path = VideoEditorService.resolve_media_path(row.video_url)
            if not os.path.exists(local_path):
                raise FileNotFoundError(f"Source media file not found: {row.video_url}")

            duration_sec = float(row.duration_seconds or 0.0)
            segments = row.transcript_segments or []
            transcript_text = row.transcript_text or ""
            chapters = row.chapters or []
            moments = row.important_moments or []
            media_type = row.media_type or "video"
            title = row.title or "Video Summary"

        if _is_cancelled(job_id):
            raise _JobCancelledAbort()

        _set_stage(job, 2, 24, "preparing_segments", "Preparing timeline segments for rendering...", start_time)

        target_dur = float(payload_data.get("target_duration_seconds") or 60.0)
        auto_select = bool(payload_data.get("auto_select_for_duration", False))
        raw_user_segs = payload_data.get("selected_segments") or []

        if auto_select or not raw_user_segs:
            selected_segments, _ = VideoSummarizerService.select_summary_segments(
                segments=segments,
                transcript_text=transcript_text,
                duration=duration_sec,
                chapters=chapters,
                important_moments=moments,
                target_duration_seconds=target_dur,
                use_ollama=False,
            )
        else:
            max_bound = max(1.0, duration_sec)
            selected_segments = []
            for idx, item in enumerate(raw_user_segs):
                st = max(0.0, min(max_bound, float(item.get("start_time", 0.0))))
                et = max(st, min(max_bound, float(item.get("end_time", st + 0.5))))
                dur = round(max(0.0, et - st), 2)
                if dur < 0.25:
                    continue
                selected_segments.append({
                    "id": str(item.get("id") or f"seg-{idx+1}"),
                    "start_time": round(st, 2),
                    "end_time": round(et, 2),
                    "duration": dur,
                    "title": str(item.get("title") or f"Segment {idx+1}"),
                    "topic": str(item.get("topic") or ""),
                    "reason": str(item.get("reason") or "Custom selection"),
                    "excerpt": str(item.get("excerpt") or ""),
                    "score": float(item.get("score") or 50.0),
                    "included": bool(item.get("included", True)),
                })

        active_count = sum(1 for s in selected_segments if s.get("included", True) and s.get("duration", 0) >= 0.3)
        if active_count == 0:
            raise ValidationException("Please keep at least one segment checked (duration >= 0.3s) before regenerating.")

        _set_stage(job, 3, 40, "ffmpeg_rendering", "Trimming & merging selected segments with FFmpeg...", start_time)

        burn_subtitles = bool(payload_data.get("burn_subtitles", True))
        subtitle_style = str(payload_data.get("subtitle_style") or "clean")
        transition = str(payload_data.get("transition") or "crossfade")
        aspect_ratio = str(payload_data.get("aspect_ratio") or "original")
        gen_video_from_audio = bool(payload_data.get("generate_video_from_audio", False))

        render_settings = {
            "target_duration_seconds": target_dur,
            "burn_subtitles": burn_subtitles,
            "subtitle_style": subtitle_style,
            "transition": transition,
            "aspect_ratio": aspect_ratio,
            "generate_video_from_audio": gen_video_from_audio,
        }

        def _on_regen_progress(pct: int, msg: str):
            if _is_cancelled(job_id):
                raise _JobCancelledAbort()
            stage_num = 3 if pct < 75 else 4
            _set_stage(job, stage_num, min(92, 35 + int(pct * 0.58)), "ffmpeg_rendering", msg, start_time)

        render_res = VideoSummarizerService.render_summarized_media(
            source_path=local_path,
            media_type=media_type,
            selected_segments=selected_segments,
            transcript_segments=segments,
            title=title,
            target_aspect=aspect_ratio,
            transition=transition,
            burn_subtitles=burn_subtitles,
            subtitle_style=subtitle_style,
            generate_video_from_audio=gen_video_from_audio,
            progress_callback=_on_regen_progress,
        )

        if _is_cancelled(job_id):
            raise _JobCancelledAbort()

        _set_stage(job, 5, 96, "saving_project", "Saving regenerated summarized media to SQLite...", start_time)

        summ_dur = float(render_res.get("summarized_duration_seconds") or 0.0)
        time_saved = round(max(0.0, duration_sec - summ_dur), 2) if summ_dur > 0 else 0.0

        with SyncSessionLocal() as db:
            stmt = select(VideoSummary).where(
                VideoSummary.id == summary_uuid,
                VideoSummary.owner_id == owner_uuid,
            )
            row = db.execute(stmt).scalar_one_or_none()
            if not row:
                raise FileNotFoundError("Saved summary project not found.")

            row.target_duration_seconds = target_dur
            row.selected_segments = selected_segments
            row.summarized_video_url = render_res.get("summarized_video_url")
            row.summarized_audio_url = render_res.get("summarized_audio_url")
            row.summarized_duration_seconds = summ_dur
            row.time_saved_seconds = time_saved
            row.video_render_settings = render_settings
            row.video_status = render_res.get("video_status") or "completed"
            row.video_error = render_res.get("video_error")
            db.commit()
            db.refresh(row)
            serialized = _serialize_summary(row)

        for st in job["stages"]:
            st["status"] = "completed"
        job["progress"] = 100
        job["current_stage"] = "completed"
        job["stage_index"] = len(job["stages"])
        job["elapsed_sec"] = round(time.time() - start_time, 1)
        job["status"] = "completed"
        job["summary"] = serialized
        job["stage_message"] = "Summarized video regenerated successfully!"

    except _JobCancelledAbort:
        job["status"] = "cancelled"
        job["stage_message"] = "Regeneration cancelled by user."
    except Exception as exc:
        logger.error("summarized_video_regeneration_failed", job_id=job_id, error=str(exc))
        job["status"] = "failed"
        job["error"] = str(exc)
        job["stage_message"] = f"Regeneration failed: {str(exc)}"
        job["elapsed_sec"] = round(time.time() - start_time, 1)


@router.get("/provider-status", response_model=ResponseEnvelope[ProviderStatusResponse])
async def get_summarizer_provider_status():
    """Returns live Ollama Local & Faster-Whisper availability plus setup instructions when missing."""
    status = await run_in_threadpool(VideoSummarizerService.get_provider_status, True, True)
    return ResponseEnvelope(
        message="Provider status retrieved.",
        data=ProviderStatusResponse(**status),
    )


@router.post("/youtube/inspect", response_model=ResponseEnvelope[YouTubeInspectResponse])
async def inspect_youtube_video(
    payload: YouTubeInspectRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Validates a standard YouTube URL (youtube.com or youtu.be), retrieves public metadata
    (title, thumbnail, duration, channel) via yt-dlp without bypassing restrictions, and
    checks whether a cached Whisper transcript already exists for instant reuse.
    """
    meta = await run_in_threadpool(VideoSummarizerService.inspect_youtube_url, payload.url)

    stmt = (
        select(VideoTranscript)
        .where(
            VideoTranscript.owner_id == current_user.id,
            VideoTranscript.youtube_video_id == meta["video_id"],
        )
        .order_by(VideoTranscript.created_at.desc())
    )
    res = await db.execute(stmt)
    cached = res.scalars().first()

    meta["has_cached_transcript"] = cached is not None
    meta["cached_transcript_id"] = str(cached.id) if cached else None
    meta["cached_language"] = cached.language if cached else None
    meta["cached_segments_count"] = len(cached.transcript_segments or []) if cached else 0

    return ResponseEnvelope(
        message="YouTube video metadata loaded successfully.",
        data=YouTubeInspectResponse(**meta),
    )


@router.post("/upload", response_model=ResponseEnvelope[SummaryUploadResponse])
async def upload_media_for_summary(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Streams an uploaded video (MP4, MOV, MKV, WebM, AVI) or audio (MP3, WAV, M4A, OGG, AAC, FLAC)
    file directly to disk in 1 MB chunks (no memory overflow), validates file size and FFmpeg
    stream integrity, computes SHA-256 hash, and checks for a cached Whisper transcript.
    """
    raw_name = (file.filename or "").strip() or "uploaded_media"
    ext = os.path.splitext(raw_name)[1].lower()
    ctype = (file.content_type or "").split(";")[0].strip().lower()

    if not ext or ext not in (VIDEO_EXTENSIONS | AUDIO_EXTENSIONS):
        mapped_ext = MIME_EXTENSION_MAP.get(ctype, "")
        if mapped_ext:
            ext = mapped_ext
        else:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Unsupported file format '{ext or ctype or 'unknown'}'. "
                    "Supported video formats: MP4, MOV, MKV, WebM. "
                    "Supported audio formats: MP3, WAV, M4A, OGG, AAC, FLAC."
                ),
            )

    filename = raw_name if os.path.splitext(raw_name)[1] else f"{raw_name}{ext}"

    upload_dir = os.path.join(settings.UPLOAD_DIR, "uploads")
    os.makedirs(upload_dir, exist_ok=True)
    clean_name = re.sub(r"[^\w\.-]", "_", os.path.basename(filename))
    if not os.path.splitext(clean_name)[1]:
        clean_name = f"{clean_name}{ext}"
    saved_filename = f"{uuid.uuid4().hex[:8]}_{clean_name}"
    saved_path = os.path.join(upload_dir, saved_filename)

    max_mb = int(getattr(settings, "MAX_UPLOAD_SIZE_MB", 500) or 500)
    max_bytes = max_mb * 1024 * 1024
    total_bytes = 0

    try:
        with open(saved_path, "wb") as out_f:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    out_f.close()
                    if os.path.exists(saved_path):
                        os.remove(saved_path)
                    raise HTTPException(
                        status_code=413,
                        detail=f"Uploaded file exceeds the maximum allowed size of {max_mb} MB.",
                    )
                out_f.write(chunk)
    except HTTPException:
        raise
    except Exception as io_exc:
        if os.path.exists(saved_path):
            try:
                os.remove(saved_path)
            except Exception:
                pass
        raise HTTPException(status_code=500, detail=f"Failed while saving uploaded file: {str(io_exc)}") from io_exc

    if total_bytes == 0:
        if os.path.exists(saved_path):
            try:
                os.remove(saved_path)
            except Exception:
                pass
        raise HTTPException(status_code=400, detail="Uploaded file is empty (0 bytes).")

    saved = await run_in_threadpool(
        VideoEditorService.save_uploaded_media_from_path,
        file_name=filename,
        saved_path=saved_path,
        saved_filename=saved_filename,
        file_size=total_bytes,
    )

    has_stream = bool(saved.get("has_video") or saved.get("has_audio"))
    dur = float(saved.get("duration") or 0.0)
    if not has_stream and dur <= 0.0:
        if os.path.exists(saved_path):
            try:
                os.remove(saved_path)
            except Exception:
                pass
        raise HTTPException(
            status_code=400,
            detail="Invalid or corrupted media file: FFmpeg could not detect a playable video or audio stream.",
        )

    media_type = "audio" if ext in AUDIO_EXTENSIONS or saved.get("media_type") == "audio" else "video"
    source_hash = await run_in_threadpool(compute_file_sha256, saved_path)

    stmt = (
        select(VideoTranscript)
        .where(
            VideoTranscript.owner_id == current_user.id,
            VideoTranscript.source_hash == source_hash,
        )
        .order_by(VideoTranscript.created_at.desc())
    )
    res = await db.execute(stmt)
    cached = res.scalars().first()

    resp = SummaryUploadResponse(
        file_url=saved["file_url"],
        file_name=saved["file_name"],
        file_path=saved_path,
        media_type=media_type,
        duration=dur,
        thumbnail_url=saved.get("thumbnail_url") if media_type == "video" else None,
        width=int(saved.get("width") or 0) if media_type == "video" else 0,
        height=int(saved.get("height") or 0) if media_type == "video" else 0,
        file_size=int(saved.get("file_size") or total_bytes),
        source_hash=source_hash,
        has_cached_transcript=cached is not None,
        cached_transcript_id=str(cached.id) if cached else None,
        cached_language=cached.language if cached else None,
        cached_segments_count=len(cached.transcript_segments or []) if cached else 0,
    )
    return ResponseEnvelope(message=f"Uploaded {filename} successfully.", data=resp)


def _build_job_signature(owner_id: str, payload: SummaryGenerateRequest) -> str:
    return "|".join([
        owner_id,
        str(payload.source_type or ""),
        str(payload.source_url or payload.video_url or "").strip(),
        str(payload.summary_mode or "short"),
        str(payload.summary_language or "Auto"),
        str(payload.source_language or "auto"),
        str(payload.provider_preference or "ollama"),
        str(payload.generate_summarized_video),
        str(round(float(payload.target_duration_seconds or 60.0), 1)),
        str(payload.aspect_ratio or "original"),
        str(payload.transition or "crossfade"),
        str(payload.burn_subtitles),
        str(payload.force_retranscribe),
        str(getattr(payload, "force_reanalyze", False)),
    ])


@router.post("/jobs", response_model=ResponseEnvelope[SummaryJobCreateResponse])
async def start_summarization_job(
    payload: SummaryGenerateRequest,
    current_user: User = Depends(get_current_user),
):
    """
    Launches a non-blocking async Video Summarization task (Uploaded Media or YouTube URL)
    generating BOTH written summary (via streamed Ollama Local + Faster-Whisper) AND shorter
    summarized video/audio via FFmpeg. Deduplicates concurrent submissions for the same media.
    """
    owner_str = str(current_user.id)
    sig = _build_job_signature(owner_str, payload)
    media_key = str(payload.source_url or payload.video_url or "").strip()

    for existing_id, existing_job in list(SUMMARIZATION_JOBS.items()):
        if existing_job.get("_owner_id") == owner_str and existing_job.get("status") in ("queued", "processing"):
            if existing_job.get("_signature") == sig or (
                existing_job.get("_job_kind") == "full" and existing_job.get("_media_key") == media_key
            ):
                return ResponseEnvelope(
                    message="Joined existing active summarization job.",
                    data=SummaryJobCreateResponse(
                        job_id=existing_id,
                        status=existing_job["status"],
                        message="Reusing already-running summarization job.",
                    ),
                )

    job_id = uuid.uuid4().hex[:12]
    src_type = payload.source_type
    if "youtube.com" in (payload.video_url or "") or "youtu.be" in (payload.video_url or ""):
        src_type = "youtube"

    cancel_ev = asyncio.Event()
    SUMMARIZATION_JOBS[job_id] = {
        "job_id": job_id,
        "_owner_id": owner_str,
        "_signature": sig,
        "_media_key": media_key,
        "_job_kind": "full",
        "_cancel_event": cancel_ev,
        "status": "queued",
        "progress": 2,
        "current_stage": "queued",
        "stage_index": 1,
        "stage_message": "Queued for local AI processing...",
        "elapsed_sec": 0.0,
        "segments_count": 0,
        "reused_cached_transcript": False,
        "active_worker": f"Faster-Whisper Local + Ollama ({settings.OLLAMA_MODEL}) + FFmpeg",
        "model_status": "idle",
        "failed_stage": None,
        "transcript_id": payload.transcript_id,
        "streaming_text": "",
        "chunk_index": 0,
        "total_chunks": 0,
        "tokens_generated": 0,
        "tokens_per_sec": 0.0,
        "model_load_sec": 0.0,
        "stages": _init_summary_stages(src_type, payload.generate_summarized_video),
        "summary": None,
        "error": None,
        "setup_instructions": [],
    }

    task = asyncio.create_task(
        _run_background_summarization_job(
            job_id,
            owner_str,
            payload.model_dump(),
        )
    )
    SUMMARIZATION_TASKS[job_id] = task

    return ResponseEnvelope(
        message="Video summarization job started.",
        data=SummaryJobCreateResponse(
            job_id=job_id,
            status="queued",
            message="Video summarization job queued.",
        ),
    )


@router.post("/summaries/{summary_id}/regenerate-video", response_model=ResponseEnvelope[SummaryJobCreateResponse])
async def regenerate_summarized_video(
    summary_id: uuid.UUID,
    payload: RegenerateSummarizedVideoRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Re-renders the summarized video (or summarized audio / captioned waveform video) using either
    user-edited segment boundaries/inclusions OR auto-selected segments for a new target duration.
    """
    stmt = select(VideoSummary).where(
        VideoSummary.id == summary_id,
        VideoSummary.owner_id == current_user.id,
    )
    res = await db.execute(stmt)
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Video summary not found.")

    owner_str = str(current_user.id)
    regen_sig = f"regen|{owner_str}|{summary_id}|{round(float(payload.target_duration_seconds or 60.0), 1)}|{payload.aspect_ratio}|{payload.transition}|{payload.burn_subtitles}|{payload.auto_select_for_duration}"
    for existing_id, existing_job in list(SUMMARIZATION_JOBS.items()):
        if (
            existing_job.get("_owner_id") == owner_str
            and existing_job.get("_signature") == regen_sig
            and existing_job.get("status") in ("queued", "processing")
        ):
            return ResponseEnvelope(
                message="Joined existing active regeneration job.",
                data=SummaryJobCreateResponse(
                    job_id=existing_id,
                    status=existing_job["status"],
                    message="Reusing active video regeneration job.",
                ),
            )

    job_id = f"vid_{uuid.uuid4().hex[:10]}"
    SUMMARIZATION_JOBS[job_id] = {
        "job_id": job_id,
        "_owner_id": owner_str,
        "_signature": regen_sig,
        "_job_kind": "video",
        "status": "queued",
        "progress": 5,
        "current_stage": "queued",
        "stage_index": 1,
        "stage_message": "Queued summarized video regeneration...",
        "elapsed_sec": 0.0,
        "segments_count": len(row.transcript_segments or []),
        "reused_cached_transcript": True,
        "active_worker": "FFmpeg Summarized Media Renderer",
        "model_status": "idle",
        "failed_stage": None,
        "transcript_id": str(row.transcript_id) if row.transcript_id else None,
        "streaming_text": "",
        "chunk_index": 0,
        "total_chunks": 0,
        "tokens_generated": 0,
        "tokens_per_sec": 0.0,
        "model_load_sec": 0.0,
        "stages": _init_regenerate_stages(),
        "summary": None,
        "error": None,
        "setup_instructions": [],
    }

    background_tasks.add_task(
        _run_background_regenerate_video_job,
        job_id,
        owner_str,
        str(summary_id),
        payload.model_dump(),
    )

    return ResponseEnvelope(
        message="Summarized video regeneration queued.",
        data=SummaryJobCreateResponse(
            job_id=job_id,
            status="queued",
            message="Regenerating summarized video.",
        ),
    )


@router.get("/jobs/{job_id}", response_model=ResponseEnvelope[SummaryJobStatusResponse])
async def get_summarization_job_status(job_id: str):
    if job_id not in SUMMARIZATION_JOBS:
        raise HTTPException(status_code=404, detail="Summarization job not found.")
    job = SUMMARIZATION_JOBS[job_id]
    public_payload = {k: v for k, v in job.items() if not k.startswith("_")}
    return ResponseEnvelope(
        message=job.get("stage_message", "Job status retrieved."),
        data=SummaryJobStatusResponse(**public_payload),
    )


@router.post("/jobs/{job_id}/cancel", response_model=ResponseEnvelope[dict])
async def cancel_summarization_job(job_id: str):
    if job_id not in SUMMARIZATION_JOBS:
        raise HTTPException(status_code=404, detail="Summarization job not found.")
    job = SUMMARIZATION_JOBS[job_id]
    job["status"] = "cancelled"
    job["model_status"] = "idle"
    job["stage_message"] = "Processing cancelled by user."
    ev = job.get("_cancel_event")
    if isinstance(ev, asyncio.Event):
        ev.set()
    return ResponseEnvelope(
        message="Summarization job cancelled.",
        data={"job_id": job_id, "status": "cancelled"},
    )


@router.get("/summaries", response_model=ResponseEnvelope[List[VideoSummaryListItem]])
async def list_saved_summaries(
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(VideoSummary)
        .where(VideoSummary.owner_id == current_user.id)
        .order_by(VideoSummary.created_at.desc())
        .limit(limit)
    )
    res = await db.execute(stmt)
    rows = res.scalars().all()
    items = [
        VideoSummaryListItem(
            id=r.id,
            title=r.title,
            file_name=r.file_name,
            video_url=r.video_url,
            source_type=getattr(r, "source_type", "upload") or "upload",
            source_url=getattr(r, "source_url", None),
            youtube_video_id=getattr(r, "youtube_video_id", None),
            thumbnail_url=getattr(r, "thumbnail_url", None),
            media_type=r.media_type,
            duration_seconds=r.duration_seconds,
            detected_language=r.detected_language,
            transcription_quality=r.transcription_quality,
            has_speech=r.has_speech,
            summary_mode=r.summary_mode,
            summary_language=r.summary_language,
            provider_used=r.provider_used,
            short_summary=r.short_summary or "",
            chapters_count=len(r.chapters or []),
            key_points_count=len(r.key_points or []),
            summarized_video_url=getattr(r, "summarized_video_url", None),
            summarized_audio_url=getattr(r, "summarized_audio_url", None),
            summarized_duration_seconds=float(getattr(r, "summarized_duration_seconds", 0.0) or 0.0),
            time_saved_seconds=float(getattr(r, "time_saved_seconds", 0.0) or 0.0),
            video_status=getattr(r, "video_status", "not_generated") or "not_generated",
            created_at=r.created_at,
            updated_at=r.updated_at,
        )
        for r in rows
    ]
    return ResponseEnvelope(message=f"Found {len(items)} saved summary record(s).", data=items)


@router.get("/summaries/{summary_id}", response_model=ResponseEnvelope[VideoSummaryResponse])
async def get_saved_summary(
    summary_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(VideoSummary).where(
        VideoSummary.id == summary_id,
        VideoSummary.owner_id == current_user.id,
    )
    res = await db.execute(stmt)
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Video summary not found.")
    return ResponseEnvelope(data=VideoSummaryResponse.model_validate(row))


@router.delete("/summaries/{summary_id}", response_model=ResponseEnvelope[dict])
async def delete_saved_summary(
    summary_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(VideoSummary).where(
        VideoSummary.id == summary_id,
        VideoSummary.owner_id == current_user.id,
    )
    res = await db.execute(stmt)
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Video summary not found.")
    await db.delete(row)
    await db.commit()
    return ResponseEnvelope(message="Video summary deleted.", data={"id": str(summary_id)})


@router.get("/summaries/{summary_id}/export")
async def export_saved_summary(
    summary_id: uuid.UUID,
    format: str = Query(default="txt", pattern="^(txt|pdf)$"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Exports a persisted video summary as UTF-8 TXT or a formatted binary PDF."""
    stmt = select(VideoSummary).where(
        VideoSummary.id == summary_id,
        VideoSummary.owner_id == current_user.id,
    )
    res = await db.execute(stmt)
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Video summary not found.")

    safe_slug = re.sub(r"[^A-Za-z0-9._-]+", "_", row.title or "video_summary").strip("_")[:60] or "video_summary"

    if format == "pdf":
        pdf_bytes = await run_in_threadpool(VideoSummarizerService.export_summary_pdf, row)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{safe_slug}_summary.pdf"'},
        )

    txt_content = await run_in_threadpool(VideoSummarizerService.export_summary_txt, row)
    return Response(
        content=txt_content.encode("utf-8"),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{safe_slug}_summary.txt"'},
    )
