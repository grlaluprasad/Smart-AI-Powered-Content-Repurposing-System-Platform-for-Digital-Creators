import uuid
from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class SummaryChapter(BaseModel):
    title: str
    start_time: float
    end_time: float
    summary: str


class ImportantMoment(BaseModel):
    title: str
    timestamp: float
    end_time: Optional[float] = None
    reason: str
    quote: str = ""


class TranscriptSegmentItem(BaseModel):
    id: Any = 0
    start: float
    end: float
    text: str
    speaker: Optional[str] = None


class SummaryUploadResponse(BaseModel):
    file_url: str
    file_name: str
    file_path: str
    media_type: Literal["video", "audio"]
    duration: float = 0.0
    thumbnail_url: Optional[str] = None
    width: int = 0
    height: int = 0
    file_size: int = 0
    source_hash: str
    has_cached_transcript: bool = False
    cached_transcript_id: Optional[str] = None
    cached_language: Optional[str] = None
    cached_segments_count: int = 0


class ProviderDetail(BaseModel):
    id: str
    name: str
    available: bool
    configured: bool
    status_message: str


class ProviderStatusResponse(BaseModel):
    ai_provider_mode: str
    ai_provider_label: str = "Ollama Local"
    ollama_installed: bool = False
    ollama_connected: bool = False
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:3b"
    ollama_model_downloaded: bool = False
    available_models: List[str] = Field(default_factory=list)
    transcription_engine: str = "Faster-Whisper Local"
    external_billing_required: bool = False
    external_llm_available: bool
    recommended_provider: str
    active_provider_label: str
    setup_required_message: Optional[str] = None
    setup_instructions: List[str] = Field(default_factory=list)
    providers: List[ProviderDetail] = Field(default_factory=list)


class YouTubeInspectRequest(BaseModel):
    url: str = Field(..., min_length=5, max_length=1024)


class YouTubeInspectResponse(BaseModel):
    video_id: str
    canonical_url: str
    title: str
    thumbnail_url: Optional[str] = None
    duration: float = 0.0
    channel: Optional[str] = None
    upload_date: Optional[str] = None
    view_count: Optional[int] = None
    description_preview: str = ""
    is_available: bool = True
    has_cached_download: bool = False
    cached_video_url: Optional[str] = None
    has_cached_transcript: bool = False
    cached_transcript_id: Optional[str] = None
    cached_language: Optional[str] = None
    cached_segments_count: int = 0


class SummarizedSegmentItem(BaseModel):
    id: str
    start_time: float
    end_time: float
    duration: float
    title: str = "Key Segment"
    topic: str = ""
    reason: str = ""
    excerpt: str = ""
    score: float = 0.0
    included: bool = True


class VideoRenderSettings(BaseModel):
    target_duration_seconds: float = Field(default=60.0, ge=5.0, le=3600.0)
    burn_subtitles: bool = True
    subtitle_style: Literal["clean", "hormozi", "minimal"] = "clean"
    transition: Literal["none", "crossfade"] = "crossfade"
    aspect_ratio: Literal["original", "16:9", "9:16", "1:1"] = "original"
    generate_video_from_audio: bool = False


class SummaryGenerateRequest(BaseModel):
    source_type: Literal["upload", "youtube"] = "upload"
    video_url: str
    source_url: Optional[str] = None
    youtube_video_id: Optional[str] = None
    title_override: Optional[str] = None
    thumbnail_url: Optional[str] = None
    file_name: Optional[str] = None
    media_type: Optional[Literal["video", "audio"]] = None
    summary_mode: Literal["short", "detailed"] = "short"
    summary_language: str = "Auto"
    source_language: Optional[str] = None
    provider_preference: Literal["ollama", "auto", "local_nlp", "external_only", "openai", "huggingface"] = "ollama"
    force_retranscribe: bool = False
    force_reanalyze: bool = False
    transcript_id: Optional[str] = None
    generate_summarized_video: bool = True
    target_duration_seconds: float = Field(default=60.0, ge=5.0, le=3600.0)
    burn_subtitles: bool = True
    subtitle_style: Literal["clean", "hormozi", "minimal"] = "clean"
    transition: Literal["none", "crossfade"] = "crossfade"
    aspect_ratio: Literal["original", "16:9", "9:16", "1:1"] = "original"
    generate_video_from_audio: bool = False


