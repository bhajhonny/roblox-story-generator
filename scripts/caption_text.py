"""Grapheme-safe caption word handling for Hindi (Devanagari) text.

Matras, virama conjuncts, nukta and ZWJ sequences are combining marks.
If a caption token ever starts with one (a TTS word-boundary split, a
code-point slice, a stray space), the renderer shapes it on a dotted
circle or drops it -- the "matra gayab" bug. These helpers guarantee
caption tokens are whole words: splitting happens on whitespace only,
orphan combining-mark tokens are merged back onto the previous word,
and length weighting counts grapheme clusters, not code points.
"""

import unicodedata

VIRAMA = "\u094d"  # DEVANAGARI SIGN VIRAMA
ZWJ = "\u200d"
ZWNJ = "\u200c"
_JOINERS = {VIRAMA, ZWJ, ZWNJ}


def _is_combining(ch):
    return unicodedata.combining(ch) != 0 or unicodedata.category(ch) in (
        "Mn", "Mc", "Me",
    )


def grapheme_clusters(text):
    """Split text into grapheme clusters (base + its combining marks,
    virama-linked consonants and ZWJ sequences kept together)."""
    text = unicodedata.normalize("NFC", text)
    clusters = []
    join_next = False
    for ch in text:
        if clusters and (join_next or _is_combining(ch) or ch in _JOINERS):
            clusters[-1] += ch
        else:
            clusters.append(ch)
        join_next = ch in (VIRAMA, ZWJ)
    return clusters


def grapheme_length(text):
    return len(grapheme_clusters(text))


def starts_with_combining_mark(token):
    token = unicodedata.normalize("NFC", token)
    return bool(token) and (_is_combining(token[0]) or token[0] in _JOINERS)


def split_caption_words(text):
    """Whitespace-only word split that can never orphan a matra.

    A token beginning with a combining mark (or following a token that
    ends in a virama/ZWJ) is merged into the previous word, so every
    returned token is shapeable on its own.
    """
    words = []
    for token in unicodedata.normalize("NFC", text).split():
        if words and (
            starts_with_combining_mark(token)
            or words[-1].endswith((VIRAMA, ZWJ))
        ):
            words[-1] += token
        else:
            words.append(token)
    return words


def repair_word_timings(timings):
    """Merge TTS word-boundary tokens that orphan a combining mark.

    edge-tts boundaries are normally whole words, but if one ever splits
    inside a grapheme cluster the tail token starts with a matra; merge
    it into the previous timing (keeping the earliest start and the
    latest end) instead of captioning a broken fragment.
    """
    repaired = []
    for timing in timings:
        text = unicodedata.normalize("NFC", timing["text"]).strip()
        if not text:
            continue
        if repaired and (
            starts_with_combining_mark(text)
            or repaired[-1]["text"].endswith((VIRAMA, ZWJ))
        ):
            repaired[-1]["text"] += text
            repaired[-1]["end"] = max(repaired[-1]["end"], timing["end"])
        else:
            repaired.append({**timing, "text": text})
    return repaired
