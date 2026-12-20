"""Results table (results/results.md + results.csv) and free-tier capacity."""
from __future__ import annotations

import csv
import json
import platform
import os
from datetime import datetime, timezone
from pathlib import Path

from .metrics import Score

RESULTS = Path(__file__).resolve().parent.parent / "results"
LIMITS = Path(__file__).resolve().parent.parent / "limits.json"


def summarise(sc: Score) -> dict:
    ref_pm, hyp_pm = sc.fillers_per_min()
    f = sc.fillers
    return {
        "n": sc.n_utts,
        "audio_min": round(sc.audio_s / 60, 1),
        "wer": None if sc.wer is None else round(sc.wer * 100, 1),
        "filler_recall": None if f.recall is None else round(f.recall * 100),
        "filler_hits": f.hits,
        "ref_fillers": f.ref_fillers,
        "filler_precision": None if f.precision is None else round(f.precision * 100),
        "hyp_fillers": f.hyp_fillers,
        "ref_fillers_per_min": round(ref_pm, 1),
        "hyp_fillers_per_min": round(hyp_pm, 1),
        "rtf": None if sc.rtf is None else round(sc.rtf, 3),
    }


def write_utterances(out: str, key: str, rows: list[dict]) -> None:
    d = Path(out) / "transcripts"
    d.mkdir(parents=True, exist_ok=True)
    with open(d / f"{key}.jsonl", "w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")


def capacity(row: dict, limits: dict) -> str:
    """Can the free option serve 100 users doing one 90-second rep a day?"""
    dem = limits["demand"]
    reps = dem["users"] * dem["reps_per_user_per_day"]
    audio_s = reps * dem["rep_seconds"]
    for p in limits["providers"].values():
        if row["key"] not in p.get("applies_to", []):
            continue
        if p["kind"] == "rate_limited":
            by_audio = p["audio_seconds_per_day"] // dem["rep_seconds"]
            served = min(reps, by_audio, p["requests_per_day"])
            verdict = "fits" if served >= reps else f"short: {served} of {reps} users/day"
            return f"{verdict} ({p['name']}: {p['audio_seconds_per_day']:,} audio s/day vs {audio_s:,} needed; {p['requests_per_day']} requests/day)"
        if p["kind"] == "credit":
            per_month = audio_s / 60 * 30 * p["usd_per_min"]
            months = p["free_credit_usd"] / per_month
            return f"credit, not a free tier: ${p['free_credit_usd']} covers about {months:.0f} months at ${per_month:.2f}/month"
    if "on-device" in row["where"] or "self-hosted" in row["where"]:
        rep = row.get("rep90_s")
        if rep is None:
            return "no server cost on-device; server CPU not measured"
        cpu_min = reps * rep / 60
        return (
            f"on-device: no server cost. Self-hosted: about {cpu_min:.0f} CPU-busy min/day "
            f"on this {os.cpu_count()}-vCPU box (a free 2-vCPU box needs roughly twice that, my estimate)"
        )
    return "see limits.json"


def _fmt(v, suffix=""):
    return "n/a" if v is None else f"{v}{suffix}"


def write(out: str, rows: list[dict], sets: dict, args) -> None:
    outd = Path(out)
    outd.mkdir(parents=True, exist_ok=True)
    limits = json.loads(LIMITS.read_text())
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    lines = [
        "# ASR harness results",
        "",
        f"Run {now} on {platform.machine()} Linux, {os.cpu_count()} vCPU, {args.threads} threads, no GPU. "
        f"Command: `tools/asr-bench/run.sh {' '.join(a for a in os.sys.argv[1:])}`".rstrip(),
        "",
        "- **WER**: content word error rate, % (lower is better). Fillers (um, uh, ah...) removed from both sides; Whisper's English normaliser applied.",
        "- **Filler recall**: reference fillers the model kept (hits / fillers in the references).",
        "- **Filler precision**: emitted um/uh that line up with a reference filler. Only meaningful on carefully marked references (your own set).",
        "- **Fillers emitted/min**: um/uh the model wrote per minute of audio, next to the reference rate.",
        "- **90-s rep**: median seconds to transcribe one 90-second rep on this machine, model already loaded. Phone speed was not measured.",
        "",
    ]
    for sname, items in sets.items():
        lines += [f"## Set: {sname} ({len(items)} recordings)", ""]
        lines += [
            "| Option | WER | Filler recall | Filler precision | Fillers emitted/min (reference) | 90-s rep | Real-time factor | Model size | Status |",
            "|---|---|---|---|---|---|---|---|---|",
        ]
        for r in rows:
            s = r["sets"].get(sname)
            if not s:
                lines.append(f"| {r['label']} | | | | | | | | {r['status']} |")
                continue
            rec = "n/a" if s["filler_recall"] is None else f"{s['filler_recall']}% ({s['filler_hits']}/{s['ref_fillers']})"
            prec = "n/a" if s["filler_precision"] is None else f"{s['filler_precision']}% ({s['hyp_fillers']} emitted)"
            lines.append(
                f"| {r['label']} | {_fmt(s['wer'], '%')} | {rec} | {prec} | {s['hyp_fillers_per_min']} ({s['ref_fillers_per_min']}) "
                f"| {_fmt(None if r.get('rep90_s') is None else round(r['rep90_s'], 1), ' s')} | {_fmt(s['rtf'])} "
                f"| {_fmt(None if r.get('model_mb') is None else round(r['model_mb']), ' MB')} | {r['status']} |"
            )
        lines.append("")
    lines += ["## Free-tier capacity: 100 users, one 90-second rep a day", "", "| Option | Runs where | Capacity | License |", "|---|---|---|---|"]
    for r in rows:
        lines.append(f"| {r['label']} | {r['where']} | {capacity(r, limits)} | {r['license']} |")
    lines += ["", "Limits and their sources are in `tools/asr-bench/limits.json`.", ""]
    (outd / "results.md").write_text("\n".join(lines), encoding="utf-8")

    with open(outd / "results.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["option", "set", "status", "wer_pct", "filler_recall_pct", "filler_hits", "ref_fillers", "filler_precision_pct", "hyp_fillers", "hyp_fillers_per_min", "ref_fillers_per_min", "rep90_s", "rtf", "model_mb", "where", "capacity", "license"])
        for r in rows:
            for sname in sets or {"-": None}:
                s = r["sets"].get(sname, {})
                w.writerow([r["key"], sname, r["status"], s.get("wer"), s.get("filler_recall"), s.get("filler_hits"), s.get("ref_fillers"), s.get("filler_precision"), s.get("hyp_fillers"), s.get("hyp_fillers_per_min"), s.get("ref_fillers_per_min"), None if r.get("rep90_s") is None else round(r["rep90_s"], 2), s.get("rtf"), None if r.get("model_mb") is None else round(r["model_mb"]), r["where"], capacity(r, limits), r["license"]])
    (outd / "raw.json").write_text(json.dumps(rows, indent=2), encoding="utf-8")
