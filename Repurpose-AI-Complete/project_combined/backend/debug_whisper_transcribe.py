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
print("Loading WhisperModel...")
m = WhisperModel("base", device="cpu", compute_type="int8")

audio_file = os.path.join(base_dir, "uploads", "samples", "sample_video.mp4")
print("Transcribing target:", audio_file, "Exists:", os.path.exists(audio_file))

try:
    segments, info = m.transcribe(audio_file, beam_size=1, vad_filter=True, word_timestamps=True)
    segs = list(segments)
    print("Detected language:", info.language, "duration:", info.duration)
    print("Segments count:", len(segs))
    for s in segs[:5]:
        print("Segment:", s.start, s.end, s.text)
        if hasattr(s, "words") and s.words:
            print("Words in segment:", len(s.words), [(w.word, w.start, w.end) for w in s.words[:3]])
except Exception as e:
    import traceback
    traceback.print_exc()
