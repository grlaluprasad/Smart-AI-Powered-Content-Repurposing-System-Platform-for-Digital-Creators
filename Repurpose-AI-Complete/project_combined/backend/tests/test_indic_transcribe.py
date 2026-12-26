"""
Unit tests for optional Indic-Transcribe ASR integration.

Uses mocks exclusively — NEVER downloads the 9.78 GB model weights.
"""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from app.ai_engine.cache import singleton_model
from app.ai_engine.pipelines import speech_to_text
from app.ai_engine.pipelines.indic_transcribe import (
    IndicTranscribeError,
    normalize_indic_language,
    transcribe_indic,
)
from app.core.config import settings
from app.services.ai_provider import OllamaAIProvider
from app.services.asr_dispatcher import _sanitize_error, dispatch_transcription


def _whisper_stub(text="whisper text", lang="en"):
    def _fn(file_path: str, language: str | None):
        return {
            "text": text,
            "language": lang,
            "language_probability": 0.99,
            "duration_seconds": 4.2,
            "segments": [{"start": 0.0, "end": 4.2, "text": text}],
            "tokens_used": len(text.split()),
        }
    return _fn


# 1. Language mappings
@pytest.mark.parametrize(
    "raw,expected",
    [
        ("hi", "hi"),
        ("Hindi", "hi"),
        ("hi-IN", "hi"),
        ("hi_in", "hi"),
        ("kn", "kn"),
        ("kannada", "kn"),
        ("kn-IN", "kn"),
        ("ta", "ta"),
        ("TAMIL", "ta"),
        ("ta_in", "ta"),
        ("te", "te"),
        ("Telugu", "te"),
        ("te-IN", "te"),
        ("en", None),
        ("fr", None),
        (None, None),
        ("", None),
    ],
)
def test_language_normalization(raw, expected):
    assert normalize_indic_language(raw) == expected


# 2. Existing Whisper behavior preserved when ASR_ENGINE=whisper
def test_whisper_default_skips_indic(monkeypatch):
    monkeypatch.setattr(settings, "ASR_ENGINE", "whisper")
    monkeypatch.setattr(settings, "INDIC_TRANSCRIBE_ENABLED", True)

    indic_mock = MagicMock()
    with patch("app.ai_engine.pipelines.indic_transcribe.transcribe_indic", indic_mock):
        out = dispatch_transcription("sample.wav", "hi", _whisper_stub("from whisper", "hi"))

    assert out["text"] == "from whisper"
    indic_mock.assert_not_called()


# 3. Disabled flag keeps Whisper active even if ASR_ENGINE=indic
def test_disabled_flag_skips_indic(monkeypatch):
    monkeypatch.setattr(settings, "ASR_ENGINE", "indic")
    monkeypatch.setattr(settings, "INDIC_TRANSCRIBE_ENABLED", False)

    indic_mock = MagicMock()
    with patch("app.ai_engine.pipelines.indic_transcribe.transcribe_indic", indic_mock):
        out = dispatch_transcription("sample.wav", "kn", _whisper_stub("from whisper", "kn"))

    assert out["text"] == "from whisper"
    indic_mock.assert_not_called()


# 4. Unsupported language falls back to Whisper
def test_unsupported_language_falls_back_to_whisper(monkeypatch):
    monkeypatch.setattr(settings, "ASR_ENGINE", "auto")
    monkeypatch.setattr(settings, "INDIC_TRANSCRIBE_ENABLED", True)

    indic_mock = MagicMock()
    with patch("app.ai_engine.pipelines.indic_transcribe.transcribe_indic", indic_mock):
        out = dispatch_transcription("sample.wav", "en", _whisper_stub("english whisper", "en"))

    assert out["text"] == "english whisper"
    indic_mock.assert_not_called()


# 5. Model loading failure falls back to Whisper safely
def test_indic_load_failure_falls_back_to_whisper(monkeypatch):
    monkeypatch.setattr(settings, "ASR_ENGINE", "indic")
    monkeypatch.setattr(settings, "INDIC_TRANSCRIBE_ENABLED", True)

    with patch(
        "app.ai_engine.pipelines.indic_transcribe.load_indic_transcribe",
        side_effect=RuntimeError("Download failed with token hf_SecretToken1234567890"),
    ):
        out = dispatch_transcription("sample.wav", "ta", _whisper_stub("fallback whisper", "ta"))

    assert out["text"] == "fallback whisper"
    assert "hf_SecretToken1234567890" not in _sanitize_error("Download failed with token hf_SecretToken1234567890")
    assert "hf_[REDACTED]" in _sanitize_error("Download failed with token hf_SecretToken1234567890")


