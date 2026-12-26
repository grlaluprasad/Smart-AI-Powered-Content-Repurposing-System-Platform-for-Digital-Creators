"""
ORM models for connecting and publishing to independent clone websites:
- Instagram Clone (snapgram)
- YouTube Clone (TomDoesTech/youtube-clone)

Stores Fernet-encrypted integration tokens (NEVER passwords) and tracks
multipart video transfer status with idempotency protection.
"""
import enum
import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Enum, ForeignKey, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base_class import Base, TimestampMixin, UUIDPKMixin


class ClonePlatform(str, enum.Enum):
    INSTAGRAM_CLONE = "instagram_clone"
    YOUTUBE_CLONE = "youtube_clone"
    FACEBOOK_CLONE = "facebook_clone"


class ExternalPublishStatus(str, enum.Enum):
    PENDING = "pending"
    UPLOADING = "uploading"
    PROCESSING = "processing"
    PUBLISHED = "published"
    FAILED = "failed"


class ConnectedCloneAccount(UUIDPKMixin, TimestampMixin, Base):
    __tablename__ = "connected_clone_accounts"
    __table_args__ = (
        UniqueConstraint("user_id", "platform", name="uq_user_clone_platform"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    platform: Mapped[ClonePlatform] = mapped_column(
        Enum(ClonePlatform, name="clone_platform"), nullable=False, index=True
    )
    external_user_id: Mapped[str] = mapped_column(String(255), nullable=False)
    username: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    base_url: Mapped[str] = mapped_column(String(512), nullable=False)

    # Encrypted via Fernet — never stores plain-text passwords
    encrypted_access_token: Mapped[str] = mapped_column(Text, nullable=False)
    token_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    user: Mapped["User"] = relationship(back_populates="connected_clone_accounts")
    publish_jobs: Mapped[list["ExternalPublishJob"]] = relationship(
        back_populates="connected_account", cascade="all, delete-orphan"
    )


class ExternalPublishJob(UUIDPKMixin, TimestampMixin, Base):
    __tablename__ = "external_publish_jobs"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    connected_account_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("connected_clone_accounts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    platform: Mapped[ClonePlatform] = mapped_column(
        Enum(ClonePlatform, name="clone_platform"), nullable=False, index=True
    )

    video_reference_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_video_url: Mapped[str] = mapped_column(String(1024), nullable=False)

    # Instagram & YouTube metadata
    title: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    caption: Mapped[str] = mapped_column(Text, default="", nullable=False)
    hashtags: Mapped[str] = mapped_column(Text, default="", nullable=False)
    tags: Mapped[str] = mapped_column(Text, default="", nullable=False)
    privacy: Mapped[str] = mapped_column(String(32), default="public", nullable=False)

    idempotency_key: Mapped[str] = mapped_column(String(128), unique=True, index=True, nullable=False)
    status: Mapped[ExternalPublishStatus] = mapped_column(
        Enum(ExternalPublishStatus, name="external_publish_status"),
        default=ExternalPublishStatus.PENDING,
        nullable=False,
        index=True,
    )
    progress: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    external_post_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    external_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    connected_account: Mapped["ConnectedCloneAccount"] = relationship(back_populates="publish_jobs")
