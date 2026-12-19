# Roblox Story Generator

An automated, self-contained 3D Roblox-style vertical (1080x1920) story
Short generator. It renders for free on GitHub Actions CPU runners — no
external audio, image, or font assets are required.

## The story formula

**Huss** (blue tracksuit, blue cap with a yellow "H") discovers he can
teleport — but only when he blinks. Every blink pops him somewhere new:
his bedroom, the kitchen, the classroom, the basketball court, the park,
a rooftop, the cinema. A `TELEPORTS: N` counter tracks the chaos, Ben,
Mom, the teacher, a bully, and a girl react along the way, and the final
blink lands the twist. Narration is captioned one huge word at a time,
synced to the voiceover.

- `scripts/generate_scene.py` synthesizes the voiceover with `edge-tts`,
  creates sound effects with `ffmpeg` lavfi filters, and writes
  `public/scene.json` (24fps; per-beat location/camera/actions/expressions,
  teleport timing, counter, and per-word caption timestamps) plus
  `metadata.json` (title, description, and hashtags for the upload).
- `src/RobloxStory.tsx` renders eight bright pastel procedural sets
  (street, bedroom, kitchen, classroom, basketball, park, rooftop,
  cinema) with blocky R6-style avatars using Remotion + `@remotion/three`.
  Rendering is tuned for software GL: unlit set materials, no shadows,
  `antialias: false`, `dpr: 1`, at most one point light.

## Run it on GitHub Actions

1. Open the **Actions** tab of this repository.
2. Select **Render Roblox Video** and click **Run workflow**
   (an optional `topic` input is accepted).
3. When the run finishes, download the `roblox-short` artifact — it
   contains `final_roblox_short.mp4`, ready to upload as a Short, and
   `metadata.json` with the title/description/hashtags to paste in.

The workflow also runs automatically every day at 12:00 UTC.


## Indian mythology hybrid 3D Shorts

The **Indian Mythology** video style is a separate, original hybrid composition: stylized 3D deity characters, cinematic Himalayan/temple environments, animated camera moves, devotional props, atmospheric lighting, word-synced captions, original narration and synthesized sound design. It does not reuse film/TV footage or third-party character assets.

Run it from **Actions → Render Roblox Video → Run workflow**:
Choose one separate generation mode from the workflow dropdown:
- `in_this_town`: English-only Roblox "In This Town" stories (~100 seconds).
- `hanuman`: Hindi-only Hanuman stories; each default run randomly selects from the Sanjeevani mission, Rama's messenger, and a courage/devotion episode.
- `shiva`: Hindi-only Shiva stories; each default run randomly selects from three original storylines:
  1. Mahadev and the calm message of Mount Kailash.
  2. Shiva and the sacred descent of the Ganga.
  3. Neelkanth and the selfless protection of creation.

Shiva videos include the Hindi mantra refrain **"ॐ नमः शिवाय, हर हर महादेव"**, an original locally synthesized devotional instrumental bed (drone, pulse and bell-like tones), and original Hindi narration. The generated track is not a recording or imitation of a commercial devotional song. Hanuman and Shiva remain separate modes; the Roblox topic field applies only to Roblox stories.

Every default generation chooses a story at random, so running the workflow again can produce a different script even on the same day. Set the optional `topic` input to pin a specific story. The two mythology modes create Hindi narration and render the `IndianMythology` Remotion composition at 1080×1920 / 24fps. Hanuman scenes feature a dense forest, monkeys, hanging vines, drifting leaves, birds, grass and stones inscribed with राम. Shiva scenes feature snowy ice mountains, skull ornaments, drifting incense smoke, birds, grass and stones inscribed with ॐ. Retellings are respectful, family-friendly interpretations; they are not presented as verbatim scripture.

Local generation:
```bash
VIDEO_STYLE=hanuman_hindi python scripts/generate_mythology.py
VIDEO_STYLE=shiva_hindi python scripts/generate_mythology.py  # random Shiva story each run
npx remotion render src/index.ts IndianMythology out/mythology.mp4 \
  --gl=swangle --concurrency=3
```

The existing Roblox and Oggy styles remain separate and unchanged.

## Local development

Requirements: Node 20+, Python 3.11+, and `ffmpeg`/`ffprobe` on PATH.

```bash
npm install
pip install edge-tts
npm run generate   # writes public/voiceover.mp3, public/sfx.mp3, public/scene.json, metadata.json
npm start          # open Remotion Studio
npm run render     # render out/raw_video.mp4
```

To mix the sound effects into the final video locally:

```bash
ffmpeg -i out/raw_video.mp4 -i public/sfx.mp3 \
  -filter_complex "[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 160k -shortest \
  out/final_roblox_short.mp4
```

## Hook-first short variant (~31-60s)

The full script runs ~100s. For a shorter hook-first cut (roblox mode
only; Oggy unchanged), add the `-short` suffix to the topic or set
`SCRIPT_VARIANT=hook_short`:

```bash
TOPIC=blink-teleport-short python scripts/generate_scene.py
# or: SCRIPT_VARIANT=hook_short TOPIC=rain-laugh python scripts/generate_scene.py
```

