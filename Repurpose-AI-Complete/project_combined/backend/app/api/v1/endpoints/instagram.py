"""
Local Instagram Clone API endpoints.

Mounted under `/api/v1/instagram`.
NOTE: This is a local demo Instagram-like feed/Reels experience backed by your
application database. It does NOT connect to Meta or publish to real Instagram accounts.
"""
from __future__ import annotations

import re
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.instagram import (
    InstagramPost,
    InstagramPostComment,
    InstagramPostLike,
)
from app.models.user import User
from app.schemas.common import ResponseEnvelope
from app.schemas.instagram import (
    InstagramCommentCreate,
    InstagramCommentOut,
    InstagramLikeToggleOut,
    InstagramPostCreate,
    InstagramPostOut,
    InstagramProfileOut,
)

router = APIRouter(prefix="/instagram", tags=["Instagram Clone (Local Demo)"])


def _derive_username(user: User) -> str:
    raw = (user.email.split("@")[0] if user.email else user.name or "creator").lower()
    clean = re.sub(r"[^a-z0-9._]", "", raw)
    return clean or "creator"


async def _serialize_posts(
    db: AsyncSession, posts: list[InstagramPost], current_user: User
) -> list[InstagramPostOut]:
    if not posts:
        return []

    post_ids = [p.id for p in posts]

    # Which posts current_user has liked
    liked_rows = (
        await db.execute(
            select(InstagramPostLike.post_id).where(
                InstagramPostLike.user_id == current_user.id,
                InstagramPostLike.post_id.in_(post_ids),
            )
        )
    ).scalars().all()
    liked_set = set(liked_rows)

    # Comment counts per post
    count_rows = (
        await db.execute(
            select(InstagramPostComment.post_id, func.count(InstagramPostComment.id))
            .where(InstagramPostComment.post_id.in_(post_ids))
            .group_by(InstagramPostComment.post_id)
        )
    ).all()
    comment_counts = {pid: int(cnt) for pid, cnt in count_rows}

    # Fetch recent comments for these posts (newest 3 per post)
    all_comments = (
        await db.execute(
            select(InstagramPostComment)
            .where(InstagramPostComment.post_id.in_(post_ids))
            .order_by(desc(InstagramPostComment.created_at))
        )
    ).scalars().all()
    comments_by_post: dict[uuid.UUID, list[InstagramCommentOut]] = {}
    for c in all_comments:
        bucket = comments_by_post.setdefault(c.post_id, [])
        if len(bucket) < 3:
            bucket.append(InstagramCommentOut.model_validate(c))

    out: list[InstagramPostOut] = []
    for p in posts:
        recent = list(reversed(comments_by_post.get(p.id, [])))
        out.append(
            InstagramPostOut(
                id=p.id,
                user_id=p.user_id,
                username=p.username,
                author_name=p.author_name,
                video_reference_id=p.video_reference_id,
                video_url=p.video_url,
                thumbnail_url=p.thumbnail_url,
                caption=p.caption,
                hashtags=p.hashtags,
                media_type=p.media_type,
                likes_count=p.likes_count,
                comments_count=comment_counts.get(p.id, 0),
                liked_by_me=p.id in liked_set,
                is_owner=p.user_id == current_user.id,
                recent_comments=recent,
                created_at=p.created_at,
                updated_at=p.updated_at,
            )
        )
    return out


@router.get("/feed", response_model=ResponseEnvelope[list[InstagramPostOut]])
async def get_instagram_feed(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    limit: int = Query(default=40, ge=1, le=100),
):
    """Return local Instagram clone home feed (newest first)."""
    posts = (
        await db.execute(
            select(InstagramPost).order_by(desc(InstagramPost.created_at)).limit(limit)
        )
    ).scalars().all()
    return ResponseEnvelope(
        message="Local Instagram feed retrieved.",
        data=await _serialize_posts(db, list(posts), current_user),
    )


@router.get("/reels", response_model=ResponseEnvelope[list[InstagramPostOut]])
async def get_instagram_reels(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    limit: int = Query(default=40, ge=1, le=100),
):
    """Return local Instagram clone Reels feed."""
    posts = (
        await db.execute(
            select(InstagramPost)
            .where(InstagramPost.media_type == "reel")
            .order_by(desc(InstagramPost.created_at))
            .limit(limit)
        )
    ).scalars().all()
    return ResponseEnvelope(
        message="Local Instagram Reels retrieved.",
        data=await _serialize_posts(db, list(posts), current_user),
    )


