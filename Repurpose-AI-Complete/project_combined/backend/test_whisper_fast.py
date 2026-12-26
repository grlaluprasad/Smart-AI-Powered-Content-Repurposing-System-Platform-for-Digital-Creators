import os
import sys
import time
import imageio_ffmpeg

d = os.path.dirname(imageio_ffmpeg.get_ffmpeg_exe())
os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")

import whisper
model = whisper.load_model("small", device="cpu")

wav_path = "uploads/audio/audio_77423bae65.wav"
audio = whisper.load_audio(wav_path)
slice_15s = audio[:16000*15]

t0 = time.time()
print("Starting greedy transcribe on 15s...")
res = model.transcribe(
    slice_15s,
    fp16=False,
    temperature=0.0,
    beam_size=1,
    best_of=1,
    condition_on_previous_text=False,
    word_timestamps=False,
    verbose=False,
)
print(f"Done in {time.time()-t0:.2f}s!")
print("Text:", res["text"])
print("Language:", res.get("language"))

