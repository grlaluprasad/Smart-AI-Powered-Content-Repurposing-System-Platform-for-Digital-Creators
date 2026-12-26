"""
Multilingual ASR evaluation, normalization, script validation, and error diagnostics.

Research-only module (kept separate from production inference pipelines).
Pure-Python with zero torch/transformers/model-download requirements so it
can run in lightweight CI and unit tests.
"""
from __future__ import annotations

import platform
import re
import sys
import unicodedata
from collections import Counter
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Iterable, Mapping

# Expected balanced IndicVoices evaluation composition (per paper/review spec).
EXPECTED_INDICVOICES_COUNTS: dict[str, int] = {
    "hi": 20,
    "kn": 20,
    "ta": 20,
    "te": 18,
}

LANGUAGE_ALIASES: dict[str, str] = {
    "hi": "hi",
    "hin": "hi",
    "hindi": "hi",
    "kn": "kn",
    "kan": "kn",
    "kannada": "kn",
    "ta": "ta",
    "tam": "ta",
    "tamil": "ta",
    "te": "te",
    "tel": "te",
    "telugu": "te",
    "en": "en",
    "eng": "en",
    "english": "en",
}

# Unicode script block ranges for expected native-script validation.
SCRIPT_RANGES: dict[str, tuple[str, list[tuple[int, int]]]] = {
    "hi": ("Devanagari", [(0x0900, 0x097F)]),
    "kn": ("Kannada", [(0x0C80, 0x0CFF)]),
    "ta": ("Tamil", [(0x0B80, 0x0BFF)]),
    "te": ("Telugu", [(0x0C00, 0x0C7F)]),
    "en": ("Latin", [(0x0041, 0x005A), (0x0061, 0x007A)]),
}

# Documented punctuation stripped during evaluation normalization (NFC first).
# Zero-width joiners/non-joiners used in Indic conjuncts are NOT stripped blindly;
# only ASCII/common sentence punctuation and Devanagari danda/double-danda are removed.
_PUNCT_RE = re.compile(
    r"[.,!?;:\"'()\[\]{}<>/\\|`~@#$%^&*_+=—–\-…।॥]+"
)
_WHITESPACE_RE = re.compile(r"\s+")


def canonicalize_language(label: str | None) -> str | None:
    """Map language codes/names/locales (e.g. 'hi-IN', 'Kannada') to ISO 639-1."""
    if not label:
        return None
    cleaned = label.strip().lower().replace("_", "-")
    if not cleaned:
        return None
    if cleaned in LANGUAGE_ALIASES:
        return LANGUAGE_ALIASES[cleaned]
    primary = cleaned.split("-", 1)[0]
    return LANGUAGE_ALIASES.get(primary)


def normalize_transcript(
    text: str | None,
    *,
    strip_punctuation: bool = True,
    lowercase_latin: bool = True,
) -> str:
    """
    Consistent Unicode NFC normalization for multilingual ASR evaluation.

    Policy:
      1. Convert None to "".
      2. Apply Unicode NFC normalization (preserves canonical Indic combining marks).
      3. Optionally remove documented punctuation symbols (including । and ॥).
      4. Optionally lowercase Latin characters only (Indic scripts are caseless).
      5. Collapse repeated whitespace and trim.
    """
    if not text:
        return ""
    norm = unicodedata.normalize("NFC", str(text))
    if strip_punctuation:
        norm = _PUNCT_RE.sub(" ", norm)
    if lowercase_latin:
        norm = norm.lower()
    norm = _WHITESPACE_RE.sub(" ", norm).strip()
    return norm


def _char_script_name(ch: str) -> str | None:
    cp = ord(ch)
    for lang, (script_name, ranges) in SCRIPT_RANGES.items():
        if any(lo <= cp <= hi for lo, hi in ranges):
            return script_name
    return None


