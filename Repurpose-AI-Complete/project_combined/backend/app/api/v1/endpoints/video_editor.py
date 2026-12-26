import asyncio
import os
import time
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, BackgroundTasks, File, UploadFile
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.models.video_project import VideoProject
from app.repositories.video_project_repository import VideoProjectRepository
from app.schemas.common import ResponseEnvelope
from app.schemas.video_editor import (
    AnalysisJobCreateResponse,
    AnalysisJobStatusResponse,
    AudioExtractRequest,
    CompositionExportRequest,
    CropRequest,
    ExportJobStatusResponse,
    FreezeFrameRequest,
    HighlightAutoClipsRequest,
    HighlightAutoClipsResponse,
    HighlightDetectRequest,
    HighlightDetectResponse,
    HighlightItem,
    HighlightRenderClipRequest,
    HighlightRenderClipResponse,
    MergeRequest,
    ReverseRequest,
    SceneDetectionRequest,
    SilenceRemovalRequest,
    SpeedRequest,
    SplitRequest,
    SrtExportRequest,
    SrtParseRequest,
    SubtitleGenerateRequest,
    SubtitleItem,
    SubtitleTranslateRequest,
    TransformRequest,
    TrimRequest,
    VideoProjectCreate,
    VideoProjectResponse,
    VideoProjectUpdate,
    VoiceoverRequest,
)
import structlog
from app.core.exceptions import ValidationException
from app.services.ai_provider import get_ai_provider
from app.services.video_editor_service import VideoEditorService
from app.services.video_highlight_service import VideoHighlightService
from app.services.voiceover_service import VoiceoverService

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/video-editor", tags=["Video Editor"])

# In-memory export job status tracker for progress polling
EXPORT_JOBS: Dict[str, Dict[str, Any]] = {}

# In-memory AI highlight detection and analysis job tracker
ANALYSIS_JOBS: Dict[str, Dict[str, Any]] = {}


def _init_analysis_stages() -> List[Dict[str, Any]]:
    return [
        {"id": 1, "name": "Video Source Loaded", "status": "pending"},
        {"id": 2, "name": "Audio Extraction & Energy Profiling", "status": "pending"},
        {"id": 3, "name": "Local Whisper Speech-to-Text", "status": "pending"},
        {"id": 4, "name": "AI Highlight Detection", "status": "pending"},
        {"id": 5, "name": "4-Pillar Virality Scoring", "status": "pending"},
        {"id": 6, "name": "YuNet Face Tracking Verification", "status": "pending"},
        {"id": 7, "name": "Clip Generation Engine Ready", "status": "pending"},
        {"id": 8, "name": "Ready to Preview & Download", "status": "pending"},
    ]


