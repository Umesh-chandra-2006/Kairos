# Kairos ASR test harness

One command scores speech-to-text options on Indian-English speech for the three
things Kairos needs: right words, kept fillers (um, uh, like), and speed.

```bash
tools/asr-bench/run.sh                     # 150-clip sample + your data/own recordings (~45 min on 4 vCPU)
tools/asr-bench/run.sh --sets own          # only your recordings
tools/asr-bench/run.sh --full              # all 1,000 NPTEL clips
tools/asr-bench/run.sh --models parakeet-v2,whisper-small --limit 10   # quick check
```

It makes a virtualenv in `tools/asr-bench/.venv`, downloads models and audio into
`tools/asr-bench/.cache` (git-ignored, about 3.5 GB with every model), and writes:

- `results/results.md`: the tables below
- `results/results.csv`: the same numbers for a spreadsheet
- `results/transcripts/<option>.jsonl`: every reference next to every model output

Needs Python 3.10+ and ffmpeg (ffmpeg only for non-WAV recordings). No account,
key or GPU is needed for the local options.

## Options tested

| Key | Option | Why it's on the list |
|---|---|---|
| `whisper-small` | Whisper small | What Kairos runs today (`apps/api/scripts/transcribe.py`) |
| `whisper-small-prompt` | Whisper small + filler prompt | Cheapest possible fix: one `initial_prompt=` argument |
| `whisper-turbo` | Whisper large-v3-turbo | The model on Groq's free plan, run locally so it can be scored without a key |
| `whisper-turbo-prompt` | large-v3-turbo + filler prompt | Groq's API also takes a prompt |
| `parakeet-v2` | NVIDIA Parakeet TDT 0.6B v2 | Top open English model that runs on a CPU, CC-BY-4.0 |
| `moonshine-base` | Moonshine base | Small and fast enough for on-device use |
| `faster-whisper-small(-prompt)` | faster-whisper small | The exact production code path, for a like-for-like check on your machine |
| `groq-turbo` | Groq API | Runs when `GROQ_API_KEY` is set |
| `deepgram-nova3` | Deepgram Nova-3, `filler_words=true` | The only option whose docs promise filler transcription; runs when `DEEPGRAM_API_KEY` is set |

The local models are the sherpa-onnx int8 ONNX builds, the same files sherpa-onnx's
Android library loads. Whisper runs through `bench/adapters/whisper_ort.py` (greedy
decoding with onnxruntime) because sherpa-onnx's Whisper API has no prompt option.

Considered and left out: CrisperWhisper (keeps fillers by design, but its weights are
non-commercial only and Kairos has a paid tier), AssemblyAI (a second credit-based
API, same shape as Deepgram), and Android's built-in `SpeechRecognizer` (can't be
scored off a phone and varies by device).

## Data

**NPTEL2020 Pure-Set** from AI4Bharat: 1,000 clips (130 minutes) of Indian
lecturers, with transcripts AI4Bharat corrected by hand. Downloaded at run time
from the dataset's GitHub release, not stored in this repo. AI4Bharat lists the
content license as Creative Commons via YouTube's licence, which is CC BY; the
per-clip metadata leaves the licence field empty.
Source: https://github.com/AI4Bharat/NPTEL2020-Indian-English-Speech-Dataset

The default sample is 150 clips: all 23 clips whose transcript marks a filler
(28 fillers), plus 127 picked with a fixed seed. Limits of this data:

- It is lecture speech, not interview answers.
- The annotators marked only some fillers (about 1.5 a minute; real speakers make
  far more), so a model that writes a filler the annotator skipped gets no credit.
  Filler recall here rests on 28 fillers. Treat it as a direction, not a verdict.

**Your recordings** in `data/own/` decide the filler question properly. See
`data/own/README.md` for how to write the reference transcripts.

Not reachable from my test machine, so not used: Svarah (AI4Bharat, Indian
accents, read and spontaneous) and EdAcc (Edinburgh, conversational, CC-BY-SA);
both are on Hugging Face, which was blocked there.

## Metrics

- **WER**: content word error rate. Hesitations (um, uh, ah, er, hmm...) are
  removed from both sides, then Whisper's English normaliser handles case,
  punctuation, numbers and spelling. `{braced}` discourse fillers count as words.
- **Filler recall**: of the fillers in the reference, how many the model kept.
  Any hesitation spelling counts (a model writing "uh" for "ah" still kept it);
  a `{like}` counts only if the model wrote "like" in that spot.
- **Filler precision**: of the um/uh the model wrote, how many line up with a
  marked filler. Only meaningful on references where every filler is marked.
