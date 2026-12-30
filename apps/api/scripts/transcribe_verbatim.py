"""Word-for-word speech-to-text for Kairos: keeps um, uh, repeats and false starts.

Usage: python transcribe_verbatim.py <audio-path> [--mode verbatim|clean]
       python transcribe_verbatim.py --download        (fetch the models, about 1.1 GB, once)
       python transcribe_verbatim.py --serve           (worker mode, used by the API)

Prints the same JSON as transcribe.py, and speaks the same --serve protocol: one
{"ready": true} line, then one JSON answer per JSON request line.

Three free models. The first two are downloaded once from the sherpa-onnx release on GitHub:
  1. Cohere Transcribe 2.0 Nano (Apache-2.0) writes down what was said. It has a
     word-for-word setting, which is the point: Whisper drops fillers.
  2. NVIDIA FastConformer CTC (CC-BY-4.0, credit NVIDIA) says when each word was
     said. Cohere's exported model gives no times, and Kairos measures pace and
     pauses from them.
  3. Whisper base (MIT), through faster-whisper, only names the language. Cohere is
     told to write English whatever it hears, so it cannot tell us.

Needs: pip install numpy onnxruntime kaldi-native-fbank av faster-whisper
CPU only.
Exit code 2 means a Python package is missing, as in transcribe.py.
"""
from __future__ import annotations

import argparse
import functools
import json
import os
import re
import sys
import tarfile
import tempfile
import time
import urllib.request
from pathlib import Path

try:
    import av
    import kaldi_native_fbank as knf
    import numpy as np
    import onnxruntime as ort
    from faster_whisper import WhisperModel
except ImportError as e:
    print(f"{e.name} is not installed (pip install numpy onnxruntime kaldi-native-fbank av faster-whisper)", file=sys.stderr)
    raise SystemExit(2)

SR = 16000
# Answers are capped at 90 seconds; anything past 95 is not transcribed (as in transcribe.py).
MAX_SECONDS = 95
LANGUAGE_MODEL = "base"
MODELS = Path(os.environ.get("KAIROS_ASR_MODELS") or Path.home() / ".cache" / "kairos-asr")
RELEASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"
WORDS = "sherpa-onnx-cohere-transcribe-2.0-nano-int8"
TIMES = "sherpa-onnx-nemo-fast-conformer-ctc-en-24500-int8"
THREADS = min(4, os.cpu_count() or 1)  # --threads changes it


# ---------------------------------------------------------------- files
def model(name: str) -> Path:
    folder = MODELS / name
    if folder.exists():
        return folder
    MODELS.mkdir(parents=True, exist_ok=True)
    print(f"downloading {name}", file=sys.stderr, flush=True)
    with tempfile.TemporaryDirectory(dir=MODELS) as tmp:
        with urllib.request.urlopen(f"{RELEASE}{name}.tar.bz2", timeout=120) as r, tarfile.open(fileobj=r, mode="r|bz2") as tf:
            # extractall(filter="data") needs Python 3.11.4; the server image has 3.11.2.
            for item in tf:
                if not (item.isfile() or item.isdir()) or item.name.startswith("/") or ".." in Path(item.name).parts:
                    raise RuntimeError(f"unexpected entry in {name}: {item.name}")
                tf.extract(item, tmp)
        try:
            (Path(tmp) / name).rename(folder)
        except OSError:  # another process finished the same download first
            if not folder.exists():
                raise
    return folder


def session(path: Path) -> ort.InferenceSession:
    o = ort.SessionOptions()
    o.intra_op_num_threads, o.log_severity_level = THREADS, 3
    o.enable_cpu_mem_arena = False  # as fast, and 650 MB less after a few reps of different lengths
    return ort.InferenceSession(str(path), o, providers=["CPUExecutionProvider"])


