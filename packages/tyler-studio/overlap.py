"""SCHIZO's overlap (the owner, 1 Jan 2027: "the last 200 milliseconds of that cut kind of overlapping with the beginning of the next
sentence ... like I speak over myself"): at a join after a finished sentence the next piece's SOUND begins while the last words still
run; its picture comes in at the cut, in sync. Measured on the voice, not on the cut: the quiet kept around a join is closed first, then
the voices overlap by `by` seconds. Only between sentences: two halves of one sentence on top of each other are noise, not speed.

MACHINE GUN uses the first half of it: a cut keeps about 200 ms of sound around a join so that it never bites a word, so "100 ms" and "200 ms"
made the same film. Laid over each other, those quiet ends leave `air` seconds between the voices and no sound is cut."""
import re
import subprocess

FPS = 30
MIN_PIECE = 0.35                                 # seconds of a piece that stay its own: three voices never sound at once


def _level(audio, sr):
    import numpy as np
    n = sr // 100
    k = len(audio) // n
    if not k:
        return np.zeros(0), 0.0
    db = 20 * np.log10(np.sqrt(np.mean(np.asarray(audio[:k * n], dtype="float32").reshape(k, n) ** 2, axis=1)) + 1e-6)
    return db, float(np.percentile(db, 90)) - 18.0        # 10 ms steps; quiet = 18 dB under this voice at its loudest


def plan(ranges, words, audio, by=0.2, air=None, sr=16000):
    """by: how far a finished sentence runs into the next (0: not at all); air: the quiet left at every other join (None: as it was cut). (the picture's ranges, leads): leads[i] = how many seconds before its picture piece i is heard (0 = a plain cut)"""
    db, quiet = _level(audio, sr)

    def first_voice(a, b):
        return next((k / 100 - a for k in range(int(a * 100), min(len(db), int(b * 100))) if db[k] > quiet), 0.0)

    def last_voice(a, b):
        return next((b - (k + 1) / 100 for k in range(min(len(db), int(b * 100)) - 1, int(a * 100), -1) if db[k] > quiet), 0.0)

    out, leads = [], []
    for i, (a, b) in enumerate(ranges):
        lead = 0.0
        if i:
            x, y = ranges[i - 1]
            said = [w for w, s, e in words if x <= 0.5 * (s + e) < y]
            over = by if by and said and re.search(r"[.?!][\"')]*$", said[-1].strip()) else None if air is None else -air
            if said and over is not None:
                want = max(0.0, max(0.0, last_voice(max(x, y - 0.6), y)) + max(0.0, first_voice(a, min(b, a + 0.6))) + over)
                room = min(out[-1][1] - out[-1][0], b - a) - MIN_PIECE
                lead = round(want * FPS) / FPS if want <= room else 0.0
        out.append((round(a + lead, 6), b))
        leads.append(round(lead, 6))
    return out, leads


def on_screen(words, ranges, leads):
    """a word heard before its picture is shown from the cut on: one caption at a time, never two sentences in one line. It counts when at
    least 40% of its time is heard, as everywhere (studio_job.on_edit_clock)"""
    early, before = [], -1.0
    for (a, b), lead in zip(ranges, leads):
        if lead:
            early.append((before, a - lead, a, b))
        before = b
    out = []
    for w, s, e in words:
        a = next((a for last, lo, a, b in early if last < s < a and min(e, b) - max(s, lo) >= 0.4 * (e - s)), None)
        out.append((w, s, e) if a is None else (w, a, max(e, a + 0.06)))
    return out


def track(ff, clip, ranges, leads, dst, run=subprocess.run):
    """the early sound of every overlapped piece on one silent track as long as the film. Its last 10 ms cross into the piece's own fade-in"""
    import numpy as np
    sr, acc = 48000, 0.0
    total = sum(b - a for a, b in ranges)
    with open(dst, "wb") as f:
        frames = round(total * sr)
        n = lambda v, k: int(v).to_bytes(k, "little")          # noqa: E731
        f.write(b"RIFF" + n(36 + frames * 4, 4) + b"WAVEfmt " + n(16, 4) + n(1, 2) + n(2, 2) + n(sr, 4) + n(sr * 4, 4) + n(4, 2) + n(16, 2)
                + b"data" + n(frames * 4, 4))
        at0 = f.tell()
        f.truncate(at0 + frames * 4)
        for (a, b), lead in zip(ranges, leads):
            if lead:
                s0 = max(0.0, a - lead - 1.0)
                raw = run([ff, "-v", "error", "-ss", f"{s0:.3f}", "-t", f"{lead + 2.5:.3f}", "-i", str(clip), "-vn", "-af",
                           f"atrim={a - lead - s0:.6f}:{a + 0.01 - s0:.6f},asetpts=PTS-STARTPTS,aresample={sr},aformat=sample_fmts=s16:channel_layouts=stereo",
                           "-f", "s16le", "-"], capture_output=True, check=True).stdout
                x = np.frombuffer(raw[:len(raw) // 4 * 4], dtype="<i2").reshape(-1, 2).astype("float32")
                fade_in, fade_out = min(len(x), sr // 50), min(len(x), sr // 100)
                x[:fade_in] *= np.linspace(0, 1, fade_in)[:, None]
                x[len(x) - fade_out:] *= np.linspace(1, 0, fade_out)[:, None]
                f.seek(at0 + max(0, round((acc - lead) * sr)) * 4)
                f.write(x.astype("<i2").tobytes()[:max(0, frames - round((acc - lead) * sr)) * 4])
            acc += b - a
    return dst
