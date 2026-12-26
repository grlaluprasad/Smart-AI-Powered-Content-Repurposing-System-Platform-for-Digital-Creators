"""
External Clone Integration API endpoints (Project 1 <-> Project 2 & Project 3).

Connects to:
- Instagram Clone (snapgram): POST /api/integrations/v1/auth/token & POST /api/integrations/v1/reels
- YouTube Clone (TomDoesTech): POST /api/auth & POST /api/integrations/v1/videos

Security:
- Never stores plain-text passwords; encrypts returned Bearer tokens with Fernet.
- Streams real video files via multipart/form-data (never passes local paths only).
- Enforces user ownership, path traversal guards, file validation, and idempotency keys.
"""
from __future__ import annotations

import base64
import hashlib
import mimetypes
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Annotated, Optional
from urllib.parse import urlparse

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.logging import get_logger
from app.db.session import AsyncSessionLocal, get_db
from app.models.external_publish import (
    ClonePlatform,
    ConnectedCloneAccount,
    ExternalPublishJob,
    ExternalPublishStatus,
)
from app.models.user import User
from app.schemas.common import ResponseEnvelope

logger = get_logger(__name__)
router = APIRouter(prefix="/integrations", tags=["External Clone Integrations"])


# ---------- Token Crypto (Fernet) ----------
def _fernet() -> Fernet:
    raw = (settings.CLONE_TOKEN_ENCRYPTION_KEY or "").strip() or f"clone:{settings.SECRET_KEY}"
    digest = hashlib.sha256(raw.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_clone_token(token: str) -> str:
    return _fernet().encrypt(token.encode("utf-8")).decode("utf-8")


def decrypt_clone_token(enc: str) -> str:
    try:
        return _fernet().decrypt(enc.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Stored clone token could not be decrypted. Please reconnect.") from exc


# ---------- Safe File Resolution ----------
def _resolve_video_file(video_url: str) -> Path:
    raw = (video_url or "").strip()
    if not raw:
        raise ValueError("Video URL is empty.")
    upload_root = Path(settings.UPLOAD_DIR).resolve()
    path_part = urlparse(raw).path if raw.startswith(("http://", "https://")) else raw.split("?", 1)[0]
    if path_part.startswith("/media/"):
        rel = path_part[len("/media/") :].lstrip("/")
        candidate = (upload_root / rel).resolve()
    else:
        candidate = Path(path_part).resolve()

    try:
        candidate.relative_to(upload_root)
    except ValueError as exc:
        raise ValueError("Video path is outside allowed storage.") from exc
    if not candidate.exists() or not candidate.is_file():
        raise FileNotFoundError("Generated video file not found on disk.")
    if candidate.suffix.lower() not in {".mp4", ".webm", ".mov"}:
        raise ValueError("Unsupported video format. Allowed: MP4, WebM, MOV.")
    return candidate


# ---------- Schemas ----------
class ConnectCloneRequest(BaseModel):
    identifier: str = Field(..., min_length=1, max_length=255)
    password: str = Field(..., min_length=1, max_length=255)
    base_url: Optional[str] = Field(default=None, max_length=512)


class PublishInstagramCloneRequest(BaseModel):
    video_url: str = Field(..., min_length=1, max_length=1024)
    video_reference_id: Optional[str] = None
    caption: str = Field(default="", max_length=2200)
    hashtags: str = Field(default="", max_length=1000)
    idempotency_key: Optional[str] = Field(default=None, max_length=128)


class PublishYouTubeCloneRequest(BaseModel):
    video_url: str = Field(..., min_length=1, max_length=1024)
    video_reference_id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=150)
    description: str = Field(default="", max_length=5000)
    tags: str = Field(default="", max_length=1000)
    privacy: str = Field(default="public", max_length=32)
    idempotency_key: Optional[str] = Field(default=None, max_length=128)


class PublishFacebookCloneRequest(BaseModel):
    video_url: str = Field(..., min_length=1, max_length=1024)
    video_reference_id: Optional[str] = None
    title: str = Field(default="", max_length=180)
    description: str = Field(default="", max_length=5000)
    privacy: str = Field(default="public", max_length=32)
    idempotency_key: Optional[str] = Field(default=None, max_length=128)


def _account_dict(acc: ConnectedCloneAccount) -> dict:
    return {
        "id": str(acc.id),
        "platform": acc.platform.value,
        "external_user_id": acc.external_user_id,
        "username": acc.username,
        "email": acc.email,
        "base_url": acc.base_url,
        "token_expires_at": acc.token_expires_at.isoformat() if acc.token_expires_at else None,
        "is_active": acc.is_active,
    }


def _job_dict(job: ExternalPublishJob) -> dict:
    return {
        "id": str(job.id),
        "platform": job.platform.value,
        "source_video_url": job.source_video_url,
        "video_reference_id": job.video_reference_id,
        "title": job.title,
        "caption": job.caption,
        "hashtags": job.hashtags,
        "tags": job.tags,
        "privacy": job.privacy,
        "status": job.status.value,
        "progress": job.progress,
        "external_post_id": job.external_post_id,
        "external_url": job.external_url,
        "error_message": job.error_message,
        "published_at": job.published_at.isoformat() if job.published_at else None,
        "created_at": job.created_at.isoformat() if job.created_at else None,
    }


# ---------- Background Transfer Tasks ----------
async def _run_instagram_clone_transfer(job_id: uuid.UUID):
    async with AsyncSessionLocal() as db:
        job = (await db.execute(select(ExternalPublishJob).where(ExternalPublishJob.id == job_id))).scalar_one_or_none()
        if not job:
            return
        acc = (
            await db.execute(select(ConnectedCloneAccount).where(ConnectedCloneAccount.id == job.connected_account_id))
        ).scalar_one_or_none()
        if not acc or not acc.is_active:
            job.status = ExternalPublishStatus.FAILED
            job.error_message = "Instagram Clone account is disconnected."
            await db.commit()
            return

        try:
            token = decrypt_clone_token(acc.encrypted_access_token)
            video_path = _resolve_video_file(job.source_video_url)
            mime = mimetypes.guess_type(video_path.name)[0] or "video/mp4"

            job.status = ExternalPublishStatus.UPLOADING
            job.progress = 35
            await db.commit()

            url = f"{acc.base_url.rstrip('/')}/api/integrations/v1/reels"
            with open(video_path, "rb") as fh:
                async with httpx.AsyncClient(timeout=180.0) as client:
                    resp = await client.post(
                        url,
                        headers={"Authorization": f"Bearer {token}"},
                        data={
                            "caption": job.caption,
                            "hashtags": job.hashtags,
                            "idempotency_key": job.idempotency_key,
                        },
                        files={"video": (video_path.name, fh, mime)},
                    )

            job.status = ExternalPublishStatus.PROCESSING
            job.progress = 80
            await db.commit()

            if resp.status_code >= 400:
                detail = resp.text[:300]
                try:
                    j = resp.json()
                    detail = j.get("error") or j.get("message") or detail
                except Exception:
                    pass
                raise RuntimeError(f"Instagram Clone rejected upload ({resp.status_code}): {detail}")

            data = resp.json()
            reel_path = data.get("reel_url") or f"/reels?post={data.get('reel_id')}"
            job.external_post_id = str(data.get("reel_id") or data.get("post_id") or "")
            job.external_url = f"{acc.base_url.rstrip('/')}{reel_path}"
            job.status = ExternalPublishStatus.PUBLISHED
            job.progress = 100
            job.published_at = datetime.now(timezone.utc)
            job.error_message = None
            await db.commit()
        except Exception as exc:
            job.status = ExternalPublishStatus.FAILED
            job.error_message = str(exc)
            await db.commit()
            logger.warning("instagram_clone_publish_failed", job_id=str(job_id), error=str(exc))


async def _run_youtube_clone_transfer(job_id: uuid.UUID):
    async with AsyncSessionLocal() as db:
        job = (await db.execute(select(ExternalPublishJob).where(ExternalPublishJob.id == job_id))).scalar_one_or_none()
        if not job:
            return
        acc = (
            await db.execute(select(ConnectedCloneAccount).where(ConnectedCloneAccount.id == job.connected_account_id))
        ).scalar_one_or_none()
        if not acc or not acc.is_active:
            job.status = ExternalPublishStatus.FAILED
            job.error_message = "YouTube Clone account is disconnected."
            await db.commit()
            return

        try:
            token = decrypt_clone_token(acc.encrypted_access_token)
            video_path = _resolve_video_file(job.source_video_url)
            mime = mimetypes.guess_type(video_path.name)[0] or "video/mp4"

            job.status = ExternalPublishStatus.UPLOADING
            job.progress = 35
            await db.commit()

            url = f"{acc.base_url.rstrip('/')}/api/integrations/v1/videos"
            with open(video_path, "rb") as fh:
                async with httpx.AsyncClient(timeout=240.0) as client:
                    resp = await client.post(
                        url,
                        headers={"Authorization": f"Bearer {token}"},
                        data={
                            "title": job.title or "Untitled Video",
                            "description": job.caption or "",
                            "tags": job.tags or "",
                            "privacy": job.privacy or "public",
                            "idempotencyKey": job.idempotency_key,
                        },
                        files={"video": (video_path.name, fh, mime)},
                    )

            job.status = ExternalPublishStatus.PROCESSING
            job.progress = 80
            await db.commit()

            if resp.status_code >= 400:
                detail = resp.text[:300]
                try:
                    j = resp.json()
                    detail = j.get("message") or detail
                except Exception:
                    pass
                raise RuntimeError(f"YouTube Clone rejected upload ({resp.status_code}): {detail}")

            data = resp.json()
            web_base = (settings.YOUTUBE_CLONE_WEB_URL or "http://localhost:3002").rstrip("/")
            video_path_url = data.get("video_url") or f"/watch/{data.get('video_id')}"
            job.external_post_id = str(data.get("video_id") or "")
            job.external_url = f"{web_base}{video_path_url}"
            job.status = ExternalPublishStatus.PUBLISHED
            job.progress = 100
            job.published_at = datetime.now(timezone.utc)
            job.error_message = None
            await db.commit()
        except Exception as exc:
            job.status = ExternalPublishStatus.FAILED
            job.error_message = str(exc)
            await db.commit()
            logger.warning("youtube_clone_publish_failed", job_id=str(job_id), error=str(exc))


async def _run_facebook_clone_transfer(job_id: uuid.UUID):
    async with AsyncSessionLocal() as db:
        job = (await db.execute(select(ExternalPublishJob).where(ExternalPublishJob.id == job_id))).scalar_one_or_none()
        if not job:
            return
        acc = (
            await db.execute(select(ConnectedCloneAccount).where(ConnectedCloneAccount.id == job.connected_account_id))
        ).scalar_one_or_none()
        if not acc or not acc.is_active:
            job.status = ExternalPublishStatus.FAILED
            job.error_message = "Facebook Clone account is disconnected."
            await db.commit()
            return

        try:
            token = decrypt_clone_token(acc.encrypted_access_token)
            video_path = _resolve_video_file(job.source_video_url)
            mime = mimetypes.guess_type(video_path.name)[0] or "video/mp4"

            job.status = ExternalPublishStatus.UPLOADING
            job.progress = 35
            await db.commit()

            url = f"{acc.base_url.rstrip('/')}/api/integrations/v1/posts"
            with open(video_path, "rb") as fh:
                async with httpx.AsyncClient(timeout=240.0) as client:
                    resp = await client.post(
                        url,
                        headers={"Authorization": f"Bearer {token}"},
                        data={
                            "title": job.title or "",
                            "description": job.caption or "",
                            "privacy": job.privacy or "public",
                            "idempotency_key": job.idempotency_key,
                        },
                        files={"video": (video_path.name, fh, mime)},
                    )

            job.status = ExternalPublishStatus.PROCESSING
            job.progress = 80
            await db.commit()

            if resp.status_code >= 400:
                detail = resp.text[:300]
                try:
                    j = resp.json()
                    detail = j.get("message") or detail
                except Exception:
                    pass
                raise RuntimeError(f"Facebook Clone rejected upload ({resp.status_code}): {detail}")

            data = resp.json()
            web_base = (settings.FACEBOOK_CLONE_WEB_URL or "http://localhost:3003").rstrip("/")
            post_path_url = data.get("post_url") or f"/post/{data.get('post_id')}"
            job.external_post_id = str(data.get("post_id") or "")
            job.external_url = f"{web_base}{post_path_url}"
            job.status = ExternalPublishStatus.PUBLISHED
            job.progress = 100
            job.published_at = datetime.now(timezone.utc)
            job.error_message = None
            await db.commit()
        except Exception as exc:
            job.status = ExternalPublishStatus.FAILED
            job.error_message = str(exc)
            await db.commit()
            logger.warning("facebook_clone_publish_failed", job_id=str(job_id), error=str(exc))


# ---------- Endpoints ----------
@router.get("/status", response_model=ResponseEnvelope[dict])
async def get_integrations_status(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    rows = (
        await db.execute(
            select(ConnectedCloneAccount).where(
                ConnectedCloneAccount.user_id == current_user.id,
                ConnectedCloneAccount.is_active == True,  # noqa: E712
            )
        )
    ).scalars().all()
    by_platform = {r.platform.value: _account_dict(r) for r in rows}
    return ResponseEnvelope(
        message="Clone integration status retrieved.",
        data={
            "instagram_clone": {
                "default_base_url": settings.INSTAGRAM_CLONE_BASE_URL,
                "connected": "instagram_clone" in by_platform,
                "account": by_platform.get("instagram_clone"),
            },
            "youtube_clone": {
                "default_base_url": settings.YOUTUBE_CLONE_API_URL,
                "web_url": settings.YOUTUBE_CLONE_WEB_URL,
                "connected": "youtube_clone" in by_platform,
                "account": by_platform.get("youtube_clone"),
            },
            "facebook_clone": {
                "default_base_url": settings.FACEBOOK_CLONE_API_URL,
                "web_url": settings.FACEBOOK_CLONE_WEB_URL,
                "connected": "facebook_clone" in by_platform,
                "account": by_platform.get("facebook_clone"),
            },
        },
    )


@router.post("/instagram-clone/connect", response_model=ResponseEnvelope[dict])
async def connect_instagram_clone(
    payload: ConnectCloneRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    base_url = (payload.base_url or settings.INSTAGRAM_CLONE_BASE_URL).rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                f"{base_url}/api/integrations/v1/auth/token",
                json={"login": payload.identifier, "password": payload.password, "label": "repurpose-ai"},
            )
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Could not reach Instagram Clone at {base_url}. Ensure it is running.",
        ) from exc

    if resp.status_code >= 400:
        raise HTTPException(status_code=resp.status_code, detail="Invalid Instagram Clone credentials.")

    data = resp.json()
    token = data.get("access_token")
    u = data.get("user") or {}
    if not token or not u.get("id"):
        raise HTTPException(status_code=502, detail="Instagram Clone did not return a valid integration token.")

    exp_ms = data.get("expires_at")
    expires_at = datetime.fromtimestamp(exp_ms / 1000, tz=timezone.utc) if exp_ms else None
    enc = encrypt_clone_token(token)

    existing = (
        await db.execute(
            select(ConnectedCloneAccount).where(
                ConnectedCloneAccount.user_id == current_user.id,
                ConnectedCloneAccount.platform == ClonePlatform.INSTAGRAM_CLONE,
            )
        )
    ).scalar_one_or_none()
    if existing:
        existing.external_user_id = str(u["id"])
        existing.username = u.get("username") or payload.identifier
        existing.email = u.get("email")
        existing.base_url = base_url
        existing.encrypted_access_token = enc
        existing.token_expires_at = expires_at
        existing.is_active = True
        acc = existing
    else:
        acc = ConnectedCloneAccount(
            user_id=current_user.id,
            platform=ClonePlatform.INSTAGRAM_CLONE,
            external_user_id=str(u["id"]),
            username=u.get("username") or payload.identifier,
            email=u.get("email"),
            base_url=base_url,
            encrypted_access_token=enc,
            token_expires_at=expires_at,
            is_active=True,
        )
        db.add(acc)
    await db.commit()
    await db.refresh(acc)
    return ResponseEnvelope(message="Instagram Clone account connected.", data=_account_dict(acc))


@router.post("/youtube-clone/connect", response_model=ResponseEnvelope[dict])
async def connect_youtube_clone(
    payload: ConnectCloneRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    base_url = (payload.base_url or settings.YOUTUBE_CLONE_API_URL).rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            login_resp = await client.post(
                f"{base_url}/api/auth",
                json={"email": payload.identifier, "password": payload.password},
            )
            if login_resp.status_code >= 400:
                raise HTTPException(status_code=login_resp.status_code, detail="Invalid YouTube Clone credentials.")
            token = login_resp.text.strip().strip('"')
            me_resp = await client.get(
                f"{base_url}/api/integrations/v1/me",
                headers={"Authorization": f"Bearer {token}"},
            )
    except HTTPException:
        raise
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Could not reach YouTube Clone at {base_url}. Ensure it is running.",
        ) from exc

    if me_resp.status_code >= 400:
        raise HTTPException(status_code=502, detail="Could not verify YouTube Clone user profile.")

    u = (me_resp.json() or {}).get("user") or {}
    enc = encrypt_clone_token(token)

    existing = (
        await db.execute(
            select(ConnectedCloneAccount).where(
                ConnectedCloneAccount.user_id == current_user.id,
                ConnectedCloneAccount.platform == ClonePlatform.YOUTUBE_CLONE,
            )
        )
    ).scalar_one_or_none()
    if existing:
        existing.external_user_id = str(u.get("id") or "")
        existing.username = u.get("username") or payload.identifier.split("@")[0]
        existing.email = u.get("email") or payload.identifier
        existing.base_url = base_url
        existing.encrypted_access_token = enc
        existing.is_active = True
        acc = existing
    else:
        acc = ConnectedCloneAccount(
            user_id=current_user.id,
            platform=ClonePlatform.YOUTUBE_CLONE,
            external_user_id=str(u.get("id") or ""),
            username=u.get("username") or payload.identifier.split("@")[0],
            email=u.get("email") or payload.identifier,
            base_url=base_url,
            encrypted_access_token=enc,
            is_active=True,
        )
        db.add(acc)
    await db.commit()
    await db.refresh(acc)
    return ResponseEnvelope(message="YouTube Clone account connected.", data=_account_dict(acc))


@router.post("/facebook-clone/connect", response_model=ResponseEnvelope[dict])
async def connect_facebook_clone(
    payload: ConnectCloneRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    base_url = (payload.base_url or settings.FACEBOOK_CLONE_API_URL).rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                f"{base_url}/api/integrations/v1/auth/token",
                json={"login": payload.identifier, "password": payload.password},
            )
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Could not reach Facebook Clone at {base_url}. Ensure it is running.",
        ) from exc

    if resp.status_code >= 400:
        raise HTTPException(status_code=resp.status_code, detail="Invalid Facebook Clone credentials.")

    data = resp.json()
    token = data.get("access_token")
    u = data.get("user") or {}
    if not token or not u.get("id"):
        raise HTTPException(status_code=502, detail="Facebook Clone did not return a valid integration token.")

    exp_ms = data.get("expires_at")
    expires_at = datetime.fromtimestamp(exp_ms / 1000, tz=timezone.utc) if exp_ms else None
    enc = encrypt_clone_token(token)

    existing = (
        await db.execute(
            select(ConnectedCloneAccount).where(
                ConnectedCloneAccount.user_id == current_user.id,
                ConnectedCloneAccount.platform == ClonePlatform.FACEBOOK_CLONE,
            )
        )
    ).scalar_one_or_none()
    if existing:
        existing.external_user_id = str(u["id"])
        existing.username = u.get("username") or u.get("name") or payload.identifier
        existing.email = u.get("email")
        existing.base_url = base_url
        existing.encrypted_access_token = enc
        existing.token_expires_at = expires_at
        existing.is_active = True
        acc = existing
    else:
        acc = ConnectedCloneAccount(
            user_id=current_user.id,
            platform=ClonePlatform.FACEBOOK_CLONE,
            external_user_id=str(u["id"]),
            username=u.get("username") or u.get("name") or payload.identifier,
            email=u.get("email"),
            base_url=base_url,
            encrypted_access_token=enc,
            token_expires_at=expires_at,
            is_active=True,
        )
        db.add(acc)
    await db.commit()
    await db.refresh(acc)
    return ResponseEnvelope(message="Facebook Clone account connected.", data=_account_dict(acc))


