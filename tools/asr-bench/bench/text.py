"""Text normalisation and filler handling.

Reference transcript conventions (see data/own/README.md):
  * Hesitation fillers are written as heard: um, umm, uh, uhh, er, erm, ah, hmm, mm.
    They are always treated as fillers.
  * Discourse fillers that are also normal words are wrapped in braces so the
    harness knows they were fillers in this spot: {like}, {you know}, {basically}.
"""
from __future__ import annotations

import re

from whisper_normalizer.english import EnglishTextNormalizer

_NORMALIZER = EnglishTextNormalizer()

# Every spelling we treat as a hesitation filler (references and model output).
HESITATIONS = {
    "um", "umm", "ummm", "uhm", "uhmm", "hmm", "hmmm", "hm", "mm", "mmm", "mhm",
    "uh", "uhh", "uhhh", "ah", "ahh", "ahhh", "er", "err", "erm", "eh", "aa", "aah",
}

_BRACE = re.compile(r"\{([^}]*)\}")
_WORD = re.compile(r"[a-z0-9']+")


def verbatim_tokens(text: str) -> tuple[list[str], list[bool]]:
    """Lower-cased word tokens with fillers kept, plus a parallel flag list
    marking which reference tokens are fillers (hesitations or {braced})."""
    tokens: list[str] = []
    flags: list[bool] = []
    pos = 0
    for m in list(_BRACE.finditer(text)) + [None]:
        chunk = text[pos : m.start()] if m else text[pos:]
        for w in _WORD.findall(chunk.lower().replace("-", " ")):
            w = w.strip("'")
            if w:
                tokens.append(w)
                flags.append(w in HESITATIONS)
        if m:
            for w in _WORD.findall(m.group(1).lower()):
                tokens.append(w.strip("'"))
                flags.append(True)
            pos = m.end()
    return tokens, flags


def is_hesitation(token: str) -> bool:
    return token in HESITATIONS


def content_text(text: str) -> str:
    """Text for content WER: hesitations (um, uh...) removed, then Whisper's
    English normaliser (case, punctuation, numbers, British/American spelling).
    {Braced} discourse fillers stay in as ordinary words, because a model
    cannot know they were fillers; they only matter for filler recall."""
    toks, _ = verbatim_tokens(text.replace("{", "").replace("}", ""))
    return _NORMALIZER(" ".join(t for t in toks if t not in HESITATIONS)).strip()


hyp_content_text = content_text
