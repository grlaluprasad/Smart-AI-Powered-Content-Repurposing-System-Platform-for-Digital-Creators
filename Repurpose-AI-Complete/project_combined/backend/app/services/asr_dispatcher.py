"""
Single shared synchronous ASR dispatcher used by BOTH:
- `OllamaAIProvider.transcribe()` (active path when USE_HF_LOCAL_ENGINE=False)
- `app.ai_engine.pipelines.speech_to_text.transcribe()` (USE_HF_LOCAL_ENGINE=True)

Guarantees:
- Whisper remains the exact default when ASR_ENGINE="whisper".
- Indic-Transcribe activates ONLY when ASR_ENGINE in ("indic", "auto") AND
  INDIC_TRANSCRIBE_ENABLED=True AND language maps to one of {hi, kn, ta, te}.
- Any unsupported language, load failure, or inference failure logs a
  credential-safe warning and falls back cleanly to the provided Whisper callable.
- Fully synchronous and Celery-worker safe, with zero circular imports.
"""
from __future__ import annotations

import re
from typing import Any, Callable

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

_TOKEN_REDACT_RE = re.compile(r"hf_[A-Za-z0-9]{10,}")


def _sanitize_error(message: str) -> str:
    """Strip any accidental Hugging Face token fragments before logging."""
    return _TOKEN_REDACT_RE.sub("hf_[REDACTED]", str(message or ""))


def dispatch_transcription(
    file_path: str,
    language: str | None,
    whisper_fn: Callable[[str, str | None], dict[str, Any]],
) -> dict[str, Any]:
    """Route transcription to Indic-Transcribe when eligible, otherwise Whisper."""
    engine = (getattr(settings, "ASR_ENGINE", "whisper") or "whisper").strip().lower()
    indic_enabled = bool(getattr(settings, "INDIC_TRANSCRIBE_ENABLED", False))

    # Strict default: preserve existing Whisper behavior untouched
    if engine == "whisper" or not indic_enabled:
        return whisper_fn(file_path, language)

    if engine in ("indic", "auto"):
        from app.ai_engine.pipelines.indic_transcribe import (
            SUPPORTED_INDIC_LANGUAGES,
            normalize_indic_language,
            transcribe_indic,
        )

        norm_lang = normalize_indic_language(language)
        if norm_lang not in SUPPORTED_INDIC_LANGUAGES:
            logger.info(
                "indic_transcribe_skipped_unsupported_language",
                asr_engine=engine,
                language=language,
                fallback="whisper",
            )
            return whisper_fn(file_path, language)

        try:
            logger.info("indic_transcribe_attempt", asr_engine=engine, language=norm_lang)
            return transcribe_indic(file_path, norm_lang)
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "indic_transcribe_failed_falling_back_to_whisper",
                asr_engine=engine,
                language=norm_lang,
                error=_sanitize_error(str(exc)),
            )
            return whisper_fn(file_path, language)

    logger.warning("unknown_asr_engine_falling_back_to_whisper", asr_engine=engine)
    return whisper_fn(file_path, language)
