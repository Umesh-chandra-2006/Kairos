"""Run the harness: python -m bench [--models a,b] [--sets nptel,own] [--full]."""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
import traceback

from . import datasets, report
from .adapters import registry
from .audio import SR, load
from .metrics import Score

DEFAULT_MODELS = [
    "whisper-small",
    "whisper-small-prompt",
    "whisper-turbo",
    "whisper-turbo-prompt",
    "parakeet-v2",
    "moonshine-base",
    "faster-whisper-small",
    "faster-whisper-small-prompt",
    "groq-turbo",
    "deepgram-nova3",
]


def main(argv=None) -> int:
    reg = registry()
    ap = argparse.ArgumentParser(prog="asr-bench")
    ap.add_argument("--models", default=",".join(DEFAULT_MODELS), help="comma list; available: " + ", ".join(reg))
    ap.add_argument("--sets", default="nptel,own", help="nptel, own")
    ap.add_argument("--full", action="store_true", help="all 1,000 NPTEL clips instead of the 150-clip sample")
    ap.add_argument("--limit", type=int, default=0, help="score only the first N clips per set (quick check)")
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--timing-runs", type=int, default=3, help="timed runs of the 90-second rep")
    ap.add_argument("--out", default=str(report.RESULTS))
    args = ap.parse_args(argv)

    sets = {}
    for name in [s.strip() for s in args.sets.split(",") if s.strip()]:
        items = datasets.nptel(full=args.full) if name == "nptel" else datasets.own()
        if args.limit:
            items = items[: args.limit]
        if items:
            sets[name] = items
        print(f"set {name}: {len(items)} recordings", file=sys.stderr)
    print("loading audio...", file=sys.stderr)
    audio = {(s, it.id): load(str(it.audio)) for s, items in sets.items() for it in items}
    rep = datasets.rep_90s()

    rows = []
    for key in [m.strip() for m in args.models.split(",") if m.strip()]:
        ad = reg[key]
        ad.threads = args.threads
        row = {"key": key, "label": ad.label, "where": ad.where, "license": ad.license, "status": "tested", "sets": {}}
        ok, why = ad.ready()
        if not ok:
            row["status"] = f"not run: {why}"
            rows.append(row)
            print(f"[{key}] {row['status']}", file=sys.stderr)
            continue
        try:
            print(f"[{key}] loading", file=sys.stderr, flush=True)
            t = time.perf_counter()
            ad.load()
            row["load_s"] = time.perf_counter() - t
            row["model_mb"] = ad.model_mb
            per_utt = []
            for sname, items in sets.items():
                sc = Score()
                for i, it in enumerate(items, 1):
                    a = audio[(sname, it.id)]
                    t = time.perf_counter()
                    hyp = ad.transcribe(a)
                    dt = time.perf_counter() - t
                    sc.add(it.reference, hyp, len(a) / SR, dt)
                    per_utt.append({"set": sname, "id": it.id, "ref": it.reference, "hyp": hyp, "audio_s": round(len(a) / SR, 2), "decode_s": round(dt, 3)})
                    if i % 25 == 0:
                        print(f"[{key}] {sname} {i}/{len(items)}", file=sys.stderr, flush=True)
                row["sets"][sname] = report.summarise(sc)
            ad.transcribe(rep[: 5 * SR])  # warm-up
            times = []
            for _ in range(max(1, args.timing_runs)):
                t = time.perf_counter()
                ad.transcribe(rep)
                times.append(time.perf_counter() - t)
            row["rep90_s"] = statistics.median(times)
            report.write_utterances(args.out, key, per_utt)
        except Exception as e:  # keep going: one broken option must not sink the run
            traceback.print_exc()
            row["status"] = f"failed: {type(e).__name__}: {str(e)[:120]}"
        rows.append(row)
        print(f"[{key}] {row['status']} {json.dumps(row['sets'])}", file=sys.stderr)

    report.write(args.out, rows, sets, args)
    print(f"\nResults: {args.out}/results.md", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