def tokens(folder: Path) -> list[str]:
    rows = [line.rsplit(" ", 1) for line in (folder / "tokens.txt").read_text(encoding="utf-8").splitlines() if line]
    out = [""] * len(rows)
    for token, n in rows:
        out[int(n)] = token
    return out


# ---------------------------------------------------------------- sound
def load(path: str) -> np.ndarray:
    """Any format ffmpeg reads, as 16 kHz mono between -1 and 1. Reading stops at
    MAX_SECONDS: a small file can hold hours."""
    with av.open(path) as box:
        to = av.AudioResampler(format="s16", layout="mono", rate=SR)
        parts, size = [], 0
        for frame in box.decode(audio=0):
            for f in to.resample(frame):
                parts.append(f.to_ndarray())
                size += parts[-1].size
            if size >= MAX_SECONDS * SR:
                break
        parts += [f.to_ndarray() for f in to.resample(None)]
    if not parts:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate([p.reshape(-1) for p in parts])[: MAX_SECONDS * SR].astype(np.float32) / 32768


def loudness(audio: np.ndarray) -> np.ndarray:
    """Decibels in 10 ms steps, smoothed over 30 ms."""
    n = len(audio) // 160
    if n == 0:
        return np.full(1, -100.0)
    power = (audio[: n * 160].reshape(n, 160) ** 2).mean(axis=1)
    power = np.convolve(np.pad(power, 1, mode="edge"), np.ones(3) / 3, mode="valid")
    return 10 * np.log10(power + 1e-10)


def cut(audio: np.ndarray, db: np.ndarray, longest: float = 25.0) -> list[tuple[int, int]]:
    """Pieces of at most `longest` seconds, each cut at the quietest quarter second
    in its last 10 seconds, so no word is split."""
    out, start = [], 0
    calm = np.convolve(np.pad(db, 12, mode="edge"), np.ones(25) / 25, mode="valid")
    while len(audio) - start > longest * SR:
        a, b = start // 160 + int((longest - 10) * 100), start // 160 + int(longest * 100)
        end = (a + int(calm[a:b].argmin())) * 160
        out.append((start, end))
        start = end
    return [*out, (start, len(audio))]


def mel(audio: np.ndarray, bins: int) -> np.ndarray | None:
    """Log-mel features, each bin scaled to mean 0 and variance 1, as NVIDIA's NeMo makes them."""
    o = knf.NemoFbankOptions()
    o.samp_freq, o.num_mel_bins, o.high_freq = SR, bins, 8000
    bank = knf.OnlineNemoFbank(o)
    bank.accept_waveform(SR, audio.tolist())
    bank.input_finished()
    if bank.num_frames_ready < 10:
        return None
    x, _ = bank.get_frames(0, bank.num_frames_ready, is_final=True)
    x = x - x[0]
    x = (x - x.mean(axis=0)) / (x.std(axis=0, ddof=1) + 1e-5)
    return x.T[None].astype(np.float32)


