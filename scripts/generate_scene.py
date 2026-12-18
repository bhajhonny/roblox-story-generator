#!/usr/bin/env python3
"""Generate voiceover, sound effects, and scene timing for the Roblox story.

Story formula: "In This Town, ..." first-person narrator (Huss), short
simple beats, a countable escalation (teleport counter), a loophole, a
reversal, and a loop ending.

Uses edge-tts for narration, streaming per beat so WordBoundary events give
real word timings for captions. If TTS fails (or yields no boundaries) the
pipeline never hard-fails: it falls back to a plain save(), then to silence
timed at an estimated speaking rate, with word timings distributed across
the beat. All sound effects are synthesized with ffmpeg lavfi filters
(cartoon pop / ding / whoosh); no external audio assets are required.

The TOPIC environment variable selects a story from STORIES when it exactly
matches a key; otherwise the default story is used. The raw TOPIC value is
stored in scene.json either way.

Outputs:
    public/voiceover.mp3
    public/sfx.mp3
    public/scene.json
    public/metadata.json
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

FPS = 24
GAP_SECONDS = 0.25
TAIL_SECONDS = 0.5
VOICE = "en-US-ChristopherNeural"
RATE = "+8%"
# Christopher at +8% speaks at roughly 165 wpm; used only to time the
# silent fallback so captions/animation stay in sync without real TTS.
FALLBACK_WORDS_PER_SECOND = 2.75
MIN_BEAT_SECONDS = 1.8


def beat(
    beat_id,
    text,
    location,
    camera,
    huss_action,
    huss_expression,
    other_variant=None,
    other_action="idle",
    other_expression="normal",
    other_side=0,
    crowd=False,
    counter=None,
    teleport_at=None,
    huss_from=(0, 0),
    huss_to=None,
    lights_on=True,
):
    """Build one beat dict with exactly the schema keys the TSX expects."""
    if huss_to is None:
        huss_to = huss_from
    return {
        "id": beat_id,
        "text": text,
        "location": location,
        "camera": camera,
        "hussAction": huss_action,
        "hussExpression": huss_expression,
        "otherVariant": other_variant,
        "otherAction": other_action,
        "otherExpression": other_expression,
        "otherSide": other_side,
        "crowd": crowd,
        "counter": counter,
        "teleportAt": teleport_at,
        "hussFrom": list(huss_from),
        "hussTo": list(huss_to),
        "lightsOn": lights_on,
    }


STORIES = {
    "blink-teleport": {
        "title": "In This Town, Every Time I Blink, I Teleport 👀",
        "description": (
            "I'm Huss, and every blink teleports me one step forward. "
            "Can I learn to control it before I blink somewhere dangerous?"
        ),
        "hashtags": ["#inthistown", "#roblox", "#robloxstory", "#shorts"],
        "beats": [
            beat(
                "hook",
                "In this town, every time I blink, I teleport. "
                "I'm Huss, and today was crazy.",
                "street", "wide", "idle", "normal",
                counter=1, teleport_at=0.75,
                huss_from=(0, 0), huss_to=(1.2, 0),
            ),
            beat(
                "exception",
                "Everyone else blinks normally. "
                "But I pop one step forward every time.",
                "street", "medium", "walk", "normal",
                other_variant="girl", other_action="idle",
                other_expression="normal", other_side=-1,
                crowd=True, counter=2, teleport_at=0.55,
                huss_from=(-0.6, 0), huss_to=(0.6, 0),
            ),
            beat(
                "wardrobe",
                "This morning I woke up and blinked. "
                "Suddenly I was inside my wardrobe!",
                "bedroom", "close", "scared", "scared",
                counter=3, teleport_at=0.55,
                huss_from=(0, 0), huss_to=(-1.2, -0.5),
            ),
            beat(
                "fridge",
                "At breakfast I blinked again. "
                "I popped into the fridge door, and Mom screamed!",
                "kitchen", "medium", "shock", "scared",
                other_variant="mom", other_action="shock",
                other_expression="scared", other_side=1,
                counter=4, teleport_at=0.5,
                huss_from=(-0.8, 0), huss_to=(0.9, -0.4),
            ),
            beat(
                "no_blink",
                "I tried not blinking all the way to school. "
                "My eyes watered, everyone stared.",
                "street", "push", "walk", "determined",
                crowd=True, counter=None, teleport_at=None,
                huss_from=(0, 0.2),
            ),
            beat(
                "teachers_desk",
                "In class I blinked at my desk. "
                "I popped onto the teacher's desk, everyone laughed!",
                "classroom", "wide", "shock", "dizzy",
                other_variant="teacher", other_action="shock",
                other_expression="scared", other_side=1,
                crowd=True, counter=5, teleport_at=0.5,
                huss_from=(-1.2, 0.4), huss_to=(1.0, -0.6),
            ),
            beat(
                "loophole",
                "Then I figured it out. "
                "I teleport wherever I'm looking when I blink.",
                "park", "medium", "think", "determined",
                counter=None, teleport_at=None,
                huss_from=(0, 0),
            ),
            beat(
                "basketball",
                "At basketball, I blinked past every defender and scored. "
                "That was teleport number nine!",
                "basketball", "wide", "dunk", "happy",
                crowd=True, counter=9, teleport_at=0.45,
                huss_from=(-1.4, 0.3), huss_to=(1.1, -0.4),
                lights_on=False,
            ),
            beat(
                "cinema_montage",
                "After school, I blinked past the cinema queue, inside, "
                "and past the bully. Sixteen!",
                "cinema", "wide", "run", "happy",
                other_variant="bully", other_action="shock",
                other_expression="normal", other_side=1,
                crowd=True, counter=16, teleport_at=0.4,
                huss_from=(-1.5, 0.2), huss_to=(1.3, -0.3),
            ),
            beat(
                "bully_passenger",
                "The bully grabbed my arm. I blinked, he teleported with me! "
                "Touching means passenger.",
                "street", "medium", "scared", "scared",
                other_variant="bully", other_action="hold",
                other_expression="scared", other_side=1,
                counter=17, teleport_at=0.55,
                huss_from=(-0.7, 0), huss_to=(0.5, -0.5),
            ),
            beat(
                "sneeze_chain",
                "Then I got a sneezing fit in the park. "
                "Blink, blink, blink! Rooftop, street!",
                "park", "wide", "scared", "dizzy",
                counter=31, teleport_at=0.3,
                huss_from=(-1.2, 0), huss_to=(1.2, -0.6),
            ),
            beat(
                "rooftop_edge",
                "I landed near the rooftop edge. "
                "My friend Ben grabbed my hand, just in time.",
                "rooftop", "close", "scared", "scared",
                other_variant="ben", other_action="hold",
                other_expression="determined", other_side=1,
                counter=32, teleport_at=0.2,
                huss_from=(0.6, -0.3), huss_to=(0.65, -0.7),
            ),
            beat(
                "ben_plan",
                "Ben said, close your eyes. "
                "Think of home, and blink one more time.",
                "rooftop", "medium", "idle", "sleeping",
                other_variant="ben", other_action="point",
                other_expression="determined", other_side=1,
                counter=None, teleport_at=None,
                huss_from=(1.0, -0.4),
            ),
            beat(
                "home_kitchen",
                "I thought of home and blinked. "
                "We popped into my kitchen, because Ben held on!",
                "kitchen", "wide", "shock", "happy",
                other_variant="ben", other_action="hold",
                other_expression="dizzy", other_side=1,
                counter=33, teleport_at=0.5,
                huss_from=(-1.4, -0.6), huss_to=(0, 0),
            ),
            beat(
                "ending_loop",
                "Mom asked, how was school? I blinked. "
                "In this town, every time I blink... I teleport.",
                "kitchen", "medium", "idle", "happy",
                other_variant="mom", other_action="idle",
                other_expression="normal", other_side=-1,
                counter=34, teleport_at=0.6,
                huss_from=(0.6, 0), huss_to=(3.5, 0),
            ),
        ],
    },
}

DEFAULT_TOPIC = "blink-teleport"

# Beats that also get a whoosh: the sneeze-chain reversal and the
# think-of-home twist.
WHOOSH_BEAT_IDS = {"sneeze_chain", "home_kitchen"}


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


async def _stream_beat(text, path):
    """Stream one beat from edge-tts, writing audio and collecting the
    WordBoundary events. Returns [{text, start, end}] in beat-local seconds.
    """
    import edge_tts

    communicate = edge_tts.Communicate(text, VOICE, rate=RATE)
    boundaries = []
    with open(path, "wb") as audio_file:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_file.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                # offset/duration are in 100-nanosecond units.
                start = chunk["offset"] / 10_000_000
                boundaries.append(
                    {
                        "text": chunk["text"],
                        "start": start,
                        "end": start + chunk["duration"] / 10_000_000,
                    }
                )
    return boundaries


async def _save_beat(text, path):
    import edge_tts

    communicate = edge_tts.Communicate(text, VOICE, rate=RATE)
    await communicate.save(str(path))


def synthesize_beat(text, path):
    """Synthesize one beat, never hard-failing.

    Returns (local_word_timings_or_None, used_real_tts). Word timings are
    None when no WordBoundary events were available, in which case the
    caller distributes the words across the beat duration.
    """
    try:
        boundaries = asyncio.run(
            asyncio.wait_for(_stream_beat(text, path), timeout=60)
        )
        if not path.exists() or path.stat().st_size == 0:
            raise RuntimeError("edge-tts stream produced an empty file")
        print(f"TTS ok (stream, {len(boundaries)} word boundaries)")
        return (boundaries or None), True
    except Exception as exc:  # noqa: BLE001 - fallback must never hard-fail
        print(
            f"WARNING: edge-tts stream failed ({exc!r}); trying save().",
            file=sys.stderr,
        )

    try:
        asyncio.run(asyncio.wait_for(_save_beat(text, path), timeout=60))
        if not path.exists() or path.stat().st_size == 0:
            raise RuntimeError("edge-tts save produced an empty file")
        print("TTS ok (save fallback, no word boundaries)")
        return None, True
    except Exception as exc:  # noqa: BLE001 - fallback must never hard-fail
        words = len(text.split())
        estimated = max(MIN_BEAT_SECONDS, words / FALLBACK_WORDS_PER_SECOND)
        print(
            f"WARNING: edge-tts save failed ({exc!r}); "
            f"falling back to {estimated:.2f}s of silence.",
            file=sys.stderr,
        )
        make_silence(path, estimated)
        return None, False


def distribute_words(text, duration):
    """Fallback word timings: split the beat duration across its words,
    weighted by word length so longer words get more time."""
    words = text.split()
    weights = [len(w) + 2 for w in words]
    total_weight = sum(weights) or 1
    timings = []
    cursor = 0.0
    for word, weight in zip(words, weights):
        span = duration * weight / total_weight
        timings.append({"text": word, "start": cursor, "end": cursor + span})
        cursor += span
    return timings


def normalize_words(local_timings, beat_start, beat_end):
    """Convert beat-local word timings to global ones: sorted, each
    end > start, clamped within [beat_start, beat_end + GAP]."""
    limit = beat_end + GAP_SECONDS
    words = []
    for timing in sorted(local_timings, key=lambda w: w["start"]):
        start = min(max(beat_start + timing["start"], beat_start), limit - 0.05)
        end = min(max(beat_start + timing["end"], start + 0.05), limit)
        if end <= start:  # start was clamped hard against the limit
            start = max(beat_start, end - 0.05)
        words.append(
            {"text": timing["text"], "start": round(start, 3),
             "end": round(end, 3)}
        )
    words.sort(key=lambda w: w["start"])
    return words


def generate_voiceover(beats):
    """Create per-beat TTS (or silent fallback) and the combined voiceover.

    Returns (beats_with_timestamps, words, total_duration_seconds).
    """
    beat_files = []
    local_timings = []
    for i, beat in enumerate(beats):
        path = TMP / f"beat_{i:02d}_{beat['id']}.mp3"
        print(f"Beat {beat['id']}: {beat['text']}")
        timings, _used_tts = synthesize_beat(beat["text"], path)
        beat_files.append(path)
        local_timings.append(timings)

    durations = [probe_duration(p) for p in beat_files]

    timed_beats = []
    words = []
    cursor = 0.0
    for beat, duration, timings in zip(beats, durations, local_timings):
        start = cursor
        end = start + duration
        timed_beats.append(
            {**beat, "start": round(start, 3), "end": round(end, 3)}
        )
        if not timings:
            timings = distribute_words(beat["text"], duration)
        words.extend(normalize_words(timings, start, end))
        cursor = end + GAP_SECONDS

    words.sort(key=lambda w: w["start"])
    total = timed_beats[-1]["end"] + TAIL_SECONDS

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
    return timed_beats, words, total


def synth_sfx(path, expression, duration):
    """Synthesize one sound effect with an ffmpeg aevalsrc expression."""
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


def synth_whoosh(path):
    """Whoosh: pink noise through a bandpass with fade in/out."""
    run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anoisesrc=color=pink:duration=0.4:sample_rate=44100",
            "-af",
            "bandpass=f=900:width_type=o:width=1.2,"
            "afade=t=in:st=0:d=0.12,afade=t=out:st=0.22:d=0.18,volume=1.6",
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
    pop = TMP / "pop.mp3"
    ding = TMP / "ding.mp3"
    whoosh = TMP / "whoosh.mp3"

    # Cartoon teleport pop: sine burst sweeping up in pitch, fast decay.
    synth_sfx(pop, "sin(2*PI*(500*t+900*t*t))*exp(-18*t)", 0.18)
    # Counter ding: bright bell tone with a harmonic, gentle decay.
    synth_sfx(
        ding,
        "0.7*sin(2*PI*1568*t)*exp(-9*t)+0.3*sin(2*PI*3136*t)*exp(-14*t)",
        0.35,
    )
    synth_whoosh(whoosh)

    # Timeline of (file, start_seconds, volume) events.
    events = []
    last_counter = None
    for beat in beats:
        duration = beat["end"] - beat["start"]
        teleport_moment = None
        if beat["teleportAt"] is not None:
            teleport_moment = beat["start"] + beat["teleportAt"] * duration
            events.append((pop, teleport_moment, 0.9))
        if beat["counter"] is not None and (
            last_counter is None or beat["counter"] > last_counter
        ):
            ding_at = teleport_moment if teleport_moment is not None \
                else beat["start"]
            events.append((ding, ding_at + 0.03, 0.55))
            last_counter = beat["counter"]
        if beat["id"] in WHOOSH_BEAT_IDS:
            whoosh_at = teleport_moment if teleport_moment is not None \
                else beat["start"]
            events.append((whoosh, max(beat["start"], whoosh_at - 0.05), 0.8))

    # Final ending sting: one last ding in the tail after the final pop.
    events.append((ding, max(0.0, total - 0.4), 0.7))

    events = [
        (path, min(max(at, 0.0), max(0.0, total - 0.05)), volume)
        for path, at, volume in events
    ]

    filter_lines = [f"[0:a]atrim=0:{total:.3f},asetpts=PTS-STARTPTS[base];"]
    labels = ["[base]"]
    for i, (_path, at, volume) in enumerate(events, start=1):
        delay_ms = int(round(at * 1000))
        filter_lines.append(
            f"[{i}:a]adelay={delay_ms}|{delay_ms},volume={volume}[e{i}];"
        )
        labels.append(f"[e{i}]")
    filter_lines.append(
        "".join(labels)
        + f"amix=inputs={len(labels)}:duration=first:normalize=0,"
        "alimiter=limit=0.95[out]"
    )
    filter_script = TMP / "sfx_filter.txt"
    filter_script.write_text("\n".join(filter_lines) + "\n", encoding="utf-8")

    cmd = ["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"]
    for path, _at, _volume in events:  # same file may be input many times
        cmd += ["-i", path]
    cmd += [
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
    run(cmd)


def main():
    topic = os.environ.get("TOPIC", "")
    story = STORIES.get(topic, STORIES[DEFAULT_TOPIC])

    PUBLIC.mkdir(parents=True, exist_ok=True)
    if TMP.exists():
        shutil.rmtree(TMP)
    TMP.mkdir(parents=True)

    try:
        beats, words, total = generate_voiceover(story["beats"])
        generate_sfx(beats, total)
    finally:
        shutil.rmtree(TMP, ignore_errors=True)

    scene = {
        "fps": FPS,
        "durationInFrames": int(round(total * FPS)),
        "durationSeconds": round(total, 3),
        "title": story["title"],
        "description": story["description"],
        "hashtags": story["hashtags"],
        "topic": topic,
        "beats": beats,
        "words": words,
    }
    scene_path = PUBLIC / "scene.json"
    scene_path.write_text(json.dumps(scene, indent=2) + "\n", encoding="utf-8")

    metadata = {
        "title": story["title"],
        "description": story["description"],
        "hashtags": story["hashtags"],
    }
    metadata_path = PUBLIC / "metadata.json"
    metadata_path.write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
    )

    print("\n=== Scene summary ===")
    for b in beats:
        print(
            f"  {b['id']:<16} {b['start']:6.2f}s -> {b['end']:6.2f}s  "
            f"[{b['location']}] counter={b['counter']}  {b['text']}"
        )
    print(f"  words: {len(words)}")
    print(f"  total: {total:.2f}s ({scene['durationInFrames']} frames @ {FPS}fps)")
    print(f"  wrote {PUBLIC / 'voiceover.mp3'}")
    print(f"  wrote {PUBLIC / 'sfx.mp3'}")
    print(f"  wrote {scene_path}")
    print(f"  wrote {metadata_path}")


if __name__ == "__main__":
    main()
