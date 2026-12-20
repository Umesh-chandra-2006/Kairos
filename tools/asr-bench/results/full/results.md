# ASR harness results

Run 2026-12-20 08:00 UTC on x86_64 Linux, 4 vCPU, 4 threads, no GPU. Command: `tools/asr-bench/run.sh --full --models parakeet-v2,moonshine-base,whisper-small --timing-runs 1 --out results/full`

- **WER**: content word error rate, % (lower is better). Fillers (um, uh, ah...) removed from both sides; Whisper's English normaliser applied.
- **Filler recall**: reference fillers the model kept (hits / fillers in the references).
- **Filler precision**: emitted um/uh that line up with a reference filler. Only meaningful on carefully marked references (your own set).
- **Fillers emitted/min**: um/uh the model wrote per minute of audio, next to the reference rate.
- **90-s rep**: median seconds to transcribe one 90-second rep on this machine, model already loaded. Phone speed was not measured.

## Set: nptel (998 recordings)

| Option | WER | Filler recall | Filler precision | Fillers emitted/min (reference) | 90-s rep | Real-time factor | Model size | Status |
|---|---|---|---|---|---|---|---|---|
| NVIDIA Parakeet TDT 0.6B v2 | 13.8% | 18% (5/28) | 42% (12 emitted) | 0.1 (0.2) | 6.4 s | 0.059 | 661 MB | tested |
| Moonshine base (English) | 20.3% | 7% (2/28) | 8% (26 emitted) | 0.2 (0.2) | 3.9 s | 0.032 | 286 MB | tested |
| Whisper small (today's model) | 13.5% | 0% (0/28) | 0% (1 emitted) | 0.0 (0.2) | 39.8 s | 0.278 | 375 MB | tested |

## Free-tier capacity: 100 users, one 90-second rep a day

| Option | Runs where | Capacity | License |
|---|---|---|---|
| NVIDIA Parakeet TDT 0.6B v2 | on-device or self-hosted | on-device: no server cost. Self-hosted: about 11 CPU-busy min/day on this 4-vCPU box (a free 2-vCPU box needs roughly twice that, my estimate) | CC-BY-4.0 |
| Moonshine base (English) | on-device | on-device: no server cost. Self-hosted: about 7 CPU-busy min/day on this 4-vCPU box (a free 2-vCPU box needs roughly twice that, my estimate) | MIT |
| Whisper small (today's model) | self-hosted or on-device | on-device: no server cost. Self-hosted: about 66 CPU-busy min/day on this 4-vCPU box (a free 2-vCPU box needs roughly twice that, my estimate) | MIT (OpenAI Whisper weights) |

Limits and their sources are in `tools/asr-bench/limits.json`.
