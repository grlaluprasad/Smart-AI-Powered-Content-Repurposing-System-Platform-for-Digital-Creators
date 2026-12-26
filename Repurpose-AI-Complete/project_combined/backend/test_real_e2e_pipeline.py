import time
import requests
import json
import os
import sys

BASE_URL = "http://localhost:8000/api/v1"

def test_full_e2e_workflow():
    print("=================================================================")
    print("       STARTING REAL END-TO-END PIPELINE VERIFICATION TEST       ")
    print("=================================================================")
    
    # 1. Start Analysis Job (Matching Frontend handleAnalyzeAndDetect)
    print("\n--- STEP 1: Submitting Highlight Detection Job to Backend ---")
    start_payload = {
        "video_url": "uploads/samples/dialogue_podcast_video.mp4",
        "custom_instructions": "Find the secret formula and viral steps",
        "target_count": 3,
        "max_scan_duration": 180.0
    }
    
    t0 = time.time()
    res = requests.post(f"{BASE_URL}/video-editor/highlights/analyze-job", json=start_payload)
    print(f"Status Code: {res.status_code}")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    
    body = res.json()
    job_id = body.get("data", {}).get("job_id")
    print(f"Job ID Created: {job_id}")
    assert job_id, "No job_id returned"

    # 2. Poll Job Status across all 8 stages
    print("\n--- STEP 2: Polling 8-Stage Pipeline Progress ---")
    completed_data = None
    for attempt in range(60):
        time.sleep(2)
        status_res = requests.get(f"{BASE_URL}/video-editor/highlights/job-status/{job_id}")
        assert status_res.status_code == 200, f"Poll error: {status_res.status_code}"
        
        status_body = status_res.json().get("data", {})
        status = status_body.get("status")
        progress = status_body.get("progress")
        stage_idx = status_body.get("stage_index")
        stage_msg = status_body.get("stage_message")
        
        print(f"[{time.time()-t0:.1f}s] Stage {stage_idx}/8 ({progress}%): {stage_msg} [Status: {status}]")
        
        if status == "completed":
            completed_data = status_body.get("data")
            break
        elif status == "failed":
            raise RuntimeError(f"Job failed: {status_body.get('error')}")
            
    assert completed_data, "Job did not complete within timeout"
    print("\n[SUCCESS] Background highlight analysis completed successfully!")
    
    # 3. Inspect Detected Highlights & 4-Pillar Virality Breakdown
    print("\n--- STEP 3: Verifying Detected Highlights & Virality Metrics ---")
    highlights = completed_data.get("highlights", [])
    segments = completed_data.get("segments", [])
    print(f"Total Transcript Segments: {len(segments)}")
    print(f"Total Highlights Detected: {len(highlights)}")
    assert len(highlights) > 0, "Expected at least 1 highlight candidate"
    
    top_hl = highlights[0]
    print(f"\nTop Candidate Highlight:")
    print(f"  Title: {top_hl.get('title')}")
    print(f"  Timestamp: {top_hl.get('start_time')}s -> {top_hl.get('end_time')}s ({top_hl.get('duration')}s)")
    print(f"  Total Virality Score: {top_hl.get('score')}/100")
    print(f"  4-Pillar Breakdown:")
    print(f"    - Hook Score: {top_hl.get('hook_score')}/25 ({top_hl.get('hook_type')})")
    print(f"    - Engagement Score: {top_hl.get('engagement_score')}/25")
    print(f"    - Value Score: {top_hl.get('value_score')}/25")
    print(f"    - Shareability Score: {top_hl.get('shareability_score')}/25")
    print(f"  Virality Reasoning: {top_hl.get('virality_reasoning')}")
    print(f"  Transcript Excerpt: {top_hl.get('transcript_excerpt')}")

    # 4. Render Real 9:16 Vertical Clip with YuNet Face Crop & Hormozi Animated Captions
    print("\n--- STEP 4: Rendering Real 9:16 Vertical MP4 Clip (FFmpeg + YuNet) ---")
    render_payload = {
        "video_url": "uploads/samples/dialogue_podcast_video.mp4",
        "start_time": top_hl["start_time"],
        "end_time": top_hl["end_time"],
        "title": top_hl["title"],
        "aspect_ratio": "9:16",
        "crop_mode": "smart_crop",
        "burn_subtitles": True,
        "subtitles": top_hl.get("subtitles", []),
        "subtitle_style": "hormozi",
        "subtitle_color": "#facc15",
        "subtitle_position": "bottom"
    }
    
    t_render = time.time()
    render_res = requests.post(f"{BASE_URL}/video-editor/highlights/render-clip", json=render_payload)
    print(f"Render API Status Code: {render_res.status_code}")
    assert render_res.status_code == 200, f"Render failed: {render_res.text}"
    
    render_data = render_res.json().get("data", {})
    output_url = render_data.get("output_url")
    file_path = render_data.get("file_path")
    filename = render_data.get("filename")
    duration = render_data.get("duration")
    width = render_data.get("width")
    height = render_data.get("height")
    file_size = render_data.get("file_size")
    
    print(f"Render completed in {time.time()-t_render:.2f}s!")
    print(f"  Output URL: {output_url}")
    print(f"  File Path: {file_path}")
    print(f"  Filename: {filename}")
    print(f"  Resolution: {width}x{height} (9:16 Vertical)")
    print(f"  Duration: {duration}s")
    print(f"  File Size: {file_size} bytes ({file_size/1024/1024:.2f} MB)")
    
    assert os.path.exists(file_path), f"Output file does not exist on disk: {file_path}"
    assert file_size > 50000, f"File size too small ({file_size} bytes)"
    assert width == 1080 and height == 1920, f"Expected 1080x1920, got {width}x{height}"

    # 5. Verify HTTP Download Stream (Matches Frontend 'Save MP4' button)
    print("\n--- STEP 5: Verifying Real Video Download via HTTP ---")
    download_url = f"http://localhost:8000{output_url}"
    dl_res = requests.get(download_url, stream=True)
    print(f"Download URL: {download_url}")
    print(f"Download Status Code: {dl_res.status_code}")
    assert dl_res.status_code == 200, f"Failed to download clip: {dl_res.status_code}"
    
    content_type = dl_res.headers.get("content-type", "")
    print(f"Content-Type: {content_type}")
    first_chunk = next(dl_res.iter_content(chunk_size=1024))
    print(f"Successfully received initial video stream chunk ({len(first_chunk)} bytes)")
    
    print("\n=================================================================")
    print("   [SUCCESS] ALL END-TO-END PIPELINE TESTS PASSED COMPLETELY!    ")
    print(f"   Generated Clip: {filename} ({width}x{height}, {duration}s)   ")
    print("=================================================================")

if __name__ == "__main__":
    test_full_e2e_workflow()

