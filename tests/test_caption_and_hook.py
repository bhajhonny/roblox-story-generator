"""Tests for grapheme-safe Hindi captions + hook-short variant.

Run: python3 -m unittest discover -s tests -v
No render, no TTS, no network.
"""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from caption_text import (  # noqa: E402
    grapheme_clusters,
    grapheme_length,
    repair_word_timings,
    split_caption_words,
    starts_with_combining_mark,
)
from hook_script import (  # noqa: E402
    MAX_WORDS,
    MIN_WORDS,
    make_hook_short_story,
    parse_topic_variant,
)


class GraphemeTests(unittest.TestCase):
    def test_matra_word_clusters(self):
        # शहर = श + ह + र (no matra lost, 3 clusters)
        self.assertEqual(grapheme_clusters("शहर"), ["श", "ह", "र"])
        # टेलीपोर्ट: 9 code points, 4 clusters -- sizing by len() was wrong
        self.assertEqual(len("टेलीपोर्ट"), 9)
        self.assertEqual(grapheme_length("टेलीपोर्ट"), 4)

    def test_conjunct_and_nukta_stay_together(self):
        self.assertEqual(grapheme_clusters("क्ष"), ["क्ष"])
        self.assertEqual(grapheme_clusters("धड़ाम"), ["ध", "ड़ा", "म"])
        self.assertEqual(grapheme_clusters("पॉप"), ["पॉ", "प"])

    def test_split_never_orphans_matra(self):
        # A stray space before a matra must not create a broken token.
        words = split_caption_words("इस शहर में पलक झपकाओ")
        self.assertEqual(words, ["इस", "शहर", "में", "पलक", "झपकाओ"])
        broken = split_caption_words("टेली पोर्ट शहर")
        self.assertFalse(any(starts_with_combining_mark(w) for w in broken))
        orphan = split_caption_words("शहर े में")
        self.assertFalse(any(starts_with_combining_mark(w) for w in orphan))

    def test_repair_word_timings_merges_orphan(self):
        timings = [
            {"text": "टेली", "start": 0.0, "end": 0.3},
            {"text": "पोर्ट", "start": 0.3, "end": 0.6},
            {"text": "शहर", "start": 0.6, "end": 0.9},
            {"text": "े", "start": 0.9, "end": 1.0},
        ]
        repaired = repair_word_timings(timings)
        self.assertEqual([t["text"] for t in repaired],
                         ["टेली", "पोर्ट", "शहर" + "े"])
        self.assertEqual(repaired[-1]["end"], 1.0)


def fake_story():
    ids = [
        "hook", "exception", "wardrobe", "fridge", "no_blink",
        "teachers_desk", "loophole", "basketball", "cinema_montage",
        "bully_passenger", "sneeze_chain", "rooftop_edge", "ben_plan",
        "home_kitchen", "ending_loop",
    ]
    return {
        "title": "इस शहर में पलक झपकाओ",
        "description": "desc",
        "hashtags": ["#hindi"],
        "beats": [
            {
                "id": beat_id,
                "text": " ".join(["शहर"] * 16) + "!",
                "location": "street",
            }
            for beat_id in ids
        ],
    }


class HookShortTests(unittest.TestCase):
    def test_parse_topic_variant(self):
        self.assertEqual(parse_topic_variant("blink-teleport-short"),
                         ("blink-teleport", True))
        self.assertEqual(parse_topic_variant("blink-teleport"),
                         ("blink-teleport", False))
        self.assertEqual(parse_topic_variant("", "hook_short"), ("", True))
        self.assertEqual(parse_topic_variant("rain-laugh", "full"),
                         ("rain-laugh", False))

    def test_short_story_shape(self):
        story = fake_story()
        short, info = make_hook_short_story(
            story, {"hook": "पलक झपकाओ... पॉप!"}, "blink-teleport"
        )
        # Dilemma first, and it is the hook-card title.
        self.assertIn("टेलीपोर्ट", short["beats"][0]["text"])
        self.assertEqual(short["title"], info["hookDilemma"])
        self.assertEqual(short["beats"][0]["id"], "hook")
        self.assertEqual(short["beats"][-1]["id"], "ending_loop")
        self.assertEqual(len(short["beats"]), 8)
        # ~31-60s window by word count.
        self.assertGreaterEqual(info["wordCount"], MIN_WORDS)
        self.assertLessEqual(info["wordCount"], MAX_WORDS)
        self.assertGreaterEqual(info["estimatedSeconds"], 31)
        self.assertLessEqual(info["estimatedSeconds"], 60)
        # No caption token orphans a matra after trimming.
        for beat in short["beats"]:
            for word in split_caption_words(beat["text"]):
                self.assertFalse(starts_with_combining_mark(word))
        # Template story is not mutated.
        self.assertEqual(len(story["beats"]), 15)
        self.assertTrue(story["beats"][1]["text"].startswith("शहर शहर"))


class RendererStaticTests(unittest.TestCase):
    """Guard the two renderer fixes against regression (no render)."""

    @classmethod
    def setUpClass(cls):
        cls.tsx = (ROOT / "src" / "RobloxStory.tsx").read_text(
            encoding="utf-8"
        )

    def test_no_letter_spacing_breaks_shaping(self):
        for line in self.tsx.splitlines():
            if "letterSpacing:" in line and "shapingSafe" not in line:
                self.assertIn("letterSpacing: 0", line, line)

    def test_caption_uses_grapheme_helpers(self):
        self.assertIn("cleanCaptionWord(word.text)", self.tsx)
        self.assertIn("captionFontSize(wordText)", self.tsx)
        self.assertIn("shapingSafeTextStyle(wordText)", self.tsx)
        self.assertIn("paintOrder: 'stroke fill'", self.tsx)

    def test_arm_pivot_inside_torso(self):
        # Torso half-width is 0.5; pivot must be at its surface, with a
        # shoulder cap, not floating at the old |x|=0.7.
        self.assertIn("const shoulderX = sideSign * 0.52;", self.tsx)
        self.assertIn("sphereGeometry args={[0.27, 12, 10]}", self.tsx)
        self.assertNotIn("side === 'L' ? -0.7 : 0.7", self.tsx)


if __name__ == "__main__":
    unittest.main()
