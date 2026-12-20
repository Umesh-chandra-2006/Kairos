# ASR harness results

Run 2026-12-20 07:09 UTC on x86_64 Linux, 4 vCPU, 4 threads, no GPU. Command: `tools/asr-bench/run.sh --models whisper-small,whisper-small-prompt,whisper-turbo,whisper-turbo-prompt,parakeet-v2,moonshine-base,faster-whisper-small,faster-whisper-small-prompt,groq-turbo,deepgram-nova3`

- **WER**: content word error rate, % (lower is better). Fillers (um, uh, ah...) removed from both sides; Whisper's English normaliser applied.
- **Filler recall**: reference fillers the model kept (hits / fillers in the references).
- **Filler precision**: emitted um/uh that line up with a reference filler. Only meaningful on carefully marked references (your own set).
- **Fillers emitted/min**: um/uh the model wrote per minute of audio, next to the reference rate.
- **90-s rep**: median seconds to transcribe one 90-second rep on this machine, model already loaded. Phone speed was not measured.

## Set: nptel (150 recordings)

| Option | WER | Filler recall | Filler precision | Fillers emitted/min (reference) | 90-s rep | Real-time factor | Model size | Status |
|---|---|---|---|---|---|---|---|---|
| Whisper small (today's model) | 14.4% | 0% (0/28) | n/a | 0.0 (1.5) | 34.4 s | 0.261 | 375 MB | tested |
| Whisper small + filler prompt | 28.0% | 7% (2/28) | 15% (13 emitted) | 0.7 (1.5) | 41.3 s | 0.291 | 375 MB | tested |
| Whisper large-v3-turbo (Groq's model, run locally) | 13.9% | 11% (3/28) | 75% (4 emitted) | 0.2 (1.5) | 76.5 s | 0.371 | 1036 MB | tested |
| Whisper large-v3-turbo + filler prompt | 21.0% | 11% (3/28) | 100% (3 emitted) | 0.2 (1.5) | 79.3 s | 0.401 | 1036 MB | tested |
| NVIDIA Parakeet TDT 0.6B v2 | 13.9% | 18% (5/28) | 83% (6 emitted) | 0.3 (1.5) | 6.4 s | 0.06 | 661 MB | tested |
| Moonshine base (English) | 19.3% | 7% (2/28) | 20% (10 emitted) | 0.5 (1.5) | 4.0 s | 0.033 | 286 MB | tested |
| faster-whisper small (exact production setup) | | | | | | | | failed: RuntimeError: could not get the model from Hugging Face (ProxyError) |
| faster-whisper small + filler prompt | | | | | | | | failed: RuntimeError: could not get the model from Hugging Face (ProxyError) |
| Groq whisper-large-v3-turbo (API) | | | | | | | | not run: set GROQ_API_KEY |
| Deepgram Nova-3, filler_words=true (API) | | | | | | | | not run: set DEEPGRAM_API_KEY |

## Free-tier capacity: 100 users, one 90-second rep a day

| Option | Runs where | Capacity | License |
|---|---|---|---|
| Whisper small (today's model) | self-hosted or on-device | on-device: no server cost. Self-hosted: about 57 CPU-busy min/day on this 4-vCPU box (a free 2-vCPU box needs roughly twice that, my estimate) | MIT (OpenAI Whisper weights) |
| Whisper small + filler prompt | self-hosted or on-device | on-device: no server cost. Self-hosted: about 69 CPU-busy min/day on this 4-vCPU box (a free 2-vCPU box needs roughly twice that, my estimate) | MIT (OpenAI Whisper weights) |
| Whisper large-v3-turbo (Groq's model, run locally) | cloud via Groq, or self-hosted | short: 80 of 100 users/day (Groq free plan: 7,200 audio s/day vs 9,000 needed; 100 requests/day) | MIT (OpenAI Whisper weights) |
| Whisper large-v3-turbo + filler prompt | cloud via Groq, or self-hosted | short: 80 of 100 users/day (Groq free plan: 7,200 audio s/day vs 9,000 needed; 100 requests/day) | MIT (OpenAI Whisper weights) |
| NVIDIA Parakeet TDT 0.6B v2 | on-device or self-hosted | on-device: no server cost. Self-hosted: about 11 CPU-busy min/day on this 4-vCPU box (a free 2-vCPU box needs roughly twice that, my estimate) | CC-BY-4.0 |
| Moonshine base (English) | on-device | on-device: no server cost. Self-hosted: about 7 CPU-busy min/day on this 4-vCPU box (a free 2-vCPU box needs roughly twice that, my estimate) | MIT |
| faster-whisper small (exact production setup) | self-hosted (current API server) | no server cost on-device; server CPU not measured | MIT |
| faster-whisper small + filler prompt | self-hosted (current API server) | no server cost on-device; server CPU not measured | MIT |
| Groq whisper-large-v3-turbo (API) | cloud API (free plan) | short: 80 of 100 users/day (Groq free plan: 7,200 audio s/day vs 9,000 needed; 100 requests/day) | MIT weights, Groq terms |
| Deepgram Nova-3, filler_words=true (API) | cloud API (free credit) | credit, not a free tier: $200 covers about 10 months at $19.35/month | proprietary |

Limits and their sources are in `tools/asr-bench/limits.json`.
