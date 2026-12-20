# Your own recordings

Put real Kairos-style reps here: one audio file plus a `.txt` with the same name.

```
data/own/
  rep01.m4a   rep01.txt
  rep02.wav   rep02.txt
```

Any format ffmpeg reads works (m4a, webm, ogg, mp3, wav). Audio and transcripts in
this folder are git-ignored, so your voice stays on your machine unless you choose
to commit it.

## Writing the reference transcript

Write what was actually said, word for word, including every slip. This is what
the harness scores against, so care here decides whether the filler numbers mean anything.

- **Hesitations**: write them as heard: `um`, `umm`, `uh`, `uhh`, `ah`, `er`, `erm`, `hmm`.
  The harness treats all of these as fillers.
- **Word fillers**: when `like`, `you know`, `basically`, `actually`, `so` or `I mean` is
  a filler in that spot, put it in braces: `{like}`, `{you know}`. Leave it bare when it
  is a real word ("I like Python").
- **Repeats and false starts**: write them (`the the`, `I was, I went`).
- Punctuation and capitals don't matter. Numbers can be digits or words.

See `example.txt` for one marked-up reference.

## How many

Ten 90-second reps from a few different speakers, with natural fillers, is enough to
see a clear gap between options. Then run:

```
tools/asr-bench/run.sh --sets own
```
