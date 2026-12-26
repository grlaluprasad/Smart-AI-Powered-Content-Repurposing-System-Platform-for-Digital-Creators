"""
SQLAlchemy ORM models for the AI Video Summarizer feature:
- `VideoTranscript`: persistent Whisper transcript cache keyed by SHA-256 media hash
  so re-summarizing or regenerating never wastes time re-transcribing identical files.
- `VideoSummary`: structured AI summary outputs linked to a user and source media.
"""
import uuid
from typing import Optional

from sqlalchemy import Boolean, Float, ForeignKey, String, Text
from sqlalchemy import JSON, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base_class import Base, TimestampMixin, UUIDPKMixin


class VideoTranscript(UUIDPKMixin, TimestampMixin, Base):
    __tablename__ = "video_transcripts"

    owner_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    youtube_video_id: Mapped[Optional[str]] = mapped_column(String(32), nullable=True, index=True)
    video_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    file_name: Mapped[str] = mapped_column(String(512), nullable=False)
    media_type: Mapped[str] = mapped_column(String(32), default="video", nullable=False)
    duration_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    language: Mapped[str] = mapped_column(String(32), default="en", nullable=False)
    requested_language: Mapped[str] = mapped_column(String(32), default="auto", nullable=False)
    transcription_quality: Mapped[str] = mapped_column(String(64), default="good", nullable=False)
    transcription_warning: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    has_speech: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    transcript_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    transcript_segments: Mapped[list] = mapped_column(JSON, default=list, nullable=False)


class VideoSummary(UUIDPKMixin, TimestampMixin, Base):
    __tablename__ = "video_summaries"

    owner_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    transcript_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("video_transcripts.id", ondelete="SET NULL"), nullable=True
    )
    source_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    source_type: Mapped[str] = mapped_column(String(32), default="upload", nullable=False)
    source_url: Mapped[Optional[str]] = mapped_column(String(1024), nullable=True)
    youtube_video_id: Mapped[Optional[str]] = mapped_column(String(32), nullable=True, index=True)
    thumbnail_url: Mapped[Optional[str]] = mapped_column(String(1024), nullable=True)

    title: Mapped[str] = mapped_column(String(512), default="Untitled Video Summary", nullable=False)
    video_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    file_name: Mapped[str] = mapped_column(String(512), nullable=False)
    media_type: Mapped[str] = mapped_column(String(32), default="video", nullable=False)
    duration_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    detected_language: Mapped[str] = mapped_column(String(32), default="en", nullable=False)
    transcription_quality: Mapped[str] = mapped_column(String(64), default="good", nullable=False)
    transcription_warning: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    has_speech: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    summary_mode: Mapped[str] = mapped_column(String(32), default="short", nullable=False)
    summary_language: Mapped[str] = mapped_column(String(64), default="English", nullable=False)
    provider_requested: Mapped[str] = mapped_column(String(64), default="auto", nullable=False)
    provider_used: Mapped[str] = mapped_column(String(128), default="unconfigured", nullable=False)
    provider_notice: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    short_summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    detailed_summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    key_points: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    chapters: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    important_moments: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    action_items: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    topics: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    keywords: Mapped[list] = mapped_column(JSON, default=list, nullable=False)

    transcript_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    transcript_segments: Mapped[list] = mapped_column(JSON, default=list, nullable=False)

    # Summarized Video / Audio Output Fields
    target_duration_seconds: Mapped[float] = mapped_column(Float, default=60.0, nullable=False)
    selected_segments: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    summarized_video_url: Mapped[Optional[str]] = mapped_column(String(1024), nullable=True)
    summarized_audio_url: Mapped[Optional[str]] = mapped_column(String(1024), nullable=True)
    summarized_duration_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    time_saved_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    video_render_settings: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    video_status: Mapped[str] = mapped_column(String(64), default="not_generated", nullable=False)
    video_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class VideoAnalysisCache(UUIDPKMixin, TimestampMixin, Base):
    """Persistent Ollama / local LLM analysis & segment selection cache keyed by source hash."""

    __tablename__ = "video_analysis_cache"

    owner_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    requested_language: Mapped[str] = mapped_column(String(32), default="auto", nullable=False)
    summary_mode: Mapped[str] = mapped_column(String(32), default="short", nullable=False)
    summary_language: Mapped[str] = mapped_column(String(64), default="Auto", nullable=False)
    provider_used: Mapped[str] = mapped_column(String(128), default="Ollama Local (qwen2.5:3b)", nullable=False)
    model_name: Mapped[str] = mapped_column(String(128), default="qwen2.5:3b", nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(32), default="v2", nullable=False)
    analysis_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    segments_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)


