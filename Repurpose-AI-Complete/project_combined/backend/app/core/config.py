"""
Application configuration.

Centralized, typed settings loaded from environment variables / .env file.
Uses pydantic-settings so every value is validated at process start-up
rather than failing deep inside a request handler.
"""
from functools import lru_cache
from pathlib import Path
from typing import List, Literal

from pydantic import AnyUrl, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_backend_dir = Path(__file__).resolve().parent.parent.parent
_root_dir = _backend_dir.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(
            str(_root_dir / ".env"),
            str(_backend_dir / ".env"),
        ),
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # --- Application ---
    APP_NAME: str = "Repurpose AI Backend"
    APP_ENV: Literal["development", "staging", "production", "test", "local"] = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"
    SECRET_KEY: str = "local-dev-secret-change-me"
    BACKEND_CORS_ORIGINS: List[str] = ["http://localhost:3000"]

    @field_validator("BACKEND_CORS_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v):
        if isinstance(v, str) and not v.startswith("["):
            return [i.strip() for i in v.split(",")]
        return v

    # --- JWT ---
    JWT_SECRET_KEY: str = "local-jwt-secret-change-me"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # --- OAuth ---
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = ""

    # --- External Clone Integrations (Independent Apps) ---
    INSTAGRAM_CLONE_BASE_URL: str = "http://localhost:3001"
    YOUTUBE_CLONE_API_URL: str = "http://localhost:4000"
    YOUTUBE_CLONE_WEB_URL: str = "http://localhost:3002"
    FACEBOOK_CLONE_API_URL: str = "http://localhost:5000"
    FACEBOOK_CLONE_WEB_URL: str = "http://localhost:3003"
    CLONE_TOKEN_ENCRYPTION_KEY: str = ""

    # --- Database ---
    DATABASE_URL: str = "sqlite:///./repurpose_ai.db"
    ASYNC_DATABASE_URL: str = "sqlite+aiosqlite:///./repurpose_ai.db"
    POSTGRES_USER: str = "repurpose"
    POSTGRES_PASSWORD: str = "repurpose"
    POSTGRES_DB: str = "repurpose_ai"

    # --- Redis / Celery ---
    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/1"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/2"
    RATE_LIMIT_REDIS_URL: str = "redis://localhost:6379/3"

    # --- AI Providers ---
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3-flash-preview"
    GEMINI_BASE_URL: str = "https://generativelanguage.googleapis.com/v1beta"
    GEMINI_TIMEOUT_SECONDS: int = 45
    OPENAI_API_KEY: str = ""
    OPENAI_WHISPER_MODEL: str = "whisper-1"
    WHISPER_MODEL: str = "small"
    # Optional Indic-Transcribe ASR engine (bodhan-ai/indic-transcribe-core).
    # Whisper remains the default; Indic activates only when
    # ASR_ENGINE in ("indic", "auto") AND INDIC_TRANSCRIBE_ENABLED=True.
    ASR_ENGINE: Literal["whisper", "indic", "auto"] = "whisper"
    INDIC_TRANSCRIBE_MODEL: str = "bodhan-ai/indic-transcribe-core"
    INDIC_TRANSCRIBE_ENABLED: bool = False
    OPENAI_CHAT_MODEL: str = "gpt-4o-mini"
    OPENAI_IMAGE_MODEL: str = "gpt-image-2.5-flare"
    HF_TOKEN: str = ""
    BYTEZ_API_KEY: str = ""
    BYTEZ_IMAGE_MODEL: str = "black-forest-labs/FLUX.1-schnell"
    BYTEZ_VIDEO_MODEL: str = "ali-vilab/text-to-video-ms-1.7b"
    IMAGE_PROVIDER: str = "flux"  # "flux" | "pollinations" | "auto" | "bytez" | "openai" | "huggingface"
    VIDEO_PROVIDER: str = "ffmpeg_motion"  # "ffmpeg_motion" | "auto" | "bytez" | "replicate"
    REPLICATE_API_TOKEN: str = ""
    MAX_IMAGE_GENERATION_LIMIT: int = 20
    FREE_DAILY_IMAGE_LIMIT: int = 20
    FREE_DAILY_VIDEO_LIMIT: int = 10
    # Free Local LLM & Transcription (Ollama + Faster-Whisper + FFmpeg)
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "qwen2.5:3b"
    OLLAMA_TIMEOUT_SECONDS: int = 240
    OLLAMA_KEEP_ALIVE: str = "15m"
    OLLAMA_NUM_CTX: int = 3072
    USE_HF_LOCAL_ENGINE: bool = False
    # "local" (default): uses free local Ollama + Faster-Whisper + FFmpeg with zero
    # external API billing; "mock": deterministic offline testing stand-in; "live":
    # optional OpenAI endpoints if explicitly configured.
    AI_PROVIDER_MODE: Literal["mock", "live", "local"] = "local"

    # --- Storage ---
    UPLOAD_DIR: str = str(_backend_dir / "uploads")
    MAX_UPLOAD_SIZE_MB: int = 500
    STORAGE_BACKEND: Literal["local", "s3"] = "local"
    S3_BUCKET_NAME: str = ""

    @field_validator("UPLOAD_DIR", mode="after")
    @classmethod
    def resolve_upload_dir(cls, v: str) -> str:
        import os
        if not os.path.isabs(v):
            return str(_backend_dir / v.lstrip("./"))
        return v
    S3_ACCESS_KEY: str = ""
    S3_SECRET_KEY: str = ""
    S3_REGION: str = "us-east-1"

    # --- Email ---
    MAIL_USERNAME: str = ""
    MAIL_PASSWORD: str = ""
    MAIL_FROM: str = "notifications@repurpose.ai"
    MAIL_FROM_NAME: str = "Repurpose AI"
    MAIL_SERVER: str = "smtp.mailtrap.io"
    MAIL_PORT: int = 587
    MAIL_STARTTLS: bool = True
    MAIL_SSL_TLS: bool = False

    # --- Rate limiting ---
    RATE_LIMIT_PER_MINUTE: int = 60
    RATE_LIMIT_AUTH_PER_MINUTE: int = 10

    # --- Logging ---
    LOG_LEVEL: str = "INFO"
    LOG_JSON: bool = True

    @property
    def ALLOWED_EXTENSIONS(self) -> set:
        return {
            ".mp4", ".mov", ".avi", ".mkv", ".webm",
            ".mp3", ".wav", ".m4a", ".aac",
            ".txt", ".pdf", ".docx",
            ".jpg", ".jpeg", ".png", ".webp",
        }


@lru_cache
def get_settings() -> Settings:
    """Cached settings singleton -- avoids re-parsing env on every import."""
    return Settings()


settings = get_settings()
