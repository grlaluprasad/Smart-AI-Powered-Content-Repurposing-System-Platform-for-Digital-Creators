"""Pydantic schemas for the Local Instagram Clone endpoints."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field, field_validator


class InstagramCommentOut(BaseModel):
    id: uuid.UUID
    post_id: uuid.UUID
    user_id: uuid.UUID
    username: str
    text: str
    created_at: datetime

    model_config = {"from_attributes": True}


class InstagramCommentCreate(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)

    @field_validator("text")
    @classmethod
    def strip_text(cls, v: str) -> str:
        s = (v or "").strip()
        if not s:
            raise ValueError("Comment cannot be empty.")
        return s


class InstagramPostCreate(BaseModel):
    video_url: str = Field(..., min_length=1, max_length=1024)
    video_reference_id: Optional[str] = Field(default=None, max_length=255)
    thumbnail_url: Optional[str] = Field(default=None, max_length=1024)
    caption: str = Field(default="", max_length=2200)
    hashtags: str = Field(default="", max_length=1000)
    media_type: str = Field(default="reel", max_length=32)

    @field_validator("caption", "hashtags")
    @classmethod
    def strip_fields(cls, v: str) -> str:
        return (v or "").strip()


class InstagramPostOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    username: str
    author_name: str
    video_reference_id: Optional[str] = None
    video_url: str
    thumbnail_url: Optional[str] = None
    caption: str
    hashtags: str
    media_type: str
    likes_count: int
    comments_count: int
    liked_by_me: bool
    is_owner: bool
    recent_comments: list[InstagramCommentOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class InstagramLikeToggleOut(BaseModel):
    post_id: uuid.UUID
    liked_by_me: bool
    likes_count: int


class InstagramProfileOut(BaseModel):
    user_id: uuid.UUID
    username: str
    display_name: str
    bio: str
    posts_count: int
    reels_count: int
    total_likes: int
    total_comments: int
    posts: list[InstagramPostOut] = Field(default_factory=list)
