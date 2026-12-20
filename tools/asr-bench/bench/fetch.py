"""Downloads, cached under tools/asr-bench/.cache (git-ignored).

Everything comes from GitHub release assets, so the harness needs no account
and no Hugging Face access:
  * models: k2-fsa/sherpa-onnx "asr-models" release (ONNX exports that also run
    on Android through sherpa-onnx's Android library)
  * data:   AI4Bharat NPTEL2020 Pure-Set release
"""
from __future__ import annotations

import os
import shutil
import sys
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(os.environ.get("ASR_BENCH_CACHE", ROOT / ".cache"))

SHERPA = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"
NPTEL = "https://github.com/AI4Bharat/NPTEL2020-Indian-English-Speech-Dataset/releases/download/v0.1/nptel-pure-set.tar.gz"


def _download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"  downloading {url}", file=sys.stderr, flush=True)
    with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as fh:
        shutil.copyfileobj(r, fh, length=1 << 20)
    tmp.replace(dest)


def _safe_extract(archive: Path, into: Path) -> None:
    with tarfile.open(archive) as tf:
        base = into.resolve()
        for m in tf.getmembers():
            target = (into / m.name).resolve()
            if not str(target).startswith(str(base)) or m.issym() or m.islnk():
                raise RuntimeError(f"unsafe path in {archive.name}: {m.name}")
        tf.extractall(into)


def sherpa_model(name: str) -> Path:
    """Directory of an extracted sherpa-onnx model package."""
    d = CACHE / "models" / name
    if d.exists():
        return d
    arc = CACHE / "models" / f"{name}.tar.bz2"
    _download(SHERPA + f"{name}.tar.bz2", arc)
    _safe_extract(arc, CACHE / "models")
    arc.unlink()
    return d


def sherpa_file(name: str) -> Path:
    p = CACHE / "models" / name
    if not p.exists():
        _download(SHERPA + name, p)
    return p


def nptel_dir() -> Path:
    d = CACHE / "data" / "nptel-pure"
    if d.exists():
        return d
    arc = CACHE / "data" / "nptel-pure-set.tar.gz"
    _download(NPTEL, arc)
    _safe_extract(arc, CACHE / "data")
    arc.unlink()
    return d


def dir_size_mb(path: Path, pattern: str = "*.onnx") -> float:
    return sum(p.stat().st_size for p in path.glob(pattern)) / 1e6