def validate_script(
    text: str | None,
    expected_language: str | None,
    *,
    min_expected_ratio: float = 0.70,
) -> dict[str, Any]:
    """
    Check whether alphabetic/script characters in `text` match the expected script.

    Returns counts and a `script_mismatch` flag (never alters the prediction).
    """
    lang = canonicalize_language(expected_language)
    expected_script = SCRIPT_RANGES[lang][0] if lang in SCRIPT_RANGES else None
    norm = normalize_transcript(text, strip_punctuation=True, lowercase_latin=False)

    script_counts: Counter[str] = Counter()
    total_letter_chars = 0
    for ch in norm:
        if ch.isspace() or ch.isdigit():
            continue
        cat = unicodedata.category(ch)
        if not (cat.startswith("L") or cat.startswith("M")):
            continue
        total_letter_chars += 1
        sname = _char_script_name(ch)
        if sname:
            script_counts[sname] += 1
        else:
            script_counts["Other"] += 1

    if total_letter_chars == 0:
        return {
            "expected_language": lang,
            "expected_script": expected_script,
            "dominant_script": None,
            "expected_script_ratio": 0.0,
            "script_counts": {},
            "script_mismatch": False,
            "is_empty_text": True,
        }

    dominant_script, _ = script_counts.most_common(1)[0]
    expected_count = script_counts.get(expected_script, 0) if expected_script else 0
    ratio = expected_count / total_letter_chars if expected_script else 0.0
    mismatch = bool(expected_script) and ratio < min_expected_ratio

    return {
        "expected_language": lang,
        "expected_script": expected_script,
        "dominant_script": dominant_script,
        "expected_script_ratio": round(ratio, 4),
        "script_counts": dict(script_counts),
        "script_mismatch": mismatch,
        "is_empty_text": False,
    }


@dataclass(frozen=True)
class EditCounts:
    substitutions: int
    deletions: int
    insertions: int
    ref_length: int
    hyp_length: int

    @property
    def total_errors(self) -> int:
        return self.substitutions + self.deletions + self.insertions

    @property
    def error_rate(self) -> float | None:
        if self.ref_length == 0:
            return None if self.hyp_length == 0 else float("inf")
        return self.total_errors / self.ref_length


def compute_edit_counts(reference: list[str], hypothesis: list[str]) -> EditCounts:
    """
    Exact Levenshtein alignment returning (substitutions, deletions, insertions).
    """
    n = len(reference)
    m = len(hypothesis)

    # dp[i][j] = (cost, subs, dels, ins)
    dp: list[list[tuple[int, int, int, int]]] = [
        [(0, 0, 0, 0)] * (m + 1) for _ in range(n + 1)
    ]
    for i in range(1, n + 1):
        dp[i][0] = (i, 0, i, 0)
    for j in range(1, m + 1):
        dp[0][j] = (j, 0, 0, j)

    for i in range(1, n + 1):
        r = reference[i - 1]
        for j in range(1, m + 1):
            h = hypothesis[j - 1]
            if r == h:
                dp[i][j] = dp[i - 1][j - 1]
            else:
                sub_c, sub_s, sub_d, sub_i = dp[i - 1][j - 1]
                del_c, del_s, del_d, del_i = dp[i - 1][j]
                ins_c, ins_s, ins_d, ins_i = dp[i][j - 1]

                cand_sub = (sub_c + 1, sub_s + 1, sub_d, sub_i)
                cand_del = (del_c + 1, del_s, del_d + 1, del_i)
                cand_ins = (ins_c + 1, ins_s, ins_d, ins_i + 1)
                dp[i][j] = min(cand_sub, cand_del, cand_ins, key=lambda x: x[0])

    _, subs, dels, ins = dp[n][m]
    return EditCounts(
        substitutions=subs,
        deletions=dels,
        insertions=ins,
        ref_length=n,
        hyp_length=m,
    )


def score_utterance(reference_raw: str | None, hypothesis_raw: str | None) -> dict[str, Any]:
    """Compute normalized WER/CER edit counts while keeping raw text untouched."""
    ref_norm = normalize_transcript(reference_raw)
    hyp_norm = normalize_transcript(hypothesis_raw)

    ref_words = ref_norm.split() if ref_norm else []
    hyp_words = hyp_norm.split() if hyp_norm else []
    word_edits = compute_edit_counts(ref_words, hyp_words)

    ref_chars = list(ref_norm.replace(" ", ""))
    hyp_chars = list(hyp_norm.replace(" ", ""))
    char_edits = compute_edit_counts(ref_chars, hyp_chars)

    return {
        "reference_raw": reference_raw or "",
        "hypothesis_raw": hypothesis_raw or "",
        "reference_norm": ref_norm,
        "hypothesis_norm": hyp_norm,
        "word_edits": asdict(word_edits),
        "char_edits": asdict(char_edits),
        "wer": word_edits.error_rate,
        "cer": char_edits.error_rate,
    }


