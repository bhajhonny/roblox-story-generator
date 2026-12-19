"""Hook-first short script variant (original code, concept-level only).

The full In This Town scripts run ~100s. This variant keeps the same
story, beat templates, locations and renderer, but restructures the
telling for a ~31-60s cut:

  * the first beat opens on the dilemma itself (a question the viewer
    wants answered), short enough to land inside the first ~2s hook
    card, which shows the same dilemma text;
  * only the escalation beats that change the situation survive --
    setup/repeat beats are dropped;
  * every kept line is trimmed at a word boundary (never inside a
    Devanagari grapheme cluster) to a per-beat word cap, so the total
    word count lands in the 31-60s narration window.

Enable with TOPIC=<topic>-short (e.g. blink-teleport-short) or
SCRIPT_VARIANT=hook_short. Default (no flag) is the full script,
unchanged. Oggy mode ignores the variant.
"""

from caption_text import split_caption_words

VARIANT_NAME = "hook_short"
TOPIC_SUFFIX = "-short"
TARGET_SECONDS = (31, 60)
# Hindi/English kids narration at the pipeline tempo measures roughly
# 0.47s per word (215 words ~= 100s), so 70-120 words ~= 33-56s.
SECONDS_PER_WORD = 0.47
MIN_WORDS = 70
MAX_WORDS = 120
MAX_WORDS_PER_BEAT = 14

# Beat ids kept for the short cut, in story order: dilemma hook, two
# escalations, the classroom peak, the loophole, the big public payoff,
# home, loop ending. Setup/repeat beats (exception, no_blink,
# bully_passenger, sneeze_chain, rooftop_edge, ben_plan) are dropped.
SHORT_BEAT_IDS = (
    "hook",
    "wardrobe",
    "fridge",
    "teachers_desk",
    "loophole",
    "cinema_montage",
    "home_kitchen",
    "ending_loop",
)

# Original one-line dilemmas per full-script topic: the question the
# first two seconds pose. English mode falls back to the idea hook.
HOOK_DILEMMAS = {
    "blink-teleport": "पलक झपकाऊँ तो टेलीपोर्ट! पर घर कैसे लौटूँ?",
    "rain-laugh": "मैं हँसूँ तो बारिश! पर हँसी रोकूँ कैसे?",
    "flower-steps": "मेरे कदमों से फूल खिलते हैं! पर स्कूल कैसे जाऊँ?",
    "nose-lie": "झूठ बोलूँ तो नाक लंबी! पर सच बोलूँ कैसे?",
    "sneeze-dance": "मैं छींकूँ तो सब नाचते हैं! पर छींक रोकूँ कैसे?",
}


def parse_topic_variant(topic, env_variant=""):
    """Return (base_topic, is_hook_short) for a raw TOPIC value.

    Accepts the -short topic suffix or SCRIPT_VARIANT=hook_short.
    """
    topic = (topic or "").strip().lower()
    env_variant = (env_variant or "").strip().lower()
    if topic.endswith(TOPIC_SUFFIX) and len(topic) > len(TOPIC_SUFFIX):
        return topic[: -len(TOPIC_SUFFIX)], True
    return topic, env_variant == VARIANT_NAME


def _trim_to_words(text, max_words):
    """Trim at a word boundary; grapheme clusters are never cut."""
    words = split_caption_words(text)
    if len(words) <= max_words:
        return text.strip(), len(words)
    trimmed = " ".join(words[:max_words]).rstrip(",;:") + "!"
    return trimmed, max_words


def make_hook_short_story(story, idea, topic_id, language="hindi"):
    """Return a shortened copy of a full-script story dict.

    The input story (a module-level template) is never mutated: beats
    are copied before their text is replaced. Returns (story, info)
    where info records the variant, word count and estimated seconds
    for scene.json/metadata.json.
    """
    dilemma = None
    if language != "english":
        dilemma = HOOK_DILEMMAS.get(topic_id)
    if not dilemma:
        dilemma = (idea or {}).get("hook") or story["title"]

    by_id = {beat["id"]: beat for beat in story["beats"]}
    kept = [by_id[beat_id] for beat_id in SHORT_BEAT_IDS if beat_id in by_id]
    if len(kept) < 4:  # unknown template: keep the first beats instead
        kept = story["beats"][:8]

    beats = []
    total_words = 0
    for index, base in enumerate(kept):
        beat = dict(base)
        if index == 0:
            # Dilemma first: spoken immediately and shown on the hook
            # card, so the question lands inside the first ~2s.
            text, count = _trim_to_words(
                f"{dilemma} मैं हस!" if language != "english"
                else f"{dilemma} I'm Huss!",
                MAX_WORDS_PER_BEAT,
            )
        else:
            text, count = _trim_to_words(base["text"], MAX_WORDS_PER_BEAT)
        beat["text"] = text
        beats.append(beat)
        total_words += count

    # If trimming still leaves the cut long, shave the middle beats
    # (never the dilemma hook or the loop ending) word by word.
    while total_words > MAX_WORDS and len(beats) > 2:
        middle = max(
            range(1, len(beats) - 1),
            key=lambda i: len(split_caption_words(beats[i]["text"])),
        )
        words = split_caption_words(beats[middle]["text"])
        if len(words) <= 6:
            break
        beats[middle]["text"] = " ".join(words[:-1]).rstrip(",;:") + "!"
        total_words -= 1

    short_story = dict(story)
    short_story["beats"] = beats
    # The renderer shows the title on the first-2s hook card, so the
    # dilemma becomes the title for the short cut.
    short_story["title"] = dilemma
    info = {
        "scriptVariant": VARIANT_NAME,
        "hookDilemma": dilemma,
        "beatIds": [beat["id"] for beat in beats],
        "wordCount": total_words,
        "estimatedSeconds": round(total_words * SECONDS_PER_WORD, 1),
        "targetSeconds": list(TARGET_SECONDS),
    }
    return short_story, info
