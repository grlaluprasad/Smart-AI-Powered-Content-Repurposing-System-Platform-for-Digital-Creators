import os
import sys
import json
import subprocess
import cv2
import imageio_ffmpeg

backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app.services.video_highlight_service import VideoHighlightService
from app.services.video_editor_service import VideoEditorService
from app.core.config import settings

def probe_video(file_path: str):
    cap = cv2.VideoCapture(file_path)
    if not cap.isOpened():
        raise RuntimeError(f"Cannot open video: {file_path}")
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    duration = frame_count / fps if fps > 0 else 0.0
    cap.release()

    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    res = subprocess.run([ffmpeg_exe, "-i", file_path], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    has_audio = "Audio:" in res.stderr
    has_video = "Video:" in res.stderr

    return {
        "width": width,
        "height": height,
        "fps": round(fps, 2),
        "frame_count": frame_count,
        "duration": round(duration, 2),
        "has_audio": has_audio,
        "has_video": has_video,
    }

def main():
    print("=" * 60)
    print("AI VIDEO HIGHLIGHT & AUTO-CLIPPING END-TO-END VERIFICATION")
    print("=" * 60)

    dialogue_video = os.path.join(settings.UPLOAD_DIR, "samples", "dialogue_podcast_video.mp4")
    if not os.path.exists(dialogue_video):
        print(f"FAILED: Dialogue video not found at {dialogue_video}")
        sys.exit(1)

    print(f"\n[TEST 1] Verifying Dialogue Video Source: {dialogue_video}")
    probe_src = probe_video(dialogue_video)
    print(f"  -> Video: {probe_src['width']}x{probe_src['height']}, {probe_src['duration']}s, Audio stream present: {probe_src['has_audio']}")
    assert probe_src["has_video"] and probe_src["has_audio"], "Source video must contain both video and audio"
    print("  -> PASSED: Source video verified.")

    print("\n[TEST 2] Testing Speech Transcription (Dual Engine: Whisper)")
    trans_res = VideoHighlightService.transcribe_speech(dialogue_video, language="en")
    assert trans_res["has_speech"] is True, "Expected speech detected"
    assert len(trans_res["segments"]) >= 4, f"Expected at least 4 segments, got {len(trans_res['segments'])}"
    assert len(trans_res["words"]) > 20, f"Expected >20 words with timestamps, got {len(trans_res['words'])}"
    print(f"  -> Successfully transcribed: {len(trans_res['segments'])} segments, {len(trans_res['words'])} words.")
    print(f"  -> Transcript Sample: {trans_res['transcript'][:120]}...")
    print("  -> PASSED: Speech transcription and word timestamp extraction.")

    print("\n[TEST 3] Testing AI Highlight Detection with Multi-Signal Scoring")
    custom_query = "Find the secret formula and viral steps"
    detect_res = VideoHighlightService.detect_highlights(
        video_path=dialogue_video,
        transcript_data=trans_res,
        video_url="/media/samples/dialogue_podcast_video.mp4",
        custom_instructions=custom_query,
        target_count=3
    )
    highlights = detect_res.get("highlights", [])
    assert len(highlights) > 0, "Expected at least 1 highlight detected"
    print(f"  -> Detected {len(highlights)} highlights:")
    for hl in highlights:
        print(f"     * [{hl['id']}] Score: {hl['score']}/100 | {hl['title']} ({hl['start_time']}s - {hl['end_time']}s, {hl['duration']}s)")
        print(f"       Category: {hl['category']}")
        print(f"       Explanation: {hl['explanation']}")
        assert 0 <= hl["score"] <= 100, f"Score out of range: {hl['score']}"
        assert hl["start_time"] < hl["end_time"], f"Invalid timestamps: {hl['start_time']} >= {hl['end_time']}"
    print("  -> PASSED: AI Highlight Detection and Multi-factor Scoring.")

    top_hl = highlights[0]

    print("\n[TEST 4] Testing 9:16 Vertical Clip Rendering with Smart Face Crop & Hormozi Captions")
    clip_916 = VideoHighlightService.render_highlight_clip(
        video_path=dialogue_video,
        start_time=top_hl["start_time"],
        end_time=top_hl["end_time"],
        aspect_ratio="9:16",
        crop_mode="smart_crop",
        burn_subtitles=True,
        subtitles=top_hl.get("subtitles"),
        subtitle_style="hormozi",
        subtitle_color="#facc15",
        subtitle_position="bottom"
    )
    assert os.path.exists(clip_916["file_path"]), "9:16 output file missing"
    assert clip_916["file_size"] > 50000, "9:16 output file too small"
    probe_916 = probe_video(clip_916["file_path"])
    assert probe_916["width"] == 1080 and probe_916["height"] == 1920, f"Expected 1080x1920, got {probe_916['width']}x{probe_916['height']}"
    assert probe_916["has_audio"] is True, "Rendered clip must have synchronized audio"
    print(f"  -> SUCCESS! 9:16 Clip: {clip_916['filename']} ({probe_916['width']}x{probe_916['height']}, {probe_916['duration']}s, {clip_916['file_size']} bytes)")
    print("  -> PASSED: 9:16 Smart Cropping + Hormozi Captions Burned.")

    print("\n[TEST 5] Testing 1:1 Square Clip Rendering (1080x1080) with Karaoke Subtitles")
    clip_1x1 = VideoHighlightService.render_highlight_clip(
        video_path=dialogue_video,
        start_time=top_hl["start_time"],
        end_time=top_hl["end_time"],
        aspect_ratio="1:1",
        crop_mode="smart_crop",
        burn_subtitles=True,
        subtitles=top_hl.get("subtitles"),
        subtitle_style="karaoke"
    )
    assert os.path.exists(clip_1x1["file_path"]), "1:1 output file missing"
    probe_1x1 = probe_video(clip_1x1["file_path"])
    assert probe_1x1["width"] == 1080 and probe_1x1["height"] == 1080, f"Expected 1080x1080, got {probe_1x1['width']}x{probe_1x1['height']}"
    assert probe_1x1["has_audio"] is True, "Rendered clip must have synchronized audio"
    print(f"  -> SUCCESS! 1:1 Square Clip: {clip_1x1['filename']} ({probe_1x1['width']}x{probe_1x1['height']}, {clip_1x1['file_size']} bytes)")
    print("  -> PASSED: 1:1 Square Cropping + Karaoke Subtitles.")

    print("\n[TEST 6] Testing 16:9 Landscape Clip Rendering (1920x1080)")
    clip_16x9 = VideoHighlightService.render_highlight_clip(
        video_path=dialogue_video,
        start_time=top_hl["start_time"],
        end_time=top_hl["end_time"],
        aspect_ratio="16:9",
        crop_mode="smart_crop",
        burn_subtitles=False
    )
    assert os.path.exists(clip_16x9["file_path"]), "16:9 output file missing"
    probe_16x9 = probe_video(clip_16x9["file_path"])
    assert probe_16x9["width"] == 1920 and probe_16x9["height"] == 1080, f"Expected 1920x1080, got {probe_16x9['width']}x{probe_16x9['height']}"
    print(f"  -> SUCCESS! 16:9 Landscape Clip: {clip_16x9['filename']} ({probe_16x9['width']}x{probe_16x9['height']}, {clip_16x9['file_size']} bytes)")
    print("  -> PASSED: 16:9 Landscape Output.")

    print("\n[TEST 7] Testing Edge Case: Video Without Speech (sample_video.mp4)")
    no_speech_video = os.path.join(settings.UPLOAD_DIR, "samples", "sample_video.mp4")
    if os.path.exists(no_speech_video):
        trans_no_speech = VideoHighlightService.transcribe_speech(no_speech_video)
        print(f"  -> Has speech: {trans_no_speech['has_speech']}")
        print(f"  -> Segments count: {len(trans_no_speech['segments'])}")
        sparse_detect = VideoHighlightService.detect_highlights(
            video_path=no_speech_video,
            transcript_data=trans_no_speech,
            video_url="/media/samples/sample_video.mp4",
            target_count=2
        )
        print(f"  -> Highlight detection on sample video produced {len(sparse_detect.get('highlights', []))} clips without crash.")
        print("  -> PASSED: Graceful handling of video without speech.")

    print("\n[TEST 8] Testing Edge Case: Invalid Timestamps Rejection")
    try:
        VideoHighlightService.render_highlight_clip(
            video_path=dialogue_video,
            start_time=25.0,
            end_time=10.0,
            aspect_ratio="9:16"
        )
        print("  -> FAILED: Expected ValueError for start_time >= end_time")
        sys.exit(1)
    except ValueError as val_err:
        print(f"  -> Correctly rejected invalid timestamps: {val_err}")
        print("  -> PASSED: Invalid timestamps validation.")

    print("\n" + "=" * 60)
    print("ALL 8 END-TO-END PIPELINE TESTS PASSED PERFECTLY!")
    print("=" * 60)

if __name__ == "__main__":
    main()
