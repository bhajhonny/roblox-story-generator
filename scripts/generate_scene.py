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

The TOPIC environment variable selects an "In This Town" story idea
(IDEA_CATALOGUE) in roblox mode: a full-script idea id renders that
story, a catalogue-only or unknown id falls back to the default story
with a warning, and an empty TOPIC rotates deterministically through
the full-script ideas by day-of-year. In oggy mode TOPIC instead
selects an Oggy dialogue story (OGGY_STORIES: oggy-cheese,
oggy-shadow, oggy-birthday, oggy-rain); an empty TOPIC rotates
through them daily (day-of-year % 4) and an unknown id warns and
falls back to that day's rotation pick.

Narration style (NARRATION_STYLE environment variable):
    hindi_kids    (default) cheerful Hindi kids narration, unchanged.
    english_kids  English kids narration (roblox mode): same five
                  In This Town stories in English, en-US-AnaNeural
                  voice, ALL-CAPS captions, English counter labels
                  and metadata. Hindi scripts/rotation unchanged.
    oggy_cartoon  same Hindi script/voice/captions, but exaggerated
                  cartoon delivery (per-beat rate/pitch swings) plus
                  synthesized nonverbal vocalizations (laugh, cry, sigh,
                  grunt) and classic cartoon reaction SFX (honk, horn,
                  impact) layered into the mix. Inspired by classic
                  cartoon soundboard style; every sound is synthesized
                  with ffmpeg lavfi -- no samples, no model weights, no
                  paid APIs or API keys, pure CPU.
    oggy_sounds   NO narration/TTS at all, like the reference Oggy AI
                  opening: ~70s of music + laughter + cartoon gibberish
                  babble/meow/honk/boing dialogue sounds only, no spoken
                  words and no captions (words: [] in scene.json).
    hindi_short   ~31s dilemma short: 7 lines, first-line hook,
                  twist + comment question (scripts/short_stories.py).
    english_short same short formula in English.
    oggy_dialogue Hindi DIALOGUE dub style, like the real Oggy Hindi
                  cartoon: NO narrator -- the characters speak short
                  Hindi lines to each other (OGGY cat, squeaky ROACH
                  cockroaches, MOM/BEN/TEACHER/BULLY partners, each
                  with its own edge-tts voice/rate/pitch), with
                  laughter/music/cartoon SFX between lines and word
                  captions synced to the dialogue.
Unknown values fall back to the video style's default with a warning.

Video style (VIDEO_STYLE environment variable):
    roblox        (default) Huss blink-teleport story, unchanged.
    oggy_cartoon  Hindi slapstick stories: blue cat hero ओगी vs three
                  mischievous cockroaches (cheese chase, shadow play,
                  surprise birthday, rain/pakode), same 15-beat
                  structure/locations so the renderer works unchanged.
                  TOPIC picks the story; empty TOPIC rotates daily.
                  Defaults NARRATION_STYLE to oggy_dialogue (Hindi
                  character dialogue, no narrator) unless it is
                  explicitly set.
Unknown values fall back to roblox with a warning.

Script variant (roblox mode only): TOPIC=<topic>-short or
SCRIPT_VARIANT=hook_short selects the hook-first short cut (~31-60s):
first beat poses the dilemma inside the first ~2s hook card, repeat
beats are dropped and lines are trimmed at word boundaries. Default
is the full ~100s script, unchanged. Oggy mode ignores the variant.

Outputs:
    public/voiceover.mp3
    public/sfx.mp3
    public/narration_mix.wav  (voiceover + music/SFX in one WAV)
    public/scene.json
    public/metadata.json
