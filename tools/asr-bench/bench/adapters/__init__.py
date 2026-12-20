"""Every ASR option the harness can test. Each adapter turns 16 kHz mono
float32 audio into text. Selection happens only in REGISTRY."""
from __future__ import annotations

import importlib.util
import io
import json
import os
import urllib.request
import uuid
from dataclasses import dataclass, field

import numpy as np

from .. import fetch
from ..audio import to_wav_bytes
from ..vad import Splitter


@dataclass
class Adapter:
    key: str
    label: str
    where: str  # on-device / self-hosted / cloud API
    license: str
    threads: int = 4
    model_mb: float | None = None
    _splitter: Splitter | None = field(default=None, repr=False)

    def ready(self) -> tuple[bool, str]:
        return True, ""

    def load(self) -> None: ...

    def transcribe(self, audio: np.ndarray) -> str:
        raise NotImplementedError

    def split(self, audio: np.ndarray) -> list[np.ndarray]:
        if self._splitter is None:
            self._splitter = Splitter(str(fetch.sherpa_file("silero_vad.onnx")))
        return self._splitter.split(audio)


# ---------------------------------------------------------------- Whisper (ONNX)
class WhisperOnnx(Adapter):
    def __init__(self, key, label, where, size: str, prompt: str | None):
        super().__init__(key, label, where, "MIT (OpenAI Whisper weights)")
        self.size, self.prompt = size, prompt

    def load(self):
        from .whisper_ort import WhisperOrt

        d = fetch.sherpa_model(f"sherpa-onnx-whisper-{self.size}")
        self.model_mb = fetch.dir_size_mb(d, "*.int8.onnx")
        self.m = WhisperOrt(
            str(d / f"{self.size}-encoder.int8.onnx"),
            str(d / f"{self.size}-decoder.int8.onnx"),
            str(d / f"{self.size}-tokens.txt"),
            prompt=self.prompt,
            threads=self.threads,
        )

    def transcribe(self, audio):
        return self.m.transcribe(self.split(audio))


# ---------------------------------------------------------------- sherpa-onnx models
class SherpaOffline(Adapter):
    def __init__(self, key, label, where, license, package: str, kind: str, needs_split: bool):
        super().__init__(key, label, where, license)
        self.package, self.kind, self.needs_split = package, kind, needs_split

    def load(self):
        import sherpa_onnx

        d = fetch.sherpa_model(self.package)
        self.model_mb = fetch.dir_size_mb(d)
        if self.kind == "nemo_transducer":
            self.rec = sherpa_onnx.OfflineRecognizer.from_transducer(
                encoder=str(d / "encoder.int8.onnx"),
                decoder=str(d / "decoder.int8.onnx"),
                joiner=str(d / "joiner.int8.onnx"),
                tokens=str(d / "tokens.txt"),
                model_type="nemo_transducer",
                num_threads=self.threads,
            )
        elif self.kind == "moonshine":
            self.rec = sherpa_onnx.OfflineRecognizer.from_moonshine(
                preprocessor=str(d / "preprocess.onnx"),
                encoder=str(d / "encode.int8.onnx"),
                uncached_decoder=str(d / "uncached_decode.int8.onnx"),
                cached_decoder=str(d / "cached_decode.int8.onnx"),
                tokens=str(d / "tokens.txt"),
                num_threads=self.threads,
            )
        else:
            raise ValueError(self.kind)

    def _one(self, audio):
        s = self.rec.create_stream()
        s.accept_waveform(16000, audio)
        self.rec.decode_stream(s)
        return s.result.text.strip()

    def transcribe(self, audio):
        parts = self.split(audio) if self.needs_split else [audio]
        return " ".join(t for t in map(self._one, parts) if t)


# ---------------------------------------------------------------- production baseline
class FasterWhisper(Adapter):
    """Exactly what apps/api/scripts/transcribe.py runs today (plus an optional
    prompt). Needs the faster-whisper package and Hugging Face access to fetch
    the CTranslate2 model the first time."""

    def __init__(self, key, label, prompt: str | None):
        super().__init__(key, label, "self-hosted (current API server)", "MIT")
        self.prompt = prompt

    def ready(self):
        if importlib.util.find_spec("faster_whisper") is None:
            return False, "pip install faster-whisper"
        return True, ""

    def load(self):
        from faster_whisper import WhisperModel

        try:
            self.m = WhisperModel(os.environ.get("WHISPER_MODEL", "small"), device="cpu", compute_type="int8", cpu_threads=self.threads)
        except Exception as e:
            raise RuntimeError(f"could not get the model from Hugging Face ({type(e).__name__})") from e

    def transcribe(self, audio):
        segs, _ = self.m.transcribe(audio, word_timestamps=True, vad_filter=True, initial_prompt=self.prompt)
        return " ".join(s.text.strip() for s in segs)


