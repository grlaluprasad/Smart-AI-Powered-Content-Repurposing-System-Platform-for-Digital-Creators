import asyncio
from unittest.mock import patch

import pytest

from app.schemas.video_summarizer import SummaryJobStatusResponse
from app.services.video_summarizer_service import (
    VideoSummarizerService,
    get_effective_ollama_num_ctx,
)


def test_build_timed_lines_dedupes_fillers_and_coalesces():
    segments = [
        {"start": 0.0, "end": 1.2, "text": "Um"},
        {"start": 1.3, "end": 4.0, "text": "Hello everyone welcome to the tutorial."},
        {"start": 4.1, "end": 6.5, "text": "Hello everyone welcome to the tutorial."},
        {"start": 6.6, "end": 7.1, "text": "Yeah."},
        {"start": 7.2, "end": 12.0, "text": "Today we build a fast local video summarizer."},
        {"start": 30.0, "end": 35.0, "text": "Next we cover audio extraction with FFmpeg."},
    ]
    lines = VideoSummarizerService._build_timed_lines(segments, "")
    joined = "\n".join(lines)
    # Only two coalesced blocks (<25 chars of timestamp formatting vs 6 lines)
    assert len(lines) == 2
    assert "[1s-12s]" in lines[0]
    assert "[30s-35s]" in lines[1]
    assert joined.count("welcome to the tutorial") == 1
    assert "Yeah." not in joined


def test_partition_timed_chunks_respects_max_chars():
    lines = [f"[{i * 10}s-{(i + 1) * 10}s] " + ("keyword " * 25) for i in range(20)]
    chunks = VideoSummarizerService._partition_timed_chunks(lines, max_chars=1600)
    assert len(chunks) >= 2
    assert len(chunks) <= 10
    for ch in chunks:
        assert len(ch) <= 3500
    span_start, span_end = VideoSummarizerService._extract_chunk_span(chunks[0], 300.0)
    assert span_start >= 0.0
    assert span_end > span_start


def test_effective_ollama_num_ctx_capped_for_8gb_hosts():
    with patch("app.services.video_summarizer_service.get_system_memory_info", return_value={"total_gb": 7.91, "available_gb": 2.5}):
        assert get_effective_ollama_num_ctx() <= 3072
        assert get_effective_ollama_num_ctx() >= 1024


def test_select_summary_segments_without_ollama_call():
    segments = [
        {"start": 0.0, "end": 8.0, "text": "Introduction to the local AI architecture and goals."},
        {"start": 8.0, "end": 22.0, "text": "First rule is keeping prompts compact and timestamped accurately."},
        {"start": 22.0, "end": 40.0, "text": "Second step streams Ollama responses chunk by chunk cleanly."},
        {"start": 40.0, "end": 55.0, "text": "Finally FFmpeg renders the highlights without paid APIs."},
    ]
    chapters = [
        {"title": "Architecture", "start_time": 0.0, "end_time": 22.0, "summary": "Compact prompts"},
        {"title": "Streaming & Render", "start_time": 22.0, "end_time": 55.0, "summary": "Local pipeline"},
    ]
    moments = [
        {"title": "Compact Prompts", "timestamp": 10.0, "end_time": 20.0, "reason": "Core optimization"},
    ]
    key_points = ["Keeping prompts compact prevents Ollama timeouts"]

    with patch.object(
        VideoSummarizerService,
        "_call_ollama_chat_raw",
        side_effect=AssertionError("Should not invoke Ollama in Stage 6!"),
    ):
        selected, eff_target = VideoSummarizerService.select_summary_segments(
            segments=segments,
            transcript_text=" ".join(s["text"] for s in segments),
            duration=55.0,
            chapters=chapters,
            important_moments=moments,
            target_duration_seconds=30.0,
            use_ollama=False,
            key_points=key_points,
        )

    assert eff_target > 0
    assert len(selected) >= 1
    assert sum(s["duration"] for s in selected) <= 45.0


def test_summary_job_status_response_schema_telemetry_defaults():
    model = SummaryJobStatusResponse(
        job_id="job-123",
        status="processing",
        progress=68,
        current_stage="ai_summarization",
        stage_index=5,
        total_stages=7,
        stage_message="Generating chunk 1/2",
        elapsed_sec=12.4,
    )
    assert model.model_status == "idle"
    assert model.failed_stage is None
    assert model.transcript_id is None
    assert model.streaming_text == ""
    assert model.chunk_index == 0
    assert model.total_chunks == 0
    assert model.tokens_generated == 0
    assert model.tokens_per_sec == 0.0
    assert model.model_load_sec == 0.0


@pytest.mark.asyncio
async def test_ollama_chat_async_respects_cancel_event():
    ev = asyncio.Event()
    ev.set()
    with pytest.raises(InterruptedError, match="CANCELLED_BY_USER"):
        await VideoSummarizerService._call_ollama_chat_async(
            system_prompt="sys",
            user_prompt="usr",
            model_name="qwen2.5:3b",
            base_url="http://127.0.0.1:11434",
            cancel_event=ev,
        )

