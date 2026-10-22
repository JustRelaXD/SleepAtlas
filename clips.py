"""Cut an event out of the source recording as its own WAV file."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import soundfile as sf


def cut(src: str | Path, start_s: float, end_s: float, out_path: str | Path) -> Path:
    src, out = Path(src), Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    start = max(0.0, float(start_s))
    duration = max(0.05, float(end_s) - start)

    try:
        info = sf.info(str(src))
    except Exception:
        info = None

    if info is not None:
        data, native = sf.read(
            str(src),
            start=int(start * info.samplerate),
            frames=int(duration * info.samplerate),
            dtype="float32",
            always_2d=True,
        )
        if data.size:
            sf.write(str(out), data.mean(axis=1), native, subtype="PCM_16")
            return out

    exe = shutil.which("ffmpeg")
    if exe is None:
        raise RuntimeError(f"cannot cut {src.name}: unsupported format and no ffmpeg")
    subprocess.run(
        [exe, "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{duration:.3f}",
         "-i", str(src), "-ac", "1", str(out)],
        check=True,
    )
    return out
