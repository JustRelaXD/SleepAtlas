"""Fill the database with demo patients, so the UI has something to show.

    python3 seed_demo.py            # add or refresh the demo set (idempotent)
    python3 seed_demo.py --reset    # remove the demo set and its clips

The patients are fictional; their names are invented for the demo and do not
belong to real people. The sound clips are cut from openly licensed recordings
kept in `audio/` (see `audio/ATTRIBUTIONS.md`). Events share a small pool of
those clips rather than writing one file per event, because the demo only needs
to sound right, not to reproduce every second of a night.

If `audio/` has no recording for a sound, a synthetic one is generated so the
dashboard still works after a fresh clone.
"""

from __future__ import annotations

import argparse
import hashlib
import random
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import soundfile as sf

import segment
import store

ROOT = Path(__file__).resolve().parent
AUDIO = ROOT / "audio"
CLIP_RATE = 16000       # demo clips are 16 kHz mono, 16-bit
PEAK_STEP_S = 1.0       # one envelope sample per second is plenty for a whole night

# Fictional patients at three PHCs in Karnataka. Names are invented; ages,
# villages and notes are there so the roster and record view read like a clinic
# list rather than a table of codes.
PATIENTS = [
    {
        "id": "p014", "label": "Lakshmi Devi", "age": 54, "sex": "F",
        "phc": "Kolar PHC", "village": "Budikote",
        "referred": "Cough for 4 weeks, weight loss",
        "history": "Smoker, 20 pack-years. No TB treatment before.",
        "note": "Sputum sent 12 Oct. Review at next visit.",
        "nights": 26, "cough": (48, 13), "snore": 1.1, "seed": 11,
    },
    {
        "id": "p021", "label": "Ramesh Gowda", "age": 38, "sex": "M",
        "phc": "Chintamani PHC", "village": "Nangali",
        "referred": "Night cough after 2 weeks of fever",
        "history": "Non-smoker. Two children under 10 at home.",
        "note": "Started on antibiotics 09 Oct. Night recordings continue.",
        "nights": 22, "cough": (14, 39), "snore": 0.8, "seed": 23,
    },
    {
        "id": "p008", "label": "Narasimha Reddy", "age": 61, "sex": "M",
        "phc": "Mulbagal PHC", "village": "Hanumanahalli",
        "referred": "Snoring and daytime sleepiness",
        "history": "BMI 31. Blood pressure checked monthly.",
        "note": "Loud snoring reported by family. No overnight study available.",
        "nights": 24, "cough": (29, 27), "snore": 2.4, "seed": 37,
    },
    {
        "id": "p033", "label": "Anjali Rao", "age": 27, "sex": "F",
        "phc": "Srinivaspur PHC", "village": "Ronur",
        "referred": "Recurrent wheeze, seasonal",
        "history": "Inhaler started 02 Oct, two puffs nightly.",
        "note": "Nightly recordings since the inhaler change.",
        "nights": 18, "cough": (22, 9), "snore": 0.6, "seed": 53,
    },
    {
        "id": "p041", "label": "Kiran Kumar", "age": 9, "sex": "M",
        "phc": "Srinivaspur PHC", "village": "Ronur",
        "referred": "Night cough and wheeze, 3 weeks",
        "history": "No inhaler yet. Mother reports waking twice a night.",
        "note": "Recorded on the parent's phone, clipped to the cot.",
        "nights": 20, "cough": (17, 31), "snore": 0.4, "seed": 67,
    },
    {
        "id": "p052", "label": "Fatima Begum", "age": 45, "sex": "F",
        "phc": "Kolar PHC", "village": "Kyalanur",
        "referred": "TB follow-up, night sweats",
        "history": "On treatment since 02 Sep. Smoker, 8 pack-years.",
        "note": "Sputum negative twice. Recording continues until review.",
        "nights": 25, "cough": (51, 19), "snore": 0.9, "seed": 83,
    },
    {
        "id": "p017", "label": "Venkatesh Naik", "age": 67, "sex": "M",
        "phc": "Bangarpet PHC", "village": "Marikuppam",
        "referred": "Chronic cough and breathlessness on exertion",
        "history": "Ex-smoker, 30 pack-years. COPD diagnosed in 2024.",
        "note": "Inhaler technique checked 05 Oct. Nightly recordings continue.",
        "nights": 23, "cough": (34, 21), "snore": 1.7, "seed": 97,
    },
    {
        "id": "p029", "label": "Shanthamma", "age": 72, "sex": "F",
        "phc": "Malur PHC", "village": "Tekal",
        "referred": "Breathlessness when lying flat",
        "history": "Known heart failure. Lives with her daughter.",
        "note": "Sleeps propped on three pillows. No oximeter at home.",
        "nights": 16, "cough": (11, 7), "snore": 1.2, "seed": 43,
    },
]