# ---------------------------------------------------------------- what was said
class Words:
    """Follows sherpa-onnx's scripts/cohere_transcribe/v2/test_onnx.py (Apache-2.0)."""

    END = 3
    BYTE = re.compile(r"<0x([0-9A-Fa-f]{2})>")

    def __init__(self, mode: str):
        d = model(WORDS)
        self.enc, self.dec = session(d / "cohere-encoder.int8.onnx"), session(d / "cohere-decoder.int8.onnx")
        self.table = tokens(d)
        prompt = ["\u2581", "<|startofcontext|>", "<|startoftranscript|>", "<|pnc|>", f"<|{mode}|>", "<|en|>"]
        self.prompt = [self.table.index(t) for t in prompt]
        self.cache = tuple(n if isinstance(n, int) else 1 for n in self.dec.get_inputs()[1].shape)

    def __call__(self, audio: np.ndarray) -> tuple[list[str], list[float]]:
        """The words, and how sure the model was of each (0..1)."""
        x = mel(audio, 128)
        if x is None:
            return [], []
        cross_k, cross_v = self.enc.run(None, {self.enc.get_inputs()[0].name: x})
        k = v = np.zeros(self.cache, dtype=np.float32)
        feed, at, out, sure = self.prompt, 0, [], []
        for _ in range(min(self.cache[3] - len(self.prompt), max(32, int(x.shape[2] * 0.12)))):
            logits, k, v = self.dec.run(None, {
                "tokens": np.array([feed], dtype=np.int64), "in_n_layer_self_k_cache": k, "in_n_layer_self_v_cache": v,
                "n_layer_cross_k": cross_k, "n_layer_cross_v": cross_v, "offset": np.array(at, dtype=np.int64),
            })
            at += len(feed)
            row = logits[0, -1].astype(np.float64)
            best = int(row.argmax())
            if best == self.END:
                break
            out.append(best)
            sure.append(float(1 / np.exp(row - row[best]).sum()))  # softmax
            feed = [best]
        words = self.text(out).split()
        return words, self.per_word(out, sure, len(words))

    def per_word(self, ids: list[int], sure: list[float], n: int) -> list[float]:
        groups: list[list[float]] = []
        for i, p in zip(ids, sure):
            t = self.table[i]
            if t.startswith("<|") and t.endswith("|>"):
                continue
            if t.startswith("\u2581") or not groups:
                groups.append([])
            groups[-1].append(p)
        if len(groups) != n:  # an unusual spelling: give every word the average
            return [float(np.mean(sure))] * n
        return [float(np.mean(g)) for g in groups]

    def text(self, ids: list[int]) -> str:
        s = "".join(t for t in (self.table[i] for i in ids) if not (t.startswith("<|") and t.endswith("|>")))
        raw, at = bytearray(), 0
        for m in self.BYTE.finditer(s):  # rare characters arrive one byte at a time
            raw += s[at : m.start()].encode() + bytes([int(m[1], 16)])
            at = m.end()
        return (raw + s[at:].encode()).decode(errors="replace").replace("\u2581", " ").strip()


# ---------------------------------------------------------------- when it was said
ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split()


