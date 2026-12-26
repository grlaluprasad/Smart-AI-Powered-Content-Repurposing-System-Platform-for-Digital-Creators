import os
import sys
import json

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.services.video_highlight_service import VideoHighlightService
from app.services.video_editor_service import VideoEditorService
from app.core.config import settings

def test():
    print("=== Testing Local Whisper Highlight Detection ===")
    
    # Test with standard sample video
    sample_video = os.path.join(settings.UPLOAD_DIR, "samples", "dialogue_podcast_video.mp4")
    if not os.path.exists(sample_video):
        # Fallback to any valid mp4
        for root, dirs, files in os.walk(settings.UPLOAD_DIR):
            for f in files:
                cand = os.path.join(root, f)
                if f.endswith(".mp4") and not f.startswith("thumb_") and os.path.getsize(cand) > 500000:
                    sample_video = cand
                    break
            if sample_video and os.path.exists(sample_video):
                break

    if not sample_video:
        print("No sample mp4 found in uploads dir.")
        return

    print(f"Sample video found: {sample_video} ({os.path.getsize(sample_video)} bytes)")

    # Run detect_highlights
    res = VideoHighlightService.detect_highlights(
        video_path=sample_video,
        target_count=3,
        custom_instructions="Find the secret formula and viral steps",
        return_dict=True,
    )

    print("Highlight detection completed successfully!")
    print(f"Video URL: {res.get('video_url')}")
    print(f"Duration: {res.get('duration')}s")
    print(f"Detected Language: {res.get('language')}")
    print(f"Has Speech: {res.get('has_speech')}")
    print(f"Full Transcript: {res.get('transcript')[:150]}...")
    print(f"Transcript Segments: {len(res.get('segments', []))}")
    print(f"Detected Highlights Count: {len(res.get('highlights', []))}")

    for idx, hl in enumerate(res.get("highlights", [])):
        print(f"\nHighlight #{idx + 1}:")
        print(f"  Title: {hl.get('title')}")
        print(f"  Time: {hl.get('start_time')}s -> {hl.get('end_time')}s (duration: {hl.get('duration')}s)")
        print(f"  Score: {hl.get('score')}/100")
        print(f"  Category: {hl.get('category')}")
        print(f"  Reason: {hl.get('reason')}")
        print(f"  Excerpt: {hl.get('transcript_excerpt')}")

    # Now test rendering a 9:16 clip from the top highlight
    if res.get("highlights"):
        top_hl = res["highlights"][0]
        print(f"\nTesting 9:16 vertical render for Highlight 1...")
        clip = VideoHighlightService.render_highlight_clip(
            video_path=sample_video,
            start_time=top_hl["start_time"],
            end_time=top_hl["end_time"],
            aspect_ratio="9:16",
            crop_mode="smart_crop",
            burn_subtitles=True,
            subtitles=top_hl.get("subtitles"),
            subtitle_style="hormozi",
        )
        print("Clip rendered successfully!")
        print(f"Output URL: {clip.get('output_url')}")
        print(f"File Path: {clip.get('file_path')}")
        print(f"Dimensions: {clip.get('width')}x{clip.get('height')}")
        print(f"File Size: {clip.get('file_size')} bytes")
        print(f"Duration: {clip.get('duration')}s")

if __name__ == "__main__":
    test()