The first beat poses the dilemma inside the first ~2s hook card,
repeat beats are dropped, and lines are trimmed at word boundaries
(never inside a Devanagari grapheme cluster) to land near 31-60s.
`scene.json`/`metadata.json` record `scriptVariant` with the dilemma,
word count and estimated seconds. No flag = full script, unchanged.

Hindi captions are grapheme-safe: words are split on whitespace only,
orphan matra tokens from TTS boundaries are merged back, and the
renderer uses Noto Sans Devanagari with `letterSpacing: 0` (non-zero
spacing breaks matra/conjunct shaping in Chromium). Tests (no render):

```bash
npm test
```

## Video styles

Pick the story with the `VIDEO_STYLE` environment variable:

```bash
# Default: Huss blink-teleport Roblox story
python scripts/generate_scene.py

# Oggy cartoon: blue cat hero ओगी vs three mischievous cockroaches,
# same 15-beat structure/locations. Hindi DIALOGUE by default
# (oggy_dialogue below): no narrator, the characters speak Hindi
# lines to each other like the real Oggy Hindi cartoon dub. Set
# NARRATION_STYLE explicitly for sounds-only or Hindi narration.
# TOPIC picks one of four Oggy dialogue stories; empty TOPIC rotates
# daily (day-of-year % 4), unknown ids warn and use the rotation pick:
#   oggy-cheese    fridge-cheese chase (original)
#   oggy-shadow    ओगी की छाया: torch/tape shadow play, fear chased away
#   oggy-birthday  surprise birthday: hidden cake, balloons, sharing
#   oggy-rain      rain: umbrella, mud slip, paper boat, pakode
VIDEO_STYLE=oggy_cartoon python scripts/generate_scene.py
TOPIC=oggy-shadow   VIDEO_STYLE=oggy_cartoon python scripts/generate_scene.py
TOPIC=oggy-birthday VIDEO_STYLE=oggy_cartoon python scripts/generate_scene.py
TOPIC=oggy-rain     VIDEO_STYLE=oggy_cartoon python scripts/generate_scene.py

# Oggy cartoon WITH exaggerated Hindi narration, explicitly:
VIDEO_STYLE=oggy_cartoon NARRATION_STYLE=oggy_cartoon \
  python scripts/generate_scene.py
```

Unknown `VIDEO_STYLE` values fall back to `roblox` with a warning. The
chosen style is recorded as `videoStyle` in `public/scene.json`.

## Narration styles

Narration is Hindi (Devanagari script and captions, `hi-IN-SwaraNeural`
voice) in the `hindi_kids` and `oggy_cartoon` styles; `english_kids`
is the English version of the five roblox In This Town stories
(`en-US-AnaNeural` voice, ALL-CAPS captions, English counter labels
and metadata — Hindi stays the default and is unchanged);
`oggy_sounds` has no narration at all; `oggy_dialogue` has no
narrator — the characters speak Hindi dialogue. Pick a style with
the `NARRATION_STYLE` environment variable:

```bash
# Default: cheerful Hindi kids narration
python scripts/generate_scene.py

# English kids narration (roblox In This Town stories only; TOPIC
# picks the story, empty TOPIC rotates through the same five daily):
VIDEO_STYLE=roblox NARRATION_STYLE=english_kids TOPIC=sneeze-dance \
  python scripts/generate_scene.py

# ~31s dilemma shorts (7 lines, first-line hook, twist + comment
# question; TOPIC=short-excluded|short-cheater|short-free-coins|
# short-unfair-rule|short-fake-friend|short-last-seat, empty rotates):
VIDEO_STYLE=roblox NARRATION_STYLE=hindi_short TOPIC=short-excluded \
  python scripts/generate_scene.py
VIDEO_STYLE=roblox NARRATION_STYLE=english_short TOPIC=short-cheater \
  python scripts/generate_scene.py

# Oggy-style cartoon mode: same Hindi narration, but exaggerated
# comedic delivery (per-beat pitch/pace swings), expressive nonverbal
# vocalizations (laughing, crying, sighing, grunts) and classic cartoon
# reaction sound effects (honks, horns, comedic impacts) layered in
NARRATION_STYLE=oggy_cartoon python scripts/generate_scene.py

# Sounds-only Oggy mode: NO TTS/narration, no captions. ~70s of loud
# catchy music + synthesized cartoon dialogue sounds (gibberish babble,
# cockroach giggles, laugh, meow, cry, sigh, grunt, cheer) on
# voiceover.mp3 and honk/horn/boing/slide/impact reaction SFX on
# sfx.mp3.
NARRATION_STYLE=oggy_sounds python scripts/generate_scene.py

# Hindi dialogue Oggy mode (default when VIDEO_STYLE=oggy_cartoon):
# NO narrator — characters speak short Hindi lines to each other,
# dub style, each with its own voice: OGGY hi-IN-MadhurNeural
# +18%/+8Hz, squeaky ROACH cockroaches hi-IN-SwaraNeural +35%/+60Hz,
# MOM Swara +10%/+5Hz, young BEN Madhur +25%/+25Hz, TEACHER Swara
# -5%/-5Hz, deep BULLY Madhur -5%/-20Hz. ~195 spoken words, word
# captions synced per line, laughter/giggle/meow/honk/boing cartoon
# sounds between lines, prominent music. Target ~80s.
VIDEO_STYLE=oggy_cartoon NARRATION_STYLE=oggy_dialogue \
  python scripts/generate_scene.py
```

