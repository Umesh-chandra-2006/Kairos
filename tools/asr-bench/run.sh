#!/usr/bin/env bash
# One command: set up, download what's missing, run every ASR option, write results/.
#   tools/asr-bench/run.sh                 # 150-clip NPTEL sample + your data/own recordings
#   tools/asr-bench/run.sh --full          # all 1,000 NPTEL clips
#   tools/asr-bench/run.sh --sets own      # only your recordings
#   tools/asr-bench/run.sh --models parakeet-v2,whisper-small --limit 10
# Cloud rows run only when GROQ_API_KEY / DEEPGRAM_API_KEY are set.
set -euo pipefail
cd "$(dirname "$0")"
command -v ffmpeg >/dev/null || echo "note: ffmpeg not found; only 16 kHz WAV/FLAC recordings will load" >&2
if [ ! -x .venv/bin/python ]; then
  python3 -m venv .venv
  .venv/bin/python -m pip install --quiet --upgrade pip
  .venv/bin/python -m pip install --quiet -r requirements.txt
fi
exec .venv/bin/python -m bench "$@"
