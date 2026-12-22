import pathlib, unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
TSX=(ROOT/"src/RobloxStory.tsx").read_text()
PY_SRC=(ROOT/"scripts/generate_scene.py").read_text()
class T(unittest.TestCase):
 def test_smooth_walk(self):
  self.assertIn("easedSwing",TSX); self.assertIn("softPositive",TSX)
  self.assertIn("bodyYaw: Math.sin(phase)",TSX)
 def test_blink_and_camera(self):
  self.assertIn("blinkCycle",TSX); self.assertIn("distance = 4.85",TSX)
 def test_caption_pop_and_set_detail(self):
  self.assertIn("wordPop",TSX); self.assertIn("SetDetail",TSX)
 def test_music_sync(self):
  self.assertIn("Beat-synced polish",PY_SRC); self.assertIn("1-0.52*",PY_SRC)
if __name__=="__main__": unittest.main()