# ---------------------------------------------------------------- cloud APIs
def _post(url: str, headers: dict, body: bytes, timeout: int = 120) -> dict:
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


class Groq(Adapter):
    """Groq's hosted Whisper, the same call as apps/api/.../providers/groq.ts."""

    def __init__(self, key, label, model: str, prompt: str | None):
        super().__init__(key, label, "cloud API (free plan)", "MIT weights, Groq terms")
        self.model, self.prompt = model, prompt

    def ready(self):
        return (True, "") if os.environ.get("GROQ_API_KEY") else (False, "set GROQ_API_KEY")

    def transcribe(self, audio):
        boundary = uuid.uuid4().hex
        fields = {"model": self.model, "response_format": "json", "language": "en", "temperature": "0"}
        if self.prompt:
            fields["prompt"] = self.prompt
        buf = io.BytesIO()
        for k, v in fields.items():
            buf.write(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
        buf.write(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode())
        buf.write(to_wav_bytes(audio))
        buf.write(f"\r\n--{boundary}--\r\n".encode())
        out = _post(
            "https://api.groq.com/openai/v1/audio/transcriptions",
            {"Authorization": f"Bearer {os.environ['GROQ_API_KEY']}", "Content-Type": f"multipart/form-data; boundary={boundary}"},
            buf.getvalue(),
        )
        return out.get("text", "").strip()


class Deepgram(Adapter):
    def __init__(self, key, label):
        super().__init__(key, label, "cloud API (free credit)", "proprietary")

    def ready(self):
        return (True, "") if os.environ.get("DEEPGRAM_API_KEY") else (False, "set DEEPGRAM_API_KEY")

    def transcribe(self, audio):
        out = _post(
            "https://api.deepgram.com/v1/listen?model=nova-3&language=en&filler_words=true&punctuate=true",
            {"Authorization": f"Token {os.environ['DEEPGRAM_API_KEY']}", "Content-Type": "audio/wav"},
            to_wav_bytes(audio),
        )
        return out["results"]["channels"][0]["alternatives"][0]["transcript"].strip()


def registry() -> dict[str, Adapter]:
    from .whisper_ort import FILLER_PROMPT

    items: list[Adapter] = [
        WhisperOnnx("whisper-small", "Whisper small (today's model)", "self-hosted or on-device", "small", None),
        WhisperOnnx("whisper-small-prompt", "Whisper small + filler prompt", "self-hosted or on-device", "small", FILLER_PROMPT),
        WhisperOnnx("whisper-turbo", "Whisper large-v3-turbo (Groq's model, run locally)", "cloud via Groq, or self-hosted", "turbo", None),
        WhisperOnnx("whisper-turbo-prompt", "Whisper large-v3-turbo + filler prompt", "cloud via Groq, or self-hosted", "turbo", FILLER_PROMPT),
        SherpaOffline(
            "parakeet-v2", "NVIDIA Parakeet TDT 0.6B v2", "on-device or self-hosted", "CC-BY-4.0",
            "sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8", "nemo_transducer", needs_split=False,
        ),
        SherpaOffline(
            "moonshine-base", "Moonshine base (English)", "on-device", "MIT",
            "sherpa-onnx-moonshine-base-en-int8", "moonshine", needs_split=True,
        ),
        FasterWhisper("faster-whisper-small", "faster-whisper small (exact production setup)", None),
        FasterWhisper("faster-whisper-small-prompt", "faster-whisper small + filler prompt", FILLER_PROMPT),
        Groq("groq-turbo", "Groq whisper-large-v3-turbo (API)", "whisper-large-v3-turbo", None),
        Deepgram("deepgram-nova3", "Deepgram Nova-3, filler_words=true (API)"),
    ]
    return {a.key: a for a in items}
