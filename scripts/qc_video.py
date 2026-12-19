#!/usr/bin/env python3
"""Automated QC for generated Shorts (original code, ffmpeg/ffprobe only).

Usage:
    python scripts/qc_video.py out/final_roblox_short.mp4
    python scripts/qc_video.py video.mp4 --scene public/scene.json --out qc/

Checks: duration / resolution / fps, black frames, frozen frames,
loudness (LUFS + true peak), silence gaps, caption presence/coverage
from scene.json, and a contact-sheet image (one frame every ~8 s).

Writes <out>/report.json and <out>/contact_sheet.jpg.
Exit code: 0 = pass or warn, 1 = fail, 2 = usage / tooling error.
Low-resource: analysis runs on a 320px-wide, 12fps proxy stream with
2 threads; every subprocess is time-bounded.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path

PASS, WARN, FAIL = "pass", "warn", "fail"
_RANK = {PASS: 0, WARN: 1, FAIL: 2}
MAX_SEGMENTS = 50  # keep report.json bounded


def worst(*statuses: str) -> str:
    return max(statuses, key=lambda s: _RANK[s]) if statuses else PASS


def run(cmd: list[str], timeout: float) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd, capture_output=True, text=True, timeout=timeout, check=False
    )


def check(status: str, detail: str, **data) -> dict:
    return {"status": status, "detail": detail, **data}


# ---------------------------------------------------------------- probe
def probe(video: Path, timeout: float) -> dict:
    proc = run(
        [
            "ffprobe", "-v", "error", "-print_format", "json",
            "-show_format", "-show_streams", str(video),
        ],
        timeout,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {proc.stderr.strip()[-500:]}")
    info = json.loads(proc.stdout)
    streams = info.get("streams", [])
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    fmt = info.get("format", {})
    duration = float(fmt.get("duration") or (v or {}).get("duration") or 0)
    fps = 0.0
    if v:
        rate = v.get("avg_frame_rate") or v.get("r_frame_rate") or "0/1"
        num, _, den = rate.partition("/")
        if float(den or 1):
            fps = float(num) / float(den or 1)
    return {
        "duration_s": round(duration, 3),
        "width": int(v["width"]) if v else 0,
        "height": int(v["height"]) if v else 0,
        "fps": round(fps, 3),
        "video_codec": v.get("codec_name") if v else None,
        "audio_codec": a.get("codec_name") if a else None,
        "has_audio": a is not None,
        "size_bytes": int(fmt.get("size") or video.stat().st_size),
    }


def format_checks(p: dict) -> dict:
    d, w, h, fps = p["duration_s"], p["width"], p["height"], p["fps"]
    if d < 5 or d > 600:
        dur = check(FAIL, f"duration {d:.1f}s is outside 5-600s", duration_s=d)
    elif d < 30 or d > 180:
        dur = check(WARN, f"duration {d:.1f}s (Shorts target ~60-110s)", duration_s=d)
    else:
        dur = check(PASS, f"duration {d:.1f}s", duration_s=d)

    if not w or not h:
        res = check(FAIL, "no video stream found", width=w, height=h)
    elif (w, h) in {(1080, 1920), (720, 1280)}:
        res = check(PASS, f"resolution {w}x{h}", width=w, height=h)
    elif h > w:
        res = check(WARN, f"vertical but unexpected resolution {w}x{h}",
                    width=w, height=h)
    else:
        res = check(FAIL, f"not vertical: {w}x{h}", width=w, height=h)

    if fps <= 0:
        fr = check(FAIL, "fps could not be determined", fps=fps)
    elif 20 <= fps <= 60:
        fr = check(PASS, f"{fps:g} fps", fps=fps)
    else:
        fr = check(WARN, f"unusual frame rate {fps:g} fps", fps=fps)

    audio = (check(PASS, f"audio stream present ({p['audio_codec']})")
             if p["has_audio"] else check(FAIL, "no audio stream"))
    return {"duration": dur, "resolution": res, "fps": fr, "audio_stream": audio}


# ------------------------------------------------------- ffmpeg analyses
def _proxy_vf(detector: str) -> str:
    # Downscaled, frame-rate-capped proxy keeps QC cheap on small CPUs.
    return f"fps=12,scale=320:-2,{detector}"


def black_frames(video: Path, timeout: float) -> dict:
    proc = run(
        ["ffmpeg", "-nostdin", "-threads", "2", "-i", str(video), "-an",
         "-vf", _proxy_vf("blackdetect=d=0.5:pix_th=0.10"),
         "-f", "null", "-"],
        timeout,
    )
    segs = [
        {"start": float(m[0]), "end": float(m[1]), "duration": float(m[2])}
        for m in re.findall(
            r"black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)",
            proc.stderr)
    ]
    total = sum(s["duration"] for s in segs)
    longest = max((s["duration"] for s in segs), default=0.0)
    if longest > 2.0 or total > 4.0:
        status = FAIL
    elif segs:
        status = WARN
    else:
        status = PASS
    return check(status,
                 f"{len(segs)} black segment(s), {total:.1f}s total, "
                 f"longest {longest:.1f}s",
                 segments=segs[:MAX_SEGMENTS], total_s=round(total, 3))


def frozen_frames(video: Path, duration: float, timeout: float) -> dict:
    proc = run(
        ["ffmpeg", "-nostdin", "-threads", "2", "-i", str(video), "-an",
         "-vf", _proxy_vf("freezedetect=n=-60dB:d=2"),
         "-f", "null", "-"],
        timeout,
    )
    starts = [float(x) for x in
              re.findall(r"freeze_start:\s*([\d.]+)", proc.stderr)]
    ends = [float(x) for x in
            re.findall(r"freeze_end:\s*([\d.]+)", proc.stderr)]
    durs = [float(x) for x in
            re.findall(r"freeze_duration:\s*([\d.]+)", proc.stderr)]
    segs = [{"start": s, "end": e, "duration": round(e - s, 3)}
            for s, e in zip(starts, ends)]
    # A freeze still open at EOF has a start but no end/duration line.
    if len(starts) > len(ends) and duration > starts[-1]:
        segs.append({"start": starts[-1], "end": round(duration, 3),
                     "duration": round(duration - starts[-1], 3)})
    longest = max(durs + [s["duration"] for s in segs], default=0.0)
    if longest > 8.0:
        status = FAIL
    elif longest > 3.0:
        status = WARN
    else:
        status = PASS
    return check(status,
                 f"{len(starts)} frozen segment(s), longest {longest:.1f}s",
                 segments=segs[:MAX_SEGMENTS], longest_s=round(longest, 3))


def loudness(video: Path, timeout: float) -> dict:
    proc = run(
        ["ffmpeg", "-nostdin", "-threads", "2", "-i", str(video), "-vn",
         "-af", "loudnorm=print_format=json", "-f", "null", "-"],
        timeout,
    )
    m = re.search(r"\{\s*\"input_i\".*?\}", proc.stderr, re.S)
    if not m:
        return check(FAIL, "loudnorm produced no measurement "
                           "(missing or silent audio?)")
    data = json.loads(m.group(0))
    lufs, tp = float(data["input_i"]), float(data["input_tp"])
    if lufs < -24 or lufs > -9 or tp > 0.0:
        status = FAIL
    elif lufs < -20 or lufs > -12 or tp > -1.0:
        status = WARN
    else:
        status = PASS
    return check(status, f"{lufs:.1f} LUFS integrated, true peak {tp:.1f} dBTP",
                 lufs=lufs, true_peak_dbtp=tp)


def silence_gaps(video: Path, duration: float, timeout: float) -> dict:
    proc = run(
        ["ffmpeg", "-nostdin", "-threads", "2", "-i", str(video), "-vn",
         "-af", "silencedetect=noise=-45dB:d=1.5", "-f", "null", "-"],
        timeout,
    )
    starts = [float(x) for x in
              re.findall(r"silence_start:\s*([\d.]+)", proc.stderr)]
    ends = [(float(e), float(d)) for e, d in re.findall(
        r"silence_end:\s*([\d.]+) \| silence_duration:\s*([\d.]+)", proc.stderr)]
    segs = [{"start": s, "end": e, "duration": d}
            for s, (e, d) in zip(starts, ends)]
    # Silence still open at EOF has a start but no end line.
    if len(starts) > len(ends) and duration > starts[-1]:
        segs.append({"start": starts[-1], "end": round(duration, 3),
                     "duration": round(duration - starts[-1], 3)})
    total = sum(s["duration"] for s in segs)
    longest = max((s["duration"] for s in segs), default=0.0)
    frac = total / duration if duration else 0.0
    if longest > 6.0 or frac > 0.30:
        status = FAIL
    elif longest > 3.0 or frac > 0.10:
        status = WARN
    else:
        status = PASS
    return check(status,
                 f"{len(segs)} silence gap(s) >=1.5s, {total:.1f}s total "
                 f"({frac:.0%}), longest {longest:.1f}s",
                 segments=segs[:MAX_SEGMENTS], total_s=round(total, 3))


# ---------------------------------------------------------------- captions
def captions(scene_path: Path | None, duration: float) -> dict:
    if scene_path is None or not scene_path.is_file():
        return check(WARN, "scene.json not found; caption check skipped",
                     words=0)
    try:
        scene = json.loads(scene_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return check(FAIL, f"scene.json unreadable: {exc}", words=0)

    words = scene.get("words") or []
    style = scene.get("narrationStyle")
    if not words:
        if style == "oggy_sounds":
            return check(PASS, "no captions expected (oggy_sounds mode)",
                         words=0, narration_style=style)
        return check(FAIL, "scene.json has no caption words",
                     words=0, narration_style=style)

    spans = sorted((float(w["start"]), float(w["end"]))
                   for w in words if "start" in w and "end" in w)
    covered = sum(max(0.0, e - s) for s, e in spans)
    coverage = covered / duration if duration else 0.0
    gaps = [spans[i + 1][0] - spans[i][1] for i in range(len(spans) - 1)]
    max_gap = max(gaps, default=0.0)
    out_of_range = sum(1 for s, e in spans if s < 0 or e > duration + 1.0)

    if out_of_range > len(spans) // 2:
        status = FAIL
    elif coverage < 0.35 or max_gap > 4.0 or out_of_range:
        status = WARN
    else:
        status = PASS
    return check(
        status,
        f"{len(words)} caption words, {coverage:.0%} timing coverage, "
        f"max word gap {max_gap:.1f}s, {out_of_range} out of range",
        words=len(words), coverage=round(coverage, 3),
        max_gap_s=round(max_gap, 3), out_of_range=out_of_range,
        first_word_s=spans[0][0] if spans else None,
        last_word_end_s=spans[-1][1] if spans else None,
        narration_style=style,
    )


# ------------------------------------------------------------ contact sheet
def contact_sheet(video: Path, duration: float, out_dir: Path,
                  timeout: float) -> dict:
    count = max(1, min(24, math.ceil(duration / 8)))
    cols = math.ceil(math.sqrt(count))
    rows = math.ceil(count / cols)
    sheet = out_dir / "contact_sheet.jpg"
    vf = (
        "fps=1/8,scale=270:480:force_original_aspect_ratio=decrease,"
        f"pad=270:480:(ow-iw)/2:(oh-ih)/2,tile={cols}x{rows}:margin=4:padding=4"
    )
    proc = run(
        ["ffmpeg", "-nostdin", "-y", "-threads", "2", "-i", str(video),
         "-an", "-vf", vf, "-frames:v", "1", "-q:v", "4", str(sheet)],
        timeout,
    )
    if proc.returncode != 0 or not sheet.is_file() or sheet.stat().st_size == 0:
        return check(FAIL, f"contact sheet failed: {proc.stderr.strip()[-300:]}",
                     path=str(sheet))
    return check(PASS, f"contact sheet {cols}x{rows} (frame every ~8s)",
                 path=str(sheet), frames=count,
                 size_bytes=sheet.stat().st_size)


# --------------------------------------------------------------------- main
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description="QC a generated video: format, black/frozen frames, "
                    "loudness, silence, captions, contact sheet.")
    ap.add_argument("video", type=Path, help="video file to check (.mp4)")
    ap.add_argument("--scene", type=Path, default=Path("public/scene.json"),
                    help="scene.json for caption check "
                         "(default: public/scene.json)")
    ap.add_argument("--out", type=Path, default=Path("qc"),
                    help="output directory for report.json + "
                         "contact_sheet.jpg (default: qc/)")
    args = ap.parse_args(argv)

    missing = [t for t in ("ffmpeg", "ffprobe") if not shutil.which(t)]
    if missing:
        print(f"error: {' and '.join(missing)} not found on PATH; "
              "install ffmpeg (it provides both) and retry.",
              file=sys.stderr)
        return 2
    if not args.video.is_file():
        print(f"error: video not found: {args.video}", file=sys.stderr)
        return 2

    args.out.mkdir(parents=True, exist_ok=True)
    try:
        info = probe(args.video, timeout=60)
    except (RuntimeError, ValueError, subprocess.TimeoutExpired) as exc:
        print(f"error: could not probe {args.video}: {exc}", file=sys.stderr)
        return 2

    duration = info["duration_s"]
    # Bounded per-analysis budget, scaled to the clip but capped.
    timeout = min(600.0, max(90.0, duration * 4))

    checks = format_checks(info)
    analyses = {
        "black_frames": lambda: black_frames(args.video, timeout),
        "frozen_frames": lambda: frozen_frames(args.video, duration, timeout),
        "loudness": lambda: loudness(args.video, timeout),
        "silence_gaps": lambda: silence_gaps(args.video, duration, timeout),
        "captions": lambda: captions(args.scene, duration),
        "contact_sheet": lambda: contact_sheet(
            args.video, duration, args.out, timeout),
    }
    for name, fn in analyses.items():
        try:
            checks[name] = fn()
        except subprocess.TimeoutExpired:
            checks[name] = check(FAIL, f"{name} timed out after {timeout:.0f}s")
        except Exception as exc:  # one bad check must not lose the report
            checks[name] = check(FAIL, f"{name} errored: {exc}")

    overall = worst(*(c["status"] for c in checks.values()))
    report = {
        "video": str(args.video),
        "scene": str(args.scene),
        "overall": overall,
        "probe": info,
        "checks": checks,
    }
    report_path = args.out / "report.json"
    report_path.write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8")

    print(f"QC {overall.upper()}: {args.video} "
          f"({duration:.1f}s, {info['width']}x{info['height']}, "
          f"{info['fps']:g}fps)")
    for name, c in checks.items():
        print(f"  [{c['status']:4}] {name}: {c['detail']}")
    print(f"Report: {report_path}  Contact sheet: "
          f"{args.out / 'contact_sheet.jpg'}")
    return 1 if overall == FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
