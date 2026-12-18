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

Narration style (NARRATION_STYLE environment variable):
    hindi_kids    (default) cheerful Hindi kids narration, unchanged.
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
    oggy_cartoon  Hindi slapstick story: blue cat hero ओगी vs three
                  mischievous cockroaches (fridge-cheese chase, banana
                  slip, honk/laugh/grunt moments), same 15-beat
                  structure/locations so the renderer works unchanged.
                  Defaults NARRATION_STYLE to oggy_dialogue (Hindi
                  character dialogue, no narrator) unless it is
                  explicitly set.
Unknown values fall back to roblox with a warning.

Outputs:
    public/voiceover.mp3
    public/sfx.mp3
    public/narration_mix.wav  (voiceover + music/SFX in one WAV)
    public/scene.json
    public/metadata.json
"""

import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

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
    "hindi_kids", "oggy_cartoon", "oggy_sounds", "oggy_dialogue",
)


def _resolve_narration_style():
    # oggy_cartoon video defaults to oggy_dialogue (Hindi character
    # dialogue, no narrator) unless the style was explicitly set.
    default = "oggy_dialogue" if VIDEO_STYLE == "oggy_cartoon" else "hindi_kids"
    value = os.environ.get("NARRATION_STYLE", default).strip().lower()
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
    if NARRATION_STYLE != "oggy_cartoon":
        return RATE, PITCH
    if beat_dict["id"] in OGGY_DELIVERY:
        return OGGY_DELIVERY[beat_dict["id"]]
    return OGGY_DELIVERY_BY_EXPRESSION.get(
        beat_dict.get("hussExpression", "normal"), ("+32%", "+24Hz")
    )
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
        timings, _used_tts = synthesize_beat(beat["text"], path, rate, pitch)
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


def generate_dialogue_voiceover(beats):
    """oggy_dialogue: Hindi character dialogue, NO narrator.

    Each beat's lines (OGGY_DIALOGUE) are synthesized per speaker with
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
    segments = []  # (file, gap_after_seconds)
    timed_beats = []
    words = []
    cursor = 0.0
    for beat in beats:
        lines = OGGY_DIALOGUE.get(beat["id"]) or [("OGGY", beat["text"])]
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
        f"volume={music_volume()}[music];"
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


def main():
    topic = os.environ.get("TOPIC", "")
    if VIDEO_STYLE == "oggy_cartoon":
        story = OGGY_STORY
    else:
        story = STORIES.get(topic, STORIES[DEFAULT_TOPIC])

    PUBLIC.mkdir(parents=True, exist_ok=True)
    if TMP.exists():
        shutil.rmtree(TMP)
    TMP.mkdir(parents=True)

    try:
        if NARRATION_STYLE == "oggy_sounds":
            beats, words, total = generate_sounds_voiceover(story["beats"])
        elif NARRATION_STYLE == "oggy_dialogue":
            beats, words, total = generate_dialogue_voiceover(
                story["beats"]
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
        "description": story["description"],
        "hashtags": story["hashtags"],
        "topic": topic,
        "narrationStyle": NARRATION_STYLE,
        "videoStyle": VIDEO_STYLE,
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
    print(f"  wrote {PUBLIC / 'narration_mix.wav'}")
    print(f"  narration style: {NARRATION_STYLE}")
    print(f"  video style: {VIDEO_STYLE}")
    print(f"  wrote {scene_path}")
    print(f"  wrote {metadata_path}")


if __name__ == "__main__":
    main()
