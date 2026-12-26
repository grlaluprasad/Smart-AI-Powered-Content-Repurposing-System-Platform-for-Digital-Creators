import urllib.request
import json

url = "http://localhost:8000/api/v1/video-editor/highlights/render-clip"
payload = {
    "video_url": "/media/samples/dialogue_podcast_video.mp4",
    "start_time": 0.0,
    "end_time": 8.92,
    "aspect_ratio": "9:16",
    "crop_mode": "smart_crop",
    "burn_subtitles": True,
    "subtitle_style": "hormozi",
    "subtitle_color": "#facc15"
}

req = urllib.request.Request(
    url,
    data=json.dumps(payload).encode("utf-8"),
    headers={"Content-Type": "application/json"}
)

print(f"Sending POST request to {url}...")
try:
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = json.loads(resp.read().decode("utf-8"))
        print("API Response received successfully!")
        print("Message:", data.get("message"))
        clip_data = data.get("data", {})
        print("Output URL:", clip_data.get("output_url"))
        print("File Path:", clip_data.get("file_path"))
        print("Dimensions:", f"{clip_data.get('width')}x{clip_data.get('height')}")
        print("File Size:", clip_data.get("file_size"), "bytes")
        print("Duration:", clip_data.get("duration"), "seconds")
except urllib.error.HTTPError as e:
    print(f"HTTP Error {e.code}: {e.read().decode('utf-8')}")
except Exception as e:
    print(f"Request failed: {e}")
