import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

print("=== 1. Inspecting cv2 ===")
import cv2
print("cv2 file:", getattr(cv2, "__file__", "unknown"))
print("cv2 dir attributes containing 'ascad':", [a for a in dir(cv2) if "ascad" in a.lower()])
print("cv2 dir attributes containing 'Face':", [a for a in dir(cv2) if "face" in a.lower()])
try:
    print("cv2.CascadeClassifier:", cv2.CascadeClassifier)
except Exception as e:
    print("Error getting CascadeClassifier:", e)

print("\n=== 2. Inspecting faster_whisper ===")
try:
    from faster_whisper import WhisperModel
    m = WhisperModel("base", device="cpu", compute_type="int8")
    print("WhisperModel loaded successfully!")
except Exception as e:
    import traceback
    traceback.print_exc()

