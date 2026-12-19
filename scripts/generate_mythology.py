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
requested_style = os.environ.get("VIDEO_STYLE", "indian_mythology").strip().lower()
if requested_style != "indian_mythology":
    raise SystemExit("Use VIDEO_STYLE=indian_mythology for this generator.")

narration = os.environ.get("NARRATION_STYLE", "hindi_kids").strip().lower()
if narration not in ("hindi_kids", "english_kids"):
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
            topic=os.environ.get("TOPIC", ""),
            english=narration == "english_kids",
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
        "requestedTopic": os.environ.get("TOPIC", ""),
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
