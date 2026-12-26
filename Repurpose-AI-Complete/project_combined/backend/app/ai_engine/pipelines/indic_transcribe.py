"""
Indic-Transcribe ASR pipeline (`bodhan-ai/indic-transcribe-core`).

Supported languages: Hindi (`hi`), Kannada (`kn`), Tamil (`ta`), Telugu (`te`).
Uses the lazy, thread-safe `@singleton_model` loader in `model_registry.py`.
Never logs or exposes Hugging Face tokens.
"""
from __future__ import annotations

from typing import Any

from app.ai_engine.model_registry import load_indic_transcribe

SUPPORTED_INDIC_LANGUAGES: frozenset[str] = frozenset({"hi", "kn", "ta", "te"})

_LANGUAGE_ALIASES: dict[str, str] = {
    "hi": "hi",
    "hindi": "hi",
    "hi-in": "hi",
    "hi_in": "hi",
    "kn": "kn",
    "kannada": "kn",
    "kn-in": "kn",
    "kn_in": "kn",
    "ta": "ta",
    "tamil": "ta",
    "ta-in": "ta",
    "ta_in": "ta",
    "te": "te",
    "telugu": "te",
    "te-in": "te",
    "te_in": "te",
}


class IndicTranscribeError(RuntimeError):
    """Raised when Indic-Transcribe cannot be used or fails during inference."""


def normalize_indic_language(language: str | None) -> str | None:
    """Map language code/name/locale to one of {hi, kn, ta, te}, or None."""
    if not language:
        return None
    key = language.strip().lower()
    return _LANGUAGE_ALIASES.get(key)


def _normalize_segments(raw_chunks: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_chunks, list):
        return []
    segments: list[dict[str, Any]] = []
    for chunk in raw_chunks:
        if not isinstance(chunk, dict):
            continue
        text = str(chunk.get("text") or "").strip()
        if not text:
            continue
        ts = chunk.get("timestamp")
        start, end = 0.0, 0.0
        if isinstance(ts, (tuple, list)) and len(ts) == 2:
            start = float(ts[0] or 0.0)
            end = float(ts[1] or start)
        elif "start" in chunk or "end" in chunk:
            start = float(chunk.get("start") or 0.0)
            end = float(chunk.get("end") or start)
        segments.append({"start": round(start, 2), "end": round(end, 2), "text": text})
    return segments


def transcribe_indic(file_path: str, language: str | None = None) -> dict[str, Any]:
    """
    Transcribe audio/video for a supported Indic language using the cached
    `bodhan-ai/indic-transcribe-core` singleton.

    Returns the standard platform transcription dict contract.
    """
    if not file_path:
        raise IndicTranscribeError("No media file path supplied for Indic-Transcribe.")

    lang_code = normalize_indic_language(language)
    if lang_code not in SUPPORTED_INDIC_LANGUAGES:
        raise IndicTranscribeError(
            f"Unsupported language '{language}' for Indic-Transcribe. "
            f"Supported: {sorted(SUPPORTED_INDIC_LANGUAGES)}."
        )

    try:
        pipe = load_indic_transcribe()
    except Exception as exc:
        raise IndicTranscribeError(f"Failed to load Indic-Transcribe model: {exc}") from exc

    try:
        result = pipe(file_path, return_timestamps=True)
    except Exception as exc:
        raise IndicTranscribeError(f"Indic-Transcribe inference failed: {exc}") from exc

    if not isinstance(result, dict):
        raise IndicTranscribeError("Indic-Transcribe returned an unexpected output format.")

    text = str(result.get("text") or "").strip()
    segments = _normalize_segments(result.get("chunks"))
    duration = max((float(s["end"]) for s in segments), default=0.0)

    return {
        "text": text,
        "language": lang_code,
        "language_probability": 1.0,
        "duration_seconds": round(duration, 2),
        "segments": segments,
        "tokens_used": len(text.split()),
        "engine": "indic-transcribe",
    }
