"""End-to-end FFmpeg/FFprobe tests for the Multi-Clip to Long Video Creator."""
import subprocess
from pathlib import Path

import pytest

from app.core.exceptions import ValidationException
from app.services.multi_clip_service import (
    _ffmpeg_exe,
    build_srt_content,
    probe_media,
    render_multi_clip_project,
)


def _make_clip(path: Path, *, width: int, height: int, dur: float, color: str, with_audio: bool) -> None:
    cmd = [
        _ffmpeg_exe(), "-y",
        "-f", "lavfi", "-i", f"color=c={color}:s={width}x{height}:d={dur}:r=24",
    ]
    if with_audio:
        cmd += ["-f", "lavfi", "-i", f"sine=frequency=440:duration={dur}"]
    cmd += ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]
    if with_audio:
        cmd += ["-c:a", "aac", "-shortest"]
    cmd.append(str(path))
    subprocess.run(cmd, check=True, capture_output=True)


def _make_music(path: Path, dur: float = 2.0) -> None:
    cmd = [
        _ffmpeg_exe(), "-y",
        "-f", "lavfi", "-i", f"sine=frequency=220:duration={dur}",
        "-c:a", "aac",
        str(path),
    ]
    subprocess.run(cmd, check=True, capture_output=True)


def test_build_srt_content_format():
    srt = build_srt_content([
        {"start": 0.0, "end": 1.25, "text": "Hello world"},
        {"start": 1.5, "end": 3.0, "text": "Second line"},
    ])
    assert "00:00:00,000 --> 00:00:01,250" in srt
    assert "Hello world" in srt
    assert "00:00:01,500 --> 00:00:03,000" in srt


def test_render_rejects_fewer_than_two_clips():
    with pytest.raises(ValidationException):
        render_multi_clip_project({"clips": [{"id": "1", "url": "a.mp4"}]})


def test_end_to_end_multi_clip_ffmpeg_and_ffprobe(tmp_path: Path):
    c1 = tmp_path / "clip_with_audio.mp4"
    c2 = tmp_path / "clip_no_audio.mp4"
    music = tmp_path / "bg_music.m4a"

    # Mixed resolution, mixed aspect ratio, one WITH audio and one WITHOUT audio
    _make_clip(c1, width=640, height=360, dur=2.0, color="navy", with_audio=True)
    _make_clip(c2, width=480, height=480, dur=2.0, color="darkgreen", with_audio=False)
    _make_music(music, dur=1.5)  # shorter than output -> verifies looping!

    events = []
    res = render_multi_clip_project(
        {
            "title": "Test Long Video",
            "clips": [
                {"id": "c1", "url": str(c1), "name": "Clip 1", "trim_start": 0.0, "trim_end": 1.8, "volume": 1.0, "muted": False},
                {"id": "c2", "url": str(c2), "name": "Clip 2", "trim_start": 0.0, "trim_end": 1.8, "volume": 1.0, "muted": False},
            ],
            "transition": {"type": "cross_dissolve", "duration": 0.4},
            "music": {"url": str(music), "volume": 0.25, "original_volume": 1.0, "fade_in": 0.3, "fade_out": 0.3, "loop": True},
            "subtitles": {
                "enabled": True,
                "burn_in": True,
                "items": [{"id": "s1", "start": 0.2, "end": 1.6, "text": "Test Subtitle"}],
                "font_size": 22,
                "position": "bottom",
            },
            "overlays": [
                {
                    "id": "ov1",
                    "text": "Repurpose Test",
                    "font_size": 36,
                    "color": "#FFFFFF",
                    "bg_color": "#000000",
                    "bg_opacity": 0.5,
                    "position": "top",
                    "start_time": 0.0,
                    "end_time": 2.0,
                }
            ],
            "intro": {"enabled": True, "text": "INTRO", "duration": 1.2, "transition": "fade"},
            "outro": {"enabled": True, "text": "OUTRO", "duration": 1.2, "transition": "fade"},
            "export": {"aspect_ratio": "16:9", "resolution": "720p", "fps": 30, "crf": 26},
        },
        progress_cb=lambda pct, stage, msg: events.append((pct, stage)),
    )

    out_file = Path(res["file_path"])
    assert out_file.is_file()
    meta = probe_media(str(out_file))
    assert meta["has_video"] is True
    assert meta["has_audio"] is True
    assert meta["width"] == 1280
    assert meta["height"] == 720
    assert meta["video_codec"] == "h264"
    assert meta["audio_codec"] == "aac"
    assert meta["duration"] > 4.0
    assert res["srt_url"] is not None
    assert events[-1][0] == 100
    # Source clips must remain preserved
    assert c1.is_file() and c2.is_file()
