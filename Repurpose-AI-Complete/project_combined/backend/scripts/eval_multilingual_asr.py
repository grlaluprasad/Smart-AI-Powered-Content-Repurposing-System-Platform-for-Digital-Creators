"""
Reproducible Multilingual ASR Evaluation & Reporting CLI (Whisper Base vs Indic-Transcribe).

Supports:
  1. Auditing an IndicVoices-style manifest CSV (--manifest ... --audit-only)
  2. Scoring & comparing paired prediction CSVs (--whisper-csv ... --indic-csv ...)
  3. Generating all 7 required research outputs:
       - asr_per_sample_results.csv
       - asr_language_metrics.csv
       - asr_aggregate_metrics.json
       - asr_error_diagnostics.csv
       - asr_hardware_environment.json
       - asr_comparison_report.md
       - asr_methodology.md
     Plus matplotlib comparison charts (only when real results exist and matplotlib is available).

Never fabricates data or silently substitutes datasets.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.ai_engine.evaluation.asr_metrics import (
    EXPECTED_INDICVOICES_COUNTS,
    aggregate_metrics,
    audit_dataset_manifest,
    canonicalize_language,
    capture_hardware_environment,
    diagnose_sample,
    score_utterance,
)


def _read_csv(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def _write_csv(path: Path, rows: list[dict[str, Any]], fieldnames: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def _safe_float(val: Any) -> float | None:
    if val is None or str(val).strip() == "":
        return None
    try:
        return float(val)
    except ValueError:
        return None


def _evaluate_model_rows(
    model_name: str,
    rows: list[dict[str, str]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    per_sample: list[dict[str, Any]] = []
    diagnostics: list[dict[str, Any]] = []
    for row in rows:
        sid = row.get("sample_id", "").strip()
        lang = canonicalize_language(row.get("language", "")) or row.get("language", "").strip()
        ref = row.get("reference", "")
        hyp = row.get("prediction", "")
        failed = str(row.get("failed", "")).strip().lower() in ("1", "true", "yes")
        latency_s = _safe_float(row.get("latency_s"))
        audio_duration_s = _safe_float(row.get("audio_duration_s"))
        detected_lang = row.get("detected_language") or None
        is_silence = str(row.get("is_silence", "")).strip().lower() in ("1", "true", "yes")

        if failed:
            per_sample.append(
                {
                    "model": model_name,
                    "sample_id": sid,
                    "language": lang,
                    "failed": True,
                    "reference_raw": ref,
                    "hypothesis_raw": hyp,
                    "reference_norm": "",
                    "hypothesis_norm": "",
                    "wer": None,
                    "cer": None,
                    "latency_s": latency_s,
                    "audio_duration_s": audio_duration_s,
                    "word_edits": {"substitutions": 0, "deletions": 0, "insertions": 0, "ref_length": 0, "hyp_length": 0},
                    "char_edits": {"substitutions": 0, "deletions": 0, "insertions": 0, "ref_length": 0, "hyp_length": 0},
                }
            )
            continue

        scored = score_utterance(ref, hyp)
        diag = diagnose_sample(
            ref,
            hyp,
            lang,
            detected_language=detected_lang,
            audio_duration_s=audio_duration_s,
            is_silence=is_silence,
        )
        per_sample.append(
            {
                "model": model_name,
                "sample_id": sid,
                "language": lang,
                "failed": False,
                **scored,
                "latency_s": latency_s,
                "audio_duration_s": audio_duration_s,
            }
        )
        diagnostics.append(
            {
                "model": model_name,
                "sample_id": sid,
                "language": lang,
                **diag,
            }
        )
    return per_sample, diagnostics


def _try_generate_graphs(out_dir: Path, lang_rows: list[dict[str, Any]], agg: dict[str, Any]) -> list[str]:
    generated: list[str] = []
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except Exception:
        return generated

    models = sorted({r["model"] for r in lang_rows})
    langs = sorted({r["language"] for r in lang_rows})
    if not models or not langs:
        return generated

    # 1. Per-language WER & CER comparison
    for metric, title, fname in (
        ("micro_wer", "Per-Language Micro WER (Lower is Better)", "wer_by_language.png"),
        ("micro_cer", "Per-Language Micro CER (Lower is Better)", "cer_by_language.png"),
    ):
        fig, ax = plt.subplots(figsize=(7, 4))
        width = 0.35
        xs = list(range(len(langs)))
        for idx, model in enumerate(models):
            vals = []
            for lang in langs:
                match = next((r for r in lang_rows if r["model"] == model and r["language"] == lang), None)
                vals.append((match[metric] * 100.0) if match and match[metric] is not None else 0.0)
            offset = (idx - (len(models) - 1) / 2.0) * width
            ax.bar([x + offset for x in xs], vals, width, label=model)
        ax.set_xticks(xs)
        ax.set_xticklabels([l.upper() for l in langs])
        ax.set_ylabel("Error Rate (%)")
        ax.set_title(title)
        ax.legend()
        ax.grid(axis="y", alpha=0.3)
        fig.tight_layout()
        out_path = out_dir / fname
        fig.savefig(out_path, dpi=150)
        plt.close(fig)
        generated.append(fname)

    # 2. Latency & Throughput comparison
    perf_models = [m for m in models if agg.get(m, {}).get("performance", {}).get("mean_latency_s") is not None]
    if perf_models:
        fig, ax = plt.subplots(figsize=(6, 4))
        means = [agg[m]["performance"]["mean_latency_s"] for m in perf_models]
        ax.bar(perf_models, means)
        ax.set_ylabel("Mean Latency (s / sample)")
        ax.set_title("ASR Mean Inference Latency Comparison")
        ax.grid(axis="y", alpha=0.3)
        fig.tight_layout()
        out_path = out_dir / "latency_comparison.png"
        fig.savefig(out_path, dpi=150)
        plt.close(fig)
        generated.append("latency_comparison.png")

        if all(agg[m]["performance"].get("throughput_audio_x") is not None for m in perf_models):
            fig, ax = plt.subplots(figsize=(6, 4))
            vals = [agg[m]["performance"]["throughput_audio_x"] for m in perf_models]
            ax.bar(perf_models, vals)
            ax.set_ylabel("Audio Seconds / Inference Second (xRT)")
            ax.set_title("ASR Throughput Comparison")
            ax.grid(axis="y", alpha=0.3)
            fig.tight_layout()
            out_path = out_dir / "throughput_comparison.png"
            fig.savefig(out_path, dpi=150)
            plt.close(fig)
            generated.append("throughput_comparison.png")

    return generated


def write_methodology_md(out_dir: Path) -> None:
    content = """# Multilingual ASR Evaluation Methodology