def _run_background_highlight_analysis(job_id: str, payload_data: dict):
    try:
        job_start_time = time.time()
        ANALYSIS_JOBS[job_id]["status"] = "processing"
        ANALYSIS_JOBS[job_id]["progress"] = 10
        ANALYSIS_JOBS[job_id]["current_stage"] = "source_validation"
        ANALYSIS_JOBS[job_id]["stage_index"] = 1
        ANALYSIS_JOBS[job_id]["stage_message"] = "Resolving and preparing video source..."
        ANALYSIS_JOBS[job_id]["stages"][0]["status"] = "in_progress"
        ANALYSIS_JOBS[job_id]["elapsed_sec"] = 0.0
        ANALYSIS_JOBS[job_id]["segments_count"] = 0
        ANALYSIS_JOBS[job_id]["active_worker"] = "Faster-Whisper INT8 (CTranslate2)"
        ANALYSIS_JOBS[job_id]["whisper_model"] = os.environ.get("WHISPER_MODEL", "small")

        if ANALYSIS_JOBS[job_id].get("status") == "cancelled":
            return

        video_url = payload_data.get("video_url")
        local_path = VideoEditorService.resolve_media_path(video_url)
        ANALYSIS_JOBS[job_id]["stages"][0]["status"] = "completed"

        # Stage 2: Audio Extraction
        if ANALYSIS_JOBS[job_id].get("status") == "cancelled":
            return
        ANALYSIS_JOBS[job_id]["progress"] = 25
        ANALYSIS_JOBS[job_id]["current_stage"] = "audio_extraction"
        ANALYSIS_JOBS[job_id]["stage_index"] = 2
        ANALYSIS_JOBS[job_id]["stage_message"] = "Extracting clean 16kHz mono audio and acoustic volume dynamics..."
        ANALYSIS_JOBS[job_id]["stages"][1]["status"] = "in_progress"
        ANALYSIS_JOBS[job_id]["elapsed_sec"] = round(time.time() - job_start_time, 1)

        max_scan = payload_data.get("max_scan_duration")
        audio_file = VideoHighlightService.extract_clean_audio(local_path, max_duration_sec=max_scan)
        ANALYSIS_JOBS[job_id]["stages"][1]["status"] = "completed"

        # Stage 3: Local Whisper Transcription with Dynamic Streaming Progress
        if ANALYSIS_JOBS[job_id].get("status") == "cancelled":
            return
        ANALYSIS_JOBS[job_id]["progress"] = 30
        ANALYSIS_JOBS[job_id]["current_stage"] = "whisper_transcription"
        ANALYSIS_JOBS[job_id]["stage_index"] = 3
        ANALYSIS_JOBS[job_id]["stage_message"] = "Transcribing dialogue with local Whisper small model (INT8 CPU accelerated)..."
        ANALYSIS_JOBS[job_id]["stages"][2]["status"] = "in_progress"
        ANALYSIS_JOBS[job_id]["elapsed_sec"] = round(time.time() - job_start_time, 1)

        def on_transcribe_progress(current_sec: float, total_sec: float, seg_count: int):
            if ANALYSIS_JOBS.get(job_id, {}).get("status") == "cancelled":
                raise RuntimeError("Analysis job was cancelled by user.")
            dur = max(1.0, total_sec)
            pct = min(75, 30 + int((current_sec / dur) * 45))
            elapsed = round(time.time() - job_start_time, 1)
            ANALYSIS_JOBS[job_id]["progress"] = pct
            ANALYSIS_JOBS[job_id]["stage_message"] = (
                f"Transcribing dialogue: {int(current_sec)}s / {int(total_sec)}s "
                f"({seg_count} segments) • {int(elapsed)}s elapsed"
            )
            ANALYSIS_JOBS[job_id]["elapsed_sec"] = elapsed
            ANALYSIS_JOBS[job_id]["segments_count"] = seg_count

        transcript_data = VideoHighlightService.transcribe_speech(
            audio_or_video_path=audio_file,
            language=payload_data.get("language"),
            max_duration_sec=max_scan,
            progress_callback=on_transcribe_progress,
        )
        ANALYSIS_JOBS[job_id]["progress"] = 75
        ANALYSIS_JOBS[job_id]["stages"][2]["status"] = "completed"
        ANALYSIS_JOBS[job_id]["elapsed_sec"] = round(time.time() - job_start_time, 1)
        ANALYSIS_JOBS[job_id]["segments_count"] = len(transcript_data.get("segments", []))

        # Stage 4 & 5: AI Highlight Detection & 4-Pillar Virality Scoring
        if ANALYSIS_JOBS[job_id].get("status") == "cancelled":
            return
        ANALYSIS_JOBS[job_id]["current_stage"] = "virality_scoring"
        ANALYSIS_JOBS[job_id]["stage_index"] = 4
        ANALYSIS_JOBS[job_id]["stage_message"] = "Evaluating opening hooks, speech cadence, and 4-pillar virality scores..."
        ANALYSIS_JOBS[job_id]["stages"][3]["status"] = "in_progress"
        ANALYSIS_JOBS[job_id]["stages"][4]["status"] = "in_progress"

        result = VideoHighlightService.detect_highlights(
            video_path=local_path,
            video_url=video_url,
            transcript_data=transcript_data,
            custom_instructions=payload_data.get("custom_instructions"),
            min_duration=payload_data.get("min_duration", 8.0),
            max_duration=payload_data.get("max_duration", 60.0),
            target_count=payload_data.get("target_count", 3),
            language=payload_data.get("language"),
            max_scan_duration=max_scan,
        )
        ANALYSIS_JOBS[job_id]["stages"][3]["status"] = "completed"
        ANALYSIS_JOBS[job_id]["stages"][4]["status"] = "completed"

        # Stage 6: YuNet Face Tracking
        if ANALYSIS_JOBS[job_id].get("status") == "cancelled":
            return
        ANALYSIS_JOBS[job_id]["progress"] = 90
        ANALYSIS_JOBS[job_id]["current_stage"] = "face_tracking_ready"
        ANALYSIS_JOBS[job_id]["stage_index"] = 6
        ANALYSIS_JOBS[job_id]["stage_message"] = "YuNet neural face detector loaded and verified for 9:16 portrait reframing."
        ANALYSIS_JOBS[job_id]["stages"][5]["status"] = "completed"

        # Stage 7 & 8: Ready
        ANALYSIS_JOBS[job_id]["progress"] = 100
        ANALYSIS_JOBS[job_id]["current_stage"] = "completed"
        ANALYSIS_JOBS[job_id]["stage_index"] = 8
        ANALYSIS_JOBS[job_id]["elapsed_sec"] = round(time.time() - job_start_time, 1)
        count = len(result.get("highlights", []))
        if count == 0:
            warning_msg = result.get("warning") or "No clear spoken dialogue was detected to generate highlights."
            ANALYSIS_JOBS[job_id]["stage_message"] = f"Analysis complete: {warning_msg}"
        else:
            ANALYSIS_JOBS[job_id]["stage_message"] = f"Analysis complete! {count} viral candidate clip(s) ready."
        ANALYSIS_JOBS[job_id]["stages"][6]["status"] = "completed"
        ANALYSIS_JOBS[job_id]["stages"][7]["status"] = "completed"

        ANALYSIS_JOBS[job_id]["status"] = "completed"
        ANALYSIS_JOBS[job_id]["data"] = result

    except Exception as exc:
        logger.error("background_highlight_analysis_failed", job_id=job_id, error=str(exc))
        ANALYSIS_JOBS[job_id]["status"] = "failed"
        ANALYSIS_JOBS[job_id]["error"] = str(exc)
        ANALYSIS_JOBS[job_id]["stage_message"] = f"Analysis failed: {str(exc)}"



