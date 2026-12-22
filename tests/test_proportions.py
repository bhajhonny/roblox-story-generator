import pathlib, re, unittest
SRC = (pathlib.Path(__file__).parent.parent / "src/RobloxStory.tsx").read_text()
class ProportionsTest(unittest.TestCase):
    def test_long_legs(self):
        self.assertIn("hipX, 0.86, 0", SRC)
    def test_no_dwarf_squash(self):
        self.assertNotIn("scale * 1.07", SRC)
        self.assertNotIn("scale * 0.94", SRC)
    def test_head_ratio(self):
        self.assertIn("scale={[1.06, 1.0, 1.0]}", SRC)
if __name__ == "__main__":
    unittest.main()