## Scope & Target Dataset
- Target dataset: IndicVoices balanced evaluation set (`hi=20`, `kn=20`, `ta=20`, `te=18`, total `78` utterances).
- Models compared: `openai/whisper-base` vs. `bodhan-ai/indic-transcribe-core` on identical audio files and reference transcripts.
- Research configuration is kept strictly separate from production (`WHISPER_MODEL=small` or `large-v3`).

## Normalization Policy
1. Raw predictions and raw references are preserved verbatim alongside normalized text.
2. Unicode **NFC** normalization is applied first so Indic combining marks are canonicalized without stripping meaningful characters.
3. Common ASCII punctuation and Devanagari danda/double-danda (`।`, `॥`) are stripped.
4. Only Latin characters are lowercased; Indic scripts are caseless.
5. Consecutive whitespace is collapsed and trimmed.

## Metric Definitions
- **Corpus-level micro WER / CER:** computed from aggregate edit counts across all samples: `(sum(S) + sum(D) + sum(I)) / sum(N_ref)`.
- **Macro average WER / CER:** unweighted mean of per-sample WER/CER across successful utterances (reported separately from micro metrics).
- **Real-Time Factor (RTF):** `total_inference_seconds / total_audio_seconds`.
- **Throughput:** `total_audio_seconds / total_inference_seconds`.

