import sys, os
import cv2
print("OpenCV version:", cv2.__version__)
print("Has CascadeClassifier:", hasattr(cv2, "CascadeClassifier"))
# Check objdetect
try:
    import cv2.objdetect
    print("cv2.objdetect dir:", dir(cv2.objdetect))
except Exception as e:
    print("objdetect import error:", e)

# Check face detector
print("Has FaceDetectorYN:", hasattr(cv2, "FaceDetectorYN"))

