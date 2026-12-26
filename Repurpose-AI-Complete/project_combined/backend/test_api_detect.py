import urllib.request
import json

url = "http://localhost:8000/api/v1/video-editor/highlights/detect"
payload = {
    "video_url": "/media/samples/dialogue_podcast_video.mp4",
    "custom_instructions": "Find the secret formula and viral steps",
    "target_count": 3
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
        res_data = data.get("data", {})
        print("Resolved Video URL:", res_data.get("resolved_video_url"))
        print("Duration:", res_data.get("duration"))
        print("Language:", res_data.get("language"))
        print("Has Speech:", res_data.get("has_speech"))
        print("Transcript Segments Count:", len(res_data.get("segments", [])))
        print("Highlights Count:", len(res_data.get("highlights", [])))
        for h in res_data.get("highlights", []):
            print(f"  - [{h['id']}] (score: {h['score']}) {h['title']} ({h['start_time']}s -> {h['end_time']}s)")
except urllib.error.HTTPError as e:
    print(f"HTTP Error {e.code}: {e.read().decode('utf-8')}")
except Exception as e:
    print(f"Request failed: {e}")
