import os
import sys
import subprocess

backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app.services.video_highlight_service import VideoHighlightService
from app.services.video_editor_service import VideoEditorService
from app.core.config import settings
import imageio_ffmpeg

def main():
    print("=" * 60)
    print("TESTING YOUTUBE DOWNLOAD & HIGHLIGHT PIPELINE")
    print("=" * 60)

    url = "https://www.youtube.com/watch?v=jNQXAC9IVRw"
    print(f"Step 1: Downloading YouTube URL: {url}")
    local_path = VideoEditorService.resolve_media_path(url)
    print(f"Resolved local path: {local_path}")
    assert os.path.exists(local_path), "Downloaded file must exist on disk"
    file_size = os.path.getsize(local_path)
    print(f"File size: {file_size} bytes")
    assert file_size > 100000, f"File too small ({file_size} bytes)"

    print("\nStep 2: Probing Media Info via FFmpeg...")
    info = VideoEditorService.get_media_info(local_path)
    print(f"Info: {info['width']}x{info['height']}, duration: {info['duration']}s")
    assert info["duration"] > 0, "Video duration must be > 0"

    print("\nStep 3: Extracting Audio & Transcribing with Whisper...")
    trans = VideoHighlightService.transcribe_speech(local_path)
    print(f"Has speech: {trans['has_speech']}")
    print(f"Language: {trans['language']}")
    print(f"Segments ({len(trans['segments'])}):")
    for s in trans["segments"]:
        print(f"  [{s['start']}s -> {s['end']}s]: {s['text']}")
    assert trans["has_speech"] is True, "Expected speech in YouTube video"
    assert len(trans["segments"]) > 0, "Expected at least 1 segment"

    print("\nStep 4: Detecting AI Highlights...")
    detect_res = VideoHighlightService.detect_highlights(
        video_path=local_path,
        transcript_data=trans,
        custom_instructions="Find elephant discussion",
        target_count=2,
        return_dict=True
    )
    highlights = detect_res.get("highlights", [])
    print(f"Highlights ({len(highlights)}):")
    for h in highlights:
        print(f"  * [{h['id']}] Score: {h['score']}/100 | {h['title']} ({h['start_time']}s - {h['end_time']}s)")
        print(f"    Excerpt: {h['transcript_excerpt']}")
    assert len(highlights) > 0, "Expected at least 1 highlight"

    top = highlights[0]
    print("\nStep 5: Rendering 9:16 Vertical Clip with Smart Face Crop & Captions...")
    rendered = VideoHighlightService.render_highlight_clip(
        video_path=local_path,
        start_time=top["start_time"],
        end_time=top["end_time"],
        aspect_ratio="9:16",
        crop_mode="smart_crop",
        burn_subtitles=True,
        subtitles=top.get("subtitles"),
        subtitle_style="hormozi"
    )
    print(f"Rendered clip: {rendered['filename']} ({rendered['file_size']} bytes, {rendered['width']}x{rendered['height']})")
    assert os.path.exists(rendered["file_path"]), "Rendered clip must exist"
    assert rendered["file_size"] > 50000, "Rendered clip too small"

    print("\n" + "=" * 60)
    print("YOUTUBE PIPELINE TEST PASSED COMPLETELY!")
    print("=" * 60)

if __name__ == "__main__":
    main()
