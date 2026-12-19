#!/usr/bin/env python3
"""Generate a respectful Indian mythology video for the hybrid 3D composition."""
import datetime
import json
import os
import shutil
import sys
from pathlib import Path

# The mythology renderer is a separate Remotion composition. Reuse the mature
# TTS/audio helpers without allowing the legacy style resolver to rewrite it.
requested_style = os.environ.get("VIDEO_STYLE", "hanuman_hindi").strip().lower()
MODE_TO_STORY = {
    "hanuman_hindi": "hanuman-sanjeevani",
    "shiva_hindi": "shiva-kailash",
    "indian_mythology": "",
}
if requested_style not in MODE_TO_STORY:
    raise SystemExit("Use VIDEO_STYLE=hanuman_hindi or shiva_hindi.")

# Indian gods stories (Hanuman and Shiva) are Hindi-only by design.
narration = "hindi_kids"
os.environ["NARRATION_STYLE"] = narration
os.environ["VIDEO_STYLE"] = "roblox"

import generate_scene as audio_engine  # noqa: E402
from mythology_stories import build_story  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
TMP = PUBLIC / ".tmp_tts"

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
        )
        timed_beats, words, total = audio_engine.generate_voiceover(story["beats"])
        audio_engine.generate_sfx(timed_beats, total)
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
