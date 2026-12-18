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

## Video styles

Pick the story with the `VIDEO_STYLE` environment variable:

```bash
# Default: Huss blink-teleport Roblox story
python scripts/generate_scene.py

# Oggy cartoon: blue cat hero ओगी vs three mischievous cockroaches
# (fridge-cheese chase, banana slip, honks and laughs), same 15-beat
# structure/locations. Hindi DIALOGUE by default (oggy_dialogue
# below): no narrator, the characters speak Hindi lines to each
# other like the real Oggy Hindi cartoon dub. Set NARRATION_STYLE
# explicitly for sounds-only or Hindi narration instead.
VIDEO_STYLE=oggy_cartoon python scripts/generate_scene.py

# Oggy cartoon WITH exaggerated Hindi narration, explicitly:
VIDEO_STYLE=oggy_cartoon NARRATION_STYLE=oggy_cartoon \
  python scripts/generate_scene.py
```

Unknown `VIDEO_STYLE` values fall back to `roblox` with a warning. The
chosen style is recorded as `videoStyle` in `public/scene.json`.

## Narration styles

Narration is Hindi (Devanagari script and captions, `hi-IN-SwaraNeural`
voice) in the `hindi_kids` and `oggy_cartoon` styles; `oggy_sounds`
has no narration at all; `oggy_dialogue` has no narrator — the
characters speak Hindi dialogue. Pick a style with the
`NARRATION_STYLE` environment variable:

```bash
# Default: cheerful Hindi kids narration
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