class RegenerateSummarizedVideoRequest(BaseModel):
    selected_segments: Optional[List[SummarizedSegmentItem]] = None
    auto_select_for_duration: bool = False
    target_duration_seconds: float = Field(default=60.0, ge=5.0, le=3600.0)
    burn_subtitles: bool = True
    subtitle_style: Literal["clean", "hormozi", "minimal"] = "clean"
    transition: Literal["none", "crossfade"] = "crossfade"
    aspect_ratio: Literal["original", "16:9", "9:16", "1:1"] = "original"
    generate_video_from_audio: bool = False


class SummaryJobStage(BaseModel):
    id: int
    name: str
    status: str


class VideoSummaryResponse(BaseModel):
    id: uuid.UUID
    owner_id: uuid.UUID
    transcript_id: Optional[uuid.UUID] = None
    source_hash: str
    source_type: str = "upload"
    source_url: Optional[str] = None
    youtube_video_id: Optional[str] = None
    thumbnail_url: Optional[str] = None
    title: str
    video_url: str
    file_name: str
    media_type: str
    duration_seconds: float
    detected_language: str
    transcription_quality: str
    transcription_warning: Optional[str] = None
    has_speech: bool
    summary_mode: str
    summary_language: str
    provider_requested: str
    provider_used: str
    provider_notice: Optional[str] = None
    short_summary: str = ""
    detailed_summary: str = ""
    key_points: List[str] = Field(default_factory=list)
    chapters: List[SummaryChapter] = Field(default_factory=list)
    important_moments: List[ImportantMoment] = Field(default_factory=list)
    action_items: List[str] = Field(default_factory=list)
    topics: List[str] = Field(default_factory=list)
    keywords: List[str] = Field(default_factory=list)
    transcript_text: str = ""
    transcript_segments: List[Dict[str, Any]] = Field(default_factory=list)
    target_duration_seconds: float = 60.0
    selected_segments: List[SummarizedSegmentItem] = Field(default_factory=list)
    summarized_video_url: Optional[str] = None
    summarized_audio_url: Optional[str] = None
    summarized_duration_seconds: float = 0.0
    time_saved_seconds: float = 0.0
    video_render_settings: Dict[str, Any] = Field(default_factory=dict)
    video_status: str = "not_generated"
    video_error: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class VideoSummaryListItem(BaseModel):
    id: uuid.UUID
    title: str
    file_name: str
    video_url: str
    source_type: str = "upload"
    source_url: Optional[str] = None
    youtube_video_id: Optional[str] = None
    thumbnail_url: Optional[str] = None
    media_type: str
    duration_seconds: float
    detected_language: str
    transcription_quality: str
    has_speech: bool
    summary_mode: str
    summary_language: str
    provider_used: str
    short_summary: str
    chapters_count: int = 0
    key_points_count: int = 0
    summarized_video_url: Optional[str] = None
    summarized_audio_url: Optional[str] = None
    summarized_duration_seconds: float = 0.0
    time_saved_seconds: float = 0.0
    video_status: str = "not_generated"
    created_at: datetime
    updated_at: datetime


class SummaryJobCreateResponse(BaseModel):
    job_id: str
    status: str
    message: str


class SummaryJobStatusResponse(BaseModel):
    model_config = ConfigDict(protected_namespaces=())

    job_id: str
    status: str  # queued | processing | completed | failed | cancelled | setup_required
    progress: int = 0
    current_stage: str = "queued"
    stage_index: int = 1
    stage_message: str = "Initializing..."
    elapsed_sec: float = 0.0
    segments_count: int = 0
    reused_cached_transcript: bool = False
    active_worker: str = "Faster-Whisper INT8 + Summarizer"
    model_status: str = "idle"
    failed_stage: Optional[str] = None
    transcript_id: Optional[str] = None
    streaming_text: str = ""
    chunk_index: int = 0
    total_chunks: int = 0
    tokens_generated: int = 0
    tokens_per_sec: float = 0.0
    model_load_sec: float = 0.0
    stages: List[SummaryJobStage] = Field(default_factory=list)
    summary: Optional[VideoSummaryResponse] = None
    error: Optional[str] = None
    setup_instructions: List[str] = Field(default_factory=list)

