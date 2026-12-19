#!/usr/bin/env python3
"""Generate a respectful Indian mythology video for the hybrid 3D composition."""
import datetime
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

# The mythology renderer is a separate Remotion composition. Reuse the mature
# TTS/audio helpers without allowing the legacy style resolver to rewrite it.
requested_style = os.environ.get("VIDEO_STYLE", "hanuman_hindi").strip().lower()
MODE_TO_STORY = {
    "hanuman_hindi": "hanuman-sanjeevani",
    "shiva_hindi": "",
    "indian_mythology": "",
}
if requested_style not in MODE_TO_STORY:
    raise SystemExit("Use VIDEO_STYLE=hanuman_hindi or shiva_hindi.")

# Indian gods stories (Hanuman and Shiva) are Hindi-only by design.
narration = "hindi_kids"
os.environ["NARRATION_STYLE"] = narration
os.environ["VIDEO_STYLE"] = "indian_mythology"

import generate_scene as audio_engine  # noqa: E402
from mythology_stories import build_story  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
TMP = PUBLIC / ".tmp_tts"

def generate_original_shiva_music(total_seconds):
    """Create an original synthesized devotional drone and gentle bell-like tones."""
    output = PUBLIC / "shiva_original_music.mp3"
    duration = max(8.0, float(total_seconds))
    duration_arg = f"{duration:.3f}"
    # Use separate sine inputs instead of a complex aevalsrc expression. This is
    # more portable across FFmpeg builds used by GitHub-hosted runners.
    command = ["ffmpeg", "-y"]
    for frequency in (110, 164.81, 220, 440, 880):
        command += [
            "-f", "lavfi", "-i",
            f"sine=frequency={frequency}:sample_rate=44100:duration={duration_arg}",
        ]
    fade_out_start = max(0.0, duration - 3.0)
    command += [
        "-filter_complex",
        "[0:a]volume=0.10[a0];"
        "[1:a]volume=0.065[a1];"
        "[2:a]volume=0.045[a2];"
        "[3:a]volume=0.018[a3];"
        "[4:a]volume=0.008[a4];"
        "[a0][a1][a2][a3][a4]amix=inputs=5:duration=longest:normalize=0,"
        "lowpass=f=5000,afade=t=in:st=0:d=2,"
        f"afade=t=out:st={fade_out_start:.3f}:d=3,"
        "alimiter=limit=0.90[out]",
        "-map", "[out]", "-t", duration_arg,
        "-codec:a", "libmp3lame", "-b:a", "128k", str(output),
    ]
    subprocess.run(command, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

    base = PUBLIC / "sfx.mp3"
    mixed = PUBLIC / "sfx-devotional.mp3"
    subprocess.run([
        "ffmpeg", "-y", "-i", str(base), "-i", str(output),
        "-filter_complex",
        "[0:a]volume=0.82[a0];[1:a]volume=0.30[a1];"
        "[a0][a1]amix=inputs=2:duration=first:normalize=0,"
        "alimiter=limit=0.95[out]",
        "-map", "[out]", "-codec:a", "libmp3lame", "-b:a", "160k",
        str(mixed)
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    mixed.replace(base)


def main():
    PUBLIC.mkdir(parents=True, exist_ok=True)
    if TMP.exists():
        shutil.rmtree(TMP)
    TMP.mkdir(parents=True)
    try:
        story = build_story(
            audio_engine.beat,
            topic=MODE_TO_STORY[requested_style] or os.environ.get("TOPIC", ""),
            english=False,
            deity_filter="shiva" if requested_style == "shiva_hindi" else "hanuman",
        )
        timed_beats, words, total = audio_engine.generate_voiceover(story["beats"])
        audio_engine.generate_sfx(timed_beats, total)
        if story["deity"] == "shiva":
            generate_original_shiva_music(total)
        audio_engine.mix_narration_wav(total)
    finally:
        shutil.rmtree(TMP, ignore_errors=True)

    scene = {
        "fps": audio_engine.FPS,
        "durationInFrames": int(round(total * audio_engine.FPS)),
        "durationSeconds": round(total, 3),
        "title": story["title"],
        "description": story["description"],
        "hashtags": story["hashtags"],
        "topic": story["storyId"],
        "requestedTopic": MODE_TO_STORY[requested_style] or os.environ.get("TOPIC", ""),
        "topicSelection": story["selection"],
        "storyId": story["storyId"],
        "narrationStyle": narration,
        "videoStyle": "indian_mythology",
        "counterLabel": "SCENE" if narration == "english_kids" else "दृश्य",
        "deity": story["deity"],
        "originalDevotionalAudio": story["deity"] == "shiva",
        "audioNote": "Original synthesized instrumental bed and original Hindi mantra/lyric narration; no commercial song recording." if story["deity"] == "shiva" else "Original synthesized sound design and Hindi narration.",
        "beats": timed_beats,
        "words": words,
    }
    (PUBLIC / "scene.json").write_text(
        json.dumps(scene, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    metadata = {
        "title": story["title"],
        "description": story["description"],
        "hashtags": story["hashtags"],
        "storyId": story["storyId"],
        "topicSelection": story["selection"],
    }
    (PUBLIC / "metadata.json").write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Mythology story: {story['storyId']} | {total:.1f}s | {len(words)} caption words")
    print(f"Video style: indian_mythology | narration: {narration}")

if __name__ == "__main__":
    main()
