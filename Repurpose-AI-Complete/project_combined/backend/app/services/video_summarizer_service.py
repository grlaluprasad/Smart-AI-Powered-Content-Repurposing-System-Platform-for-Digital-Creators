"""
AI Video Summarization Engine:
- Reuses VideoHighlightService's local Faster-Whisper transcription & audio extraction
  pipeline so identical media files are never transcribed twice (persistent SHA-256
  transcript caching in SQLite).
- Supports configured external LLM providers (OpenAI Chat, free local Ollama,
  Hugging Face Inference API, or custom OpenAI-compatible endpoints).
- Provides a genuine, non-mock Local Transcript-Grounded NLP Engine (TF-IDF +
  TextRank graph centrality + MMR + topic-shift chaptering) when no external
  LLM is funded/configured in 'auto' or 'local_nlp' mode, while surfacing clear
  provider setup instructions (and failing with 'setup_required' in strict
  'external_only' mode).
- Generates clean UTF-8 TXT and formatted binary PDF exports (via fpdf2).
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import math
import os
import re
import shutil
import socket
import subprocess
import time
import uuid
import weakref
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, urlparse

import httpx
import imageio_ffmpeg
import numpy as np

from app.core.config import settings
from app.core.exceptions import ExternalServiceException, ValidationException
from app.core.logging import get_logger
from app.services.video_editor_service import VideoEditorService
from app.services.video_highlight_service import (
    VideoHighlightService,
    get_system_memory_info,
    release_whisper_models_if_low_ram,
)

logger = get_logger(__name__)

# Cache runtime OpenAI billing/auth & local Ollama probe briefly so status checks never stall
_OPENAI_RUNTIME_STATUS: Dict[str, Any] = {"error": None, "checked_at": 0.0}
_OLLAMA_PROBE_CACHE: Dict[str, Any] = {
    "checked_at": 0.0,
    "info": None,
}
_SUMMARY_PROMPT_VERSION = "v3_ollama_fast_chunked"
_OLLAMA_ASYNC_LOCKS: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock]" = weakref.WeakKeyDictionary()


def get_ollama_async_lock() -> asyncio.Lock:
    """
    Returns an asyncio.Lock scoped to the active running event loop so all Ollama
    requests (Summarizer chunks, Final Reduce, Copilot) serialize cleanly on
    RAM/CPU-constrained machines running OLLAMA_NUM_PARALLEL=1.
    """
    loop = asyncio.get_running_loop()
    lock = _OLLAMA_ASYNC_LOCKS.get(loop)
    if lock is None:
        lock = asyncio.Lock()
        _OLLAMA_ASYNC_LOCKS[loop] = lock
    return lock


def get_effective_ollama_num_ctx() -> int:
    """
    Computes a consistent, RAM-safe Ollama context window across all backend callers
    (Summarizer & Copilot) so Ollama never unloads/reloads qwen2.5:3b mid-session.
    On <=9.5 GB hosts, automatically caps default KV allocation at 3072 tokens
    unless OLLAMA_FORCE_NUM_CTX=1 is set.
    """
    configured = int(getattr(settings, "OLLAMA_NUM_CTX", 3072) or 3072)
    configured = max(1024, min(8192, configured))
    force_ctx = str(os.environ.get("OLLAMA_FORCE_NUM_CTX", "")).strip().lower() in ("1", "true", "yes")
    if not force_ctx:
        mem = get_system_memory_info()
        total_gb = float(mem.get("total_gb") or 0.0)
        if 0.0 < total_gb <= 9.5 and configured > 3072:
            return 3072
    return configured

STOPWORDS = {
    "a", "about", "above", "after", "again", "against", "all", "am", "an", "and", "any", "are",
    "aren't", "as", "at", "be", "because", "been", "before", "being", "below", "between", "both",
    "but", "by", "can", "can't", "cannot", "could", "couldn't", "did", "didn't", "do", "does",
    "doesn't", "doing", "don't", "down", "during", "each", "few", "for", "from", "further", "had",
    "hadn't", "has", "hasn't", "have", "haven't", "having", "he", "he'd", "he'll", "he's", "her",
    "here", "here's", "hers", "herself", "him", "himself", "his", "how", "how's", "i", "i'd",
    "i'll", "i'm", "i've", "if", "in", "into", "is", "isn't", "it", "it's", "its", "itself",
    "just", "let", "let's", "like", "ll", "m", "me", "more", "most", "mustn't", "my", "myself",
    "no", "nor", "not", "now", "of", "off", "on", "once", "only", "or", "other", "ought", "our",
    "ours", "ourselves", "out", "over", "own", "re", "right", "s", "same", "shan't", "she",
    "she'd", "she'll", "she's", "should", "shouldn't", "so", "some", "such", "t", "than", "that",
    "that's", "the", "their", "theirs", "them", "themselves", "then", "there", "there's", "these",
    "they", "they'd", "they'll", "they're", "they've", "this", "those", "through", "to", "too",
    "uh", "um", "under", "until", "up", "ve", "very", "was", "wasn't", "we", "we'd", "we'll",
    "we're", "we've", "were", "weren't", "what", "what's", "when", "when's", "where", "where's",
    "which", "while", "who", "who's", "whom", "why", "why's", "will", "with", "won't", "would",
    "wouldn't", "yeah", "yes", "you", "you'd", "you'll", "you're", "you've", "your", "yours",
    "yourself", "yourselves", "really", "actually", "basically", "literally", "going", "gonna",
    "wanna", "thing", "things", "something", "okay", "ok", "well", "also", "get", "got", "one",
}

FILLER_SENTENCES = {
    "yeah", "yes", "no", "right", "exactly", "that is right", "that's right", "okay", "ok",
    "sure", "alright", "uh", "um", "hmm", "thank you", "thanks", "bye", "bye bye", "hello", "hi",
}

ACTION_CUES = [
    r"\bstep\s*(?:number\s*)?\d+\b",
    r"\brule\s*(?:number\s*)?\d+\b",
    r"\btip\s*(?:number\s*)?\d+\b",
    r"\b(first|second|third|fourth|fifth|finally|lastly)\b",
    r"\b(make sure|never|always|avoid|focus on|try to|start by|stop|craft|use|keep|apply)\b",
    r"\b(you should|you need to|you must|you have to|you want to|don't|do not|remember to)\b",
    r"\b(the key is|the secret|formula|strategy|lesson|takeaway|recommend|action)\b",
    r"\b(subscribe|follow|comment|share|download|click)\b",
]

IMPORTANT_CUES = [
    (r"\bstep\s*(?:number\s*)?\d+\b|\brule\s*(?:number\s*)?\d+\b", "Step-by-step actionable rule"),
    (r"\b(secret|formula|mistake|never|warning|critical|important|key|most people)\b", "High-impact core insight"),
    (r"\?", "Engaging question / problem framing"),
    (r"\b\d+\b", "Concrete metric / quantitative detail"),
    (r"\b(because|therefore|when you|results in|leads to|retention|growth)\b", "Causal explanation / outcome"),
]


class ExternalProviderSetupError(Exception):
    """Raised when strict external LLM mode is requested but no external provider is usable."""

    def __init__(self, message: str, setup_instructions: Optional[List[str]] = None):
        super().__init__(message)
        self.setup_instructions = setup_instructions or []


def format_timestamp(seconds: float) -> str:
    sec = max(0.0, float(seconds or 0.0))
    total = int(round(sec))
    h = total // 3600
    m = (total % 3600) // 60
    s = total % 60
    if h > 0:
        return f"{h:02d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"


def compute_file_sha256(file_path: str) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


_OLLAMA_URL_CACHE: Dict[str, Any] = {
    "source_url": None,
    "resolved_url": None,
    "checked_at": 0.0,
}


def resolve_fast_ollama_base_url(raw_url: str) -> str:
    """
    When OLLAMA_BASE_URL uses `localhost` on Windows while Ollama listens only on
    IPv4 (`127.0.0.1`), HTTP clients wait ~2.0s per new TCP connection trying IPv6
    `::1` first. Probes IPv4 `127.0.0.1` vs `[::1]` quickly (cached for 10s) and
    rewrites `localhost` -> `127.0.0.1` when reachable on IPv4 so calls finish in <5ms.
    """
    clean = (raw_url or "http://localhost:11434").strip().rstrip("/")
    parsed = urlparse(clean)
    if (parsed.hostname or "").lower() != "localhost":
        return clean

    now = time.time()
    if (
        _OLLAMA_URL_CACHE.get("source_url") == clean
        and _OLLAMA_URL_CACHE.get("resolved_url")
        and (now - float(_OLLAMA_URL_CACHE.get("checked_at") or 0.0)) < 10.0
    ):
        return str(_OLLAMA_URL_CACHE["resolved_url"])

    port = parsed.port or (443 if parsed.scheme == "https" else 11434)
    resolved = clean
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.12):
            resolved = clean.replace("://localhost", "://127.0.0.1", 1)
    except OSError:
        resolved = clean

    _OLLAMA_URL_CACHE["source_url"] = clean
    _OLLAMA_URL_CACHE["resolved_url"] = resolved
    _OLLAMA_URL_CACHE["checked_at"] = now
    return resolved


class VideoSummarizerService:
    """Grounded AI video & audio summarization service."""

    # =========================================================================
    # 1. PROVIDER DISCOVERY & HEALTH STATUS (100% FREE LOCAL FIRST)
    # =========================================================================
    @classmethod
    def _find_ollama_executable(cls) -> Optional[str]:
        found = shutil.which("ollama")
        if found:
            return found
        candidates = [
            os.path.expandvars(r"%LOCALAPPDATA%\Programs\Ollama\ollama.exe"),
            r"C:\Program Files\Ollama\ollama.exe",
            "/usr/local/bin/ollama",
            "/usr/bin/ollama",
        ]
        for cand in candidates:
            if cand and os.path.isfile(cand):
                return cand
        return None

    @classmethod
    def _match_ollama_model(cls, target: str, available: List[str]) -> Optional[str]:
        if not target or not available:
            return None
        tgt = target.strip().lower()
        for m in available:
            if m.lower() == tgt:
                return m
        if ":" not in tgt:
            for m in available:
                if m.lower() in (f"{tgt}:latest", tgt):
                    return m
        tgt_base = tgt.split(":")[0]
        tgt_tag = tgt.split(":")[1] if ":" in tgt else ""
        for m in available:
            ml = m.lower()
            if ml.startswith(f"{tgt_base}:{tgt_tag}") and tgt_tag:
                return m
        return None

    @classmethod
    def _probe_ollama_info(cls, force: bool = False) -> Dict[str, Any]:
        now = time.time()
        cached_info = _OLLAMA_PROBE_CACHE.get("info")
        if not force and cached_info is not None and (now - float(_OLLAMA_PROBE_CACHE.get("checked_at") or 0.0)) < 5.0:
            return dict(cached_info)

        base_url = (
            getattr(settings, "OLLAMA_BASE_URL", None)
            or os.environ.get("OLLAMA_BASE_URL")
            or "http://localhost:11434"
        ).rstrip("/")
        fast_url = resolve_fast_ollama_base_url(base_url)
        configured_model = (
            getattr(settings, "OLLAMA_MODEL", None)
            or os.environ.get("OLLAMA_MODEL")
            or "qwen2.5:3b"
        ).strip()

        exe_path = cls._find_ollama_executable()
        installed = exe_path is not None
        connected = False
        available_models: List[str] = []
        matched_model: Optional[str] = None
        message = ""

        try:
            parsed = urlparse(fast_url)
            host = parsed.hostname or "127.0.0.1"
            port = parsed.port or (443 if parsed.scheme == "https" else 11434)
            with socket.create_connection((host, port), timeout=0.35):
                pass
            with httpx.Client(timeout=httpx.Timeout(1.5, connect=0.45)) as client:
                resp = client.get(f"{fast_url}/api/tags")
                if resp.status_code == 200:
                    connected = True
                    installed = True
                    data = resp.json() or {}
                    available_models = [str(m.get("name")) for m in data.get("models", []) if m.get("name")]
                    matched_model = cls._match_ollama_model(configured_model, available_models)
        except Exception:
            connected = False

        model_downloaded = matched_model is not None
        ok = connected and model_downloaded

        if ok:
            message = f"Ollama connected locally with model '{matched_model}'."
        elif connected and not model_downloaded:
            if available_models:
                message = (
                    f"Ollama is connected at {base_url}, but configured model '{configured_model}' "
                    f"is not downloaded yet (found: {', '.join(available_models[:4])})."
                )
            else:
                message = (
                    f"Ollama is connected at {base_url}, but no models are downloaded yet. "
                    f"Run `ollama pull {configured_model}`."
                )
        elif installed:
            message = (
                f"Ollama binary is installed ({exe_path}), but the local server is not responding at {base_url}. "
                "Start Ollama (`ollama serve`)."
            )
        else:
            message = (
                f"Ollama is not installed or not running at {base_url}. "
                f"Install Ollama and pull '{configured_model}' to run 100% free local AI."
            )

        info = {
            "installed": installed,
            "executable_path": exe_path,
            "connected": connected,
            "base_url": base_url,
            "model": configured_model,
            "matched_model": matched_model,
            "model_downloaded": model_downloaded,
            "available_models": available_models,
            "ok": ok,
            "message": message,
        }
        _OLLAMA_PROBE_CACHE["checked_at"] = now
        _OLLAMA_PROBE_CACHE["info"] = info
        return dict(info)

    @classmethod
    def _probe_ollama(cls, force: bool = False) -> Tuple[bool, str, Optional[str]]:
        info = cls._probe_ollama_info(force=force)
        return info["ok"], info["message"], info["matched_model"] or info["model"]

    @classmethod
    def _build_ollama_setup_instructions(cls, probe: Dict[str, Any]) -> List[str]:
        model = probe.get("model") or "qwen2.5:3b"
        base_url = probe.get("base_url") or "http://localhost:11434"
        raw_steps: List[str] = []
        if not probe.get("installed"):
            raw_steps.append("Install Ollama (free, offline local LLM runtime): `winget install Ollama.Ollama` (or download from https://ollama.com/download).")
        if not probe.get("connected"):
            raw_steps.append(f"Start the Ollama server locally so it listens on {base_url}: run `ollama serve` (or launch the Ollama desktop app).")
        if not probe.get("model_downloaded"):
            raw_steps.append(f"Download the lightweight model once: run `ollama pull {model}` (~1.9 GB, zero API keys or billing required).")
        raw_steps.append("Click 'Refresh Status' or retry Generate Summary — Repurpose.ai will connect automatically with zero paid APIs.")
        return [f"{idx}. {step}" for idx, step in enumerate(raw_steps, start=1)]

    @classmethod
    def get_provider_status(cls, probe_network: bool = True, force: bool = False) -> Dict[str, Any]:
        mode = getattr(settings, "AI_PROVIDER_MODE", "local")
        probe = cls._probe_ollama_info(force=force or probe_network)
        ollama_ok = bool(probe["ok"])
        configured_model = probe["model"]

        openai_key = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
        hf_token = (getattr(settings, "HF_TOKEN", "") or "").strip()
        custom_base = os.environ.get("LLM_BASE_URL", "").strip()
        custom_key = os.environ.get("LLM_API_KEY", "").strip()

        providers: List[Dict[str, Any]] = [
            {
                "id": "ollama",
                "name": f"Ollama Local ({configured_model})",
                "available": ollama_ok,
                "configured": True,
                "status_message": probe["message"],
            },
            {
                "id": "local_nlp",
                "name": "Fallback Local NLP (TextRank + TF-IDF, No LLM)",
                "available": True,
                "configured": True,
                "status_message": "Explicit fallback extractive summarizer using Whisper transcript timestamps (no generative rewriting).",
            },
        ]

        # Optional cloud providers only shown when explicitly enabled in live mode or env
        openai_available = mode == "live" and bool(openai_key)
        if mode == "live" or openai_key:
            providers.append({
                "id": "openai",
                "name": f"OpenAI Optional ({settings.OPENAI_CHAT_MODEL})",
                "available": openai_available,
                "configured": bool(openai_key),
                "status_message": (
                    f"Optional cloud provider active in live mode ({settings.OPENAI_CHAT_MODEL})."
                    if openai_available
                    else "Disabled while AI_PROVIDER_MODE=local (zero billing mode active)."
                ),
            })

        if hf_token:
            providers.append({
                "id": "huggingface",
                "name": "Hugging Face Optional",
                "available": mode == "live",
                "configured": True,
                "status_message": "Optional HF_TOKEN detected.",
            })

        if custom_base and custom_key:
            providers.append({
                "id": "openai_compatible",
                "name": "Custom OpenAI-Compatible Endpoint",
                "available": True,
                "configured": True,
                "status_message": f"Configured at {custom_base}",
            })

        setup_instructions = cls._build_ollama_setup_instructions(probe)
        external_available = ollama_ok or openai_available

        if ollama_ok:
            recommended = "ollama"
            active_label = f"Ollama Local ({probe.get('matched_model') or configured_model})"
            setup_msg = None
        else:
            recommended = "ollama"
            active_label = f"Ollama Local ({configured_model}) — Setup Required"
            setup_msg = probe["message"]

        return {
            "ai_provider_mode": mode,
            "ai_provider_label": "Ollama Local",
            "ollama_installed": probe["installed"],
            "ollama_connected": probe["connected"],
            "ollama_base_url": probe["base_url"],
            "ollama_model": configured_model,
            "ollama_model_downloaded": probe["model_downloaded"],
            "available_models": probe["available_models"],
            "transcription_engine": "Faster-Whisper Local",
            "external_billing_required": False,
            "external_llm_available": external_available,
            "recommended_provider": recommended,
            "active_provider_label": active_label,
            "setup_required_message": setup_msg,
            "setup_instructions": setup_instructions,
            "providers": providers,
        }

    # =========================================================================
    # 2. LOCAL OLLAMA + COMPACT CHUNKED MAP-REDUCE LLM SUMMARIZATION HELPERS
    # =========================================================================
    @classmethod
    def _build_timed_lines(cls, segments: List[Dict[str, Any]], transcript_text: str) -> List[str]:
        """
        Deduplicates adjacent repeated dialogue lines, filters isolated single-word fillers,
        and merges consecutive short segments into compact chronological blocks with ONE
        concise timestamp prefix per block ([MM:SS|Xs]) so prompt overhead drops ~75%
        while preserving exact timeline anchors across the full video.
        """
        deduped: List[Dict[str, Any]] = []
        filler_only = {
            "uh", "um", "hmm", "hm", "ah", "oh", "eh", "yeah", "yes", "ok", "okay", "right",
        }
        prev_norm = ""

        for s in segments or []:
            txt = re.sub(r"\s+", " ", str(s.get("text", "")).strip())
            if not txt:
                continue
            st = max(0.0, float(s.get("start", 0.0)))
            et = max(st, float(s.get("end", st)))
            norm = re.sub(r"[^a-z0-9\u0900-\u097F\u0C00-\u0C7F]+", " ", txt.lower()).strip()

            # Drop consecutive identical/repetitive hallucinated utterances
            if norm and norm == prev_norm:
                if deduped:
                    deduped[-1]["end"] = max(deduped[-1]["end"], et)
                continue

            # Skip standalone 1-word conversational filler when adjacent to dialogue
            words = norm.split()
            if len(words) == 1 and words[0] in filler_only:
                continue

            prev_norm = norm
            deduped.append({"start": st, "end": et, "text": txt})

        if not deduped and (transcript_text or "").strip():
            return [re.sub(r"\s+", " ", transcript_text.strip())]

        # Coalesce short adjacent utterances into compact blocks (~20s window / <=220 chars)
        blocks: List[Dict[str, Any]] = []
        for seg in deduped:
            if blocks:
                last = blocks[-1]
                gap = seg["start"] - last["end"]
                span = seg["end"] - last["start"]
                combined_len = len(last["text"]) + 1 + len(seg["text"])
                if gap <= 3.0 and span <= 22.0 and combined_len <= 220:
                    last["text"] = f"{last['text']} {seg['text']}"
                    last["end"] = max(last["end"], seg["end"])
                    continue
            blocks.append(dict(seg))

        return [
            f"[{int(round(b['start']))}s-{int(round(b['end']))}s] {b['text']}"
            for b in blocks
        ]

    @classmethod
    def _extract_chunk_span(cls, chunk_text: str, total_duration: float) -> Tuple[float, float]:
        nums = [int(m.group(1)) for m in re.finditer(r"\[(\d+)s-(\d+)s\]", chunk_text or "")]
        ends = [int(m.group(2)) for m in re.finditer(r"\[(\d+)s-(\d+)s\]", chunk_text or "")]
        max_dur = max(1.0, float(total_duration or 0.0))
        if nums and ends:
            return round(min(max_dur, float(min(nums))), 1), round(min(max_dur, float(max(ends))), 1)
        return 0.0, round(max_dur, 1)

    @classmethod
    def _partition_timed_chunks(cls, lines: List[str], max_chars: int = 1600) -> List[str]:
        if not lines:
            return []
        chunks: List[str] = []
        buf: List[str] = []
        buf_len = 0
        for ln in lines:
            ln_len = len(ln) + 1
            if buf and buf_len + ln_len > max_chars:
                chunks.append("\n".join(buf))
                buf = [ln]
                buf_len = ln_len
            else:
                buf.append(ln)
                buf_len += ln_len
        if buf:
            chunks.append("\n".join(buf))
        # Cap total chunk count cleanly for multi-hour recordings without bloating prompt size
        while len(chunks) > 10:
            merged_chunks: List[str] = []
            for i in range(0, len(chunks), 2):
                if i + 1 < len(chunks):
                    merged_chunks.append(chunks[i] + "\n" + chunks[i + 1])
                else:
                    merged_chunks.append(chunks[i])
            chunks = merged_chunks
        return chunks

    @classmethod
    def _build_llm_prompts(
        cls,
        transcript_text: str,
        segments: List[Dict[str, Any]],
        duration: float,
        detected_language: str,
        summary_mode: str,
        summary_language: str,
        transcript_override: Optional[str] = None,
    ) -> Tuple[str, str]:
        target_lang_instruction = (
            f"Write all output fields naturally in '{summary_language}'."
            if summary_language and summary_language.lower() not in ("auto", "original")
            else f"Write in the transcript language ('{detected_language}')."
        )

        detail_guidance = (
            "Short Summary: 5-7 crisp sentences. Detailed Summary: comprehensive topical paragraphs separated by \\n\\n covering start to finish."
            if summary_mode == "detailed"
            else "Short Summary: 4-6 concise sentences. Detailed Summary: 2-4 structured topical paragraphs separated by \\n\\n."
        )

        timed_transcript = transcript_override
        if timed_transcript is None:
            lines = cls._build_timed_lines(segments, transcript_text)
            timed_transcript = "\n".join(lines).strip() or transcript_text

        max_dur_s = round(max(1.0, duration), 1)
        system_prompt = (
            "You are a factual video summarizer. Reply ONLY with valid JSON (no markdown fences).\n"
            "Rules:\n"
            "1. Ground every claim strictly in the transcript/notes; ZERO invented facts.\n"
            f"2. Timestamps (start_time, end_time, timestamp) must be numbers in [0, {max_dur_s}].\n"
            f"3. {target_lang_instruction}\n"
            f"4. {detail_guidance}\n"
            "5. If no clear actionable recommendations exist, return [] for action_items.\n\n"
            "JSON Schema:\n"
            "{\n"
            '  "short_summary": "concise overview",\n'
            '  "detailed_summary": "paragraphs separated by \\n\\n",\n'
            '  "key_points": ["point 1", "point 2"],\n'
            '  "chapters": [{"title": "Title", "start_time": 0.0, "end_time": 30.0, "summary": "1 sentence"}],\n'
            '  "important_moments": [{"title": "Moment", "timestamp": 10.0, "end_time": 18.0, "reason": "Why it matters", "quote": "short phrase"}],\n'
            '  "action_items": ["takeaway"],\n'
            '  "topics": ["Topic 1"],\n'
            '  "keywords": ["keyword1"]\n'
            "}"
        )

        user_prompt = (
            f"Duration: {max_dur_s}s ({format_timestamp(duration)}) | Language: {detected_language}\n\n"
            f"Transcript:\n{timed_transcript}"
        )
        return system_prompt, user_prompt

    @classmethod
    def _repair_json_candidate(cls, text: str) -> str:
        s = (text or "").strip()
        # 1. Remove trailing commas before closing brackets/braces
        s = re.sub(r",(\s*[}\]])", r"\1", s)
        # 2. Insert missing commas between multiline JSON properties or array items
        s = re.sub(
            r'(["}\]\d]|true|false|null)[ \t]*\r?\n([ \t]*(?:"|\{|\[))',
            r"\1,\n\2",
            s,
        )
        # 3. Balance truncated braces/brackets if output terminated mid-object
        in_str = False
        escape = False
        stack: List[str] = []
        last_safe_end = len(s)
        for idx, ch in enumerate(s):
            if escape:
                escape = False
                continue
            if ch == "\\" and in_str:
                escape = True
                continue
            if ch == '"':
                in_str = not in_str
                if not in_str:
                    last_safe_end = idx + 1
                continue
            if in_str:
                continue
            if ch in ("{", "["):
                stack.append("}" if ch == "{" else "]")
                last_safe_end = idx + 1
            elif ch in ("}", "]"):
                if stack and stack[-1] == ch:
                    stack.pop()
                last_safe_end = idx + 1
            elif ch in (",", ":"):
                pass
        if in_str:
            s = s + '"'
        s = re.sub(r",(\s*[}\]])", r"\1", s)
        # Strip incomplete trailing token/colon before closing remaining brackets
        if stack:
            s = re.sub(r',\s*"[^"]*"\s*:\s*$', "", s.rstrip())
            s = re.sub(r',\s*"[^"]*"\s*$', "", s.rstrip())
            s = s.rstrip().rstrip(",") + "".join(reversed(stack))
        return s

    @classmethod
    def _extract_json_dict(cls, raw_text: str) -> Dict[str, Any]:
        cleaned = (raw_text or "").strip()
        if cleaned.startswith("```"):
            cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
            cleaned = re.sub(r"\s*```$", "", cleaned)
        candidates = [cleaned]
        first_brace = cleaned.find("{")
        last_brace = cleaned.rfind("}")
        if first_brace != -1:
            if last_brace > first_brace:
                candidates.append(cleaned[first_brace:last_brace + 1])
            candidates.append(cleaned[first_brace:])

        for cand in candidates:
            try:
                obj = json.loads(cand)
                if isinstance(obj, dict):
                    return obj
            except Exception:
                pass
            repaired = cls._repair_json_candidate(cand)
            try:
                obj = json.loads(repaired)
                if isinstance(obj, dict):
                    return obj
            except Exception:
                pass
        raise ValueError("LLM output did not contain a valid JSON object.")

    @classmethod
    def _parse_and_validate_llm_json(cls, raw_json_str: str, duration: float) -> Dict[str, Any]:
        data = cls._extract_json_dict(raw_json_str)
        max_dur = max(1.0, float(duration or 0.0))

        chapters = []
        for ch in data.get("chapters", []) or []:
            if not isinstance(ch, dict):
                continue
            try:
                st = max(0.0, min(max_dur, float(ch.get("start_time", 0.0))))
                et = max(st, min(max_dur, float(ch.get("end_time", max_dur))))
                title = str(ch.get("title", "")).strip() or f"Section ({format_timestamp(st)})"
                summary = str(ch.get("summary", "")).strip()
                if summary or title:
                    chapters.append({
                        "title": title,
                        "start_time": round(st, 2),
                        "end_time": round(et, 2),
                        "summary": summary,
                    })
            except Exception:
                continue
        chapters.sort(key=lambda c: c["start_time"])

        moments = []
        for m in data.get("important_moments", []) or []:
            if not isinstance(m, dict):
                continue
            try:
                ts = max(0.0, min(max_dur, float(m.get("timestamp", 0.0))))
                et_raw = m.get("end_time")
                et = max(ts, min(max_dur, float(et_raw))) if et_raw is not None else None
                moments.append({
                    "title": str(m.get("title", "")).strip() or f"Moment at {format_timestamp(ts)}",
                    "timestamp": round(ts, 2),
                    "end_time": round(et, 2) if et is not None else None,
                    "reason": str(m.get("reason", "")).strip() or "Notable insight",
                    "quote": str(m.get("quote", "")).strip(),
                })
            except Exception:
                continue
        moments.sort(key=lambda m: m["timestamp"])

        return {
            "short_summary": str(data.get("short_summary", "")).strip(),
            "detailed_summary": str(data.get("detailed_summary", "")).strip(),
            "key_points": [str(x).strip() for x in (data.get("key_points") or []) if str(x).strip()],
            "chapters": chapters,
            "important_moments": moments,
            "action_items": [str(x).strip() for x in (data.get("action_items") or []) if str(x).strip()],
            "topics": [str(x).strip() for x in (data.get("topics") or []) if str(x).strip()],
            "keywords": [str(x).strip() for x in (data.get("keywords") or []) if str(x).strip()],
        }

    @classmethod
    def _call_openai_summarizer(
        cls, system_prompt: str, user_prompt: str, duration: float
    ) -> Tuple[Dict[str, Any], str]:
        api_key = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
        if not api_key:
            raise ExternalProviderSetupError("OPENAI_API_KEY is not configured.")

        from openai import OpenAI

        client = OpenAI(api_key=api_key, timeout=45.0, max_retries=0)
        try:
            resp = client.chat.completions.create(
                model=settings.OPENAI_CHAT_MODEL,
                temperature=0.2,
                response_format={"type": "json_object"},
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                max_tokens=1800,
            )
            content = resp.choices[0].message.content or "{}"
            _OPENAI_RUNTIME_STATUS["error"] = None
            _OPENAI_RUNTIME_STATUS["checked_at"] = time.time()
            parsed = cls._parse_and_validate_llm_json(content, duration)
            return parsed, f"OpenAI ({settings.OPENAI_CHAT_MODEL})"
        except Exception as exc:
            err_str = str(exc)
            short_err = err_str.split(" - ")[0][:180]
            if "insufficient_quota" in err_str or "429" in err_str:
                short_err = "OpenAI API quota exceeded (429 insufficient_quota — check billing/credits)"
            elif "401" in err_str or "invalid_api_key" in err_str:
                short_err = "OpenAI API key rejected (401 invalid API key)"
            _OPENAI_RUNTIME_STATUS["error"] = short_err
            _OPENAI_RUNTIME_STATUS["checked_at"] = time.time()
            raise ExternalProviderSetupError(short_err) from exc

    @classmethod
    async def _is_ollama_model_loaded_async(cls, fast_base: str, model_name: str) -> bool:
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(2.0, connect=0.6)) as client:
                resp = await client.get(f"{fast_base}/api/ps")
                if resp.status_code != 200:
                    return False
                data = resp.json() or {}
                models = data.get("models") or []
                target = model_name.strip().lower()
                for m in models:
                    name = str(m.get("name") or m.get("model") or "").strip().lower()
                    if name == target or (target and name.startswith(target.split(":")[0] + ":") and target in name):
                        return True
        except Exception:
            return False
        return False

    @staticmethod
    def _format_streaming_preview(raw_partial: str, label: str = "") -> str:
        """Converts partial streaming JSON text into a clean live preview for the UI."""
        txt = (raw_partial or "").strip()
        if not txt:
            return label.strip()
        # Strip leading JSON brace/quotes for cleaner live reading without breaking UTF-8 text
        cleaned = re.sub(r'^\s*\{\s*', "", txt)
        cleaned = re.sub(r'"(short_summary|detailed_summary|summary|section_summary|key_points|points|chapters|important_moments|action_items|topics|keywords)"\s*:\s*', lambda m: f"\n{m.group(1).replace('_', ' ').title()}: ", cleaned)
        cleaned = cleaned.replace('\\n\\n', '\n\n').replace('\\n', '\n')
        cleaned = re.sub(r'[{}\[\]"]', "", cleaned)
        cleaned = re.sub(r'\n{3,}', '\n\n', cleaned).strip()
        if label:
            return f"{label}\n{cleaned}".strip()
        return cleaned

    @classmethod
    async def _call_ollama_chat_async(
        cls,
        system_prompt: str,
        user_prompt: str,
        model_name: str,
        base_url: str,
        max_tokens: int = 800,
        cancel_check: Optional[Callable[[], bool]] = None,
        cancel_event: Optional[asyncio.Event] = None,
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
        task_label: str = "Generating with Ollama",
        chunk_index: int = 0,
        total_chunks: int = 0,
        preview_prefix: str = "",
        force_json_format: bool = True,
    ) -> str:
        idle_timeout_sec = max(240.0, float(getattr(settings, "OLLAMA_TIMEOUT_SECONDS", 240) or 240))
        keep_alive = getattr(settings, "OLLAMA_KEEP_ALIVE", "15m") or "15m"
        num_ctx = get_effective_ollama_num_ctx()
        fast_base = resolve_fast_ollama_base_url(base_url)
        client_timeout = httpx.Timeout(connect=10.0, read=idle_timeout_sec, write=30.0, pool=10.0)

        def _cancelled() -> bool:
            return bool((cancel_event and cancel_event.is_set()) or (cancel_check and cancel_check()))

        def _emit(payload: Dict[str, Any]) -> None:
            if event_callback:
                event_callback(payload)

        if _cancelled():
            raise InterruptedError("CANCELLED_BY_USER")

        lock = get_ollama_async_lock()
        if lock.locked():
            _emit({
                "model_status": "waiting_lock",
                "stage_message": f"Queued for local Ollama runtime ({task_label})...",
                "chunk_index": chunk_index,
                "total_chunks": total_chunks,
            })

        async with lock:
            if _cancelled():
                raise InterruptedError("CANCELLED_BY_USER")

            already_loaded = await cls._is_ollama_model_loaded_async(fast_base, model_name)
            init_status = "evaluating_prompt" if already_loaded else "loading_model"
            init_msg = (
                f"{task_label}: evaluating prompt in warmed {model_name} (num_ctx={num_ctx})..."
                if already_loaded
                else f"Loading local {model_name} model into CPU RAM (cold start ~12-18s)..."
            )
            _emit({
                "model_status": init_status,
                "stage_message": init_msg,
                "chunk_index": chunk_index,
                "total_chunks": total_chunks,
            })

            req_body: Dict[str, Any] = {
                "model": model_name,
                "stream": True,
                "keep_alive": keep_alive,
                "options": {
                    "temperature": 0.3,
                    "num_ctx": num_ctx,
                    "num_predict": max_tokens,
                },
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            }
            if force_json_format:
                req_body["format"] = "json"

            parts: List[str] = []
            req_start = time.monotonic()
            first_token_at: Optional[float] = None
            last_activity_at = req_start
            tokens_generated = 0
            last_emit_at = 0.0
            reported_load_sec = 0.0

            try:
                async with httpx.AsyncClient(timeout=client_timeout) as client:
                    async with client.stream("POST", f"{fast_base}/api/chat", json=req_body) as resp:
                        if resp.status_code == 404:
                            raise ExternalProviderSetupError(
                                f"Ollama model '{model_name}' is not downloaded yet. Run `ollama pull {model_name}`.",
                                setup_instructions=[
                                    f"ollama pull {model_name}",
                                    "ollama serve",
                                ],
                            )
                        if resp.status_code >= 400:
                            err_body = (await resp.aread()).decode("utf-8", errors="ignore")[:240]
                            raise ExternalProviderSetupError(f"Ollama HTTP {resp.status_code}: {err_body}")

                        async for raw_line in resp.aiter_lines():
                            if _cancelled():
                                await resp.aclose()
                                raise InterruptedError("CANCELLED_BY_USER")

                            now = time.monotonic()
                            if (now - last_activity_at) > idle_timeout_sec:
                                raise TimeoutError(
                                    f"Ollama stream stalled for {int(idle_timeout_sec)}s without token output."
                                )
                            if not raw_line:
                                continue

                            try:
                                chunk = json.loads(raw_line)
                            except json.JSONDecodeError:
                                continue

                            last_activity_at = now
                            if chunk.get("error"):
                                raise ExternalProviderSetupError(f"Ollama error: {chunk.get('error')}")

                            piece = (chunk.get("message") or {}).get("content") or ""
                            if piece:
                                parts.append(piece)
                                tokens_generated += 1
                                if first_token_at is None:
                                    first_token_at = now
                                    reported_load_sec = round(max(0.0, first_token_at - req_start), 2)

                                if (now - last_emit_at) >= 0.25 or tokens_generated == 1:
                                    last_emit_at = now
                                    gen_elapsed = max(0.2, now - (first_token_at or now))
                                    tps = round(tokens_generated / gen_elapsed, 1)
                                    _emit({
                                        "model_status": "generating",
                                        "stage_message": f"{task_label} — streaming ({tokens_generated} chunks, {tps} tok/s)...",
                                        "streaming_text": cls._format_streaming_preview("".join(parts), preview_prefix)[-1600:],
                                        "chunk_index": chunk_index,
                                        "total_chunks": total_chunks,
                                        "tokens_generated": tokens_generated,
                                        "tokens_per_sec": tps,
                                        "model_load_sec": reported_load_sec if not already_loaded else 0.0,
                                    })

                            if chunk.get("done"):
                                eval_count = int(chunk.get("eval_count") or tokens_generated)
                                eval_dur_ns = int(chunk.get("eval_duration") or 0)
                                load_dur_ns = int(chunk.get("load_duration") or 0)
                                tps = round(eval_count / (eval_dur_ns / 1e9), 1) if eval_dur_ns > 0 else round(
                                    eval_count / max(0.2, time.monotonic() - (first_token_at or req_start)), 1
                                )
                                load_s = round(load_dur_ns / 1e9, 2) if load_dur_ns > 0 else reported_load_sec
                                _emit({
                                    "model_status": "ready",
                                    "stage_message": f"{task_label} complete ({eval_count} tokens @ {tps} tok/s).",
                                    "streaming_text": cls._format_streaming_preview("".join(parts), preview_prefix)[-1600:],
                                    "chunk_index": chunk_index,
                                    "total_chunks": total_chunks,
                                    "tokens_generated": eval_count,
                                    "tokens_per_sec": tps,
                                    "model_load_sec": load_s,
                                })
                                break
            except (httpx.ReadTimeout, httpx.PoolTimeout, httpx.WriteTimeout) as exc:
                raise TimeoutError(
                    f"Ollama generation stalled without response for {int(idle_timeout_sec)}s: {exc}"
                ) from exc
            except httpx.ConnectError as exc:
                raise ExternalProviderSetupError(
                    f"Cannot connect to local Ollama server at {base_url}. Make sure `ollama serve` is running.",
                    setup_instructions=cls._build_ollama_setup_instructions({"base_url": base_url, "model": model_name}),
                ) from exc

        content = "".join(parts).strip()
        if not content:
            raise ExternalProviderSetupError(f"Ollama ({model_name}) returned an empty response.")
        return content

    @classmethod
    def _call_ollama_chat_raw(
        cls,
        system_prompt: str,
        user_prompt: str,
        model_name: str,
        base_url: str,
        max_tokens: int = 800,
        cancel_check: Optional[Callable[[], bool]] = None,
    ) -> str:
        """Synchronous convenience wrapper around _call_ollama_chat_async."""
        try:
            asyncio.get_running_loop()
            in_running_loop = True
        except RuntimeError:
            in_running_loop = False

        if not in_running_loop:
            return asyncio.run(
                cls._call_ollama_chat_async(
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    model_name=model_name,
                    base_url=base_url,
                    max_tokens=max_tokens,
                    cancel_check=cancel_check,
                )
            )

        idle_timeout_sec = max(240.0, float(getattr(settings, "OLLAMA_TIMEOUT_SECONDS", 240) or 240))
        keep_alive = getattr(settings, "OLLAMA_KEEP_ALIVE", "15m") or "15m"
        num_ctx = get_effective_ollama_num_ctx()
        fast_base = resolve_fast_ollama_base_url(base_url)
        client_timeout = httpx.Timeout(connect=10.0, read=idle_timeout_sec, write=30.0, pool=10.0)
        parts: List[str] = []
        with httpx.Client(timeout=client_timeout) as client:
            with client.stream(
                "POST",
                f"{fast_base}/api/chat",
                json={
                    "model": model_name,
                    "stream": True,
                    "format": "json",
                    "keep_alive": keep_alive,
                    "options": {
                        "temperature": 0.3,
                        "num_ctx": num_ctx,
                        "num_predict": max_tokens,
                    },
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
            ) as resp:
                if resp.status_code == 404:
                    raise ExternalProviderSetupError(
                        f"Ollama model '{model_name}' is not downloaded yet. Run `ollama pull {model_name}`.",
                        setup_instructions=[f"ollama pull {model_name}", "ollama serve"],
                    )
                if resp.status_code >= 400:
                    err_body = resp.read().decode("utf-8", errors="ignore")[:220]
                    raise ExternalProviderSetupError(f"Ollama HTTP {resp.status_code}: {err_body}")
                for raw_line in resp.iter_lines():
                    if cancel_check and cancel_check():
                        raise InterruptedError("CANCELLED_BY_USER")
                    if not raw_line:
                        continue
                    try:
                        chunk = json.loads(raw_line)
                    except json.JSONDecodeError:
                        continue
                    if chunk.get("error"):
                        raise ExternalProviderSetupError(f"Ollama error: {chunk.get('error')}")
                    piece = (chunk.get("message") or {}).get("content") or ""
                    if piece:
                        parts.append(piece)
                    if chunk.get("done"):
                        break
        content = "".join(parts).strip()
        if not content:
            raise ExternalProviderSetupError(f"Ollama ({model_name}) returned an empty response.")
        return content

    @classmethod
    def _compact_chunk_note_line(cls, note: Dict[str, Any]) -> str:
        """Formats one chunk summary into a minimal token-efficient line for hierarchical reduce."""
        sec_idx = note.get("section", 1)
        st = note.get("start_sec", 0.0)
        et = note.get("end_sec", 0.0)
        summary = (note.get("section_summary") or "")[:240].strip()
        pts = "; ".join([p[:90] for p in (note.get("key_points") or [])[:3]])
        topics = ", ".join([t[:30] for t in (note.get("topics") or [])[:2]])
        parts = [f"S{sec_idx} [{int(round(st))}s-{int(round(et))}s]: {summary}"]
        if pts:
            parts.append(f"Points: {pts}")
        if topics:
            parts.append(f"Topics: {topics}")
        return " | ".join(parts)

    @classmethod
    async def _call_ollama_summarizer_async(
        cls,
        system_prompt: str,
        user_prompt: str,
        duration: float,
        transcript_text: str = "",
        segments: Optional[List[Dict[str, Any]]] = None,
        detected_language: str = "en",
        summary_mode: str = "short",
        summary_language: str = "Auto",
        progress_callback: Optional[Callable[[int, str], None]] = None,
        cancel_check: Optional[Callable[[], bool]] = None,
        cancel_event: Optional[asyncio.Event] = None,
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> Tuple[Dict[str, Any], str]:
        probe = await asyncio.to_thread(cls._probe_ollama_info, True)
        if not probe["ok"] or not probe.get("matched_model"):
            raise ExternalProviderSetupError(
                probe["message"],
                setup_instructions=cls._build_ollama_setup_instructions(probe),
            )

        model_name = probe["matched_model"]
        base_url = probe["base_url"]
        seg_list = segments or []
        lines = cls._build_timed_lines(seg_list, transcript_text)
        full_timed = "\n".join(lines).strip() or transcript_text

        def _cancelled() -> bool:
            return bool((cancel_event and cancel_event.is_set()) or (cancel_check and cancel_check()))

        # Short transcripts (<=1800 compact chars ~480 tokens) -> 1 focused Ollama pass
        if len(full_timed) <= 1800:
            if progress_callback:
                progress_callback(68, f"Generating structured summary locally with Ollama ({model_name})...")
            if _cancelled():
                raise InterruptedError("CANCELLED_BY_USER")

            sys_p, usr_p = cls._build_llm_prompts(
                transcript_text=transcript_text,
                segments=seg_list,
                duration=duration,
                detected_language=detected_language,
                summary_mode=summary_mode,
                summary_language=summary_language,
                transcript_override=full_timed,
            )
            raw = await cls._call_ollama_chat_async(
                sys_p,
                usr_p,
                model_name,
                base_url,
                max_tokens=720,
                cancel_check=cancel_check,
                cancel_event=cancel_event,
                event_callback=event_callback,
                task_label=f"Summarizing ({model_name})",
                chunk_index=1,
                total_chunks=1,
                preview_prefix="Generating summary:",
            )
            try:
                parsed = cls._parse_and_validate_llm_json(raw, duration)
            except InterruptedError:
                raise
            except Exception:
                raw2 = await cls._call_ollama_chat_async(
                    sys_p + "\nSTRICT: Reply ONLY with one valid JSON object.",
                    usr_p,
                    model_name,
                    base_url,
                    max_tokens=720,
                    cancel_check=cancel_check,
                    cancel_event=cancel_event,
                    event_callback=event_callback,
                    task_label=f"Repairing summary JSON ({model_name})",
                    chunk_index=1,
                    total_chunks=1,
                )
                parsed = cls._parse_and_validate_llm_json(raw2, duration)
            return parsed, f"Ollama Local ({model_name})"

        # Medium/Long transcripts -> Chunked Map -> Hierarchical Reduce (small prompt per call)
        chunks = cls._partition_timed_chunks(lines, max_chars=1600)
        chunk_notes: List[Dict[str, Any]] = []
        total_chunks = max(1, len(chunks))

        target_lang_note = (
            f"Write output fields naturally in '{summary_language}'."
            if summary_language and summary_language.lower() not in ("auto", "original")
            else f"Write in '{detected_language}'."
        )

        map_system = (
            "Summarize this chronological transcript section into compact factual JSON grounded ONLY in these lines. "
            f"{target_lang_note}\n"
            "Keep values brief and direct.\n"
            "Schema:\n"
            "{\n"
            '  "chapter_title": "Short Topic Title (3-6 words)",\n'
            '  "summary": "1-2 concise factual sentences",\n'
            '  "points": ["2 short factual bullets"],\n'
            '  "moment": {"title": "Key Moment", "timestamp": 10.0, "reason": "brief why", "quote": "short phrase"},\n'
            '  "topics": ["topic1", "topic2"]\n'
            "}"
        )

        for idx, chunk_text in enumerate(chunks):
            if _cancelled():
                raise InterruptedError("CANCELLED_BY_USER")
            c_start, c_end = cls._extract_chunk_span(chunk_text, duration)
            if progress_callback:
                pct = 66 + int((idx / total_chunks) * 7)
                progress_callback(pct, f"Analyzing chunk {idx + 1}/{total_chunks} with Ollama ({model_name})...")

            map_user = (
                f"Section {idx + 1}/{total_chunks} [{c_start}s-{c_end}s] / Total {round(duration, 1)}s\n"
                f"{chunk_text}"
            )
            try:
                raw_chunk = await cls._call_ollama_chat_async(
                    map_system,
                    map_user,
                    model_name,
                    base_url,
                    max_tokens=190,
                    cancel_check=cancel_check,
                    cancel_event=cancel_event,
                    event_callback=event_callback,
                    task_label=f"Section {idx + 1}/{total_chunks}",
                    chunk_index=idx + 1,
                    total_chunks=total_chunks,
                    preview_prefix=f"[Chunk {idx + 1}/{total_chunks} ({format_timestamp(c_start)}-{format_timestamp(c_end)})]",
                )
                c_data = cls._extract_json_dict(raw_chunk)
            except (InterruptedError, ExternalProviderSetupError):
                raise
            except Exception as chunk_exc:
                logger.warning("ollama_map_chunk_fallback_text", chunk=idx + 1, error=str(chunk_exc))
                clean_lines = [
                    re.sub(r"^\[\d+s-\d+s\]\s*", "", ln.strip())
                    for ln in chunk_text.splitlines()
                    if ln.strip()
                ]
                c_data = {
                    "chapter_title": f"Part {idx + 1} ({format_timestamp(c_start)})",
                    "summary": " ".join(clean_lines[:2])[:260],
                    "points": clean_lines[:2],
                    "moment": {"title": f"Highlight at {format_timestamp(c_start)}", "timestamp": c_start, "reason": "Core spoken segment", "quote": (clean_lines[0] if clean_lines else "")[:80]},
                    "topics": [],
                }

            sec_sum = str(c_data.get("summary") or c_data.get("section_summary") or "").strip()
            chap_title = str(c_data.get("chapter_title") or "").strip()
            pts = [str(x).strip() for x in (c_data.get("points") or c_data.get("key_points") or []) if str(x).strip()]
            raw_chap = c_data.get("chapter") or (c_data.get("chapters")[0] if isinstance(c_data.get("chapters"), list) and c_data.get("chapters") else None)
            chap_list = []
            if isinstance(raw_chap, dict) and (raw_chap.get("title") or raw_chap.get("summary") or sec_sum):
                st_v = float(raw_chap.get("start_time", c_start) or c_start)
                et_v = float(raw_chap.get("end_time", c_end) or c_end)
                if et_v <= st_v:
                    st_v, et_v = c_start, c_end
                chap_list.append({
                    "title": str(raw_chap.get("title") or chap_title or f"Section {idx + 1}").strip()[:80],
                    "start_time": round(max(0.0, min(duration, st_v)), 1),
                    "end_time": round(max(0.0, min(duration, et_v)), 1),
                    "summary": str(raw_chap.get("summary") or sec_sum)[:200],
                })
            elif chap_title or sec_sum:
                chap_list.append({
                    "title": (chap_title or f"Part {idx + 1} ({format_timestamp(c_start)})")[:80],
                    "start_time": c_start,
                    "end_time": c_end,
                    "summary": sec_sum[:200],
                })

            raw_mom = c_data.get("moment") or (c_data.get("important_moments")[0] if isinstance(c_data.get("important_moments"), list) and c_data.get("important_moments") else None)
            mom_list = []
            if isinstance(raw_mom, dict) and (raw_mom.get("title") or raw_mom.get("reason")):
                ts_v = float(raw_mom.get("timestamp", c_start) or c_start)
                if ts_v < c_start - 5 or ts_v > c_end + 5:
                    ts_v = c_start
                mom_list.append({
                    "title": str(raw_mom.get("title") or f"Highlight at {format_timestamp(ts_v)}").strip()[:80],
                    "timestamp": round(max(0.0, min(duration, ts_v)), 1),
                    "end_time": round(min(duration, max(ts_v + 2.0, c_end)), 1),
                    "reason": str(raw_mom.get("reason") or "Notable point")[:140],
                    "quote": str(raw_mom.get("quote") or "")[:120],
                })

            chunk_notes.append({
                "section": idx + 1,
                "start_sec": c_start,
                "end_sec": c_end,
                "section_summary": sec_sum,
                "key_points": pts,
                "chapters": chap_list,
                "important_moments": mom_list,
                "topics": [str(x).strip() for x in (c_data.get("topics") or []) if str(x).strip()],
            })

        if _cancelled():
            raise InterruptedError("CANCELLED_BY_USER")

        # Hierarchical intermediate compression when >5 chunks or notes exceed ~2100 chars
        note_lines = [cls._compact_chunk_note_line(n) for n in chunk_notes]
        combined_notes_text = "\n".join(note_lines)

        if len(note_lines) > 5 or len(combined_notes_text) > 2100:
            if progress_callback:
                progress_callback(72, f"Condensing {len(note_lines)} section notes hierarchically in Ollama ({model_name})...")
            groups: List[str] = []
            g_buf: List[str] = []
            g_len = 0
            for nl in note_lines:
                if g_buf and (g_len + len(nl) + 1 > 1400 or len(g_buf) >= 3):
                    groups.append("\n".join(g_buf))
                    g_buf = [nl]
                    g_len = len(nl) + 1
                else:
                    g_buf.append(nl)
                    g_len += len(nl) + 1
            if g_buf:
                groups.append("\n".join(g_buf))

            condensed_lines: List[str] = []
            merge_sys = (
                "Merge these sequential video section notes into one tight chronological summary paragraph plus top 3 bullet points. "
                f"{target_lang_note} Reply ONLY with valid JSON: "
                '{"merged_summary": "3 concise factual sentences", "top_points": ["point 1", "point 2", "point 3"]}'
            )
            for g_i, g_text in enumerate(groups):
                if _cancelled():
                    raise InterruptedError("CANCELLED_BY_USER")
                try:
                    raw_m = await cls._call_ollama_chat_async(
                        merge_sys,
                        g_text,
                        model_name,
                        base_url,
                        max_tokens=320,
                        cancel_check=cancel_check,
                        cancel_event=cancel_event,
                        event_callback=event_callback,
                        task_label=f"Hierarchical merge {g_i + 1}/{len(groups)}",
                        chunk_index=g_i + 1,
                        total_chunks=len(groups),
                        preview_prefix=f"[Merging Section Group {g_i + 1}/{len(groups)}]",
                    )
                    m_obj = cls._extract_json_dict(raw_m)
                    msum = str(m_obj.get("merged_summary") or "").strip()[:380]
                    mpts = "; ".join([str(p).strip()[:85] for p in (m_obj.get("top_points") or [])[:3] if str(p).strip()])
                    condensed_lines.append(f"Part {g_i + 1}: {msum}" + (f" | Key: {mpts}" if mpts else ""))
                except (InterruptedError, ExternalProviderSetupError):
                    raise
                except Exception:
                    condensed_lines.append(g_text[:500])

            combined_notes_text = "\n".join(condensed_lines)[:2200]
        else:
            combined_notes_text = combined_notes_text[:2200]

        if _cancelled():
            raise InterruptedError("CANCELLED_BY_USER")
        if progress_callback:
            progress_callback(74, f"Synthesizing final cohesive summary in Ollama ({model_name})...")

        detail_guidance_reduce = (
            "short_summary: 5-6 sentences; detailed_summary: 3-4 structured paragraphs separated by \\n\\n covering start to finish."
            if summary_mode == "detailed"
            else "short_summary: 4-5 sentences; detailed_summary: 2-3 cohesive paragraphs separated by \\n\\n."
        )
        reduce_sys = (
            "You are a factual video summarizer. Synthesize chronological section notes into ONE cohesive JSON object. "
            f"{target_lang_note} Ground claims strictly in the notes; ZERO invented facts. "
            f"{detail_guidance_reduce}\n"
            "Schema:\n"
            "{\n"
            '  "short_summary": "concise overview",\n'
            '  "detailed_summary": "paragraphs separated by \\n\\n",\n'
            '  "key_points": ["4-6 distinct bullets"],\n'
            '  "action_items": ["takeaways if present, else []"],\n'
            '  "topics": ["Topic 1", "Topic 2"],\n'
            '  "keywords": ["kw1", "kw2"]\n'
            "}"
        )
        reduce_user = (
            f"Duration: {round(duration, 1)}s ({format_timestamp(duration)}) | Language: {detected_language}\n"
            "Section notes:\n"
            f"{combined_notes_text}"
        )

        raw_final = await cls._call_ollama_chat_async(
            reduce_sys,
            reduce_user,
            model_name,
            base_url,
            max_tokens=560,
            cancel_check=cancel_check,
            cancel_event=cancel_event,
            event_callback=event_callback,
            task_label=f"Final Summary ({model_name})",
            chunk_index=total_chunks,
            total_chunks=total_chunks,
            preview_prefix="[Final Unified Summary]",
        )
        try:
            parsed = cls._parse_and_validate_llm_json(raw_final, duration)
        except InterruptedError:
            raise
        except Exception:
            raw_final_retry = await cls._call_ollama_chat_async(
                reduce_sys + "\nSTRICT: Reply ONLY with one valid JSON object.",
                reduce_user,
                model_name,
                base_url,
                max_tokens=560,
                cancel_check=cancel_check,
                cancel_event=cancel_event,
                event_callback=event_callback,
                task_label=f"Finalizing JSON ({model_name})",
                chunk_index=total_chunks,
                total_chunks=total_chunks,
            )
            parsed = cls._parse_and_validate_llm_json(raw_final_retry, duration)

        # Populate chapters & important_moments accurately from timestamped map chunks
        if not parsed["chapters"]:
            all_chaps = [ch for n in chunk_notes for ch in n.get("chapters", [])]
            parsed["chapters"] = cls._parse_and_validate_llm_json(json.dumps({"chapters": all_chaps}), duration)["chapters"][:10]
        if not parsed["important_moments"]:
            all_moms = [m for n in chunk_notes for m in n.get("important_moments", [])]
            parsed["important_moments"] = cls._parse_and_validate_llm_json(json.dumps({"important_moments": all_moms}), duration)["important_moments"][:8]
        if not parsed["key_points"]:
            all_pts = [p for n in chunk_notes for p in n.get("key_points", [])]
            parsed["key_points"] = list(dict.fromkeys(all_pts))[:6]
        if not parsed["topics"]:
            tps = list(dict.fromkeys([t for n in chunk_notes for t in n.get("topics", [])]))[:6]
            parsed["topics"] = tps
        if not parsed["keywords"]:
            sents = cls._build_timed_sentences(seg_list, transcript_text, duration)
            _, det_kws = cls._extract_topics_and_keywords(sents, transcript_text)
            parsed["keywords"] = det_kws[:10]

        return parsed, f"Ollama Local ({model_name})"

    @classmethod
    def _call_ollama_summarizer(
        cls,
        system_prompt: str,
        user_prompt: str,
        duration: float,
        transcript_text: str = "",
        segments: Optional[List[Dict[str, Any]]] = None,
        detected_language: str = "en",
        summary_mode: str = "short",
        summary_language: str = "Auto",
        progress_callback: Optional[Callable[[int, str], None]] = None,
        cancel_check: Optional[Callable[[], bool]] = None,
    ) -> Tuple[Dict[str, Any], str]:
        return asyncio.run(
            cls._call_ollama_summarizer_async(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                duration=duration,
                transcript_text=transcript_text,
                segments=segments,
                detected_language=detected_language,
                summary_mode=summary_mode,
                summary_language=summary_language,
                progress_callback=progress_callback,
                cancel_check=cancel_check,
            )
        )

    @classmethod
    def _call_huggingface_summarizer(
        cls, system_prompt: str, user_prompt: str, duration: float
    ) -> Tuple[Dict[str, Any], str]:
        hf_token = (getattr(settings, "HF_TOKEN", "") or "").strip()
        if not hf_token:
            raise ExternalProviderSetupError("HF_TOKEN is not set in backend/.env.")
        model_id = os.environ.get("HF_SUMMARY_MODEL", "Qwen/Qwen2.5-7B-Instruct")
        headers = {"Authorization": f"Bearer {hf_token}", "Content-Type": "application/json"}
        payload = {
            "model": model_id,
            "temperature": 0.2,
            "max_tokens": 1800,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        with httpx.Client(timeout=60.0) as client:
            resp = client.post("https://router.huggingface.co/v1/chat/completions", headers=headers, json=payload)
            if resp.status_code >= 400:
                raise ExternalProviderSetupError(
                    f"Hugging Face Inference error ({resp.status_code}): {resp.text[:160]}"
                )
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            parsed = cls._parse_and_validate_llm_json(content, duration)
            return parsed, f"Hugging Face ({model_id})"

    @classmethod
    def _call_custom_openai_compatible(
        cls, system_prompt: str, user_prompt: str, duration: float
    ) -> Tuple[Dict[str, Any], str]:
        base_url = os.environ.get("LLM_BASE_URL", "").strip()
        api_key = os.environ.get("LLM_API_KEY", "").strip() or "local"
        model_id = os.environ.get("LLM_MODEL", "gpt-4o-mini").strip()
        if not base_url:
            raise ExternalProviderSetupError("LLM_BASE_URL is not configured.")
        from openai import OpenAI

        client = OpenAI(base_url=base_url, api_key=api_key, timeout=60.0, max_retries=0)
        resp = client.chat.completions.create(
            model=model_id,
            temperature=0.2,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            max_tokens=1800,
        )
        content = resp.choices[0].message.content or "{}"
        parsed = cls._parse_and_validate_llm_json(content, duration)
        return parsed, f"Custom LLM ({model_id})"

    # =========================================================================
    # 3. LOCAL TRANSCRIPT-GROUNDED NLP SUMMARIZER (ZERO FABRICATION)
    # =========================================================================
    @classmethod
    def _tokenize(cls, text: str) -> List[str]:
        tokens = re.findall(r"[a-zA-Z0-9\u0900-\u097F\u0C00-\u0C7F]+(?:'[a-zA-Z]+)?", text.lower())
        return [t for t in tokens if t not in STOPWORDS and len(t) > 1]

    @classmethod
    def _build_timed_sentences(
        cls, segments: List[Dict[str, Any]], transcript_text: str, duration: float
    ) -> List[Dict[str, Any]]:
        """
        Extracts clean, timestamp-aligned sentences directly from Whisper segments.
        Prevents split timestamps from drifting out of [0, duration].
        """
        sentences: List[Dict[str, Any]] = []
        max_dur = max(0.5, float(duration or 0.0))

        for seg in segments:
            seg_text = str(seg.get("text", "")).strip()
            if not seg_text:
                continue
            seg_start = max(0.0, float(seg.get("start", 0.0)))
            seg_end = max(seg_start + 0.2, float(seg.get("end", seg_start + 1.0)))
            if max_dur > 0:
                seg_end = min(max_dur, seg_end)

            # Split segment text into clean sentence boundaries (. ! ? ।)
            parts = [p.strip() for p in re.split(r"(?<=[.!?।])\s+", seg_text) if p.strip()]
            if not parts:
                continue

            total_chars = max(1, sum(len(p) for p in parts))
            cursor = seg_start
            span = max(0.2, seg_end - seg_start)

            for p in parts:
                frac = len(p) / total_chars
                p_start = round(cursor, 2)
                p_end = round(min(seg_end, cursor + span * frac), 2)
                cursor = p_end
                norm = re.sub(r"[^a-z0-9\u0900-\u097F\u0C00-\u0C7F\s]", "", p.lower()).strip()
                is_filler = norm in FILLER_SENTENCES or len(p.split()) <= 2
                sentences.append({
                    "index": len(sentences),
                    "text": p,
                    "start": p_start,
                    "end": max(p_start, p_end),
                    "speaker": seg.get("speaker"),
                    "is_filler": is_filler,
                    "tokens": cls._tokenize(p),
                })

        # Fallback if segments had empty structure but transcript_text exists
        if not sentences and transcript_text.strip():
            parts = [p.strip() for p in re.split(r"(?<=[.!?।])\s+", transcript_text.strip()) if p.strip()]
            n = max(1, len(parts))
            for i, p in enumerate(parts):
                p_start = round((i / n) * max_dur, 2)
                p_end = round(((i + 1) / n) * max_dur, 2)
                norm = re.sub(r"[^a-z0-9\s]", "", p.lower()).strip()
                sentences.append({
                    "index": i,
                    "text": p,
                    "start": p_start,
                    "end": p_end,
                    "speaker": None,
                    "is_filler": norm in FILLER_SENTENCES or len(p.split()) <= 2,
                    "tokens": cls._tokenize(p),
                })

        return sentences

    @classmethod
    def _score_sentences_textrank(cls, sentences: List[Dict[str, Any]]) -> np.ndarray:
        """Computes TF-IDF + TextRank graph centrality + structural importance scores."""
        n = len(sentences)
        if n == 0:
            return np.array([])
        if n == 1:
            return np.array([1.0])

        df: Counter[str] = Counter()
        for s in sentences:
            for tok in set(s["tokens"]):
                df[tok] += 1

        vocab = list(df.keys())
        vocab_idx = {w: i for i, w in enumerate(vocab)}
        if not vocab:
            return np.ones(n, dtype=float) / n

        mat = np.zeros((n, len(vocab)), dtype=float)
        for i, s in enumerate(sentences):
            tf = Counter(s["tokens"])
            for w, count in tf.items():
                if w in vocab_idx:
                    idf = math.log((n + 1.0) / (df[w] + 1.0)) + 1.0
                    mat[i, vocab_idx[w]] = count * idf

        norms = np.linalg.norm(mat, axis=1, keepdims=True)
        norms[norms == 0] = 1.0
        norm_mat = mat / norms
        sim = np.clip(norm_mat @ norm_mat.T, 0.0, 1.0)
        np.fill_diagonal(sim, 0.0)

        # Row-normalize transition matrix for TextRank power iteration
        row_sums = sim.sum(axis=1, keepdims=True)
        trans = np.where(row_sums > 0, sim / np.where(row_sums == 0, 1.0, row_sums), 1.0 / n)

        d = 0.85
        ranks = np.ones(n, dtype=float) / n
        for _ in range(25):
            ranks = (1.0 - d) / n + d * (trans.T @ ranks)

        if ranks.max() > 0:
            ranks = ranks / ranks.max()

        # Structural salience boost (non-filler length, numbered steps, discourse cues, opening/closing)
        scores = np.zeros(n, dtype=float)
        for i, s in enumerate(sentences):
            txt = s["text"].lower()
            base = float(ranks[i])
            if s["is_filler"]:
                scores[i] = 0.05
                continue
            word_count = len(s["text"].split())
            len_bonus = min(0.25, word_count * 0.015) if word_count >= 5 else 0.0
            cue_bonus = 0.0
            if any(re.search(pat, txt) for pat in ACTION_CUES):
                cue_bonus += 0.22
            if i <= 1 or i >= n - 2:
                cue_bonus += 0.12
            if re.search(r"\b\d+\b", txt):
                cue_bonus += 0.12
            scores[i] = base + len_bonus + cue_bonus

        return scores

    @classmethod
    def _extract_topics_and_keywords(cls, sentences: List[Dict[str, Any]], full_text: str) -> Tuple[List[str], List[str]]:
        tokens_all = cls._tokenize(full_text)
        if not tokens_all:
            return [], []

        STRUCTURAL_NOISE = {"step", "number", "rule", "rules", "steps", "tip", "tips", "part", "section"}
        unigram_counts = Counter(tokens_all)
        keywords_scores: Dict[str, float] = {}
        for tok, cnt in unigram_counts.items():
            if tok.isdigit() or tok in STRUCTURAL_NOISE:
                continue
            if len(tok) < 3 and tok not in ("ai", "ui", "ux", "seo"):
                continue
            keywords_scores[tok] = cnt * (1.15 if len(tok) >= 5 else 1.0)

        # Extract bigrams & trigrams strictly within clause/sentence boundaries (never across punctuation)
        phrase_counts: Counter[str] = Counter()
        clauses = re.split(r"[.!?\n,;:|—–।]+", full_text.lower())
        for clause in clauses:
            words_seq = re.findall(r"[a-zA-Z0-9\u0900-\u097F\u0C00-\u0C7F']+", clause)
            for size in (2, 3):
                for i in range(len(words_seq) - size + 1):
                    gram = words_seq[i : i + size]
                    if gram[0] in STOPWORDS or gram[-1] in STOPWORDS:
                        continue
                    if all(g.isdigit() or g in STRUCTURAL_NOISE for g in gram):
                        continue
                    if any(g in STRUCTURAL_NOISE for g in (gram[0], gram[-1])):
                        continue
                    if any(len(g) < 2 and not g.isdigit() for g in gram):
                        continue
                    phrase = " ".join(gram)
                    phrase_counts[phrase] += 1

        ranked_phrases = sorted(
            phrase_counts.items(),
            key=lambda kv: (
                kv[1] * 2.0
                + (0.5 if len(kv[0].split()) == 3 else 0.3)
                + sum(unigram_counts.get(w, 0) for w in kv[0].split()) * 0.12
            ),
            reverse=True,
        )

        topics: List[str] = []
        seen_topic_tokens: List[set] = []
        for ph, _cnt in ranked_phrases:
            ph_tokens = set(ph.split()) - STOPWORDS - STRUCTURAL_NOISE
            if not ph_tokens:
                continue
            # Avoid near-duplicate topics sharing overlapping core terms
            if any(len(ph_tokens & prev) >= max(1, min(len(ph_tokens), len(prev)) - 0) for prev in seen_topic_tokens):
                continue
            topics.append(ph.title())
            seen_topic_tokens.append(ph_tokens)
            if len(topics) >= 6:
                break

        # Combine top topics + high-value keywords
        ranked_single = [k for k, _ in sorted(keywords_scores.items(), key=lambda x: x[1], reverse=True)]
        keywords: List[str] = []
        seen_kw = set()
        for t in topics:
            tl = t.lower()
            if tl not in seen_kw:
                seen_kw.add(tl)
                keywords.append(tl)
            if len(keywords) >= 5:
                break
        for w in ranked_single:
            if w not in seen_kw:
                seen_kw.add(w)
                keywords.append(w)
            if len(keywords) >= 12:
                break

        if not topics and keywords:
            topics = [k.title() for k in keywords[:5]]

        return topics, keywords

    @classmethod
    def _mmr_select(
        cls,
        sentences: List[Dict[str, Any]],
        scores: np.ndarray,
        target_count: int,
        exclude_fillers: bool = True,
    ) -> List[Dict[str, Any]]:
        """Selects diverse high-value sentences sorted chronologically."""
        candidates = [s for s in sentences if (not exclude_fillers or not s["is_filler"])]
        if not candidates:
            candidates = list(sentences)
        if len(candidates) <= target_count:
            return sorted(candidates, key=lambda x: x["index"])

        selected: List[Dict[str, Any]] = []
        remaining = list(candidates)

        while remaining and len(selected) < target_count:
            best_item = None
            best_mmr = -1e9
            for item in remaining:
                rel = float(scores[item["index"]])
                item_toks = set(item["tokens"])
                max_sim = 0.0
                for sel in selected:
                    sel_toks = set(sel["tokens"])
                    if item_toks and sel_toks:
                        j = len(item_toks & sel_toks) / max(1, len(item_toks | sel_toks))
                        max_sim = max(max_sim, j)
                mmr = 0.75 * rel - 0.25 * max_sim
                if mmr > best_mmr:
                    best_mmr = mmr
                    best_item = item
            if best_item is None:
                break
            selected.append(best_item)
            remaining.remove(best_item)

        return sorted(selected, key=lambda x: x["index"])

    @classmethod
    def _build_chapters_from_segments(
        cls,
        segments: List[Dict[str, Any]],
        sentences: List[Dict[str, Any]],
        scores: np.ndarray,
        duration: float,
    ) -> List[Dict[str, Any]]:
        """Partitions transcript into coherent chronological chapters anchored to Whisper timestamps."""
        if not segments:
            return []

        n_segs = len(segments)
        max_dur = max(float(duration or 0.0), float(segments[-1].get("end", 0.0)))

        # Adaptive chapter count grounded in real length
        if max_dur <= 20 or n_segs <= 2:
            target_chapters = min(2, n_segs)
        elif max_dur <= 60 or n_segs <= 8:
            target_chapters = min(3, n_segs)
        elif max_dur <= 240:
            target_chapters = min(5, max(3, n_segs // 4))
        elif max_dur <= 900:
            target_chapters = min(7, max(4, n_segs // 8))
        else:
            target_chapters = min(10, max(5, n_segs // 15))

        if target_chapters <= 1:
            start_t = round(max(0.0, float(segments[0].get("start", 0.0))), 2)
            end_t = round(min(max_dur, float(segments[-1].get("end", max_dur))), 2)
            joined_text = " ".join(str(s.get("text", "")).strip() for s in segments).strip()
            topics, _ = cls._extract_topics_and_keywords(sentences, joined_text)
            return [{
                "title": topics[0] if topics else "Complete Overview",
                "start_time": start_t,
                "end_time": end_t,
                "summary": joined_text[:450],
            }]

        # Score split boundaries between consecutive segments using pause length + lexical topic shift
        boundary_scores: List[Tuple[int, float]] = []
        seg_tokens = [set(cls._tokenize(str(seg.get("text", "")))) for seg in segments]

        for i in range(1, n_segs):
            pause = max(0.0, float(segments[i].get("start", 0.0)) - float(segments[i - 1].get("end", 0.0)))
            left_toks = set().union(*seg_tokens[max(0, i - 2) : i])
            right_toks = set().union(*seg_tokens[i : min(n_segs, i + 2)])
            overlap = len(left_toks & right_toks) / max(1, len(left_toks | right_toks))
            shift_score = (1.0 - overlap) + min(1.5, pause * 0.4)
            # Boost natural discourse transitions
            txt_i = str(segments[i].get("text", "")).lower()
            if re.search(r"\b(step\s*(?:number\s*)?\d+|first|second|third|next|now|finally|when you)\b", txt_i):
                shift_score += 0.55
            boundary_scores.append((i, shift_score))

        # Greedy spread selection of (target_chapters - 1) split indices so chapters stay balanced
        min_gap_segs = max(1, n_segs // (target_chapters + 1))
        chosen_splits: List[int] = []
        for idx, _sc in sorted(boundary_scores, key=lambda x: x[1], reverse=True):
            if len(chosen_splits) >= target_chapters - 1:
                break
            if all(abs(idx - existing) >= min_gap_segs for existing in chosen_splits):
                chosen_splits.append(idx)

        # Fallback even split if greedy distance couldn't place enough boundaries
        if len(chosen_splits) < target_chapters - 1:
            step = n_segs / target_chapters
            chosen_splits = sorted({max(1, min(n_segs - 1, int(round(k * step)))) for k in range(1, target_chapters)})

        boundaries = [0] + sorted(chosen_splits) + [n_segs]
        chapters: List[Dict[str, Any]] = []

        for c_idx in range(len(boundaries) - 1):
            a, b = boundaries[c_idx], boundaries[c_idx + 1]
            chunk_segs = segments[a:b]
            if not chunk_segs:
                continue
            c_start = round(max(0.0, float(chunk_segs[0].get("start", 0.0))), 2)
            c_end = round(min(max_dur, float(chunk_segs[-1].get("end", c_start + 1.0))), 2)
            if c_end <= c_start:
                c_end = round(min(max_dur, c_start + 0.5), 2)

            chunk_text = " ".join(str(s.get("text", "")).strip() for s in chunk_segs).strip()
            chunk_sents = [s for s in sentences if s["start"] >= c_start - 0.1 and s["end"] <= c_end + 0.1 and not s["is_filler"]]
            if not chunk_sents:
                chunk_sents = [s for s in sentences if s["start"] >= c_start - 0.1 and s["end"] <= c_end + 0.1]

            # Derive chapter title strictly from real spoken phrases in this span
            step_match = re.search(r"\b(step|rule|tip)\s*(?:number\s*)?(\d+)\b", chunk_text, re.IGNORECASE)
            ch_topics, ch_kw = cls._extract_topics_and_keywords(chunk_sents, chunk_text)
            step_label = f"{step_match.group(1).title()} {step_match.group(2)}" if step_match else None
            if step_label and ch_topics:
                title = f"{step_label}: {ch_topics[0]}"
            elif step_label and ch_kw:
                title = f"{step_label}: {' '.join(k.title() for k in ch_kw[:2])}"
            elif ch_topics:
                title = ch_topics[0]
            elif ch_kw:
                title = " & ".join(k.title() for k in ch_kw[:2])
            else:
                first_words = " ".join(chunk_text.split()[:5]).rstrip(".,!?;:")
                title = first_words or f"Segment {c_idx + 1}"

            # Pick 1-2 highest-scoring non-filler sentences from within this chapter
            if chunk_sents:
                top_in_ch = sorted(chunk_sents, key=lambda s: float(scores[s["index"]]), reverse=True)[:2]
                top_in_ch.sort(key=lambda s: s["index"])
                ch_summary = " ".join(s["text"] for s in top_in_ch).strip()
            else:
                ch_summary = chunk_text[:320]

            chapters.append({
                "title": title,
                "start_time": c_start,
                "end_time": c_end,
                "summary": ch_summary,
            })

        return chapters

    @classmethod
    def _extract_important_moments(
        cls,
        sentences: List[Dict[str, Any]],
        scores: np.ndarray,
        duration: float,
    ) -> List[Dict[str, Any]]:
        """Identifies notable clickable moments grounded strictly in real sentences & timestamps."""
        substantive = [s for s in sentences if not s["is_filler"] and len(s["text"].split()) >= 4]
        if not substantive:
            substantive = [s for s in sentences if len(s["text"].split()) >= 2]
        if not substantive:
            return []

        max_dur = max(1.0, float(duration or 0.0))
        target_moments = 3 if max_dur < 45 else (4 if max_dur < 120 else (5 if max_dur < 360 else 7))
        min_time_spacing = max(2.0, max_dur / (target_moments * 1.8))

        ranked = sorted(substantive, key=lambda s: float(scores[s["index"]]), reverse=True)
        picked: List[Dict[str, Any]] = []
        for s in ranked:
            if all(abs(float(s["start"]) - float(p["start"])) >= min_time_spacing for p in picked):
                picked.append(s)
            if len(picked) >= target_moments:
                break

        # Ensure at least min(target_moments, len(substantive)) if spacing was tight
        if len(picked) < min(target_moments, len(substantive)):
            for s in ranked:
                if s not in picked:
                    picked.append(s)
                if len(picked) >= min(target_moments, len(substantive)):
                    break

        picked.sort(key=lambda s: float(s["start"]))
        moments: List[Dict[str, Any]] = []
        for s in picked:
            txt = s["text"]
            reason = "Key narrative takeaway"
            for pat, label in IMPORTANT_CUES:
                if re.search(pat, txt, re.IGNORECASE):
                    reason = label
                    break
            # Build short title from actual spoken words
            step_m = re.search(r"\b(step|rule|tip)\s*(?:number\s*)?(\d+)\b", txt, re.IGNORECASE)
            clean_toks = [t for t in cls._tokenize(txt) if t not in ("step", "number", "rule", "tip") and not t.isdigit()]
            if step_m and clean_toks:
                title_phrase = f"{step_m.group(1).title()} {step_m.group(2)}: {' '.join(clean_toks[:3]).title()}"
            else:
                words_clean = [w.strip(".,!?;:\"'") for w in txt.split()[:7]]
                title_phrase = " ".join(words_clean)
                if len(txt.split()) > 7:
                    title_phrase += "..."
            moments.append({
                "title": title_phrase,
                "timestamp": round(float(s["start"]), 2),
                "end_time": round(float(s["end"]), 2),
                "reason": reason,
                "quote": txt,
            })

        return moments

    @classmethod
    def _extract_action_items(cls, sentences: List[Dict[str, Any]]) -> List[str]:
        """Extracts genuine practical advice, steps, or tasks ONLY when present in the speech."""
        items: List[str] = []
        seen_norms = set()
        for s in sentences:
            if s["is_filler"] or len(s["text"].split()) < 4:
                continue
            txt = s["text"].strip()
            if any(re.search(pat, txt, re.IGNORECASE) for pat in ACTION_CUES):
                norm = re.sub(r"[^a-z0-9]", "", txt.lower())
                if norm not in seen_norms:
                    seen_norms.add(norm)
                    items.append(txt)
            if len(items) >= 8:
                break
        return items

    @classmethod
    def _summarize_with_local_nlp(
        cls,
        transcript_text: str,
        segments: List[Dict[str, Any]],
        duration: float,
        detected_language: str,
        summary_mode: str,
        summary_language: str,
    ) -> Dict[str, Any]:
        sentences = cls._build_timed_sentences(segments, transcript_text, duration)
        if not sentences:
            return {
                "short_summary": "",
                "detailed_summary": "",
                "key_points": [],
                "chapters": [],
                "important_moments": [],
                "action_items": [],
                "topics": [],
                "keywords": [],
            }

        scores = cls._score_sentences_textrank(sentences)

        # 1. Short Summary: 5-8 concise non-filler sentences (or all non-filler sentences for tiny clips)
        non_filler = [s for s in sentences if not s["is_filler"]]
        pool = non_filler if non_filler else sentences
        short_target = min(len(pool), max(5, min(8, len(pool))))
        short_selected = cls._mmr_select(pool, scores, target_count=short_target, exclude_fillers=True)
        short_summary = " ".join(s["text"] for s in short_selected).strip()

        # 2. Detailed Summary: Organize substantive sentences into readable topical paragraphs
        detailed_sents = [s for s in sentences if not s["is_filler"]]
        if len(detailed_sents) < 3:
            detailed_sents = sentences
        if len(detailed_sents) > 18:
            # Keep top 75% by rank in chronological order
            keep_n = min(30, max(12, int(len(detailed_sents) * 0.75)))
            detailed_sents = cls._mmr_select(detailed_sents, scores, target_count=keep_n, exclude_fillers=True)

        # Group into 2-5 coherent paragraphs
        para_count = 1 if len(detailed_sents) <= 2 else (2 if len(detailed_sents) <= 8 else (3 if len(detailed_sents) <= 16 else 4))
        chunk_size = max(1, math.ceil(len(detailed_sents) / para_count))
        paragraphs = []
        for i in range(0, len(detailed_sents), chunk_size):
            para = " ".join(s["text"] for s in detailed_sents[i : i + chunk_size]).strip()
            if para:
                paragraphs.append(para)
        detailed_summary = "\n\n".join(paragraphs)

        # 3. Key Points: Up to 8 highest-signal concise points
        kp_count = min(len(pool), 8 if len(pool) >= 8 else max(2, len(pool)))
        kp_selected = cls._mmr_select(pool, scores, target_count=kp_count, exclude_fillers=True)
        key_points = [s["text"] for s in kp_selected]

        # 4. Chapters, 5. Important Moments, 6. Action Items, 7. Topics & Keywords
        chapters = cls._build_chapters_from_segments(segments, sentences, scores, duration)
        important_moments = cls._extract_important_moments(sentences, scores, duration)
        action_items = cls._extract_action_items(sentences)
        topics, keywords = cls._extract_topics_and_keywords(sentences, transcript_text)

        return {
            "short_summary": short_summary,
            "detailed_summary": detailed_summary,
            "key_points": key_points,
            "chapters": chapters,
            "important_moments": important_moments,
            "action_items": action_items,
            "topics": topics,
            "keywords": keywords,
        }

    # =========================================================================
    # 4. ORCHESTRATED SUMMARIZATION WITH OLLAMA LOCAL + SQLITE CACHE
    # =========================================================================
    @classmethod
    def _lookup_analysis_cache(
        cls,
        owner_id: Optional[str],
        source_hash: Optional[str],
        requested_language: str,
        summary_mode: str,
        summary_language: str,
        model_name: str,
    ) -> Optional[Dict[str, Any]]:
        if not owner_id or not source_hash:
            return None
        try:
            from sqlalchemy import select
            from app.db.session import SyncSessionLocal
            from app.models.video_summary import VideoAnalysisCache

            owner_uuid = uuid.UUID(str(owner_id))
            with SyncSessionLocal() as db:
                stmt = (
                    select(VideoAnalysisCache)
                    .where(
                        VideoAnalysisCache.owner_id == owner_uuid,
                        VideoAnalysisCache.source_hash == source_hash,
                        VideoAnalysisCache.requested_language == requested_language,
                        VideoAnalysisCache.summary_mode == summary_mode,
                        VideoAnalysisCache.summary_language == summary_language,
                        VideoAnalysisCache.model_name == model_name,
                        VideoAnalysisCache.prompt_version == _SUMMARY_PROMPT_VERSION,
                    )
                    .order_by(VideoAnalysisCache.updated_at.desc())
                )
                row = db.execute(stmt).scalars().first()
                if row and isinstance(row.analysis_json, dict) and row.analysis_json.get("short_summary"):
                    return {
                        "analysis_json": dict(row.analysis_json),
                        "provider_used": row.provider_used,
                        "segments_json": list(row.segments_json or []),
                    }
        except Exception as exc:
            logger.warning("analysis_cache_lookup_skipped", error=str(exc))
        return None

    @classmethod
    def _save_analysis_cache(
        cls,
        owner_id: Optional[str],
        source_hash: Optional[str],
        requested_language: str,
        summary_mode: str,
        summary_language: str,
        provider_used: str,
        model_name: str,
        analysis_json: Dict[str, Any],
        segments_json: Optional[List[Dict[str, Any]]] = None,
    ) -> None:
        if not owner_id or not source_hash or not analysis_json.get("short_summary"):
            return
        try:
            from sqlalchemy import select
            from app.db.session import SyncSessionLocal
            from app.models.video_summary import VideoAnalysisCache

            owner_uuid = uuid.UUID(str(owner_id))
            with SyncSessionLocal() as db:
                stmt = select(VideoAnalysisCache).where(
                    VideoAnalysisCache.owner_id == owner_uuid,
                    VideoAnalysisCache.source_hash == source_hash,
                    VideoAnalysisCache.requested_language == requested_language,
                    VideoAnalysisCache.summary_mode == summary_mode,
                    VideoAnalysisCache.summary_language == summary_language,
                    VideoAnalysisCache.model_name == model_name,
                    VideoAnalysisCache.prompt_version == _SUMMARY_PROMPT_VERSION,
                )
                existing = db.execute(stmt).scalars().first()
                if existing:
                    existing.provider_used = provider_used
                    existing.analysis_json = analysis_json
                    if segments_json is not None:
                        existing.segments_json = segments_json
                else:
                    db.add(
                        VideoAnalysisCache(
                            owner_id=owner_uuid,
                            source_hash=source_hash,
                            requested_language=requested_language,
                            summary_mode=summary_mode,
                            summary_language=summary_language,
                            provider_used=provider_used,
                            model_name=model_name,
                            prompt_version=_SUMMARY_PROMPT_VERSION,
                            analysis_json=analysis_json,
                            segments_json=segments_json or [],
                        )
                    )
                db.commit()
        except Exception as exc:
            logger.warning("analysis_cache_save_skipped", error=str(exc))

    @classmethod
    async def generate_structured_summary_async(
        cls,
        transcript_text: str,
        segments: List[Dict[str, Any]],
        duration: float,
        detected_language: str,
        has_speech: bool,
        transcription_quality: str,
        transcription_warning: Optional[str],
        summary_mode: str = "short",
        summary_language: str = "Auto",
        provider_preference: str = "ollama",
        progress_callback: Optional[Callable[[int, str], None]] = None,
        cancel_check: Optional[Callable[[], bool]] = None,
        cancel_event: Optional[asyncio.Event] = None,
        event_callback: Optional[Callable[[Dict[str, Any]], None]] = None,
        owner_id: Optional[str] = None,
        source_hash: Optional[str] = None,
        requested_language: str = "auto",
        force_reanalyze: bool = False,
    ) -> Dict[str, Any]:
        """
        Async non-blocking entrypoint for FastAPI: runs Ollama via httpx.AsyncClient streaming
        with process-wide locking, separated model-init vs token generation tracking, and
        zero silent mock fallback.
        """
        word_count = len((transcript_text or "").split())
        if not has_speech or transcription_quality in ("silent_or_no_speech", "low_confidence_repetitive") or word_count < 4:
            warn_msg = (
                transcription_warning
                or "No clear spoken dialogue was detected in this file. Summary generation was skipped so no ungrounded content is invented."
            )
            return {
                "provider_used": "none (insufficient_speech)",
                "provider_notice": warn_msg,
                "transcription_warning": warn_msg,
                "short_summary": "",
                "detailed_summary": "",
                "key_points": [],
                "chapters": [],
                "important_moments": [],
                "action_items": [],
                "topics": [],
                "keywords": [],
            }

        quality_note = transcription_warning
        if word_count < 20 and not quality_note:
            quality_note = (
                f"Detected only a brief spoken excerpt ({word_count} words). "
                "The summary reflects only what was actually said."
            )

        if provider_preference == "local_nlp":
            nlp_result = await asyncio.to_thread(
                cls._summarize_with_local_nlp,
                transcript_text,
                segments,
                duration,
                detected_language,
                summary_mode,
                summary_language,
            )
            lang_note = ""
            if summary_language and summary_language.lower() not in ("auto", "original", "english"):
                lang_note = (
                    f" Note: Fallback Local NLP preserves the transcript language ({detected_language}); "
                    f"translation to {summary_language} requires Ollama Local LLM."
                )
            return {
                **nlp_result,
                "provider_used": "Fallback Local NLP (TextRank + TF-IDF — Not LLM)",
                "provider_notice": (
                    "Explicitly generated using the Fallback Local NLP extractive engine (TextRank + TF-IDF) without an LLM."
                    + lang_note
                ),
                "transcription_warning": quality_note,
            }

        configured_model = (getattr(settings, "OLLAMA_MODEL", "qwen2.5:3b") or "qwen2.5:3b").strip()
        mode = getattr(settings, "AI_PROVIDER_MODE", "local")

        if not force_reanalyze and owner_id and source_hash and provider_preference in ("ollama", "auto", "external_only"):
            cached = await asyncio.to_thread(
                cls._lookup_analysis_cache,
                owner_id,
                source_hash,
                requested_language,
                summary_mode,
                summary_language,
                configured_model,
            )
            if cached:
                logger.info("summarizer_ollama_cache_hit", source_hash=source_hash[:12], model=configured_model)
                return {
                    **cached["analysis_json"],
                    "provider_used": cached["provider_used"],
                    "provider_notice": f"Reused saved local Ollama analysis cache ({configured_model}).",
                    "transcription_warning": quality_note,
                    "reused_cached_analysis": True,
                }

        status = await asyncio.to_thread(cls.get_provider_status, True, True)
        sys_prompt, usr_prompt = cls._build_llm_prompts(
            transcript_text=transcript_text,
            segments=segments,
            duration=duration,
            detected_language=detected_language,
            summary_mode=summary_mode,
            summary_language=summary_language,
        )

        if mode == "local" or provider_preference in ("ollama", "auto"):
            probe = await asyncio.to_thread(cls._probe_ollama_info, True)
            if not probe["ok"]:
                raise ExternalProviderSetupError(
                    probe["message"],
                    setup_instructions=cls._build_ollama_setup_instructions(probe),
                )
            parsed, used_label = await cls._call_ollama_summarizer_async(
                sys_prompt,
                usr_prompt,
                duration,
                transcript_text=transcript_text,
                segments=segments,
                detected_language=detected_language,
                summary_mode=summary_mode,
                summary_language=summary_language,
                progress_callback=progress_callback,
                cancel_check=cancel_check,
                cancel_event=cancel_event,
                event_callback=event_callback,
            )
            await asyncio.to_thread(
                cls._save_analysis_cache,
                owner_id,
                source_hash,
                requested_language,
                summary_mode,
                summary_language,
                used_label,
                configured_model,
                parsed,
            )
            return {
                **parsed,
                "provider_used": used_label,
                "provider_notice": f"Generated 100% locally via {used_label} + Faster-Whisper Local (zero external billing).",
                "transcription_warning": quality_note,
            }

        try_order: List[str] = []
        if provider_preference in ("openai", "huggingface"):
            try_order = [provider_preference]
        else:
            if settings.AI_PROVIDER_MODE == "live" and settings.OPENAI_API_KEY:
                try_order.append("openai")
            if status.get("ollama_connected") and status.get("ollama_model_downloaded"):
                try_order.append("ollama")
            if settings.HF_TOKEN:
                try_order.append("huggingface")
            if os.environ.get("LLM_BASE_URL", "").strip():
                try_order.append("openai_compatible")

        failures: List[str] = []
        for pid in try_order:
            try:
                if pid == "openai":
                    parsed, used_label = await asyncio.to_thread(cls._call_openai_summarizer, sys_prompt, usr_prompt, duration)
                elif pid == "ollama":
                    parsed, used_label = await cls._call_ollama_summarizer_async(
                        sys_prompt,
                        usr_prompt,
                        duration,
                        transcript_text=transcript_text,
                        segments=segments,
                        detected_language=detected_language,
                        summary_mode=summary_mode,
                        summary_language=summary_language,
                        progress_callback=progress_callback,
                        cancel_check=cancel_check,
                        cancel_event=cancel_event,
                        event_callback=event_callback,
                    )
                elif pid == "huggingface":
                    parsed, used_label = await asyncio.to_thread(cls._call_huggingface_summarizer, sys_prompt, usr_prompt, duration)
                elif pid == "openai_compatible":
                    parsed, used_label = await asyncio.to_thread(cls._call_custom_openai_compatible, sys_prompt, usr_prompt, duration)
                else:
                    continue
                return {
                    **parsed,
                    "provider_used": used_label,
                    "provider_notice": None,
                    "transcription_warning": quality_note,
                }
            except ExternalProviderSetupError as p_err:
                failures.append(f"{pid}: {str(p_err)}")
            except Exception as exc:
                failures.append(f"{pid}: {str(exc)[:140]}")

        raise ExternalProviderSetupError(
            f"AI provider unavailable ({'; '.join(failures[:3]) or 'Ollama Local not running'}). Start Ollama and pull {configured_model}.",
            setup_instructions=status["setup_instructions"],
        )

    @classmethod
    def generate_structured_summary(
        cls,
        transcript_text: str,
        segments: List[Dict[str, Any]],
        duration: float,
        detected_language: str,
        has_speech: bool,
        transcription_quality: str,
        transcription_warning: Optional[str],
        summary_mode: str = "short",
        summary_language: str = "Auto",
        provider_preference: str = "ollama",
        progress_callback: Optional[Callable[[int, str], None]] = None,
        cancel_check: Optional[Callable[[], bool]] = None,
        owner_id: Optional[str] = None,
        source_hash: Optional[str] = None,
        requested_language: str = "auto",
        force_reanalyze: bool = False,
    ) -> Dict[str, Any]:
        """
        Generates structured outputs strictly from the verified transcript.
        Under AI_PROVIDER_MODE=local (default), runs Ollama Local LLM with zero billing
        and zero silent mock/fake fallback. Fallback Local NLP is only run when explicitly
        requested via `provider_preference='local_nlp'`.
        """
        return asyncio.run(
            cls.generate_structured_summary_async(
                transcript_text=transcript_text,
                segments=segments,
                duration=duration,
                detected_language=detected_language,
                has_speech=has_speech,
                transcription_quality=transcription_quality,
                transcription_warning=transcription_warning,
                summary_mode=summary_mode,
                summary_language=summary_language,
                provider_preference=provider_preference,
                progress_callback=progress_callback,
                cancel_check=cancel_check,
                owner_id=owner_id,
                source_hash=source_hash,
                requested_language=requested_language,
                force_reanalyze=force_reanalyze,
            )
        )

    # =========================================================================
    # 5. YOUTUBE VALIDATION, METADATA INSPECTION & SAFE PUBLIC DOWNLOAD
    # =========================================================================
    @classmethod
    def parse_youtube_video_id(cls, raw_url: str) -> str:
        """
        Strictly validates and extracts the 11-character YouTube video ID from standard
        youtube.com (watch, shorts, embed, live) and youtu.be URLs.
        Rejects non-YouTube domains and playlist-only URLs without a video ID.
        """
        text = (raw_url or "").strip()
        if not text:
            raise ValidationException("Please enter a YouTube video URL.")

        if not text.startswith(("http://", "https://")):
            text = "https://" + text

        parsed = urlparse(text)
        host = (parsed.netloc or "").lower().lstrip("www.")
        if host in ("m.youtube.com", "music.youtube.com", "youtube-nocookie.com"):
            host = "youtube.com"

        video_id: Optional[str] = None
        if host == "youtu.be":
            seg = [s for s in parsed.path.split("/") if s]
            if seg:
                video_id = seg[0]
        elif host == "youtube.com":
            qs = parse_qs(parsed.query)
            if "v" in qs and qs["v"]:
                video_id = qs["v"][0]
            else:
                parts = [s for s in parsed.path.split("/") if s]
                if len(parts) >= 2 and parts[0] in ("shorts", "embed", "live", "v"):
                    video_id = parts[1]
        else:
            raise ValidationException(
                "Unsupported URL. Please provide a valid youtube.com or youtu.be video link."
            )

        if not video_id or not re.match(r"^[A-Za-z0-9_-]{11}$", video_id):
            raise ValidationException(
                "Could not find a valid YouTube video ID in this URL (playlists or channel links without a video ID are not supported)."
            )
        return video_id

    @classmethod
    def _translate_yt_dlp_error(cls, exc: Exception, video_id: str) -> str:
        msg = str(exc) or ""
        low = msg.lower()
        if "private video" in low or "is private" in low:
            return f"This YouTube video ({video_id}) is private and cannot be accessed."
        if "members-only" in low or "join this channel" in low or "available to this channel's members" in low:
            return f"This YouTube video ({video_id}) is restricted to channel members and cannot be accessed."
        if "sign in to confirm your age" in low or "age-restricted" in low or "confirm your age" in low:
            return f"This YouTube video ({video_id}) is age-restricted or requires authentication and cannot be downloaded without signing in."
        if "sign in to confirm you're not a bot" in low or "sign in to confirm you’re not a bot" in low:
            return f"YouTube temporarily requested interactive verification for this video ({video_id}). Please try a different public video or upload the MP4 directly."
        if "drm" in low or "widevine" in low or "fairplay" in low:
            return f"This video ({video_id}) is DRM-protected and cannot be downloaded."
        if "premieres in" in low or "upcoming" in low or "live event will begin" in low:
            return f"This YouTube premiere or scheduled stream ({video_id}) has not started yet."
        if "not available in your country" in low or "geo-restricted" in low or "blocked it in your country" in low:
            return f"This YouTube video ({video_id}) is region-restricted or copyright-blocked in your location."
        if "video unavailable" in low or "has been removed" in low or "does not exist" in low:
            return f"This YouTube video ({video_id}) is unavailable or has been deleted."
        if "unsupported url" in low:
            return "This URL is not supported by yt-dlp."
        # Trim technical prefix
        cleaned = re.sub(r"^ERROR:\s*(?:\[[^\]]+\]\s*)?", "", msg).strip()
        return f"YouTube access failed ({video_id}): {cleaned[:240]}"

    @classmethod
    def inspect_youtube_url(cls, raw_url: str) -> Dict[str, Any]:
        """Validates YouTube URL and probes public metadata using yt-dlp (no download)."""
        video_id = cls.parse_youtube_video_id(raw_url)
        canonical_url = f"https://www.youtube.com/watch?v={video_id}"

        try:
            import yt_dlp
        except ImportError as imp_err:
            raise ExternalServiceException("yt-dlp is not installed on the backend server.") from imp_err

        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "skip_download": True,
            "noplaylist": True,
            "socket_timeout": 20,
            "http_headers": {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                ),
            },
        }
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(canonical_url, download=False)
        except Exception as exc:
            raise ValidationException(cls._translate_yt_dlp_error(exc, video_id)) from exc

        if not info:
            raise ValidationException(f"Could not retrieve metadata for YouTube video ({video_id}).")

        availability = str(info.get("availability") or "public").lower()
        if availability in ("private", "premium_only", "subscriber_only", "needs_auth"):
            raise ValidationException(
                f"This YouTube video is restricted ({availability.replace('_', ' ')}) and cannot be processed."
            )
        if info.get("is_live") and info.get("live_status") in ("is_live", "is_upcoming"):
            raise ValidationException(
                "Active live streams and upcoming premieres are not supported yet. Wait until the VOD finishes processing."
            )

        # Check DRM flag in formats
        formats = info.get("formats") or []
        if formats and all(f.get("has_drm") for f in formats if f.get("has_drm") is not None):
            if any(f.get("has_drm") for f in formats):
                raise ValidationException("This video uses DRM protection and cannot be downloaded or bypassed.")

        cache_dir = os.path.join(settings.UPLOAD_DIR, "cache")
        os.makedirs(cache_dir, exist_ok=True)
        cached_mp4 = os.path.join(cache_dir, f"yt_{video_id}.mp4")
        has_cached_dl = False
        cached_url = None
        if os.path.exists(cached_mp4) and os.path.getsize(cached_mp4) > 25000:
            try:
                probe = VideoEditorService.get_media_info(cached_mp4)
                if probe.get("duration", 0.0) > 0:
                    has_cached_dl = True
                    cached_url = f"/media/cache/yt_{video_id}.mp4"
            except Exception:
                has_cached_dl = False

        desc = str(info.get("description") or "").strip()
        if len(desc) > 280:
            desc = desc[:277].rstrip() + "..."

        result_meta = {
            "video_id": video_id,
            "canonical_url": canonical_url,
            "title": str(info.get("title") or f"YouTube Video ({video_id})").strip(),
            "thumbnail_url": info.get("thumbnail"),
            "duration": float(info.get("duration") or 0.0),
            "channel": info.get("uploader") or info.get("channel"),
            "upload_date": info.get("upload_date"),
            "view_count": info.get("view_count"),
            "description_preview": desc,
            "is_available": True,
            "has_cached_download": has_cached_dl,
            "cached_video_url": cached_url,
        }
        meta_path = os.path.join(cache_dir, f"yt_{video_id}.meta.json")
        try:
            with open(meta_path, "w", encoding="utf-8") as mf:
                json.dump(result_meta, mf, ensure_ascii=False)
        except Exception:
            pass
        return result_meta

    @classmethod
    def download_youtube_for_summary(
        cls,
        raw_url_or_id: str,
        progress_callback: Optional[Callable[[float, str], None]] = None,
        cancel_check: Optional[Callable[[], bool]] = None,
    ) -> Dict[str, Any]:
        """
        Inspects and downloads a permitted public YouTube video using yt-dlp + FFmpeg
        to `uploads/cache/yt_{video_id}.mp4` so it plays directly in browsers and enters
        the same Faster-Whisper + FFmpeg pipeline as uploaded files.
        """
        if re.match(r"^[A-Za-z0-9_-]{11}$", (raw_url_or_id or "").strip()):
            canonical_url = f"https://www.youtube.com/watch?v={raw_url_or_id.strip()}"
        else:
            canonical_url = raw_url_or_id

        video_id = cls.parse_youtube_video_id(canonical_url)
        cache_dir = os.path.join(settings.UPLOAD_DIR, "cache")
        os.makedirs(cache_dir, exist_ok=True)
        target_mp4 = os.path.join(cache_dir, f"yt_{video_id}.mp4")
        meta_path = os.path.join(cache_dir, f"yt_{video_id}.meta.json")

        # Validate existing local MP4 + cached metadata BEFORE hitting YouTube over the network
        if os.path.exists(target_mp4) and os.path.getsize(target_mp4) > 25000:
            try:
                probe = VideoEditorService.get_media_info(target_mp4)
                if probe.get("duration", 0.0) > 0 and (probe.get("has_video") or probe.get("has_audio")):
                    cached_meta: Optional[Dict[str, Any]] = None
                    if os.path.exists(meta_path):
                        try:
                            with open(meta_path, "r", encoding="utf-8") as mf:
                                cached_meta = json.load(mf)
                        except Exception:
                            cached_meta = None
                    if cached_meta is None:
                        cached_meta = cls.inspect_youtube_url(canonical_url)
                    logger.info("summarizer_youtube_cache_hit", video_id=video_id, path=target_mp4)
                    return {
                        "video_id": video_id,
                        "canonical_url": cached_meta.get("canonical_url") or f"https://www.youtube.com/watch?v={video_id}",
                        "title": cached_meta.get("title") or f"YouTube Video ({video_id})",
                        "thumbnail_url": cached_meta.get("thumbnail_url"),
                        "channel": cached_meta.get("channel"),
                        "duration": float(probe.get("duration") or cached_meta.get("duration") or 0.0),
                        "file_path": os.path.abspath(target_mp4),
                        "video_url": f"/media/cache/yt_{video_id}.mp4",
                        "file_name": f"{cached_meta.get('title') or video_id}.mp4",
                        "from_cache": True,
                    }
            except Exception:
                pass

        meta = cls.inspect_youtube_url(canonical_url)

        import yt_dlp

        ffmpeg_bin = imageio_ffmpeg.get_ffmpeg_exe()
        ffmpeg_dir = os.path.dirname(ffmpeg_bin)
        ffmpeg_target = os.path.join(ffmpeg_dir, "ffmpeg.exe" if os.name == "nt" else "ffmpeg")
        if not os.path.exists(ffmpeg_target):
            try:
                shutil.copyfile(ffmpeg_bin, ffmpeg_target)
            except Exception:
                pass

        def _hook(d: Dict[str, Any]):
            if cancel_check and cancel_check():
                raise RuntimeError("CANCELLED_BY_USER")
            st = d.get("status")
            if st == "downloading" and progress_callback:
                total = float(d.get("total_bytes") or d.get("total_bytes_estimate") or 0.0)
                dl = float(d.get("downloaded_bytes") or 0.0)
                pct = (dl / total * 100.0) if total > 0 else 0.0
                mb = dl / (1024 * 1024)
                progress_callback(pct, f"Downloading YouTube video... {pct:.0f}% ({mb:.1f} MB)")
            elif st == "finished" and progress_callback:
                progress_callback(100.0, "Finalizing MP4 video and audio streams...")

        outtmpl = os.path.join(cache_dir, f"yt_{video_id}.%(ext)s")
        # Clean leftover part/temp files before starting
        for f_exist in os.listdir(cache_dir):
            if f_exist.startswith(f"yt_{video_id}") and f_exist.endswith(".part"):
                try:
                    os.remove(os.path.join(cache_dir, f_exist))
                except Exception:
                    pass

        ydl_opts = {
            # Prefer browser-safe H.264/AVC1 + M4A AAC <= 720p/1080p for fast transcription + universal HTML5 playback
            "format": (
                "bestvideo[vcodec^=avc1][height<=1080]+bestaudio[ext=m4a]/"
                "bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]/"
                "best[ext=mp4][height<=1080]/best"
            ),
            "outtmpl": outtmpl,
            "ffmpeg_location": ffmpeg_dir,
            "merge_output_format": "mp4",
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "retries": 3,
            "fragment_retries": 3,
            "socket_timeout": 25,
            "progress_hooks": [_hook],
            "http_headers": {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                ),
            },
        }

        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                ydl.download([meta["canonical_url"]])
        except Exception as dl_exc:
            if "CANCELLED_BY_USER" in str(dl_exc):
                raise InterruptedError("YouTube download cancelled by user.") from dl_exc
            # Fallback format attempt if strict mp4/avc1 pair unavailable
            try:
                fb_opts = {
                    "format": "best",
                    "outtmpl": outtmpl,
                    "ffmpeg_location": ffmpeg_dir,
                    "merge_output_format": "mp4",
                    "quiet": True,
                    "no_warnings": True,
                    "noplaylist": True,
                    "progress_hooks": [_hook],
                }
                with yt_dlp.YoutubeDL(fb_opts) as ydl_fb:
                    ydl_fb.download([meta["canonical_url"]])
            except Exception as fb_exc:
                if "CANCELLED_BY_USER" in str(fb_exc):
                    raise InterruptedError("YouTube download cancelled by user.") from fb_exc
                raise ExternalServiceException(cls._translate_yt_dlp_error(fb_exc, video_id)) from fb_exc

        resolved_path = None
        if os.path.exists(target_mp4) and os.path.getsize(target_mp4) > 10000:
            resolved_path = target_mp4
        else:
            for cand in os.listdir(cache_dir):
                cand_full = os.path.join(cache_dir, cand)
                if cand.startswith(f"yt_{video_id}") and not cand.endswith(".part") and os.path.getsize(cand_full) > 10000:
                    if cand.endswith(".mp4"):
                        resolved_path = cand_full
                        break
                    subprocess.run(
                        [ffmpeg_bin, "-y", "-i", cand_full, "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", target_mp4],
                        capture_output=True,
                    )
                    if os.path.exists(target_mp4) and os.path.getsize(target_mp4) > 10000:
                        resolved_path = target_mp4
                        break
                    resolved_path = cand_full
                    break

        if not resolved_path or not os.path.exists(resolved_path):
            raise ExternalServiceException(f"YouTube download completed but no playable file was saved for {video_id}.")

        probe = VideoEditorService.get_media_info(resolved_path)
        rel_name = os.path.basename(resolved_path)
        return {
            "video_id": video_id,
            "canonical_url": meta["canonical_url"],
            "title": meta["title"],
            "thumbnail_url": meta.get("thumbnail_url"),
            "channel": meta.get("channel"),
            "duration": float(probe.get("duration") or meta.get("duration") or 0.0),
            "file_path": os.path.abspath(resolved_path),
            "video_url": f"/media/cache/{rel_name}",
            "file_name": f"{meta['title']}.mp4",
            "from_cache": False,
        }

    # =========================================================================
    # 6. COHERENT KEY-SEGMENT SELECTION FOR SUMMARIZED VIDEO / AUDIO
    # =========================================================================
    @classmethod
    def _select_sentence_indices_with_ollama(
        cls,
        sentences: List[Dict[str, Any]],
        effective_target: float,
        duration: float,
        chapters: List[Dict[str, Any]],
    ) -> Tuple[set[int], Dict[int, str]]:
        """
        Uses Ollama local LLM to rank & pick the highest-information sentence indices
        across the video timeline so summarized video clips follow the written narrative
        without repeating filler or mid-sentence cutoffs.
        """
        probe = cls._probe_ollama_info(force=False)
        if not probe.get("ok") or not probe.get("matched_model"):
            return set(), {}

        non_filler = [s for s in sentences if not s.get("is_filler")]
        pool = non_filler if non_filler else sentences
        if not pool:
            return set(), {}

        # Sample uniformly if very long so prompt fits comfortably within num_ctx
        step = max(1, math.ceil(len(pool) / 90))
        sampled = pool[::step]

        line_items: List[str] = []
        total_chars = 0
        for s in sampled:
            dur_s = round(max(0.5, float(s["end"]) - float(s["start"])), 1)
            snippet = str(s["text"]).strip()
            if len(snippet) > 160:
                snippet = snippet[:157] + "..."
            entry = f"[{s['index']}] ({format_timestamp(s['start'])}, {dur_s}s): {snippet}"
            if total_chars + len(entry) > 3300:
                break
            line_items.append(entry)
            total_chars += len(entry) + 1

        if not line_items:
            return set(), {}

        chap_hint = ", ".join(str(c.get("title", "")).strip() for c in (chapters or [])[:8] if c.get("title"))
        sys_p = (
            "You select the most informative sentence IDs to assemble a short summarized highlight video. "
            "Return ONLY valid JSON: "
            '{"selected_indices": [int, ...], "reasons": {"<id>": "short 4-8 word reason"}}. '
            "Rules: Pick high-signal core ideas in chronological order covering beginning, middle, and conclusion; "
            "skip filler/small talk; target roughly the requested seconds without repetition."
        )
        usr_p = (
            f"Source Duration: {round(duration, 1)}s | Target Summarized Video Duration: ~{round(effective_target, 1)}s\n"
            + (f"Main Chapters: {chap_hint}\n" if chap_hint else "")
            + "Indexed Transcript Sentences:\n"
            + "\n".join(line_items)
        )

        try:
            raw = cls._call_ollama_chat_raw(
                sys_p,
                usr_p,
                probe["matched_model"],
                probe["base_url"],
                max_tokens=700,
            )
            data = cls._extract_json_dict(raw)
            valid_ids = {int(s["index"]) for s in sentences}
            chosen_ids = {
                int(x) for x in (data.get("selected_indices") or [])
                if str(x).lstrip("-").isdigit() and int(x) in valid_ids
            }
            reasons_raw = data.get("reasons") or {}
            reasons: Dict[int, str] = {}
            if isinstance(reasons_raw, dict):
                for k, v in reasons_raw.items():
                    if str(k).lstrip("-").isdigit() and int(k) in valid_ids and str(v).strip():
                        reasons[int(k)] = str(v).strip()[:80]
            return chosen_ids, reasons
        except Exception as exc:
            logger.warning("ollama_segment_selection_fallback", error=str(exc))
            return set(), {}

    @classmethod
    def select_summary_segments(
        cls,
        segments: List[Dict[str, Any]],
        transcript_text: str,
        duration: float,
        chapters: List[Dict[str, Any]],
        important_moments: List[Dict[str, Any]],
        target_duration_seconds: float = 60.0,
        use_ollama: bool = False,
        key_points: Optional[List[str]] = None,
    ) -> Tuple[List[Dict[str, Any]], float]:
        """
        Selects cohesive, chronological spoken segments consistent with the written
        summary's chapters, important moments, and key points — reusing already
        completed transcript analysis without firing an extra heavy LLM call.
        Returns `(selected_segments, effective_target_seconds)`.
        """
        src_dur = max(0.0, float(duration or 0.0))
        if src_dur <= 0.0 and segments:
            src_dur = max(0.0, float(segments[-1].get("end", 0.0)))
        if src_dur <= 0.5 or not segments:
            return [], float(target_duration_seconds)

        sentences = cls._build_timed_sentences(segments, transcript_text, src_dur)
        if not sentences:
            return [], float(target_duration_seconds)

        scores = cls._score_sentences_textrank(sentences)

        req_target = max(5.0, float(target_duration_seconds or 60.0))
        if src_dur <= req_target:
            effective_target = max(min(src_dur, 6.0), round(src_dur * 0.65, 1))
        else:
            effective_target = min(req_target, round(src_dur * 0.88, 1))

        # Only call Ollama explicitly if requested AND no LLM analysis metadata exists yet
        ollama_chosen_ids: set[int] = set()
        ollama_reasons: Dict[int, str] = {}
        has_existing_llm_analysis = bool(chapters or important_moments or key_points)
        if use_ollama and not has_existing_llm_analysis and getattr(settings, "AI_PROVIDER_MODE", "local") == "local":
            ollama_chosen_ids, ollama_reasons = cls._select_sentence_indices_with_ollama(
                sentences=sentences,
                effective_target=effective_target,
                duration=src_dur,
                chapters=chapters or [],
            )
            for idx in ollama_chosen_ids:
                if 0 <= idx < len(scores):
                    scores[idx] += 0.85

        # Reuse written summary analysis directly: boost sentences near Important Moments,
        # matching Key Points tokens, or matching Chapter quotes/summaries!
        moment_items = important_moments or []
        keypoint_tokens = set(cls._tokenize(" ".join(str(kp) for kp in (key_points or []))))
        for idx, sent in enumerate(sentences):
            if sent["is_filler"]:
                continue
            mid = 0.5 * (float(sent["start"]) + float(sent["end"]))
            s_toks = set(sent.get("tokens") or [])
            s_lower = sent["text"].lower()

            for m in moment_items:
                mt = float(m.get("timestamp", -999))
                me = float(m.get("end_time") or mt)
                quote = str(m.get("quote") or "").strip().lower()
                if (mt - 2.5 <= mid <= me + 2.5) or (len(quote) >= 8 and quote[:24] in s_lower):
                    scores[idx] += 0.65
                    reason_txt = str(m.get("reason") or m.get("title") or "").strip()
                    if reason_txt and idx not in ollama_reasons:
                        ollama_reasons[idx] = reason_txt[:80]
                    break

            if keypoint_tokens and s_toks:
                overlap = len(s_toks & keypoint_tokens) / max(1, len(s_toks))
                scores[idx] += min(0.45, overlap * 0.8)

        # Map each sentence to a chapter (topic label + diversity coverage)
        sent_chapter_idx: Dict[int, int] = {}
        for idx, sent in enumerate(sentences):
            mid = 0.5 * (float(sent["start"]) + float(sent["end"]))
            best_c = 0
            for c_i, ch in enumerate(chapters or []):
                if float(ch.get("start_time", 0)) - 0.5 <= mid <= float(ch.get("end_time", 0)) + 0.5:
                    best_c = c_i
                    break
            sent_chapter_idx[idx] = best_c

        # Build candidate sentence units with natural duration spans
        non_filler = [s for s in sentences if not s["is_filler"]]
        candidates = non_filler if non_filler else sentences

        def span_len(s_item: Dict[str, Any]) -> float:
            return max(1.2, float(s_item["end"]) - float(s_item["start"]) + 0.35)

        chosen: List[Dict[str, Any]] = []
        covered_chapters: set = set()
        used_time = 0.0
        remaining = list(candidates)

        # Phase 1: Pick 1 highest-scoring sentence from each chapter to ensure full topic coverage
        if chapters and effective_target >= 10.0:
            for c_i in range(len(chapters)):
                ch_cands = [s for s in remaining if sent_chapter_idx.get(s["index"]) == c_i]
                if not ch_cands:
                    continue
                best_in_ch = max(ch_cands, key=lambda s: float(scores[s["index"]]))
                est_d = span_len(best_in_ch)
                if used_time + est_d <= effective_target * 1.08 or len(chosen) == 0:
                    chosen.append(best_in_ch)
                    covered_chapters.add(c_i)
                    remaining.remove(best_in_ch)
                    used_time += est_d

        # Phase 2: Cohesive passage expansion around high-value anchors
        # Instead of chopping long videos into 50+ micro 2s jump cuts, prefer adjacent sentences
        # near existing anchors so highlights play as natural, coherent thoughts and render fast.
        sent_pos_map = {s["index"]: s for s in sentences}
        max_cohesive_segments = 14 if src_dur >= 90.0 else 10

        while remaining and used_time < effective_target * 0.96:
            chosen_indices = {c["index"] for c in chosen}
            best_s = None
            best_val = -1e9
            for s in remaining:
                est_d = span_len(s)
                if used_time + est_d > effective_target * 1.15 and len(chosen) >= 1:
                    continue
                rel = float(scores[s["index"]])
                s_toks = set(s["tokens"])
                max_sim = 0.0
                adjacent_bonus = 0.0
                for c in chosen:
                    gap = min(
                        abs(float(s["start"]) - float(c["end"])),
                        abs(float(c["start"]) - float(s["end"])),
                    )
                    idx_dist = abs(s["index"] - c["index"])
                    if gap <= 3.5 or idx_dist == 1:
                        adjacent_bonus = max(adjacent_bonus, 0.42 if len(chosen) >= max_cohesive_segments * 0.6 else 0.20)
                    elif idx_dist == 2 and gap <= 6.5:
                        adjacent_bonus = max(adjacent_bonus, 0.24)
                    elif s_toks and c["tokens"]:
                        c_toks = set(c["tokens"])
                        j = len(s_toks & c_toks) / max(1, len(s_toks | c_toks))
                        max_sim = max(max_sim, j)

                # Once we already have enough distinct anchors, favor extending existing spans
                # instead of fracturing the timeline into dozens of 2-second jump cuts.
                new_cut_penalty = -0.55 if (len(chosen) >= max_cohesive_segments and adjacent_bonus == 0.0) else 0.0

                chap_bonus = 0.18 if sent_chapter_idx.get(s["index"]) not in covered_chapters else 0.0
                val = 0.75 * rel + chap_bonus + adjacent_bonus + new_cut_penalty - 0.26 * max_sim
                if val > best_val:
                    best_val = val
                    best_s = s
            if best_s is None:
                break
            chosen.append(best_s)
            covered_chapters.add(sent_chapter_idx.get(best_s["index"], 0))
            remaining.remove(best_s)
            used_time += span_len(best_s)

        if not chosen:
            chosen = [max(candidates, key=lambda s: float(scores[s["index"]]))]

        # Sort strictly in chronological order and pad/merge nearby segments so speech never cuts abruptly
        chosen.sort(key=lambda s: float(s["start"]))
        raw_intervals: List[Dict[str, Any]] = []
        for s in chosen:
            pad_before = 0.18
            pad_after = 0.24
            st = round(max(0.0, float(s["start"]) - pad_before), 2)
            et = round(min(src_dur, float(s["end"]) + pad_after), 2)
            if et - st < 1.0:
                et = round(min(src_dur, st + 1.2), 2)
            c_idx = sent_chapter_idx.get(s["index"], 0)
            ch_obj = chapters[c_idx] if (chapters and 0 <= c_idx < len(chapters)) else None
            ch_title = ch_obj.get("title", "Core Highlight") if ch_obj else "Core Highlight"

            # Find human-friendly reason (Ollama explanation first, then cue heuristics)
            reason = ollama_reasons.get(s["index"], "")
            if not reason:
                reason = "High-value insight"
                for pat, lbl in IMPORTANT_CUES:
                    if re.search(pat, s["text"], re.IGNORECASE):
                        reason = lbl
                        break

            raw_intervals.append({
                "start_time": st,
                "end_time": et,
                "topic": ch_title,
                "reason": reason,
                "texts": [s["text"]],
                "scores": [float(scores[s["index"]])],
            })

        # Merge intervals separated by short pauses to create smooth multi-sentence summary clips
        merge_gap = 2.6 if src_dur >= 90.0 else 1.4
        merged: List[Dict[str, Any]] = []
        for item in raw_intervals:
            if merged and item["start_time"] - merged[-1]["end_time"] <= merge_gap:
                prev = merged[-1]
                prev["end_time"] = max(prev["end_time"], item["end_time"])
                prev["texts"].extend(item["texts"])
                prev["scores"].extend(item["scores"])
            else:
                merged.append(item)

        # Safety cap on total cut count for very long videos while preserving highest-value spans
        if len(merged) > 16:
            scored_indexed = sorted(
                enumerate(merged),
                key=lambda kv: (sum(kv[1]["scores"]) / max(1, len(kv[1]["scores"]))) * min(2.0, max(0.8, (kv[1]["end_time"] - kv[1]["start_time"]) / 5.0)),
                reverse=True,
            )[:16]
            keep_ids = {idx for idx, _ in scored_indexed}
            merged = [m for idx, m in enumerate(merged) if idx in keep_ids]

        final_segments: List[Dict[str, Any]] = []
        for i, m in enumerate(merged):
            dur = round(max(0.5, m["end_time"] - m["start_time"]), 2)
            excerpt = " ".join(m["texts"]).strip()
            words_clean = [w.strip(".,!?;:\"'") for w in excerpt.split()[:6]]
            short_title = " ".join(words_clean) + ("..." if len(excerpt.split()) > 6 else "")
            avg_score = round(min(100.0, (sum(m["scores"]) / max(1, len(m["scores"]))) * 75.0), 1)
            final_segments.append({
                "id": f"seg-{i+1}",
                "start_time": m["start_time"],
                "end_time": m["end_time"],
                "duration": dur,
                "title": short_title or m["topic"],
                "topic": m["topic"],
                "reason": m["reason"],
                "excerpt": excerpt,
                "score": avg_score,
                "included": True,
            })

        return final_segments, effective_target

    # =========================================================================
    # 7. FFMPEG SUMMARIZED VIDEO & AUDIO RENDERER
    # =========================================================================
    @classmethod
    def _build_remapped_subtitles(
        cls,
        segments_to_render: List[Dict[str, Any]],
        transcript_segments: List[Dict[str, Any]],
        crossfade_sec: float = 0.0,
    ) -> List[Dict[str, Any]]:
        """Maps original Whisper transcript timestamps onto the condensed timeline accurately."""
        mapped: List[Dict[str, Any]] = []
        cursor = 0.0

        for idx, sel in enumerate(segments_to_render):
            s0 = float(sel["start_time"])
            s1 = float(sel["end_time"])
            seg_len = max(0.5, s1 - s0)
            seg_offset = cursor - (crossfade_sec if idx > 0 else 0.0)
            seg_offset = max(0.0, seg_offset)

            for tr in transcript_segments or []:
                tr_start = float(tr.get("start", 0.0))
                tr_end = float(tr.get("end", 0.0))
                txt = str(tr.get("text", "")).strip()
                if not txt or tr_end <= s0 or tr_start >= s1:
                    continue

                ov_start = max(s0, tr_start)
                ov_end = min(s1, tr_end)
                if ov_end - ov_start < 0.15:
                    continue

                new_start = round(seg_offset + (ov_start - s0), 2)
                new_end = round(seg_offset + (ov_end - s0), 2)

                remapped_words = []
                for w in tr.get("words") or []:
                    ws = float(w.get("start", 0.0))
                    we = float(w.get("end", 0.0))
                    if we <= s0 or ws >= s1:
                        continue
                    remapped_words.append({
                        "word": str(w.get("word", "")).strip(),
                        "start": round(seg_offset + (max(s0, ws) - s0), 2),
                        "end": round(seg_offset + (min(s1, we) - s0), 2),
                    })

                mapped.append({
                    "start": new_start,
                    "end": max(new_start + 0.35, new_end),
                    "text": txt,
                    "words": remapped_words,
                })

            cursor = seg_offset + seg_len

        return mapped

    @classmethod
    def _generate_summarizer_ass_subtitles(
        cls,
        subtitles: List[Dict[str, Any]],
        frame_w: int = 1280,
        frame_h: int = 720,
        style: str = "clean",
    ) -> str:
        """
        Generates an aspect-ratio-aware ASS subtitle file aligned cleanly to
        the rendered summarized video dimensions (`frame_w x frame_h`).
        """
        out_dir = os.path.join(settings.UPLOAD_DIR, "subtitles")
        os.makedirs(out_dir, exist_ok=True)
        ass_path = os.path.join(out_dir, f"sum_cap_{uuid.uuid4().hex[:10]}.ass")

        short_side = min(frame_w, frame_h)
        is_portrait = frame_h > frame_w
        if style == "hormozi":
            font_name = "Arial Black"
            font_size = max(24, int(short_side * (0.044 if is_portrait else 0.052)))
            primary = "&H00FFFFFF"
            secondary = "&H0000FF66"
            outline = "&H00000000"
            back = "&H90000000"
            border_style = 3
            outline_w = 4.0
            uppercase = True
        elif style == "minimal":
            font_name = "Arial"
            font_size = max(20, int(short_side * 0.038))
            primary = "&H00FFFFFF"
            secondary = "&H00E0E0E0"
            outline = "&H00000000"
            back = "&H80000000"
            border_style = 3
            outline_w = 1.5
            uppercase = False
        else:  # clean
            font_name = "Arial"
            font_size = max(22, int(short_side * (0.040 if is_portrait else 0.046)))
            primary = "&H00FFFFFF"
            secondary = "&H0038BDF8"
            outline = "&H00101420"
            back = "&HA00B1020"
            border_style = 3
            outline_w = 2.5
            uppercase = False

        margin_lr = max(36, int(frame_w * 0.06))
        margin_v = max(36, int(frame_h * (0.08 if is_portrait else 0.06)))

        header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {frame_w}
PlayResY: {frame_h}
WrapStyle: 1
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Main,{font_name},{font_size},{primary},{secondary},{outline},{back},-1,0,0,0,100,100,0,0,{border_style},{outline_w},1.0,2,{margin_lr},{margin_lr},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""

        def fmt_time(t: float) -> str:
            t = max(0.0, t)
            h = int(t // 3600)
            m = int((t % 3600) // 60)
            s = int(t % 60)
            cs = min(99, int(round((t - int(t)) * 100)))
            return f"{h}:{m:02d}:{s:02d}.{cs:02d}"

        events: List[str] = []
        for sub in subtitles:
            s_start = max(0.0, float(sub.get("start", 0.0)))
            s_end = max(s_start + 0.35, float(sub.get("end", s_start + 0.5)))
            raw_txt = str(sub.get("text", "")).strip()
            if not raw_txt:
                continue
            safe_txt = raw_txt.replace("{", "(").replace("}", ")").replace("\n", " ")
            if uppercase:
                safe_txt = safe_txt.upper()
            events.append(f"Dialogue: 0,{fmt_time(s_start)},{fmt_time(s_end)},Main,,0,0,0,,{safe_txt}")

        with open(ass_path, "w", encoding="utf-8") as f:
            f.write(header + "\n".join(events) + "\n")
        return ass_path

    @classmethod
    def render_summarized_media(
        cls,
        source_path: str,
        media_type: str,
        selected_segments: List[Dict[str, Any]],
        transcript_segments: List[Dict[str, Any]],
        title: str = "Video Summary",
        target_aspect: str = "original",
        transition: str = "crossfade",
        burn_subtitles: bool = True,
        subtitle_style: str = "clean",
        generate_video_from_audio: bool = False,
        progress_callback: Optional[Callable[[int, str], None]] = None,
    ) -> Dict[str, Any]:
        """
        Merges selected important segments via FFmpeg into a shorter playable MP4
        (or summarized MP3 audio + optional visual-background captioned MP4 for audio inputs)
        with synchronized timeline subtitles and optional crossfades.
        """
        active_segs = [s for s in (selected_segments or []) if s.get("included", True) and float(s.get("end_time", 0)) > float(s.get("start_time", 0)) + 0.2]
        if not active_segs:
            return {
                "summarized_video_url": None,
                "summarized_audio_url": None,
                "summarized_duration_seconds": 0.0,
                "video_status": "not_generated",
                "video_error": "No included segments available to render.",
            }

        local_input = VideoEditorService.resolve_media_path(source_path)
        info = VideoEditorService.get_media_info(local_input)
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        out_dir = os.path.join(settings.UPLOAD_DIR, "summarized")
        os.makedirs(out_dir, exist_ok=True)
        work_id = uuid.uuid4().hex[:10]
        temp_dir = os.path.join(out_dir, f"tmp_{work_id}")
        os.makedirs(temp_dir, exist_ok=True)

        is_audio_only = (media_type == "audio") or (not info.get("has_video", False))

        # Decide whether crossfade can apply cleanly (capped at <= 6 segments so CPU Windows never OOMs)
        min_seg_dur = min(max(0.2, float(s["end_time"]) - float(s["start_time"])) for s in active_segs)
        use_crossfade = (
            transition == "crossfade"
            and len(active_segs) >= 2
            and len(active_segs) <= 6
            and min_seg_dur >= 1.4
        )
        fade_sec = 0.35 if use_crossfade else 0.0

        try:
            if is_audio_only:
                # -------------------------------------------------------------
                # AUDIO-ONLY INPUT: Always produce a real summarized MP3 audio
                # + optionally create a captioned visual-background MP4!
                # -------------------------------------------------------------
                seg_audio_paths: List[str] = []
                for idx, seg in enumerate(active_segs):
                    if progress_callback:
                        progress_callback(int(10 + (idx / len(active_segs)) * 45), f"Extracting audio segment {idx + 1}/{len(active_segs)}...")
                    st = float(seg["start_time"])
                    dur = max(0.5, float(seg["end_time"]) - st)
                    seg_out = os.path.join(temp_dir, f"aseg_{idx:03d}.wav")
                    cmd = [
                        ffmpeg, "-y",
                        "-ss", f"{st:.3f}",
                        "-i", local_input,
                        "-t", f"{dur:.3f}",
                        "-vn",
                        "-ar", "48000",
                        "-ac", "2",
                        "-c:a", "pcm_s16le",
                        seg_out,
                    ]
                    res = subprocess.run(cmd, capture_output=True, text=True)
                    if res.returncode != 0 or not os.path.exists(seg_out):
                        raise ExternalServiceException(f"FFmpeg audio segment trim failed: {res.stderr[-240:]}")
                    seg_audio_paths.append(seg_out)

                if progress_callback:
                    progress_callback(65, "Merging summarized audio segments...")

                audio_out_name = f"sum_audio_{work_id}.mp3"
                audio_out_path = os.path.join(out_dir, audio_out_name)

                if len(seg_audio_paths) == 1:
                    subprocess.run(
                        [ffmpeg, "-y", "-i", seg_audio_paths[0], "-c:a", "libmp3lame", "-q:a", "2", audio_out_path],
                        check=True, capture_output=True,
                    )
                elif use_crossfade:
                    cmd = [ffmpeg, "-y"]
                    for p in seg_audio_paths:
                        cmd.extend(["-i", p])
                    filters = []
                    last_a = "[0:a]"
                    for i in range(1, len(seg_audio_paths)):
                        out_lbl = f"[a{i}]" if i < len(seg_audio_paths) - 1 else "[aout]"
                        filters.append(f"{last_a}[{i}:a]acrossfade=d={fade_sec:.2f}:c1=tri:c2=tri{out_lbl}")
                        last_a = out_lbl
                    cmd.extend(["-filter_complex", ";".join(filters), "-map", "[aout]", "-c:a", "libmp3lame", "-q:a", "2", audio_out_path])
                    res = subprocess.run(cmd, capture_output=True, text=True)
                    if res.returncode != 0 or not os.path.exists(audio_out_path):
                        use_crossfade = False
                        fade_sec = 0.0

                if len(seg_audio_paths) > 1 and not os.path.exists(audio_out_path):
                    concat_txt = os.path.join(temp_dir, "aconcat.txt")
                    with open(concat_txt, "w", encoding="utf-8") as cf:
                        for p in seg_audio_paths:
                            cf.write("file '" + p.replace("\\", "/").replace("'", "'\\''") + "'\n")
                    res = subprocess.run(
                        [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", concat_txt, "-c:a", "libmp3lame", "-q:a", "2", audio_out_path],
                        capture_output=True, text=True,
                    )
                    if res.returncode != 0 or not os.path.exists(audio_out_path):
                        raise ExternalServiceException(f"FFmpeg audio merge failed: {res.stderr[-240:]}")

                audio_info = VideoEditorService.get_media_info(audio_out_path)
                final_dur = float(audio_info.get("duration") or 0.0)
                summarized_audio_url = f"/media/summarized/{audio_out_name}"
                summarized_video_url = None

                # Optional video with live waveform visual background + burned captions
                if generate_video_from_audio:
                    if progress_callback:
                        progress_callback(82, "Rendering captioned visual video from summarized audio...")
                    remapped_subs = cls._build_remapped_subtitles(active_segs, transcript_segments, crossfade_sec=fade_sec)
                    vw, vh = (1080, 1920) if target_aspect == "9:16" else (1080, 1080) if target_aspect == "1:1" else (1280, 720)
                    av_name = f"sum_audioviz_{work_id}.mp4"
                    av_path = os.path.join(out_dir, av_name)
                    ass_part = ""
                    if burn_subtitles and remapped_subs:
                        ass_file = cls._generate_summarizer_ass_subtitles(
                            subtitles=remapped_subs,
                            frame_w=vw,
                            frame_h=vh,
                            style=subtitle_style,
                        )
                        escaped_ass = ass_file.replace("\\", "/").replace(":", "\\:")
                        ass_part = f",ass='{escaped_ass}'"

                    wave_h = max(160, int(vh * 0.28))
                    filter_complex = (
                        f"color=c=#0d1326:size={vw}x{vh}:r=30:d={final_dur:.2f}[bg];"
                        f"[0:a]showwaves=s={vw}x{wave_h}:mode=cline:colors=#6366f1|#38bdf8:rate=30,format=rgba[wave];"
                        f"[bg][wave]overlay=0:(H-h)/2{ass_part}[vout]"
                    )
                    av_cmd = [
                        ffmpeg, "-y",
                        "-i", audio_out_path,
                        "-filter_complex", filter_complex,
                        "-map", "[vout]",
                        "-map", "0:a",
                        "-c:v", "libx264",
                        "-preset", "veryfast",
                        "-crf", "22",
                        "-pix_fmt", "yuv420p",
                        "-c:a", "aac",
                        "-b:a", "192k",
                        "-shortest",
                        "-movflags", "+faststart",
                        av_path,
                    ]
                    av_res = subprocess.run(av_cmd, capture_output=True, text=True)
                    if av_res.returncode != 0 and ass_part:
                        # Retry without subtitle filter if needed
                        filter_fallback = (
                            f"color=c=#0d1326:size={vw}x{vh}:r=30:d={final_dur:.2f}[bg];"
                            f"[0:a]showwaves=s={vw}x{wave_h}:mode=cline:colors=#6366f1|#38bdf8:rate=30,format=rgba[wave];"
                            f"[bg][wave]overlay=0:(H-h)/2[vout]"
                        )
                        av_cmd[av_cmd.index(filter_complex)] = filter_fallback
                        av_res = subprocess.run(av_cmd, capture_output=True, text=True)
                    if os.path.exists(av_path) and os.path.getsize(av_path) > 5000:
                        summarized_video_url = f"/media/summarized/{av_name}"

                return {
                    "summarized_video_url": summarized_video_url,
                    "summarized_audio_url": summarized_audio_url,
                    "summarized_duration_seconds": round(final_dur, 2),
                    "video_status": "audio_only",
                    "video_error": None,
                }

            # -----------------------------------------------------------------
            # VIDEO INPUT: Normalized segment trim -> xfade/concat -> subtitles
            # -----------------------------------------------------------------
            src_w = int(info.get("width") or 1280)
            src_h = int(info.get("height") or 720)
            # Ensure target dimensions are even integers <= 1920
            if target_aspect == "16:9":
                target_w, target_h = (1280, 720) if max(src_w, src_h) <= 1280 else (1920, 1080)
            elif target_aspect == "9:16":
                target_w, target_h = 1080, 1920
            elif target_aspect == "1:1":
                target_w, target_h = 1080, 1080
            else:
                target_w = max(320, (src_w // 2) * 2)
                target_h = max(240, (src_h // 2) * 2)

            src_has_audio = bool(info.get("has_audio", False))
            if target_aspect == "original":
                scale_vf = f"scale={target_w}:{target_h},setsar=1,fps=30,format=yuv420p"
            else:
                scale_vf = (
                    f"scale={target_w}:{target_h}:force_original_aspect_ratio=decrease,"
                    f"pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:color=black,"
                    f"setsar=1,fps=30,format=yuv420p"
                )

            seg_video_paths: List[str] = []
            seg_actual_durations: List[float] = []

            for idx, seg in enumerate(active_segs):
                if progress_callback:
                    pct = 10 + int((idx / len(active_segs)) * 45)
                    progress_callback(pct, f"Rendering summarized segment {idx + 1}/{len(active_segs)}...")
                st = float(seg["start_time"])
                dur = max(0.5, float(seg["end_time"]) - st)
                seg_out = os.path.join(temp_dir, f"vseg_{idx:03d}.mp4")

                if src_has_audio:
                    cmd = [
                        ffmpeg, "-y",
                        "-ss", f"{st:.3f}",
                        "-i", local_input,
                        "-t", f"{dur:.3f}",
                        "-vf", f"setpts=PTS-STARTPTS,{scale_vf}",
                        "-af", "asetpts=PTS-STARTPTS,aresample=48000:async=1,aformat=sample_rates=48000:channel_layouts=stereo",
                        "-c:v", "libx264",
                        "-preset", "ultrafast",
                        "-crf", "18",
                        "-threads", "0",
                        "-c:a", "aac",
                        "-b:a", "192k",
                        seg_out,
                    ]
                else:
                    # Generate silent audio stream so all clips merge uniformly
                    cmd = [
                        ffmpeg, "-y",
                        "-ss", f"{st:.3f}",
                        "-i", local_input,
                        "-f", "lavfi", "-t", f"{dur:.3f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
                        "-t", f"{dur:.3f}",
                        "-map", "0:v", "-map", "1:a",
                        "-vf", f"setpts=PTS-STARTPTS,{scale_vf}",
                        "-c:v", "libx264",
                        "-preset", "ultrafast",
                        "-crf", "18",
                        "-threads", "0",
                        "-c:a", "aac",
                        "-b:a", "192k",
                        "-shortest",
                        seg_out,
                    ]

                res = subprocess.run(cmd, capture_output=True, text=True)
                if res.returncode != 0 or not os.path.exists(seg_out):
                    raise ExternalServiceException(f"FFmpeg segment trim failed: {res.stderr[-260:]}")

                seg_probe = VideoEditorService.get_media_info(seg_out)
                seg_video_paths.append(seg_out)
                seg_actual_durations.append(max(0.3, float(seg_probe.get("duration") or dur)))

            if progress_callback:
                progress_callback(62, "Merging summarized segments seamlessly...")

            final_filename = f"summary_{work_id}.mp4"
            final_path = os.path.join(out_dir, final_filename)
            merged_path = os.path.join(temp_dir, f"merged_{work_id}.mp4")

            # Prepare timeline-synchronized ASS subtitle file BEFORE final merge pass so we combine
            # crossfade/concat + subtitle burn-in into ONE single encode pass whenever possible!
            ass_filter_suffix = ""
            if burn_subtitles and transcript_segments:
                synced_segs = []
                for idx, seg in enumerate(active_segs):
                    d_len = seg_actual_durations[idx] if idx < len(seg_actual_durations) else (float(seg["end_time"]) - float(seg["start_time"]))
                    s_copy = dict(seg)
                    s_copy["end_time"] = round(float(seg["start_time"]) + d_len, 3)
                    synced_segs.append(s_copy)
                remapped_subs = cls._build_remapped_subtitles(synced_segs, transcript_segments, crossfade_sec=fade_sec)
                if remapped_subs:
                    ass_path = cls._generate_summarizer_ass_subtitles(
                        subtitles=remapped_subs,
                        frame_w=target_w,
                        frame_h=target_h,
                        style=subtitle_style,
                    )
                    escaped_ass = ass_path.replace("\\", "/").replace(":", "\\:")
                    ass_filter_suffix = f",ass='{escaped_ass}'"

            subtitles_applied_inline = False

            if len(seg_video_paths) == 1:
                if ass_filter_suffix:
                    if progress_callback:
                        progress_callback(82, "Burning timeline-synchronized subtitles into summarized MP4...")
                    sub1_cmd = [
                        ffmpeg, "-y", "-i", seg_video_paths[0],
                        "-vf", ass_filter_suffix.lstrip(","),
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-threads", "0",
                        "-c:a", "copy", "-movflags", "+faststart", final_path,
                    ]
                    sub1_res = subprocess.run(sub1_cmd, capture_output=True, text=True)
                    if sub1_res.returncode == 0 and os.path.exists(final_path):
                        subtitles_applied_inline = True
                if not subtitles_applied_inline:
                    shutil.copyfile(seg_video_paths[0], merged_path)
                    fade_sec = 0.0
            elif use_crossfade:
                cmd = [ffmpeg, "-y"]
                for p in seg_video_paths:
                    cmd.extend(["-i", p])

                v_filters = []
                a_filters = []
                cum_dur = seg_actual_durations[0]
                last_v = "[0:v]"
                last_a = "[0:a]"
                for i in range(1, len(seg_video_paths)):
                    offset = max(0.1, round(cum_dur - fade_sec, 3))
                    v_out = f"[vx{i}]" if i < len(seg_video_paths) - 1 else ("[vpre]" if ass_filter_suffix else "[vout]")
                    a_out = f"[ax{i}]" if i < len(seg_video_paths) - 1 else "[aout]"
                    v_filters.append(f"{last_v}[{i}:v]xfade=transition=fade:duration={fade_sec:.2f}:offset={offset:.3f}{v_out}")
                    a_filters.append(f"{last_a}[{i}:a]acrossfade=d={fade_sec:.2f}:c1=tri:c2=tri{a_out}")
                    last_v = v_out
                    last_a = a_out
                    cum_dur = offset + seg_actual_durations[i]

                if ass_filter_suffix:
                    v_filters.append(f"[vpre]{ass_filter_suffix.lstrip(',')}[vout]")

                filter_complex = ";".join(v_filters + a_filters)
                target_out = final_path if ass_filter_suffix else merged_path
                cmd.extend([
                    "-filter_complex", filter_complex,
                    "-map", "[vout]", "-map", "[aout]",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-threads", "0",
                    "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart",
                    target_out,
                ])
                xf_res = subprocess.run(cmd, capture_output=True, text=True)
                if xf_res.returncode == 0 and os.path.exists(target_out):
                    if ass_filter_suffix:
                        subtitles_applied_inline = True
                else:
                    if os.path.exists(final_path):
                        try:
                            os.remove(final_path)
                        except Exception:
                            pass
                    logger.warning("summarized_video_xfade_fallback_to_concat", error=xf_res.stderr[-250:])
                    use_crossfade = False
                    fade_sec = 0.0

            if len(seg_video_paths) > 1 and not subtitles_applied_inline and not os.path.exists(merged_path):
                # Prefer FFmpeg filter concat for frame-accurate A/V sync across cuts (+ inline ASS when possible)
                filter_concat_done = False
                if len(seg_video_paths) <= 24:
                    cmd_fc = [ffmpeg, "-y"]
                    streams = []
                    for i, p in enumerate(seg_video_paths):
                        cmd_fc.extend(["-i", p])
                        streams.append(f"[{i}:v][{i}:a]")
                    if ass_filter_suffix:
                        # Recompute zero-crossfade remapped subs for fallback inline burn-in
                        no_fade_subs = cls._build_remapped_subtitles(
                            [
                                {**s, "end_time": round(float(s["start_time"]) + (seg_actual_durations[i] if i < len(seg_actual_durations) else float(s["end_time"]) - float(s["start_time"])), 3)}
                                for i, s in enumerate(active_segs)
                            ],
                            transcript_segments,
                            crossfade_sec=0.0,
                        )
                        if no_fade_subs:
                            ass2 = cls._generate_summarizer_ass_subtitles(
                                subtitles=no_fade_subs, frame_w=target_w, frame_h=target_h, style=subtitle_style
                            )
                            esc2 = ass2.replace("\\", "/").replace(":", "\\:")
                            fc = f"{''.join(streams)}concat=n={len(seg_video_paths)}:v=1:a=1[vpre][aout];[vpre]ass='{esc2}'[vout]"
                            out_fc_target = final_path
                        else:
                            fc = f"{''.join(streams)}concat=n={len(seg_video_paths)}:v=1:a=1[vout][aout]"
                            out_fc_target = merged_path
                    else:
                        fc = f"{''.join(streams)}concat=n={len(seg_video_paths)}:v=1:a=1[vout][aout]"
                        out_fc_target = merged_path

                    cmd_fc.extend([
                        "-filter_complex", fc,
                        "-map", "[vout]", "-map", "[aout]",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-threads", "0",
                        "-c:a", "aac", "-b:a", "192k",
                        "-movflags", "+faststart",
                        out_fc_target,
                    ])
                    fc_res = subprocess.run(cmd_fc, capture_output=True, text=True)
                    if fc_res.returncode == 0 and os.path.exists(out_fc_target):
                        filter_concat_done = True
                        if out_fc_target == final_path:
                            subtitles_applied_inline = True
                    elif out_fc_target == final_path and os.path.exists(final_path):
                        try:
                            os.remove(final_path)
                        except Exception:
                            pass

                if not filter_concat_done:
                    concat_txt = os.path.join(temp_dir, "vconcat.txt")
                    with open(concat_txt, "w", encoding="utf-8") as cf:
                        for p in seg_video_paths:
                            cf.write("file '" + p.replace("\\", "/").replace("'", "'\\''") + "'\n")
                    c_res = subprocess.run(
                        [
                            ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", concat_txt,
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-threads", "0",
                            "-c:a", "aac", "-b:a", "192k",
                            "-movflags", "+faststart",
                            merged_path,
                        ],
                        capture_output=True, text=True,
                    )
                    if c_res.returncode != 0 or not os.path.exists(merged_path):
                        raise ExternalServiceException(f"FFmpeg video merge failed: {c_res.stderr[-260:]}")

            # Step 3: Fallback subtitle burn-in only if inline merge pass did not apply subtitles yet
            if not subtitles_applied_inline:
                if burn_subtitles and transcript_segments:
                    synced_segs = []
                    for idx, seg in enumerate(active_segs):
                        d_len = seg_actual_durations[idx] if idx < len(seg_actual_durations) else (float(seg["end_time"]) - float(seg["start_time"]))
                        s_copy = dict(seg)
                        s_copy["end_time"] = round(float(seg["start_time"]) + d_len, 3)
                        synced_segs.append(s_copy)

                    remapped_subs = cls._build_remapped_subtitles(synced_segs, transcript_segments, crossfade_sec=fade_sec)
                    if remapped_subs:
                        if progress_callback:
                            progress_callback(82, "Burning timeline-synchronized subtitles into summarized MP4...")
                        ass_path = cls._generate_summarizer_ass_subtitles(
                            subtitles=remapped_subs,
                            frame_w=target_w,
                            frame_h=target_h,
                            style=subtitle_style,
                        )
                        escaped_ass = ass_path.replace("\\", "/").replace(":", "\\:")
                        sub_cmd = [
                            ffmpeg, "-y",
                            "-i", merged_path,
                            "-vf", f"ass='{escaped_ass}'",
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-threads", "0",
                            "-c:a", "copy",
                            "-movflags", "+faststart",
                            final_path,
                        ]
                        sub_res = subprocess.run(sub_cmd, capture_output=True, text=True)
                        if sub_res.returncode != 0 or not os.path.exists(final_path):
                            logger.warning("summarized_video_ass_failed_copying_clean", error=sub_res.stderr[-200:])
                            shutil.copyfile(merged_path, final_path)
                    else:
                        shutil.copyfile(merged_path, final_path)
                else:
                    shutil.copyfile(merged_path, final_path)

            final_info = VideoEditorService.get_media_info(final_path)
            final_dur = float(final_info.get("duration") or sum(seg_actual_durations))
            if progress_callback:
                progress_callback(92, "Summarized MP4 ready!")

            return {
                "summarized_video_url": f"/media/summarized/{final_filename}",
                "summarized_audio_url": None,
                "summarized_duration_seconds": round(final_dur, 2),
                "video_status": "completed",
                "video_error": None,
            }
        finally:
            shutil.rmtree(temp_dir, ignore_errors=True)

    # =========================================================================
    # 8. EXPORT HELPERS (REAL TXT & REAL FORMATTED PDF)
    # =========================================================================
    @classmethod
    def export_summary_txt(cls, summary: Any) -> str:
        lines: List[str] = []
        lines.append("=" * 72)
        lines.append(f"VIDEO SUMMARY: {summary.title}")
        lines.append("=" * 72)
        lines.append(f"Source File       : {summary.file_name} ({summary.media_type})")
        if getattr(summary, "source_type", "upload") == "youtube" and getattr(summary, "source_url", None):
            lines.append(f"YouTube URL       : {summary.source_url}")
        lines.append(f"Original Duration : {format_timestamp(summary.duration_seconds)} ({summary.duration_seconds:.1f}s)")
        if getattr(summary, "summarized_duration_seconds", 0.0) and summary.summarized_duration_seconds > 0:
            lines.append(
                f"Summarized Media  : {format_timestamp(summary.summarized_duration_seconds)} "
                f"(Time saved: {format_timestamp(getattr(summary, 'time_saved_seconds', 0.0))})"
            )
        lines.append(f"Spoken Language   : {summary.detected_language}")
        lines.append(f"Summary Mode      : {summary.summary_mode} | Language: {summary.summary_language}")
        lines.append(f"AI Engine         : {summary.provider_used}")
        if summary.created_at:
            lines.append(f"Generated At      : {summary.created_at}")
        if summary.transcription_warning:
            lines.append("")
            lines.append(f"[!] TRANSCRIPTION NOTE: {summary.transcription_warning}")
        if summary.provider_notice:
            lines.append(f"[i] ENGINE NOTE: {summary.provider_notice}")

        lines.append("\n" + "-" * 72)
        lines.append("SHORT SUMMARY")
        lines.append("-" * 72)
        lines.append(summary.short_summary or "(No summary generated)")

        lines.append("\n" + "-" * 72)
        lines.append("DETAILED SUMMARY")
        lines.append("-" * 72)
        lines.append(summary.detailed_summary or "(No detailed summary generated)")

        lines.append("\n" + "-" * 72)
        lines.append("KEY POINTS")
        lines.append("-" * 72)
        if summary.key_points:
            for kp in summary.key_points:
                lines.append(f"  * {kp}")
        else:
            lines.append("  (None)")

        lines.append("\n" + "-" * 72)
        lines.append("CHAPTER-WISE SUMMARY")
        lines.append("-" * 72)
        if summary.chapters:
            for idx, ch in enumerate(summary.chapters, 1):
                st = format_timestamp(ch.get("start_time", 0))
                et = format_timestamp(ch.get("end_time", 0))
                lines.append(f"  {idx}. [{st} - {et}] {ch.get('title', 'Section')}")
                if ch.get("summary"):
                    lines.append(f"     {ch['summary']}")
        else:
            lines.append("  (No chapters available)")

        lines.append("\n" + "-" * 72)
        lines.append("IMPORTANT MOMENTS")
        lines.append("-" * 72)
        if summary.important_moments:
            for m in summary.important_moments:
                ts = format_timestamp(m.get("timestamp", 0))
                lines.append(f"  [{ts}] {m.get('title', '')} ({m.get('reason', '')})")
                if m.get("quote"):
                    lines.append(f"     Quote: \"{m['quote']}\"")
        else:
            lines.append("  (No important moments extracted)")

        lines.append("\n" + "-" * 72)
        lines.append("ACTION ITEMS & LESSONS")
        lines.append("-" * 72)
        if summary.action_items:
            for act in summary.action_items:
                lines.append(f"  - {act}")
        else:
            lines.append("  (No explicit action items detected in the spoken dialogue)")

        lines.append("\n" + "-" * 72)
        lines.append("TOPICS & KEYWORDS")
        lines.append("-" * 72)
        lines.append(f"Topics  : {', '.join(summary.topics or []) or '(None)'}")
        lines.append(f"Keywords: {', '.join(summary.keywords or []) or '(None)'}")

        lines.append("\n" + "-" * 72)
        lines.append("SYNCHRONIZED TRANSCRIPT")
        lines.append("-" * 72)
        if summary.transcript_segments:
            for seg in summary.transcript_segments:
                st = format_timestamp(seg.get("start", 0))
                et = format_timestamp(seg.get("end", 0))
                lines.append(f"  [{st} - {et}] {seg.get('text', '')}")
        else:
            lines.append(summary.transcript_text or "(No transcript)")

        return "\n".join(lines)

    @classmethod
    def export_summary_pdf(cls, summary: Any) -> bytes:
        from fpdf import FPDF

        pdf = FPDF(orientation="P", unit="mm", format="A4")
        pdf.set_auto_page_break(auto=True, margin=15)
        pdf.add_page()

        # Use Unicode TrueType font when present so multi-script / typographic chars render cleanly
        font_family = "Helvetica"
        unicode_font_candidates = [
            r"C:\Windows\Fonts\NIRMALA.TTF",
            r"C:\Windows\Fonts\arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
        has_unicode_font = False
        for fp in unicode_font_candidates:
            if os.path.exists(fp):
                try:
                    pdf.add_font("UniSans", "", fp)
                    pdf.add_font("UniSans", "B", fp)
                    font_family = "UniSans"
                    has_unicode_font = True
                    break
                except Exception:
                    continue

        def safe(txt: Any) -> str:
            s = str(txt or "")
            if has_unicode_font:
                return s
            return (
                s.replace("\u2014", "--")
                .replace("\u2013", "-")
                .replace("\u2018", "'")
                .replace("\u2019", "'")
                .replace("\u201c", '"')
                .replace("\u201d", '"')
                .replace("\u2022", "*")
                .encode("latin-1", "replace")
                .decode("latin-1")
            )

        def mc(h: float, txt: Any):
            pdf.set_x(pdf.l_margin)
            pdf.multi_cell(pdf.epw, h, safe(txt), new_x="LMARGIN", new_y="NEXT")

        def write_heading(title: str):
            pdf.ln(3)
            pdf.set_x(pdf.l_margin)
            pdf.set_font(font_family, "B", 12)
            pdf.set_text_color(45, 55, 115)
            pdf.cell(pdf.epw, 7, safe(title), new_x="LMARGIN", new_y="NEXT")
            pdf.set_draw_color(200, 205, 225)
            pdf.line(pdf.l_margin, pdf.get_y(), pdf.w - pdf.r_margin, pdf.get_y())
            pdf.ln(2)
            pdf.set_text_color(30, 35, 45)
            pdf.set_font(font_family, "", 10)

        # Header Banner
        pdf.set_font(font_family, "B", 16)
        pdf.set_text_color(25, 30, 50)
        mc(8, f"Video Summary: {summary.title}")
        pdf.set_font(font_family, "", 9)
        pdf.set_text_color(90, 98, 115)
        meta = (
            f"Source: {summary.file_name}  |  Original: {format_timestamp(summary.duration_seconds)}  |  "
            f"Language: {summary.detected_language}  |  Mode: {summary.summary_mode}"
        )
        mc(5, meta)
        if getattr(summary, "summarized_duration_seconds", 0.0) and summary.summarized_duration_seconds > 0:
            mc(
                5,
                f"Summarized Media: {format_timestamp(summary.summarized_duration_seconds)}  |  "
                f"Time Saved: {format_timestamp(getattr(summary, 'time_saved_seconds', 0.0))}",
            )
        mc(5, f"Engine: {summary.provider_used}")

        if summary.transcription_warning:
            pdf.ln(2)
            pdf.set_text_color(170, 80, 20)
            mc(5, f"Note: {summary.transcription_warning}")
            pdf.set_text_color(30, 35, 45)

        write_heading("Short Summary")
        mc(5.5, summary.short_summary or "No summary generated.")

        write_heading("Detailed Summary")
        mc(5.5, summary.detailed_summary or "No detailed summary generated.")

        write_heading("Key Points")
        if summary.key_points:
            for kp in summary.key_points:
                mc(5.5, f"  - {kp}")
                pdf.ln(0.5)
        else:
            mc(5.5, "None.")

        write_heading("Chapter-wise Summary")
        if summary.chapters:
            for idx, ch in enumerate(summary.chapters, 1):
                st = format_timestamp(ch.get("start_time", 0))
                et = format_timestamp(ch.get("end_time", 0))
                pdf.set_font(font_family, "B", 10)
                mc(5.5, f"{idx}. [{st} - {et}] {ch.get('title', 'Section')}")
                pdf.set_font(font_family, "", 9.5)
                if ch.get("summary"):
                    mc(5, ch["summary"])
                pdf.ln(1.5)
        else:
            mc(5.5, "No chapters available.")

        write_heading("Important Moments")
        if summary.important_moments:
            for m in summary.important_moments:
                ts = format_timestamp(m.get("timestamp", 0))
                pdf.set_font(font_family, "B", 10)
                mc(5.5, f"[{ts}] {m.get('title', '')}")
                pdf.set_font(font_family, "", 9.5)
                if m.get("reason"):
                    mc(5, f"Why it matters: {m['reason']}")
                if m.get("quote"):
                    mc(5, f"\"{m['quote']}\"")
                pdf.ln(1)
        else:
            mc(5.5, "No important moments extracted.")

        write_heading("Action Items & Lessons")
        if summary.action_items:
            for act in summary.action_items:
                mc(5.5, f"  - {act}")
                pdf.ln(0.5)
        else:
            mc(5.5, "No explicit action items detected in the spoken dialogue.")

        write_heading("Topics & Keywords")
        mc(5.5, f"Topics: {', '.join(summary.topics or []) or 'None'}")
        mc(5.5, f"Keywords: {', '.join(summary.keywords or []) or 'None'}")

        if summary.transcript_segments:
            write_heading("Synchronized Transcript")
            pdf.set_font(font_family, "", 8.5)
            for seg in summary.transcript_segments[:250]:
                st = format_timestamp(seg.get("start", 0))
                et = format_timestamp(seg.get("end", 0))
                mc(4.5, f"[{st} - {et}] {seg.get('text', '')}")

        return bytes(pdf.output())