LENGTHS = {
    "Cough": (0.9, 1.8), "Snoring": (2.0, 4.5), "Breathing": (1.4, 3.0),
    "Wheeze": (1.5, 3.0), "Gasp": (0.8, 1.5), "Speech": (1.0, 2.6),
    "other": (0.8, 2.4),
}
OTHER_DETAILS = ["Door", "Vehicle", "Movement", "Thump"]

# label -> (file prefix in audio/, clips to build, seconds per clip or None to
# keep each source whole). A missing source falls back to a synthetic burst.
POOL_SPECS = [
    ("Cough", "cough", 6, None),
    ("Snoring", "snore", 2, 2.8),
    ("Breathing", "breathing", 1, 2.2),
    ("Wheeze", "wheeze", 1, 2.2),
    ("Gasp", "gasp", 1, 1.2),
    ("Speech", "speech", 1, 2.0),
]
OTHER_SPECS = [
    ("Door", "door", 1, 1.6),
    ("Vehicle", "traffic", 1, 2.4),
    ("Thump", "thump", 1, 0.9),
]


def clip_wave(kind: str, seconds: float, rng) -> np.ndarray:
    """Fallback: a crude burst of shaped noise, used when no recording exists."""
    n = max(int(seconds * CLIP_RATE), int(0.3 * CLIP_RATE))
    t = np.arange(n) / CLIP_RATE
    white = rng.normal(0, 1, n)

    if kind == "Cough":
        env = np.exp(-t * 9)
        sig = white * env + 0.5 * np.sin(2 * np.pi * 140 * t) * env
    elif kind == "Snoring":
        env = 0.45 + 0.55 * np.sin(2 * np.pi * 0.8 * t) ** 2
        sig = (np.sin(2 * np.pi * 98 * t) + 0.4 * np.sin(2 * np.pi * 196 * t)) * env + 0.25 * white
    elif kind == "Breathing":
        env = 0.35 + 0.65 * np.sin(2 * np.pi * 0.35 * t) ** 2
        sig = white * env * 0.5
    elif kind == "Wheeze":
        sig = np.sin(2 * np.pi * (620 + 90 * np.sin(2 * np.pi * 2.2 * t)) * t) * 0.7
    elif kind == "Gasp":
        env = np.exp(-((t - seconds * 0.3) ** 2) / (2 * 0.06 ** 2))
        sig = white * env
    elif kind == "Speech":
        sig = white * 0.25 + 0.5 * np.sin(2 * np.pi * (185 + 25 * np.sin(2 * np.pi * 3 * t)) * t)
    else:
        sig = white * 0.4

    return sig.astype(np.float32)


def read_mono(path: Path) -> tuple[np.ndarray, int]:
    audio, rate = sf.read(str(path), always_2d=True)
    return audio.mean(axis=1).astype(np.float64), int(rate)


def resample(signal: np.ndarray, rate: int, target: int = CLIP_RATE) -> np.ndarray:
    if rate == target or len(signal) < 2:
        return signal
    count = max(1, int(round(len(signal) * target / rate)))
    return np.interp(
        np.linspace(0, len(signal) - 1, count),
        np.arange(len(signal)),
        signal,
    )


def trim_silence(signal: np.ndarray, relative: float = 0.05) -> np.ndarray:
    envelope = np.abs(signal)
    if not envelope.any():
        return signal
    above = np.flatnonzero(envelope > envelope.max() * relative)
    if not above.size:
        return signal
    return signal[above[0]: above[-1] + 1]


def best_window(signal: np.ndarray, rate: int, seconds: float, rng) -> np.ndarray:
    """Pick a loud, continuous window so a snore clip sounds like a snore."""
    count = int(seconds * rate)
    if len(signal) <= count:
        return signal
    best = signal[:count]
    best_score = -1.0
    for _ in range(10):
        start = int(rng.integers(0, len(signal) - count))
        window = signal[start:start + count]
        score = float(np.sqrt(np.mean(window ** 2))) * (0.7 + 0.6 * rng.random())
        if score > best_score:
            best_score, best = score, window
    return best


def prepare(signal: np.ndarray, peak: float = 0.72) -> np.ndarray:
    signal = signal - float(np.mean(signal))
    signal = signal / (float(np.max(np.abs(signal))) + 1e-9) * peak
    fade = max(1, int(0.012 * CLIP_RATE))
    signal = signal.copy()
    signal[:fade] *= np.linspace(0, 1, fade)
    signal[-fade:] *= np.linspace(1, 0, fade)
    return signal.astype(np.float32)


