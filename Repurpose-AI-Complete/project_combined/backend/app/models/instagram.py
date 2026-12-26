"""
ORM models for the Local Instagram Clone (demo feed, Reels, profile, likes & comments).

No external Meta API calls or credentials are required. Posts store a reference
to the existing generated video URL without duplicating video files on disk.
"""
import uuid

from sqlalchemy import ForeignKey, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base_class import Base, TimestampMixin, UUIDPKMixin


class InstagramPost(UUIDPKMixin, TimestampMixin, Base):
    __tablename__ = "instagram_posts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    username: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    author_name: Mapped[str] = mapped_column(String(255), nullable=False)
    video_reference_id: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    video_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    thumbnail_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    caption: Mapped[str] = mapped_column(Text, default="", nullable=False)
    hashtags: Mapped[str] = mapped_column(Text, default="", nullable=False)
    media_type: Mapped[str] = mapped_column(String(32), default="reel", nullable=False, index=True)
    likes_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    user: Mapped["User"] = relationship(back_populates="instagram_posts")
    likes: Mapped[list["InstagramPostLike"]] = relationship(
        back_populates="post", cascade="all, delete-orphan"
    )
    comments: Mapped[list["InstagramPostComment"]] = relationship(
        back_populates="post", cascade="all, delete-orphan"
    )

    def __repr__(self) -> str:  # pragma: no cover
        return f"<InstagramPost {self.id} @{self.username} ({self.media_type})>"


class InstagramPostLike(UUIDPKMixin, TimestampMixin, Base):
    __tablename__ = "instagram_post_likes"
    __table_args__ = (UniqueConstraint("post_id", "user_id", name="uq_ig_post_user_like"),)

    post_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("instagram_posts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    post: Mapped["InstagramPost"] = relationship(back_populates="likes")


class InstagramPostComment(UUIDPKMixin, TimestampMixin, Base):
    __tablename__ = "instagram_post_comments"

    post_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("instagram_posts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    username: Mapped[str] = mapped_column(String(100), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)

    post: Mapped["InstagramPost"] = relationship(back_populates="comments")
