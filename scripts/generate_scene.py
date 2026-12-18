#!/usr/bin/env python3
"""Generate voiceover, sound effects, and scene timing for the Roblox story.

Uses edge-tts for narration (with a silent-audio fallback so the pipeline
never hard-fails) and ffmpeg lavfi filters to synthesize all sound effects.
No external audio assets are required.

Outputs:
    public/voiceover.mp3
    public/sfx.mp3
    public/scene.json
"""

import asyncio
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
TMP = PUBLIC / ".tmp_tts"

FPS = 30
GAP_SECONDS = 0.35
TAIL_SECONDS = 0.6
VOICE = "en-US-ChristopherNeural"
RATE = "+8%"

BEATS = [
    {
        "id": "hook",
        "text": "In this town, nobody stays at school after six P.M.",
        "lightsOn": True,
        "camera": "wide",
        "samAction": "idle",
        "benAction": "idle",
        "monsterVisible": False,
        "lockerOpen": False,
    },
    {
        "id": "setup",
        "text": "Sam and Ben were the last two kids left in the hallway.",
        "lightsOn": True,
        "camera": "push",
        "samAction": "walk",
        "benAction": "walk",
        "monsterVisible": False,
        "lockerOpen": False,
    },
    {
        "id": "blackout",
        "text": "Then every light in the school went out at once.",
        "lightsOn": False,
        "camera": "close",
        "samAction": "scared",
        "benAction": "missing",
        "monsterVisible": False,
        "lockerOpen": False,
    },
    {
        "id": "one_spot",
        "text": "But one locker was glowing... and something inside it was breathing.",
        "lightsOn": False,
        "camera": "locker",
        "samAction": "flashlight",
        "benAction": "missing",
        "monsterVisible": True,
        "lockerOpen": False,
    },
    {
        "id": "loophole",
        "text": "Sam ran. But the footsteps behind him were not Ben's.",
        "lightsOn": False,
        "camera": "chase",
        "samAction": "run",
        "benAction": "missing",
        "monsterVisible": True,
        "lockerOpen": False,
    },
    {
        "id": "twist",
        "text": "Ben had been asleep in his locker the whole time. So who was chasing Sam?",
        "lightsOn": True,
        "camera": "twist",
        "samAction": "point",
        "benAction": "sleeping",
        "monsterVisible": False,
        "lockerOpen": True,
    },
]


def run(cmd):
    """Run a command, raising with captured stderr shown on failure."""
    print("+", " ".join(str(c) for c in cmd))
    result = subprocess.run(
        [str(c) for c in cmd],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if result.returncode != 0:
        print(result.stderr, file=sys.stderr)
        raise subprocess.CalledProcessError(
            result.returncode, cmd, output=result.stdout, stderr=result.stderr
        )
    return result


def probe_duration(path):
    result = run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            path,
        ]
    )
    return float(result.stdout.strip())


def make_silence(path, duration, sample_rate=24000, channels=1):
    run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"anullsrc=r={sample_rate}:cl={'mono' if channels == 1 else 'stereo'}",
            "-t",
            f"{duration:.3f}",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            path,
        ]
    )


async def synthesize_beat(text, path):
    import edge_tts

    communicate = edge_tts.Communicate(text, VOICE, rate=RATE)
    await asyncio.wait_for(communicate.save(str(path)), timeout=60)


def generate_voiceover():
    """Create per-beat TTS (or silent fallback) and the combined voiceover.

    Returns (beats_with_timestamps, total_duration_seconds).
    """
    beat_files = []
    for i, beat in enumerate(BEATS):
        path = TMP / f"beat_{i:02d}_{beat['id']}.mp3"
        try:
            asyncio.run(synthesize_beat(beat["text"], path))
            if not path.exists() or path.stat().st_size == 0:
                raise RuntimeError("edge-tts produced an empty file")
            print(f"TTS ok: {beat['id']}")
        except Exception as exc:  # noqa: BLE001 - fallback must never hard-fail
            words = len(beat["text"].split())
            estimated = max(2.2, words / 2.4)
            print(
                f"WARNING: edge-tts failed for beat '{beat['id']}' ({exc!r}); "
                f"falling back to {estimated:.2f}s of silence.",
                file=sys.stderr,
            )
            make_silence(path, estimated)
        beat_files.append(path)

    durations = [probe_duration(p) for p in beat_files]

    beats = []
    cursor = 0.0
    for beat, duration in zip(BEATS, durations):
        start = cursor
        end = start + duration
        beats.append({**beat, "start": round(start, 3), "end": round(end, 3)})
        cursor = end + GAP_SECONDS

    total = beats[-1]["end"] + TAIL_SECONDS

    # Concatenate beat audio with silence gaps between beats.
    silence = TMP / "gap.mp3"
    make_silence(silence, GAP_SECONDS)
    tail = TMP / "tail.mp3"
    make_silence(tail, TAIL_SECONDS)

    concat_list = TMP / "concat.txt"
    lines = []
    for i, path in enumerate(beat_files):
        lines.append(f"file '{path.resolve()}'")
        if i < len(beat_files) - 1:
            lines.append(f"file '{silence.resolve()}'")
    lines.append(f"file '{tail.resolve()}'")
    concat_list.write_text("\n".join(lines) + "\n", encoding="utf-8")

    run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            concat_list,
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            "-ar",
            "44100",
            "-ac",
            "2",
            PUBLIC / "voiceover.mp3",
        ]
    )
    return beats, total