## Script Validation & Error Diagnostics
- Expected scripts: Devanagari (`hi`), Kannada (`kn`), Tamil (`ta`), Telugu (`te`).
- Diagnostic indicators (empty output, n-gram repetition, unusually long output vs. duration, output on silence, language mismatch, script mismatch, truncation, omission, substitution, insertion) are **candidates requiring manual verification**, not confirmed hallucination rates.
"""
    (out_dir / "asr_methodology.md").write_text(content, encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Multilingual ASR evaluation & reporting tool")
    parser.add_argument("--manifest", type=Path, help="Path to indicvoices_balanced_sample.csv")
    parser.add_argument("--whisper-csv", type=Path, help="Paired predictions CSV for openai/whisper-base")
    parser.add_argument("--indic-csv", type=Path, help="Paired predictions CSV for bodhan-ai/indic-transcribe-core")
    parser.add_argument("--out-dir", type=Path, default=BACKEND_ROOT / "scripts" / "eval_out_asr")
    parser.add_argument("--audit-only", action="store_true", help="Only run manifest integrity audit")
    args = parser.parse_args()

    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    hw = capture_hardware_environment()
    (out_dir / "asr_hardware_environment.json").write_text(json.dumps(hw, indent=2), encoding="utf-8")
    write_methodology_md(out_dir)

    if args.manifest:
        if not args.manifest.is_file():
            print(f"ERROR: manifest not found: {args.manifest}", file=sys.stderr)
            return 2
        manifest_rows = _read_csv(args.manifest)
        audit = audit_dataset_manifest(manifest_rows, expected_counts=EXPECTED_INDICVOICES_COUNTS)
        (out_dir / "asr_dataset_audit.json").write_text(json.dumps(audit, indent=2), encoding="utf-8")
        print(json.dumps(audit, indent=2))
        if args.audit_only:
            return 0 if audit["is_valid"] else 1

    model_inputs: list[tuple[str, Path]] = []
    if args.whisper_csv:
        model_inputs.append(("openai/whisper-base", args.whisper_csv))
    if args.indic_csv:
        model_inputs.append(("bodhan-ai/indic-transcribe-core", args.indic_csv))

    if not model_inputs:
        print("No prediction CSVs supplied; wrote hardware environment and methodology only.")
        return 0

    all_samples: list[dict[str, Any]] = []
    all_diags: list[dict[str, Any]] = []
    lang_rows: list[dict[str, Any]] = []
    agg_out: dict[str, Any] = {}

    for model_name, csv_path in model_inputs:
        if not csv_path.is_file():
            print(f"ERROR: prediction CSV not found: {csv_path}", file=sys.stderr)
            return 2
        rows = _read_csv(csv_path)
        samples, diags = _evaluate_model_rows(model_name, rows)
        all_samples.extend(samples)
        all_diags.extend(diags)

        agg_out[model_name] = aggregate_metrics(samples)
        langs = sorted({s["language"] for s in samples})
        for lang in langs:
            subset = [s for s in samples if s["language"] == lang]
            m = aggregate_metrics(subset)
            lang_rows.append(
                {
                    "model": model_name,
                    "language": lang,
                    "n_total": m["n_total"],
                    "n_success": m["n_success"],
                    "n_failed": m["n_failed"],
                    "n_empty": m["n_empty"],
                    "micro_wer": m["micro_wer"],
                    "micro_cer": m["micro_cer"],
                    "macro_wer": m["macro_wer"],
                    "macro_cer": m["macro_cer"],
                    "ref_words": m["word_counts"]["ref_words"],
                    "word_errors": m["word_counts"]["total_errors"],
                    "ref_chars": m["char_counts"]["ref_chars"],
                    "char_errors": m["char_counts"]["total_errors"],
                    "mean_latency_s": m["performance"]["mean_latency_s"],
                    "median_latency_s": m["performance"]["median_latency_s"],
                    "real_time_factor": m["performance"]["real_time_factor"],
                }
            )

    flat_samples = [
        {
            "model": s["model"],
            "sample_id": s["sample_id"],
            "language": s["language"],
            "failed": s["failed"],
            "reference_raw": s["reference_raw"],
            "hypothesis_raw": s["hypothesis_raw"],
            "reference_norm": s["reference_norm"],
            "hypothesis_norm": s["hypothesis_norm"],
            "wer": round(s["wer"], 6) if s["wer"] not in (None, float("inf")) else s["wer"],
            "cer": round(s["cer"], 6) if s["cer"] not in (None, float("inf")) else s["cer"],
            "word_subs": s["word_edits"]["substitutions"],
            "word_dels": s["word_edits"]["deletions"],
            "word_ins": s["word_edits"]["insertions"],
            "ref_words": s["word_edits"]["ref_length"],
            "latency_s": s["latency_s"],
            "audio_duration_s": s["audio_duration_s"],
        }
        for s in all_samples
    ]
    _write_csv(
        out_dir / "asr_per_sample_results.csv",
        flat_samples,
        list(flat_samples[0].keys()) if flat_samples else ["model", "sample_id"],
    )
    _write_csv(
        out_dir / "asr_language_metrics.csv",
        lang_rows,
        list(lang_rows[0].keys()) if lang_rows else ["model", "language"],
    )
    _write_csv(
        out_dir / "asr_error_diagnostics.csv",
        all_diags,
        list(all_diags[0].keys()) if all_diags else ["model", "sample_id"],
    )
    (out_dir / "asr_aggregate_metrics.json").write_text(json.dumps(agg_out, indent=2), encoding="utf-8")

    graphs = _try_generate_graphs(out_dir, lang_rows, agg_out)
    lines = [
        "# Multilingual ASR Comparison Report",
        "",
        "## Corpus Aggregate Metrics",
        "",
        "| Model | N | Failed | Empty | Micro WER | Micro CER | Macro WER | Macro CER | RTF |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for model_name, m in agg_out.items():
        lines.append(
            f"| `{model_name}` | {m['n_total']} | {m['n_failed']} | {m['n_empty']} | "
            f"{m['micro_wer']} | {m['micro_cer']} | {m['macro_wer']} | {m['macro_cer']} | "
            f"{m['performance']['real_time_factor']} |"
        )
    if graphs:
        lines.extend(["", "## Generated Graphs", ""] + [f"- `{g}`" for g in graphs])
    (out_dir / "asr_comparison_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