- **90-s rep latency**: median seconds to transcribe one 90-second rep (NPTEL clips
  joined), model already loaded, on the machine running the harness. Recordings
  over 28 seconds are split with Silero VAD first for Whisper and Moonshine, as
  faster-whisper's `vad_filter=True` does.
- **Capacity**: whether the option serves 100 users doing one 90-second rep a day
  (9,000 audio seconds and 100 requests a day). Cloud limits come from
  `limits.json`, which lists each provider's doc page and the date I read it.

## Results (20 Dec 2026, 4 vCPU x86 Linux, no GPU)

Full tables: [`results/results.md`](results/results.md).

| Option | WER | Filler recall | 90-s rep | Model (int8) | Free capacity, 100 users/day |
|---|---|---|---|---|---|
| Whisper small (today) | 14.4% | 0% (0/28) | 34.4 s | 375 MB | about 57 CPU-min/day self-hosted |
| Whisper small + prompt | 28.0% | 7% (2/28) | 41.3 s | 375 MB | as above |
| Whisper large-v3-turbo | 13.9% | 11% (3/28) | 76.5 s | 1,036 MB | Groq free plan: 80 of 100 users (7,200 audio s/day) |
| large-v3-turbo + prompt | 21.0% | 11% (3/28) | 79.3 s | 1,036 MB | as above |
| **Parakeet TDT 0.6B v2** | **13.9%** | **18% (5/28)** | **6.4 s** | 661 MB | about 11 CPU-min/day self-hosted |
| Moonshine base | 19.3% | 7% (2/28) | 4.0 s | 286 MB | on-device, or about 7 CPU-min/day |
| faster-whisper small | not tested | | | | Hugging Face was blocked on my machine |
| Groq API | not tested | | | | no key; limits above |
| Deepgram Nova-3 | not tested | | | | no key; $200 credit lasts about 10 months at $19/month |

**Confirmation on all 1,000 clips** (998 with a transcript; [`results/full/results.md`](results/full/results.md)),
for the three cheapest options:

| Option | WER | Filler recall | 90-s rep |
|---|---|---|---|
| Whisper small (today) | 13.5% | 0% (0/28) | 39.8 s |
| Parakeet TDT 0.6B v2 | 13.8% | 18% (5/28) | 6.4 s |
| Moonshine base | 20.3% | 7% (2/28) | 3.9 s |

The 150-clip edge Parakeet had on words disappears over 1,000 clips: the two are
level on word accuracy. Every clip with a marked filler is in both runs, so the
filler numbers don't change.

Findings:

1. **No free option fixes wrong words on this data.** Whisper small, Parakeet and
   large-v3-turbo land between 13.5% and 14.4% WER across the two runs. Whether that holds for interview
   answers, rather than lectures, is what your own reps will show.
2. **No free option keeps fillers reliably.** Parakeet kept the most, 5 of 28.
   Whisper small kept none, which matches the problem you reported.
3. **The filler prompt backfires.** It doubled Whisper small's WER: in 14 of 150
   clips the model wrote the prompt ("Let me think like, hmm...") instead of
   the speech. My Whisper runs use greedy decoding; faster-whisper's beam search
   and temperature fallback may cut this, so run `faster-whisper-small-prompt`
   before ruling it out completely.
4. **Parakeet matches Whisper's words at a sixth of the time.** 6.4 s against
   34 to 40 s for a 90-second rep on a CPU, and 76.5 s for large-v3-turbo.
5. **Groq's free plan doesn't cover 100 users.** 7,200 audio seconds a day is 80
   reps of 90 seconds.

## What I could not test, and what it needs

| Gap | Why | To run it |
|---|---|---|
| faster-whisper rows (production path) | Hugging Face blocked on my machine | `run.sh --models faster-whisper-small,faster-whisper-small-prompt` on any normal connection |
| Groq API | no key, and opening an account is yours to do | `GROQ_API_KEY=... run.sh --models groq-turbo` |
| Deepgram Nova-3 | same | `DEEPGRAM_API_KEY=... run.sh --models deepgram-nova3` |
| Your own reps | none in the repo yet | add files to `data/own/`, then `run.sh --sets own` |
| Speed on a phone | no Android device here | Times above are a 4-vCPU server; phones are slower |
| Svarah, EdAcc audio | Hugging Face blocked | not wired in |

## Adding an option

Write an adapter in `bench/adapters/__init__.py` with `load()` and
`transcribe(audio) -> str` (16 kHz mono float32), add it to `registry()`, and
add its limits to `limits.json` if it is a hosted service.
