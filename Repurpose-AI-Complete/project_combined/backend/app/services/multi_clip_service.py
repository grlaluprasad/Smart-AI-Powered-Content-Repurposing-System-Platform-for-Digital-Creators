"""
Multi-Clip to Long Video Creator — 100% Free Open-Source FFmpeg / FFprobe Engine.

Reuses existing VideoEditorService media resolution & upload storage without
modifying existing single-clip editing or AI generation pipelines.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from app.core.config import settings
from app.core.exceptions import ExternalServiceException, ValidationException
from app.core.logging import get_logger
from app.services.video_editor_service import VideoEditorService

logger = get_logger(__name__)

TARGET_DIMENSIONS: Dict[Tuple[str, str], Tuple[int, int]] = {
    ("16:9", "720p"): (1280, 720),
    ("16:9", "1080p"): (1920, 1080),
    ("9:16", "720p"): (720, 1280),
    ("9:16", "1080p"): (1080, 1920),
    ("1:1", "720p"): (720, 720),
    ("1:1", "1080p"): (1080, 1080),
}

ALLOWED_VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}
ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".aac", ".m4a", ".ogg", ".flac"}


def _ffmpeg_exe() -> str:
    found = shutil.which("ffmpeg")
    if found:
        return found
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def _ffprobe_exe() -> str:
    found = shutil.which("ffprobe")
    if found:
        return found
    raise ExternalServiceException("ffprobe binary is not installed on PATH.")


def _output_dir(sub: str = "multi_clip") -> Path:
    p = Path(settings.UPLOAD_DIR) / sub
    p.mkdir(parents=True, exist_ok=True)
    return p


def _safe_filename(name: str, default: str = "clip") -> str:
    base = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(name).name).strip("._")
    return base or default


def _run(cmd: List[str], *, desc: str) -> subprocess.CompletedProcess:
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        tail = (proc.stderr or proc.stdout or "")[-1200:]
        logger.error("ffmpeg_command_failed", desc=desc, rc=proc.returncode, tail=tail)
        raise ExternalServiceException(f"FFmpeg step '{desc}' failed: {tail}")
    return proc


def _escape_drawtext(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace(":", "\\:")
        .replace("'", "\\'")
        .replace("%", "\\%")
        .replace("\n", " ")
    )


def _escape_filter_path(path: str) -> str:
    # FFmpeg filtergraph escaping for Windows/POSIX paths (e.g. C\:/path/file.srt).
    return path.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")


def _fontfile_opt() -> str:
    """Resolve a real system TTF font so FFmpeg drawtext never relies on Fontconfig on Windows."""
    candidates = [
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\calibri.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
    ]
    for p in candidates:
        if os.path.isfile(p):
            return f"fontfile='{_escape_filter_path(p)}':"
    return ""


def _hex_to_ffmpeg_color(hex_color: str, fallback: str = "white") -> str:
    val = (hex_color or "").strip().lstrip("#")
    if re.fullmatch(r"[0-9A-Fa-f]{6}", val):
        return f"0x{val}"
    return fallback


def _position_y_expr(position: str, margin: int = 48) -> str:
    if position == "top":
        return f"{margin}"
    if position == "center":
        return "(h-text_h)/2"
    return f"h-text_h-{margin}"


def _format_srt_ts(seconds: float) -> str:
    sec = max(0.0, float(seconds))
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    ms = int(round((sec - int(sec)) * 1000))
    if ms == 1000:
        s += 1
        ms = 0
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def build_srt_content(items: List[Dict[str, Any]]) -> str:
    blocks: List[str] = []
    for idx, item in enumerate(items, start=1):
        start = _format_srt_ts(float(item.get("start", 0.0)))
        end = _format_srt_ts(float(item.get("end", 0.5)))
        text = str(item.get("text", "")).strip()
        if not text:
            continue
        blocks.append(f"{idx}\n{start} --> {end}\n{text}\n")
    return "\n".join(blocks)


def probe_media(path: str) -> Dict[str, Any]:
    """Inspect video/audio/image metadata with FFprobe without loading file into memory."""
    if not os.path.isfile(path):
        raise ValidationException(f"Media file not found: {path}")
    cmd = [
        _ffprobe_exe(),
        "-v", "quiet",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        path,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        raise ValidationException(f"FFprobe failed for {os.path.basename(path)}: {proc.stderr[-300:]}")
    data = json.loads(proc.stdout or "{}")
    fmt = data.get("format", {})
    streams = data.get("streams", [])
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    fps = 0.0
    if v_stream:
        rate = v_stream.get("avg_frame_rate") or v_stream.get("r_frame_rate") or "0/1"
        if "/" in rate:
            num, den = rate.split("/", 1)
            try:
                fps = round(float(num) / float(den), 3) if float(den) > 0 else 0.0
            except Exception:
                fps = 0.0

    return {
        "file_path": os.path.abspath(path),
        "filename": os.path.basename(path),
        "duration": round(float(fmt.get("duration") or 0.0), 3),
        "file_size": int(fmt.get("size") or os.path.getsize(path)),
        "has_video": v_stream is not None,
        "has_audio": a_stream is not None,
        "width": int(v_stream.get("width") or 0) if v_stream else 0,
        "height": int(v_stream.get("height") or 0) if v_stream else 0,
        "fps": fps,
        "video_codec": v_stream.get("codec_name") if v_stream else None,
        "audio_codec": a_stream.get("codec_name") if a_stream else None,
    }


def generate_thumbnail(video_path: str, timestamp: float = 0.5) -> str:
    """Extract a JPEG thumbnail URL under /media/thumbnails/."""
    thumb_dir = _output_dir("thumbnails")
    out_name = f"mc_thumb_{uuid.uuid4().hex[:12]}.jpg"
    out_path = thumb_dir / out_name
    cmd = [
        _ffmpeg_exe(), "-y",
        "-ss", f"{max(0.0, timestamp):.2f}",
        "-i", video_path,
        "-frames:v", "1",
        "-vf", "scale=320:-2",
        "-q:v", "5",
        str(out_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0 or not out_path.is_file():
        # Retry at 0s for very short clips
        cmd[3] = "0.00"
        subprocess.run(cmd, capture_output=True, text=True)
    if not out_path.is_file():
        return ""
    return f"/media/thumbnails/{out_name}"


def save_uploaded_file_stream(filename: str, file_obj) -> Dict[str, Any]:
    """Stream uploaded clip/image/audio to disk in 1 MB chunks (never loads full video into RAM)."""
    ext = Path(filename).suffix.lower()
    if ext not in (ALLOWED_VIDEO_EXTS | ALLOWED_IMAGE_EXTS | ALLOWED_AUDIO_EXTS):
        raise ValidationException(f"Unsupported file format: {ext}")
    upload_dir = _output_dir("multi_clip_uploads")
    unique_name = f"{uuid.uuid4().hex[:10]}_{_safe_filename(filename)}"
    target = upload_dir / unique_name
    with target.open("wb") as out:
        while True:
            chunk = file_obj.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)
    meta = probe_media(str(target))
    kind = "audio" if ext in ALLOWED_AUDIO_EXTS else ("image" if ext in ALLOWED_IMAGE_EXTS else "video")
    thumb_url = generate_thumbnail(str(target)) if kind == "video" else (f"/media/multi_clip_uploads/{unique_name}" if kind == "image" else "")
    return {
        "id": uuid.uuid4().hex[:10],
        "name": filename,
        "kind": kind,
        "url": f"/media/multi_clip_uploads/{unique_name}",
        "thumbnail_url": thumb_url,
        **meta,
    }


def _normalize_scale_pad_filter(width: int, height: int, fps: int) -> str:
    return (
        f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
        f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,"
        f"setsar=1,fps={fps},format=yuv420p"
    )


def _create_normalized_segment(
    src_path: str,
    out_path: str,
    *,
    width: int,
    height: int,
    fps: int,
    crf: int,
    trim_start: float,
    trim_end: Optional[float],
    volume: float,
    muted: bool,
    fade_in_s: float = 0.0,
    fade_out_s: float = 0.0,
) -> float:
    meta = probe_media(src_path)
    if not meta["has_video"]:
        raise ValidationException(f"Clip has no video stream: {meta['filename']}")

    src_dur = float(meta["duration"] or 0.0)
    t_start = max(0.0, float(trim_start))
    t_end = float(trim_end) if trim_end is not None else src_dur
    if src_dur > 0:
        t_end = min(t_end, src_dur)
    seg_dur = max(0.2, t_end - t_start)

    vf_parts = [_normalize_scale_pad_filter(width, height, fps)]
    if fade_in_s > 0:
        vf_parts.append(f"fade=t=in:st=0:d={min(fade_in_s, seg_dur / 2):.3f}")
    if fade_out_s > 0 and seg_dur > fade_out_s:
        vf_parts.append(f"fade=t=out:st={max(0.0, seg_dur - fade_out_s):.3f}:d={min(fade_out_s, seg_dur / 2):.3f}")
    vf = ",".join(vf_parts)

    eff_vol = 0.0 if muted else max(0.0, min(2.0, float(volume)))
    cmd = [_ffmpeg_exe(), "-y", "-ss", f"{t_start:.3f}", "-t", f"{seg_dur:.3f}", "-i", src_path]

    if meta["has_audio"] and eff_vol > 0.0:
        af_parts = [f"volume={eff_vol:.3f}", "aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo"]
        if fade_in_s > 0:
            af_parts.append(f"afade=t=in:st=0:d={min(fade_in_s, seg_dur / 2):.3f}")
        if fade_out_s > 0 and seg_dur > fade_out_s:
            af_parts.append(f"afade=t=out:st={max(0.0, seg_dur - fade_out_s):.3f}:d={min(fade_out_s, seg_dur / 2):.3f}")
        cmd += ["-vf", vf, "-af", ",".join(af_parts)]
    else:
        # Inject silent stereo 48 kHz track so clips without audio concatenate cleanly.
        cmd += [
            "-f", "lavfi", "-t", f"{seg_dur:.3f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
            "-map", "0:v:0", "-map", "1:a:0",
            "-vf", vf,
            "-shortest",
        ]

    cmd += [
        "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf),
        "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
        "-movflags", "+faststart",
        out_path,
    ]
    _run(cmd, desc=f"normalize_{os.path.basename(src_path)}")
    return float(probe_media(out_path)["duration"])


def _create_intro_outro_segment(
    card: Dict[str, Any],
    out_path: str,
    *,
    width: int,
    height: int,
    fps: int,
    crf: int,
) -> float:
    dur = max(1.0, min(15.0, float(card.get("duration") or 3.0)))
    media_url = (card.get("media_url") or "").strip()
    text = (card.get("text") or "").strip()
    do_fade = card.get("transition", "fade") == "fade"

    if media_url:
        local = VideoEditorService.resolve_media_path(media_url)
        ext = Path(local).suffix.lower()
        if ext in ALLOWED_VIDEO_EXTS:
            return _create_normalized_segment(
                local, out_path, width=width, height=height, fps=fps, crf=crf,
                trim_start=0.0, trim_end=dur, volume=1.0, muted=False,
                fade_in_s=0.4 if do_fade else 0.0, fade_out_s=0.4 if do_fade else 0.0,
            )
        # Image input
        vf_parts = [_normalize_scale_pad_filter(width, height, fps)]
        if text:
            vf_parts.append(
                f"drawtext={_fontfile_opt()}text='{_escape_drawtext(text)}':fontcolor=white:fontsize={max(28, width // 26)}:"
                f"box=1:boxcolor=black@0.55:boxborderw=14:x=(w-text_w)/2:y=(h-text_h)/2"
            )
        if do_fade:
            vf_parts.append(f"fade=t=in:st=0:d=0.4,fade=t=out:st={max(0.0, dur - 0.4):.3f}:d=0.4")
        cmd = [
            _ffmpeg_exe(), "-y",
            "-loop", "1", "-t", f"{dur:.3f}", "-i", local,
            "-f", "lavfi", "-t", f"{dur:.3f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
            "-vf", ",".join(vf_parts),
            "-map", "0:v:0", "-map", "1:a:0",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf),
            "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
            "-shortest", out_path,
        ]
        _run(cmd, desc="create_image_card")
        return float(probe_media(out_path)["duration"])

    # Solid dark card with custom text
    vf_parts = [f"fps={fps},format=yuv420p"]
    if text:
        vf_parts.append(
            f"drawtext={_fontfile_opt()}text='{_escape_drawtext(text)}':fontcolor=white:fontsize={max(30, width // 24)}:"
            f"x=(w-text_w)/2:y=(h-text_h)/2"
        )
    if do_fade:
        vf_parts.append(f"fade=t=in:st=0:d=0.4,fade=t=out:st={max(0.0, dur - 0.4):.3f}:d=0.4")
    cmd = [
        _ffmpeg_exe(), "-y",
        "-f", "lavfi", "-t", f"{dur:.3f}", "-i", f"color=c=0x111113:s={width}x{height}:r={fps}",
        "-f", "lavfi", "-t", f"{dur:.3f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
        "-vf", ",".join(vf_parts),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf),
        "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
        "-shortest", out_path,
    ]
    _run(cmd, desc="create_text_card")
    return float(probe_media(out_path)["duration"])


def _concat_segments(
    segments: List[Tuple[str, float]],
    out_path: str,
    *,
    transition_type: str,
    transition_dur: float,
    crf: int,
    tmp_dir: Path,
) -> float:
    if len(segments) == 1:
        shutil.copyfile(segments[0][0], out_path)
        return segments[0][1]

    if transition_type == "cross_dissolve" and len(segments) >= 2:
        # Pairwise FFmpeg xfade + acrossfade chaining
        cmd = [_ffmpeg_exe(), "-y"]
        for p, _ in segments:
            cmd += ["-i", p]
        v_filters: List[str] = []
        a_filters: List[str] = []
        cur_v = "0:v"
        cur_a = "0:a"
        acc_dur = segments[0][1]
        for i in range(1, len(segments)):
            next_dur = segments[i][1]
            td = min(transition_dur, max(0.1, min(acc_dur, next_dur) / 2.5))
            offset = max(0.05, acc_dur - td)
            out_v = f"v{i}"
            out_a = f"a{i}"
            v_filters.append(f"[{cur_v}][{i}:v]xfade=transition=fade:duration={td:.3f}:offset={offset:.3f}[{out_v}]")
            a_filters.append(f"[{cur_a}][{i}:a]acrossfade=d={td:.3f}:c1=tri:c2=tri[{out_a}]")
            cur_v, cur_a = out_v, out_a
            acc_dur = acc_dur + next_dur - td
        fc = ";".join(v_filters + a_filters)
        cmd += [
            "-filter_complex", fc,
            "-map", f"[{cur_v}]", "-map", f"[{cur_a}]",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf),
            "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
            "-movflags", "+faststart",
            out_path,
        ]
        _run(cmd, desc="xfade_concat")
        return float(probe_media(out_path)["duration"])

    # Reliable concat demuxer (all segments already normalized identically)
    list_file = tmp_dir / "concat_list.txt"
    with list_file.open("w", encoding="utf-8") as f:
        for p, _ in segments:
            safe_p = p.replace("\\", "/").replace("'", "'\\''")
            f.write(f"file '{safe_p}'\n")
    cmd = [
        _ffmpeg_exe(), "-y",
        "-f", "concat", "-safe", "0", "-i", str(list_file),
        "-c", "copy",
        "-movflags", "+faststart",
        out_path,
    ]
    _run(cmd, desc="concat_demux")
    return float(probe_media(out_path)["duration"])


def render_multi_clip_project(
    payload: Dict[str, Any],
    progress_cb: Optional[Callable[[int, str, str], None]] = None,
) -> Dict[str, Any]:
    """
    Execute the complete Multi-Clip to Long Video FFmpeg pipeline in an isolated temp dir.
    Original source clips are NEVER modified or deleted.
    """
    def report(pct: int, stage: str, msg: str) -> None:
        if progress_cb:
            progress_cb(pct, stage, msg)

    clips = payload.get("clips") or []
    if len(clips) < 2 or len(clips) > 20:
        raise ValidationException("Please provide between 2 and 20 video clips.")

    export_cfg = payload.get("export") or {}
    aspect = export_cfg.get("aspect_ratio", "16:9")
    res = export_cfg.get("resolution", "1080p")
    fps = int(export_cfg.get("fps", 30))
    crf = int(export_cfg.get("crf", 23))
    width, height = TARGET_DIMENSIONS.get((aspect, res), (1920, 1080))

    trans_cfg = payload.get("transition") or {}
    t_type = trans_cfg.get("type", "cut")
    t_dur = float(trans_cfg.get("duration", 0.5))

    tmp_dir = Path(tempfile.mkdtemp(prefix="repurpose_mc_"))
    out_dir = _output_dir("multi_clip")
    job_tag = uuid.uuid4().hex[:10]
    final_name = f"long_video_{job_tag}.mp4"
    final_path = out_dir / final_name
    srt_url: Optional[str] = None

    try:
        report(5, "normalizing", f"Preparing {len(clips)} clips for {width}x{height} @ {fps}fps...")
        segments: List[Tuple[str, float]] = []

        # Optional Intro
        intro = payload.get("intro") or {}
        if intro.get("enabled") and (intro.get("media_url") or (intro.get("text") or "").strip()):
            intro_out = str(tmp_dir / "seg_intro.mp4")
            dur = _create_intro_outro_segment(intro, intro_out, width=width, height=height, fps=fps, crf=crf)
            segments.append((intro_out, dur))

        # Main Clips
        fade_in_s = t_dur if t_type in ("fade_in", "fade_to_black") else 0.0
        fade_out_s = t_dur if t_type in ("fade_out", "fade_to_black") else 0.0
        for idx, clip in enumerate(clips):
            pct = 10 + int((idx / len(clips)) * 45)
            report(pct, "normalizing", f"Normalizing clip {idx + 1}/{len(clips)}: {clip.get('name', 'Clip')}")
            src = VideoEditorService.resolve_media_path(clip["url"])
            seg_out = str(tmp_dir / f"seg_{idx:02d}.mp4")
            dur = _create_normalized_segment(
                src, seg_out,
                width=width, height=height, fps=fps, crf=crf,
                trim_start=float(clip.get("trim_start") or 0.0),
                trim_end=clip.get("trim_end"),
                volume=float(clip.get("volume", 1.0)),
                muted=bool(clip.get("muted", False)),
                fade_in_s=fade_in_s,
                fade_out_s=fade_out_s,
            )
            segments.append((seg_out, dur))

        # Optional Outro
        outro = payload.get("outro") or {}
        if outro.get("enabled") and (outro.get("media_url") or (outro.get("text") or "").strip()):
            outro_out = str(tmp_dir / "seg_outro.mp4")
            dur = _create_intro_outro_segment(outro, outro_out, width=width, height=height, fps=fps, crf=crf)
            segments.append((outro_out, dur))

        report(60, "merging", f"Merging {len(segments)} segments with '{t_type}' transition...")
        merged_path = str(tmp_dir / "merged.mp4")
        total_dur = _concat_segments(
            segments, merged_path,
            transition_type=t_type,
            transition_dur=t_dur,
            crf=crf,
            tmp_dir=tmp_dir,
        )

        # Optional Text Overlays & Burned-In Subtitles
        overlays = payload.get("overlays") or []
        sub_cfg = payload.get("subtitles") or {}
        sub_items = sub_cfg.get("items") or []
        vf_post: List[str] = []

        if sub_cfg.get("enabled") and sub_items:
            srt_text = build_srt_content(sub_items)
            srt_name = f"subtitles_{job_tag}.srt"
            srt_file = out_dir / srt_name
            srt_file.write_text(srt_text, encoding="utf-8")
            srt_url = f"/api/v1/multi-clip/download/{srt_name}"
            if sub_cfg.get("burn_in", True):
                esc_srt = _escape_filter_path(str(srt_file))
                fsize = int(sub_cfg.get("font_size", 22))
                pos = sub_cfg.get("position", "bottom")
                align = 2 if pos == "bottom" else (5 if pos == "center" else 8)
                margin_v = 36 if pos != "center" else 0
                style = f"FontSize={fsize},Alignment={align},MarginV={margin_v},Outline=2,Shadow=1"
                vf_post.append(f"subtitles='{esc_srt}':force_style='{style}'")

        for ov in overlays:
            ov_text = str(ov.get("text") or "").strip()
            if not ov_text:
                continue
            st = max(0.0, float(ov.get("start_time", 0.0)))
            et = max(st + 0.2, float(ov.get("end_time", st + 3.0)))
            fsize = int(ov.get("font_size", 42))
            color = _hex_to_ffmpeg_color(ov.get("color", "#FFFFFF"), "white")
            bg = _hex_to_ffmpeg_color(ov.get("bg_color", "#000000"), "black")
            bg_op = max(0.0, min(1.0, float(ov.get("bg_opacity", 0.55))))
            y_expr = _position_y_expr(ov.get("position", "top"))
            vf_post.append(
                f"drawtext={_fontfile_opt()}text='{_escape_drawtext(ov_text)}':fontsize={fsize}:fontcolor={color}:"
                f"box=1:boxcolor={bg}@{bg_op:.2f}:boxborderw=10:"
                f"x=(w-text_w)/2:y={y_expr}:enable='between(t,{st:.3f},{et:.3f})'"
            )

        current_video = merged_path
        if vf_post:
            report(78, "overlays", "Applying text overlays and subtitles...")
            styled_path = str(tmp_dir / "styled.mp4")
            cmd = [
                _ffmpeg_exe(), "-y",
                "-i", current_video,
                "-vf", ",".join(vf_post),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf),
                "-c:a", "copy",
                "-movflags", "+faststart",
                styled_path,
            ]
            _run(cmd, desc="apply_overlays_subtitles")
            current_video = styled_path

        # Optional Background Music mixing (loop + fade in/out)
        music = payload.get("music") or {}
        music_url = (music.get("url") or "").strip()
        if music_url:
            report(88, "audio_mix", "Mixing background music track...")
            music_path = VideoEditorService.resolve_media_path(music_url)
            orig_vol = float(music.get("original_volume", 1.0))
            mus_vol = float(music.get("volume", 0.35))
            fi = float(music.get("fade_in", 1.0))
            fo = float(music.get("fade_out", 1.5))
            loop = bool(music.get("loop", True))

            cmd = [_ffmpeg_exe(), "-y", "-i", current_video]
            if loop:
                cmd += ["-stream_loop", "-1"]
            cmd += ["-i", music_path]

            mus_af = [f"volume={mus_vol:.3f}"]
            if fi > 0:
                mus_af.append(f"afade=t=in:st=0:d={min(fi, total_dur / 2):.3f}")
            if fo > 0 and total_dur > fo:
                mus_af.append(f"afade=t=out:st={max(0.0, total_dur - fo):.3f}:d={min(fo, total_dur / 2):.3f}")
            mus_af.append(f"atrim=0:{total_dur:.3f}")
            mus_af.append("asetpts=PTS-STARTPTS")

            fc = (
                f"[0:a]volume={orig_vol:.3f}[orig];"
                f"[1:a]{','.join(mus_af)}[bg];"
                f"[orig][bg]amix=inputs=2:duration=first:dropout_transition=2[aout]"
            )
            cmd += [
                "-filter_complex", fc,
                "-map", "0:v:0", "-map", "[aout]",
                "-c:v", "copy",
                "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
                "-shortest",
                "-movflags", "+faststart",
                str(final_path),
            ]
            _run(cmd, desc="mix_background_music")
        else:
            shutil.copyfile(current_video, final_path)

        report(96, "verifying", "Verifying final MP4 with FFprobe...")
        meta = probe_media(str(final_path))
        if not meta["has_video"] or meta["duration"] <= 0:
            raise ExternalServiceException("Final rendered MP4 failed FFprobe verification.")

        report(100, "completed", "Long video rendered successfully.")
        return {
            "output_url": f"/media/multi_clip/{final_name}",
            "download_url": f"/api/v1/multi-clip/download/{final_name}",
            "srt_url": srt_url,
            "file_path": str(final_path),
            "filename": final_name,
            "metadata": meta,
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
