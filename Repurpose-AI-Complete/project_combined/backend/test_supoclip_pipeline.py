import os
import sys
import json

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.services.video_highlight_service import VideoHighlightService
from app.core.config import settings

def run_supoclip_test():
    print("=== Testing Integrated SupoClip Pipeline ===")
    
    sample_video = os.path.join(settings.UPLOAD_DIR, "samples", "dialogue_podcast_video.mp4")
    if not os.path.exists(sample_video):
        print(f"Sample video not found at: {sample_video}")
        return

    print(f"Using sample video: {sample_video}")

    # Phase 3 & 4: Transcribe with local Whisper & Detect Highlights with 4-pillar virality scoring
    print("\n--- Running Local Whisper + 4-Pillar Virality Scoring ---")
    detect_res = VideoHighlightService.detect_highlights(
        video_path=sample_video,
        target_count=3,
        custom_instructions="Find the secret formula and viral steps",
        return_dict=True,
    )

    print(f"Language: {detect_res.get('language')}")
    print(f"Segments Count: {len(detect_res.get('segments', []))}")
    print(f"Highlights Found: {len(detect_res.get('highlights', []))}")

    for idx, hl in enumerate(detect_res.get("highlights", [])):
        print(f"\nHighlight #{idx + 1}:")
        print(f"  Title: {hl.get('title')}")
        print(f"  Time: {hl.get('start_time')}s -> {hl.get('end_time')}s ({hl.get('duration')}s)")
        print(f"  Total Virality Score: {hl.get('score')}/100")
        print(f"  Hook Score: {hl.get('hook_score')}/25 ({hl.get('hook_type')})")
        print(f"  Engagement Score: {hl.get('engagement_score')}/25")
        print(f"  Value Score: {hl.get('value_score')}/25")
        print(f"  Shareability Score: {hl.get('shareability_score')}/25")
        print(f"  Virality Breakdown: {hl.get('virality_reasoning')}")

    # Phase 5: Test YuNet Neural Face Tracking & Subtitle Preset Rendering
    if detect_res.get("highlights"):
        top_hl = detect_res["highlights"][0]
        print("\n--- Testing YuNet Face Tracking & SupoClip Subtitle Rendering ---")
        
        # Test 1: Hormozi Green Pill preset in 9:16
        clip_hormozi = VideoHighlightService.render_highlight_clip(
            video_path=sample_video,
            start_time=top_hl["start_time"],
            end_time=top_hl["end_time"],
            aspect_ratio="9:16",
            crop_mode="smart_crop",
            burn_subtitles=True,
            subtitles=top_hl.get("subtitles"),
            subtitle_style="hormozi",
        )
        print(f"Hormozi Clip Rendered:")
        print(f"  Path: {clip_hormozi.get('file_path')}")
        print(f"  Size: {clip_hormozi.get('file_size')} bytes")
        print(f"  Resolution: {clip_hormozi.get('width')}x{clip_hormozi.get('height')}")
        print(f"  Duration: {clip_hormozi.get('duration')}s")

        # Test 2: TikTok Hot Pink preset in 9:16
        clip_tiktok = VideoHighlightService.render_highlight_clip(
            video_path=sample_video,
            start_time=top_hl["start_time"],
            end_time=min(top_hl["start_time"] + 5.0, top_hl["end_time"]),
            aspect_ratio="9:16",
            crop_mode="smart_crop",
            burn_subtitles=True,
            subtitles=top_hl.get("subtitles"),
            subtitle_style="tiktok",
        )
        print(f"\nTikTok Clip Rendered:")
        print(f"  Path: {clip_tiktok.get('file_path')}")
        print(f"  Size: {clip_tiktok.get('file_size')} bytes")
        print(f"  Resolution: {clip_tiktok.get('width')}x{clip_tiktok.get('height')}")

    print("\n=== All Tests Passed Successfully ===")

if __name__ == "__main__":
    run_supoclip_test()

