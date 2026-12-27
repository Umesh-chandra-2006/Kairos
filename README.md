# Kairos v3

One 90-second spoken rep a day. Phase 0 is a 4-week retention test. Product source of truth: `docs/Kairos v3 PRD Speak Well, Daily.md`.

## Layout

| Path | What it is |
| --- | --- |
| `apps/api` | Express API: auth, path, take upload and grading, events, metrics |
| `apps/mobile` | Expo 54 app (the main client): recorder, results, replay, reminders |
| `apps/web` | Vite + React fallback web app with the same flow |
| `packages/db` | Drizzle schema, migrations, Course 1 seed data |
| `packages/shared` | API types and client used by both apps |
| `packages/config` | Environment variable schema |
| `deploy/` | Production compose file, Caddy config, backup script |

## Run locally

Needs Node 22, pnpm 10 and a MySQL 8 database.

```sh
pnpm install
cp .env.example .env          # set DATABASE_URL and JWT_SECRET
pnpm dev:api                  # applies migrations and seeds Course 1 on start; http://localhost:4000
pnpm dev:web                  # http://localhost:5173
```

Mobile: set `EXPO_PUBLIC_API_URL` to your machine's LAN address (for example `http://192.168.1.10:4000`), then `pnpm dev:mobile`.
Recording uses a native module, so use a development build or an EAS build, not the web preview.

Without `faster-whisper` installed or without `OPENROUTER_API_KEY`, the API in development falls back to mock
speech-to-text and a mock grader and logs a warning. Transcripts and bands are then fake. Production refuses to start
without the key and never uses the mocks.

### Speech-to-text

All but `assemblyai` is open source and runs on this machine. `ASR_PROVIDER` picks one:

| Value | What it does |
| --- | --- |
| `localwhisper` | Whisper (`WHISPER_MODEL`, default `small`). Tends to leave out "um" and "uh", so filler counts come out low |
| `verbatim` | Writes down every um, uh and repeat: Cohere Transcribe 2.0 Nano for the words, NVIDIA FastConformer CTC for the times, Whisper base to name the language |
| `assemblyai` | AssemblyAI (paid, `ASSEMBLYAI_API_KEY`) writes the words and gets names right; `verbatim` still runs here for the ums, pauses and language, and stands in when AssemblyAI fails. Needs the `verbatim` packages. A recording is sent out only if its user agreed to consent version 2 |
| `auto` | `localwhisper` if installed, else the mock (development only) |

Use a Python environment of its own and point `STT_PYTHON` at it:

```sh
pip install faster-whisper                                   # localwhisper
pip install faster-whisper kaldi-native-fbank onnxruntime    # verbatim
python apps/api/scripts/transcribe_verbatim.py --download    # verbatim: about 1.2 GB, once, before the first rep
```

`KAIROS_ASR_MODELS` and `HF_HOME` choose where the models are kept. FastConformer (NVIDIA's
`stt_en_fastconformer_hybrid_large_pc`) is CC-BY-4.0: the credit is `SPEECH_CREDIT`, shown in the settings of both apps.

## Test

```sh
pnpm typecheck
pnpm test
```

The API's end-to-end tests need a MySQL database whose name ends in `_test`. They use `TEST_DATABASE_URL`
(default `mysql://kairos:kairos@localhost:3307/kairos_test`) and are skipped, with a warning, if it cannot be reached.

## Phase 0 metrics

```sh
pnpm metrics > metrics.csv
```

Prints D1, D7 and D28 voice-rep retention per group, median days per week with a rep, replay usage, grade trust,
grading latency and mean LLM cost per rep.

## Grading rules

- Delivery (words per minute, fillers, pauses over 2 seconds) is computed from word timestamps only. The LLM never measures delivery.
- The LLM makes one call and returns a content band, a structure band and one action item as JSON.
- Results are 3 bands (Needs Work, Solid, Strong) plus one action item. There is no numeric score anywhere.
- A recording that is silent, too short, too noisy or not in English gets "retry", never a grade.
- Raw audio is deleted after 30 days; the transcript and stats are kept.
