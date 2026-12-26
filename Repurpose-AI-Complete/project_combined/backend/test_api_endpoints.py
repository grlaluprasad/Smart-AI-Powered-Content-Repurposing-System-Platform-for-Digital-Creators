import os
import sys

backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from fastapi.testclient import TestClient
from app.main import app

def test_api():
    client = TestClient(app)

    print("Testing GET /health...")
    r = client.get("/health")
    print(f"Health response: {r.status_code}")
    assert r.status_code == 200

    print("Testing POST /api/v1/video-editor/highlights/detect...")
    detect_payload = {
        "video_url": "/media/samples/dialogue_podcast_video.mp4",
        "custom_instructions": "Find the secret formula and viral steps",
        "target_count": 2
    }
    r = client.post("/api/v1/video-editor/highlights/detect", json=detect_payload)
    print(f"Detect status: {r.status_code}")
    assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"
    data = r.json().get("data", {})
    assert "highlights" in data
    assert len(data["highlights"]) > 0
    top = data["highlights"][0]
    print(f"  -> Top Highlight: {top['title']} (Score: {top['score']}/100, {top['start_time']}s - {top['end_time']}s)")

    print("Testing POST /api/v1/video-editor/highlights/render-clip...")
    render_payload = {
        "video_url": "/media/samples/dialogue_podcast_video.mp4",
        "start_time": top["start_time"],
        "end_time": top["end_time"],
        "aspect_ratio": "9:16",
        "crop_mode": "smart_crop",
        "burn_subtitles": True,
        "subtitles": top.get("subtitles", []),
        "subtitle_style": "hormozi",
        "subtitle_color": "#facc15"
    }
    r = client.post("/api/v1/video-editor/highlights/render-clip", json=render_payload)
    print(f"Render status: {r.status_code}")
    assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"
    clip_info = r.json().get("data", {})
    assert "output_url" in clip_info
    print(f"  -> Rendered Clip URL: {clip_info['output_url']}, Dimensions: {clip_info['width']}x{clip_info['height']}")

    print("\nAPI ENDPOINTS VERIFIED SUCCESSFULLY OVER HTTP!")

if __name__ == "__main__":
    test_api()