def _find_ngram_repetition(words: list[str], max_n: int = 4, min_repeats: int = 3) -> list[str]:
    """Detect repeated words or short phrases (>= min_repeats consecutive occurrences)."""
    flagged: list[str] = []
    if not words:
        return flagged
    for n in range(1, min(max_n, len(words)) + 1):
        i = 0
        while i + n * min_repeats <= len(words):
            gram = tuple(words[i : i + n])
            count = 1
            while i + (count + 1) * n <= len(words) and tuple(
                words[i + count * n : i + (count + 1) * n]
            ) == gram:
                count += 1
            if count >= min_repeats:
                flagged.append(f"{' '.join(gram)} (x{count})")
                i += count * n
            else:
                i += 1
    return flagged


def diagnose_sample(
    reference_raw: str | None,
    hypothesis_raw: str | None,
    expected_language: str | None,
    *,
    detected_language: str | None = None,
    audio_duration_s: float | None = None,
    is_silence: bool = False,
    max_words_per_sec: float = 5.0,
    length_ratio_high: float = 1.6,
    length_ratio_low: float = 0.4,
) -> dict[str, Any]:
    """
    Sample-level error & candidate-hallucination diagnostics.

    IMPORTANT: Flags are diagnostic candidates requiring manual verification,
    NOT confirmed hallucination rates.
    """
    scored = score_utterance(reference_raw, hypothesis_raw)
    script_info = validate_script(hypothesis_raw, expected_language)

    ref_words = scored["reference_norm"].split() if scored["reference_norm"] else []
    hyp_words = scored["hypothesis_norm"].split() if scored["hypothesis_norm"] else []
    we = scored["word_edits"]

    expected_lang_canon = canonicalize_language(expected_language)
    detected_lang_canon = canonicalize_language(detected_language) if detected_language else None

    is_empty = len(hyp_words) == 0
    repetitions = _find_ngram_repetition(hyp_words)
    has_repetition = len(repetitions) > 0

    words_per_sec = (
        round(len(hyp_words) / audio_duration_s, 3)
        if audio_duration_s and audio_duration_s > 0
        else None
    )
    unusually_long_vs_duration = bool(
        words_per_sec is not None and words_per_sec > max_words_per_sec
    )
    length_ratio = (
        round(len(hyp_words) / len(ref_words), 3) if len(ref_words) > 0 else None
    )
    possible_unsupported_content = bool(
        (length_ratio is not None and length_ratio > length_ratio_high)
        or we["insertions"] >= max(3, int(0.5 * max(1, len(ref_words))))
    )
    possible_truncation = bool(
        not is_empty and length_ratio is not None and length_ratio < length_ratio_low
    )
    output_on_silence = bool(is_silence and not is_empty)
    language_mismatch = bool(
        expected_lang_canon
        and detected_lang_canon
        and expected_lang_canon != detected_lang_canon
    )
    script_mismatch = bool(script_info["script_mismatch"])

    candidate_hallucination = any(
        [
            has_repetition,
            unusually_long_vs_duration,
            output_on_silence,
            possible_unsupported_content,
            script_mismatch,
        ]
    )

    return {
        "is_empty": is_empty,
        "has_repetition": has_repetition,
        "repeated_ngrams": repetitions,
        "words_per_sec": words_per_sec,
        "unusually_long_vs_duration": unusually_long_vs_duration,
        "output_on_silence": output_on_silence,
        "language_mismatch": language_mismatch,
        "script_mismatch": script_mismatch,
        "expected_script": script_info["expected_script"],
        "dominant_script": script_info["dominant_script"],
        "expected_script_ratio": script_info["expected_script_ratio"],
        "length_ratio": length_ratio,
        "possible_unsupported_content": possible_unsupported_content,
        "possible_truncation": possible_truncation,
        "has_omission": we["deletions"] > 0,
        "has_substitution": we["substitutions"] > 0,
        "has_insertion": we["insertions"] > 0,
        "substitutions": we["substitutions"],
        "deletions": we["deletions"],
        "insertions": we["insertions"],
        "candidate_hallucination": candidate_hallucination,
        "manual_verification_required": candidate_hallucination,
    }