def write_clip(name: str, signal: np.ndarray) -> str:
    sf.write(str(store.CLIPS / name), prepare(signal), CLIP_RATE, subtype="PCM_16")
    return name


def source_files(prefix: str) -> list[Path]:
    if not AUDIO.is_dir():
        return []
    return sorted(
        path for path in AUDIO.glob(f"{prefix}-*")
        if path.suffix.lower() in {".wav", ".ogg", ".flac", ".oga", ".aiff"}
    )


def build_pool() -> dict[str, list[str]]:
    """Write a handful of reusable clips into data/clips and return their names."""
    for stale in store.CLIPS.glob("demo_*.wav"):
        stale.unlink(missing_ok=True)

    pool: dict[str, list[str]] = {}
    for label, prefix, wanted, seconds in POOL_SPECS + OTHER_SPECS:
        sources = source_files(prefix)
        copies: list[str] = []
        for index in range(wanted):
            rng = np.random.default_rng(abs(hash((prefix, index))) % 2**32)
            if sources:
                source = sources[index % len(sources)]
                signal, rate = read_mono(source)
                signal = resample(signal, rate)
                if seconds is None:
                    signal = trim_silence(signal)
                else:
                    signal = best_window(trim_silence(signal), CLIP_RATE, seconds, rng)
            else:
                signal = clip_wave(label if label in LENGTHS else "other",
                                   seconds or 1.4, rng)
            name = f"demo_{prefix}_{index + 1}.wav"
            copies.append(write_clip(name, signal))
        pool[label] = copies
        print(f"  pool {label:10s} {len(copies):2d} clip(s) from "
              f"{sources[0].name if sources else 'generated audio'}")
    pool["other"] = pool["Door"] + pool["Vehicle"] + pool["Thump"]
    return pool


def clip_for(event: dict, pool: dict[str, list[str]], rng) -> str | None:
    if event["label"] == "other" and event.get("detail"):
        options = pool.get(event["detail"]) or pool["other"]
    else:
        options = pool.get(event["label"]) or pool["other"]
    if not options:
        return None
    return options[int(rng.integers(0, len(options)))]


def night_plan(patient: dict, index: int, rng) -> dict[str, int]:
    """How many of each sound, for night `index` of this patient."""
    start, end = patient["cough"]
    span = max(1, patient["nights"] - 1)
    coughs = int(round(start + (end - start) * (index / span)))

    if patient["id"] == "p033":                 # saw-tooth: treatment in the middle
        coughs = int(coughs + 14 * np.sin(index * 1.6))

    coughs = max(4, coughs)
    return {
        "Cough": coughs,
        "Snoring": int(round(coughs * patient["snore"] + rng.integers(-2, 3))),
        "Breathing": int(round(coughs * 0.55 + rng.integers(-2, 4))),
        "Wheeze": int(rng.integers(0, 4)),
        "Gasp": int(rng.integers(0, 3)),
        "Speech": int(rng.integers(0, 3)),
        "other": int(round(coughs * 0.35 + rng.integers(0, 5))),
    }


def build_night(patient: dict, index: int, day: date) -> tuple[str, float, list, list]:
    rng = np.random.default_rng(patient["seed"] * 1000 + index)
    duration = float(rng.uniform(7.2, 8.6)) * 3600
    plan = night_plan(patient, index, rng)

    raw = []
    for label, count in plan.items():
        low, high = LENGTHS[label]
        for _ in range(count):
            # sounds cluster in the small hours rather than evenly across the night
            start = float(np.clip(rng.beta(2.1, 2.0) * duration, 0.0, duration - high - 0.5))
            length = float(rng.uniform(low, high))
            peak = float(np.clip(rng.normal(0.56, 0.15), 0.31, 0.94))
            raw.append((start, start + length, label, peak))
    raw.sort(key=lambda e: e[0])

    events = []
    for i, (start, end, label, peak) in enumerate(raw, start=1):
        events.append({
            "id": f"evt_{i:04d}",
            "label": label,
            "start_s": round(start, 2),
            "end_s": round(end, 2),
            "peak": round(peak, 2),
            "mean": round(peak * float(rng.uniform(0.72, 0.92)), 2),
            "threshold": segment.DEFAULT_THRESHOLDS.get(label, 0.30),
            "detail": str(rng.choice(OTHER_DETAILS)) if label == "other" else None,
            "frames": [round(float(peak * f), 2) for f in (0.62, 0.84, 1.0)],
            "clip": None,
        })

    # envelope: one peak per second, with a little floor so the strip is not flat
    peaks = np.round(rng.uniform(0.004, 0.022, int(duration)), 2)
    for event in events:
        lo, hi = int(event["start_s"]), min(len(peaks), int(event["end_s"]) + 1)
        peaks[lo:hi] = np.maximum(peaks[lo:hi], round(event["peak"] * 0.92, 2))

    case_id = hashlib.md5(f"{patient['id']}|{day.isoformat()}".encode()).hexdigest()[:8]
    return case_id, duration, events, peaks


