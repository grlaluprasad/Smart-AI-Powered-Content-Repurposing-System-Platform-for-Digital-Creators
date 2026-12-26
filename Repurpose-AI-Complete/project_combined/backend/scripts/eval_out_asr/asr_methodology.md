# Multilingual ASR Evaluation Methodology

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
