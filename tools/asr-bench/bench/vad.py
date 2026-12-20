"""Split long recordings into speech segments with Silero VAD (sherpa-onnx),
the same idea as faster-whisper's vad_filter=True. Whisper and Moonshine only
take ~30 s at a time, so a 90-second rep must be split for them."""
from __future__ import annotations

import numpy as np
import sherpa_onnx

SR = 16000
SHORT_ENOUGH_S = 28.0


class Splitter:
    def __init__(self, model_path: str, max_segment_s: float = 20.0):
        cfg = sherpa_onnx.VadModelConfig()
        cfg.silero_vad.model = model_path
        cfg.silero_vad.min_silence_duration = 0.3
        cfg.silero_vad.min_speech_duration = 0.25
        cfg.silero_vad.max_speech_duration = max_segment_s
        cfg.silero_vad.threshold = 0.5
        cfg.sample_rate = SR
        cfg.num_threads = 1
        self.cfg = cfg
        self.window = cfg.silero_vad.window_size

    def split(self, audio: np.ndarray) -> list[np.ndarray]:
        if len(audio) / SR <= SHORT_ENOUGH_S:
            return [audio]
        vad = sherpa_onnx.VoiceActivityDetector(self.cfg, buffer_size_in_seconds=len(audio) / SR + 5)
        segs: list[np.ndarray] = []
        for i in range(0, len(audio), self.window):
            vad.accept_waveform(audio[i : i + self.window])
            while not vad.empty():
                segs.append(np.array(vad.front.samples, dtype=np.float32))
                vad.pop()
        vad.flush()
        while not vad.empty():
            segs.append(np.array(vad.front.samples, dtype=np.float32))
            vad.pop()
        return segs or [audio]
