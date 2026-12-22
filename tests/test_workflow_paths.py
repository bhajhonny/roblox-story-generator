"""Guard against workflow/path drift.

The live render workflow is copied by hand from
docs/WORKFLOW_render-roblox-video.yml (the automation token cannot write
.github/workflows/*). A wrong copy once pointed at requirements.txt /
main.py / assets/ paths that do not exist in this repo, so every run
failed at the pip-install step. These tests pin the docs workflow to
paths that actually exist.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / "docs" / "WORKFLOW_render-roblox-video.yml"


class WorkflowPathsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = WORKFLOW.read_text(encoding="utf-8")

    def test_requirements_txt_exists_and_has_edge_tts(self):
        req = ROOT / "requirements.txt"
        self.assertTrue(req.is_file(), "requirements.txt missing at repo root")
        lines = [
            line.strip()
            for line in req.read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.strip().startswith("#")
        ]
        self.assertTrue(
            any(re.match(r"edge-tts\b", line) for line in lines),
            f"edge-tts not in requirements.txt: {lines}",
        )

    def test_workflow_installs_from_requirements_txt(self):
        self.assertIn("pip install -r requirements.txt", self.text)

    def test_workflow_entry_points_exist(self):
        for rel in (
            "scripts/generate_scene.py",
            "scripts/generate_mythology.py",
            "scripts/shard_range.py",
            "src/index.ts",
            "package-lock.json",
            "requirements.txt",
        ):
            self.assertTrue((ROOT / rel).is_file(), f"{rel} referenced but missing")
            self.assertIn(rel, self.text, f"{rel} not referenced by workflow")

    def test_workflow_has_no_foreign_paths(self):
        # Paths from a different (main.py / Playwright) pipeline that must
        # never come back into this repo's workflow.
        for bad in (
            "python -u main.py",
            "python main.py",
            "playwright",
            "assets/scenes",
            "output/*.mp4",
            "secrets.TELEGRAM_BOT_TOKEN",
            "secrets.TELEGRAM_CHAT_ID",
        ):
            self.assertNotIn(bad, self.text, f"foreign path/name in workflow: {bad}")

    def test_telegram_secret_names_and_repo_line(self):
        self.assertIn("secrets.TG_TOKEN", self.text)
        self.assertIn("secrets.TG_CHAT_ID", self.text)
        self.assertIn("Repo: bhajhonny/roblox-story-generator", self.text)


if __name__ == "__main__":
    unittest.main()
