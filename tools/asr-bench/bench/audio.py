"""Audio loading: anything ffmpeg can read -> 16 kHz mono float32."""
from __future__ import annotations

import shutil
import subprocess

import numpy as np
import soundfile as sf

SR = 16000


def load(path: str) -> np.ndarray:
    """Return 16 kHz mono float32 samples. Uses soundfile for 16 kHz WAV/FLAC,
    otherwise ffmpeg (phone recordings are usually m4a/webm/ogg)."""
    try:
        info = sf.info(path)
        if info.samplerate == SR:
            data, _ = sf.read(path, dtype="float32", always_2d=True)
            return data.mean(axis=1).astype(np.float32)
    except Exception:
        pass
    if not shutil.which("ffmpeg"):
        raise RuntimeError(f"ffmpeg is needed to decode {path} (install ffmpeg)")
    out = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(out, dtype=np.float32).copy()


def to_wav_bytes(samples: np.ndarray) -> bytes:
    """16-bit PCM WAV bytes, for cloud APIs."""
    import io

    buf = io.BytesIO()
    sf.write(buf, samples, SR, format="WAV", subtype="PCM_16")
    return buf.getvalue()
