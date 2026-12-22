#!/usr/bin/env python3
"""Balanced, validated frame range for one render shard.

Why this exists: the workflow used to compute the range in bash as

    CHUNK=$(( (TOTAL + SHARDS - 1) / SHARDS ))
    START=$(( shard * CHUNK ))
    END=$(( START + CHUNK - 1 ))
    if [ "$END" -ge "$TOTAL" ]; then END=$(( TOTAL - 1 )); fi

That breaks in two ways:

* A non-positive TOTAL (a broken scene.json, e.g. durationInFrames=-125)
  produces a negative END (-126) and Remotion is handed an invalid
  ``--frames=START--126`` range, hiding the real problem.
* For short videos the ceil-sized chunk pushes late shards past the end
  of the video (START > END), again an invalid range.

This helper instead:

* fails loudly, naming the bad value, when TOTAL is not a positive
  integer (the generate step / scene.json is what needs fixing);
* splits TOTAL frames as evenly as possible across the shards
  (sizes differ by at most one frame), so the non-empty ranges are
  contiguous and cover exactly ``0 .. TOTAL-1`` with no gaps/overlaps;
* reports an empty shard (only possible when TOTAL < SHARDS) as
  ``-1 -1`` so the workflow can skip rendering it and the stitch step
  concatenates only the shard files that exist.

Usage:
    python3 scripts/shard_range.py TOTAL SHARDS SHARD
    -> prints "START END" (inclusive), or "-1 -1" for an empty shard
"""

import sys


def shard_range(total, shards, shard):
    """Return (start, end) inclusive frame range, or (-1, -1) if empty.

    Raises ValueError with a plain message for any invalid input.
    """
    for name, value in (("total", total), ("shards", shards), ("shard", shard)):
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError(f"{name} must be an integer, got {value!r}")
    if total <= 0:
        raise ValueError(
            f"durationInFrames must be positive, got {total}; "
            "the generate step produced a broken scene.json, "
            "refusing to render a negative frame range"
        )
    if shards <= 0:
        raise ValueError(f"shards must be positive, got {shards}")
    if not 0 <= shard < shards:
        raise ValueError(f"shard must be in 0..{shards - 1}, got {shard}")

    base, remainder = divmod(total, shards)
    # The first `remainder` shards get one extra frame.
    size = base + (1 if shard < remainder else 0)
    if size == 0:
        return (-1, -1)
    start = shard * base + min(shard, remainder)
    end = start + size - 1
    return (start, end)


def main(argv):
    if len(argv) != 4:
        print(
            "usage: shard_range.py TOTAL SHARDS SHARD", file=sys.stderr
        )
        return 2
    try:
        total, shards, shard = (int(a) for a in argv[1:4])
    except ValueError:
        print(
            f"error: TOTAL, SHARDS and SHARD must be integers, got {argv[1:4]!r}",
            file=sys.stderr,
        )
        return 2
    try:
        start, end = shard_range(total, shards, shard)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    print(f"{start} {end}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
