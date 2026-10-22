"""Per-frame scores -> discrete events.

The smoothing / merging here is what turns a noisy 2 Hz score track into
something a person can click on. All four numbers are tunable at runtime.
"""

from __future__ import annotations

import numpy as np

from pipeline import FRAME, HOP

DEFAULT_THRESHOLDS = {
    "Cough": 0.30,
    "Snoring": 0.30,
    "Breathing": 0.25,
    "Wheeze": 0.30,
    "Gasp": 0.35,
    "Speech": 0.40,
    "other": 0.35,
}

SMOOTH_FRAMES = 3
MERGE_GAP_S = 0.96
MIN_EVENT_S = 0.48
PAD_S = 0.5
GATE_DB = -50.0  # frames quieter than this are treated as empty air


def median_filter(x: np.ndarray, k: int = SMOOTH_FRAMES) -> np.ndarray:
    if x.size < k or k < 3:
        return np.asarray(x, dtype=float).copy()
    pad = k // 2
    padded = np.pad(np.asarray(x, dtype=float), pad, mode="edge")
    return np.median(np.stack([padded[i : i + x.size] for i in range(k)]), axis=0)


def _runs(mask: np.ndarray) -> list[tuple[int, int]]:
    if mask.size == 0 or not mask.any():
        return []
    edges = np.diff(np.concatenate(([0], mask.astype(np.int8), [0])))
    starts = np.nonzero(edges == 1)[0]
    ends = np.nonzero(edges == -1)[0] - 1
    return list(zip(starts.tolist(), ends.tolist()))


def frames_to_events(
    scores: np.ndarray,
    *,
    threshold: float,
    label: str,
    hop: float = HOP,
    frame_s: float = FRAME,
    duration: float | None = None,
    merge_gap_s: float = MERGE_GAP_S,
    min_event_s: float = MIN_EVENT_S,
    pad_s: float = PAD_S,
) -> list[dict]:
    scores = np.asarray(scores, dtype=float)
    if scores.size == 0:
        return []

    smoothed = median_filter(scores)
    runs = _runs(smoothed >= threshold)
    if not runs:
        return []

    merged = [list(runs[0])]
    for start, end in runs[1:]:
        gap = (start - merged[-1][1] - 1) * hop
        if gap < merge_gap_s:
            merged[-1][1] = end
        else:
            merged.append([start, end])

    events: list[dict] = []
    for start, end in merged:
        first_s = start * hop
        last_s = end * hop + frame_s
        if last_s - first_s < min_event_s:
            continue
        seg = smoothed[start : end + 1]
        lo = max(0.0, first_s - pad_s)
        hi = last_s + pad_s
        if duration is not None:
            hi = min(hi, duration)
        if hi <= lo:
            continue
        events.append(
            {
                "label": label,
                "start_s": round(lo, 2),
                "end_s": round(hi, 2),
                "peak": round(float(seg.max()), 3),
                "mean": round(float(seg.mean()), 3),
                "threshold": threshold,
                "frame_start": int(start),
                "frames": [round(float(v), 3) for v in seg],
            }
        )
    return events


def build_events(analysis: dict, thresholds: dict | None = None) -> list[dict]:
    """Every lane gets its own events; 'other' only fires where no lane did."""
    thresholds = {**DEFAULT_THRESHOLDS, **(thresholds or {})}
    duration = analysis["duration_s"]
    hop = analysis["hop"]
    frame_s = analysis["frame_s"]

    rms = np.asarray(analysis.get("rms", np.zeros(0)), dtype=float)
    audible = rms > 10 ** (GATE_DB / 20.0) if rms.size else None

    per_lane: dict[str, np.ndarray] = {
        name: median_filter(track) for name, track in analysis["tracks"].items()
    }
    if per_lane:
        loudest_lane = np.max(np.stack(list(per_lane.values())), axis=0)
    else:
        loudest_lane = np.zeros(0)

    def gated(track: np.ndarray) -> np.ndarray:
        track = np.asarray(track, dtype=float)
        if audible is None or audible.size != track.size:
            return track
        return np.where(audible, track, 0.0)

    events: list[dict] = []
    for name in per_lane:
        events += frames_to_events(
            gated(analysis["tracks"][name]),
            threshold=thresholds.get(name, 0.30),
            label=name,
            hop=hop,
            frame_s=frame_s,
            duration=duration,
        )

    # Unclassified sound: whatever is loud but is not one of the lanes above.
    other = median_filter(gated(analysis["other"]))
    if other.size:
        other_thr = thresholds["other"]
        mask = other >= other_thr
        if loudest_lane.size == other.size:
            mask &= loudest_lane < 0.30
        other_events = frames_to_events(
            gated(analysis["other"]),
            threshold=other_thr,
            label="other",
            hop=hop,
            frame_s=frame_s,
            duration=duration,
        )
        labels = analysis["other_label"]
        classes = analysis["classes"]
        for event in other_events:
            start = event["frame_start"]
            stop = start + max(1, round((event["end_s"] - event["start_s"]) / hop))
            slice_ = labels[start:stop]
            if slice_.size:
                values, counts = np.unique(slice_, return_counts=True)
                event["detail"] = classes[int(values[counts.argmax()])]
        events += other_events

    events.sort(key=lambda e: (e["start_s"], e["label"]))
    for i, event in enumerate(events, start=1):
        event["id"] = f"evt_{i:04d}"
    return events