# 6. Inference failure falls back to Whisper
def test_indic_inference_failure_falls_back_to_whisper(monkeypatch):
    monkeypatch.setattr(settings, "ASR_ENGINE", "auto")
    monkeypatch.setattr(settings, "INDIC_TRANSCRIBE_ENABLED", True)

    bad_pipe = MagicMock(side_effect=RuntimeError("CUDA out of memory"))
    with patch("app.ai_engine.pipelines.indic_transcribe.load_indic_transcribe", return_value=bad_pipe):
        out = dispatch_transcription("sample.wav", "te", _whisper_stub("whisper recovery", "te"))

    assert out["text"] == "whisper recovery"
    assert bad_pipe.called


# 7. Successful Indic transcription returns compatible API response dict
@pytest.mark.parametrize("lang,sample", [("hi", "नमस्ते दुनिया"), ("kn", "ನಮಸ್ಕಾರ"), ("ta", "வணக்கம்"), ("te", "నమస్కారం")])
def test_indic_success_response_compatibility(monkeypatch, lang, sample):
    monkeypatch.setattr(settings, "ASR_ENGINE", "indic")
    monkeypatch.setattr(settings, "INDIC_TRANSCRIBE_ENABLED", True)

    fake_pipe = MagicMock(
        return_value={
            "text": sample,
            "chunks": [{"timestamp": (0.0, 2.5), "text": sample}],
        }
    )
    with patch("app.ai_engine.pipelines.indic_transcribe.load_indic_transcribe", return_value=fake_pipe):
        out = transcribe_indic("audio.wav", lang)

    assert out["text"] == sample
    assert out["language"] == lang
    assert out["duration_seconds"] == 2.5
    assert out["segments"] == [{"start": 0.0, "end": 2.5, "text": sample}]
    assert out["tokens_used"] == len(sample.split())
    assert out["engine"] == "indic-transcribe"


# 8. Singleton caching loads model only once
def test_singleton_model_caches_instance():
    calls = {"count": 0}

    @singleton_model
    def _loader():
        calls["count"] += 1
        return {"loaded": True}

    assert _loader.is_loaded() is False
    a = _loader()
    b = _loader()
    assert a is b
    assert calls["count"] == 1
    assert _loader.is_loaded() is True


# 9. Shared dispatcher wired into BOTH OllamaAIProvider and ai_engine speech_to_text
def test_both_providers_use_shared_dispatcher(monkeypatch):
    monkeypatch.setattr(settings, "ASR_ENGINE", "indic")
    monkeypatch.setattr(settings, "INDIC_TRANSCRIBE_ENABLED", True)

    indic_result = {
        "text": "ನಮಸ್ಕಾರ ಕರ್ನಾಟಕ",
        "language": "kn",
        "language_probability": 1.0,
        "duration_seconds": 3.0,
        "segments": [{"start": 0.0, "end": 3.0, "text": "ನಮಸ್ಕಾರ ಕರ್ನಾಟಕ"}],
        "tokens_used": 2,
        "engine": "indic-transcribe",
    }
    with patch("app.ai_engine.pipelines.indic_transcribe.transcribe_indic", return_value=indic_result) as mock_indic:
        ollama_out = OllamaAIProvider().transcribe("clip.wav", "kn")
        hf_out = speech_to_text.transcribe("clip.wav", "kn")

    assert ollama_out["text"] == "ನಮಸ್ಕಾರ ಕರ್ನಾಟಕ"
    assert hf_out["text"] == "ನಮಸ್ಕಾರ ಕರ್ನಾಟಕ"
    assert mock_indic.call_count == 2


# 10. Invalid language raises IndicTranscribeError directly
def test_transcribe_indic_rejects_unsupported_language():
    with pytest.raises(IndicTranscribeError):
        transcribe_indic("clip.wav", "en")