@router.delete("/accounts/{account_id}", response_model=ResponseEnvelope[dict])
async def disconnect_clone_account(
    account_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    acc = (
        await db.execute(
            select(ConnectedCloneAccount).where(
                ConnectedCloneAccount.id == account_id,
                ConnectedCloneAccount.user_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=404, detail="Connected account not found.")

    # Best-effort token revocation on Instagram / Facebook Clone
    if acc.platform in (ClonePlatform.INSTAGRAM_CLONE, ClonePlatform.FACEBOOK_CLONE) and acc.encrypted_access_token:
        try:
            tok = decrypt_clone_token(acc.encrypted_access_token)
            async with httpx.AsyncClient(timeout=5.0) as client:
                await client.delete(
                    f"{acc.base_url.rstrip('/')}/api/integrations/v1/auth/token",
                    headers={"Authorization": f"Bearer {tok}"},
                )
        except Exception:
            pass

    acc.is_active = False
    acc.encrypted_access_token = ""
    await db.commit()
    return ResponseEnvelope(message="Account disconnected.", data={"id": str(account_id)})


@router.post("/instagram-clone/publish", response_model=ResponseEnvelope[dict], status_code=202)
async def publish_to_instagram_clone(
    payload: PublishInstagramCloneRequest,
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    acc = (
        await db.execute(
            select(ConnectedCloneAccount).where(
                ConnectedCloneAccount.user_id == current_user.id,
                ConnectedCloneAccount.platform == ClonePlatform.INSTAGRAM_CLONE,
                ConnectedCloneAccount.is_active == True,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=400, detail="Connect your Instagram Clone account first.")

    try:
        _resolve_video_file(payload.video_url)
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    idem = payload.idempotency_key or hashlib.sha256(
        f"ig:{current_user.id}:{payload.video_url}:{payload.caption}:{payload.hashtags}".encode()
    ).hexdigest()[:40]

    existing = (
        await db.execute(select(ExternalPublishJob).where(ExternalPublishJob.idempotency_key == idem))
    ).scalar_one_or_none()
    if existing and existing.status != ExternalPublishStatus.FAILED:
        return ResponseEnvelope(message="Duplicate publish prevented; returning existing job.", data=_job_dict(existing))

    job = existing or ExternalPublishJob(
        user_id=current_user.id,
        connected_account_id=acc.id,
        platform=ClonePlatform.INSTAGRAM_CLONE,
        video_reference_id=payload.video_reference_id,
        source_video_url=payload.video_url,
        caption=payload.caption,
        hashtags=payload.hashtags,
        idempotency_key=idem,
        status=ExternalPublishStatus.PENDING,
        progress=0,
    )
    job.status = ExternalPublishStatus.PENDING
    job.progress = 0
    job.error_message = None
    if not existing:
        db.add(job)
    await db.commit()
    await db.refresh(job)

    background_tasks.add_task(_run_instagram_clone_transfer, job.id)
    return ResponseEnvelope(message="Reel upload to Instagram Clone queued.", data=_job_dict(job))


@router.post("/youtube-clone/publish", response_model=ResponseEnvelope[dict], status_code=202)
async def publish_to_youtube_clone(
    payload: PublishYouTubeCloneRequest,
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    acc = (
        await db.execute(
            select(ConnectedCloneAccount).where(
                ConnectedCloneAccount.user_id == current_user.id,
                ConnectedCloneAccount.platform == ClonePlatform.YOUTUBE_CLONE,
                ConnectedCloneAccount.is_active == True,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=400, detail="Connect your YouTube Clone account first.")

    try:
        _resolve_video_file(payload.video_url)
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    idem = payload.idempotency_key or hashlib.sha256(
        f"yt:{current_user.id}:{payload.video_url}:{payload.title}:{payload.privacy}".encode()
    ).hexdigest()[:40]

    existing = (
        await db.execute(select(ExternalPublishJob).where(ExternalPublishJob.idempotency_key == idem))
    ).scalar_one_or_none()
    if existing and existing.status != ExternalPublishStatus.FAILED:
        return ResponseEnvelope(message="Duplicate publish prevented; returning existing job.", data=_job_dict(existing))

    job = existing or ExternalPublishJob(
        user_id=current_user.id,
        connected_account_id=acc.id,
        platform=ClonePlatform.YOUTUBE_CLONE,
        video_reference_id=payload.video_reference_id,
        source_video_url=payload.video_url,
        title=payload.title,
        caption=payload.description,
        tags=payload.tags,
        privacy=payload.privacy if payload.privacy in ("public", "unlisted", "private") else "public",
        idempotency_key=idem,
        status=ExternalPublishStatus.PENDING,
        progress=0,
    )
    job.status = ExternalPublishStatus.PENDING
    job.progress = 0
    job.error_message = None
    if not existing:
        db.add(job)
    await db.commit()
    await db.refresh(job)

    background_tasks.add_task(_run_youtube_clone_transfer, job.id)
    return ResponseEnvelope(message="Video upload to YouTube Clone queued.", data=_job_dict(job))


@router.post("/facebook-clone/publish", response_model=ResponseEnvelope[dict], status_code=202)
async def publish_to_facebook_clone(
    payload: PublishFacebookCloneRequest,
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    acc = (
        await db.execute(
            select(ConnectedCloneAccount).where(
                ConnectedCloneAccount.user_id == current_user.id,
                ConnectedCloneAccount.platform == ClonePlatform.FACEBOOK_CLONE,
                ConnectedCloneAccount.is_active == True,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if not acc:
        raise HTTPException(status_code=400, detail="Connect your Facebook Clone account first.")

    try:
        _resolve_video_file(payload.video_url)
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    idem = payload.idempotency_key or hashlib.sha256(
        f"fb:{current_user.id}:{payload.video_url}:{payload.title}:{payload.description}:{payload.privacy}".encode()
    ).hexdigest()[:40]

    existing = (
        await db.execute(select(ExternalPublishJob).where(ExternalPublishJob.idempotency_key == idem))
    ).scalar_one_or_none()
    if existing and existing.status != ExternalPublishStatus.FAILED:
        return ResponseEnvelope(message="Duplicate publish prevented; returning existing job.", data=_job_dict(existing))

    job = existing or ExternalPublishJob(
        user_id=current_user.id,
        connected_account_id=acc.id,
        platform=ClonePlatform.FACEBOOK_CLONE,
        video_reference_id=payload.video_reference_id,
        source_video_url=payload.video_url,
        title=payload.title,
        caption=payload.description,
        privacy=payload.privacy if payload.privacy in ("public", "friends", "private") else "public",
        idempotency_key=idem,
        status=ExternalPublishStatus.PENDING,
        progress=0,
    )
    job.status = ExternalPublishStatus.PENDING
    job.progress = 0
    job.error_message = None
    if not existing:
        db.add(job)
    await db.commit()
    await db.refresh(job)

    background_tasks.add_task(_run_facebook_clone_transfer, job.id)
    return ResponseEnvelope(message="Video post upload to Facebook Clone queued.", data=_job_dict(job))


@router.get("/jobs", response_model=ResponseEnvelope[list[dict]])
async def list_external_jobs(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    rows = (
        await db.execute(
            select(ExternalPublishJob)
            .where(ExternalPublishJob.user_id == current_user.id)
            .order_by(desc(ExternalPublishJob.created_at))
            .limit(40)
        )
    ).scalars().all()
    return ResponseEnvelope(message="External publishing jobs retrieved.", data=[_job_dict(r) for r in rows])
