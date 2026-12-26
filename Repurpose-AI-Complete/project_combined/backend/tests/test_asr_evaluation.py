"""Unit tests for multilingual ASR evaluation, normalization, script validation, and diagnostics."""
import unicodedata
from pathlib import Path

import pytest

from app.ai_engine.evaluation.asr_metrics import (
    EXPECTED_INDICVOICES_COUNTS,
    aggregate_metrics,
    audit_dataset_manifest,
    canonicalize_language,
    compute_edit_counts,
    diagnose_sample,
    normalize_transcript,
    score_utterance,
    validate_script,
)


def test_unicode_nfc_normalization_preserves_indic_script():
    nfd_hindi = unicodedata.normalize("NFD", "नमस्ते दुनिया।")
    norm = normalize_transcript(nfd_hindi)
    assert norm == unicodedata.normalize("NFC", "नमस्ते दुनिया")
    assert unicodedata.is_normalized("NFC", norm)


def test_normalization_whitespace_and_punctuation():
    assert normalize_transcript("  Hello,   WORLD!!  ") == "hello world"
    assert normalize_transcript(None) == ""
    assert normalize_transcript("ಕನ್ನಡ,   ಭಾಷೆ.") == "ಕನ್ನಡ ಭಾಷೆ"


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("hi", "hi"),
        ("hi-IN", "hi"),
        ("Hindi", "hi"),
        ("kn", "kn"),
        ("kannada", "kn"),
        ("ta", "ta"),
        ("ta_IN", "ta"),
        ("te", "te"),
        ("Telugu", "te"),
        ("en", "en"),
        ("", None),
        ("xx-unknown", None),
    ],
)
def test_canonicalize_language(raw, expected):
    assert canonicalize_language(raw) == expected


@pytest.mark.parametrize(
    "lang,text,expected_mismatch",
    [
        ("hi", "नमस्ते भारत", False),
        ("kn", "ನಮಸ್ಕಾರ ಕರ್ನಾಟಕ", False),
        ("ta", "வணக்கம் தமிழ்நாடு", False),
        ("te", "నమస్కారం తెలుగు", False),
        ("hi", "hello world this is english", True),
        ("kn", "नमस्ते भारत", True),  # Devanagari output for Kannada
    ],
)
def test_validate_script(lang, text, expected_mismatch):
    res = validate_script(text, lang)
    assert res["script_mismatch"] is expected_mismatch


def test_exact_edit_counts_and_corpus_micro_vs_macro_wer():
    # Utterance 1: 1 word, 1 error -> WER = 1.0
    s1 = score_utterance("a", "b")
    # Utterance 2: 9 words, 0 errors -> WER = 0.0
    s2 = score_utterance("w1 w2 w3 w4 w5 w6 w7 w8 w9", "w1 w2 w3 w4 w5 w6 w7 w8 w9")

    agg = aggregate_metrics([s1, s2])
    # Micro WER = (1 + 0) / (1 + 9) = 0.10
    assert agg["micro_wer"] == pytest.approx(0.10)
    # Macro WER = (1.0 + 0.0) / 2 = 0.50
    assert agg["macro_wer"] == pytest.approx(0.50)
    assert agg["word_counts"]["substitutions"] == 1
    assert agg["word_counts"]["ref_words"] == 10


def test_compute_edit_counts_insertions_and_deletions():
    ec = compute_edit_counts(["one", "two", "three"], ["one", "extra", "three", "four"])
    assert ec.substitutions == 1
    assert ec.insertions == 1
    assert ec.deletions == 0
    assert ec.error_rate == pytest.approx(2 / 3)


def test_diagnose_sample_flags_candidates():
    diag = diagnose_sample(
        "नमस्ते दुनिया",
        "नमस्ते नमस्ते नमस्ते दुनिया दुनिया दुनिया",
        "hi",
        detected_language="en",
        audio_duration_s=1.0,
        is_silence=False,
    )
    assert diag["has_repetition"] is True
    assert diag["language_mismatch"] is True
    assert diag["unusually_long_vs_duration"] is True
    assert diag["candidate_hallucination"] is True
    assert diag["manual_verification_required"] is True

    silence_diag = diagnose_sample("", "some hallucinated text", "en", is_silence=True)
    assert silence_diag["output_on_silence"] is True
    assert silence_diag["candidate_hallucination"] is True

    empty_diag = diagnose_sample("నమస్కారం", "", "te")
    assert empty_diag["is_empty"] is True
    assert empty_diag["has_omission"] is True


def test_audit_dataset_manifest_detects_duplicates_and_missing_audio(tmp_path: Path):
    wav = tmp_path / "a.wav"
    wav.write_bytes(b"RIFF")

    rows = [
        {"sample_id": "s1", "language": "hi", "reference": "नमस्ते", "audio_path": str(wav)},
        {"sample_id": "s1", "language": "hi", "reference": "नमस्ते", "audio_path": str(tmp_path / "missing.wav")},
        {"sample_id": "s2", "language": "xx", "reference": "", "audio_path": ""},
    ]
    audit = audit_dataset_manifest(rows, expected_counts={"hi": 2})
    assert audit["is_valid"] is False
    assert audit["duplicate_sample_ids"] == ["s1"]
    assert "s1" in audit["missing_audio_ids"]
    assert "s2" in audit["missing_audio_ids"]
    assert "s2" in audit["missing_reference_ids"]
    assert "s2" in audit["invalid_language_ids"]


def test_expected_indicvoices_counts_sum_to_78():
    assert EXPECTED_INDICVOICES_COUNTS == {"hi": 20, "kn": 20, "ta": 20, "te": 18}
    assert sum(EXPECTED_INDICVOICES_COUNTS.values()) == 78
