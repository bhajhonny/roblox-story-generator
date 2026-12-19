import os
import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from short_stories import SHORT_STORIES, validate_short_stories


class ShortStoriesTest(unittest.TestCase):
    def test_formula(self):
        self.assertTrue(validate_short_stories())
        self.assertEqual(len(SHORT_STORIES), 6)

    def test_select_both_languages(self):
        root = Path(__file__).parent.parent
        for style, topic in (("hindi_short", "short-excluded"),
                             ("english_short", "short-cheater")):
            code = (
                "import sys; sys.path.insert(0,'scripts');"
                "import generate_scene as g;"
                f"s,i,sel=g.select_short_story('{topic}');"
                "assert len(s['beats'])==7, s;"
                "assert sel['format']=='short31';"
                "print(s['title'])"
            )
            env = {**os.environ, "NARRATION_STYLE": style,
                   "VIDEO_STYLE": "roblox"}
            out = subprocess.run([sys.executable, "-c", code], cwd=root,
                                 env=env, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, out.stderr)


if __name__ == "__main__":
    unittest.main()