@router.get("/profile", response_model=ResponseEnvelope[InstagramProfileOut])
async def get_instagram_profile(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    """Return current user's local Instagram clone profile and published posts."""
    posts = (
        await db.execute(
            select(InstagramPost)
            .where(InstagramPost.user_id == current_user.id)
            .order_by(desc(InstagramPost.created_at))
        )
    ).scalars().all()
    serialized = await _serialize_posts(db, list(posts), current_user)
    total_likes = sum(p.likes_count for p in serialized)
    total_comments = sum(p.comments_count for p in serialized)
    reels_count = sum(1 for p in serialized if p.media_type == "reel")

    return ResponseEnvelope(
        message="Profile retrieved.",
        data=InstagramProfileOut(
            user_id=current_user.id,
            username=_derive_username(current_user),
            display_name=current_user.name or "Creator",
            bio="Local Repurpose.ai Creator Studio · Demo Reels Feed",
            posts_count=len(serialized),
            reels_count=reels_count,
            total_likes=total_likes,
            total_comments=total_comments,
            posts=serialized,
        ),
    )


@router.post("/posts", response_model=ResponseEnvelope[InstagramPostOut], status_code=201)
async def create_instagram_post(
    payload: InstagramPostCreate,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    """
    Publish a generated video reference to the local Instagram clone feed/Reels.
    Does not duplicate video files or call external Meta APIs.
    """
    post = InstagramPost(
        user_id=current_user.id,
        username=_derive_username(current_user),
        author_name=current_user.name or _derive_username(current_user),
        video_reference_id=payload.video_reference_id,
        video_url=payload.video_url,
        thumbnail_url=payload.thumbnail_url,
        caption=payload.caption,
        hashtags=payload.hashtags,
        media_type=payload.media_type if payload.media_type in ("reel", "video") else "reel",
        likes_count=0,
    )
    db.add(post)
    await db.commit()
    await db.refresh(post)
    serialized = await _serialize_posts(db, [post], current_user)
    return ResponseEnvelope(
        message="Reel published to your local Instagram feed (demo mode).",
        data=serialized[0],
    )


@router.delete("/posts/{post_id}", response_model=ResponseEnvelope[dict])
async def delete_instagram_post(
    post_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    """Delete a local Instagram post owned by the current user."""
    post = (
        await db.execute(
            select(InstagramPost).where(
                InstagramPost.id == post_id,
                InstagramPost.user_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if not post:
        raise HTTPException(status_code=404, detail="Post not found or you do not own it.")
    await db.delete(post)
    await db.commit()
    return ResponseEnvelope(message="Post deleted.", data={"id": str(post_id)})


@router.post("/posts/{post_id}/like", response_model=ResponseEnvelope[InstagramLikeToggleOut])
async def toggle_like_post(
    post_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    """Toggle like/unlike on a local Instagram post for the current user."""
    post = (
        await db.execute(select(InstagramPost).where(InstagramPost.id == post_id))
    ).scalar_one_or_none()
    if not post:
        raise HTTPException(status_code=404, detail="Post not found.")

    existing = (
        await db.execute(
            select(InstagramPostLike).where(
                InstagramPostLike.post_id == post_id,
                InstagramPostLike.user_id == current_user.id,
            )
        )
    ).scalar_one_or_none()

    if existing:
        await db.delete(existing)
        post.likes_count = max(0, (post.likes_count or 0) - 1)
        liked = False
    else:
        db.add(InstagramPostLike(post_id=post_id, user_id=current_user.id))
        post.likes_count = (post.likes_count or 0) + 1
        liked = True

    await db.commit()
    return ResponseEnvelope(
        message="Like updated.",
        data=InstagramLikeToggleOut(
            post_id=post_id,
            liked_by_me=liked,
            likes_count=post.likes_count,
        ),
    )


@router.get("/posts/{post_id}/comments", response_model=ResponseEnvelope[list[InstagramCommentOut]])
async def list_post_comments(
    post_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    """List all comments for a local Instagram post."""
    rows = (
        await db.execute(
            select(InstagramPostComment)
            .where(InstagramPostComment.post_id == post_id)
            .order_by(InstagramPostComment.created_at)
        )
    ).scalars().all()
    return ResponseEnvelope(
        message="Comments retrieved.",
        data=[InstagramCommentOut.model_validate(c) for c in rows],
    )


@router.post("/posts/{post_id}/comments", response_model=ResponseEnvelope[InstagramCommentOut], status_code=201)
async def add_post_comment(
    post_id: uuid.UUID,
    payload: InstagramCommentCreate,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    """Add a comment to a local Instagram post."""
    post = (
        await db.execute(select(InstagramPost).where(InstagramPost.id == post_id))
    ).scalar_one_or_none()
    if not post:
        raise HTTPException(status_code=404, detail="Post not found.")

    comment = InstagramPostComment(
        post_id=post_id,
        user_id=current_user.id,
        username=_derive_username(current_user),
        text=payload.text,
    )
    db.add(comment)
    await db.commit()
    await db.refresh(comment)
    return ResponseEnvelope(
        message="Comment added.",
        data=InstagramCommentOut.model_validate(comment),
    )