def spoken(n: int) -> str:
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + (ONES[n % 10] if n % 10 else "")
    if n < 1000:
        return ONES[n // 100] + "hundred" + (spoken(n % 100) if n % 100 else "")
    if n < 10000:
        return spoken(n // 1000) + "thousand" + (spoken(n % 1000) if n % 1000 else "")
    return "".join(ONES[int(d)] for d in str(n))


def sounds(word: str) -> str:
    """A word as the timing model would spell it: letters only, numbers in words."""
    word = re.sub(r"(?<=\d),(?=\d{3})", "", word.lower()).replace("%", "percent").replace("&", "and").replace("\u2019", "'")
    return re.sub(r"[^a-z']", "", re.sub(r"\d+", lambda m: spoken(int(m[0])) if len(m[0]) < 7 else "", word)).strip("'")


class Times:
    """Forced alignment: given the words, the most likely frames for each, over every
    way the model could spell them."""

    STEP = 0.08  # seconds a frame of the model covers

    def __init__(self):
        d = model(TIMES)
        self.net = session(d / "model.int8.onnx")
        table = tokens(d)
        self.table = table
        self.blank = len(table) - 1
        self.spell: dict[str, list[tuple[str, int]]] = {}
        for i, t in enumerate(table[1:-1], 1):
            if t not in ",.?":
                self.spell.setdefault(t[0].lower(), []).append((t.lower(), i))

    def hear(self, audio: np.ndarray) -> np.ndarray | None:
        """The model's own view of the sound: how likely each letter group is in each frame."""
        x = mel(audio, 80)
        if x is None:
            return None
        return self.net.run(None, {"audio_signal": x, "length": np.array([x.shape[2]], dtype=np.int64)})[0][0]

    def letters(self, lp: np.ndarray) -> list[float]:
        """Seconds at which it hears a letter by itself, without being told the words."""
        best = lp.argmax(axis=1)
        new = np.flatnonzero((best != self.blank) & (best != np.append(-1, best[:-1])))
        return [float(i * self.STEP) for i in new if self.table[best[i]] not in ",.?"]

    def __call__(self, lp: np.ndarray | None, words: list[str]) -> list[tuple[float, float, float]] | None:
        """(start, end, confidence) for each word, or None if they do not fit the sound."""
        said = [sounds(w) for w in words]
        text = "".join(f"\u2581{s}" for s in said)
        if lp is None or not any(said):
            return None
        edges = sorted(((p + len(t), p, i) for p in range(len(text)) for t, i in self.spell.get(text[p], ()) if text.startswith(t, p)))
        dst, src, tok = (np.array(c) for c in zip(*edges))
        ends, first = np.unique(dst, return_index=True)
        T, E, P = len(lp), len(edges), len(text) + 1
        NO = -1e9
        blank, here = np.full(P, NO), np.full(E, NO)
        blank[0] = 0.0
        best, which = np.full(P, NO), np.zeros(P, dtype=np.int32)
        from_e, from_b, top = np.zeros((T, E), dtype=np.int8), np.zeros((T, P), dtype=bool), np.zeros((T, P), dtype=np.int32)
        for t in range(T):
            top[t] = which
            enter_b = blank[src]
            enter_e = np.where(tok[which[src]] == tok, NO, best[src])  # the same letter twice needs a gap between
            options = np.stack([here, enter_b, enter_e])
            pick = options.argmax(axis=0)
            from_e[t] = pick
            from_b[t] = best > blank
            blank = np.maximum(blank, best) + lp[t, self.blank]
            here = options[pick, np.arange(E)] + lp[t, tok]
            best = np.full(P, NO)
            best[ends] = np.maximum.reduceat(here, first)
            hit = np.flatnonzero(here == best[dst])
            which = np.zeros(P, dtype=np.int32)
            which[dst[hit]] = hit
        last = P - 1
        if max(best[last], blank[last]) < NO / 2:
            return None  # more letters than frames: nobody speaks that fast
        # walk back from the end
        spans: list[tuple[int, int, int]] = []  # (edge, first frame, last frame)
        in_blank, p, e, stop = blank[last] >= best[last], last, int(which[last]), T - 1
        for t in range(T - 1, -1, -1):
            if in_blank:
                if from_b[t, p]:
                    in_blank, e, stop = False, int(top[t, p]), t - 1
            else:
                how = from_e[t, e]
                if how:
                    spans.append((e, t, stop))
                    p = int(src[e])
                    if how == 1:
                        in_blank = True
                    else:
                        e, stop = int(top[t, p]), t - 1
        spans.reverse()
        starts = np.cumsum([0] + [len(s) + 1 for s in said])
        out: list[tuple[float, float, float] | None] = [None] * len(words)
        for i in range(len(words)):
            mine = [(a, b, float(lp[a, tok[e]])) for e, a, b in spans if starts[i] <= src[e] < starts[i + 1] and dst[e] > starts[i] + 1]
            if mine:
                out[i] = (mine[0][0] * self.STEP, (mine[-1][1] + 1) * self.STEP, float(np.exp(np.mean([s for *_, s in mine]))))
        return fill(out, T * self.STEP)


def fill(spans: list, total: float) -> list[tuple[float, float, float]]:
    """Words with no letters to time (a lone symbol) get a sliver after the word before."""
    at = 0.0
    out = []
    for s in spans:
        s = s or (at, min(at + 0.05, total), 0.0)
        out.append(s)
        at = s[1]
    return out


def tidy(spans: list[tuple[float, float, float]], db: np.ndarray, offset: float) -> list[tuple[float, float, float]]:
    """The model marks a word near its middle. Stretch each to where the voice starts
    and stops, so that the gaps that are left are real silence."""
    quiet, loud = np.percentile(db, 10), np.percentile(db, 95)
    voiced = db > quiet + max(6.0, 0.3 * (loud - quiet))
    at = lambda s: int(min(max(0.0, s) * 100, len(voiced) - 1))
    out = []
    for i, (a, b, c) in enumerate(spans):
        a, b = a + offset, b + offset
        floor = out[-1][1] if out else 0.0
        ceiling = spans[i + 1][0] + offset if i + 1 < len(spans) else len(voiced) / 100
        k, low = at(a), at(max(floor, a - 0.3))
        while k > low and voiced[k - 1]:
            k -= 1
        a = max(floor, min(a, k / 100))
        k, high = at(b), at(min(ceiling, b + 0.6))
        while k < high and voiced[k]:
            k += 1
        b = min(max(b, k / 100), max(ceiling, a + 0.02))
        out.append((a, max(b, a + 0.02), c))
    return out


# ---------------------------------------------------------------- voice without words
def voice(audio: np.ndarray) -> np.ndarray:
    """For each 10 ms: is this a voice holding a tone? The sound must repeat itself (a pitch of
    70 to 450 Hz), be well above the background, and sit mostly below 1 kHz: breath and hiss do not."""
    size, step, points = 640, 160, 2048
    n = (len(audio) - size) // step
    if n < 1:
        return np.zeros(0, dtype=bool)
    window = np.hanning(size)
    shape = np.fft.irfft(np.abs(np.fft.rfft(window, points)) ** 2)[:260]
    hz = np.fft.rfftfreq(points, 1 / SR)
    low, high = (hz > 70) & (hz < 1000), (hz > 1000) & (hz < 4000)
    a, b = SR // 450, SR // 70
    db, out = np.empty(n), np.empty(n, dtype=bool)
    for at in range(0, n, 1000):  # in parts, to keep memory low
        rows = np.arange(at, min(at + 1000, n))
        x = audio[rows[:, None] * step + np.arange(size)]
        x = x - x.mean(axis=1, keepdims=True)
        db[rows] = 10 * np.log10((x**2).mean(axis=1) + 1e-10)
        power = np.abs(np.fft.rfft(x * window, points, axis=1)) ** 2
        same = np.fft.irfft(power, axis=1)[:, :260]
        same = (same / (same[:, :1] + 1e-12) / (shape / shape[0]))[:, a : b + 1]
        top = same.max(axis=1, keepdims=True)
        mid = same[:, 1:-1]
        pitched = ((mid >= same[:, :-2]) & (mid >= same[:, 2:]) & (mid > 0.9 * top)).any(axis=1) & (top[:, 0] > 0.6)
        out[rows] = pitched & (power[:, high].sum(axis=1) < 10**-0.6 * power[:, low].sum(axis=1))
    quiet, loud = np.percentile(db, 10), np.percentile(db, 95)
    return out & (db > quiet + max(6.0, 0.3 * (loud - quiet)))


def wordless(audio: np.ndarray, letters: list[float]) -> dict | None:
    """The longest unbroken stretch of voice in which the timing model hears no letters: humming, a
    tune or another sound that is not words. Gaps under a fifth of a second do not break it.
    The words themselves are no help: the first model writes words for a hum too."""
    tone = voice(audio)
    near = np.zeros(len(tone), dtype=bool)
    for t in letters:
        near[max(0, int((t - 0.3) * 100)) : max(0, int((t + 0.45) * 100))] = True
    best, start, size, gap = (0, 0), 0, 0, 0
    for i in range(len(tone)):
        if near[i] or gap >= 20:
            size = gap = 0
        if tone[i] and not near[i]:
            start, size, gap = start if size else i, size + 1, 0
            best = max(best, (size, -start))
        elif size:
            gap += 1
    return {"startMs": -best[1] * 10, "ms": best[0] * 10} if best[0] >= 30 else None


# ---------------------------------------------------------------- all of it
Words, Times = functools.cache(Words), functools.cache(Times)  # load once, however many reps follow


@functools.cache
def listener() -> WhisperModel:
    return WhisperModel(LANGUAGE_MODEL, device="cpu", compute_type="int8", cpu_threads=THREADS)


def heard(audio: np.ndarray) -> tuple[str, float, float]:
    """The language, how sure the detector is, and how likely English is."""
    if len(audio) < SR // 2:
        return "unknown", 0.0, 0.0
    language, sure, every = listener().detect_language(audio)
    return language or "unknown", round(float(sure), 4), round(float(dict(every).get("en", 0.0)), 4)


def transcribe(path: str, mode: str = "verbatim") -> dict:
    audio = load(path)
    language, language_sure, english = heard(audio)
    db = loudness(audio)
    words, segments, letters = [], [], []
    timed = True
    for start, end in cut(audio, db):
        part = audio[start:end]
        if (loudness(part) > -55).sum() < 20:  # under a fifth of a second of sound: a silent
            continue  # room or one click, where the model would make words up
        offset, length = start / SR, (end - start) / SR
        lp = Times().hear(part)
        if lp is not None:
            letters += [offset + t for t in Times().letters(lp)]
        said, sure = Words(mode)(part)
        if not said:
            continue
        spans = Times()(lp, said)
        if spans is None:  # share the time out by length: good for the order of words, not for measuring
            timed = False
            size = np.cumsum([0] + [len(w) + 1 for w in said]) / sum(len(w) + 1 for w in said) * length
            spans = [(float(size[i]), float(size[i + 1]), 0.0) for i in range(len(said))]
        # Confidence is about the words, as Whisper's is. The timing model's own score is no
        # use here: light background noise halves it while the words stay right.
        for w, c, (a, b, _) in zip(said, sure, tidy(spans, db, offset)):
            words.append({"word": w, "startMs": round(a * 1000), "endMs": round(b * 1000), "confidence": round(c, 3)})
        segments.append({"startMs": words[-len(said)]["startMs"], "endMs": words[-1]["endMs"], "text": " ".join(said)})
    return {
        "transcript": " ".join(s["text"] for s in segments),
        "language": language,
        "languageProbability": language_sure,
        "englishProbability": english,
        "durationMs": round(len(audio) / SR * 1000),
        "words": words,
        "timed": timed,
        "wordless": wordless(audio, letters),
        "segments": segments,
    }


def write(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def serve(mode: str) -> int:
    started = time.time()
    listener(), Words(mode), Times()  # this order: on Windows the Whisper model hung when it was loaded last
    write({"ready": True, "model": WORDS, "loadMs": int((time.time() - started) * 1000)})
    for line in sys.stdin:
        if not line.strip():
            continue
        request_id = None
        try:
            request = json.loads(line)
            request_id = request.get("id")
            write({"id": request_id, "ok": True, "result": transcribe(request["path"], mode)})
        except Exception as err:  # one bad file must not stop the worker
            write({"id": request_id, "ok": False, "error": f"{type(err).__name__}: {err}"[:500]})
    return 0


def main() -> int:
    global THREADS
    ap = argparse.ArgumentParser()
    ap.add_argument("audio_path", nargs="?")
    ap.add_argument("--mode", choices=["verbatim", "clean"], default="verbatim")
    ap.add_argument("--download", action="store_true", help="fetch the models and stop")
    ap.add_argument("--serve", action="store_true", help="load once, then answer requests on stdin")
    ap.add_argument("--threads", type=int, default=0, help="0: up to 4")
    args = ap.parse_args()
    THREADS = args.threads if args.threads > 0 else THREADS
    if args.download:
        model(WORDS), model(TIMES), listener()
        return 0
    if args.serve:
        return serve(args.mode)
    if not args.audio_path:
        ap.error("audio_path is needed")
    print(json.dumps(transcribe(args.audio_path, args.mode), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