def synth_sfx(path, expression, duration):
    """Synthesize one sound effect with an ffmpeg aevalsrc expression.

    Commas inside expressions (e.g. mod(t,0.9)) are escaped as \\, so the
    ffmpeg filter parser does not treat them as filter separators.
    """
    run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"aevalsrc=exprs='{expression}':s=44100:d={duration:.3f}",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            "-ar",
            "44100",
            "-ac",
            "2",
            path,
        ]
    )


def generate_sfx(beats, total):
    by_id = {b["id"]: b for b in beats}

    power_down = TMP / "power_down.mp3"
    heartbeat = TMP / "heartbeat.mp3"
    footsteps = TMP / "footsteps.mp3"

    # Falling-pitch power-down whine.
    synth_sfx(power_down, "sin(2*PI*(900*t-320*t*t))*exp(-1.2*t)", 1.4)
    # Low heartbeat pulse, roughly every 0.9s.
    one_spot = by_id["one_spot"]
    synth_sfx(
        heartbeat,
        r"sin(2*PI*55*t)*exp(-mod(t\,0.9)*16)",
        one_spot["end"] - one_spot["start"],
    )
    # Rhythmic low thuds, roughly every 0.42s.
    loophole = by_id["loophole"]
    synth_sfx(
        footsteps,
        r"sin(2*PI*68*t)*exp(-mod(t\,0.42)*26)",
        loophole["end"] - loophole["start"],
    )

    def delay_ms(beat_id):
        return int(round(by_id[beat_id]["start"] * 1000))

    filter_script = TMP / "sfx_filter.txt"
    filter_script.write_text(
        "\n".join(
            [
                f"[0:a]atrim=0:{total:.3f},asetpts=PTS-STARTPTS[base];",
                f"[1:a]adelay={delay_ms('blackout')}|{delay_ms('blackout')},volume=0.9[p];",
                f"[2:a]adelay={delay_ms('one_spot')}|{delay_ms('one_spot')},volume=1.4[h];",
                f"[3:a]adelay={delay_ms('loophole')}|{delay_ms('loophole')},volume=1.2[f];",
                "[base][p][h][f]amix=inputs=4:duration=first:normalize=0,"
                "alimiter=limit=0.95[out]",
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=44100:cl=stereo",
            "-i",
            power_down,
            "-i",
            heartbeat,
            "-i",
            footsteps,
            "-filter_complex_script",
            filter_script,
            "-map",
            "[out]",
            "-t",
            f"{total:.3f}",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            "-ar",
            "44100",
            "-ac",
            "2",
            PUBLIC / "sfx.mp3",
        ]
    )


def main():
    PUBLIC.mkdir(parents=True, exist_ok=True)
    if TMP.exists():
        shutil.rmtree(TMP)
    TMP.mkdir(parents=True)

    try:
        beats, total = generate_voiceover()
        generate_sfx(beats, total)
    finally:
        shutil.rmtree(TMP, ignore_errors=True)

    scene = {
        "fps": FPS,
        "durationInFrames": int(total * FPS),
        "durationSeconds": round(total, 3),
        "topic": os.environ.get("TOPIC", ""),
        "beats": [
            {
                "id": b["id"],
                "text": b["text"],
                "start": b["start"],
                "end": b["end"],
                "lightsOn": b["lightsOn"],
                "camera": b["camera"],
                "samAction": b["samAction"],
                "benAction": b["benAction"],
                "monsterVisible": b["monsterVisible"],
                "lockerOpen": b["lockerOpen"],
            }
            for b in beats
        ],
    }
    scene_path = PUBLIC / "scene.json"
    scene_path.write_text(json.dumps(scene, indent=2) + "\n", encoding="utf-8")

    print("\n=== Scene summary ===")
    for b in beats:
        print(f"  {b['id']:<10} {b['start']:6.2f}s -> {b['end']:6.2f}s  {b['text']}")
    print(f"  total: {total:.2f}s ({scene['durationInFrames']} frames @ {FPS}fps)")
    print(f"  wrote {PUBLIC / 'voiceover.mp3'}")
    print(f"  wrote {PUBLIC / 'sfx.mp3'}")
    print(f"  wrote {scene_path}")


if __name__ == "__main__":
    main()
