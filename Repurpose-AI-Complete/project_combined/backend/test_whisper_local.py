import os
import sys
import torch
import imageio_ffmpeg
import whisper

def main():
    print("Testing local OpenAI Whisper integration...")
    # Add imageio_ffmpeg directory to PATH so whisper/audio.py can execute ffmpeg directly
    ffmpeg_dir = os.path.dirname(imageio_ffmpeg.get_ffmpeg_exe())
    if ffmpeg_dir not in os.environ["PATH"]:
        os.environ["PATH"] = ffmpeg_dir + os.pathsep + os.environ["PATH"]

    model_name = os.environ.get("WHISPER_MODEL", "small")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Loading Whisper model '{model_name}' on device '{device}'...")

    model = whisper.load_model(model_name, device=device)
    print("Whisper model loaded successfully!")

    # Find test audio in uploads/audio or create one
    audio_dir = os.path.join(os.path.dirname(__file__), "uploads", "audio")
    audio_files = [os.path.join(audio_dir, f) for f in os.listdir(audio_dir) if f.endswith(".wav")] if os.path.exists(audio_dir) else []
    
    if not audio_files:
        print("No audio file found in uploads/audio.")
        return

    test_audio = audio_files[0]
    print(f"Transcribing audio file: {test_audio} ({os.path.getsize(test_audio)} bytes)")
    
    result = model.transcribe(
        test_audio,
        task="transcribe",
        verbose=False,
        word_timestamps=True,
    )
    
    language = result.get("language", "en")
    text = result.get("text", "").strip()
    segments = result.get("segments", [])
    
    print(f"Detected language: {language}")
    print(f"Transcribed text: {text}")
    print(f"Segments count: {len(segments)}")
    for s in segments:
        print(f"  [{s.get('start'):.2f}s -> {s.get('end'):.2f}s]: {s.get('text').strip()}")
        words = s.get("words", [])
        if words:
            print(f"    Words: {len(words)} (e.g. {words[0].get('word')} [{words[0].get('start')}s-{words[0].get('end')}s])")

    assert len(segments) > 0, "Expected at least 1 segment"
    print("LOCAL WHISPER TEST PASSED SUCCESSFULLY!")

if __name__ == "__main__":
    main()