def aggregate_metrics(records: Iterable[Mapping[str, Any]]) -> dict[str, Any]:
    """
    Compute BOTH corpus-level micro WER/CER (aggregate edit counts / aggregate ref length)
    and macro averages (mean of per-sample WER/CER), clearly separated.
    """
    total_w_err = total_w_ref = 0
    total_w_sub = total_w_del = total_w_ins = 0
    total_c_err = total_c_ref = 0
    total_c_sub = total_c_del = total_c_ins = 0
    sample_wers: list[float] = []
    sample_cers: list[float] = []
    latencies: list[float] = []
    total_audio_s = 0.0
    total_infer_s = 0.0
    n_total = n_success = n_failed = n_empty = 0

    for rec in records:
        n_total += 1
        if rec.get("failed"):
            n_failed += 1
            continue
        n_success += 1
        we = rec["word_edits"]
        ce = rec["char_edits"]

        total_w_sub += we["substitutions"]
        total_w_del += we["deletions"]
        total_w_ins += we["insertions"]
        total_w_err += we["substitutions"] + we["deletions"] + we["insertions"]
        total_w_ref += we["ref_length"]

        total_c_sub += ce["substitutions"]
        total_c_del += ce["deletions"]
        total_c_ins += ce["insertions"]
        total_c_err += ce["substitutions"] + ce["deletions"] + ce["insertions"]
        total_c_ref += ce["ref_length"]

        if we["hyp_length"] == 0:
            n_empty += 1
        if rec.get("wer") is not None and rec["wer"] != float("inf"):
            sample_wers.append(float(rec["wer"]))
        if rec.get("cer") is not None and rec["cer"] != float("inf"):
            sample_cers.append(float(rec["cer"]))

        lat = rec.get("latency_s")
        if lat is not None:
            latencies.append(float(lat))
            total_infer_s += float(lat)
        dur = rec.get("audio_duration_s")
        if dur is not None:
            total_audio_s += float(dur)

    micro_wer = (total_w_err / total_w_ref) if total_w_ref > 0 else None
    micro_cer = (total_c_err / total_c_ref) if total_c_ref > 0 else None
    macro_wer = (sum(sample_wers) / len(sample_wers)) if sample_wers else None
    macro_cer = (sum(sample_cers) / len(sample_cers)) if sample_cers else None

    lat_sorted = sorted(latencies)
    mean_lat = (sum(lat_sorted) / len(lat_sorted)) if lat_sorted else None
    if lat_sorted:
        mid = len(lat_sorted) // 2
        median_lat = (
            lat_sorted[mid]
            if len(lat_sorted) % 2 == 1
            else (lat_sorted[mid - 1] + lat_sorted[mid]) / 2.0
        )
    else:
        median_lat = None

    rtf = (total_infer_s / total_audio_s) if total_audio_s > 0 else None
    throughput = (total_audio_s / total_infer_s) if total_infer_s > 0 else None

    return {
        "n_total": n_total,
        "n_success": n_success,
        "n_failed": n_failed,
        "n_empty": n_empty,
        "micro_wer": round(micro_wer, 6) if micro_wer is not None else None,
        "micro_cer": round(micro_cer, 6) if micro_cer is not None else None,
        "macro_wer": round(macro_wer, 6) if macro_wer is not None else None,
        "macro_cer": round(macro_cer, 6) if macro_cer is not None else None,
        "word_counts": {
            "substitutions": total_w_sub,
            "deletions": total_w_del,
            "insertions": total_w_ins,
            "total_errors": total_w_err,
            "ref_words": total_w_ref,
        },
        "char_counts": {
            "substitutions": total_c_sub,
            "deletions": total_c_del,
            "insertions": total_c_ins,
            "total_errors": total_c_err,
            "ref_chars": total_c_ref,
        },
        "performance": {
            "mean_latency_s": round(mean_lat, 4) if mean_lat is not None else None,
            "median_latency_s": round(median_lat, 4) if median_lat is not None else None,
            "total_inference_s": round(total_infer_s, 4),
            "total_audio_s": round(total_audio_s, 4),
            "real_time_factor": round(rtf, 4) if rtf is not None else None,
            "throughput_audio_x": round(throughput, 4) if throughput is not None else None,
        },
    }


