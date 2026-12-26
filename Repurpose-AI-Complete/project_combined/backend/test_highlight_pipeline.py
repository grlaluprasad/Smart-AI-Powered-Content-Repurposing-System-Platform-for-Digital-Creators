import os
import sys

# Ensure backend root is in sys.path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.services.video_editor_service import VideoEditorService
from app.services.video_highlight_service import VideoHighlightService

def main():
    sample = "uploads/samples/sample_video.mp4"
    print("1. Resolving sample video:", sample)
    local_path = VideoEditorService.resolve_media_path(sample)
    print("Resolved path:", local_path, "Exists:", os.path.exists(local_path))

    info = VideoEditorService.get_media_info(local_path)
    print("Media Info:", info)

    print("\n2. Extracting clean audio...")
    audio_path = VideoHighlightService.extract_clean_audio(local_path)
    print("Extracted audio to:", audio_path, "Size:", os.path.getsize(audio_path))

    print("\n3. Analyzing audio energy...")
    energy = VideoHighlightService.analyze_audio_energy(audio_path)
    print(f"Energy intervals: {len(energy)}, First 3: {energy[:3]}")

    print("\n4. Transcribing audio...")
    tx = VideoHighlightService.transcribe_speech(local_path)
    print("Has speech:", tx.get("has_speech"))
    print("Text:", tx.get("text"))
    print("Segments count:", len(tx.get("segments", [])))
    print("Words count:", len(tx.get("words", [])))

    print("\n5. Detecting AI highlights...")
    highlights = VideoHighlightService.detect_highlights(
        local_path,
        tx,
        custom_instructions="Find the most interesting key points",
        target_count=3,
    )
    print(f"Detected {len(highlights)} highlights:")
    for h in highlights:
        print(f" - [{h['id']}] {h['title']} ({h['start_time']}s - {h['end_time']}s, score: {h['score']}) [{h['category']}]")
        print(f"   Explanation: {h['explanation']}")

    if highlights:
        top = highlights[0]
        print(f"\n6. Testing clip rendering for highlight {top['id']} (9:16 vertical)...")
        rendered = VideoHighlightService.render_highlight_clip(
            video_url=local_path,
            start_time=top["start_time"],
            end_time=top["end_time"],
            aspect_ratio="9:16",
            crop_mode="smart_crop",
            subtitles=top["subtitles"],
            burn_subtitles=True,
            subtitle_style="hormozi",
        )
        print("Rendered clip:", rendered)
        assert os.path.exists(rendered["file_path"]), "Rendered clip must exist on disk"
        assert rendered["file_size"] > 1000, "Rendered clip must have valid file size"
        print("Verification SUCCESS! Rendered clip exists with size:", rendered["file_size"])

if __name__ == "__main__":
    main()

