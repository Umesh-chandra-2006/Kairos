"""Test sets.

nptel  Indian-English lecture speech: AI4Bharat NPTEL2020 Pure-Set, 1,000 clips
       whose transcripts AI4Bharat corrected by hand. The default run uses a
       fixed sample of 150 clips that always includes every clip whose
       transcript marks a filler (um, uh, ah...). --full uses all 1,000.
own    Your recordings in data/own/: audio + same-name .txt reference.
"""
from __future__ import annotations

import random
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from . import fetch
from .audio import SR, load
from .text import verbatim_tokens

OWN_DIR = fetch.ROOT / "data" / "own"
AUDIO_EXT = {".wav", ".m4a", ".mp3", ".webm", ".ogg", ".opus", ".flac", ".aac", ".3gp", ".mp4"}


@dataclass
class Item:
    id: str
    audio: Path
    reference: str


def nptel(full: bool = False, n: int = 150, seed: int = 7) -> list[Item]:
    d = fetch.nptel_dir()
    items = []
    for txt in sorted((d / "corrected_txt").glob("*.txt")):
        wav = d / "wav" / (txt.stem + ".wav")
        ref = txt.read_text(encoding="utf-8").strip()
        if wav.exists() and ref:
            items.append(Item(txt.stem[:12], wav, ref))
    if full:
        return items
    with_fillers = [it for it in items if any(verbatim_tokens(it.reference)[1])]
    rest = [it for it in items if it not in with_fillers]
    random.Random(seed).shuffle(rest)
    return with_fillers + rest[: max(0, n - len(with_fillers))]


def own() -> list[Item]:
    items = []
    for f in sorted(OWN_DIR.iterdir()) if OWN_DIR.exists() else []:
        if f.suffix.lower() in AUDIO_EXT:
            ref = f.with_suffix(".txt")
            if ref.exists():
                items.append(Item(f.stem, f, ref.read_text(encoding="utf-8").strip()))
            else:
                print(f"  skipping {f.name}: no {ref.name} next to it")
    return items


def rep_90s(seed: int = 11) -> np.ndarray:
    """A 90-second 'daily rep' for timing: NPTEL clips joined with short gaps.
    Timing only; it is not scored."""
    cache = fetch.CACHE / "rep90.npy"
    if cache.exists():
        return np.load(cache)
    clips = nptel(full=True)
    random.Random(seed).shuffle(clips)
    parts, total = [], 0
    gap = np.zeros(int(0.4 * SR), dtype=np.float32)
    for it in clips:
        a = load(str(it.audio))
        parts += [a, gap]
        total += len(a) + len(gap)
        if total >= 90 * SR:
            break
    rep = np.concatenate(parts)[: 90 * SR].astype(np.float32)
    np.save(cache, rep)
    return rep
