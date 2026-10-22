"""CLI: score one recording and print the events.

    python3 run.py path/to/audio.wav
    python3 run.py path/to/audio.m4a --json out.json --clips data/clips
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import pipeline
import segment
from clips import cut


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Find respiratory events in a recording.")
    ap.add_argument("audio")
    ap.add_argument("--json", metavar="PATH", help="write events as JSON")
    ap.add_argument("--clips", metavar="DIR", help="cut each event to a WAV in DIR")
    ap.add_argument("--threshold", action="append", default=[],
                    metavar="LANE=VALUE", help="override a lane threshold, e.g. Cough=0.4")
    args = ap.parse_args(argv)

    thresholds: dict[str, float] = {}
    for item in args.threshold:
        name, _, value = item.partition("=")
        thresholds[name.strip()] = float(value)

    path = Path(args.audio)
    if not path.exists():
        print(f"no such file: {path}", file=sys.stderr)
        return 2

    started = time.time()
    analysis = pipeline.analyse(path)
    elapsed = time.time() - started
    events = segment.build_events(analysis, thresholds)

    if args.clips:
        out_dir = Path(args.clips)
        for event in events:
            target = out_dir / f"{event['id']}_{event['label'].replace(' ', '_')}.wav"
            cut(path, event["start_s"], event["end_s"], target)
            event["clip"] = str(target)

    speed = analysis["duration_s"] / elapsed if elapsed else 0.0
    print(f"{path.name}  {analysis['duration_s']:.1f}s audio  "
          f"{elapsed:.1f}s to score  ({speed:.0f}x realtime)")
    print(f"{len(events)} events\n")

    if events:
        header = f"{'id':10} {'label':10} {'start':>7} {'end':>7} {'peak':>6} {'mean':>6} {'thr':>5}"
        print(header)
        print("-" * len(header))
        for e in events:
            label = e["label"] if e["label"] != "other" else f"other:{e.get('detail', '?')}"
            print(f"{e['id']:10} {label:10.10} {e['start_s']:7.2f} {e['end_s']:7.2f} "
                  f"{e['peak']:6.2f} {e['mean']:6.2f} {e['threshold']:5.2f}")

    if args.json:
        Path(args.json).write_text(json.dumps(
            {"file": str(path), "duration_s": analysis["duration_s"],
             "thresholds": {**segment.DEFAULT_THRESHOLDS, **thresholds},
             "events": events}, indent=2))
        print(f"\nwrote {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
