"""Scoring: content word error rate and filler recall/precision."""
from __future__ import annotations

from dataclasses import dataclass, field

import jiwer

from .text import content_text, hyp_content_text, is_hesitation, verbatim_tokens


@dataclass
class FillerCounts:
    ref_fillers: int = 0  # filler tokens in the references
    hits: int = 0  # reference fillers the model kept
    hyp_fillers: int = 0  # hesitation tokens the model emitted
    hyp_hits: int = 0  # emitted hesitations that line up with a reference filler

    def add(self, other: "FillerCounts") -> None:
        self.ref_fillers += other.ref_fillers
        self.hits += other.hits
        self.hyp_fillers += other.hyp_fillers
        self.hyp_hits += other.hyp_hits

    @property
    def recall(self) -> float | None:
        return self.hits / self.ref_fillers if self.ref_fillers else None

    @property
    def precision(self) -> float | None:
        return self.hyp_hits / self.hyp_fillers if self.hyp_fillers else None


def filler_counts(reference: str, hypothesis: str) -> FillerCounts:
    ref, ref_flags = verbatim_tokens(reference)
    hyp, _ = verbatim_tokens(hypothesis.replace("{", "").replace("}", ""))
    out = FillerCounts(ref_fillers=sum(ref_flags), hyp_fillers=sum(1 for t in hyp if is_hesitation(t)))
    if not ref or not hyp:
        return out
    aligned = jiwer.process_words(" ".join(ref), " ".join(hyp)).alignments[0]
    for chunk in aligned:
        if chunk.type not in ("equal", "substitute"):
            continue
        for k in range(chunk.ref_end_idx - chunk.ref_start_idx):
            r_i, h_i = chunk.ref_start_idx + k, chunk.hyp_start_idx + k
            if not ref_flags[r_i]:
                continue
            r_tok, h_tok = ref[r_i], hyp[h_i]
            kept = (is_hesitation(r_tok) and is_hesitation(h_tok)) or r_tok == h_tok
            if kept:
                out.hits += 1
                if is_hesitation(h_tok):
                    out.hyp_hits += 1
    return out


@dataclass
class Score:
    n_utts: int = 0
    audio_s: float = 0.0
    decode_s: float = 0.0
    refs: list[str] = field(default_factory=list)
    hyps: list[str] = field(default_factory=list)
    fillers: FillerCounts = field(default_factory=FillerCounts)
    errors: int = 0

    def add(self, reference: str, hypothesis: str, audio_s: float, decode_s: float) -> None:
        self.n_utts += 1
        self.audio_s += audio_s
        self.decode_s += decode_s
        r = content_text(reference)
        if r:
            self.refs.append(r)
            self.hyps.append(hyp_content_text(hypothesis))
        self.fillers.add(filler_counts(reference, hypothesis))

    @property
    def wer(self) -> float | None:
        if not self.refs:
            return None
        return jiwer.wer(self.refs, self.hyps)

    @property
    def rtf(self) -> float | None:
        return self.decode_s / self.audio_s if self.audio_s else None

    def fillers_per_min(self) -> tuple[float, float]:
        mins = self.audio_s / 60 or 1
        return self.fillers.ref_fillers / mins, self.fillers.hyp_fillers / mins
