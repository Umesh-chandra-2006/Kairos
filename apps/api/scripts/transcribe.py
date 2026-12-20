"""faster-whisper bridge for the Kairos LocalWhisperProvider.

Two modes:

  python transcribe.py <audio-path> [--model small] [--threads 0]
      Transcribes one file and prints one JSON result (for manual checks).

  python transcribe.py --serve [--model small] [--threads 0]
      Worker mode, used by the API. Loads the model once, prints
      {"ready": true, ...} on one line, then reads one JSON request per line
      on stdin ({"id": "...", "path": "..."}) and answers each with one line
      on stdout ({"id": "...", "ok": true, "result": {...}} or
      {"id": "...", "ok": false, "error": "..."}). One request at a time.

A result is:
  { "transcript": str, "language": str, "languageProbability": float,
    "englishProbability": float, "durationMs": int,
    "words": [{word, startMs, endMs, confidence}] }

"language" is the language the detector heard, with its probability. The
words are always transcribed as English: Whisper sometimes hears Indian
English as Hindi, and transcribing in the detected language would then turn
a good English answer into Hindi text. The API decides from the detector's
probability whether the answer was really in another language.

Exits with code 2 and a message on stderr if faster-whisper is unavailable.
Word-level timestamps are mandatory: deterministic delivery stats are
computed from them downstream.
"""
import argparse
import json
import sys
import time

SAMPLE_RATE = 16000
# Answers are capped at 90 seconds; anything past 95 is not transcribed.
MAX_SECONDS = 95


def load_model(name, threads):
    from faster_whisper import WhisperModel

    # int8 keeps CPU-only laptops and small servers viable.
    return WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=max(0, threads))


def transcribe(model, audio_path):
    from faster_whisper import decode_audio

    audio = decode_audio(audio_path, sampling_rate=SAMPLE_RATE)
    audio = audio[: MAX_SECONDS * SAMPLE_RATE]
    duration_ms = int(len(audio) * 1000 / SAMPLE_RATE)
    if len(audio) < SAMPLE_RATE // 2:
        # Under half a second: nothing to detect or transcribe.
        return {
            "transcript": "",
            "language": "unknown",
            "languageProbability": 0.0,
            "englishProbability": 0.0,
            "durationMs": duration_ms,
            "words": [],
        }

    language, probability, all_probs = model.detect_language(audio)
    english = next((p for code, p in all_probs if code == "en"), 0.0)

    # No VAD filter: it removes silence and would hide the long pauses that
    # delivery stats must count.
    segments, _info = model.transcribe(
        audio,
        language="en",
        word_timestamps=True,
        vad_filter=False,
        condition_on_previous_text=False,
    )
    words = []
    for segment in segments:
        for w in segment.words or []:
            word = w.word.strip()
            if not word:
                continue
            words.append(
                {
                    "word": word,
                    "startMs": int(w.start * 1000),
                    "endMs": int(w.end * 1000),
                    # w.probability is already a 0..1 probability.
                    "confidence": max(0.0, min(1.0, float(w.probability))),
                }
            )
    return {
        "transcript": " ".join(w["word"] for w in words),
        "language": language or "unknown",
        "languageProbability": round(float(probability), 4),
        "englishProbability": round(float(english), 4),
        "durationMs": duration_ms,
        "words": words,
    }


def write(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def serve(model_name, threads):
    started = time.time()
    model = load_model(model_name, threads)
    write({"ready": True, "model": model_name, "loadMs": int((time.time() - started) * 1000)})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request_id = None
        try:
            request = json.loads(line)
            request_id = request.get("id")
            write({"id": request_id, "ok": True, "result": transcribe(model, request["path"])})
        except Exception as err:  # one bad file must not stop the worker
            write({"id": request_id, "ok": False, "error": f"{type(err).__name__}: {err}"[:500]})
    return 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("audio_path", nargs="?")
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--model", default="small")
    parser.add_argument("--threads", type=int, default=0)
    args = parser.parse_args()

    try:
        import faster_whisper  # noqa: F401
    except ImportError:
        print("faster-whisper is not installed (pip install faster-whisper)", file=sys.stderr)
        return 2

    if args.serve:
        return serve(args.model, args.threads)
    if not args.audio_path:
        parser.error("give an audio path, or --serve")
    print(json.dumps(transcribe(load_model(args.model, args.threads), args.audio_path)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