Unknown style values fall back to the default with a warning. All modes
write `public/voiceover.mp3`, `public/sfx.mp3`, `public/scene.json`,
`public/metadata.json`, and a single layered mix,
`public/narration_mix.wav` (voice + music/SFX, 44.1 kHz stereo).

100% free and open-source: no paid APIs, subscriptions, or API keys, and
no model weights are committed or downloaded — the voice comes from
`edge-tts` and every sound effect/music cue is synthesized locally with
`ffmpeg` lavfi filters on plain CPU, so it runs fine on free/low-resource
machines (including free Colab). Inspired by classic cartoon soundboard
style; all sounds are synthesized, no copyrighted samples are used.

## Video QC

`scripts/qc_video.py` quality-checks a finished video with
`ffmpeg`/`ffprobe` only (no extra dependencies, runs on a small CPU —
analysis uses a downscaled proxy stream):

```bash
python scripts/qc_video.py out/final_roblox_short.mp4
python scripts/qc_video.py video.mp4 --scene public/scene.json --out qc/
```

It checks duration/resolution/fps, black frames, frozen frames,
loudness (LUFS + true peak), silence gaps, and caption presence/timing
coverage from `scene.json` (no captions expected in `oggy_sounds`
mode). It writes `qc/report.json` (pass/warn/fail per check) and
`qc/contact_sheet.jpg` (one frame every ~8 seconds, tiled) for a quick
visual scan. Exit code is `0` for pass/warn and `1` for fail, so it can
gate a publish step; `2` means a usage/tooling error (for example
`ffmpeg` missing from PATH).

## "In This Town" story ideas (roblox mode)

Roblox mode has a catalogue of 13 original Hindi kids town-rule ideas
(one absurd visual rule, escalating examples, twist, loop payoff).
Pick one with the `TOPIC` environment variable:

```bash
# Full-script ideas (render today):
TOPIC=blink-teleport VIDEO_STYLE=roblox python scripts/generate_scene.py
TOPIC=rain-laugh     VIDEO_STYLE=roblox python scripts/generate_scene.py
TOPIC=flower-steps   VIDEO_STYLE=roblox python scripts/generate_scene.py
TOPIC=nose-lie       VIDEO_STYLE=roblox python scripts/generate_scene.py
TOPIC=sneeze-dance   VIDEO_STYLE=roblox python scripts/generate_scene.py

# Daily rotation: empty TOPIC in roblox mode deterministically picks
# a full-script idea by day-of-year % 5, so each day differs.
VIDEO_STYLE=roblox python scripts/generate_scene.py
```

Full scripts: `blink-teleport` (पलक झपकाओ, टेलीपोर्ट),
`rain-laugh` (हँसी से बारिश), `flower-steps` (कदमों से फूल),
`nose-lie` (झूठ से नाक लंबी), `sneeze-dance` (छींक से सबका नाच,
counter chip reads छींक: N) — each a 15-beat Hindi kids script
across the eight sets, and each also has an English version
(`NARRATION_STYLE=english_kids`, same beats/locations/counters,
counter chips TELEPORT / LAUGH / FLOWER / LIE / SNEEZE).
Catalogue-only ideas (metadata/outline only for now): `shadow-dance`, `echo-street`, `bubble-sneeze`,
`floating-hats`, `mood-houses`, `backward-bell`, `whisper-trees`,
`pocket-rainbow`. Choosing a catalogue-only or unknown `TOPIC`
prints a clear warning and falls back to the default
`blink-teleport` story.

Note: the workflow default is `video_style=oggy_cartoon` with an
empty topic, so the daily run rotates through the four Oggy dialogue
stories (`oggy-cheese`/`oggy-shadow`/`oggy-birthday`/`oggy-rain`) by
day-of-year % 4 — a different video each day. Set `TOPIC` to an Oggy
story id to pin one in oggy mode, or `TOPIC=blink-teleport` to pin
the original story in roblox mode. Oggy `scene.json`/`metadata.json`
record the pick as `storyId` + `topicSelection`
(explicit/rotation/unknown-fallback).

`metadata.json` (and `scene.json`) for roblox mode record the pick
(`topicSelection`: explicit/rotation/fallback), the full idea
(`storyIdea`: rule, length tier, locations) and its
`scriptStructure` (hook/escalation/twist/payoff). Roblox hashtags
include `#RobloxInThisTown` and the description carries an
"AI-generated cartoon video | AI से बना कार्टून वीडियो" disclosure
line. Oggy hashtags/description are unchanged.

Music ducking: in narration/dialogue modes the background-music bus
in `sfx.mp3` automatically ducks to 55% during each beat's speech
interval (0.15s ramps) and restores in the gaps, so voices stay
clear; `oggy_sounds` keeps its loud music unducked.
