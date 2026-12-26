"""
Automated tests for the Local Instagram Clone endpoints & models.

Verifies feed, reels, profile, post creation, like toggling, comments,
deletion, and that no Meta API credentials or warnings are required.
"""
from __future__ import annotations

import pytest


@pytest.mark.anyio
async def test_local_instagram_feed_reels_profile_lifecycle(client):
    # Ensure DB schema exists for test client
    from app.db.base_class import Base
    from app.db.session import async_engine, AsyncSessionLocal
    from app.models.user import User, UserRole
    from sqlalchemy import select

    async with async_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # Ensure local fallback user exists for APP_ENV=local tests
    async with AsyncSessionLocal() as db:
        existing = (
            await db.execute(select(User).where(User.email == "creator1@repurpose.ai"))
        ).scalar_one_or_none()
        if not existing:
            db.add(
                User(
                    name="Test Creator",
                    email="creator1@repurpose.ai",
                    role=UserRole.USER,
                    is_active=True,
                )
            )
            await db.commit()

    # 1. Create a local Reel post
    create_resp = await client.post(
        "/api/v1/instagram/posts",
        json={
            "video_url": "/media/generated/test_reel.mp4",
            "video_reference_id": "vid-123",
            "caption": "Golden hour flight over the peaks",
            "hashtags": "#reels #nature #ai",
            "media_type": "reel",
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    post = create_resp.json()["data"]
    post_id = post["id"]
    assert post["likes_count"] == 0
    assert post["liked_by_me"] is False
    assert post["is_owner"] is True

    # 2. Appears in feed, reels, and profile
    feed_resp = await client.get("/api/v1/instagram/feed")
    assert feed_resp.status_code == 200
    assert any(p["id"] == post_id for p in feed_resp.json()["data"])

    reels_resp = await client.get("/api/v1/instagram/reels")
    assert reels_resp.status_code == 200
    assert any(p["id"] == post_id for p in reels_resp.json()["data"])

    prof_resp = await client.get("/api/v1/instagram/profile")
    assert prof_resp.status_code == 200
    assert prof_resp.json()["data"]["posts_count"] >= 1

    # 3. Like toggle on -> off
    like_on = await client.post(f"/api/v1/instagram/posts/{post_id}/like")
    assert like_on.status_code == 200
    assert like_on.json()["data"]["liked_by_me"] is True
    assert like_on.json()["data"]["likes_count"] == 1

    like_off = await client.post(f"/api/v1/instagram/posts/{post_id}/like")
    assert like_off.status_code == 200
    assert like_off.json()["data"]["liked_by_me"] is False
    assert like_off.json()["data"]["likes_count"] == 0

    # 4. Comment create & list
    c_resp = await client.post(
        f"/api/v1/instagram/posts/{post_id}/comments",
        json={"text": "Awesome cinematic pacing!"},
    )
    assert c_resp.status_code == 201
    list_c = await client.get(f"/api/v1/instagram/posts/{post_id}/comments")
    assert list_c.status_code == 200
    assert any(c["text"] == "Awesome cinematic pacing!" for c in list_c.json()["data"])

    # 5. Delete post cleanly
    del_resp = await client.delete(f"/api/v1/instagram/posts/{post_id}")
    assert del_resp.status_code == 200
    assert del_resp.json()["data"]["id"] == post_id
