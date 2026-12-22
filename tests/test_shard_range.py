"""Shard frame-range tests, including the negative -126 regression."""

import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from shard_range import shard_range  # noqa: E402


class ShardRangeTest(unittest.TestCase):
    def test_negative_total_fails_loudly_not_negative_end(self):
        # Regression: durationInFrames=-125 used to yield END=-126 in bash
        # and Remotion got --frames=START--126.
        with self.assertRaises(ValueError) as ctx:
            shard_range(-125, 20, 19)
        self.assertIn("-125", str(ctx.exception))
        self.assertIn("durationInFrames", str(ctx.exception))

    def test_zero_total_fails_loudly(self):
        with self.assertRaises(ValueError):
            shard_range(0, 20, 0)

    def test_invalid_shard_and_shards(self):
        for args in [(100, 0, 0), (100, -1, 0), (100, 20, 20), (100, 20, -1)]:
            with self.assertRaises(ValueError):
                shard_range(*args)

    def test_ranges_cover_exactly_with_no_gaps(self):
        for total in (1, 5, 19, 20, 21, 100, 101, 380, 381, 744, 1937, 2400):
            covered = []
            for shard in range(20):
                start, end = shard_range(total, 20, shard)
                if (start, end) == (-1, -1):
                    continue
                self.assertGreaterEqual(start, 0)
                self.assertGreaterEqual(end, start)
                self.assertLess(end, total)
                covered.extend(range(start, end + 1))
            self.assertEqual(covered, list(range(total)), f"total={total}")

    def test_short_video_late_shards_never_start_past_end(self):
        # Old ceil-chunk math: total=101, chunk=6, shard 19 -> 114-100.
        self.assertEqual(shard_range(101, 20, 19), (96, 100))
        self.assertEqual(shard_range(101, 20, 0), (0, 5))

    def test_empty_shards_only_when_total_below_shards(self):
        self.assertEqual(shard_range(5, 20, 4), (4, 4))
        self.assertEqual(shard_range(5, 20, 5), (-1, -1))
        self.assertEqual(shard_range(5, 20, 19), (-1, -1))

    def test_balanced_sizes_differ_by_at_most_one(self):
        sizes = []
        for shard in range(20):
            start, end = shard_range(1937, 20, shard)
            sizes.append(end - start + 1)
        self.assertLessEqual(max(sizes) - min(sizes), 1)
        self.assertEqual(sum(sizes), 1937)

    def test_cli(self):
        ok = subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "shard_range.py"),
             "1937", "20", "19"],
            capture_output=True, text=True,
        )
        self.assertEqual(ok.returncode, 0)
        self.assertEqual(ok.stdout.strip(), "1841 1936")

        bad = subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "shard_range.py"),
             "-125", "20", "19"],
            capture_output=True, text=True,
        )
        self.assertEqual(bad.returncode, 2)
        self.assertIn("-125", bad.stderr)
        self.assertNotIn("-126", bad.stdout)


if __name__ == "__main__":
    unittest.main()
