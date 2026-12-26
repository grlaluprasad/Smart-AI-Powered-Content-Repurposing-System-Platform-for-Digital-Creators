import os
import time
import faster_whisper
import imageio_ffmpeg
import subprocess

ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
d = os.path.dirname(ffmpeg)
os.environ['PATH'] = d + os.pathsep + os.environ.get('PATH', '')

audio_file = "uploads/audio/audio_21105d0b93.wav"
if not os.path.exists(audio_file):
    print("Extracting audio from yt_L7hn9bS9cC0.mp4...")
    cmd = [ffmpeg, "-y", "-i", "uploads/cache/yt_L7hn9bS9cC0.mp4", "-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1", audio_file]
    subprocess.run(cmd, check=True)

file_size_mb = os.path.getsize(audio_file) / (1024 * 1024)
print(f"Target Audio: {audio_file} ({file_size_mb:.2f} MB)")

# 1. Model Loading
t_load_0 = time.time()
model = faster_whisper.WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=4)
t_load = time.time() - t_load_0
print(f"1. Model Loaded in {t_load:.2f}s")

# 2. Transcription with VAD and progress tracking
import whisper
print("Loading audio with FFmpeg into float32 array...")
audio_array = whisper.load_audio(audio_file)
print(f"Audio array loaded: shape {audio_array.shape}, dtype {audio_array.dtype}")

t_trans_0 = time.time()
segments, info = model.transcribe(
    audio_array,
    beam_size=5,
    vad_filter=True,
    vad_parameters=dict(min_silence_duration_ms=500),
    word_timestamps=True,
    condition_on_previous_text=False
)

print(f"Detected Language: {info.language} (Probability: {info.language_probability:.2f})")
print(f"Audio Duration: {info.duration:.2f}s ({info.duration/60:.2f} minutes)")

all_segments = []
t_last_log = time.time()

for seg in segments:
    all_segments.append(seg)
    now = time.time()
    if now - t_last_log >= 5.0 or len(all_segments) == 1:
        t_last_log = now
        elapsed = now - t_trans_0
        pct = min(100, int((seg.end / max(1.0, info.duration)) * 100))
        print(f"  [Progress {pct}%] Time {seg.end:.1f}s / {info.duration:.1f}s | {len(all_segments)} segs | Elapsed: {elapsed:.1f}s | Latest: '{seg.text.strip()[:40]}'")

t_trans = time.time() - t_trans_0

print("\n=== BENCHMARK RESULTS ===")
print(f"Model Loading Time: {t_load:.2f}s")
print(f"Transcription Time: {t_trans:.2f}s ({t_trans/60:.2f} minutes)")
print(f"Speed Factor: {info.duration / max(0.1, t_trans):.2f}x Real-Time (Audio {info.duration:.1f}s transcribed in {t_trans:.1f}s)")
print(f"Total Segments Extracted: {len(all_segments)}")
for idx, s in enumerate(all_segments[:10]):
    print(f"  Seg {idx+1} [{s.start:.2f}s -> {s.end:.2f}s]: '{s.text.strip()}'")