def wipe(ids: list[str]) -> None:
    marks = ",".join("?" * len(ids))
    with store.connect() as conn:
        conn.execute(f"DELETE FROM events WHERE case_id IN "
                     f"(SELECT id FROM cases WHERE patient_id IN ({marks}))", ids)
        conn.execute(f"DELETE FROM reviews WHERE case_id IN "
                     f"(SELECT id FROM cases WHERE patient_id IN ({marks}))", ids)
        for row in conn.execute(
            f"SELECT id FROM cases WHERE patient_id IN ({marks})", ids
        ).fetchall():
            for clip in store.CLIPS.glob(f"{row['id']}_*.wav"):
                clip.unlink(missing_ok=True)
        conn.execute(f"DELETE FROM cases WHERE patient_id IN ({marks})", ids)
        conn.execute(f"DELETE FROM patients WHERE id IN ({marks})", ids)


def prune_clips() -> None:
    """Remove clip files left behind by cases that no longer exist."""
    with store.connect() as conn:
        known = {row["id"] for row in conn.execute("SELECT id FROM cases")}
    removed = 0
    for path in store.CLIPS.glob("*.wav"):
        if path.name.startswith("demo_"):
            continue
        if path.name.split("_")[0] not in known:
            path.unlink(missing_ok=True)
            removed += 1
    if removed:
        print(f"removed {removed} orphaned clip(s)")


def night_offsets(today: date, count: int, seed: int) -> list[date]:
    """A near-daily run ending yesterday, with one or two nights skipped.

    The old schedule spread a handful of nights across the whole month, which
    read as a broken calendar. A short consecutive run with an occasional miss
    looks like someone actually recording at home.
    """
    rng = random.Random(seed)
    missed = 0 if count <= 2 else 2 if count >= 6 and rng.random() < 0.7 else 1
    missed = min(missed, max(0, count - 2))
    days = list(range(1, count + missed + 1))  # 1 = the night before today
    interior = days[1:-1]
    rng.shuffle(interior)
    skipped: list[int] = []
    for day in interior:
        if all(abs(day - other) > 1 for other in skipped):
            skipped.append(day)
        if len(skipped) == missed:
            break
    for day in skipped:
        days.remove(day)
    return sorted(today - timedelta(days=day) for day in days)


def seed(reset: bool = False) -> None:
    ids = [p["id"] for p in PATIENTS]

    if reset:
        wipe(ids)
        print(f"cleared the previous demo set ({len(ids)} patients)")
    else:
        wipe(ids)          # seeding is idempotent: replace, never duplicate

    prune_clips()
    print("building the shared clip pool")
    pool = build_pool()

    today = date.today()
    total_events = 0

    for patient in PATIENTS:
        store.create_patient(
            patient["id"], patient["label"], patient["age"], patient["sex"],
            patient["phc"], patient["referred"], patient["note"], is_demo=True,
            village=patient["village"], history=patient["history"],
        )

        offsets = night_offsets(today, patient["nights"], patient["seed"])

        for index, day in enumerate(offsets):
            case_id, duration, events, peaks = build_night(patient, index, day)
            filename = f"{patient['id'].upper()}-{day.strftime('%Y%m%d')}.wav"

            for event in events:
                rng = np.random.default_rng(abs(hash((case_id, event["id"]))) % 2**32)
                event["clip"] = clip_for(event, pool, rng)

            store.create_case(case_id, filename, patient_id=patient["id"],
                              recorded_on=day.isoformat())
            store.finish_case(
                case_id, round(duration, 1), peaks.tolist(), PEAK_STEP_S, events,
                segment.DEFAULT_THRESHOLDS,
            )
            total_events += len(events)
            print(f"  {patient['label']} {day}  {len(events):3d} sounds  {duration/3600:.1f} h  {case_id}")

    clips = {name for names in pool.values() for name in names}
    print(f"seeded {len(PATIENTS)} patients, "
          f"{sum(p['nights'] for p in PATIENTS)} nights, {total_events} sounds, "
          f"{len(clips)} shared clips")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reset", action="store_true", help="remove the demo set first")
    seed(reset=parser.parse_args().reset)
