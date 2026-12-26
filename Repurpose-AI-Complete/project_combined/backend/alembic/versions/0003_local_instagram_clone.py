"""Add local Instagram clone tables (posts, likes, comments).

Revision ID: 0003_local_instagram_clone
Revises: 0002_extend_generation_type
Create Date: 2026-12-24
"""
from alembic import op
import sqlalchemy as sa

revision = "0003_local_instagram_clone"
down_revision = "0002_extend_generation_type"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "instagram_posts",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("username", sa.String(length=100), nullable=False),
        sa.Column("author_name", sa.String(length=255), nullable=False),
        sa.Column("video_reference_id", sa.String(length=255), nullable=True),
        sa.Column("video_url", sa.String(length=1024), nullable=False),
        sa.Column("thumbnail_url", sa.String(length=1024), nullable=True),
        sa.Column("caption", sa.Text(), nullable=False, server_default=""),
        sa.Column("hashtags", sa.Text(), nullable=False, server_default=""),
        sa.Column("media_type", sa.String(length=32), nullable=False, server_default="reel"),
        sa.Column("likes_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_instagram_posts_user_id", "instagram_posts", ["user_id"])
    op.create_index("ix_instagram_posts_username", "instagram_posts", ["username"])
    op.create_index("ix_instagram_posts_media_type", "instagram_posts", ["media_type"])

    op.create_table(
        "instagram_post_likes",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("post_id", sa.Uuid(as_uuid=True), sa.ForeignKey("instagram_posts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("post_id", "user_id", name="uq_ig_post_user_like"),
    )
    op.create_index("ix_instagram_post_likes_post_id", "instagram_post_likes", ["post_id"])
    op.create_index("ix_instagram_post_likes_user_id", "instagram_post_likes", ["user_id"])

    op.create_table(
        "instagram_post_comments",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("post_id", sa.Uuid(as_uuid=True), sa.ForeignKey("instagram_posts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("username", sa.String(length=100), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_instagram_post_comments_post_id", "instagram_post_comments", ["post_id"])
    op.create_index("ix_instagram_post_comments_user_id", "instagram_post_comments", ["user_id"])


def downgrade() -> None:
    op.drop_table("instagram_post_comments")
    op.drop_table("instagram_post_likes")
    op.drop_table("instagram_posts")
