import sys, os
base_dir = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, base_dir)

import av
_orig_av_open = av.open
def _safe_av_open(*args, **kwargs):
    kwargs.pop("metadata_errors", None)
    return _orig_av_open(*args, **kwargs)
av.open = _safe_av_open

from faster_whisper import WhisperModel
m = WhisperModel("base", device="cpu", compute_type="int8")

audio_file = os.path.join(base_dir, "uploads", "samples", "dialogue_full.wav")
print("Target audio:", audio_file, "size:", os.path.getsize(audio_file))

# Test with vad_filter=False
segs, info = m.transcribe(audio_file, beam_size=1, vad_filter=False, word_timestamps=True)
segs_list = list(segs)
print("Without VAD: Segments count:", len(segs_list))
for s in segs_list:
    print(f"[{s.start:.2f}s - {s.end:.2f}s]: {s.text}")

# Test with vad_filter=True
segs_vad, info_vad = m.transcribe(audio_file, beam_size=1, vad_filter=True, word_timestamps=True)
segs_vad_list = list(segs_vad)
print("\nWith VAD: Segments count:", len(segs_vad_list))
for s in segs_vad_list:
    print(f"[{s.start:.2f}s - {s.end:.2f}s]: {s.text}")

