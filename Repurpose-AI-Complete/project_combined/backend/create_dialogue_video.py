import asyncio
import os
import sys
import subprocess

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import edge_tts
from app.services.video_editor_service import VideoEditorService

async def generate_dialogue():
    out_dir = os.path.join("uploads", "samples")
    os.makedirs(out_dir, exist_ok=True)
    
    p1_wav = os.path.join(out_dir, "part1.mp3")
    p2_wav = os.path.join(out_dir, "part2.mp3")
    p3_wav = os.path.join(out_dir, "part3.mp3")

    t1 = "Stop scrolling right now! If you want to grow your creator brand, here is the secret three step formula to turn one video into ten viral clips."
    t2 = "That is right! Step number one is crafting an undeniable three second hook. Step number two, never leave dead air or awkward silence. Step number three, use smart portrait cropping to keep the speaker centered."
    t3 = "Exactly. When you apply these three rules, audience retention increases dramatically and you dominate every social feed."

    print("Generating speaker 1 audio...")
    comm1 = edge_tts.Communicate(t1, "en-US-ChristopherNeural")
    await comm1.save(p1_wav)

    print("Generating speaker 2 audio...")
    comm2 = edge_tts.Communicate(t2, "en-US-JennyNeural")
    await comm2.save(p2_wav)

    print("Generating speaker 1 response...")
    comm3 = edge_tts.Communicate(t3, "en-US-ChristopherNeural")
    await comm3.save(p3_wav)

    # Concat the 3 audios
    from app.services.video_highlight_service import _get_ffmpeg_exe
    ffmpeg = _get_ffmpeg_exe()

    list_txt = os.path.join(out_dir, "audio_list.txt")
    with open(list_txt, "w") as f:
        f.write(f"file '{os.path.abspath(p1_wav).replace(os.sep, '/')}'\n")
        f.write(f"file '{os.path.abspath(p2_wav).replace(os.sep, '/')}'\n")
        f.write(f"file '{os.path.abspath(p3_wav).replace(os.sep, '/')}'\n")

    full_audio = os.path.join(out_dir, "dialogue_full.wav")
    subprocess.run([
        ffmpeg, "-y",
        "-f", "concat",
        "-safe", "0",
        "-i", list_txt,
        "-acodec", "pcm_s16le",
        "-ar", "16000",
        "-ac", "1",
        full_audio
    ], check=True)

    # Get duration of full audio
    a_info = VideoEditorService.get_media_info(full_audio)
    dur = a_info["duration"]
    print(f"Full dialogue audio generated: {full_audio} ({dur}s)")

    # Create a 16:9 landscape test video with spoken dialogue and video frames (1280x720)
    dialogue_mp4 = os.path.join(out_dir, "dialogue_podcast_video.mp4")
    # Generate test video pattern with visual timer and wave
    subprocess.run([
        ffmpeg, "-y",
        "-f", "lavfi",
        "-i", f"testsrc=size=1280x720:rate=30",
        "-i", full_audio,
        "-t", f"{dur:.2f}",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "192k",
        "-shortest",
        dialogue_mp4
    ], check=True)

    print(f"Dialogue test video successfully created: {dialogue_mp4} ({dur}s, {os.path.getsize(dialogue_mp4)} bytes)")

if __name__ == "__main__":
    asyncio.run(generate_dialogue())

