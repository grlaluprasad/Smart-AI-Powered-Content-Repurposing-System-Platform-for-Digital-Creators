"""Schemas for Multi-Clip to Long Video Creator (100% free local FFmpeg pipeline)."""
from __future__ import annotations

import uuid
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class MultiClipItem(BaseModel):
    id: str
    url: str
    name: str = "Clip"
    trim_start: float = Field(default=0.0, ge=0.0)
    trim_end: Optional[float] = Field(default=None, gt=0.0)
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    muted: bool = False
    duration: Optional[float] = Field(default=None, ge=0.0)


class TransitionConfig(BaseModel):
    type: Literal["cut", "fade_in", "fade_out", "cross_dissolve", "fade_to_black"] = "cut"
    duration: float = Field(default=0.5, ge=0.1, le=3.0)


class MusicConfig(BaseModel):
    url: Optional[str] = None
    volume: float = Field(default=0.35, ge=0.0, le=2.0)
    original_volume: float = Field(default=1.0, ge=0.0, le=2.0)
    fade_in: float = Field(default=1.0, ge=0.0, le=10.0)
    fade_out: float = Field(default=1.5, ge=0.0, le=10.0)
    loop: bool = True


class MultiClipSubtitleItem(BaseModel):
    id: str
    start: float = Field(ge=0.0)
    end: float = Field(gt=0.0)
    text: str


class SubtitleConfig(BaseModel):
    enabled: bool = False
    burn_in: bool = True
    items: List[MultiClipSubtitleItem] = Field(default_factory=list)
    font_size: int = Field(default=22, ge=10, le=72)
    color: str = Field(default="#FFFFFF")
    bg_color: str = Field(default="#000000")
    position: Literal["bottom", "center", "top"] = "bottom"


class OverlayItem(BaseModel):
    id: str
    text: str = Field(min_length=1, max_length=200)
    role: Literal["title", "subtitle", "custom"] = "custom"
    font_size: int = Field(default=42, ge=12, le=120)
    color: str = Field(default="#FFFFFF")
    bg_color: str = Field(default="#000000")
    bg_opacity: float = Field(default=0.55, ge=0.0, le=1.0)
    position: Literal["top", "center", "bottom"] = "top"
    start_time: float = Field(default=0.0, ge=0.0)
    end_time: float = Field(default=4.0, gt=0.0)


class IntroOutroCard(BaseModel):
    enabled: bool = False
    media_url: Optional[str] = None
    text: str = ""
    duration: float = Field(default=3.0, ge=1.0, le=15.0)
    transition: Literal["cut", "fade"] = "fade"


class ExportSettings(BaseModel):
    aspect_ratio: Literal["16:9", "9:16", "1:1"] = "16:9"
    resolution: Literal["720p", "1080p"] = "1080p"
    fps: int = Field(default=30, ge=24, le=60)
    crf: int = Field(default=23, ge=16, le=32)


class MultiClipRenderRequest(BaseModel):
    project_id: Optional[uuid.UUID] = None
    title: str = Field(default="Multi-Clip Long Video", max_length=200)
    clips: List[MultiClipItem] = Field(min_length=2, max_length=20)
    transition: TransitionConfig = Field(default_factory=TransitionConfig)
    music: MusicConfig = Field(default_factory=MusicConfig)
    subtitles: SubtitleConfig = Field(default_factory=SubtitleConfig)
    overlays: List[OverlayItem] = Field(default_factory=list)
    intro: IntroOutroCard = Field(default_factory=IntroOutroCard)
    outro: IntroOutroCard = Field(default_factory=IntroOutroCard)
    export: ExportSettings = Field(default_factory=ExportSettings)


class MultiClipProbeRequest(BaseModel):
    url: str


class MultiClipTranscribeRequest(BaseModel):
    url: str
    language: Optional[str] = None


class MultiClipSrtExportRequest(BaseModel):
    items: List[MultiClipSubtitleItem]
    filename: str = "subtitles"


class MultiClipJobStatus(BaseModel):
    job_id: str
    project_id: Optional[str] = None
    status: Literal["queued", "processing", "completed", "failed"]
    progress: int = Field(default=0, ge=0, le=100)
    stage: str = "queued"
    message: str = "Queued"
    output_url: Optional[str] = None
    download_url: Optional[str] = None
    srt_url: Optional[str] = None
    file_path: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None
    error: Optional[str] = None