def audit_dataset_manifest(
    rows: list[Mapping[str, Any]],
    *,
    expected_counts: Mapping[str, int] | None = None,
    id_field: str = "sample_id",
    audio_field: str = "audio_path",
    ref_field: str = "reference",
    lang_field: str = "language",
    check_files_exist: bool = True,
) -> dict[str, Any]:
    """Audit a multilingual ASR manifest for duplicates, missing audio, bad labels, and counts."""
    expected = dict(expected_counts) if expected_counts is not None else dict(EXPECTED_INDICVOICES_COUNTS)
    seen_ids: Counter[str] = Counter()
    lang_counts: Counter[str] = Counter()
    missing_audio: list[str] = []
    missing_ref: list[str] = []
    invalid_lang: list[str] = []
    script_mismatches: list[str] = []

    for idx, row in enumerate(rows):
        sid = str(row.get(id_field, "")).strip() or f"<row_{idx}>"
        seen_ids[sid] += 1

        lang = canonicalize_language(str(row.get(lang_field, "")))
        if not lang:
            invalid_lang.append(sid)
        else:
            lang_counts[lang] += 1

        ref = str(row.get(ref_field, "")).strip()
        if not ref:
            missing_ref.append(sid)
        elif lang:
            sval = validate_script(ref, lang)
            if sval["script_mismatch"]:
                script_mismatches.append(sid)

        audio_path = str(row.get(audio_field, "")).strip()
        if not audio_path:
            missing_audio.append(sid)
        elif check_files_exist and not Path(audio_path).is_file():
            missing_audio.append(sid)

    duplicates = sorted(sid for sid, cnt in seen_ids.items() if cnt > 1)
    expected_total = sum(expected.values())
    counts_match = dict(lang_counts) == expected and len(rows) == expected_total

    return {
        "total_rows": len(rows),
        "expected_total": expected_total,
        "expected_counts": expected,
        "actual_counts": dict(sorted(lang_counts.items())),
        "counts_match_expected": counts_match,
        "duplicate_sample_ids": duplicates,
        "missing_audio_ids": missing_audio,
        "missing_reference_ids": missing_ref,
        "invalid_language_ids": invalid_lang,
        "reference_script_mismatch_ids": script_mismatches,
        "is_valid": (
            counts_match
            and not duplicates
            and not missing_audio
            and not missing_ref
            and not invalid_lang
        ),
    }


def capture_hardware_environment() -> dict[str, Any]:
    """Capture non-sensitive hardware and software version metadata."""
    info: dict[str, Any] = {
        "python_version": sys.version.split()[0],
        "platform": platform.platform(),
        "machine": platform.machine(),
        "processor": platform.processor(),
        "cuda_available": False,
        "cuda_version": None,
        "gpu_name": None,
        "gpu_memory_mb": None,
        "packages": {},
    }
    for pkg in ("torch", "transformers", "faster_whisper", "accelerate", "torchaudio", "jiwer"):
        try:
            mod = __import__(pkg)
            info["packages"][pkg] = getattr(mod, "__version__", "installed")
        except Exception:
            info["packages"][pkg] = None

    try:
        import torch

        info["cuda_available"] = bool(torch.cuda.is_available())
        if torch.cuda.is_available():
            info["cuda_version"] = torch.version.cuda
            info["gpu_name"] = torch.cuda.get_device_name(0)
            props = torch.cuda.get_device_properties(0)
            info["gpu_memory_mb"] = round(props.total_memory / (1024 * 1024), 1)
    except Exception:
        pass

    return info
