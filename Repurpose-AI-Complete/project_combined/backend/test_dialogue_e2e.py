import sys, os
base_dir = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, base_dir)

from app.services.video_highlight_service import VideoHighlightService

target = os.path.join(base_dir, "uploads", "samples", "dialogue_podcast_video.mp4")
print("1. Transcribing dialogue video:", target)
res = VideoHighlightService.transcribe_speech(target)
print("\n--- Transcription Results ---")
print("Has speech:", res["has_speech"])
print("Language:", res["language"])
print("Duration:", res["duration"])
print("Full Text:\n", res["text"])
print(f"\nSegments ({len(res['segments'])}):")
for s in res["segments"]:
    print(f"[{s['speaker']}] ({s['start']}s -> {s['end']}s): {s['text']}")

print("\n--- Testing Highlight Detection ---")
hl = VideoHighlightService.detect_highlights(
    target,
    res,
    custom_instructions="Find the secret formula and viral steps",
    min_duration=8.0,
    max_duration=25.0,
    target_count=3,
)
print(f"Detected {len(hl)} highlights:")
for h in hl:
    print(f" * [{h['id']}] Score: {h['score']}/100 | {h['title']} ({h['start_time']}s - {h['end_time']}s, {h['duration']}s)")
    print(f"   Category: {h['category']}")
    print(f"   Explanation: {h['explanation']}")
    print(f"   Excerpt: {h['transcript_excerpt']}")

print("\n--- Testing Render 9:16 Vertical Clip with Hormozi Captions ---")
top = hl[0]
clip_res = VideoHighlightService.render_highlight_clip(
    video_url=target,
    start_time=top["start_time"],
    end_time=top["end_time"],
    aspect_ratio="9:16",
    crop_mode="smart_crop",
    subtitles=top["subtitles"],
    burn_subtitles=True,
    subtitle_style="hormozi",
    subtitle_color="#facc15",
)
print("Rendered clip:", clip_res)
assert os.path.exists(clip_res["file_path"]), "Clip file must exist"
assert clip_res["file_size"] > 1000, "Clip size must be > 1000"
print(f"SUCCESS! Rendered clip at: {clip_res['file_path']} ({clip_res['file_size']} bytes)")