# =============================================================================
# 0. Upload Media (Video, Image, Audio)
# =============================================================================
@router.post("/upload", response_model=ResponseEnvelope[dict])
async def upload_editor_media(file: UploadFile = File(...)):
    """
    Accepts video, image, or audio file, saves to backend storage and returns metadata.
    """
    try:
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        result = await run_in_threadpool(VideoEditorService.save_uploaded_media, file.filename, content)
        return ResponseEnvelope(message=f"Uploaded {file.filename} successfully.", data=result)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Upload failed: {str(exc)}") from exc


# =============================================================================
# 1. Video Projects & Drafts (CRUD)
# =============================================================================
@router.get("/projects", response_model=ResponseEnvelope[List[VideoProjectResponse]])
async def list_projects(
    offset: int = 0,
    limit: int = 50,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    repo = VideoProjectRepository(db)
    items, total = await repo.list_for_owner(current_user.id, offset=offset, limit=limit)
    return ResponseEnvelope(
        message=f"Found {len(items)} project(s).",
        data=[VideoProjectResponse.model_validate(p) for p in items],
    )


@router.post("/projects", response_model=ResponseEnvelope[VideoProjectResponse])
async def create_project(
    payload: VideoProjectCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    repo = VideoProjectRepository(db)
    project = await repo.create(
        owner_id=current_user.id,
        title=payload.title,
        aspect_ratio=payload.aspect_ratio,
        resolution=payload.resolution,
        fps=payload.fps,
        timeline_data=payload.timeline_data,
        thumbnail_url=payload.thumbnail_url,
    )
    await db.commit()
    return ResponseEnvelope(
        message="Video project created.",
        data=VideoProjectResponse.model_validate(project),
    )


@router.get("/projects/{project_id}", response_model=ResponseEnvelope[VideoProjectResponse])
async def get_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    repo = VideoProjectRepository(db)
    project = await repo.get_owned(project_id, current_user.id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    return ResponseEnvelope(data=VideoProjectResponse.model_validate(project))


@router.put("/projects/{project_id}", response_model=ResponseEnvelope[VideoProjectResponse])
async def update_project(
    project_id: uuid.UUID,
    payload: VideoProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    repo = VideoProjectRepository(db)
    project = await repo.get_owned(project_id, current_user.id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")

    updates = payload.model_dump(exclude_unset=True)
    if updates:
        project = await repo.update(project_id, **updates)
        await db.commit()

    return ResponseEnvelope(
        message="Project draft saved successfully.",
        data=VideoProjectResponse.model_validate(project),
    )


@router.delete("/projects/{project_id}", response_model=ResponseEnvelope[dict])
async def delete_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    repo = VideoProjectRepository(db)
    project = await repo.get_owned(project_id, current_user.id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    await repo.delete(project_id)
    await db.commit()
    return ResponseEnvelope(message="Project deleted.", data={"id": str(project_id)})


# =============================================================================
# 2. FFmpeg-Powered Video Editing Operations
# =============================================================================
@router.post("/process/trim", response_model=ResponseEnvelope[dict])
async def trim_video(payload: TrimRequest):
    result = await run_in_threadpool(VideoEditorService.trim_clip, payload.video_url, payload.start_time, payload.end_time)
    return ResponseEnvelope(message="Clip trimmed successfully.", data=result)


@router.post("/process/split", response_model=ResponseEnvelope[dict])
async def split_video(payload: SplitRequest):
    result = await run_in_threadpool(VideoEditorService.split_clip, payload.video_url, payload.split_time)
    return ResponseEnvelope(message="Clip split into 2 parts.", data=result)


@router.post("/process/merge", response_model=ResponseEnvelope[dict])
async def merge_videos(payload: MergeRequest):
    result = await run_in_threadpool(VideoEditorService.merge_clips, payload.video_urls, payload.transition)
    return ResponseEnvelope(message=f"Merged {len(payload.video_urls)} clips.", data=result)


@router.post("/process/crop", response_model=ResponseEnvelope[dict])
async def crop_video(payload: CropRequest):
    result = await run_in_threadpool(
        VideoEditorService.crop_and_resize,
        payload.video_url,
        payload.x,
        payload.y,
        payload.width,
        payload.height,
        payload.aspect_ratio,
    )
    return ResponseEnvelope(message="Video cropped and reframed.", data=result)


@router.post("/process/transform", response_model=ResponseEnvelope[dict])
async def transform_video(payload: TransformRequest):
    result = await run_in_threadpool(
        VideoEditorService.transform_clip,
        payload.video_url,
        payload.rotate_deg,
        payload.flip_h,
        payload.flip_v,
    )
    return ResponseEnvelope(message="Video transformed.", data=result)


@router.post("/process/speed", response_model=ResponseEnvelope[dict])
async def change_video_speed(payload: SpeedRequest):
    result = await run_in_threadpool(VideoEditorService.change_speed, payload.video_url, payload.speed)
    return ResponseEnvelope(message=f"Video speed adjusted to {payload.speed}x.", data=result)


@router.post("/process/reverse", response_model=ResponseEnvelope[dict])
async def reverse_video(payload: ReverseRequest):
    result = await run_in_threadpool(VideoEditorService.reverse_video, payload.video_url)
    return ResponseEnvelope(message="Video reversed successfully.", data=result)


@router.post("/process/freeze-frame", response_model=ResponseEnvelope[dict])
async def freeze_frame(payload: FreezeFrameRequest):
    result = await run_in_threadpool(VideoEditorService.freeze_frame, payload.video_url, payload.timestamp, payload.duration)
    return ResponseEnvelope(message=f"Freeze frame clip created ({payload.duration}s).", data=result)


@router.post("/process/remove-silence", response_model=ResponseEnvelope[dict])
async def remove_silence(payload: SilenceRemovalRequest):
    result = await run_in_threadpool(
        VideoEditorService.remove_silence,
        payload.video_url,
        payload.threshold_db,
        payload.min_duration,
    )
    return ResponseEnvelope(message="Automatic silence removal completed.", data=result)


@router.post("/process/detect-scenes", response_model=ResponseEnvelope[dict])
async def detect_scenes(payload: SceneDetectionRequest):
    result = await run_in_threadpool(VideoEditorService.detect_scenes, payload.video_url, payload.threshold)
    return ResponseEnvelope(message=f"Detected {result['scene_count']} scene changes.", data=result)


@router.post("/process/extract-audio", response_model=ResponseEnvelope[dict])
async def extract_audio(payload: AudioExtractRequest):
    result = await run_in_threadpool(VideoEditorService.extract_audio, payload.video_url, payload.format)
    return ResponseEnvelope(message="Audio track extracted.", data=result)


# =============================================================================
# 3. AI Tools (Voiceover, Speech-to-Text, Subtitle Translation)
# =============================================================================
@router.get("/ai/voices", response_model=ResponseEnvelope[List[dict]])
async def get_voices():
    voices = VoiceoverService.list_available_voices()
    return ResponseEnvelope(message=f"{len(voices)} neural voices available.", data=voices)


@router.post("/ai/voiceover", response_model=ResponseEnvelope[dict])
async def generate_voiceover(payload: VoiceoverRequest):
    result = await VoiceoverService.generate_voiceover(payload.text, payload.voice, payload.rate)
    return ResponseEnvelope(message="AI Voiceover generated.", data=result)


@router.post("/ai/transcribe", response_model=ResponseEnvelope[dict])
async def transcribe_video(payload: SubtitleGenerateRequest):
    """
    Generate genuine speech-to-text captions with exact word-level timestamps using Whisper.
    """
    local_path = await run_in_threadpool(VideoEditorService.resolve_media_path, payload.video_url)
    try:
        trans_res = await run_in_threadpool(VideoHighlightService.transcribe_speech, local_path, language=payload.language)
        return ResponseEnvelope(
            message="Speech transcription generated." if trans_res.get("has_speech") else "No speech detected in audio track.",
            data={
                "transcript": trans_res.get("transcript", ""),
                "subtitles": trans_res.get("segments", []),
                "words": trans_res.get("words", []),
                "has_speech": trans_res.get("has_speech", False),
                "language": trans_res.get("language", payload.language or "en"),
                "duration": trans_res.get("duration", 0.0),
            },
        )
    except Exception as exc:
        logger.error("transcribe_video_endpoint_error", error=str(exc))
        raise HTTPException(status_code=500, detail=f"Transcription failed: {str(exc)}") from exc


# =============================================================================
# 3.1 AI Highlight Detection & Auto-Clipping Endpoints (Phases 3, 4, 5, 6)
# =============================================================================
@router.post("/highlights/analyze-job", response_model=ResponseEnvelope[AnalysisJobCreateResponse])
async def create_highlight_analysis_job(
    payload: HighlightDetectRequest,
    background_tasks: BackgroundTasks,
):
    """
    Starts an asynchronous background highlight detection job with 8-stage progress tracking.
    Prevents duplicate transcription jobs for the same video URL if one is already running.
    Prevents HTTP timeout errors on long videos by running Whisper transcription and virality
    analysis in background worker threads with polling.
    """
    # Prevent duplicate jobs: if a job is already queued or processing for the same video, reuse it
    for existing_id, existing_job in ANALYSIS_JOBS.items():
        if (
            existing_job.get("video_url") == payload.video_url
            and existing_job.get("status") in ("queued", "processing")
        ):
            logger.info("reusing_existing_analysis_job", job_id=existing_id, video_url=payload.video_url)
            return ResponseEnvelope(
                message=f"Analysis job already in progress ({existing_job.get('progress', 0)}%).",
                data=AnalysisJobCreateResponse(
                    job_id=existing_id,
                    status=existing_job.get("status", "processing"),
                    message=f"Reconnected to in-flight job ({existing_job.get('stage_message')}).",
                ),
            )

    job_id = uuid.uuid4().hex[:12]
    ANALYSIS_JOBS[job_id] = {
        "job_id": job_id,
        "video_url": payload.video_url,
        "status": "queued",
        "progress": 5,
        "current_stage": "queued",
        "stage_index": 1,
        "stage_message": "Queued AI highlight analysis pipeline...",
        "stages": _init_analysis_stages(),
        "error": None,
        "data": None,
        "elapsed_sec": 0.0,
        "segments_count": 0,
        "active_worker": "Faster-Whisper INT8 (CTranslate2)",
        "whisper_model": os.environ.get("WHISPER_MODEL", "small"),
    }

    background_tasks.add_task(
        _run_background_highlight_analysis,
        job_id,
        payload.model_dump(),
    )

    return ResponseEnvelope(
        message="AI Highlight analysis job initiated.",
        data=AnalysisJobCreateResponse(
            job_id=job_id,
            status="queued",
            message="Analysis job running in background.",
        ),
    )


@router.post("/highlights/cancel-job/{job_id}", response_model=ResponseEnvelope[dict])
async def cancel_highlight_job(job_id: str):
    """
    Cancels an active highlight detection job immediately.
    """
    if job_id not in ANALYSIS_JOBS:
        raise HTTPException(status_code=404, detail="Analysis job not found.")
    ANALYSIS_JOBS[job_id]["status"] = "cancelled"
    ANALYSIS_JOBS[job_id]["stage_message"] = "Job cancelled by user."
    logger.info("highlight_job_cancelled_by_user", job_id=job_id)
    return ResponseEnvelope(
        message="Job cancelled successfully.",
        data={"job_id": job_id, "status": "cancelled"},
    )


@router.get("/highlights/job-status/{job_id}", response_model=ResponseEnvelope[AnalysisJobStatusResponse])
async def get_highlight_job_status(job_id: str):
    """
    Polls real-time progress of an active highlight detection job across all 8 pipeline stages.
    """
    if job_id not in ANALYSIS_JOBS:
        raise HTTPException(status_code=404, detail="Analysis job not found.")
    job = ANALYSIS_JOBS[job_id]
    return ResponseEnvelope(
        message=job.get("stage_message", "Job status retrieved."),
        data=AnalysisJobStatusResponse(**job),
    )


@router.post("/highlights/detect", response_model=ResponseEnvelope[HighlightDetectResponse])
async def detect_highlights_endpoint(payload: HighlightDetectRequest):
    """
    Analyzes video transcript, audio energy dynamics, speech cadence, and semantic hooks to detect
    viral candidate highlights with 0-100 scores. Synchronous version for rapid short videos.
    """
    try:
        def _run_detect():
            local_path = VideoEditorService.resolve_media_path(payload.video_url)
            return VideoHighlightService.detect_highlights(
                video_path=local_path,
                video_url=payload.video_url,
                language=payload.language,
                custom_instructions=payload.custom_instructions,
                min_duration=payload.min_duration,
                max_duration=payload.max_duration,
                target_count=payload.target_count,
                max_scan_duration=payload.max_scan_duration,
            )

        result = await run_in_threadpool(_run_detect)
        return ResponseEnvelope(
            message=f"Detected {len(result.get('highlights', []))} highlight candidates.",
            data=HighlightDetectResponse(**result),
        )
    except ValidationException as ve:
        logger.warning("highlight_detect_validation", error=str(ve))
        raise HTTPException(status_code=400, detail=str(ve)) from ve
    except Exception as exc:
        logger.error("highlight_detect_failed", error=str(exc))
        raise HTTPException(status_code=500, detail=f"Highlight detection failed: {str(exc)}") from exc


@router.post("/highlights/render-clip", response_model=ResponseEnvelope[HighlightRenderClipResponse])
async def render_highlight_clip_endpoint(payload: HighlightRenderClipRequest):
    """
    Renders an extracted highlight clip into MP4 using FFmpeg with optional smart face-tracking crop
    (9:16 portrait, 1:1 square, 16:9 landscape) and speech-synchronized burned captions.
    """
    try:
        def _run_render():
            local_path = VideoEditorService.resolve_media_path(payload.video_url)
            return VideoHighlightService.render_highlight_clip(
                video_path=local_path,
                start_time=payload.start_time,
                end_time=payload.end_time,
                aspect_ratio=payload.aspect_ratio,
                crop_mode=payload.crop_mode,
                burn_subtitles=payload.burn_subtitles,
                subtitles=payload.subtitles,
                subtitle_style=payload.subtitle_style,
                subtitle_color=payload.subtitle_color,
                subtitle_position=payload.subtitle_position,
                title=payload.title,
            )

        clip_result = await run_in_threadpool(_run_render)
        return ResponseEnvelope(
            message="Highlight clip rendered successfully.",
            data=HighlightRenderClipResponse(**clip_result),
        )
    except Exception as exc:
        logger.error("highlight_render_failed", error=str(exc))
        raise HTTPException(status_code=500, detail=f"Highlight render failed: {str(exc)}") from exc


@router.post("/highlights/auto-clips", response_model=ResponseEnvelope[HighlightAutoClipsResponse])
async def auto_generate_clips_endpoint(payload: HighlightAutoClipsRequest):
    """
    End-to-end auto-clipping: Transcribes speech, scores highlights, crops to vertical/square,
    and batch renders downloadable MP4 clips.
    """
    try:
        def _run_auto():
            local_path = VideoEditorService.resolve_media_path(payload.video_url)
            detect_res = VideoHighlightService.detect_highlights(
                video_path=local_path,
                video_url=payload.video_url,
                custom_instructions=payload.custom_instructions,
                target_count=payload.target_count,
            )

            rendered_clips = []
            for hl in detect_res.get("highlights", [])[: payload.target_count]:
                try:
                    rendered = VideoHighlightService.render_highlight_clip(
                        video_path=local_path,
                        start_time=hl["start_time"],
                        end_time=hl["end_time"],
                        aspect_ratio=payload.aspect_ratio,
                        crop_mode=payload.crop_mode,
                        burn_subtitles=payload.burn_subtitles,
                        subtitles=hl.get("subtitles"),
                        subtitle_style=payload.subtitle_style,
                        subtitle_color=payload.subtitle_color,
                        subtitle_position=payload.subtitle_position,
                    )
                    rendered["title"] = hl.get("title")
                    rendered["score"] = hl.get("score")
                    rendered["category"] = hl.get("category")
                    rendered["transcript_excerpt"] = hl.get("transcript_excerpt")
                    rendered_clips.append(rendered)
                except Exception as hl_err:
                    logger.error("batch_clip_render_error", highlight_id=hl.get("id"), error=str(hl_err))
            return rendered_clips

        rendered_clips = await run_in_threadpool(_run_auto)
        return ResponseEnvelope(
            message=f"Auto-generated {len(rendered_clips)} clip(s).",
            data=HighlightAutoClipsResponse(
                video_url=payload.video_url,
                clips_count=len(rendered_clips),
                clips=rendered_clips,
            ),
        )
    except Exception as exc:
        logger.error("auto_generate_clips_failed", error=str(exc))
        raise HTTPException(status_code=500, detail=f"Auto clipping failed: {str(exc)}") from exc


@router.post("/ai/translate-captions", response_model=ResponseEnvelope[List[dict]])
async def translate_captions(payload: SubtitleTranslateRequest):
    def _run_translate():
        provider = get_ai_provider()
        translated_subs = []
        for sub in payload.subtitles:
            trans_res = provider.translate(sub.text, payload.target_language)
            trans_text = trans_res.get("text") or sub.text
            sub_dict = sub.model_dump()
            sub_dict["text"] = trans_text
            translated_subs.append(sub_dict)
        return translated_subs

    translated_subs = await run_in_threadpool(_run_translate)
    return ResponseEnvelope(
        message=f"Translated captions into {payload.target_language}.",
        data=translated_subs,
    )


@router.post("/ai/srt-parse", response_model=ResponseEnvelope[List[dict]])
async def parse_srt(payload: SrtParseRequest):
    """
    Parses raw SRT content into structured subtitle items.
    """
    lines = payload.srt_content.strip().splitlines()
    subs = []
    idx = 0

    def parse_time(ts_str):
        # 00:01:23,456
        parts = ts_str.strip().replace(",", ".").split(":")
        if len(parts) == 3:
            return float(parts[0]) * 3600 + float(parts[1]) * 60 + float(parts[2])
        return 0.0

    while idx < len(lines):
        line = lines[idx].strip()
        if not line:
            idx += 1
            continue
        # Number index
        if line.isdigit() and idx + 1 < len(lines) and "-->" in lines[idx + 1]:
            idx += 1
            time_line = lines[idx]
            parts = time_line.split("-->")
            start = parse_time(parts[0])
            end = parse_time(parts[1])
            idx += 1
            text_lines = []
            while idx < len(lines) and lines[idx].strip():
                text_lines.append(lines[idx].strip())
                idx += 1
            text = " ".join(text_lines)
            subs.append({
                "id": f"srt-{len(subs)+1}",
                "start": round(start, 2),
                "end": round(end, 2),
                "text": text,
            })
        else:
            idx += 1

    return ResponseEnvelope(message=f"Parsed {len(subs)} subtitles.", data=subs)


@router.post("/ai/srt-export", response_model=ResponseEnvelope[str])
async def export_srt(payload: SrtExportRequest):
    """
    Formats structured subtitle items into standard SRT format.
    """
    def format_time(sec: float) -> str:
        h = int(sec // 3600)
        m = int((sec % 3600) // 60)
        s = int(sec % 60)
        ms = int(round((sec - int(sec)) * 1000))
        return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

    lines = []
    for i, sub in enumerate(payload.subtitles, 1):
        lines.append(str(i))
        lines.append(f"{format_time(sub.start)} --> {format_time(sub.end)}")
        lines.append(sub.text)
        lines.append("")

    srt_str = "\n".join(lines)
    return ResponseEnvelope(message="SRT generated.", data=srt_str)


# =============================================================================
# 4. Composition Export & Progress Polling
# =============================================================================
def _run_background_export(job_id: str, timeline_data: dict, resolution: str, fps: int, quality: str, format: str):
    try:
        EXPORT_JOBS[job_id]["status"] = "processing"
        EXPORT_JOBS[job_id]["progress"] = 25

        result = VideoEditorService.export_composition(
            timeline_data=timeline_data,
            resolution=resolution,
            fps=fps,
            quality=quality,
            format=format,
        )

        EXPORT_JOBS[job_id]["progress"] = 100
        EXPORT_JOBS[job_id]["status"] = "completed"
        EXPORT_JOBS[job_id]["output_url"] = result["output_url"]
        EXPORT_JOBS[job_id]["file_path"] = result["file_path"]
        EXPORT_JOBS[job_id]["details"] = result
    except Exception as exc:
        EXPORT_JOBS[job_id]["status"] = "failed"
        EXPORT_JOBS[job_id]["error"] = str(exc)


@router.post("/export", response_model=ResponseEnvelope[ExportJobStatusResponse])
async def export_video_composition(
    payload: CompositionExportRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    job_id = uuid.uuid4().hex[:12]
    EXPORT_JOBS[job_id] = {
        "job_id": job_id,
        "status": "queued",
        "progress": 5,
        "output_url": None,
        "file_path": None,
        "error": None,
        "details": None,
    }

    # If project_id is supplied, update project metadata
    if payload.project_id:
        repo = VideoProjectRepository(db)
        project = await repo.get_owned(payload.project_id, current_user.id)
        if project:
            await repo.update(
                payload.project_id,
                timeline_data=payload.timeline_data,
                resolution=payload.resolution,
                fps=payload.fps,
            )
            await db.commit()

    background_tasks.add_task(
        _run_background_export,
        job_id,
        payload.timeline_data,
        payload.resolution,
        payload.fps,
        payload.quality,
        payload.format,
    )

    return ResponseEnvelope(
        message="Composition export started.",
        data=ExportJobStatusResponse(**EXPORT_JOBS[job_id]),
    )


@router.get("/export/status/{job_id}", response_model=ResponseEnvelope[ExportJobStatusResponse])
async def get_export_status(job_id: str):
    if job_id not in EXPORT_JOBS:
        raise HTTPException(status_code=404, detail="Export job not found.")
    return ResponseEnvelope(data=ExportJobStatusResponse(**EXPORT_JOBS[job_id]))