"""

import asyncio
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from caption_text import (
    grapheme_length,
    repair_word_timings,
    split_caption_words,
)
from hook_script import make_hook_short_story, parse_topic_variant

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
TMP = PUBLIC / ".tmp_tts"

FPS = 24
GAP_SECONDS = 0.12
TAIL_SECONDS = 0.35
# Hindi narration for kids: Swara is an expressive Hindi voice; +28%
# pace with a pitch lift keeps it cheerful, bouncy and easy to follow.
VOICE = "hi-IN-SwaraNeural"
RATE = "+28%"
PITCH = "+18Hz"
# Hindi TTS is slow (~100 wpm even at +28%); tempo-shift real TTS audio
# (pitch preserved) so ~215 words land near 100s instead of 131s.
TEMPO = 1.32
# oggy_cartoon delivery is already faster per beat, so it needs less
# tempo shift to land near the same ~100s total.
TEMPO_OGGY = 1.41
# oggy_sounds: no TTS; fixed musical timing near the 1:09 reference.
SOUNDS_TOTAL_SECONDS = 70.0
# oggy_dialogue: ~195 spoken words. Measured on Actions, Hindi TTS
# runs ~0.67s/word raw at these rates (218 words at tempo 1.41 took
# 104s), so tempo 1.60 lands the dialogue near ~82s; 1.25 would run
# ~105s. Pitch is preserved by atempo, so voices stay in character.
TEMPO_DIALOGUE = 1.60
# English kids narration: Ana is a kid-like en-US edge-tts voice.
# +8% pace with a small pitch lift keeps it cheerful. Measured on
# Actions (run #30, sneeze-dance): Ana at tempo 1.0 ran 131s, so the
# same 1.32 tempo shift as Hindi lands it near 99s. Pitch is
# preserved by atempo, so the voice stays kid-like.
ENGLISH_VOICE = "en-US-AnaNeural"
ENGLISH_RATE = "+8%"
ENGLISH_PITCH = "+12Hz"
TEMPO_ENGLISH = 1.32
# Pause between dialogue lines inside a beat (cartoon beat for the
# laugh/giggle/meow reaction sounds layered in sfx.mp3).
LINE_GAP_SECONDS = 0.18

VIDEO_STYLES = ("roblox", "oggy_cartoon")


def _resolve_video_style():
    value = os.environ.get("VIDEO_STYLE", "roblox").strip().lower()
    if value in VIDEO_STYLES:
        return value
    print(
        f"WARNING: unknown VIDEO_STYLE={value!r}; "
        "falling back to 'roblox'.",
        file=sys.stderr,
    )
    return "roblox"


VIDEO_STYLE = _resolve_video_style()

NARRATION_STYLES = (
    "hindi_kids", "english_kids", "hindi_short", "english_short",
    "oggy_cartoon", "oggy_sounds", "oggy_dialogue",
)
SHORT_STYLES = ("hindi_short", "english_short")


def _resolve_narration_style():
    # oggy_cartoon video defaults to oggy_dialogue (Hindi character
    # dialogue, no narrator) unless the style was explicitly set.
    default = "oggy_dialogue" if VIDEO_STYLE == "oggy_cartoon" else "hindi_kids"
    value = os.environ.get("NARRATION_STYLE", default).strip().lower()
    if value in ("english_kids", "hindi_short", "english_short") \
            and VIDEO_STYLE == "oggy_cartoon":
        # English scripts exist for roblox In This Town stories only;
        # Oggy stories stay Hindi dialogue/narration.
        print(
            "WARNING: NARRATION_STYLE='english_kids' needs "
            "VIDEO_STYLE='roblox'; falling back to 'oggy_dialogue'.",
            file=sys.stderr,
        )
        return "oggy_dialogue"
    if value in NARRATION_STYLES:
        return value
    print(
        f"WARNING: unknown NARRATION_STYLE={value!r}; "
        f"falling back to {default!r}.",
        file=sys.stderr,
    )
    return default


NARRATION_STYLE = _resolve_narration_style()


def effective_tempo():
    if NARRATION_STYLE == "oggy_cartoon":
        return TEMPO_OGGY
    if NARRATION_STYLE == "oggy_dialogue":
        return TEMPO_DIALOGUE
    if NARRATION_STYLE in ("english_kids", "english_short"):
        return TEMPO_ENGLISH
    return TEMPO


# oggy_cartoon per-beat delivery: exaggerated rate/pitch swings by beat.
# Narration stays Hindi (same hi-IN-SwaraNeural voice, script, captions);
# only the delivery changes. Unknown beat ids fall back to expression.
OGGY_DELIVERY = {
    "hook": ("+38%", "+30Hz"),          # excited opener
    "exception": ("+34%", "+26Hz"),
    "wardrobe": ("+20%", "+45Hz"),      # scared squeak
    "fridge": ("+20%", "+45Hz"),        # shock
    "no_blink": ("+5%", "-10Hz"),       # sad / straining
    "teachers_desk": ("+32%", "+25Hz"),  # laughing
    "loophole": ("+30%", "+22Hz"),
    "basketball": ("+38%", "+30Hz"),    # excited cheer
    "cinema_montage": ("+38%", "+30Hz"),
    "bully_passenger": ("+20%", "+45Hz"),  # scared
    "sneeze_chain": ("+34%", "+35Hz"),  # dizzy panic
    "rooftop_edge": ("+12%", "+30Hz"),  # wobbly cry
    "ben_plan": ("+10%", "+5Hz"),       # calm plan
    "home_kitchen": ("+34%", "+28Hz"),  # happy
    "ending_loop": ("+30%", "+20Hz"),
}
OGGY_DELIVERY_BY_EXPRESSION = {
    "scared": ("+20%", "+45Hz"),
    "happy": ("+34%", "+28Hz"),
    "determined": ("+24%", "+14Hz"),
    "dizzy": ("+30%", "+35Hz"),
    "sleeping": ("+2%", "-8Hz"),
    "normal": ("+32%", "+24Hz"),
}


def delivery_for(beat_dict):
    """(rate, pitch) for a beat; default style is exactly RATE/PITCH."""
    if NARRATION_STYLE in ("english_kids", "english_short"):
        return ENGLISH_RATE, ENGLISH_PITCH
    if NARRATION_STYLE != "oggy_cartoon":
        return RATE, PITCH
    if beat_dict["id"] in OGGY_DELIVERY:
        return OGGY_DELIVERY[beat_dict["id"]]
    return OGGY_DELIVERY_BY_EXPRESSION.get(
        beat_dict.get("hussExpression", "normal"), ("+32%", "+24Hz")
    )


def narration_voice():
    """edge-tts voice for plain narration beats in the active style."""
    if NARRATION_STYLE in ("english_kids", "english_short"):
        return ENGLISH_VOICE
    return VOICE


# Used only to time the silent fallback so captions/animation stay in sync
# without real TTS (~200 wpm).
FALLBACK_WORDS_PER_SECOND = 3.0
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
        "title": "⭐ इस शहर में, जब भी मैं पलक झपकाता हूँ, मैं टेलीपोर्ट हो जाता हूँ! 🐱🐶👀",
        "description": (
            "दोस्तों, हस जब भी पलक झपकाता है, पॉप! वह टेलीपोर्ट हो जाता है! "
            "बिल्ली म्याऊ और कुत्ता भौं-भौं भी साथ हैं! आओ देखें, आज क्या मज़ेदार हुआ!"
        ),
        "hashtags": ["#hindi", "#roblox", "#hindikahani", "#kidsshorts", "#shorts"],
        "beats": [
            beat(
                "hook",
                "दोस्तों, बताओ! इस शहर में पलक झपकाओ... पॉप! मैं टेलीपोर्ट! मैं हस, साथ मेरे प्यारे दोस्त बिल्ली और कुत्ता!",
                "street", "wide", "idle", "normal",
                counter=1, teleport_at=0.75,
                huss_from=(0, 0), huss_to=(1.2, 0),
            ),
            beat(
                "exception",
                "सब पलक झपकाते हैं, कुछ नहीं। मैं? पलक झपकाओ... पॉप! कुत्ता बोला, भौं-भौं!",
                "street", "medium", "walk", "normal",
                other_variant="girl", other_action="idle",
                other_expression="normal", other_side=-1,
                crowd=True, counter=2, teleport_at=0.55,
                huss_from=(-0.6, 0), huss_to=(0.6, 0),
            ),
            beat(
                "wardrobe",
                "सुबह पलक झपकी... धड़ाम! अलमारी के अंदर! बिल्ली बोली, म्याऊ! क्या होगा आगे?",
                "bedroom", "close", "scared", "scared",
                counter=3, teleport_at=0.55,
                huss_from=(0, 0), huss_to=(-1.2, -0.5),
            ),
            beat(
                "fridge",
                "नाश्ते में पलक झपकाओ... पॉप! फ्रिज पर बिल्ली! म्याऊ! मम्मी बोलीं, अरे हस!",
                "kitchen", "medium", "shock", "scared",
                other_variant="mom", other_action="shock",
                other_expression="scared", other_side=1,
                counter=4, teleport_at=0.5,
                huss_from=(-0.8, 0), huss_to=(0.9, -0.4),
            ),
            beat(
                "no_blink",
                "स्कूल जाते मैंने पलक नहीं झपकी। एक... दो... तीन... कुत्ता भी चुप! आँखों में पानी!",
                "street", "push", "walk", "determined",
                crowd=True, counter=None, teleport_at=None,
                huss_from=(0, 0.2),
            ),
            beat(
                "teachers_desk",
                "क्लास में पलक झपकी... पॉप! टीचर की मेज़ पर! बिल्ली भी? म्याऊ! सब हँसे!",
                "classroom", "wide", "shock", "dizzy",
                other_variant="teacher", other_action="shock",
                other_expression="scared", other_side=1,
                crowd=True, counter=5, teleport_at=0.5,
                huss_from=(-1.2, 0.4), huss_to=(1.0, -0.6),
            ),
            beat(
                "loophole",
                "फिर राज़ समझ आया! जिधर देखूँ, पलक झपकते वहीं! बिल्ली-कुत्ता गिनो, एक, दो!",
                "park", "medium", "think", "determined",
                counter=None, teleport_at=None,
                huss_from=(0, 0),
            ),
            beat(
                "basketball",
                "बास्केट की तरफ देखा... पलक झपकाओ... पॉप! बॉल अंदर! कुत्ता नाचा, भौं-भौं! नंबर नौ!",
                "basketball", "wide", "dunk", "happy",
                crowd=True, counter=9, teleport_at=0.45,
                huss_from=(-1.4, 0.3), huss_to=(1.1, -0.4),
                lights_on=False,
            ),
            beat(
                "cinema_montage",
                "सिनेमा लाइन में गिनो साथ... पॉप, पॉप, पॉप! मैं आगे! कुत्ता बोला भौं-भौं! सोलह!",
                "cinema", "wide", "run", "happy",
                other_variant="bully", other_action="shock",
                other_expression="normal", other_side=1,
                crowd=True, counter=16, teleport_at=0.4,
                huss_from=(-1.5, 0.2), huss_to=(1.3, -0.3),
            ),
            beat(
                "bully_passenger",
                "बड़े लड़के ने हाथ पकड़ा। बताओ क्या होगा? पलक झपकी... वह, बिल्ली, कुत्ता साथ!",
                "street", "medium", "scared", "scared",
                other_variant="bully", other_action="hold",
                other_expression="scared", other_side=1,
                counter=17, teleport_at=0.55,
                huss_from=(-0.7, 0), huss_to=(0.5, -0.5),
            ),
            beat(
                "sneeze_chain",
                "पार्क में छींक आई। आछी! पॉप! आछी! पॉप! बिल्ली म्याऊ, मैं इधर-उधर गेंद!",
                "park", "wide", "scared", "dizzy",
                counter=31, teleport_at=0.3,
                huss_from=(-1.2, 0), huss_to=(1.2, -0.6),
            ),
            beat(
                "rooftop_edge",
                "मैं छत पर पहुँचा। बेन ने हाथ पकड़ा। दोस्त और जानवर सच में हमेशा मदद करते हैं!",
                "rooftop", "close", "scared", "scared",
                other_variant="ben", other_action="hold",
                other_expression="determined", other_side=1,
                counter=32, teleport_at=0.2,
                huss_from=(0.6, -0.3), huss_to=(0.65, -0.7),
            ),
            beat(
                "ben_plan",
                "बेन बोला, आँखें बंद करो। घर सोचो... "
                "एक... दो... तीन... पलक झपकाओ!",
                "rooftop", "medium", "idle", "sleeping",
                other_variant="ben", other_action="point",
                other_expression="determined", other_side=1,
                counter=None, teleport_at=None,
                huss_from=(1.0, -0.4),
            ),
            beat(
                "home_kitchen",
                "घर सोचा, पलक झपकी... पॉप! हम रसोई में! कुत्ता भौं-भौं, बिल्ली म्याऊ! वाह!",
                "kitchen", "wide", "shock", "happy",
                other_variant="ben", other_action="hold",
                other_expression="dizzy", other_side=1,
                counter=33, teleport_at=0.5,
                huss_from=(-1.4, -0.6), huss_to=(0, 0),
            ),
            beat(
                "ending_loop",
                "मम्मी बोलीं, स्कूल कैसा था? पलक झपकी... बिल्ली म्याऊ! जब पलक झपकाऊँ... फिर मिलेंगे दोस्तों... पॉप!",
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

# --- Oggy cartoon story ---------------------------------------------------
# Hindi kids slapstick: blue cat hero ओगी vs three mischievous
# cockroaches. Same 15 beat ids/params/locations as blink-teleport
# (teleport beats become pop/chase jumps) so the renderer, cartoon SFX
# placement and oggy delivery map all work unchanged; only texts differ.
OGGY_BEAT_TEXTS = [
    "दोस्तों, देखो! मैं नीली बिल्ली ओगी! मेरे पीछे तीन शरारती कॉकरोच! पकड़ो पकड़ो... पॉप! म्याऊ!",
    "कॉकरोच बोले, चीज़ हमारी! एक, दो, तीन! ओगी दौड़ा... धड़ाम! हा हा! कॉकरोच हँस पड़े!",
    "सुबह ओगी जागा... अलमारी से आवाज़! कॉकरोच मोज़े पहनकर नाच रहे! ऊँह! म्याऊ! क्या होगा आगे?",
    "फ्रिज खुला... चीज़ गायब! कॉकरोच चीज़ पर सवारी! पकड़ो पकड़ो... पॉप! ओगी फिसला, धड़ाम!",
    "ओगी चुपके चला। एक... दो... तीन... केले का छिलका! फिसल गया ओगी! ऊँह ऊँह!",
    "क्लास में कॉकरोच टीचर की मेज़ पर! घंटी बजाई, टिन टिन! सब हँसे, हा हा!",
    "फिर ओगी को तरकीब सूझी! चीज़ की खुशबू! कॉकरोच गिनो साथ, एक, दो, तीन!",
    "बास्केटबॉल कोर्ट में चीज़ उछली... पकड़ो पकड़ो... पॉप! बॉल अंदर! कॉकरोच नाचे, हा हा! नंबर नौ!",
    "सिनेमा लाइन में गिनो साथ... पॉप, पॉप, पॉप! कॉकरोच सबसे आगे! टिकट भी नहीं! सोलह!",
    "बड़े कुत्ते ने रास्ता रोका। बताओ क्या होगा? कॉकरोच ने हॉर्न बजाया... पॉप! सब भागे!",
    "पार्क में छींक आई। आछी! पॉप! आछी! पॉप! कॉकरोच इधर, ओगी उधर, जैसे गेंद!",
    "ओगी छत पर पहुँचा। कॉकरोच किनारे पर! ओगी बोला, रुको दोस्तों! दोस्ती में मज़ा है!",
    "ओगी बोला, आँखें बंद करो। चीज़ सोचो... एक... दो... तीन... पकड़ो पकड़ो!",
    "चीज़ सोची, कूद लगाया... पॉप! सब रसोई में! चीज़ बाँटकर खाई! म्याऊ! वाह!",
    "कॉकरोच बोले, कल फिर खेलेंगे? ओगी हँसा, हा हा! पकड़ो पकड़ो... फिर मिलेंगे दोस्तों... पॉप!",
]


def _oggy_story():
    base_beats = STORIES[DEFAULT_TOPIC]["beats"]
    assert len(OGGY_BEAT_TEXTS) == len(base_beats)
    return {
        "title": "🐱 नीली बिल्ली ओगी और तीन शरारती कॉकरोच! 🪳 चीज़ की दौड़!",
        "description": (
            "दोस्तों, नीली बिल्ली ओगी के पीछे तीन शरारती कॉकरोच! "
            "फ्रिज की चीज़, केले का छिलका और ढेर सारी हँसी! "
            "पकड़ो पकड़ो... पॉप! आओ देखें, आज क्या मज़ेदार हुआ!"
        ),
        "hashtags": ["#oggy", "#hindi", "#cartoon", "#kidsshorts", "#shorts"],
        "beats": [
            {**base, "text": text}
            for base, text in zip(base_beats, OGGY_BEAT_TEXTS)
        ],
    }


OGGY_STORY = _oggy_story()

# --- "In This Town" story idea picker (roblox mode) -----------------------
# Original Hindi kids town-rule catalogue: one absurd, instantly visual
# rule per idea, escalating examples, a loophole/twist and a loop payoff.
# Five ideas have full 15-beat scripts (blink-teleport above, plus
# rain-laugh / flower-steps / nose-lie / sneeze-dance derived from its
# beat templates); the other eight are catalogue-only for now and fall
# back to the default story with a clear warning. Locations are from
# the existing eight sets only.
IDEA_CATALOGUE = [
    {
        "id": "blink-teleport",
        "title": "इस शहर में, जब भी मैं पलक झपकाता हूँ, मैं टेलीपोर्ट हो जाता हूँ!",
        "rule": "हस पलक झपकाए तो वहीं पहुँच जाता है जिधर वह देख रहा हो।",
        "hook": "पलक झपकाओ... पॉप! हस दूसरी जगह!",
        "escalation": ["अलमारी और फ्रिज पर पहुँचना", "टीचर की मेज़ पर पॉप",
                       "बास्केट और सिनेमा लाइन में फायदा", "छींक से इधर-उधर गेंद"],
        "twist": "जिधर देखो, पलक झपकते वहीं — घर सोचकर घर पहुँचना।",
        "payoff": "दोस्त और जानवर हमेशा मदद करते हैं; अंत में फिर पॉप!",
        "lengthTier": "long",
        "locations": ["street", "bedroom", "kitchen", "classroom",
                      "basketball", "park", "rooftop", "cinema"],
        "fullScript": True,
    },
    {
        "id": "rain-laugh",
        "title": "इस शहर में, जब मैं हँसता हूँ, बारिश होती है!",
        "rule": "हस जितना ज़ोर से हँसे, उतनी तेज़ बारिश होती है।",
        "hook": "हा हा! टिप-टिप! मेरे सिर पर बादल!",
        "escalation": ["छोटी हँसी, छोटी बूँदें", "क्लास में हँसी, छत से बारिश",
                       "बास्केटबॉल में फिसलन", "सबके हँसने से पूरा शहर भीगा"],
        "twist": "उदास चेहरा बनाने से बारिश रुकती है, पर दोस्त की हँसी फिर शुरू कर देती है।",
        "payoff": "बारिश से बगीचा हरा-भरा; मम्मी के मज़ाक पर फिर टिप-टिप!",
        "lengthTier": "medium",
        "locations": ["street", "bedroom", "kitchen", "classroom",
                      "basketball", "park", "rooftop", "cinema"],
        "fullScript": True,
    },
    {
        "id": "flower-steps",
        "title": "इस शहर में, मेरे कदमों से फूल खिलते हैं!",
        "rule": "हस जहाँ कदम रखे, वहाँ रंग-बिरंगा फूल खिल जाता है।",
        "hook": "एक कदम... पॉप! गुलाब! दूसरा कदम... सूरजमुखी!",
        "escalation": ["कमरे का कालीन फूलों से भरा", "रसोई में फूलों की कतार",
                       "क्लास और कोर्ट में फूलों का रास्ता", "छत पर पूरा बगीचा"],
        "twist": "दौड़ने से फूलों की लंबी लकीर बनती है जिससे खोया रास्ता मिलता है।",
        "payoff": "शहर सबसे रंगीन बन गया; घर के दरवाज़े पर फिर एक फूल!",
        "lengthTier": "medium",
        "locations": ["street", "bedroom", "kitchen", "classroom",
                      "basketball", "park", "rooftop", "cinema"],
        "fullScript": True,
    },
    {
        "id": "nose-lie",
        "title": "इस शहर में, झूठ बोलने पर नाक लंबी हो जाती है!",
        "rule": "हस झूठ बोले तो नाक लंबी, सच बोले तो नाक छोटी हो जाती है।",
        "hook": "मैंने कुकी नहीं खाई... अरे! मेरी नाक!",
        "escalation": ["छोटा झूठ, छोटी नाक", "क्लास में नाक मेज़ तक",
                       "सिनेमा में नाक से टिकट गिरा", "नाक दरवाज़े में अटकी"],
        "twist": "सच बोलते ही नाक सिकुड़ती है — सच सबसे आसान रास्ता है।",
        "payoff": "मम्मी से सच कहा, नाक सामान्य; अंत में छोटा मज़ाक, छोटी नाक!",
        "lengthTier": "medium",
        "locations": ["street", "bedroom", "kitchen", "classroom",
                      "basketball", "park", "rooftop", "cinema"],
        "fullScript": True,
    },
    {
        "id": "sneeze-dance",
        "title": "इस शहर में जब मैं छींकता हूँ, सब नाचने लगते हैं!",
        "rule": "हस छींके तो आस-पास के सब लोग दस सेकंड नाचने लगते हैं।",
        "hook": "आछी! अरे! सब नाच रहे हैं!",
        "escalation": ["मम्मी रसोई में नाचीं", "टीचर क्लास में नाचीं",
                       "खिलाड़ी और सिनेमा लाइन नाची",
                       "मिर्च वाले बड़े लड़के का तेज़ नाच"],
        "twist": "छींक रोकने की कोशिश के बाद बेन की तरकीब: एक बड़ी छींक से अटकी परेड चल पड़ी।",
        "payoff": "पूरा मोहल्ला नाचा और परेड आगे बढ़ी; घर पर छोटी छींक, बिल्ली-कुत्ता का नाच!",
        "lengthTier": "medium",
        "locations": ["street", "bedroom", "kitchen", "classroom",
                      "basketball", "park", "rooftop", "cinema"],
        "fullScript": True,
    },
    {
        "id": "forget-twelve",
        "title": "इस शहर में, बारह साल के होते ही सब भूल जाते हैं!",
        "rule": "बारहवें जन्मदिन की आधी रात को सारी यादें मिट जाती हैं, पर दोस्तों को सुनाई याद नहीं मिटती।",
        "hook": "रुको! आज रात बारह बजे मैं बारह का होऊँगा... और सब भूल जाऊँगा!",
        "escalation": ["हर याद कागज़ पर लिखना", "क्लास और पार्क में यादें सुनाना",
                       "नोट छिनना और हवा में उड़ना", "छत पर 11:59 की घड़ी"],
        "twist": "सुनाई हुई याद सबके दिल में रह जाती है, इसलिए कुछ नहीं मिटा।",
        "payoff": "सब याद रहा, सिर्फ केक की जगह भूल गया; अंत में सवाल!",
        "lengthTier": "long",
        "locations": ["street", "bedroom", "kitchen", "classroom",
                      "basketball", "park", "rooftop", "cinema"],
        "fullScript": True,
    },
    {
        "id": "shadow-dance",
        "title": "इस शहर में, मेरी परछाई मुझसे पहले नाचती है!",
        "rule": "हस की परछाई हर काम उससे एक पल पहले कर देती है।",
        "hook": "मैं रुका हूँ, पर मेरी परछाई नाच रही है!",
        "escalation": ["परछाई ने पहले हाथ हिलाया", "क्लास में परछाई का नाच",
                       "बास्केट में परछाई ने पहले छलाँग लगाई"],
        "twist": "परछाई की नकल करने से हस सबसे अच्छा डांसर बन जाता है।",
        "payoff": "दोनों साथ नाचते हैं; बत्ती बुझते ही परछाई सो जाती है।",
        "lengthTier": "short",
        "locations": ["street", "bedroom", "classroom", "basketball", "park"],
        "fullScript": False,
    },
    {
        "id": "echo-street",
        "title": "इस शहर में, गली हर बात दो बार बोलती है!",
        "rule": "इस गली में जो बोलो, वह दो बार गूँजता है।",
        "hook": "हैलो! हैलो! किसने बोला?",
        "escalation": ["गुप्त बात पूरे शहर ने सुनी", "क्लास में जवाब दो बार",
                       "सिनेमा में हँसी की गूँज"],
        "twist": "धीरे बोलने से गूँज भी धीरे होती है — फुसफुसाना सीखा।",
        "payoff": "गली में गाना गाया, शहर ने साथ गाया।",
        "lengthTier": "short",
        "locations": ["street", "classroom", "cinema", "park", "rooftop"],
        "fullScript": False,
    },
    {
        "id": "bubble-sneeze",
        "title": "इस शहर में, छींक से साबुन के बुलबुले निकलते हैं!",
        "rule": "हस छींके तो रंगीन बुलबुले हवा में उड़ जाते हैं।",
        "hook": "आछी! वाह! बुलबुले ही बुलबुले!",
        "escalation": ["रसोई बुलबुलों से भरी", "बुलबुले में बिल्ली की परछाई",
                       "पार्क में बुलबुलों की बारिश"],
        "twist": "बड़े बुलबुले पर बैठकर धीरे-धीरे नीचे उतरना।",
        "payoff": "सब बच्चे बुलबुले फोड़कर हँसते हैं।",
        "lengthTier": "short",
        "locations": ["bedroom", "kitchen", "classroom", "park", "street"],
        "fullScript": False,
    },
    {
        "id": "floating-hats",
        "title": "इस शहर में, टोपियाँ उड़कर बादल बन जाती हैं!",
        "rule": "जो टोपी हवा में उड़े, वह छोटा बादल बन जाती है।",
        "hook": "मेरी टोपी उड़ी... और बादल बन गई!",
        "escalation": ["स्कूल की टोपियाँ बादल बनीं", "बादलों पर बिल्ली-कुत्ता",
                       "छत पर बादलों की कतार"],
        "twist": "बादल को पकड़कर नीचे खींचने से वह फिर टोपी बन जाता है।",
        "payoff": "हर बच्चे के सिर पर अपनी छोटी टोपी-बादल।",
        "lengthTier": "medium",
        "locations": ["street", "classroom", "park", "rooftop", "basketball"],
        "fullScript": False,
    },
    {
        "id": "mood-houses",
        "title": "इस शहर में, घरों का रंग मन जैसा होता है!",
        "rule": "लोग खुश हों तो घर गुलाबी, उदास हों तो नीला हो जाता है।",
        "hook": "आज हमारा घर गुलाबी है! हम खुश हैं!",
        "escalation": ["पूरा मोहल्ला इंद्रधनुष", "एक नीला घर अकेला",
                       "हँसी से घर सुनहरा"],
        "twist": "नीले घर वाले दोस्त को हँसाने से रंग बदलता है।",
        "payoff": "शहर का हर घर मुस्कुराता रंग लिए है।",
        "lengthTier": "medium",
        "locations": ["street", "bedroom", "kitchen", "park", "rooftop"],
        "fullScript": False,
    },
    {
        "id": "backward-bell",
        "title": "इस शहर में, घंटी बजते ही सब उल्टा चलता है!",
        "rule": "स्कूल की घंटी बजे तो सब एक मिनट उल्टा चलते हैं।",
        "hook": "टिन-टिन! अरे! सब पीछे चल रहे हैं!",
        "escalation": ["क्लास में उल्टी कतार", "बास्केटबॉल उल्टा खेला",
                       "सिनेमा लाइन पीछे खिसकी"],
        "twist": "उल्टा चलना सीखने से हस सबसे तेज़ पहुँचता है।",
        "payoff": "घंटी फिर बजी, सब सीधा — हस अब भी उल्टा नाचता है।",
        "lengthTier": "medium",
        "locations": ["street", "classroom", "basketball", "cinema", "park"],
        "fullScript": False,
    },
    {
        "id": "whisper-trees",
        "title": "इस शहर में, पेड़ फुसफुसाकर रास्ता बताते हैं!",
        "rule": "पार्क के पेड़ खोए बच्चों को धीरे से रास्ता बताते हैं।",
        "hook": "पेड़ बोला, इधर से जाओ हस!",
        "escalation": ["हर पेड़ अलग सलाह", "बिल्ली पेड़ पर चढ़ी",
                       "छत से पेड़ों की आवाज़"],
        "twist": "पेड़ों को पानी देने से वे और मीठा बोलते हैं।",
        "payoff": "हस घर पहुँचा; पेड़ों ने अलविदा कहा।",
        "lengthTier": "short",
        "locations": ["park", "street", "rooftop", "bedroom", "kitchen"],
        "fullScript": False,
    },
    {
        "id": "pocket-rainbow",
        "title": "इस शहर में, मदद करने पर जेब से इंद्रधनुष निकलता है!",
        "rule": "हस किसी की मदद करे तो उसकी जेब से छोटा इंद्रधनुष निकलता है।",
        "hook": "मैंने मदद की... वाह! जेब से इंद्रधनुष!",
        "escalation": ["हर मदद, एक रंग", "क्लास में रंगों की लकीर",
                       "छत पर बड़ा इंद्रधनुष"],
        "twist": "सात रंग पूरे करने के लिए सबसे मुश्किल मदद करनी पड़ती है।",
        "payoff": "पूरा शहर इंद्रधनुष के नीचे मुस्कुराता है।",
        "lengthTier": "long",
        "locations": ["street", "kitchen", "classroom", "park", "rooftop",
                      "cinema"],
        "fullScript": False,
    },
]

IDEAS_BY_ID = {idea["id"]: idea for idea in IDEA_CATALOGUE}
# Full-script ideas in rotation order (deterministic daily pick).
FULL_SCRIPT_IDEAS = [i["id"] for i in IDEA_CATALOGUE if i["fullScript"]]

# Full Hindi kids scripts for the derived ideas: same 15 beat
# ids/params/locations as blink-teleport (teleportAt becomes the magic
# pop moment; counter cleared so the teleport chip does not show a
# wrong label, except sneeze-dance below which keeps the counter with
# its own label). ~200 words each, interactive chant + counting kept.
FULL_SCRIPT_TEXTS = {
    "rain-laugh": [
        "दोस्तों! इस शहर में जब मैं हँसता हूँ... हा हा! टिप-टिप बारिश! मैं हस, साथ बिल्ली-कुत्ता!",
        "सब हँसते हैं, कुछ नहीं। मैं हँसा... हा! छोटी बूँदें! कुत्ता बोला, भौं-भौं! गिनो, एक, दो!",
        "सुबह बिल्ली ने गुदगुदी की... हा हा! बिस्तर पर बारिश! छाता कहाँ? क्या होगा आगे?",
        "नाश्ते में मम्मी का मज़ाक... हा हा! रसोई में टिप-टिप! बिल्ली म्याऊ, कुत्ता भीगा!",
        "स्कूल जाते हँसी रोकी। एक... दो... तीन... गाल फूले! कुत्ता चुप! आँखों में पानी!",
        "क्लास में दोस्त गिरा... हा हा! छत से बारिश! टीचर भीगीं, सब हँसे!",
        "फिर राज़ समझ आया! उदास चेहरा बनाओ, बारिश रुकेगी! बिल्ली-कुत्ता गिनो, एक, दो!",
        "बास्केटबॉल में बॉल फिसली... हा हा! कोर्ट पर बारिश! फिर बॉल अंदर! नंबर नौ!",
        "सिनेमा लाइन में सब हँसे... हा हा! पूरी लाइन भीगी! गिनो, दस, ग्यारह, सोलह!",
        "बड़े लड़के ने गुदगुदी की। बताओ क्या होगा? हा हा! उस पर सबसे तेज़ बारिश!",
        "पार्क में छींक-हँसी साथ! आछी! हा हा! बिल्ली म्याऊ, बारिश तेज़!",
        "मैं छत पर पहुँचा। बेन ने छाता पकड़ा। दोस्त और जानवर सच में हमेशा मदद करते हैं!",
        "बेन बोला, गहरी साँस लो। उदास चेहरा... एक... दो... तीन... बारिश रुकी! वाह!",
        "घर पहुँचे, बगीचा हरा-भरा! फूल खिले! कुत्ता भौं-भौं, बिल्ली म्याऊ!",
        "मम्मी बोलीं, दिन कैसा था? मैंने मज़ाक सुना... हा हा! टिप-टिप! फिर मिलेंगे दोस्तों!",
    ],
    "flower-steps": [
        "दोस्तों! इस शहर में मेरे कदमों से फूल खिलते हैं! एक कदम... पॉप! गुलाब! मैं हस!",
        "सब चलते हैं, कुछ नहीं। मैं चला... पॉप पॉप! फूलों की कतार! कुत्ता बोला, भौं-भौं!",
        "सुबह बिस्तर से उतरा... कालीन पर फूल! बिल्ली म्याऊ! कमरा बगीचा बन गया!",
        "नाश्ते में रसोई चला... फूलों की लकीर! मम्मी बोलीं, अरे हस! बिल्ली छिपी!",
        "स्कूल जाते धीरे कदम रखे। एक... दो... तीन... हर कदम एक फूल! गिनो साथ!",
        "क्लास में टीचर की मेज़ तक फूल! टीचर हँसीं, सब ताली बजाए! वाह!",
        "फिर राज़ समझ आया! दौड़ो तो फूलों की लंबी लकीर! बिल्ली-कुत्ता गिनो, एक, दो!",
        "बास्केटबॉल कोर्ट में दौड़ा... फूलों का घेरा! बॉल अंदर! कुत्ता नाचा! नंबर नौ!",
        "सिनेमा लाइन में फूलों का रास्ता! गिनो साथ... पॉप, पॉप, पॉप! सोलह फूल! मैं आगे!",
        "बड़े लड़के ने रास्ता रोका। बताओ क्या होगा? फूलों की लकीर घूमकर आगे निकल गई!",
        "पार्क में छींक आई। आछी! फूल उड़े! आछी! पंखुड़ियाँ गिरीं! बिल्ली म्याऊ, मैं हँसा!",
        "मैं छत पर पहुँचा। बेन ने हाथ पकड़ा। छत पर बगीचा! दोस्त मदद करते हैं!",
        "बेन बोला, फूलों की लकीर देखो। घर का रास्ता... एक... दो... तीन... चलो साथ!",
        "फूलों के रास्ते घर पहुँचे! दरवाज़े पर सूरजमुखी! कुत्ता भौं-भौं, बिल्ली म्याऊ! वाह!",
        "मम्मी बोलीं, स्कूल कैसा था? मैंने कदम रखा... पॉप! नया फूल! फिर मिलेंगे दोस्तों!",
    ],
    "nose-lie": [
        "दोस्तों! इस शहर में झूठ बोलने पर नाक लंबी होती है! मैं हस, साथ बिल्ली-कुत्ता!",
        "सब झूठ बोलें, कुछ नहीं। मैंने कहा, कुकी नहीं खाई... अरे! नाक लंबी! कुत्ता भौं-भौं!",
        "सुबह बोला, होमवर्क हो गया... नाक अलमारी तक! बिल्ली म्याऊ! क्या होगा आगे?",
        "नाश्ते में बोला, दूध पी लिया... नाक फ्रिज तक! मम्मी बोलीं, सच बोलो!",
        "स्कूल जाते कुछ नहीं बोला। एक... दो... तीन... नाक रुकी! कुत्ता चुप!",
        "क्लास में बोला, मैं नहीं हँसा... नाक टीचर की मेज़ तक! सब हँसे! बिल्ली म्याऊ!",
        "फिर राज़ समझ आया! सच बोलो, नाक छोटी! बिल्ली-कुत्ता गिनो, एक, दो! सच आसान है!",
        "बास्केटबॉल में बोला, बॉल मैंने डाली... नाक कोर्ट पार! सच कहा, नाक छोटी! नंबर नौ!",
        "सिनेमा लाइन में बोला, टिकट है... नाक से टिकट गिरा! गिनो साथ, दस, ग्यारह, सोलह!",
        "बड़े लड़के ने पूछा, डरते हो? सच कहा, थोड़ा! नाक छोटी रही!",
        "पार्क में छींक आई। आछी! नाक हिली! आछी! बिल्ली म्याऊ, सब हँसे, मैं भी!",
        "मैं छत पर पहुँचा। बेन ने हाथ पकड़ा। दोस्त और जानवर सच में हमेशा मदद करते हैं!",
        "बेन बोला, सच बोलकर देखो। गहरी साँस... एक... दो... तीन... नाक सामान्य! वाह!",
        "घर पहुँचकर सच कहा। कुकी मैंने खाई! नाक छोटी! कुत्ता भौं-भौं, बिल्ली म्याऊ!",
        "मम्मी बोलीं, सच अच्छा लगा। मैंने मज़ाक किया... छोटी नाक! फिर मिलेंगे दोस्तों!",
    ],
    "sneeze-dance": [
        "दोस्तों! इस शहर में जब मैं छींकता हूँ... आछी! सब नाचने लगते हैं! मैं हस, साथ बिल्ली-कुत्ता!",
        "सब छींकते हैं, कुछ नहीं। मैं छींका... आछी! लड़की-बिल्ली-कुत्ता सब नाचे! गिनो, एक, दो!",
        "सुबह धूल से छींक आई... आछी! अलमारी हिली, बिल्ली नाची! म्याऊ! क्या होगा आगे?",
        "नाश्ते में काली मिर्च... आछी! मम्मी रसोई में नाचीं! कुत्ता भौं-भौं, बिल्ली म्याऊ!",
        "स्कूल जाते छींक रोकी। नाक दबाई... एक... दो... तीन... कुत्ता चुप! आँखों में पानी!",
        "क्लास में छींक आई... आछी! टीचर मेज़ पास नाचीं! सब बच्चे ताली बजाए!",
        "फिर राज़ समझ आया! मेरी छींक, सबका नाच, दस सेकंड! बिल्ली-कुत्ता गिनो, एक, दो!",
        "बास्केटबॉल में धूल उड़ी... आछी! खिलाड़ी नाचे, बॉल अंदर! नौवीं छींक! कुत्ता भौं-भौं!",
        "सिनेमा लाइन में पॉपकॉर्न खुशबू... आछी! पूरी लाइन नाचती आगे बढ़ी! सोलहवीं छींक!",
        "बड़े लड़के ने मिर्च सुंघाई। बताओ क्या होगा? आछी! वह खुद तेज़ नाचा!",
        "पार्क में फूलों की धूल! आछी! आछी! आछी! बिल्ली-कुत्ता-मैं गोल-गोल नाचे!",
        "छींकते मैं छत किनारे पहुँचा। बेन ने हाथ पकड़ा। दोस्त हमेशा मदद करते हैं!",
        "बेन बोला, नीचे परेड अटकी है। एक बड़ी छींक... एक... दो... तीन... तैयार?",
        "मिर्च सूंघी... आछी! पूरा मोहल्ला नाचा, परेड चल पड़ी! बिल्ली म्याऊ! वाह!",
        "मम्मी बोलीं, दिन कैसा था? छोटी छींक... आछी! बिल्ली-कुत्ता नाचे! फिर मिलेंगे दोस्तों!",
    ],
    "forget-twelve": [
        "रुको! आज रात बारह बजे मैं बारह का होऊँगा... और इस शहर में सब भूल जाते हैं!",
        "बेन बोला, घबराओ मत! जो याद दोस्तों को सुनाओ, वह कभी नहीं मिटती!",
        "मैंने हर याद कागज़ पर लिखी। बिल्ली का नाम, कुत्ते की आवाज़, मम्मी का गाना!",
        "रसोई में केक छिपा था। मैंने लिखा, केक फ्रिज के पीछे है! मम्मी हँसीं!",
        "स्कूल जाते मैंने नोट गिने। एक... दो... तीन... दस नोट जेब में!",
        "क्लास में टीचर ने पूछा, सबसे प्यारी याद? मैंने सुनाई, सबने दोहराई!",
        "पार्क में राज़ समझ आया! सुनाई हुई याद सबके दिल में रह जाती है!",
        "बास्केटबॉल में दोस्तों ने यादें सुनाईं। हर बॉल के साथ एक कहानी! नंबर नौ!",
        "सिनेमा लाइन में सबने मेरी यादें गाईं। गिनो, दस, ग्यारह, सोलह यादें!",
        "बड़े लड़के ने नोट छीना। बताओ क्या होगा? दोस्त बोले, याद हमें याद है!",
        "पार्क में हवा चली, नोट उड़े! बिल्ली-कुत्ता दौड़े, दोस्त हँसे, यादें फिर सुनाईं!",
        "छत पर घड़ी देखी। ग्यारह बजकर उनसठ मिनट! बेन ने हाथ पकड़ा!",
        "बेन बोला, आँखें बंद करो। मम्मी का गाना गाओ... एक... दो... तीन...",
        "बारह बजे! मैं जागा... सब याद है! दोस्त, बिल्ली, कुत्ता, गाना! वाह!",
        "मम्मी बोलीं, केक कहाँ है? अरे! सिर्फ केक भूल गया! तुम कौनसी याद बचाओगे?",
    ],
}

FULL_SCRIPT_META = {
    "rain-laugh": (
        "⭐ इस शहर में, जब मैं हँसता हूँ, बारिश होती है! 🌧️🐱🐶",
        "दोस्तों, हस हँसे तो टिप-टिप बारिश! बिल्ली म्याऊ और कुत्ता "
        "भौं-भौं भी भीग गए! आओ देखें, आज क्या मज़ेदार हुआ!",
    ),
    "flower-steps": (
        "⭐ इस शहर में, मेरे कदमों से फूल खिलते हैं! 🌸🐱🐶",
        "दोस्तों, हस जहाँ कदम रखे, वहाँ फूल खिल जाता है! बिल्ली "
        "म्याऊ और कुत्ता भौं-भौं भी साथ हैं! आओ देखें!",
    ),
    "nose-lie": (
        "⭐ इस शहर में, झूठ बोलने पर नाक लंबी हो जाती है! 👃🐱🐶",
        "दोस्तों, हस झूठ बोले तो नाक लंबी, सच बोले तो छोटी! "
        "बिल्ली म्याऊ और कुत्ता भौं-भौं भी साथ हैं! आओ देखें!",
    ),
    "sneeze-dance": (
        "⭐ इस शहर में जब मैं छींकता हूँ, सब नाचने लगते हैं! 🤧💃🐱🐶",
        "दोस्तों, हस छींके तो सब दस सेकंड नाचने लगते हैं! टीचर, "
        "मम्मी, बिल्ली म्याऊ और कुत्ता भौं-भौं भी! आओ देखें, "
        "आज क्या मज़ेदार हुआ!",
    ),
    "forget-twelve": (
        "⭐ इस शहर में, बारह साल के होते ही सब भूल जाते हैं! 🎂🐱🐶",
        "दोस्तों, आज रात बारह बजे हस बारह का होगा और सब भूल "
        "जाएगा! क्या दोस्तों को सुनाई यादें बचेंगी? आओ देखें!",
    ),
}

# Stories whose counter chip keeps the template counter values under
# their own label (renderer reads scene counterLabel, default
# टेलीपोर्ट). Other derived stories clear the counter as before.
FULL_SCRIPT_COUNTER_LABELS = {
    "sneeze-dance": "छींक",
    "forget-twelve": "याद",
}


def _derived_story(topic_id):
    base_beats = STORIES[DEFAULT_TOPIC]["beats"]
    texts = FULL_SCRIPT_TEXTS[topic_id]
    assert len(texts) == len(base_beats)
    title, description = FULL_SCRIPT_META[topic_id]
    counter_label = FULL_SCRIPT_COUNTER_LABELS.get(topic_id)
    story = {
        "title": title,
        "description": description,
        "hashtags": list(STORIES[DEFAULT_TOPIC]["hashtags"]),
        "beats": [
            {
                **base,
                "text": text,
                "counter": base["counter"] if counter_label else None,
            }
            for base, text in zip(base_beats, texts)
        ],
    }
    if counter_label:
        story["counterLabel"] = counter_label
    return story


for _topic_id in FULL_SCRIPT_TEXTS:
    STORIES[_topic_id] = _derived_story(_topic_id)


# --- English kids scripts (english_kids narration) -----------------------
# Original English adaptations of all five full Hindi scripts, mirroring
# the same 15 beat ids/params/locations/expressions/poses/counters.
# ~190-215 words each, first-person Huss, interactive counting/questions.
# Hindi STORIES above are untouched; english_kids selects these instead.
ENGLISH_SCRIPT_TEXTS = {
    "blink-teleport": [
        "Friends, guess what! In this town, every time I blink... pop! I teleport! I'm Huss, with my cat and dog!",
        "Everyone blinks, nothing happens. Me? I blink... pop! Dog barked, woof woof! Count with me!",
        "Morning blink... crash! Inside the wardrobe! Cat meowed! What happens next, friends?",
        "Breakfast blink... pop! Cat on the fridge! Meow! Mom shouted, oh Huss!",
        "Going to school, no blinking. One... two... three... Dog stayed quiet! My eyes watered!",
        "Class blink... pop! On teacher's desk! Cat too? Meow! Everyone laughed loudly!",
        "Then I got it! Where I look, I blink, I'm there! Count one, two!",
        "I looked at the basket... blink... pop! Ball went in! Dog danced! Number nine!",
        "Cinema line, count with me... pop, pop, pop! I'm first! Number sixteen!",
        "Big boy grabbed my hand. Guess what happened? Blink... him, cat, dog, all together!",
        "Park sneeze! Achoo! Pop! Achoo! Pop! Cat meowed, I bounced everywhere!",
        "I landed on the roof. Ben grabbed my hand. Friends and animals always help!",
        "Ben said, close your eyes. Think of home... one... two... three... blink!",
        "I thought home, blinked... pop! We're in the kitchen! Woof, meow! Hooray!",
        "Mom asked, how was school? I blinked... meow! See you soon, friends... pop!",
    ],
    "rain-laugh": [
        "Friends! In this town, when I laugh... ha ha! Rain falls! I'm Huss, with cat and dog!",
        "Others laugh, nothing happens. I laughed... ha! Tiny raindrops! Dog barked! Count one, two!",
        "Morning, cat tickled me... ha ha! Rain on my bed! Where is my umbrella?",
        "Breakfast, Mom's joke... ha ha! Kitchen rain, drip drop! Cat meowed, dog got wet!",
        "Going to school, I held my laugh. One... two... three... cheeks puffed, eyes watering!",
        "In class, my friend fell... ha ha! Rain from the ceiling! Teacher got wet!",
        "Then I got it! A sad face stops the rain! Cat, dog, count one, two!",
        "Basketball slipped away... ha ha! Rain on the court! Then ball went in! Number nine!",
        "Cinema line, everyone laughed... ha ha! Whole line got wet! Count ten, eleven, sixteen!",
        "Big boy tickled me. Guess what happened? Ha ha! He got the heaviest rain!",
        "Park sneeze and laugh! Achoo! Ha ha! Cat meowed, rain poured even faster!",
        "I reached the roof. Ben held my umbrella. Friends and animals always help!",
        "Ben said, breathe slowly. Sad face... one... two... three... rain stopped! Hooray!",
        "Home again, garden looked green! Flowers bloomed everywhere! Dog barked, cat meowed!",
        "Mom asked, how was today? I heard a joke... ha ha! Drip drop! See you, friends!",
    ],
    "flower-steps": [
        "Friends! In this town, flowers bloom from my footsteps! One step... pop! A rose! I'm Huss!",
        "Others walk, nothing happens. I walked... pop, pop! A flower trail! Dog barked, woof!",
        "Morning, I stepped down... carpet flowers! Cat meowed! My room became a garden!",
        "Breakfast, I walked in the kitchen... flower trail! Mom shouted, oh Huss! Cat hid!",
        "Going to school, slow steps. One... two... three... every step, one flower! Count!",
        "In class, flowers reached teacher's desk! Teacher laughed, everyone clapped! Hooray, hooray!",
        "Then I got it! Running makes a long flower line! Count one, two!",
        "Basketball court, I ran... flower circle! Ball went in! Dog danced! Number nine!",
        "Cinema line, flower path! Count with me... pop, pop, pop! Sixteen flowers! I'm first!",
        "Big boy blocked my way. Guess what happened? My flower trail curved around him!",
        "Park sneeze! Achoo! Flowers flew! Achoo! Petals fell! Cat meowed, I laughed!",
        "I reached the roof. Ben grabbed my hand. Rooftop garden! Friends always help!",
        "Ben said, follow the flower line. Home is... one... two... three... let's go!",
        "Flower path led us home! Sunflower at the door! Dog barked, cat meowed! Hooray!",
        "Mom asked, how was school? I stepped... pop! New flower! See you, friends!",
    ],
    "nose-lie": [
        "Friends! In this town, lying makes my nose grow! I'm Huss, with cat and dog!",
        "Others lie, nothing happens. I said, no cookie... uh oh! Long nose! Dog barked!",
        "Morning, I said homework done... nose reached the wardrobe! Cat meowed! What next?",
        "Breakfast, I said milk finished... nose reached the fridge! Mom said, tell truth!",
        "Going to school, I said nothing. One... two... three... nose stopped! Dog stayed quiet!",
        "In class, I said, wasn't me laughing... nose reached teacher's desk! Everyone laughed!",
        "Then I got it! Truth makes nose small! Count one, two! Truth is easy!",
        "Basketball, I said, I scored... nose crossed court! Truth... nose shrank! Number nine!",
        "Cinema line, I said, ticket here... nose dropped ticket! Count ten, eleven, sixteen!",
        "Big boy asked, are you scared? I said, a little! Nose stayed small!",
        "Park sneeze! Achoo! Nose wobbled! Achoo! Cat meowed, everyone laughed, me too!",
        "I reached the roof. Ben grabbed my hand. Friends and animals always help!",
        "Ben said, try telling truth. Deep breath... one... two... three... normal nose! Hooray!",
        "Home, I told the truth. I ate the cookie! Nose shrank! Woof, meow!",
        "Mom said, truth feels good. I joked... tiny nose! See you soon, friends!",
    ],
    "sneeze-dance": [
        "Friends! In this town, when I sneeze... achoo! Everyone dances! I'm Huss, with cat and dog!",
        "Others sneeze, nothing happens. I sneeze... achoo! Girl, cat, dog dance! Count one, two!",
        "Morning dust tickled me... achoo! The wardrobe shook, cat danced! Meow! What next?",
        "Breakfast pepper tickled me... achoo! Mom danced in the kitchen! Dog barked, cat meowed!",
        "Going to school, I held it. Pinched my nose... one, two, three... eyes watering!",
        "In class, it escaped... achoo! Teacher danced by her desk! Everyone clapped and cheered!",
        "Then I got it! My sneeze, everyone's dance, ten seconds! Count one, two!",
        "Basketball dust flew... achoo! Players danced, ball went in! Sneeze number nine!",
        "Cinema line, popcorn smell... achoo! Whole line danced forward! Sneeze number sixteen!",
        "Big boy waved pepper at me. Guess what? Achoo! He danced the fastest!",
        "Park flower dust! Achoo! Achoo! Achoo! Cat, dog, me, round and round!",
        "Sneezing, I reached the roof edge. Ben grabbed me. Friends always help each other!",
        "Ben said, parade below is stuck. One giant sneeze... one, two, three... ready?",
        "I sniffed pepper... achoo! Whole street danced, parade moved! Meow! Hooray, hooray!",
        "Mom asked, how was today? Tiny sneeze... achoo! Cat, dog danced! See you, friends!",
    ],
    "forget-twelve": [
        "Stop! Tonight at midnight I turn twelve... and in this town, everyone forgets everything!",
        "Ben said, don't panic! Memories you tell friends never disappear from your heart!",
        "I wrote every memory down. My cat's name, dog's bark, Mom's favourite song!",
        "Cake hid in the kitchen. I wrote, cake behind the fridge! Mom laughed!",
        "Walking to school, I counted notes. One... two... three... ten notes in my pocket!",
        "Teacher asked, your favourite memory? I told mine, everyone repeated it together!",
        "Park secret unlocked! A shared memory lives inside everyone's heart forever!",
        "Basketball friends told my memories back. Every shot, one story! Number nine!",
        "Cinema line sang my memories. Count ten, eleven, sixteen memories saved together!",
        "Big boy grabbed my note. Guess what happened? Friends shouted, we remember!",
        "Park wind blew notes away! Cat, dog ran, friends laughed, memories repeated!",
        "Rooftop clock showed eleven fifty-nine! Ben grabbed my hand and held tight!",
        "Ben said, close your eyes. Sing Mom's song... one... two... three...",
        "Midnight! I woke up... I remember everything! Friends, cat, dog, song! Hooray!",
        "Mom asked, where is cake? Oh no, only cake forgotten! Which memory would you save?",
    ],
}

ENGLISH_META = {
    "blink-teleport": (
        "⭐ In This Town, Every Time I Blink, I Teleport! 🐱🐶👀",
        "Friends, when Huss blinks... pop! He teleports! Cat and dog "
        "come too! Come see what funny thing happened today!",
    ),
    "rain-laugh": (
        "⭐ In This Town, When I Laugh, It Rains! 🌧️🐱🐶",
        "Friends, when Huss laughs, drip drop, rain falls! Cat and "
        "dog got wet too! Come see what funny thing happened today!",
    ),
    "flower-steps": (
        "⭐ In This Town, Flowers Bloom From My Footsteps! 🌸🐱🐶",
        "Friends, wherever Huss steps, a flower blooms! Cat and dog "
        "come too! Come see what funny thing happened today!",
    ),
    "nose-lie": (
        "⭐ In This Town, Lying Makes My Nose Grow! 👃🐱🐶",
        "Friends, when Huss lies his nose grows, and truth shrinks "
        "it! Cat and dog come too! Come see what happened today!",
    ),
    "sneeze-dance": (
        "⭐ In This Town, Every Time I Sneeze, Everyone Starts Dancing! 🤧💃🐱🐶",
        "Friends, when Huss sneezes, everyone dances for ten seconds! "
        "Teacher, Mom, cat and dog too! Come see what happened today!",
    ),
    "forget-twelve": (
        "⭐ In This Town, You Forget Everything When You Turn Twelve! 🎂🐱🐶",
        "Friends, tonight at midnight Huss turns twelve and forgets "
        "everything! Will shared memories save him? Come see!",
    ),
}

ENGLISH_HASHTAGS = ["#english", "#roblox", "#kidsshorts", "#shorts"]

# English counter chip labels, one per full-script story. English mode
# keeps the template counter values for every story under its own label.
ENGLISH_COUNTER_LABELS = {
    "blink-teleport": "TELEPORT",
    "rain-laugh": "LAUGH",
    "flower-steps": "FLOWER",
    "nose-lie": "LIE",
    "sneeze-dance": "SNEEZE",
    "forget-twelve": "MEMORY",
}

# English idea/script-structure metadata for the five full scripts, so
# scene.json/metadata.json stay English in english_kids mode.
ENGLISH_IDEAS = {
    "blink-teleport": {
        "title": "In this town, every time I blink, I teleport!",
        "rule": "When Huss blinks, he lands wherever he is looking.",
        "hook": "Blink... pop! Huss is somewhere else!",
        "escalation": ["Inside the wardrobe and on the fridge",
                       "Pop onto teacher's desk",
                       "Basketball and cinema line wins",
                       "Sneeze bouncing everywhere"],
        "twist": "Look, blink, land there - think of home to go home.",
        "payoff": "Friends and animals always help; one last pop!",
    },
    "rain-laugh": {
        "title": "In this town, when I laugh, it rains!",
        "rule": "The harder Huss laughs, the harder it rains.",
        "hook": "Ha ha! Drip drop! A cloud over my head!",
        "escalation": ["Small laugh, small raindrops",
                       "Class laugh, ceiling rain",
                       "Slippery basketball court",
                       "Everyone laughing, whole town wet"],
        "twist": "A sad face stops the rain, but a joke restarts it.",
        "payoff": "Rain makes the garden green; Mom's joke, drip drop!",
    },
    "flower-steps": {
        "title": "In this town, flowers bloom from my footsteps!",
        "rule": "Wherever Huss steps, a colourful flower blooms.",
        "hook": "One step... pop! A rose! Second step... sunflower!",
        "escalation": ["Bedroom carpet full of flowers",
                       "Flower trail in the kitchen",
                       "Flower path in class and court",
                       "A whole rooftop garden"],
        "twist": "Running makes a flower line that shows the way home.",
        "payoff": "The town turns colourful; one last flower at home!",
    },
    "nose-lie": {
        "title": "In this town, lying makes my nose grow!",
        "rule": "Huss lies, nose grows; Huss tells truth, nose shrinks.",
        "hook": "I didn't eat the cookie... uh oh! My nose!",
        "escalation": ["Small lie, small nose",
                       "Nose reaches teacher's desk",
                       "Nose drops the cinema ticket",
                       "Nose stuck and wobbling"],
        "twist": "Truth shrinks the nose - truth is the easy way.",
        "payoff": "Truth at home, normal nose; one tiny joke nose!",
    },
    "sneeze-dance": {
        "title": "In this town, every time I sneeze, everyone dances!",
        "rule": "When Huss sneezes, everyone nearby dances ten seconds.",
        "hook": "Achoo! Oh no! Everyone is dancing!",
        "escalation": ["Mom dances in the kitchen",
                       "Teacher dances in class",
                       "Players and cinema line dance",
                       "Pepper boy dances fastest"],
        "twist": "Ben's plan: one giant sneeze moves the stuck parade.",
        "payoff": "Whole street dances, parade moves; tiny home sneeze!",
    },
    "forget-twelve": {
        "title": "In this town, you forget everything when you turn twelve!",
        "rule": "At midnight on the twelfth birthday all memories vanish, unless shared with friends.",
        "hook": "Stop! Tonight at midnight I turn twelve... and forget everything!",
        "escalation": ["Writing every memory on notes",
                       "Telling memories in class and park",
                       "Note grabbed and notes blown away",
                       "Rooftop clock at eleven fifty-nine"],
        "twist": "A shared memory lives in everyone's heart, so nothing is lost.",
        "payoff": "Everything remembered, only the cake forgotten; ending question!",
    },
}


def _english_story(topic_id):
    base_beats = STORIES[DEFAULT_TOPIC]["beats"]
    texts = ENGLISH_SCRIPT_TEXTS[topic_id]
    assert len(texts) == len(base_beats)
    title, description = ENGLISH_META[topic_id]
    return {
        "title": title,
        "description": description,
        "hashtags": list(ENGLISH_HASHTAGS),
        "counterLabel": ENGLISH_COUNTER_LABELS[topic_id],
        "beats": [
            {**base, "text": text}
            for base, text in zip(base_beats, texts)
        ],
    }


ENGLISH_STORIES = {
    topic_id: _english_story(topic_id)
    for topic_id in ENGLISH_SCRIPT_TEXTS
}


def _english_idea(topic_id):
    idea = dict(IDEAS_BY_ID[topic_id])
    idea.update(ENGLISH_IDEAS[topic_id])
    return idea


def select_roblox_story(topic, language=None):
    """Pick the roblox story for a raw TOPIC value.

    Returns (story, idea, selection) where selection records how the
    pick was made: explicit full-script id, catalogue-only/unknown
    fallback to the default story, or empty-topic daily rotation
    (day-of-year % full-script count, deterministic).

    Language defaults to English in english_kids narration and Hindi
    otherwise; pass language="english"/"hindi" to force one. Topic ids
    and the daily rotation are identical in both languages.
    """
    if language is None:
        language = (
            "english" if NARRATION_STYLE == "english_kids" else "hindi"
        )
    english = language == "english"
    stories = ENGLISH_STORIES if english else STORIES

    def pick(topic_id):
        idea = _english_idea(topic_id) if english else IDEAS_BY_ID[topic_id]
        return stories[topic_id], idea

    def selection(requested, selected, mode, day=None):
        record = {
            "requestedTopic": requested,
            "selectedTopic": selected,
            "mode": mode,
        }
        if english:
            record["language"] = "english"
        if day is not None:
            record["dayOfYear"] = day
        return record

    topic = (topic or "").strip().lower()
    if topic in stories:
        story, idea = pick(topic)
        return story, idea, selection(topic, topic, "explicit")
    if topic:
        if topic in IDEAS_BY_ID:
            print(
                f"WARNING: TOPIC={topic!r} is catalogue-only (no full "
                f"script yet); falling back to default story "
                f"{DEFAULT_TOPIC!r}. Full-script topics: "
                f"{', '.join(FULL_SCRIPT_IDEAS)}.",
                file=sys.stderr,
            )
            mode = "catalogue-fallback"
        else:
            print(
                f"WARNING: unknown TOPIC={topic!r}; falling back to "
                f"default story {DEFAULT_TOPIC!r}. Known topics: "
                f"{', '.join(IDEA_CATALOGUE[i]['id'] for i in range(len(IDEA_CATALOGUE)))}.",
                file=sys.stderr,
            )
            mode = "unknown-fallback"
        story, idea = pick(DEFAULT_TOPIC)
        return story, idea, selection(topic, DEFAULT_TOPIC, mode)
    day = datetime.date.today().timetuple().tm_yday
    selected = FULL_SCRIPT_IDEAS[day % len(FULL_SCRIPT_IDEAS)]
    print(
        f"TOPIC empty: daily rotation day {day} % "
        f"{len(FULL_SCRIPT_IDEAS)} -> {selected!r}."
    )
    story, idea = pick(selected)
    return story, idea, selection("", selected, "rotation", day=day)




def select_short_story(topic):
    """Pick a ~31s dilemma short; empty TOPIC rotates daily."""
    from short_stories import SHORT_STORIES, SHORT_TOPICS, STAGING
    english = NARRATION_STYLE == "english_short"
    topic = (topic or "").strip().lower()
    if topic in SHORT_STORIES:
        selected, mode, day = topic, "explicit", None
    else:
        if topic:
            print(f"WARNING: unknown short TOPIC={topic!r}; rotating.",
                  file=sys.stderr)
        day = datetime.date.today().timetuple().tm_yday
        selected = SHORT_TOPICS[day % len(SHORT_TOPICS)]
        mode = "rotation" if not topic else "unknown-fallback"
    data = SHORT_STORIES[selected]
    lines = data["en" if english else "hi"]
    beats = []
    for i, (text, st) in enumerate(zip(lines, STAGING)):
        loc, cam, act, expr, other, oact, oexpr, side, crowd = st
        beats.append(beat(
            f"short_{i + 1}", text, loc, cam, act, expr,
            other_variant=other, other_action=oact,
            other_expression=oexpr, other_side=side, crowd=crowd,
            counter=i + 1 if i < 6 else None,
            teleport_at=0.5 if i in (0, 5) else None,
            huss_from=(-0.6, 0), huss_to=(0.6, 0),
        ))
    story = {
        "title": data["title_en" if english else "title_hi"],
        "description": lines[0] + " " + lines[-1],
        "hashtags": (["#english", "#roblox", "#shorts", "#dilemma"]
                     if english else
                     ["#hindi", "#roblox", "#shorts", "#hindikahani"]),
        "counterLabel": "SHORT" if english else "शॉर्ट",
        "beats": beats,
    }
    idea = {"id": selected, "title": story["title"], "rule": lines[0],
            "hook": lines[0], "escalation": lines[1:5],
            "twist": lines[5], "payoff": lines[6],
            "lengthTier": "short", "fullScript": True}
    selection = {"requestedTopic": topic, "selectedTopic": selected,
                 "mode": mode, "format": "short31",
                 "language": "english" if english else "hindi"}
    if day is not None:
        selection["dayOfYear"] = day
    return story, idea, selection


# --- Oggy Hindi dialogue script (oggy_dialogue) ---------------------------
# Real Oggy Hindi cartoon dub style: NO narrator, characters speak to
# each other. Same 15 beat ids/locations/params as OGGY_STORY; each beat
# is 2-3 short lines (speaker, Hindi line). Partners match each beat's
# otherVariant (mom/teacher/bully/ben); crowd/girl beats stay OGGY/ROACH.
# ~195 spoken words total.
OGGY_DIALOGUE = {
    "hook": [
        ("OGGY", "अरे! मेरी चीज़ कहाँ गई?"),
        ("ROACH", "चीज़ हमारी! ही ही ही!"),
        ("OGGY", "रुको कॉकरोच! पकड़ो पकड़ो!"),
    ],
    "exception": [
        ("ROACH", "एक दो तीन! हम तेज़!"),
        ("OGGY", "देखते हैं! मैं आ रहा!"),
    ],
    "wardrobe": [
        ("OGGY", "अलमारी में कौन है वहाँ?"),
        ("ROACH", "हम मोज़े पहनकर नाच रहे!"),
        ("OGGY", "मेरे मोज़े वापस करो!"),
    ],
    "fridge": [
        ("MOM", "ओगी, फ्रिज किसने खोला?"),
        ("OGGY", "मम्मी, चीज़ पर कॉकरोच हैं!"),
        ("ROACH", "चीज़ की सवारी मज़ेदार!"),
    ],
    "no_blink": [
        ("OGGY", "चुपके चुपके, एक दो तीन..."),
        ("ROACH", "केला सामने है, संभलकर!"),
        ("OGGY", "ऊँह! मैं फिसल गया!"),
    ],
    "teachers_desk": [
        ("TEACHER", "क्लास में शोर किसने मचाया?"),
        ("ROACH", "टिन टिन! घंटी हमने बजाई!"),
        ("OGGY", "टीचर, कॉकरोच मेज़ पर हैं!"),
    ],
    "loophole": [
        ("OGGY", "तरकीब सूझी! चीज़ की खुशबू!"),
        ("ROACH", "चीज़ कहाँ है? बताओ बताओ!"),
        ("OGGY", "गिनो, एक दो तीन!"),
    ],
    "basketball": [
        ("OGGY", "चीज़ उछली! पकड़ो पकड़ो!"),
        ("ROACH", "बॉल अंदर! हम जीते!"),
        ("OGGY", "नंबर नौ! शाबाश दोस्तों!"),
    ],
    "cinema_montage": [
        ("ROACH", "सिनेमा में आगे हम बैठेंगे!"),
        ("OGGY", "टिकट भी नहीं लिया तुमने!"),
        ("BULLY", "लाइन में धक्का किसने दिया?"),
    ],
    "bully_passenger": [
        ("BULLY", "रास्ता बंद है! हटो!"),
        ("ROACH", "हॉर्न बजाओ! पॉप पॉप!"),
        ("OGGY", "भागो भागो! सब भागो!"),
    ],
    "sneeze_chain": [
        ("OGGY", "आछी! फिर छींक आई!"),
        ("ROACH", "आछी पॉप! इधर उधर!"),
        ("OGGY", "मैं गेंद बन गया!"),
    ],
    "rooftop_edge": [
        ("OGGY", "रुको दोस्तों! किनारे मत जाओ!"),
        ("BEN", "ओगी, हाथ पकड़ो संभलकर!"),
        ("ROACH", "दोस्ती में मज़ा है!"),
    ],
    "ben_plan": [
        ("BEN", "आँखें बंद करो, चीज़ सोचो!"),
        ("OGGY", "एक दो तीन, पकड़ो!"),
        ("ROACH", "चीज़ सोची! कूद लगाओ!"),
    ],
    "home_kitchen": [
        ("OGGY", "पॉप! हम रसोई में आए!"),
        ("BEN", "वाह! चीज़ मिल गई!"),
        ("ROACH", "बाँटकर खाएँगे! वाह वाह!"),
    ],
    "ending_loop": [
        ("MOM", "ओगी, दिन कैसा रहा?"),
        ("ROACH", "कल फिर खेलेंगे? बोलो!"),
        ("OGGY", "हा हा! ज़रूर दोस्तों!"),
    ],
}

# Per-speaker edge-tts voices: (voice, rate, pitch). Madhur is the male
# Hindi voice, Swara the female; pitch/rate swings make each character
# distinct (squeaky cockroaches, deep bully, young Ben, strict teacher).
DIALOGUE_VOICES = {
    "OGGY": ("hi-IN-MadhurNeural", "+18%", "+8Hz"),
    "ROACH": ("hi-IN-SwaraNeural", "+35%", "+60Hz"),
    "MOM": ("hi-IN-SwaraNeural", "+10%", "+5Hz"),
    "BEN": ("hi-IN-MadhurNeural", "+25%", "+25Hz"),
    "TEACHER": ("hi-IN-SwaraNeural", "-5%", "-5Hz"),
    "BULLY": ("hi-IN-MadhurNeural", "-5%", "-20Hz"),
}


# --- Oggy dialogue story catalogue (daily rotation) ----------------------
# Four original Hindi dialogue stories, same 15 beat ids/locations/
# params/partners and speaker pattern as oggy-cheese above, so the
# renderer, SFX placement and voices work unchanged. TOPIC selects a
# story in oggy mode; empty TOPIC rotates by day-of-year % 4.
OGGY_SHADOW_DIALOGUE = {
    "hook": [("OGGY", "अरे! मेरी परछाई हिल रही!"),
             ("ROACH", "छाया हमारी दोस्त है!"),
             ("OGGY", "रुको! तुम छिपे कहाँ हो?")],
    "exception": [("ROACH", "एक दो तीन! छाया पकड़ो!"),
                  ("OGGY", "मैं दौड़ूँ, छाया दौड़े!")],
    "wardrobe": [("OGGY", "अलमारी में कौन छिपा है?"),
                 ("ROACH", "टॉर्च जलाओ! हम चमकेंगे!"),
                 ("OGGY", "मेरी टेप कहाँ गई?")],
    "fridge": [("MOM", "ओगी, फ्रिज पर छाया किसकी?"),
               ("OGGY", "मम्मी, कॉकरोच छाया बना रहे!"),
               ("ROACH", "बड़ा भूत! ही ही ही!")],
    "no_blink": [("OGGY", "चुपके चुपके, एक दो तीन..."),
                 ("ROACH", "टेप सामने है, संभलकर!"),
                 ("OGGY", "ऊँह! मैं चिपक गया!")],
    "teachers_desk": [("TEACHER", "दीवार पर छाया किसने बनाई?"),
                      ("ROACH", "खरगोश! तितली! देखो देखो!"),
                      ("OGGY", "टीचर, ये कॉकरोच की कला!")],
    "loophole": [("OGGY", "तरकीब सूझी! टॉर्च इधर घुमाओ!"),
                 ("ROACH", "छाया छोटी हो गई!"),
                 ("OGGY", "गिनो, एक दो तीन!")],
    "basketball": [("OGGY", "छाया उछली! पकड़ो पकड़ो!"),
                   ("ROACH", "बॉल अंदर! छाया जीती!"),
                   ("OGGY", "नंबर नौ! शाबाश दोस्तों!")],
    "cinema_montage": [("ROACH", "सिनेमा में बड़ी छाया हमारी!"),
                       ("OGGY", "पर्दे पर तुम ही तुम!"),
                       ("BULLY", "लाइन में शोर किसने मचाया?")],
    "bully_passenger": [("BULLY", "रास्ता बंद है! हटो!"),
                        ("ROACH", "भूत की छाया आ गई!"),
                        ("OGGY", "डरो मत! ये खेल है!")],
    "sneeze_chain": [("OGGY", "आछी! छाया भी काँप गई!"),
                     ("ROACH", "आछी पॉप! छाया नाची!"),
                     ("OGGY", "मैं गेंद बन गया!")],
    "rooftop_edge": [("OGGY", "रुको दोस्तों! किनारे मत जाओ!"),
                     ("BEN", "ओगी, हाथ पकड़ो संभलकर!"),
                     ("ROACH", "चाँदनी में छाया सुंदर!")],
    "ben_plan": [("BEN", "टॉर्च बंद करो, डर भागेगा!"),
                 ("OGGY", "एक दो तीन, आँखें खोलो!"),
                 ("ROACH", "डर गया! हम हँसेंगे!")],
    "home_kitchen": [("OGGY", "पॉप! हम रसोई में आए!"),
                     ("BEN", "वाह! छाया दोस्त बन गई!"),
                     ("ROACH", "टेप से तारा बनाएँगे!")],
    "ending_loop": [("MOM", "ओगी, दिन कैसा रहा?"),
                    ("ROACH", "कल फिर छाया खेलेंगे?"),
                    ("OGGY", "हा हा! ज़रूर दोस्तों!")],
}

OGGY_BIRTHDAY_DIALOGUE = {
    "hook": [("OGGY", "अरे! मेरा केक कहाँ गया?"),
             ("ROACH", "सरप्राइज़ है! आँखें बंद करो!"),
             ("OGGY", "रुको कॉकरोच! बताओ बताओ!")],
    "exception": [("ROACH", "एक दो तीन! गुब्बारे फुलाओ!"),
                  ("OGGY", "आज किसका जन्मदिन है?")],
    "wardrobe": [("OGGY", "अलमारी में रंगीन क्या है?"),
                 ("ROACH", "टोपी पहनो! हम नाच रहे!"),
                 ("OGGY", "मेरी टोपी वापस करो!")],
    "fridge": [("MOM", "ओगी, फ्रिज किसने सजाया?"),
               ("OGGY", "मम्मी, केक पर कॉकरोच हैं!"),
               ("ROACH", "मोमबत्ती जलाओ! गाना गाएँगे!")],
    "no_blink": [("OGGY", "चुपके चुपके, एक दो तीन..."),
                 ("ROACH", "गुब्बारा सामने है, संभलकर!"),
                 ("OGGY", "ऊँह! गुब्बारा फूट गया!")],
    "teachers_desk": [("TEACHER", "क्लास में गाना किसने गाया?"),
                      ("ROACH", "जन्मदिन मुबारक! टिन टिन!"),
                      ("OGGY", "टीचर, कॉकरोच पार्टी कर रहे!")],
    "loophole": [("OGGY", "तरकीब सूझी! केक की खुशबू!"),
                 ("ROACH", "केक कहाँ है? बताओ बताओ!"),
                 ("OGGY", "गिनो, एक दो तीन!")],
    "basketball": [("OGGY", "गुब्बारा उछला! पकड़ो पकड़ो!"),
                   ("ROACH", "बॉल अंदर! पार्टी जीती!"),
                   ("OGGY", "नंबर नौ! शाबाश दोस्तों!")],
    "cinema_montage": [("ROACH", "सिनेमा में पार्टी हम करेंगे!"),
                       ("OGGY", "टिकट भी नहीं लिया तुमने!"),
                       ("BULLY", "लाइन में धक्का किसने दिया?")],
    "bully_passenger": [("BULLY", "रास्ता बंद है! हटो!"),
                        ("ROACH", "केक खिलाओ! दोस्त बन जाओ!"),
                        ("OGGY", "आओ! सब साथ खाएँगे!")],
    "sneeze_chain": [("OGGY", "आछी! मोमबत्ती बुझ गई!"),
                     ("ROACH", "आछी पॉप! फिर जलाओ!"),
                     ("OGGY", "मैं गेंद बन गया!")],
    "rooftop_edge": [("OGGY", "रुको दोस्तों! किनारे मत जाओ!"),
                     ("BEN", "ओगी, हाथ पकड़ो संभलकर!"),
                     ("ROACH", "छत पर पार्टी सुंदर!")],
    "ben_plan": [("BEN", "आँखें बंद करो, इच्छा सोचो!"),
                 ("OGGY", "एक दो तीन, फूँक मारो!"),
                 ("ROACH", "इच्छा पूरी! कूद लगाओ!")],
    "home_kitchen": [("OGGY", "पॉप! हम रसोई में आए!"),
                     ("BEN", "वाह! सरप्राइज़ केक मिला!"),
                     ("ROACH", "बाँटकर खाएँगे! वाह वाह!")],
    "ending_loop": [("MOM", "ओगी, दिन कैसा रहा?"),
                    ("ROACH", "कल फिर पार्टी करेंगे?"),
                    ("OGGY", "हा हा! ज़रूर दोस्तों!")],
}

OGGY_RAIN_DIALOGUE = {
    "hook": [("OGGY", "अरे! बारिश आ गई!"),
             ("ROACH", "कागज़ की नाव चलाएँगे!"),
             ("OGGY", "रुको! मेरा छाता कहाँ?")],
    "exception": [("ROACH", "एक दो तीन! बूँदें गिनो!"),
                  ("OGGY", "मैं भीग गया पूरा!")],
    "wardrobe": [("OGGY", "अलमारी में छाता कहाँ है?"),
                 ("ROACH", "हम छाते पर नाच रहे!"),
                 ("OGGY", "मेरा छाता वापस करो!")],
    "fridge": [("MOM", "ओगी, फ्रिज किसने खोला?"),
               ("OGGY", "मम्मी, पकोड़े की खुशबू आई!"),
               ("ROACH", "गरम पकोड़े! वाह वाह!")],
    "no_blink": [("OGGY", "चुपके चुपके, एक दो तीन..."),
                 ("ROACH", "कीचड़ सामने है, संभलकर!"),
                 ("OGGY", "ऊँह! मैं फिसल गया!")],
    "teachers_desk": [("TEACHER", "क्लास में पानी किसने गिराया?"),
                      ("ROACH", "नाव तैरी! छप छप!"),
                      ("OGGY", "टीचर, कॉकरोच नाव चला रहे!")],
    "loophole": [("OGGY", "तरकीब सूझी! बड़ा पत्ता लाओ!"),
                 ("ROACH", "पत्ता छाता बन गया!"),
                 ("OGGY", "गिनो, एक दो तीन!")],
    "basketball": [("OGGY", "नाव उछली! पकड़ो पकड़ो!"),
                   ("ROACH", "बॉल अंदर! बारिश जीती!"),
                   ("OGGY", "नंबर नौ! शाबाश दोस्तों!")],
    "cinema_montage": [("ROACH", "सिनेमा में छाता हम खोलेंगे!"),
                       ("OGGY", "पीछे वालों को दिखेगा नहीं!"),
                       ("BULLY", "लाइन में धक्का किसने दिया?")],
    "bully_passenger": [("BULLY", "रास्ता बंद है! हटो!"),
                        ("ROACH", "कीचड़ में फिसल जाओगे!"),
                        ("OGGY", "छाता लो! साथ चलो!")],
    "sneeze_chain": [("OGGY", "आछी! बारिश में छींक आई!"),
                     ("ROACH", "आछी पॉप! बूँदें उड़ीं!"),
                     ("OGGY", "मैं गेंद बन गया!")],
    "rooftop_edge": [("OGGY", "रुको दोस्तों! किनारे मत जाओ!"),
                     ("BEN", "ओगी, हाथ पकड़ो संभलकर!"),
                     ("ROACH", "इंद्रधनुष देखो! कितना सुंदर!")],
    "ben_plan": [("BEN", "आँखें बंद करो, धूप सोचो!"),
                 ("OGGY", "एक दो तीन, छाता खोलो!"),
                 ("ROACH", "धूप आई! कूद लगाओ!")],
    "home_kitchen": [("OGGY", "पॉप! हम रसोई में आए!"),
                     ("BEN", "वाह! गरम पकोड़े मिले!"),
                     ("ROACH", "बाँटकर खाएँगे! वाह वाह!")],
    "ending_loop": [("MOM", "ओगी, दिन कैसा रहा?"),
                    ("ROACH", "कल फिर नाव चलाएँगे?"),
                    ("OGGY", "हा हा! ज़रूर दोस्तों!")],
}

OGGY_HASHTAGS = ["#oggy", "#hindi", "#cartoon", "#kidsshorts", "#shorts"]


def _oggy_catalogue_story(title, description, dialogue, beat_texts=None):
    """Story dict from a dialogue script on the shared beat templates.

    Beat text defaults to the joined dialogue lines, so oggy_sounds
    timing (word-count weights) and oggy_cartoon narration follow the
    selected story; oggy-cheese keeps its original narration texts.
    """
    base_beats = STORIES[DEFAULT_TOPIC]["beats"]
    assert set(dialogue) == {b["id"] for b in base_beats}
    if beat_texts is None:
        beat_texts = [
            " ".join(line for _speaker, line in dialogue[b["id"]])
            for b in base_beats
        ]
    assert len(beat_texts) == len(base_beats)
    return {
        "title": title,
        "description": description,
        "hashtags": list(OGGY_HASHTAGS),
        "dialogue": dialogue,
        "beats": [
            {**base, "text": text}
            for base, text in zip(base_beats, beat_texts)
        ],
    }


OGGY_STORIES = {
    "oggy-cheese": _oggy_catalogue_story(
        OGGY_STORY["title"], OGGY_STORY["description"],
        OGGY_DIALOGUE, beat_texts=OGGY_BEAT_TEXTS,
    ),
    "oggy-shadow": _oggy_catalogue_story(
        "🐱 ओगी की छाया! 🪳 टॉर्च, टेप और कॉकरोच का खेल! 👻",
        "दोस्तों, ओगी की परछाई हिलने लगी! तीन शरारती कॉकरोच टॉर्च "
        "और टेप से छाया का खेल खेल रहे हैं! डर भागा, दोस्ती जीती! "
        "आओ देखें, आज क्या मज़ेदार हुआ!",
        OGGY_SHADOW_DIALOGUE,
    ),
    "oggy-birthday": _oggy_catalogue_story(
        "🐱 ओगी का सरप्राइज़ जन्मदिन! 🪳 केक, गुब्बारे और पार्टी! 🎂",
        "दोस्तों, ओगी का केक गायब! तीन शरारती कॉकरोच ने सरप्राइज़ "
        "जन्मदिन पार्टी छिपाई है! गुब्बारे, मोमबत्ती और बाँटकर खाया "
        "केक! आओ देखें, आज क्या मज़ेदार हुआ!",
        OGGY_BIRTHDAY_DIALOGUE,
    ),
    "oggy-rain": _oggy_catalogue_story(
        "🐱 ओगी और बारिश! 🪳 कागज़ की नाव और गरम पकोड़े! 🌧️",
        "दोस्तों, बारिश आ गई! ओगी का छाता गायब, कॉकरोच कागज़ की "
        "नाव चला रहे हैं और रसोई में गरम पकोड़े बन रहे हैं! आओ "
        "देखें, आज क्या मज़ेदार हुआ!",
        OGGY_RAIN_DIALOGUE,
    ),
}
# Rotation order for the daily pick (deterministic day-of-year % 4).
OGGY_STORY_IDS = list(OGGY_STORIES)


def select_oggy_story(topic):
    """Pick the Oggy story for a raw TOPIC value.

    Returns (story, selection): explicit story id, or empty/unknown
    TOPIC -> deterministic daily rotation (day-of-year % 4), with a
    warning for unknown ids.
    """
    topic = (topic or "").strip().lower()
    if topic in OGGY_STORIES:
        return OGGY_STORIES[topic], {
            "requestedTopic": topic,
            "selectedTopic": topic,
            "storyId": topic,
            "mode": "explicit",
        }
    day = datetime.date.today().timetuple().tm_yday
    selected = OGGY_STORY_IDS[day % len(OGGY_STORY_IDS)]
    if topic:
        print(
            f"WARNING: unknown Oggy TOPIC={topic!r}; falling back to "
            f"daily rotation pick {selected!r}. Oggy stories: "
            f"{', '.join(OGGY_STORY_IDS)}.",
            file=sys.stderr,
        )
        mode = "unknown-fallback"
    else:
        print(
            f"TOPIC empty: Oggy daily rotation day {day} % "
            f"{len(OGGY_STORY_IDS)} -> {selected!r}."
        )
        mode = "rotation"
    return OGGY_STORIES[selected], {
        "requestedTopic": topic,
        "selectedTopic": selected,
        "storyId": selected,
        "mode": mode,
        "dayOfYear": day,
    }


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


async def _stream_beat(text, path, rate=RATE, pitch=PITCH, voice=VOICE):
    """Stream one beat from edge-tts, writing audio and collecting the
    WordBoundary events. Returns [{text, start, end}] in beat-local seconds.
    """
    import edge_tts

    communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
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


async def _save_beat(text, path, rate=RATE, pitch=PITCH, voice=VOICE):
    import edge_tts

    communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    await communicate.save(str(path))



def apply_tempo(path, boundaries):
    """Speed up a real-TTS beat file by the style tempo, scale timings."""
    tempo = effective_tempo()
    tmp = path.with_suffix(".tempo.mp3")
    run(["ffmpeg", "-y", "-i", path, "-filter:a", f"atempo={tempo}",
         "-c:a", "libmp3lame", "-b:a", "128k", tmp])
    tmp.replace(path)
    if boundaries:
        for b in boundaries:
            b["start"] /= tempo
            b["end"] /= tempo
    return boundaries

def synthesize_beat(text, path, rate=RATE, pitch=PITCH, voice=VOICE,
                    min_seconds=MIN_BEAT_SECONDS):
    """Synthesize one beat, never hard-failing.

    Returns (local_word_timings_or_None, used_real_tts). Word timings are
    None when no WordBoundary events were available, in which case the
    caller distributes the words across the beat duration.
    """
    try:
        boundaries = asyncio.run(
            asyncio.wait_for(
                _stream_beat(text, path, rate, pitch, voice), timeout=60
            )
        )
        if not path.exists() or path.stat().st_size == 0:
            raise RuntimeError("edge-tts stream produced an empty file")
        print(f"TTS ok (stream, {len(boundaries)} word boundaries)")
        return (apply_tempo(path, boundaries) or None), True
    except Exception as exc:  # noqa: BLE001 - fallback must never hard-fail
        print(
            f"WARNING: edge-tts stream failed ({exc!r}); trying save().",
            file=sys.stderr,
        )

    try:
        asyncio.run(asyncio.wait_for(
            _save_beat(text, path, rate, pitch, voice), timeout=60
        ))
        if not path.exists() or path.stat().st_size == 0:
            raise RuntimeError("edge-tts save produced an empty file")
        print("TTS ok (save fallback, no word boundaries)")
        apply_tempo(path, None)
        return None, True
    except Exception as exc:  # noqa: BLE001 - fallback must never hard-fail
        words = len(text.split())
        estimated = max(min_seconds, words / FALLBACK_WORDS_PER_SECOND)
        print(
            f"WARNING: edge-tts save failed ({exc!r}); "
            f"falling back to {estimated:.2f}s of silence.",
            file=sys.stderr,
        )
        make_silence(path, estimated)
        return None, False


def distribute_words(text, duration):
    """Fallback word timings: split the beat duration across its words,
    weighted by grapheme-cluster count so longer words get more time.
    Splitting is whitespace-only and orphan combining marks (matras)
    are merged back, so a caption token is always a whole word."""
    words = split_caption_words(text)
    weights = [grapheme_length(w) + 2 for w in words]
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
    # A boundary token starting with a matra/combining mark would
    # caption as a broken fragment; merge it into the previous word.
    local_timings = repair_word_timings(local_timings)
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


def measure_integrated_lufs(path):
    """Integrated loudness via ffmpeg loudnorm analysis; None if silent."""
    result = subprocess.run(
        [
            "ffmpeg", "-i", str(path),
            "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
            "-f", "null", "-",
        ],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    )
    match = re.search(r'"input_i"\s*:\s*"(-?[0-9.]+)"', result.stderr)
    return float(match.group(1)) if match else None


def normalize_voiceover(src, dst):
    """Polish narration, then gain-stage to about -16 LUFS.

    Chain: gentle compression for even level, +2 dB presence shelf at
    6 kHz for clarity, and a tiny 40 ms room echo for warmth. The chain
    runs first (trimmed/padded back to the exact source duration so
    timing/alignment is unchanged), loudness is measured on the
    processed audio, then a measured static gain + limiter is applied.
    """
    duration = probe_duration(src)
    processed = TMP / "voiceover_processed.mp3"
    chain = (
        "acompressor=threshold=-18dB:ratio=3:attack=5:release=120:makeup=2,"
        "highshelf=f=6000:g=2,"
        "aecho=0.8:0.7:40:0.15,"
        f"apad,atrim=0:{duration:.3f},asetpts=PTS-STARTPTS"
    )
    run(
        [
            "ffmpeg", "-y", "-i", src,
            "-af", chain,
            "-c:a", "libmp3lame", "-b:a", "128k",
            "-ar", "44100", "-ac", "2",
            processed,
        ]
    )
    lufs = measure_integrated_lufs(processed)
    if lufs is None or lufs < -60:  # silent fallback: nothing to normalize
        gain_db = 0.0
        print(f"Voiceover loudness {lufs} LUFS; skipping gain.")
    else:
        gain_db = max(-12.0, min(12.0, -16.0 - lufs))
        print(f"Voiceover loudness {lufs:.1f} LUFS; applying {gain_db:+.1f} dB.")
    run(
        [
            "ffmpeg", "-y", "-i", processed,
            "-af", f"volume={gain_db:.2f}dB,alimiter=limit=0.89",
            "-c:a", "libmp3lame", "-b:a", "128k",
            "-ar", "44100", "-ac", "2",
            dst,
        ]
    )


def generate_voiceover(beats):
    """Create per-beat TTS (or silent fallback) and the combined voiceover.

    Returns (beats_with_timestamps, words, total_duration_seconds).
    """
    beat_files = []
    local_timings = []
    for i, beat in enumerate(beats):
        path = TMP / f"beat_{i:02d}_{beat['id']}.mp3"
        print(f"Beat {beat['id']}: {beat['text']}")
        rate, pitch = delivery_for(beat)
        timings, _used_tts = synthesize_beat(
            beat["text"], path, rate, pitch, voice=narration_voice()
        )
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

    raw_voiceover = TMP / "voiceover_raw.mp3"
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
            raw_voiceover,
        ]
    )
    normalize_voiceover(raw_voiceover, PUBLIC / "voiceover.mp3")
    return timed_beats, words, total


def generate_dialogue_voiceover(beats, dialogue=None):
    """oggy_dialogue: Hindi character dialogue, NO narrator.

    Each beat's lines (the selected story's dialogue script) are
    synthesized per speaker with
    that character's edge-tts voice/rate/pitch, tempo-shifted by
    TEMPO_DIALOGUE via apply_tempo inside synthesize_beat (word
    boundaries scaled with it). Beat timing = sum of its line
    durations + LINE_GAP_SECONDS between lines; captions are the
    dialogue words with per-line timings. Fallback chain per line is
    the same as narration (stream boundaries -> save -> silent
    estimate at FALLBACK_WORDS_PER_SECOND, min 0.9s per line).
    Returns (timed_beats, words, total).
    """
    print("oggy_dialogue: Hindi dialogue dub, no narrator.")
    dialogue = dialogue or OGGY_DIALOGUE
    segments = []  # (file, gap_after_seconds)
    timed_beats = []
    words = []
    cursor = 0.0
    for beat in beats:
        lines = dialogue.get(beat["id"]) or [("OGGY", beat["text"])]
        beat_start = cursor
        for line_i, (speaker, line) in enumerate(lines):
            voice, rate, pitch = DIALOGUE_VOICES.get(
                speaker, DIALOGUE_VOICES["OGGY"]
            )
            path = TMP / f"dlg_{beat['id']}_{line_i:02d}_{speaker.lower()}.mp3"
            print(f"Beat {beat['id']} {speaker}: {line}")
            timings, _used_tts = synthesize_beat(
                line, path, rate, pitch, voice=voice, min_seconds=0.9
            )
            duration = probe_duration(path)
            if not timings:
                timings = distribute_words(line, duration)
            words.extend(
                normalize_words(timings, cursor, cursor + duration)
            )
            cursor += duration
            last_line = line_i == len(lines) - 1
            gap = GAP_SECONDS if last_line else LINE_GAP_SECONDS
            segments.append((path, gap))
            if not last_line:
                cursor += LINE_GAP_SECONDS
        timed_beats.append(
            {
                **beat,
                "text": " ".join(line for _speaker, line in lines),
                "dialogue": [
                    {"speaker": speaker, "text": line}
                    for speaker, line in lines
                ],
                "start": round(beat_start, 3),
                "end": round(cursor, 3),
            }
        )
        cursor += GAP_SECONDS

    words.sort(key=lambda w: w["start"])
    total = timed_beats[-1]["end"] + TAIL_SECONDS

    silence_cache = {}

    def silence_file(seconds):
        if seconds not in silence_cache:
            path = TMP / f"silence_{int(seconds * 1000)}.mp3"
            make_silence(path, seconds)
            silence_cache[seconds] = path
        return silence_cache[seconds]

    concat_list = TMP / "concat.txt"
    concat_lines = []
    for i, (path, gap) in enumerate(segments):
        concat_lines.append(f"file '{path.resolve()}'")
        if i < len(segments) - 1:
            concat_lines.append(f"file '{silence_file(gap).resolve()}'")
    concat_lines.append(f"file '{silence_file(TAIL_SECONDS).resolve()}'")
    concat_list.write_text("\n".join(concat_lines) + "\n", encoding="utf-8")

    raw_voiceover = TMP / "voiceover_raw.mp3"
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
            raw_voiceover,
        ]
    )
    normalize_voiceover(raw_voiceover, PUBLIC / "voiceover.mp3")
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



def synth_cartoon_sounds():
    """Oggy-style cartoon animal/comedy sounds, all lavfi-synthesized.

    Returns {name: path}: meow (pitch-glide sine with vibrato), bark
    (double भौं-भौं noise+formant bursts), boing/sproing (spring pitch
    bends), slide whistles up/down, and a slip whistle.
    """
    sounds = {
        # Cat meow: ~700->1100->600 Hz glide (phase-modulated sine +
        # harmonic), smooth swell envelope, 0.45s.
        "meow": (
            "(sin(2*PI*(800*t+25*sin(2*PI*2.2*t)))"
            "+0.3*sin(2*PI*(1600*t+50*sin(2*PI*2.2*t))))"
            "*pow(sin(PI*t/0.45),1.5)*0.9",
            0.45,
        ),
        # Dog bark: two short bursts (भौं-भौं), 380 Hz formant + harmonic
        # + breath noise, fast decay per burst.
        "bark": (
            "(0.65*sin(2*PI*380*t)+0.35*sin(2*PI*760*t)"
            "+0.45*(random(0)-0.5))"
            "*exp(-26*mod(t,0.23))*lt(t,0.46)",
            0.46,
        ),
        # Boing: spring pitch bend 150->600->200 Hz, damped wobble.
        "boing": (
            "sin(2*PI*(320*t+18*sin(2*PI*5.5*t)*exp(-5*t)))*exp(-4*t)",
            0.5,
        ),
        # Sproing: faster, higher spring for wardrobe surprise.
        "sproing": (
            "sin(2*PI*(500*t+30*sin(2*PI*9*t)*exp(-7*t)))*exp(-6*t)",
            0.4,
        ),
        # Slide whistle up 600->1800 Hz / down 1800->600 Hz.
        "slide_up": (
            "sin(2*PI*(600*t+1200*t*t))*pow(sin(PI*t/0.5),1.2)*0.8",
            0.5,
        ),
        "slide_down": (
            "sin(2*PI*(1800*t-1200*t*t))*pow(sin(PI*t/0.5),1.2)*0.8",
            0.5,
        ),
        # Cartoon slip whistle: dip-and-recover pitch wobble.
        "slip": (
            "sin(2*PI*(1000*t+15*sin(2*PI*3*t)))"
            "*pow(sin(PI*t/0.45),1.2)*0.8",
            0.45,
        ),
    }
    paths = {}
    for name, (expression, duration) in sounds.items():
        path = TMP / f"{name}.mp3"
        synth_sfx(path, expression, duration)
        paths[name] = path
    return paths


# Cartoon sound placement: beat id -> [(sound, fraction_of_beat, volume)].
# Fractions approximate where the animal/sound word lands in narration.
CARTOON_EVENTS = {
    "exception": [("bark", 0.85, 0.56)],
    "wardrobe": [("sproing", 0.55, 0.45), ("meow", 0.68, 0.60)],
    "fridge": [("slip", 0.5, 0.41), ("meow", 0.62, 0.60)],
    "teachers_desk": [("meow", 0.72, 0.52)],
    "basketball": [("bark", 0.78, 0.52)],
    "cinema_montage": [("bark", 0.78, 0.56)],
    "sneeze_chain": [("slide_up", 0.3, 0.45), ("meow", 0.62, 0.60)],
    "rooftop_edge": [("slide_down", 0.1, 0.45)],
    "home_kitchen": [("bark", 0.68, 0.56), ("meow", 0.8, 0.60)],
    "ending_loop": [("meow", 0.55, 0.60)],
}


def synth_oggy_sounds():
    """oggy_cartoon vocalizations + reaction SFX, lavfi-synthesized.

    Laugh/cry/sigh/grunt are expressive nonverbal vocalizations; honk,
    horn and impact are classic cartoon reaction cues. All synthesized
    from sine/noise expressions -- no samples, no model weights.
    Returns {name: path}. Only called in oggy_cartoon mode.
    """
    sounds = {
        # Laugh: 4-5 descending pitch pulses (ha-ha-ha) with AM envelope.
        "laugh": (
            "(sin(2*PI*(560*t-90*t*t))"
            "+0.35*sin(2*PI*(1120*t-180*t*t)))"
            "*pow(max(sin(2*PI*5*t),0),2.5)*exp(-1.4*t)*0.95",
            0.95,
        ),
        # Cry: descending wah 760->450 Hz with vibrato.
        "cry": (
            "sin(2*PI*(760*t-180*t*t)+0.6*sin(2*PI*7*t))"
            "*pow(sin(PI*t/0.85),1.3)*0.85",
            0.85,
        ),
        # Grunt: low 120 Hz pain burst + breath noise, fast decay.
        "grunt": (
            "(sin(2*PI*120*t)+0.5*sin(2*PI*240*t)"
            "+0.35*(random(0)-0.5))*exp(-14*t)",
            0.28,
        ),
        # Clown honk: dual-tone 370+466 Hz with harmonics, double honk.
        "honk": (
            "(0.55*sin(2*PI*370*t)+0.25*sin(2*PI*1110*t)"
            "+0.45*sin(2*PI*466*t)+0.2*sin(2*PI*1398*t))"
            "*pow(sin(PI*t/0.38),0.7)"
            "*(0.35+0.65*lt(mod(t,0.19),0.13))*0.8",
            0.38,
        ),
        # Horn: 233 Hz saw-ish harmonic stack, swell envelope.
        "horn": (
            "(sin(2*PI*233*t)+0.5*sin(2*PI*466*t)"
            "+0.33*sin(2*PI*699*t)+0.25*sin(2*PI*932*t))"
            "*pow(sin(PI*t/0.5),0.8)*0.75",
            0.5,
        ),
        # Comedic impact: low thump + noise crash.
        "impact": (
            "sin(2*PI*(90*t-40*t*t))*exp(-10*t)"
            "+0.7*(random(0)-0.5)*exp(-18*t)",
            0.45,
        ),
    }
    paths = {}
    for name, (expression, duration) in sounds.items():
        path = TMP / f"oggy_{name}.mp3"
        synth_sfx(path, expression, duration)
        paths[name] = path
    # Sigh: pink-noise swell through a lowpass (breathy, not harsh).
    sigh = TMP / "oggy_sigh.mp3"
    run(
        [
            "ffmpeg", "-y", "-f", "lavfi",
            "-i", "anoisesrc=color=pink:duration=0.7:sample_rate=44100",
            "-af",
            "lowpass=f=900,afade=t=in:st=0:d=0.25,"
            "afade=t=out:st=0.35:d=0.35,volume=1.8",
            "-c:a", "libmp3lame", "-b:a", "128k",
            "-ar", "44100", "-ac", "2",
            sigh,
        ]
    )
    paths["sigh"] = sigh
    return paths


# oggy_cartoon extra placement: beat id -> [(sound, fraction, volume)].
# Vocalizations land just after the funny/scary line in each beat.
OGGY_EVENTS = {
    "wardrobe": [("impact", 0.55, 0.6), ("grunt", 0.62, 0.65)],
    "fridge": [("impact", 0.5, 0.55), ("grunt", 0.58, 0.6)],
    "no_blink": [("sigh", 0.82, 0.6)],
    "teachers_desk": [("laugh", 0.8, 0.6)],
    "basketball": [("horn", 0.48, 0.55), ("laugh", 0.84, 0.55)],
    "cinema_montage": [("honk", 0.62, 0.5), ("laugh", 0.86, 0.55)],
    "bully_passenger": [("honk", 0.66, 0.5)],
    "sneeze_chain": [("laugh", 0.8, 0.6)],
    "rooftop_edge": [("cry", 0.5, 0.55)],
    "home_kitchen": [("laugh", 0.86, 0.55)],
    "ending_loop": [("laugh", 0.8, 0.55)],
}


# --- oggy_sounds: sounds-only dialogue track (no narration/TTS) ----------
# Like the reference Oggy AI opening: music + laughter + cartoon
# gibberish/meow/honk/boing, no spoken words. voiceover.mp3 becomes the
# cartoon vocalizations track; sfx.mp3 carries louder music + reaction
# SFX. Beat timing is fixed/musical (~70s total), captions are empty.

def synth_vocal_sounds():
    """Extra dialogue vocalizations for oggy_sounds, lavfi-synthesized.

    babble: rapid formant-glide syllables ("blah-blah" gibberish);
    giggle: high fast cockroach giggle pulses; cheer: rising "yay"
    glide; sneeze: noise+sine burst. Returns {name: path}.
    """
    sounds = {
        # Gibberish babble: ~7 syllables/sec, pitch wobbles per syllable,
        # formant-ish harmonic stack, AM pulse envelope per syllable.
        "babble": (
            "(sin(2*PI*(430*t+28*sin(2*PI*3.5*t)))"
            "+0.45*sin(2*PI*(860*t+56*sin(2*PI*3.5*t)))"
            "+0.2*sin(2*PI*(1290*t+84*sin(2*PI*3.5*t))))"
            "*pow(max(sin(2*PI*7*t),0),1.6)"
            "*pow(sin(PI*t/1.15),0.8)*0.95",
            1.15,
        ),
        # Higher, squeakier babble variant (cockroach chatter).
        "babble_high": (
            "(sin(2*PI*(720*t+40*sin(2*PI*5*t)))"
            "+0.4*sin(2*PI*(1440*t+80*sin(2*PI*5*t))))"
            "*pow(max(sin(2*PI*9*t),0),1.6)"
            "*pow(sin(PI*t/0.85),0.8)*0.85",
            0.85,
        ),
        # Cockroach giggle: high fast descending pulses.
        "giggle": (
            "(sin(2*PI*(980*t-160*t*t))"
            "+0.35*sin(2*PI*(1960*t-320*t*t)))"
            "*pow(max(sin(2*PI*11*t),0),2.2)*exp(-1.8*t)*0.9",
            0.8,
        ),
        # Cheer "yay": rising glide 600->1150 Hz with vibrato + harmonic.
        "cheer": (
            "(sin(2*PI*(600*t+390*t*t)+0.5*sin(2*PI*8*t))"
            "+0.35*sin(2*PI*(1200*t+780*t*t)+0.5*sin(2*PI*8*t)))"
            "*pow(sin(PI*t/0.7),1.1)*0.95",
            0.7,
        ),
        # Sneeze burst: pitched chirp + breath noise, sharp attack.
        "sneeze": (
            "(sin(2*PI*(900*t-500*t*t))+0.8*(random(0)-0.5))"
            "*pow(sin(PI*t/0.32),1.5)*0.95",
            0.32,
        ),
    }
    paths = {}
    for name, (expression, duration) in sounds.items():
        path = TMP / f"vocal_{name}.mp3"
        synth_sfx(path, expression, duration)
        paths[name] = path
    return paths


# Vocal placement per beat: [(sound, fraction_of_beat, volume)]. Denser
# than oggy_cartoon narration mode since this IS the dialogue: babble
# opens most beats, laugh/giggle on funny beats, cry/sigh/grunt on
# scared/sad/impact beats, cheer on wins. Sounds come from
# synth_vocal_sounds + synth_oggy_sounds + synth_cartoon_sounds.
SOUNDS_VOCAL_EVENTS = {
    "hook": [("babble", 0.04, 0.9), ("meow", 0.5, 0.85),
             ("giggle", 0.72, 0.8)],
    "exception": [("babble_high", 0.04, 0.8), ("giggle", 0.45, 0.8),
                  ("laugh", 0.7, 0.85)],
    "wardrobe": [("babble", 0.04, 0.8), ("grunt", 0.52, 0.9),
                 ("meow", 0.64, 0.85), ("giggle", 0.82, 0.75)],
    "fridge": [("babble_high", 0.04, 0.8), ("grunt", 0.55, 0.9),
               ("meow", 0.68, 0.85), ("laugh", 0.84, 0.8)],
    "no_blink": [("babble", 0.04, 0.7), ("sigh", 0.55, 0.8),
                 ("grunt", 0.8, 0.75)],
    "teachers_desk": [("babble_high", 0.04, 0.8), ("giggle", 0.5, 0.85),
                      ("laugh", 0.72, 0.9)],
    "loophole": [("babble", 0.04, 0.85), ("cheer", 0.62, 0.85),
                 ("giggle", 0.82, 0.75)],
    "basketball": [("babble", 0.04, 0.85), ("cheer", 0.5, 0.95),
                   ("laugh", 0.78, 0.85)],
    "cinema_montage": [("babble_high", 0.04, 0.8), ("giggle", 0.45, 0.85),
                       ("laugh", 0.75, 0.9)],
    "bully_passenger": [("babble", 0.04, 0.8), ("cry", 0.5, 0.8),
                        ("giggle", 0.8, 0.8)],
    "sneeze_chain": [("sneeze", 0.18, 0.9), ("sneeze", 0.42, 0.9),
                     ("meow", 0.62, 0.85), ("laugh", 0.8, 0.9)],
    "rooftop_edge": [("babble", 0.04, 0.75), ("cry", 0.45, 0.85),
                     ("sigh", 0.78, 0.75)],
    "ben_plan": [("babble", 0.04, 0.75), ("babble_high", 0.5, 0.7),
                 ("cheer", 0.82, 0.8)],
    "home_kitchen": [("babble", 0.04, 0.85), ("cheer", 0.55, 0.9),
                     ("laugh", 0.78, 0.9)],
    "ending_loop": [("babble_high", 0.04, 0.8), ("meow", 0.45, 0.85),
                    ("laugh", 0.68, 0.9), ("cheer", 0.86, 0.85)],
}


def generate_sounds_voiceover(beats):
    """oggy_sounds dialogue track: NO TTS, cartoon vocalizations only.

    Beat durations are proportional to the story's beat word counts
    scaled so beats + gaps + tail total SOUNDS_TOTAL_SECONDS (~70s,
    like the 1:09 reference). Returns (timed_beats, [], total) with
    empty words so there are no captions; counter fields are retained.
    """
    print("oggy_sounds: no narration/TTS; cartoon dialogue sounds only.")
    weights = [max(6, len(b["text"].split())) for b in beats]
    available = (
        SOUNDS_TOTAL_SECONDS - TAIL_SECONDS - GAP_SECONDS * (len(beats) - 1)
    )
    durations = [available * w / sum(weights) for w in weights]

    timed_beats = []
    cursor = 0.0
    for beat, duration in zip(beats, durations):
        start = cursor
        end = start + duration
        timed_beats.append(
            {**beat, "start": round(start, 3), "end": round(end, 3)}
        )
        cursor = end + GAP_SECONDS
    total = timed_beats[-1]["end"] + TAIL_SECONDS

    sounds = synth_vocal_sounds()
    sounds.update(synth_oggy_sounds())
    sounds.update(synth_cartoon_sounds())

    events = []
    for beat in timed_beats:
        duration = beat["end"] - beat["start"]
        for name, fraction, volume in SOUNDS_VOCAL_EVENTS.get(beat["id"], []):
            events.append(
                (sounds[name], beat["start"] + fraction * duration, volume)
            )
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
        "alimiter=limit=0.92[out]"
    )
    filter_script = TMP / "vocal_filter.txt"
    filter_script.write_text("\n".join(filter_lines) + "\n", encoding="utf-8")

    cmd = ["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"]
    for path, _at, _volume in events:
        cmd += ["-i", path]
    cmd += [
        "-filter_complex_script", filter_script,
        "-map", "[out]",
        "-t", f"{total:.3f}",
        "-c:a", "libmp3lame", "-b:a", "128k",
        "-ar", "44100", "-ac", "2",
        PUBLIC / "voiceover.mp3",
    ]
    run(cmd)
    return timed_beats, [], total


# --- Background music -------------------------------------------------------
# Upbeat playful loop baked into sfx.mp3 under the narration:
# C-G-Am-F, 2s per chord (8s loop), 120 bpm. Catchy lead melody kids can
# hum, pluck arpeggio on eighth notes, sparkle bells an octave up,
# hand-claps on beats 2/4, soft bass roots, kick on beats, hat ticks.
# (chord arp frequencies root/3rd/5th/octave, bass root frequency)
MUSIC_CHORDS = [
    ((523.25, 659.25, 783.99, 1046.50), 130.81),   # C
    ((493.88, 587.33, 783.99, 987.77), 98.00),     # G
    ((440.00, 523.25, 659.25, 880.00), 110.00),    # Am
    ((349.23, 440.00, 523.25, 698.46), 87.31),     # F
]
MUSIC_LOOP_SECONDS = 8.0
MUSIC_VOLUME = 0.34  # bus gain in final mix (~-20 LUFS under -16 LUFS voice)
# oggy_sounds: music is the main track (no narration), so it sits much
# more prominent, still under the vocalization peaks on voiceover.mp3.
MUSIC_VOLUME_SOUNDS = 0.58
# oggy_dialogue: music prominent like a cartoon dub track, but the
# spoken Hindi lines stay clearly on top.
MUSIC_VOLUME_DIALOGUE = 0.45


def generate_music_loop(path):
    """Synthesize one 8s music loop from lavfi note inputs."""
    # (lavfi source, delay_seconds, volume, pre_filter_or_None)
    notes = []
    arp_pattern = [0, 1, 2, 3, 2, 1, 2, 3]
    for chord_i, (arp_freqs, bass_freq) in enumerate(MUSIC_CHORDS):
        chord_start = chord_i * 2.0
        for step, tone in enumerate(arp_pattern):  # eighth notes, 0.25s
            f = arp_freqs[tone]
            notes.append((
                f"aevalsrc=exprs='(sin(2*PI*{f}*t)"
                f"+0.4*sin(2*PI*{2 * f}*t))*exp(-10*t)':s=44100:d=0.28",
                chord_start + step * 0.25, 0.31, None,
            ))
        for beat_i in (0, 2):  # bass root on beats 1 and 3 of the bar
            notes.append((
                f"aevalsrc=exprs='(0.9*sin(2*PI*{bass_freq}*t)"
                f"+0.25*sin(2*PI*{3 * bass_freq}*t))"
                f"*(1-exp(-20*t))*exp(-1.6*t)':s=44100:d=0.95",
                chord_start + beat_i * 0.5, 0.28, None,
            ))
    for beat_i in range(16):  # kick on every beat (120 bpm)
        notes.append((
            "aevalsrc=exprs='sin(2*PI*(60*t+0.6*(1-exp(-50*t))))"
            "*exp(-20*t)':s=44100:d=0.16",
            beat_i * 0.5, 0.36, None,
        ))
        notes.append((  # hat tick on the offbeat eighth
            "anoisesrc=color=white:duration=0.05:sample_rate=44100",
            beat_i * 0.5 + 0.25, 0.05, "highpass=f=8000",
        ))

    # Catchy lead melody (quarter notes): C E G E | A G E D | E G A G |
    # E D C C -- simple enough for kids to hum along. Sine + harmonic
    # with a gentle vibrato (phase modulation) and soft attack/decay.
    melody = [523.25, 659.25, 783.99, 659.25,
              880.00, 783.99, 659.25, 587.33,
              659.25, 783.99, 880.00, 783.99,
              659.25, 587.33, 523.25, 523.25]
    for step, f in enumerate(melody):
        notes.append((
            f"aevalsrc=exprs='(sin(2*PI*{f}*t+0.35*sin(2*PI*6*t))"
            f"+0.35*sin(2*PI*{2 * f}*t+0.35*sin(2*PI*6*t)))"
            f"*(1-exp(-30*t))*exp(-3.2*t)':s=44100:d=0.48",
            step * 0.5, 0.33, None,
        ))
    # Sparkle bells: chord tones two octaves up, on the off-eighths.
    for chord_i, (arp_freqs, _bass) in enumerate(MUSIC_CHORDS):
        for step, tone in enumerate(arp_pattern):
            f = arp_freqs[tone] * 2
            notes.append((
                f"aevalsrc=exprs='sin(2*PI*{f}*t)*exp(-14*t)'"
                ":s=44100:d=0.22",
                chord_i * 2.0 + step * 0.25 + 0.125, 0.06, None,
            ))
    # Hand-claps on beats 2 and 4 of every bar: band-passed noise burst.
    for bar in range(4):
        for beat_i in (1, 3):
            notes.append((
                "anoisesrc=color=white:duration=0.14:sample_rate=44100",
                bar * 2.0 + beat_i * 0.5, 0.20,
                "bandpass=f=1800:width_type=o:width=1.0,"
                "afade=t=out:st=0.03:d=0.11",
            ))

    filter_lines = []
    labels = []
    for i, (source, delay, volume, pre_filter) in enumerate(notes):
        delay_ms = int(round(delay * 1000))
        chain = f"adelay={delay_ms}|{delay_ms},volume={volume}"
        if pre_filter:
            chain = pre_filter + "," + chain
        filter_lines.append(f"[{i}:a]{chain}[n{i}];")
        labels.append(f"[n{i}]")
    filter_lines.append(
        "".join(labels)
        + f"amix=inputs={len(labels)}:duration=longest:normalize=0,"
        f"atrim=0:{MUSIC_LOOP_SECONDS:.3f},asetpts=PTS-STARTPTS,"
        "alimiter=limit=0.9[out]"
    )
    filter_script = TMP / "music_filter.txt"
    filter_script.write_text("\n".join(filter_lines) + "\n", encoding="utf-8")

    cmd = ["ffmpeg", "-y"]
    for source, _delay, _volume, _pre in notes:
        cmd += ["-f", "lavfi", "-i", source]
    cmd += [
        "-filter_complex_script", filter_script,
        "-map", "[out]",
        "-t", f"{MUSIC_LOOP_SECONDS:.3f}",
        "-c:a", "libmp3lame", "-b:a", "128k",
        "-ar", "44100", "-ac", "2",
        path,
    ]
    run(cmd)


def music_volume():
    if NARRATION_STYLE == "oggy_sounds":
        return MUSIC_VOLUME_SOUNDS
    if NARRATION_STYLE == "oggy_dialogue":
        return MUSIC_VOLUME_DIALOGUE
    return MUSIC_VOLUME


# oggy_dialogue between-lines reactions: cockroach giggles, cheers and
# meows layered over the dialogue (laugh/grunt/honk/boing/slide/impact
# already come from OGGY_EVENTS + CARTOON_EVENTS in this mode).
DIALOGUE_EVENTS = {
    "hook": [("giggle", 0.38, 0.5), ("meow", 0.9, 0.5)],
    "exception": [("giggle", 0.55, 0.5)],
    "wardrobe": [("giggle", 0.68, 0.5)],
    "fridge": [("giggle", 0.82, 0.5)],
    "no_blink": [("giggle", 0.62, 0.45)],
    "teachers_desk": [("giggle", 0.62, 0.5)],
    "loophole": [("cheer", 0.88, 0.5)],
    "basketball": [("cheer", 0.62, 0.55), ("giggle", 0.9, 0.45)],
    "cinema_montage": [("giggle", 0.4, 0.5)],
    "bully_passenger": [("giggle", 0.88, 0.5)],
    "sneeze_chain": [("giggle", 0.62, 0.5)],
    "rooftop_edge": [("cheer", 0.9, 0.45)],
    "ben_plan": [("cheer", 0.9, 0.5)],
    "home_kitchen": [("cheer", 0.62, 0.55), ("meow", 0.9, 0.5)],
    "ending_loop": [("giggle", 0.62, 0.5), ("cheer", 0.92, 0.5)],
}


def music_duck_filter(beats):
    """Volume-automation suffix ducking the music bus under speech.

    In narration/dialogue modes the music drops to 55% during each
    beat's speech interval [start, end] and restores in the gaps,
    with 0.15s ramps so there are no clicks. oggy_sounds keeps its
    loud music unducked (no speech to protect). Returns an ffmpeg
    filter suffix (",volume='...':eval=frame") or "".
    """
    if NARRATION_STYLE == "oggy_sounds" or not beats:
        return ""
    ramp = 0.1
    terms = []
    for beat in beats:
        start = beat["start"]
        end = beat["end"]
        terms.append(
            f"clip(min((t-{start - ramp:.3f})/{ramp}"
            f"\\,({end + ramp:.3f}-t)/{ramp})\\,0\\,1)"
        )
    combined = terms[0]
    for term in terms[1:]:
        combined = f"max({combined}\\,{term})"
    expression = f"1-0.52*{combined}"
    return f",volume='{expression}':eval=frame"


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
    cartoon = synth_cartoon_sounds()
    if NARRATION_STYLE in ("oggy_cartoon", "oggy_sounds", "oggy_dialogue"):
        cartoon.update(synth_oggy_sounds())
    if NARRATION_STYLE == "oggy_dialogue":
        # giggle/cheer/babble for between-the-lines reactions.
        cartoon.update(synth_vocal_sounds())
    music_loop = TMP / "music_loop.mp3"
    generate_music_loop(music_loop)

    # Timeline of (file, start_seconds, volume) events.
    events = []
    last_counter = None
    teleport_count = 0
    for beat in beats:
        duration = beat["end"] - beat["start"]
        teleport_moment = None
        if beat["teleportAt"] is not None:
            teleport_moment = beat["start"] + beat["teleportAt"] * duration
            events.append((pop, teleport_moment, 0.9))
            # Boing on alternating teleports, layered under the pop.
            if teleport_count % 2 == 1:
                events.append((cartoon["boing"], teleport_moment, 0.45))
            teleport_count += 1
        for sound, fraction, volume in CARTOON_EVENTS.get(beat["id"], []):
            events.append(
                (cartoon[sound], beat["start"] + fraction * duration, volume)
            )
        if NARRATION_STYLE in ("oggy_cartoon", "oggy_sounds",
                               "oggy_dialogue"):
            for sound, fraction, volume in OGGY_EVENTS.get(beat["id"], []):
                events.append(
                    (cartoon[sound],
                     beat["start"] + fraction * duration, volume)
                )
        if NARRATION_STYLE == "oggy_dialogue":
            for sound, fraction, volume in DIALOGUE_EVENTS.get(
                beat["id"], []
            ):
                events.append(
                    (cartoon[sound],
                     beat["start"] + fraction * duration, volume)
                )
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

    # Beat-synced polish: a soft tick on every music beat (120bpm grid,
    # same grid the camera bounce uses) and a gentle whoosh into each
    # new beat, so cuts land on the music instead of floating.
    tick_at = 0.25
    while tick_at < total - 0.1:
        events.append((ding, tick_at, 0.07))
        tick_at += 0.5
    for beat in beats[1:]:
        events.append((whoosh, max(0.0, beat["start"] - 0.04), 0.22))

    # Final ending sting: one last ding in the tail after the final pop.
    events.append((ding, max(0.0, total - 0.4), 0.7))

    events = [
        (path, min(max(at, 0.0), max(0.0, total - 0.05)), volume)
        for path, at, volume in events
    ]

    # oggy_sounds: reaction SFX a touch louder (no narration to protect).
    sfx_gain = 1.15 if NARRATION_STYLE == "oggy_sounds" else 1.0
    filter_lines = [f"[0:a]atrim=0:{total:.3f},asetpts=PTS-STARTPTS[base];"]
    labels = ["[base]"]
    for i, (_path, at, volume) in enumerate(events, start=1):
        delay_ms = int(round(at * 1000))
        filter_lines.append(
            f"[{i}:a]adelay={delay_ms}|{delay_ms},"
            f"volume={volume * sfx_gain:.3f}[e{i}];"
        )
        labels.append(f"[e{i}]")
    # Background music: looped input is last; fade in/out, bus gain so
    # narration/vocalizations and cartoon SFX stay on top.
    music_index = len(events) + 1
    fade_out_start = max(0.0, total - 1.5)
    filter_lines.append(
        f"[{music_index}:a]atrim=0:{total:.3f},asetpts=PTS-STARTPTS,"
        f"afade=t=in:st=0:d=0.5,afade=t=out:st={fade_out_start:.3f}:d=1.5,"
        f"volume={music_volume()}{music_duck_filter(beats)}[music];"
    )
    labels.append("[music]")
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
    cmd += ["-stream_loop", "-1", "-i", music_loop]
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



def mix_narration_wav(total):
    """Layer voiceover + music/SFX into one public/narration_mix.wav.

    44.1 kHz stereo PCM16, limiter on the sum, trimmed to the scene
    total. The mp3 outputs the workflow uses are untouched.
    """
    run(
        [
            "ffmpeg", "-y",
            "-i", PUBLIC / "voiceover.mp3",
            "-i", PUBLIC / "sfx.mp3",
            "-filter_complex",
            "[0:a][1:a]amix=inputs=2:duration=first:normalize=0,"
            f"alimiter=limit=0.89,atrim=0:{total:.3f},"
            "asetpts=PTS-STARTPTS[out]",
            "-map", "[out]",
            "-c:a", "pcm_s16le", "-ar", "44100", "-ac", "2",
            PUBLIC / "narration_mix.wav",
        ]
    )


AI_DISCLOSURE = (
    "AI-generated cartoon video | AI से बना कार्टून वीडियो"
)


def main():
    raw_topic = os.environ.get("TOPIC", "")
    topic, hook_short = parse_topic_variant(
        raw_topic, os.environ.get("SCRIPT_VARIANT", "")
    )
    idea = None
    selection = None
    variant_info = None
    if VIDEO_STYLE == "oggy_cartoon":
        if hook_short:
            print(
                "WARNING: hook_short variant is roblox-mode only; "
                "Oggy story unchanged.",
                file=sys.stderr,
            )
            hook_short = False
        # TOPIC selects an Oggy dialogue story; empty TOPIC rotates
        # daily through OGGY_STORIES (unknown ids warn + rotation).
        story, selection = select_oggy_story(topic)
        description = story["description"]
        hashtags = story["hashtags"]
    elif NARRATION_STYLE in SHORT_STYLES:
        story, idea, selection = select_short_story(topic)
        description = story["description"] + "\n" + AI_DISCLOSURE
        hashtags = list(story["hashtags"]) + ["#RobloxInThisTown"]
    else:
        story, idea, selection = select_roblox_story(topic)
        if hook_short:
            language = (
                "english" if NARRATION_STYLE == "english_kids" else "hindi"
            )
            story, variant_info = make_hook_short_story(
                story, idea, selection["selectedTopic"], language
            )
            selection = {
                **selection,
                "requestedTopic": raw_topic,
                "scriptVariant": variant_info["scriptVariant"],
            }
            print(
                f"Hook-short variant: {variant_info['wordCount']} words, "
                f"~{variant_info['estimatedSeconds']}s, beats "
                f"{variant_info['beatIds']}"
            )
        description = story["description"] + "\n" + AI_DISCLOSURE
        hashtags = list(story["hashtags"])
        if "#RobloxInThisTown" not in hashtags:
            hashtags.append("#RobloxInThisTown")

    PUBLIC.mkdir(parents=True, exist_ok=True)
    if TMP.exists():
        shutil.rmtree(TMP)
    TMP.mkdir(parents=True)

    try:
        if NARRATION_STYLE == "oggy_sounds":
            beats, words, total = generate_sounds_voiceover(story["beats"])
        elif NARRATION_STYLE == "oggy_dialogue":
            beats, words, total = generate_dialogue_voiceover(
                story["beats"], story.get("dialogue")
            )
        else:
            beats, words, total = generate_voiceover(story["beats"])
        generate_sfx(beats, total)
        mix_narration_wav(total)
    finally:
        shutil.rmtree(TMP, ignore_errors=True)

    scene = {
        "fps": FPS,
        "durationInFrames": int(round(total * FPS)),
        "durationSeconds": round(total, 3),
        "title": story["title"],
        "description": description,
        "hashtags": hashtags,
        "topic": selection["selectedTopic"] if selection else topic,
        "requestedTopic": raw_topic,
        "topicSelection": selection,
        "storyId": selection["selectedTopic"] if selection else topic,
        "narrationStyle": NARRATION_STYLE,
        "videoStyle": VIDEO_STYLE,
        "counterLabel": story.get("counterLabel", "टेलीपोर्ट"),
        "beats": beats,
        "words": words,
    }
    if variant_info is not None:
        scene["scriptVariant"] = variant_info
    if idea is not None:
        scene["storyIdea"] = idea
        scene["scriptStructure"] = {
            "hook": idea["hook"],
            "escalation": idea["escalation"],
            "twist": idea["twist"],
            "payoff": idea["payoff"],
        }
    scene_path = PUBLIC / "scene.json"
    scene_path.write_text(json.dumps(scene, indent=2) + "\n", encoding="utf-8")

    metadata = {
        "title": story["title"],
        "description": description,
        "hashtags": hashtags,
    }
    if selection is not None:
        metadata["topicSelection"] = selection
        metadata["storyId"] = selection["selectedTopic"]
    if variant_info is not None:
        metadata["scriptVariant"] = variant_info
    if idea is not None:
        metadata["storyIdea"] = idea
        metadata["scriptStructure"] = {
            "hook": idea["hook"],
            "escalation": idea["escalation"],
            "twist": idea["twist"],
            "payoff": idea["payoff"],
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
    print(f"  wrote {PUBLIC / 'narration_mix.wav'}")
    print(f"  narration style: {NARRATION_STYLE}")
    print(f"  video style: {VIDEO_STYLE}")
    if selection:
        print(f"  topic selection: {selection}")
    print(f"  wrote {scene_path}")
    print(f"  wrote {metadata_path}")


if __name__ == "__main__":
    main()
