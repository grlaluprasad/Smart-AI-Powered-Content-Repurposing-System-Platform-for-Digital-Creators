import os
import sys
import time
import imageio_ffmpeg

print("1. Python executable:", sys.executable)
d = os.path.dirname(imageio_ffmpeg.get_ffmpeg_exe())
os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")
print("2. FFmpeg dir added to PATH:", d)

import whisper
print("3. Whisper imported successfully")

t0 = time.time()
model = whisper.load_model("small", device="cpu")
print(f"4. Loaded Whisper 'small' model on CPU in {time.time()-t0:.2f}s")

wav_path = "uploads/audio/audio_77423bae65.wav"
print("5. Audio file exists?", os.path.exists(wav_path), "Size:", os.path.getsize(wav_path) if os.path.exists(wav_path) else 0)

t1 = time.time()
print("6. Loading audio with whisper.load_audio...")
audio = whisper.load_audio(wav_path)
print(f"7. Loaded audio in {time.time()-t1:.2f}s, length: {len(audio)} samples, {len(audio)/16000:.2f}s")

# Let's test transcribing just the first 15 seconds
slice_15s = audio[:16000*15]
t2 = time.time()
print("8. Transcribing 15-second audio slice on CPU...")
res = model.transcribe(slice_15s, fp16=False, word_timestamps=False)
print(f"9. Transcribed 15s in {time.time()-t2:.2f}s")
print("10. Result text:", res.get("text"))
print("11. Segments count:", len(res.get("segments", [])))
print("12. Completed successfully!")

