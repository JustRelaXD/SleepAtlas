"""Audio file -> YAMNet scores, block by block.

Decodes whatever soundfile can read (wav/flac/ogg) or, failing that, whatever
ffmpeg is installed for (m4a/aac/opus - i.e. phone recordings), converts to
16 kHz mono float32 and scores 10 s blocks. Blocking matters: an 8-hour
recording is ~1.8 GB as float32, so it is never held in memory at once.
"""

from __future__ import annotations

import csv
import shutil
import subprocess
from pathlib import Path

import numpy as np
import onnxruntime as ort

SR = 16000
HOP = 0.48  # seconds between YAMNet frames
FRAME = 0.96  # seconds of audio behind one frame
BLOCK_S = 10.0
PEAK_BUCKET_S = 0.1

ROOT = Path(__file__).resolve().parent
MODEL_PATH = ROOT / "models" / "yamnet.onnx"
CLASS_MAP_PATH = ROOT / "models" / "yamnet_class_map.csv"

# Lanes the timeline shows. Every other class is folded into "other".
INTEREST = ["Cough", "Snoring", "Breathing", "Wheeze", "Gasp", "Speech"]
QUIET = "Silence"


def load_classes(path: Path = CLASS_MAP_PATH) -> list[str]:
    with open(path, newline="", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    return [row["display_name"] for row in rows]


def _resample(x: np.ndarray, sr_in: int, sr_out: int = SR) -> np.ndarray:
    """Linear resampling. Cheap and dependency-free; YAMNet is robust to it."""
    if sr_in == sr_out or x.size == 0:
        return x.astype(np.float32, copy=False)
    n_out = int(round(x.size * sr_out / sr_in))
    if n_out <= 0:
        return np.zeros(0, dtype=np.float32)
    if n_out == 1:
        return np.array([x[0]], dtype=np.float32)
    return np.interp(
        np.linspace(0.0, x.size - 1, n_out), np.arange(x.size), x
    ).astype(np.float32)


def _blocks_ffmpeg(path: Path, block_s: float):
    exe = shutil.which("ffmpeg")
    if exe is None:
        raise RuntimeError(
            f"cannot decode {path.name}: soundfile does not support this format "
            "and ffmpeg is not installed. Install ffmpeg or convert to WAV."
        )
    cmd = [
        exe, "-v", "error", "-i", str(path),
        "-ac", "1", "-ar", str(SR), "-f", "f32le", "pipe:1",
    ]
    n_bytes = int(block_s * SR) * 4
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
        while True:
            raw = proc.stdout.read(n_bytes)
            if not raw:
                break
            yield np.frombuffer(raw, dtype=np.float32).copy()
        err = proc.stderr.read().decode(errors="replace").strip()
        if proc.wait() != 0:
            raise RuntimeError(f"ffmpeg failed on {path.name}: {err}")


def iter_audio(path: str | Path, block_s: float = BLOCK_S):
    """Yield mono float32 blocks at 16 kHz."""
    path = Path(path)
    try:
        import soundfile as sf

        info = sf.info(str(path))
    except Exception:
        info = None

    if info is not None:
        native_sr = info.samplerate
        for block in sf.blocks(
            str(path), blocksize=int(block_s * native_sr),
            dtype="float32", always_2d=True,
        ):
            yield _resample(block.mean(axis=1), native_sr)
        return

    yield from _blocks_ffmpeg(path, block_s)


class Scorer:
    """Thin wrapper over the YAMNet ONNX session."""

    def __init__(self, model_path: Path = MODEL_PATH):
        self.session = ort.InferenceSession(
            str(model_path), providers=["CPUExecutionProvider"]
        )
        self.input_name = self.session.get_inputs()[0].name

    def __call__(self, block: np.ndarray) -> np.ndarray:
        if block.size == 0:
            return np.zeros((0, 521), dtype=np.float32)
        return self.session.run(None, {self.input_name: block.astype(np.float32)})[0]


def _frame_rms(block: np.ndarray, n_frames: int) -> np.ndarray:
    """RMS per YAMNet frame, so near-silence can be gated out later."""
    hop = int(HOP * SR)
    win = int(FRAME * SR)
    if block.size < win or n_frames <= 0:
        return np.zeros(max(0, n_frames), dtype=np.float32)
    energy = np.concatenate(([0.0], np.cumsum(block.astype(np.float64) ** 2)))
    starts = np.arange(n_frames) * hop
    ends = np.minimum(starts + win, block.size)
    usable = starts < block.size
    rms = np.zeros(n_frames, dtype=np.float32)
    span = np.maximum(ends[usable] - starts[usable], 1)
    rms[usable] = np.sqrt((energy[ends[usable]] - energy[starts[usable]]) / span)
    return rms


def analyse(path: str | Path, block_s: float = BLOCK_S, scorer: Scorer | None = None) -> dict:
    """Score one file. Returns lane tracks, an 'other' track and a peak envelope."""
    path = Path(path)
    classes = load_classes()
    index = {name: i for i, name in enumerate(classes)}
    lanes = [name for name in INTEREST if name in index]
    missing = [name for name in INTEREST if name not in index]
    if missing:
        raise RuntimeError(f"class map is missing lanes: {missing}")

    keep = np.ones(len(classes), dtype=bool)
    for name in INTEREST:
        keep[index[name]] = False
    keep[index[QUIET]] = False
    other_cols = np.nonzero(keep)[0]

    scorer = scorer or Scorer()
    tracks: dict[str, list[np.ndarray]] = {name: [] for name in lanes}
    other: list[np.ndarray] = []
    other_label: list[np.ndarray] = []
    quiet: list[np.ndarray] = []
    levels: list[np.ndarray] = []
    peaks: list[float] = []
    samples = 0
    bucket = int(PEAK_BUCKET_S * SR)

    for block in iter_audio(path, block_s):
        if block.size == 0:
            continue
        samples += block.size
        whole = block.size // bucket
        if whole:
            peaks.extend(
                np.round(
                    np.abs(block[: whole * bucket]).reshape(whole, bucket).max(axis=1), 3
                ).tolist()
            )

        scores = scorer(block)
        if scores.shape[0] == 0:
            continue
        for name in lanes:
            tracks[name].append(scores[:, index[name]])
        quiet.append(scores[:, index[QUIET]])
        levels.append(_frame_rms(block, scores.shape[0]))
        oth = scores[:, other_cols]
        other.append(oth.max(axis=1))
        other_label.append(other_cols[oth.argmax(axis=1)])

    def cat(parts: list[np.ndarray], width: int = 0) -> np.ndarray:
        if parts:
            return np.concatenate(parts).astype(np.float32) if width == 0 else np.concatenate(parts)
        return np.zeros(0, dtype=np.float32) if width == 0 else np.zeros(0, dtype=np.int32)

    return {
        "path": str(path),
        "duration_s": samples / SR,
        "hop": HOP,
        "frame_s": FRAME,
        "peak_step_s": PEAK_BUCKET_S,
        "peaks": np.asarray(peaks, dtype=np.float32),
        "lanes": lanes,
        "tracks": {name: cat(parts) for name, parts in tracks.items()},
        "other": cat(other),
        "other_label": cat(other_label, width=1),
        "silence": cat(quiet),
        "rms": cat(levels),
        "classes": classes,
    }
