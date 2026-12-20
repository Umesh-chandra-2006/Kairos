"""Whisper (sherpa-onnx ONNX export) run directly with onnxruntime, so the
harness can pass an initial prompt. sherpa-onnx's own Whisper API has no prompt
option, and the prompt is the cheapest possible fix for dropped fillers: it is
one extra argument in apps/api/scripts/transcribe.py (`initial_prompt=`).

Greedy decoding, one 30-second window at a time. Long audio is split by the
VAD first (see bench/vad.py), like faster-whisper's vad_filter=True.
"""
from __future__ import annotations

import base64

import numpy as np
import onnxruntime as ort
import tiktoken

SR = 16000
N_FFT = 400
HOP = 160
N_FRAMES = 3000  # 30 s

# OpenAI's Whisper prompting guide uses this prompt to keep filler words.
FILLER_PROMPT = "Umm, let me think like, hmm... Okay, here's what I'm, like, thinking."

_PAT = r"""'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+"""


def _mel_filters(n_mels: int) -> np.ndarray:
    """librosa.filters.mel(sr=16000, n_fft=400, n_mels=n_mels) (Slaney), as Whisper uses."""

    def hz_to_mel(f):
        f = np.asanyarray(f, dtype=np.float64)
        f_sp = 200.0 / 3
        mels = f / f_sp
        min_log_hz, min_log_mel, logstep = 1000.0, 1000.0 / f_sp, np.log(6.4) / 27.0
        return np.where(f >= min_log_hz, min_log_mel + np.log(np.maximum(f, 1e-10) / min_log_hz) / logstep, mels)

    def mel_to_hz(m):
        m = np.asanyarray(m, dtype=np.float64)
        f_sp = 200.0 / 3
        freqs = f_sp * m
        min_log_hz, min_log_mel, logstep = 1000.0, 1000.0 / f_sp, np.log(6.4) / 27.0
        return np.where(m >= min_log_mel, min_log_hz * np.exp(logstep * (m - min_log_mel)), freqs)

    fftfreqs = np.linspace(0, SR / 2, 1 + N_FFT // 2)
    mel_f = mel_to_hz(np.linspace(hz_to_mel(0.0), hz_to_mel(SR / 2), n_mels + 2))
    fdiff = np.diff(mel_f)
    ramps = np.subtract.outer(mel_f, fftfreqs)
    weights = np.zeros((n_mels, len(fftfreqs)))
    for i in range(n_mels):
        lower = -ramps[i] / fdiff[i]
        upper = ramps[i + 2] / fdiff[i + 1]
        weights[i] = np.maximum(0, np.minimum(lower, upper))
    enorm = 2.0 / (mel_f[2 : n_mels + 2] - mel_f[:n_mels])
    weights *= enorm[:, None]
    return weights.astype(np.float32)


def log_mel(audio: np.ndarray, filters: np.ndarray) -> np.ndarray:
    """Whisper's log-Mel spectrogram for one window, padded to 30 s."""
    audio = np.concatenate([audio.astype(np.float32), np.zeros(SR * 30, dtype=np.float32)])
    padded = np.pad(audio, (N_FFT // 2, N_FFT // 2), mode="reflect")
    window = np.hanning(N_FFT + 1)[:-1].astype(np.float32)  # periodic Hann
    n = 1 + (len(padded) - N_FFT) // HOP
    idx = np.arange(N_FFT)[None, :] + HOP * np.arange(n)[:, None]
    frames = padded[idx] * window
    mag = np.abs(np.fft.rfft(frames, axis=1)) ** 2  # (n, 201)
    mag = mag[:-1]  # Whisper drops the last frame
    mel = filters @ mag.T  # (n_mels, n)
    log_spec = np.log10(np.maximum(mel, 1e-10))
    log_spec = np.maximum(log_spec, log_spec.max() - 8.0)
    log_spec = (log_spec + 4.0) / 4.0
    return log_spec[:, :N_FRAMES].astype(np.float32)


class WhisperOrt:
    def __init__(self, encoder: str, decoder: str, tokens: str, prompt: str | None = None, threads: int = 4):
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        opts.inter_op_num_threads = 1
        self.enc = ort.InferenceSession(encoder, opts, providers=["CPUExecutionProvider"])
        self.dec = ort.InferenceSession(decoder, opts, providers=["CPUExecutionProvider"])
        meta = self.enc.get_modelmeta().custom_metadata_map
        self.n_mels = int(meta["n_mels"])
        self.n_layer = int(meta["n_text_layer"])
        self.n_state = int(meta["n_text_state"])
        self.n_ctx = int(meta["n_text_ctx"])
        self.eot = int(meta["eot"])
        self.sot_prev = int(meta["sot_prev"])
        langs = dict(zip(meta["all_language_codes"].split(","), map(int, meta["all_language_tokens"].split(","))))
        self.sot_seq = [int(meta["sot"]), langs["en"], int(meta["transcribe"]), int(meta["no_timestamps"])]
        self.suppress = np.array([int(x) for x in meta["non_speech_tokens"].split(",")], dtype=np.int64)
        self.filters = _mel_filters(self.n_mels)

        ranks: dict[bytes, int] = {}
        with open(tokens, encoding="utf-8") as fh:
            for line in fh:
                parts = line.split()
                if len(parts) == 2:
                    ranks[base64.b64decode(parts[0])] = int(parts[1])
        self.id_to_bytes = {v: k for k, v in ranks.items()}
        enc = tiktoken.Encoding(name="whisper-local", pat_str=_PAT, mergeable_ranks=ranks, special_tokens={})
        self.prompt_ids: list[int] = []
        if prompt:
            ids = enc.encode(" " + prompt.strip())
            self.prompt_ids = ids[-(self.n_ctx // 2 - 1) :]

    def _decode_window(self, audio: np.ndarray) -> str:
        mel = log_mel(audio, self.filters)[None]
        cross_k, cross_v = self.enc.run(None, {"mel": mel})
        prefix = ([self.sot_prev] + self.prompt_ids if self.prompt_ids else []) + self.sot_seq
        k_cache = np.zeros((self.n_layer, 1, self.n_ctx, self.n_state), dtype=np.float32)
        v_cache = np.zeros_like(k_cache)
        tokens = np.array([prefix], dtype=np.int64)
        offset = 0
        out: list[int] = []
        max_new = min(224, self.n_ctx - len(prefix) - 1)
        for step in range(max_new):
            logits, k_cache, v_cache = self.dec.run(
                None,
                {
                    "tokens": tokens,
                    "in_n_layer_self_k_cache": k_cache,
                    "in_n_layer_self_v_cache": v_cache,
                    "n_layer_cross_k": cross_k,
                    "n_layer_cross_v": cross_v,
                    "offset": np.array([offset], dtype=np.int64),
                },
            )
            offset += tokens.shape[1]
            last = logits[0, -1].astype(np.float32)
            last[self.suppress] = -np.inf
            last[self.eot + 1 :] = -np.inf  # no special or timestamp tokens
            if step == 0:
                last[self.eot] = -np.inf  # never stop before saying anything
                last[220] = -np.inf  # blank at the start
            nxt = int(np.argmax(last))
            if nxt == self.eot:
                break
            out.append(nxt)
            period = _loop_period(out)
            if period:
                del out[len(out) - 2 * period :]  # keep a single copy of the repeated span
                break
            tokens = np.array([[nxt]], dtype=np.int64)
        return b"".join(self.id_to_bytes.get(t, b"") for t in out).decode("utf-8", errors="ignore").strip()

    def transcribe(self, segments: list[np.ndarray]) -> str:
        return " ".join(t for t in (self._decode_window(s) for s in segments) if t)


def _loop_period(ids: list[int], repeats: int = 3, max_period: int = 40) -> int:
    """Greedy Whisper decoding can get stuck repeating a phrase. Return the
    period if the last `repeats` spans of that length are identical, else 0.
    (faster-whisper avoids this with beam search and temperature fallback.)"""
    for p in range(1, max_period + 1):
        if len(ids) < p * repeats:
            break
        tail = ids[-p:]
        if all(ids[len(ids) - p * (k + 1) : len(ids) - p * k] == tail for k in range(1, repeats)):
            return p
    return 0
