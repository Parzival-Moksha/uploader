"""The Studio's Make Video job: ONE clip of a person talking + three dials -> one finished edit. Part of the Oasis studio pack.

    python studio_job.py <clip> --captions off|clean|bold --pacing slow|medium|fast --music off|on --job <id> --out <folder>

- hears the words on this machine (faster-whisper, no key; model from config.json, 'small' by default);
- pacing: cuts only BETWEEN words (pauses over 1.2 / 0.6 / 0.3 s), "uh/um" out on medium and fast;
- effects 'auto': a hard punch-in on alternate cuts (fast: every other cut), a soft tick on each cut, a whoosh on the opening;
- captions: clean = two white lines at the bottom; bold = one phrase at a time, big, the spoken word lit gold; burned in (libass);
- music: one bed under the voice, low and constant, faded in and out;
- the clip's own aspect, 1080 tall, -14 LUFS, H.264 (NVENC when the GPU has it) + AAC, faststart. Over 30 min: the first 30 min.
Prints one JSON line at the end: {"job", "out", ...} or {"error"}."""
import argparse
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Run it as `python -I studio_job.py ...` (CLAUDE.md): then neither the caller's cwd nor this folder is on sys.path. Run without -I, the
# folder still comes off the path before any third-party import, so a stray faster_whisper.py dropped here can't shadow the real one;
# our own caption_styles is loaded by its explicit path (Merge Goat, 1 Dec).
sys.path[:] = [p for p in sys.path if p not in ("", ".") and Path(p).resolve() != HERE]


def _load_own(name):
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, HERE / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    sys.modules[name] = mod                             # the later `import <name>` lines get this one


for _own in ("caption_styles", "thumbs", "notes", "diarize", "voice", "pictures", "overlap"):           # the pack's own modules, by explicit path only
    _load_own(_own)
CFG = json.loads((HERE / "config.json").read_text(encoding="utf-8")) if (HERE / "config.json").exists() else {}
FF = CFG.get("ffmpeg") or "ffmpeg"


def ff_run(args, **kw):
    """every short ffmpeg call: -nostdin, no stdin, and a time limit (Merge Goat on 674442b1: only run_ff had them)"""
    kw.setdefault("stdin", subprocess.DEVNULL)
    kw.setdefault("timeout", 3600)
    return subprocess.run([args[0], "-nostdin", *args[1:]], **kw)


FP = CFG.get("ffprobe") or ""
MEDIA = Path(CFG.get("media") or HERE / "media")
os.environ.setdefault("HF_HOME", str(HERE / ".cache"))
MODEL = CFG.get("model_path") or CFG.get("model") or "small"
# THE FOUR STYLES (the owner, 1 Jan 2027: "vanilla, fast, machine gun, and schizo"): the kind of cut (its zooms, its music and its pauses when
# the Cutting Pauses station is off), the longest pause in seconds while that station is on auto (a set one always wins), by how much one
# sentence runs into the next, and the air left between two voices at a join (None: as it was cut; overlap.py). schizo is an experiment.
STYLES = {"vanilla": ("medium", 0.5, 0.0, None), "fast": ("quick", 0.2, 0.0, None), "machine-gun": ("fast", 0.1, 0.0, 0.06),
          "schizo": ("schizo", 0.05, 0.2, 0.06)}
GAP = {"slow": 1.2, "medium": 0.6, "quick": 0.4, "fast": 0.3, "schizo": 0.2, "screen": 4.0}       # "screen": auto on a screen recording, where the picture carries
KEEP = {"slow": 0.5, "medium": 0.25, "quick": 0.16, "fast": 0.1, "schizo": 0.06, "screen": 2.0}      # the quiet stretches: only pauses over 4 s go, ~1 s kept each side
LEAD = {"screen": 1.5}                                                   # seconds kept before the first word and after the last
FILLERS = {"uh", "um", "uhm", "erm", "hmm", "mm", "ah"}
MAX_S = 7200.0                                  # 120 min (was 30, before that 3): his tutorial take runs 30-60 min (Anorak 4 Dec)
_KEEP = None


def probe(clip):
    """(display width, height, seconds) through ffmpeg itself (an ffprobe is not always shipped)"""
    r = ff_run([FF, "-hide_banner", "-i", str(clip)], capture_output=True, text=True, errors="replace")
    m = re.search(r"Video: .*?(\d{2,5})x(\d{2,5})(?: \[SAR (\d+):(\d+))?", r.stderr)
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", r.stderr)
    if not m or not d:
        raise SystemExit(json.dumps({"error": f"not a video ffmpeg can read: {clip}"}))
    w, h = int(m.group(1)), int(m.group(2))
    if m.group(3) and m.group(3) != "0" and m.group(3) != m.group(4):
        w = round(w * int(m.group(3)) / int(m.group(4)))
    return w, h, int(d.group(1)) * 3600 + int(d.group(2)) * 60 + float(d.group(3))


def audio_seconds(path):
    """a sound file's length through ffmpeg (probe() is for videos)"""
    r = ff_run([FF, "-hide_banner", "-i", str(path)], capture_output=True, text=True, errors="replace", timeout=30)
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", r.stderr)
    return int(d.group(1)) * 3600 + int(d.group(2)) * 60 + float(d.group(3)) if d else 0.0


def load_audio(clip, dur):
    import numpy as np
    # on the sound's own clock, as join_voice reads it (a hole in the timestamps filled): the words are where the render will cut, also
    # after a dropped stretch (the 60-minute proof take's words sat 0.14 s earlier per joined copy, 7 Dec)
    raw = ff_run([FF, "-v", "error", "-t", f"{dur:.3f}", "-i", str(clip), "-map", "0:a:0", "-af", "aresample=async=1:min_hard_comp=0.02:first_pts=0",
                  "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32)


def gpu_libs_ready():
    """NVIDIA's cuBLAS/cuDNN DLLs from the pip wheels (nvidia-cublas-cu12, nvidia-cudnn-cu12), added to the DLL path the way the Oasis's
    voice worker does (src/lib/voice/local-stt-worker.py). True only when cuDNN is really there: without it the GPU path crashes the
    process mid-transcribe instead of raising, so it must be checked before, not caught after."""
    import site
    roots = [Path(p) for p in site.getsitepackages()] + [Path(site.getusersitepackages())]
    found = False
    for r in roots:
        for d in (r / "nvidia").glob("*/bin") if (r / "nvidia").exists() else []:
            try:
                os.add_dll_directory(str(d))
            except (OSError, AttributeError):
                pass
            os.environ["PATH"] = str(d) + os.pathsep + os.environ.get("PATH", "")
            found = found or any(d.glob("cudnn_ops*.dll")) or any(d.glob("libcudnn_ops*"))
    return found


os.environ.setdefault("HF_HUB_DISABLE_XET", "1")   # a model fetched over plain HTTP: 24 s against 8 min through Xet (measured 4 Dec)
THOROUGH = CFG.get("filler_model") or "large-v3-turbo"     # the hearing that writes the ums down (4 Dec: the small one wrote 2 of ~15)
FILLER_PROMPT = "Umm, let me think, like, hmm... Okay, uh, here's what I'm, um, thinking."
_MODELS = {}


def whisper_model(name=None):
    """a faster-whisper model by name (default the pack's MODEL), kept alive: freeing a CUDA model mid-run kills the process on Windows"""
    name = name or MODEL
    if name in _MODELS:
        return _MODELS[name]
    from faster_whisper import WhisperModel
    seed_hearing()                                                        # before the model's threads first sample (seed_hearing)
    try:
        import ctranslate2
        gpu = ctranslate2.get_cuda_device_count() > 0 and gpu_libs_ready()
    except Exception:                                                     # noqa: BLE001
        gpu = False
    m = None
    if gpu:
        try:
            m = WhisperModel(name, device="cuda", compute_type="float16")
        except Exception:                                                 # noqa: BLE001
            m = None
    _MODELS[name] = m or WhisperModel(name, device="cpu", compute_type="int8")   # no NVIDIA GPU or its libraries: the CPU, slower
    return _MODELS[name]


_LAST_PROGRESS = [0.0]


STAGE = ["starting", 0.0]                    # the last stage and fraction reported (the stall line names them)


def progress(stage, done=0.0, left_s=None, every=10.0, force=False):
    """one status line for the Oasis (Citizens 4 Dec): '@@studio {"stage","done","left_s"}' on STDERR, at each stage start and about every
    10 s inside long ones; stdout stays the one JSON line"""
    now = time.time()
    STAGE[0], STAGE[1] = stage, done
    if not force and now - _LAST_PROGRESS[0] < every:
        return
    _LAST_PROGRESS[0] = now
    STAGE[0], STAGE[1] = stage, done
    print("@@studio " + json.dumps({"stage": stage, "done": round(max(0.0, min(1.0, done)), 3),
                                     "left_s": None if left_s is None else int(max(0, left_s))}), file=sys.stderr, flush=True)


HEAR_SEED = 5150   # any fixed number: the same file is heard the same way every run


def seed_hearing():
    """The same take is heard the same way every run (Anorak 8 Dec). When a stretch fails its checks, faster-whisper's temperature
    fallback decodes it again by SAMPLING, and unseeded that gave 4 different results in 4 runs of one 12-s clip on the small model
    ('Thank you' once, 'Ooooo' the next). Temperature 0 alone was measured and rejected: 1895 -> 2116 words on the 12-min take and a 4x
    phrase loop on the 9-min one. So the fallback stays, and its sampling starts from one fixed seed.
    ctranslate2 takes the seed ONCE per worker thread, at its first sampling, so this is set before any model is built: every job (one
    process) hears the same take the same way; hearings later in the same process carry on the same sequence (measured 8 Dec: the 12-s
    clip heard 4 times in a row gave Ding! / Ooooo / Ooooo / eeee, the same four in a second process; unseeded, 4 runs gave 4 results)."""
    try:
        import ctranslate2
        ctranslate2.set_random_seed(HEAR_SEED)
    except Exception:                                                     # noqa: BLE001  (an older ctranslate2: unseeded, as before)
        pass


CHUNK_S = 300.0        # a long take is heard in pieces of about 5 minutes (Anorak 8 Dec: the job's python grew ~75 MB per minute of
CHUNK_FROM_S = 420.0   # take, 2.0 / 3.0 / 5.4 GB at 12 / 30 / 60 min, because faster-whisper builds the whole take's features at
CHUNK_SEEK_S = 30.0    # once); a take up to 7 minutes is heard whole, as before; each cut goes to the quietest moment within 30 s


def chunk_cuts(audio, sr=16000, every=CHUNK_S, seek=CHUNK_SEEK_S, win=0.3):
    """the sample indexes where a long take is cut for hearing: near every <every> seconds, at the middle of the quietest <win>-second
    stretch within <seek> s of the mark, so no word is cut in two (the pause between two sentences is the quietest place near it).
    No cut for a take up to CHUNK_FROM_S, and never a last piece shorter than half a chunk: a cut can land <seek> s late, so the next
    one is made only when the take runs on more than half a chunk past its latest place (Merge Goat's nit on 040d07db)."""
    import numpy as np
    n = len(audio)
    if n <= CHUNK_FROM_S * sr:
        return []
    hop = int(0.02 * sr)
    e = np.square(np.asarray(audio[: n - n % hop], dtype=np.float64)).reshape(-1, hop).mean(axis=1)   # energy per 20 ms
    k = max(1, int(round(win / 0.02)))
    run = np.convolve(e, np.ones(k) / k, mode="valid")                                                # mean energy over <win> s
    cuts, t = [], every
    while n / sr - (t + seek) > every / 2:
        lo, hi = max(0, int((t - seek) / 0.02)), min(len(run), int((t + seek) / 0.02))
        if hi <= lo:
            break
        j = lo + int(np.argmin(run[lo:hi]))
        c = (j + k // 2) * hop
        cuts.append(c)
        t = c / sr + every
    return cuts


def hear(audio, name=None, stage="hearing"):
    """(word, start, end) of a 16 kHz mono float32 array, with the filler prompt (Whisper drops ums without it); reports its progress.
    A long take is heard piece by piece, cut at pauses (chunk_cuts): the memory is that of one piece, whatever the take's length;
    each piece's times are moved back onto the take's clock."""
    sr = 16000
    total = max(1.0, len(audio) / sr)
    t0 = time.time()
    progress(stage, 0.0, None, force=True)
    model = whisper_model(name)
    edges = [0] + chunk_cuts(audio, sr) + [len(audio)]
    out = []
    for a, b in zip(edges, edges[1:]):
        off = a / sr
        segs, _ = model.transcribe(audio[a:b], beam_size=5, word_timestamps=True, condition_on_previous_text=False,
                                   initial_prompt=FILLER_PROMPT, language="en")
        for sg in segs:
            out += [(w.word.strip(), w.start + off, w.end + off) for w in (sg.words or []) if w.word.strip()]
            f = min(1.0, (sg.end + off) / total)
            progress(stage, f, (time.time() - t0) / f * (1 - f) if f > 0.02 else None)
    return out


def words_of(clip, dur, work, name=None):
    name = name or MODEL
    cache = work / ("words.json" if name == MODEL else f"words_{re.sub(r'[^a-z0-9.-]', '', name.lower())}.json")
    if cache.exists():
        return [tuple(w) for w in json.loads(cache.read_text(encoding="utf-8"))]
    words = hear(load_audio(clip, dur), name)
    cache.write_text(json.dumps(words), encoding="utf-8")
    return words


def is_filler(w, pacing):
    return pacing not in ("slow", "screen") and re.sub(r"[^a-z]", "", w.lower()) in FILLERS


def keep_ranges(words, dur, pacing):
    ws = [w for w in words if not is_filler(w[0], pacing)]
    if not ws:
        return [(0.0, dur)]
    gap, keep = GAP[pacing], KEEP[pacing]
    lead = LEAD.get(pacing, 0.25)
    out, a = [], max(0.0, ws[0][1] - lead)
    for (_, _, e0), (_, s1, _) in zip(ws, ws[1:]):
        filler_between = any(is_filler(x, pacing) and e0 - 0.05 <= xs and xe <= s1 + 0.05 for x, xs, xe in words)
        if s1 - e0 > gap or filler_between:
            out.append((a, e0 + keep / 2 + 0.08))
            a = s1 - keep / 2 - 0.08
    out.append((a, min(dur, ws[-1][2] + max(0.4, lead))))
    return [(max(0.0, x), min(dur, y)) for x, y in out if y - x > 0.15]


PACE = {"tight": 0.10, "natural": 0.20, "relaxed": 0.50}    # PACING station (the owner, 4 Dec): the gap left between two cuts, seconds
PACE_MARGIN = 0.25                                         # the gate: no silence longer than the setting + this, anywhere in the film


def _plain(w):
    return re.sub(r"[^a-z']", "", w.lower())


FEW_WORDS = 3          # a take with fewer real words than this is kept whole (Anorak 8 Dec)


def real_words(words):
    """the words that are speech: letters, not a filler, not one sound held ('Ooooo', 'Mmmm', 'Ohhh', 'Ahh'). Hustler's 12-s test clip,
    8 Dec: the hearing wrote its 'Thank you' once and 'Ooooo' the next time, and pacing cut the clip to 1.6 s."""
    out = []
    for w in words:
        p = _plain(w[0]).replace("'", "")
        if not p or p in FILLERS or len(set(p)) == 1 or re.fullmatch(r"[aeiou]+h*|[mh]+|[aeiou]h+", p):
            continue
        out.append(p)
    return out


def drop_words(words, fillers_on, spk=None):
    """FILLER-WORD REMOVAL (the owner, 4 Dec): ums and uhs, and the stumble he named on 2 Dec (a word or two said twice:
    'the the', 'if they, if they') -> the indexes to cut. Off = none. spk: each word's speaker (diarize.py), when known: a word said
    again by ANOTHER person is an answer, not a stumble (6 Dec, his take: her "karaoke." and his "Karaoke, you got it")."""
    if not fillers_on:
        return set()
    out = {i for i, (w, _, _) in enumerate(words) if _plain(w) in FILLERS}
    keep = [i for i in range(len(words)) if i not in out]
    for n in (2, 1):                                        # a repeated 2-word, then 1-word, run: the FIRST copy goes
        for k in range(len(keep) - 2 * n + 1):
            a, b = keep[k:k + n], keep[k + n:k + 2 * n]
            if any(i in out for i in a + b) or not all(_plain(words[i][0]) for i in a + b):
                continue
            if spk and spk[a[-1]] != spk[b[0]]:
                continue
            if [_plain(words[i][0]) for i in a] == [_plain(words[i][0]) for i in b] and words[b[0]][1] - words[a[-1]][2] < 0.8:
                out.update(a)
    return out


def quiet_spans(clip, dur, db=-38.0, min_s=0.3):
    """the source's silences by the SOUND (ffmpeg silencedetect), not by the transcript: a breath, a pause the words don't show"""
    r = ff_run([FF, "-hide_banner", "-t", f"{dur:.3f}", "-i", str(clip), "-map", "0:a:0", "-af", f"silencedetect=noise={db}dB:d={min_s}",
                        "-f", "null", "-"], capture_output=True, text=True, errors="replace")
    st = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", r.stderr)]
    en = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r.stderr)]
    return list(zip(st, en + [dur] * (len(st) - len(en))))


ZOOM_EVERY = 25.0                       # seconds of edit between two punch-ins (5 Dec)
TICK_EVERY = 45.0                       # seconds of edit between two cut sounds (5 Dec)
EDGE_END, EDGE_START = 0.12, 0.08       # the least sound kept after a word and before one, whatever the pacing (5 Dec)
OBS_START = re.compile(r"(20\d\d)-(\d\d)-(\d\d)[ _-](\d\d)-(\d\d)-(\d\d)")   # OBS names a recording by its local start time


def setup_labels(job, clip, body, offset, total):
    """THE TEACHING FILM'S LABELS (the owner's take, 9:21: "we are setting up the shorts effect, we're setting up the AI voice effect,
    like bam on the screen"; Anorak 6 Dec, item 4): every station turned DURING the recording, named on the edit's clock.
    The log: work/inbox/<job>.stations.jsonl, the lines the Make Video press copied from the show files' history
    ({at (UTC), station, label, value, show}). The recording's start: OBS's local date and time in the clip's name (the Studio's copy
    keeps it after its own prefix; the file's own time is the copy's, so it is never used). No log or no time in the name: no labels.
    A turn inside a cut shows where the edit goes on; one station turned again within 4 s shows only its last value.
    Returns corner rows (start, end, row, text)."""
    import datetime as dt
    log = HERE / "work" / "inbox" / f"{job}.stations.jsonl"
    found = OBS_START.findall(Path(clip).stem)
    if not log.is_file() or not found or not body:
        return []
    try:
        start = dt.datetime(*map(int, found[-1])).astimezone()          # local time, as OBS wrote it
    except ValueError:
        return []
    turns = []
    for line in log.read_text(encoding="utf-8").splitlines()[-5000:]:
        try:
            d = json.loads(line)
            at = dt.datetime.fromisoformat(str(d["at"]).replace("Z", "+00:00"))
            label, value = str(d["label"])[:40], str(d["value"])[:40]
        except (ValueError, KeyError, TypeError):
            continue
        src = (at - start).total_seconds()
        if src < 0 or src > body[-1][1]:
            continue
        acc, t = 0.0, None
        for a, b in body:                                               # the source second -> the edit's second
            if src <= b:
                t = acc + max(0.0, src - a)
                break
            acc += b - a
        if t is None:
            continue
        state, _, detail = value.partition(":")
        shown = (detail.replace(":", " ").replace("-", " ") if state == "on" and detail else state).upper()
        if turns and turns[-1][2] == label and t - turns[-1][0] < 4:
            turns[-1] = (turns[-1][0], t, label, shown)                  # flicked through: the last value stands
        else:
            turns.append((t, t, label, shown))
    rows = []
    for i, (t0, t1, label, shown) in enumerate(turns):
        nxt = turns[i + 1][0] if i + 1 < len(turns) else total - offset
        end = min(max(t1 + 2.5, t0 + 1.2), nxt)
        clean = lambda x: re.sub(r"[{}\\]", "", x)                       # noqa: E731 (never an ASS tag from a log line)
        text = "SETTING UP · " + clean(label).upper() + ": " + clean(shown)
        rows.append((offset + t0, offset + max(end, t0 + 0.5), 5, text))
    return rows


def tick_times(ranges, sfx):
    """CUT SOUNDS, SPARINGLY (5 Dec: 'why does that tick all the time ... once in a while ok'): the edit times of the cut sounds: only above
    Sound effects low, only where the edit jumps over 3 s or more of the source (a real skip, not a trimmed pause), one per TICK_EVERY s.
    The corner's 'SOUND · TICK' label uses the same list, so it shows only where a tick plays."""
    out, acc, last_t = [], 0.0, -1e9
    for (a, b), (a2, _) in zip(ranges[:-1], ranges[1:]):
        acc += b - a
        if float(sfx) > SFX_GAIN["low"] and abs(a2 - b) >= 3.0 and acc - last_t >= TICK_EVERY:
            out.append(acc)
            last_t = acc
    return out


def minus_voiced(spans, voiced, min_s=0.0):
    """quiet spans with every stretch a voice was found in taken out (diarize.turns: the segmentation hears voices whatever their
    loudness). 6 Dec, his take: his sister at about -50 dB on his microphone counted as silence at -38 dB, and the pacing cut took
    her "third" and her "karaoke." out of the film. Pieces of min_s or less are dropped."""
    if not voiced:
        return list(spans)
    out = []
    for a, b in spans:
        cur = [(a, b)]
        for s, e, _ in voiced:
            if e <= a or s >= b:
                continue
            nxt = []
            for x, y in cur:
                if e <= x or s >= y:
                    nxt.append((x, y))
                    continue
                if s > x:
                    nxt.append((x, s))
                if e < y:
                    nxt.append((e, y))
            cur = nxt
        out += [(x, y) for x, y in cur if y - x > min_s]
    return out


def keep_ranges_paced(words, dur, gap, fillers_on, quiet=(), extra_cut=(), spk=None):
    """the cut by the two stations: every pause longer than `gap` becomes exactly `gap` (half each side), fillers and stumbles go,
    and quiet the words don't show (quiet_spans) is cut the same way. Returns (ranges, dropped word indexes)."""
    drop = drop_words(words, fillers_on, spk)
    ws = [w for i, w in enumerate(words) if i not in drop]
    if not ws:
        return [(0.0, dur)], drop
    half = gap / 2
    cut_words = sorted([(words[i][1], words[i][2]) for i in drop] + list(extra_cut))
    quiet_long = [(a, b) for a, b in quiet if b - a > gap]
    out, a = [], max(0.0, ws[0][1] - max(half, 0.12))
    for (_, _, e0), (_, s1, _) in zip(ws, ws[1:]):
        gone = [d for d in cut_words if d[1] > e0 and d[0] < s1]        # a filler or a stumble between these two words
        hush = any(q[1] > e0 and q[0] < s1 for q in quiet_long)        # or a silence the sound shows
        if s1 - e0 > gap or gone or hush:
            # only a REMOVED word holds an edge back; silence just triggers the cut (the word's own decay keeps its half gap)
            end = min([e0 + max(half, EDGE_END)] + [d[0] for d in gone if d[0] >= e0])     # a word's tail keeps its decay (5 Dec:
            start = max([s1 - max(half, EDGE_START)] + [d[1] for d in gone if d[1] <= s1])  # tight pacing cut inside words)
            if start - end > 0.02:
                out.append((a, end))
                a = start
    out.append((a, min(dur, ws[-1][2] + 0.3)))
    # silence the WORDS don't show: Whisper stretches a word's end over the pause after it (4 Dec: a 2.9 s pause survived the first
    # version, which only cut a silence lying wholly inside one range). Any long silence that OVERLAPS a range loses its inside, half
    # a gap kept at each end that touches speech.
    pieces = list(out)
    for qa, qb in quiet:
        if qb - qa <= gap:
            continue
        nxt = []
        for x, y in pieces:
            lo, hi = max(qa, x), min(qb, y)
            if hi - lo <= gap:
                nxt.append((x, y))
                continue
            ra = lo + (half if qa > x else 0.0)            # silence starting inside the piece: keep half a gap after the speech
            rb = hi - (half if qb < y else 0.0)            # silence ending inside the piece: keep half a gap before the speech
            if rb - ra <= 0.02:
                nxt.append((x, y))
                continue
            nxt += [(x, ra), (rb, y)]
        pieces = nxt
    # the fillers the SECOND hearing found (extra_cut) come out wherever they lie: the first hearing missed them because it stretched a
    # neighbouring word over them, so "between two words" never sees them (5 Dec, the 12-min proof: the same 5 came back each round)
    for ea, eb in extra_cut:
        nxt = []
        for x, y in pieces:
            if eb <= x or ea >= y:
                nxt.append((x, y))
                continue
            if ea > x:
                nxt.append((x, ea))
            if eb < y:
                nxt.append((eb, y))
        pieces = nxt
    return [(max(0.0, x), min(dur, y)) for x, y in pieces if y - x > 0.1], drop


GATE_SR = 16000


def audio_layout(clip):
    """the source's first sound as ffmpeg describes it: (samples per second, channels); (48000, 2) where unclear. Channels: mono 1,
    stereo 2, 5.1 6, N channels N"""
    r = ff_run([FF, "-hide_banner", "-i", str(clip)], capture_output=True, text=True, errors="replace", timeout=30)
    m = re.search(r"Stream #\S+: Audio: [^\n]*?, (\d+) Hz, ([^,\n]+)", r.stderr)
    rate = int(m.group(1)) if m and 4000 <= int(m.group(1)) <= 384000 else 48000
    lay = (m.group(2).strip().lower() if m else "")
    named = {"mono": 1, "stereo": 2, "2.1": 3, "quad": 4, "5.0": 5, "5.1": 6, "5.1(side)": 6, "6.1": 7, "7.1": 8}
    if lay in named:
        return rate, named[lay]
    n = re.match(r"(\d+) channels", lay)
    return rate, (int(n.group(1)) if n and 0 < int(n.group(1)) <= 16 else 2)


def join_voice(clip, ranges, work, wav):
    """the cut's own voice as a 16 kHz mono WAV, the ranges of the source's sound joined in order, in memory that does not grow with
    the take. It used to be one ffmpeg with [0:a] trimmed once per range and concatenated: ffmpeg split the sound into a branch per
    range and every branch kept every decoded frame until concat reached it, so memory grew with the take times its cuts (Anorak 7 Dec,
    the long runs: 2.7 GB on a 12-minute take, past 14 GB and still climbing on a 30-minute one). Now the same steps in the same
    order with nothing held, so the gate hears the same samples (proven bit for bit): the source's sound decoded once per job at its
    own rate and channels into a file (one ffmpeg, streamed), the ranges copied out of it one by one into a second file, and that
    file turned into 16 kHz mono as the old graph did after its concat. Its own rate and channels, because ffmpeg normalises its
    downmix only when it writes whole numbers (a mono float decode came out 3 dB louder) and a forced rate moves a cut by a sample.
    On a take whose sound starts at 0 (OBS, his 12-minute take) the samples are the old ones bit for bit; where an encoder's priming
    starts the file before 0, the old atrim's clock sat up to about 0.2 ms later than the samples here, and its first range took 2
    samples more: nothing a gate of 0.3 s and more can tell apart."""
    import numpy as np
    d = work / "pieces_gate"                         # a parts folder: dropped after the gate, swept if the job is killed
    d.mkdir(parents=True, exist_ok=True)
    (d / ".owner").write_text(str(os.getpid()), encoding="utf-8")
    sr, ch = audio_layout(clip)
    raw = d / f"source_{sr}_{ch}ch.f32"
    if not raw.is_file():
        tmp = d / "source.f32.part"
        # On the sound's own clock, as atrim, silencedetect (the cutter's pauses) and the render read it: a gap in its timestamps (a
        # dropped stretch in a recording, a join of two files) filled with silence, an overlap dropped. A plain decode closes a gap up,
        # so every second after it sat earlier here than in the cuts: the 60-minute proof take, five copies with 0.14 s between them,
        # failed the gate from its third copy on (7 Dec). 20 ms, so a container's millisecond rounding never moves a sample.
        ff_run([FF, "-v", "error", "-y", "-i", str(clip), "-map", "0:a:0", "-af", "aresample=async=1:min_hard_comp=0.02:first_pts=0",
                "-ac", str(ch), "-ar", str(sr), "-f", "f32le", str(tmp)], check=True)
        tmp.replace(raw)
    src = np.memmap(raw, dtype=np.float32, mode="r")
    src = src[:len(src) // ch * ch].reshape(-1, ch)
    joined = d / "joined.f32"
    with open(joined, "wb") as f:
        for a, b in ranges:
            f.write(np.asarray(src[max(0, int(round(a * sr))):max(0, int(round(b * sr)))]).tobytes())
    del src
    ff_run([FF, "-v", "error", "-y", "-f", "f32le", "-ar", str(sr), "-ac", str(ch), "-i", str(joined), "-ac", "1", "-ar", str(GATE_SR), str(wav)],
           check=True)


def voice_silences(clip, ranges, work, gap, db=-38.0, voiced=None):
    """THE GATE, by measure: the CUT's own voice (the ranges' source sound joined, no music, no effects: those would fill a pause)
    -> every silence longer than gap + PACE_MARGIN, in seconds of the cut"""
    wav = work / "gate_voice.wav"
    join_voice(clip, ranges, work, wav)
    total = sum(b - a for a, b in ranges)
    quiet = quiet_spans(wav, total, db, gap + PACE_MARGIN)
    if voiced:                                       # a quiet voice is not a silence (minus_voiced)
        import diarize
        quiet = minus_voiced(quiet, diarize.on_edit_clock(voiced, ranges), gap + PACE_MARGIN)
    return [(round(a, 2), round(b, 2)) for a, b in quiet]


def unmap(a, b, ranges):
    """a span on the cut's clock -> the same span on the source's clock (None if it crosses a cut)"""
    acc = 0.0
    for x, y in ranges:
        if acc <= a and b <= acc + (y - x) + 0.02:
            return (round(x + a - acc - 0.03, 3), round(min(y, x + b - acc + 0.03), 3))
        acc += y - x
    return None


def remap(t, ranges):
    acc = 0.0
    for a, b in ranges:
        if a <= t <= b:
            return acc + t - a
        acc += b - a
    return None


def ass_time(t):
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"


def on_edit_clock(words, ranges):
    """every word at every place it plays in the edit (a hook plays its words twice: up front and again in place), in edit order.
    A word whose time begins a moment before the cut lets it in is still said: it counts when at least 40% of it plays there (1 Jan: "Can"
    began 20 ms early and its caption was gone)"""
    out, acc, before = [], 0.0, (0.0, -1.0)
    for a, b in ranges:
        out += [(w, acc + max(s, a) - a, acc + min(e, b) - a) for w, s, e in words
                if a <= s <= b or (s < a and min(e, b) - a >= 0.4 * (e - s) > 0 and not before[0] <= s <= before[1])]
        before, acc = (a, b), acc + b - a
    return out


def sentences(ew):
    """(start, end, text) on the edit clock: words joined until . ? ! or a 1.5 s gap"""
    out, cur = [], []
    for w, s, e in ew:
        if cur and (s - cur[-1][2] > 1.5 or len(cur) >= 40):
            out.append((cur[0][1], cur[-1][2], " ".join(x for x, _, _ in cur)))
            cur = []
        cur.append((w.strip(), s, e))
        if w.strip()[-1:] in ".?!":
            out.append((cur[0][1], cur[-1][2], " ".join(x for x, _, _ in cur)))
            cur = []
    if cur:
        out.append((cur[0][1], cur[-1][2], " ".join(x for x, _, _ in cur)))
    return out


def pick_hook(words, ranges, lo=5.0, hi=10.0):
    """the Hook station: the densest 5-10 s of whole sentences, played first (a cold open), then the video from the top. Scored on
    words per second, a question (+1.5), a number (+0.8); never the opening itself (it is there already). Returns (source ranges, note)"""
    total = sum(b - a for a, b in ranges)
    if total < 30:
        return [], "hook: skipped, the video is under 30 s"
    ss = sentences(on_edit_clock(words, ranges))
    best = None
    for i in range(len(ss)):
        for j in range(i, len(ss)):
            t0, t1 = ss[i][0], ss[j][1]
            if t1 - t0 > hi:
                break
            if t1 - t0 < lo or t0 < 3.0:
                continue
            text = " ".join(x for _, _, x in ss[i:j + 1])
            score = len(text.split()) / (t1 - t0) + 1.5 * ("?" in text) + 0.8 * bool(re.search(r"\d", text))
            if best is None or score > best[0]:
                best = (score, t0 - 0.15, t1 + 0.3)
    if not best:
        return [], "hook: skipped, no 5-10 s run of whole sentences"
    _, h0, h1 = best
    src, acc = [], 0.0
    for a, b in ranges:                              # the edit window back onto the source, range by range
        x0, x1 = max(h0, acc), min(h1, acc + b - a)
        if x1 - x0 > 0.15:
            src.append((a + x0 - acc, a + x1 - acc))
        acc += b - a
    return src, f"hook: {int(h0 // 60)}:{int(h0 % 60):02d}-{int(h1 // 60)}:{int(h1 % 60):02d} of the edit plays first ({h1 - h0:.1f} s)"


def captions_ass(words, ranges, style, W, H, path, who=None):
    """the words moved onto the edit's clock, then one of the five named styles (caption_styles.py); who: the speaker turns (diarize.py)"""
    import caption_styles
    import diarize
    caption_styles.write_ass(on_edit_clock(words, ranges), W, H, style, path, who=diarize.on_edit_clock(who, ranges) if who else None)


def write_words(words, ranges, path):
    """the Upload text station's raw material: what was said, sentence by sentence, on the EDIT's clock ("[m:ss] sentence"), so the
    agent can write the title, the description and chapter times that match the finished video, not the raw clip"""
    lines = [(t, x) for t, _, x in sentences(on_edit_clock(words, ranges))]
    path.write_text("".join(f"[{int(t // 60)}:{int(t % 60):02d}] {x}\n" for t, x in lines), encoding="utf-8")
    return path


def pick_short(words, ranges, lo=25.0, hi=60.0):
    """the Shorts station's window on the edit clock: a 60 s edit or shorter is its own short; otherwise the best 25-60 s of whole
    sentences (words per second, +1.5 for a question, +0.8 for a number, a nudge toward ~45 s). Returns (t0, t1) or None"""
    got = pick_shorts(words, ranges, (1, 1), lo, hi)
    return got[0] if got else None


def pick_shorts(words, ranges, want=(1, 1), lo=25.0, hi=60.0):
    """several windows that never overlap, best first. want = (least, most): a count N is (N, N); a range A-B keeps going past A only
    while a window scores at least 60% of the best one (the owner's Shorts station, 2 Dec: off, auto, a count, or a range)."""
    total = sum(b - a for a, b in ranges)
    if total <= hi:
        return [(0.0, total)]
    ss = sentences(on_edit_clock(words, ranges))
    cands = []
    for i in range(len(ss)):
        for j in range(i, len(ss)):
            t0, t1 = ss[i][0], ss[j][1]
            if t1 - t0 > hi:
                break
            if t1 - t0 < lo:
                continue
            text = " ".join(x for _, _, x in ss[i:j + 1])
            score = (len(text.split()) / (t1 - t0) + 1.5 * ("?" in text) + 0.8 * bool(re.search(r"\d", text))
                     - abs(t1 - t0 - 45) / 30)
            cands.append((score, max(0.0, t0 - 0.2), min(total, t1 + 0.4)))
    cands.sort(reverse=True)
    least, most = want
    picked = []
    for score, t0, t1 in cands:
        if len(picked) >= most:
            break
        if len(picked) >= least and score < 0.6 * cands[0][0]:
            break
        if all(t1 <= a or t0 >= b for _, a, b in picked):
            picked.append((score, t0, t1))
    return [(a, b) for _, a, b in picked]


def render_short(clip, words, ranges, window, screen, style, dst, enc, work, who=None):
    """the Shorts station: the window cut again from the SOURCE (not the finished edit, so the captions are made for the tall frame),
    1080x1920: a camera clip cropped to its centre, a screen recording fitted whole over a blurred copy of itself; karaoke captions
    in the lower part (punch or full-schizo when that was the pick; none when captions are off); the voice at -14 LUFS, no music or sounds (the platforms add their own)"""
    h0, h1 = window
    src, acc = [], 0.0
    for a, b in ranges:
        x0, x1 = max(h0, acc), min(h1, acc + b - a)
        if x1 - x0 > 0.15:
            src.append((a + x0 - acc, a + x1 - acc))
        acc += b - a
    if not src:
        return None
    src = on_grid(src)                               # whole frames: its captions and its render on one clock (Anorak 8 Dec)
    pieces = render_pieces(clip, [(a, b, "") for a, b in src], work, dst.stem)        # bounded memory, as the main cut (5 Dec)
    fc = ["[0:v]setpts=PTS-STARTPTS[vc]", "[0:a]asetpts=PTS-STARTPTS[ac]"]
    if screen:
        fc.append("[vc]split[bg][fg];[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=30,"
                  "eq=brightness=-0.15[bgb];[fg]scale=1080:-2:flags=lanczos[fgs];[bgb][fgs]overlay=(W-w)/2:(H-h)/2,setsar=1[vt]")
    else:
        fc.append("[vc]crop=ih*9/16:ih,scale=1080:1920:flags=lanczos,setsar=1[vt]")
    last = "[vt]"
    if style != "off":
        import caption_styles
        import diarize
        ass = work / "short.ass"
        caption_styles.write_ass(on_edit_clock(words, src), 1080, 1920, style if style in ("punch", "full-schizo") else "karaoke", ass,   # karaoke sits low, off the face
                                 who=diarize.on_edit_clock(who, src) if who else None)
        fc.append(f"[vt]subtitles='{ass.as_posix().replace(':', chr(92) + ':')}'[vsub]")
        last = "[vsub]"
    fc.append("[ac]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]")
    (work / "short_graph.txt").write_text(";\n".join(fc), encoding="utf-8")
    total = sum(b - a for a, b in src)
    try:
        run_ff_enc(lambda e: [FF, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(pieces), "-filter_complex_script",
                              str(work / "short_graph.txt"), "-map", last, "-map", "[aout]", *e, "-pix_fmt", "yuv420p", "-c:a", "aac",
                              "-b:a", "160k", "-movflags", "+faststart", "-t", f"{total:.3f}", str(dst)], enc)
    finally:
        drop_parts(pieces.parent)
    return dst, total


def thumb_frame(clip, ranges, screen, work):
    """the Thumbnail station's frame: 30 moments spread over what the edit keeps, read from the SOURCE (no burned captions), each
    1280x720; a camera clip takes the frame with the biggest sharp face, a screen recording the sharpest frame. Writes
    work/thumb_frame.png and work/thumb_face.json ([x, y, w, h] on that frame, or null). False when OpenCV is missing."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return False
    finder = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    total = sum(b - a for a, b in ranges)
    best = None
    for i in range(30):
        t, left = total * (i + 0.5) / 30, total * (i + 0.5) / 30
        for a, b in ranges:                                  # the edit's moment back onto the source
            if left <= b - a:
                t = a + left
                break
            left -= b - a
        try:
            raw = ff_run([FF, "-v", "error", "-ss", f"{t:.2f}", "-i", str(clip), "-frames:v", "1", "-vf",
                                  "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720", "-f", "rawvideo", "-pix_fmt",
                                  "bgr24", "-"], capture_output=True, timeout=20).stdout
        except subprocess.TimeoutExpired:
            continue
        if len(raw) != 1280 * 720 * 3:
            continue
        img = np.frombuffer(raw, np.uint8).reshape(720, 1280, 3)
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        sharp = cv2.Laplacian(gray, cv2.CV_64F).var()
        faces = [] if screen else finder.detectMultiScale(gray, 1.05, 6, minSize=(100, 100))
        face = max(faces, key=lambda r: r[3]) if len(faces) else None
        score = sharp if screen else ((face[3] * 50 if face is not None else 0) + sharp ** 0.5)
        if best is None or score > best[0]:
            best = (score, img, None if face is None else [int(v) for v in face])
    if best is None:
        return False
    cv2.imwrite(str(work / "thumb_frame.png"), best[1])
    (work / "thumb_face.json").write_text(json.dumps(best[2]), encoding="utf-8")
    return True


def make_thumbs(job_file):
    """--thumbs (studio_run thumbs), after the agent wrote work/inbox/<job>.upload.txt: files that upload text beside the video as
    results/<job>.upload.txt (only this script writes in results: Merge Goat's LOW, 2 Dec), then, when the job chose a frame (the
    Thumbnail station on), the five thumbnails. Words: the upload text's THUMBNAIL line (2-4 words that do not repeat the title), else
    the title's first three words. Writes results/<job>-thumb-<style>.jpg for every style and results/<job>-thumb.jpg = the station's
    pick (default; a screen recording: screenshot)."""
    import shutil
    import thumbs
    kv = {}
    for line in settings_lines(Path(job_file).read_text(encoding="utf-8").splitlines()[1:]):
        if ":" in line:
            k, v = line.split(":", 1)
            kv[k.strip().lower()] = v.strip()
    job = kv.get("job", "")
    if not JOB_NAME.match(job):
        raise ValueError(f"bad job name: {job[:60]!r}")
    out_dir = (STUDIO / "results").resolve()
    work = HERE / "work" / job
    if not (out_dir / f"{job}.mp4").is_file():
        raise ValueError("run the job first (no video for it yet)")
    words, sect = "", None
    up = out_dir / f"{job}.upload.txt"
    inbox = HERE / "work" / "inbox" / f"{job}.upload.txt"
    filed = None
    upload_value = kv.get("upload-text", "auto")
    upload_parts = 0 if upload_value == "off" else int(upload_value[-1]) if re.fullmatch(r"on:parts-[1-7]", upload_value) else 7
    if inbox.is_file():                                  # the agent's upload text goes beside the video, by this script only
        shutil.copyfile(inbox, up)
        filed = str(up)
    titles, thumb_words = [], []                        # five combos (Anorak 6 Dec): line i of TITLE goes with line i of THUMBNAIL
    if up.is_file():
        for line in up.read_text(encoding="utf-8").splitlines():
            if line.strip().upper() in ("TITLE", "TITLES", "DESCRIPTION", "CHAPTERS", "THUMBNAIL", "THUMBNAILS"):
                sect = line.strip().upper().rstrip("S")
                continue
            text = re.sub(r"^\s*\d[.)]\s+", "", line).strip()  # "1. ..." numbering is allowed ("3.5 Sonnet" stays)
            if text and sect == "THUMBNAIL" and len(thumb_words) < 5:
                thumb_words.append(text)
            if text and sect == "TITLE" and len(titles) < 5:
                titles.append(text)
    title = titles[0] if titles else ""
    words = thumb_words[0] if thumb_words else ""
    if not (work / "thumb_frame.png").is_file():           # Thumbnail off for this job: only the upload text was filed
        return {"job": job, "upload_text": filed, "upload_parts": upload_parts, "thumbnail": None}
    state, _, detail = kv.get("thumbnail", "auto").lower().replace(" ", "").partition(":")
    face = json.loads((work / "thumb_face.json").read_text(encoding="utf-8"))
    pick = detail if detail in thumbs.STYLES else ("screenshot" if (work / "screen").exists() else "default")
    count = int(detail) if detail in ("1", "2", "3", "4", "5") else len(thumbs.STYLES)
    styles = list(thumbs.STYLES[:count])
    if pick not in styles:
        styles[-1] = pick
    made, combos = [], []
    for i, st in enumerate(styles):
        # combo i: its own words on style i, beside title i; fewer lines than five: the last ones repeat
        w_i = thumb_words[i] if i < len(thumb_words) else words
        t_i = titles[i] if i < len(titles) else title
        title_words = set(re.findall(r"\w+", t_i.casefold()))
        distinctive = [word for word in w_i.split() if word.casefold().strip(".,!?;:") not in title_words]
        w_i = " ".join(distinctive[:3])
        dst = out_dir / f"{job}-thumb-{st}.jpg"
        thumbs.compose(work / "thumb_frame.png", face, w_i, st, dst, FF, MEDIA / "fonts", work / "thumbs")
        made.append(str(dst))
        combos.append({"title": t_i, "words": w_i, "thumb": str(dst), "style": st})
    shutil.copyfile(out_dir / f"{job}-thumb-{pick}.jpg", out_dir / f"{job}-thumb.jpg")
    sheet = None
    if len(combos) > 1 and len(titles) > 1:                                  # the combos side by side, one picture for the thread
        sheet = str(thumbs.sheet([(c["thumb"], c["title"]) for c in combos], out_dir / f"{job}-combos.jpg", FF, MEDIA / "fonts",
                                 work / "thumbs"))
    return {"job": job, "upload_text": filed, "upload_parts": upload_parts, "thumbnail": str(out_dir / f"{job}-thumb.jpg"), "style": pick, "words": words, "all": made,
            "combos": combos, "sheet": sheet}


def _env_key(name):
    """one of the person's keys (the keychain writes them into the Oasis's environment and .env): from the environment the Oasis gives
    the job, else that one line of the Oasis's own .env (an agent running a verb from its shell). Never printed, never written."""
    key = (os.environ.get(name) or "").strip()
    if key:
        return key
    try:
        for line in (MEDIA.parents[1] / ".env").read_text(encoding="utf-8").splitlines():
            m = re.match(r"\s*(?:export\s+)?" + re.escape(name) + r"\s*=\s*(.*)$", line)
            if m:
                return m.group(1).strip().strip("'\"")
    except (OSError, IndexError):
        pass
    return ""


def _voice_key():
    return _env_key("ELEVENLABS_API_KEY")


def picture_keys():
    """the Illustration station's keys, OpenRouter first: {} when the person has neither (the station then skips itself)"""
    keys = {k: v for k, v in (("openrouter", _env_key("OPENROUTER_API_KEY")), ("fal", _env_key("FAL_KEY"))) if v}
    return keys


def face_at(film, t, W, H):
    """the largest face in the film's frame at t s, (x, y, w, h) on WxH, or None (no OpenCV, no face)"""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return None
    raw = ff_run([FF, "-v", "error", "-ss", f"{t:.2f}", "-i", str(film), "-frames:v", "1", "-vf", f"scale={W}:{H}", "-f", "rawvideo",
                  "-pix_fmt", "gray", "-"], capture_output=True, timeout=30).stdout
    if len(raw) != W * H:
        return None
    g = np.frombuffer(raw, np.uint8).reshape(H, W)
    found = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml").detectMultiScale(
        g, 1.1, 6, minSize=(int(H * 0.06), int(H * 0.06)))
    return tuple(int(v) for v in max(found, key=lambda f: f[2] * f[3])) if len(found) else None


def make_pictures(pictures_file):
    """THE ILLUSTRATION STATION (pictures.py): work/inbox/<job>.pictures.json -> the film with its pictures at results/<job>.mp4, the
    film without them kept as results/<job>-nopictures.mp4. No OpenRouter or fal key: skipped, nothing bought. Everything that can
    refuse is checked BEFORE the first picture is bought (Merge Goat's lesson on the voice press)."""
    import pictures
    path = Path(pictures_file).resolve()
    m = re.fullmatch(r"(studio-[0-9-]{6,40})\.pictures\.json", path.name)
    if path.parent != (HERE / "work" / "inbox").resolve() or not m or not path.is_file():
        raise ValueError("the pictures file must be work/inbox/<job>.pictures.json")
    job = m.group(1)
    out_dir = (STUDIO / "results").resolve()
    film = out_dir / f"{job}.mp4"
    keep = out_dir / f"{job}-nopictures.mp4"
    if not film.is_file():
        raise ValueError("run the job first (no video for it yet)")
    if keep.exists():
        raise ValueError(f"{keep.name} already exists: this film has its pictures; nothing changed")
    W, H, total = probe(film)[:3]
    items = pictures.read_pictures(path, job, total)
    keys = picture_keys()
    if not keys:
        return {"job": job, "illustration": "skipped: no OpenRouter or fal key (add one in the keychain: Character menu, Keys)", "pictures": 0}
    work = HERE / "work" / job / "pictures"
    work.mkdir(parents=True, exist_ok=True)
    cards, route = [], None
    for i, p in enumerate(items):
        progress("drawing the pictures", i / len(items), None, force=True)
        pic = work / f"picture_{i:02d}.img"
        route = pictures.make_picture(p["prompt"], keys, pic)
        cards.append((pic, p["at"], p["hold"], pictures.card_place(face_at(film, p["at"] + p["hold"] / 2, W, H), W, H)))
    progress("placing the pictures", 0.0, None, force=True)
    enc = (["-c:v", "h264_nvenc", "-preset", "p6", "-tune", "hq", "-rc", "vbr", "-cq", "21", "-b:v", "0"] if nvenc_ok() else CPU_ENC)
    tmp = out_dir / f"{job}.picturing.mp4"
    try:
        ff_run(pictures.overlay_args(FF, film, cards, W, H, enc, tmp), check=True, timeout=7200)
        if keep.exists():                                # appeared while this ran
            raise ValueError(f"{keep.name} already exists: this film has its pictures; nothing changed")
        film.replace(keep)
        tmp.replace(film)
    finally:
        tmp.unlink(missing_ok=True)                      # never a half-made film left in results
    return {"job": job, "out": str(film), "nopictures": str(keep), "pictures": len(cards),
            "illustration": f"{len(cards)} pictures drawn with {route}, shown beside the speaker",
            "at": [{"at": round(c[1], 1), "hold": round(c[2], 1), "prompt": p["prompt"][:120]} for c, p in zip(cards, items)]}


def make_voice(voice_file):
    """THE AI VOICE STATION (voice.py): work/inbox/<job>.voice.json -> the voiced film at results/<job>.mp4.
    With a take there: its 'before' pieces play before it and its 'after' pieces after it, each over a still of the film; the take
    itself is never touched (the unvoiced film is kept as results/<job>-novoice.mp4). Without a take: the 'scene' pieces in order
    are the whole film (narration from scratch)."""
    import voice
    path = Path(voice_file).resolve()
    m = re.fullmatch(r"(studio-[0-9-]{6,40})\.voice\.json", path.name)
    if path.parent != (HERE / "work" / "inbox").resolve() or not m or not path.is_file():
        raise ValueError("the voice file must be work/inbox/<job>.voice.json")
    job = m.group(1)
    vid, pieces = voice.read_pieces(path, job, [STUDIO / "results", STUDIO / "clips", MEDIA])
    key = _voice_key()
    if not key:
        raise ValueError("AI voice needs your own ElevenLabs key: add it in the keychain (Character menu, Keys)")
    out_dir = (STUDIO / "results").resolve()
    take = out_dir / f"{job}.mp4"
    work = HERE / "work" / job / "voice"
    work.mkdir(parents=True, exist_ok=True)
    has_take = take.is_file()
    if has_take and any(p["place"] == "scene" for p in pieces):
        raise ValueError("a scene over a picture inside a take is not built yet (or this job's film is already narrated): on a take, use 'before' and 'after'")
    if not has_take and any(not p["picture"] for p in pieces):
        raise ValueError("no take for this job: every piece is a scene with its picture (narration from scratch)")
    keep = out_dir / f"{job}-novoice.mp4"
    # Refused BEFORE the first voice is bought (Merge Goat, LOW on 3b2b42a0): a second press must not spend the person's credits.
    if has_take and keep.exists():
        raise ValueError(f"{keep.name} already exists: this take was voiced before; nothing changed")
    W, H = (probe(take)[:2] if has_take else (1920, 1080))
    enc = (["-c:v", "h264_nvenc", "-preset", "p6", "-tune", "hq", "-rc", "vbr", "-cq", "21", "-b:v", "0"] if nvenc_ok() else CPU_ENC)
    stills = {}
    if has_take:
        ff_run([FF, "-v", "error", "-y", "-i", str(take), "-frames:v", "1", str(work / "first.png")], check=True, timeout=60)
        ff_run([FF, "-v", "error", "-y", "-sseof", "-0.3", "-i", str(take), "-frames:v", "1", str(work / "last.png")], check=True, timeout=60)
        stills = {"before": work / "first.png", "after": work / "last.png"}
    made = {"before": [], "after": [], "scene": []}
    for i, p in enumerate(pieces):
        progress("voicing", i / len(pieces), None, force=True)
        mp3 = voice.tts(p["text"], vid, key, work / f"line_{i:02d}.mp3")       # the voice tags are voiced
        dur = audio_seconds(mp3) + 0.45
        ass = voice.caption_ass(voice.spoken(p["text"]), W, H, dur, work / f"line_{i:02d}.ass")   # and never shown
        clip = work / f"part_{i:02d}.mp4"
        ff_run(voice.scene_args(FF, p["picture"] or stills[p["place"]], mp3, dur, W, H, ass, enc, clip, dim=not p["picture"]), check=True, timeout=600)
        made[p["place"]].append(clip)
    progress("joining", 0.0, None, force=True)
    parts = made["before"] + ([take] if has_take else []) + made["after"] + made["scene"]
    tmp = out_dir / f"{job}.voicing.mp4"
    try:
        ff_run(voice.join_args(FF, parts, enc, tmp), check=True, timeout=7200)
        if has_take:
            if keep.exists():                            # appeared while this ran
                raise ValueError(f"{keep.name} already exists: this take was voiced before; nothing changed")
            take.replace(keep)
        elif take.exists():
            raise ValueError(f"{take.name} already exists: never overwritten")
        tmp.replace(take)
    finally:
        tmp.unlink(missing_ok=True)                      # never a half-made film left in results
    return {"job": job, "out": str(take), "seconds": round(probe(take)[2], 1), "voiced": len(pieces),
            "voice": "your own" if vid != voice.STOCK_VOICE else "a stock voice (George)",
            **({"novoice": str(out_dir / f"{job}-novoice.mp4")} if has_take else {})}


def beats_of(path, sr=22050):
    """the track's beat times (s): an onset envelope, its tempo by autocorrelation (70-180 bpm), the grid's phase by the strongest
    alignment. Good enough to cut music on a beat; returns [] when there is no clear pulse."""
    import numpy as np
    raw = ff_run([FF, "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"], capture_output=True,
                         timeout=60).stdout
    x = np.frombuffer(raw, np.float32)
    if len(x) < sr * 4:
        return []
    hop = 512
    frames = len(x) // hop
    energy = np.array([float(np.sum(x[i * hop:(i + 1) * hop] ** 2)) for i in range(frames)])
    onset = np.maximum(0.0, np.diff(np.log1p(energy * 1000), prepend=0.0))
    onset -= onset.mean()
    fps = sr / hop
    ac = np.correlate(onset, onset, mode="full")[len(onset) - 1:]
    lo, hi = int(fps * 60 / 180), int(fps * 60 / 70)
    if hi >= len(ac):
        return []
    period = lo + int(np.argmax(ac[lo:hi]))
    phase = max(range(period), key=lambda p: onset[p::period].sum())
    return [i / fps for i in range(phase, frames, period)]


def fit_music(track, length, dst, xfade=0.35):
    """the Hook station's music fitted to the hook (the owner, 1 Dec: 'if the hook is 40 s and the MP3 is 65, we cut something in the
    middle, with some fade, so it's not obvious ... it ends on the title or the sting'): it starts with the hook and ends ON ITS OWN
    ENDING when the hook ends. The track's last bars are kept whole (up to 70% of the hook, at most 12 s), the head runs from the start,
    and the two meet on beats with a short crossfade. A track shorter than the hook plays whole. Writes dst (WAV); returns the cut."""
    dur = audio_seconds(track)
    if dur <= length + 0.5:
        ff_run([FF, "-v", "error", "-y", "-i", str(track), "-t", f"{length:.3f}", str(dst)], check=True, timeout=60)
        return "whole"
    beats = beats_of(track) or [i * 0.5 for i in range(int(dur * 2))]
    want_tail = min(12.0, length * 0.7)
    best = None
    for bt in beats:                                    # the tail starts on a beat
        tail = dur - bt
        if not (want_tail * 0.6 <= tail <= want_tail * 1.4):
            continue
        for bh in beats:                                # the head ends on a beat
            total = bh + tail - xfade
            if bh < 0.5 or bh >= bt:
                continue
            err = abs(total - length) + 0.2 * abs(tail - want_tail)
            if best is None or err < best[0]:
                best = (err, bh, bt)
    if best is None:
        bh, bt = max(0.5, length - want_tail + xfade), dur - want_tail
    else:
        _, bh, bt = best
    bh = length - (dur - bt) + xfade                    # the tail stays whole and on its beat; the head takes the rounding
    ff_run([FF, "-v", "error", "-y", "-i", str(track), "-i", str(track), "-filter_complex",
                    f"[0:a]atrim=0:{bh:.3f},asetpts=PTS-STARTPTS[h];[1:a]atrim={bt:.3f},asetpts=PTS-STARTPTS[t];"
                    f"[h][t]acrossfade=d={xfade}:c1=qsin:c2=qsin[a]", "-map", "[a]", str(dst)], check=True, timeout=60)
    return f"{bh:.1f}s + the last {dur - bt:.1f}s"


class MemoryGuard(RuntimeError):
    pass


class Stalled(MemoryGuard):                      # reported the same way: one plain line on the Studio screen and in the thread
    pass


STALL_S = float(os.environ.get("STUDIO_STALL_S", 180))


def proc_cpu(pid):
    """a process's processor seconds so far (Windows: GetProcessTimes; elsewhere ps), None when unknown"""
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes
            h = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)
            if not h:
                return None
            try:
                c, e, k, u = (wintypes.FILETIME() for _ in range(4))
                if not ctypes.windll.kernel32.GetProcessTimes(h, ctypes.byref(c), ctypes.byref(e), ctypes.byref(k), ctypes.byref(u)):
                    return None
                f = lambda t: (t.dwHighDateTime << 32 | t.dwLowDateTime) / 1e7      # noqa: E731
                return f(k) + f(u)
            finally:
                ctypes.windll.kernel32.CloseHandle(h)
        out = subprocess.run(["ps", "-o", "cputime=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
        parts = [float(x) for x in out.replace("-", ":").split(":")] if out else []
        return sum(v * 60 ** i for i, v in enumerate(reversed(parts))) if parts else None
    except Exception:                                                     # noqa: BLE001
        return None


def total_ram():
    """this machine's installed memory in bytes (Windows: GlobalMemoryStatusEx; elsewhere sysconf)"""
    if os.name == "nt":
        import ctypes

        class MS(ctypes.Structure):
            _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong), ("ullTotalPhys", ctypes.c_ulonglong),
                        ("ullAvailPhys", ctypes.c_ulonglong), ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                        ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong), ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
        m = MS()
        m.dwLength = ctypes.sizeof(MS)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
        return int(m.ullTotalPhys)
    return int(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES"))


def proc_mem(pid):
    """one process's committed memory in bytes (Windows: PrivateUsage; Linux: VmRSS; macOS: ps rss), 0 when unknown"""
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes

            class PMC(ctypes.Structure):
                _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD), ("PeakWorkingSetSize", ctypes.c_size_t),
                            ("WorkingSetSize", ctypes.c_size_t), ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                            ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                            ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t), ("PrivateUsage", ctypes.c_size_t)]
            h = ctypes.windll.kernel32.OpenProcess(0x1000 | 0x0010, False, pid)     # QUERY_LIMITED_INFORMATION | VM_READ
            if not h:
                return 0
            try:
                c = PMC()
                c.cb = ctypes.sizeof(PMC)
                ok = ctypes.windll.psapi.GetProcessMemoryInfo(h, ctypes.byref(c), c.cb)
                return int(c.PrivateUsage) if ok else 0
            finally:
                ctypes.windll.kernel32.CloseHandle(h)
        if Path(f"/proc/{pid}/status").exists():
            for line in Path(f"/proc/{pid}/status").read_text().splitlines():
                if line.startswith("VmRSS:"):
                    return int(line.split()[1]) * 1024
            return 0
        out = subprocess.run(["ps", "-o", "rss=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
        return int(out or 0) * 1024
    except Exception:                                                     # noqa: BLE001
        return 0


def proc_created(pid):
    """when a process was created, comparable between processes (Windows: GetProcessTimes in 100 ns units; elsewhere minus
    its age in seconds from ps), None when unknown"""
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes
            h = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)        # QUERY_LIMITED_INFORMATION
            if not h:
                return None
            try:
                c, e, k, u = (wintypes.FILETIME() for _ in range(4))
                if not ctypes.windll.kernel32.GetProcessTimes(h, ctypes.byref(c), ctypes.byref(e), ctypes.byref(k), ctypes.byref(u)):
                    return None
                return c.dwHighDateTime << 32 | c.dwLowDateTime
            finally:
                ctypes.windll.kernel32.CloseHandle(h)
        out = subprocess.run(["ps", "-o", "etime=", "-p", str(pid)], capture_output=True, text=True, timeout=10).stdout.strip()
        if not out:
            return None
        days, _, rest = out.rpartition("-")
        parts = [int(x) for x in rest.split(":")]
        return -(int(days or 0) * 86400 + sum(v * 60 ** i for i, v in enumerate(reversed(parts))))
    except Exception:                                                     # noqa: BLE001
        return None


def descendants(root, pairs, created):
    """root and every process under it, from (pid, parent pid) pairs. A child counts only when it was created at or after its
    parent (created(pid) -> a time or None; None is never counted): a parent id is only a number, and an orphan whose dead
    parent's pid was later reused by the job, or by anything in its tree, is not the job's (Merge Goat on 559816ca, as procs.js
    chainRoot does)."""
    kids = {}
    for pid, ppid in pairs:
        if pid != ppid:
            kids.setdefault(ppid, []).append(pid)
    when = {}

    def at(p):
        if p not in when:
            when[p] = created(p)
        return when[p]
    seen, todo = [], [root]
    while todo:
        p = todo.pop()
        if p in seen:
            continue
        seen.append(p)
        for c in kids.get(p, []):
            if c not in seen and at(p) is not None and at(c) is not None and at(c) >= at(p):
                todo.append(c)
    return seen


def tree_pids(root):
    """root and every process under it (Windows: a Toolhelp snapshot; elsewhere ps; see descendants), [root] when unknown"""
    pairs = []
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes

            class PE(ctypes.Structure):
                _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                            ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD), ("cntThreads", wintypes.DWORD),
                            ("th32ParentProcessID", wintypes.DWORD), ("pcPriClassBase", ctypes.c_long), ("dwFlags", wintypes.DWORD),
                            ("szExeFile", ctypes.c_wchar * 260)]
            k32 = ctypes.windll.kernel32
            k32.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
            snap = k32.CreateToolhelp32Snapshot(0x2, 0)                  # TH32CS_SNAPPROCESS
            if not snap or snap == ctypes.c_void_p(-1).value:
                return [root]
            try:
                e = PE()
                e.dwSize = ctypes.sizeof(PE)
                ok = k32.Process32FirstW(ctypes.c_void_p(snap), ctypes.byref(e))
                while ok:
                    pairs.append((int(e.th32ProcessID), int(e.th32ParentProcessID)))
                    ok = k32.Process32NextW(ctypes.c_void_p(snap), ctypes.byref(e))
            finally:
                k32.CloseHandle(ctypes.c_void_p(snap))
        else:
            out = subprocess.run(["ps", "-A", "-o", "pid=,ppid="], capture_output=True, text=True, timeout=10).stdout
            for line in out.splitlines():
                p = line.split()
                if len(p) == 2:
                    pairs.append((int(p[0]), int(p[1])))
    except Exception:                                                     # noqa: BLE001
        return [root]
    return descendants(root, pairs, proc_created)


def tree_mem(root=None):
    """the committed memory of this job's whole process tree (its own python, the speech model in it, every ffmpeg), in bytes"""
    return sum(proc_mem(p) for p in tree_pids(root or os.getpid()))


MEM_SET = float(os.environ.get("STUDIO_MEM_LIMIT_GB", 0) or 0) > 0
MEM_LIMIT = int(float(os.environ.get("STUDIO_MEM_LIMIT_GB", 0) or 0) * 1e9) or total_ram() // 2
PEAK_MEM = [0]          # the biggest single ffmpeg (peak_ffmpeg_gb)
PEAK_TREE = [0]         # the whole job: its python and every process under it (peak_mem_gb)
GUARD_OVER = [0]        # the tree's bytes when the guard stopped the job, else 0
GUARD_GRACE_S = 15      # after stopping the programs under it: how long the job's own python gets to say it before it is ended


def guard_line():
    """the one sentence the station and the agent get when the guard stops a job"""
    whose = "set by STUDIO_MEM_LIMIT_GB" if MEM_SET else "half of this machine's memory"
    return (f"stopped to keep this machine usable: the edit's programs together used {GUARD_OVER[0] / 1e9:.1f} GB of memory, over the "
            f"limit of {MEM_LIMIT / 1e9:.1f} GB ({whose}); nothing was changed")


def start_mem_guard(job_name, every=1.0):
    """THE MEMORY GUARD over the whole job (Anorak 7 Dec, after Hustler's 0.7.8 run: Windows saw 4.8 GB in one ffmpeg and 2.5 GB in
    the job's python while the job's own log said 1.31, because the old guard read only the ffmpeg it ran, never itself). Every
    second it sums the private bytes of this python and every process under it. Over MEM_LIMIT it stops every program under the
    job, has the job end with guard_line(), and if the python itself is stuck (the speech model inside a GPU call) ends it after
    GUARD_GRACE_S with the same line, so the runner always gets an answer."""
    import _thread
    import signal
    import threading
    me = os.getpid()

    def watch():
        while True:
            m = tree_mem(me)
            PEAK_TREE[0] = max(PEAK_TREE[0], m)
            if m > MEM_LIMIT:
                GUARD_OVER[0] = m
                for p in tree_pids(me):
                    if p != me:
                        try:
                            os.kill(p, signal.SIGTERM)                    # Windows: TerminateProcess
                        except OSError:
                            pass
                _thread.interrupt_main()                                  # the job's own python code stops at its next line
                time.sleep(GUARD_GRACE_S)
                print(json.dumps({"error": guard_line(), "job": job_name}), flush=True)
                os._exit(1)
            time.sleep(every)
    threading.Thread(target=watch, daemon=True).start()


def run_ff(args, on_line=None):
    """an ffmpeg run, watched: its own memory is kept as peak_ffmpeg_gb (the job's MEMORY GUARD, start_mem_guard, watches the whole
    tree and stops it over MEM_LIMIT: then this raises MemoryGuard with guard_line()), and the stall watch. stdout lines go to on_line."""
    import threading
    # -nostdin and no stdin at all: an ffmpeg started in the background on Windows can wait forever on a console it does not have
    # (5 Dec: his final pass froze twice within its first second, on both encoders); warnings kept, so a stall leaves real lines
    args = [args[0], "-nostdin", *["warning" if (a == "error" and i and args[i - 1] == "-v") else a for i, a in enumerate(args)][1:]]
    pr = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE if on_line else subprocess.DEVNULL, stderr=subprocess.PIPE,
                          text=True, errors="replace")
    err = []

    def watch():
        while pr.poll() is None:
            PEAK_MEM[0] = max(PEAK_MEM[0], proc_mem(pr.pid))
            time.sleep(1.0)
    threading.Thread(target=watch, daemon=True).start()
    import collections
    tail = collections.deque(maxlen=20)              # ffmpeg's own last lines, kept for a stall or a failure
    stalled = []
    out_file = Path(args[-1]) if args and not str(args[-1]).startswith("-") else None

    def read_err():
        for line in pr.stderr:
            tail.append(line.rstrip())
        err.extend(list(tail)[-5:])

    def stall_watch():                               # THE STALL WATCH (Anorak 5 Dec): no output growth AND no processor time for STALL_S
        last_size, last_cpu, still_since = -1, None, time.time()
        while pr.poll() is None:
            size = out_file.stat().st_size if out_file and out_file.exists() else 0
            cpu = proc_cpu(pr.pid)
            if size != last_size or (cpu is not None and last_cpu is not None and cpu - last_cpu > 0.5):
                still_since = time.time()
            last_size, last_cpu = size, cpu if cpu is not None else last_cpu
            if time.time() - still_since > STALL_S:
                stalled.append(True)
                pr.kill()
                return
            time.sleep(5)
    t_err = threading.Thread(target=read_err, daemon=True)
    t_err.start()
    threading.Thread(target=stall_watch, daemon=True).start()
    if on_line:
        for line in pr.stdout:
            on_line(line)
    code = pr.wait()
    t_err.join(5)                                    # ffmpeg's own last lines, for the error the person reads
    if stalled:
        log = Path(str(out_file) + ".stall.log") if out_file else None
        if log:
            log.write_text("\n".join(tail) + "\n", encoding="utf-8")
        raise Stalled(f"the render stopped moving at {int(STAGE[1] * 100)} percent in {STAGE[0]}; nothing was changed"
                      + (f" (ffmpeg's last lines: {log.name})" if log else ""))
    if GUARD_OVER[0]:
        raise MemoryGuard(guard_line())
    if code != 0:
        raise subprocess.CalledProcessError(code, "ffmpeg", stderr="\n".join(err))
    return code


CLEANED = [0]


def drop_parts(d):
    """removes a pieces folder and counts its bytes in CLEANED (the result line says how much was cleaned)"""
    import shutil
    d = Path(d)
    if not d.exists() or os.environ.get("STUDIO_KEEP_PIECES"):
        return
    for f in d.rglob("*"):
        try:
            CLEANED[0] += f.stat().st_size if f.is_file() else 0
        except OSError:                              # gone between the listing and the look: nothing to count
            pass
    shutil.rmtree(d, ignore_errors=True)


def sweep_parts(work_root):
    """a job that was STOPPED (killed: no finally runs) leaves its parts: every job sweeps all pieces_* folders under work/ first"""
    for d in Path(work_root).glob("*/pieces_*"):          # only parts whose job is gone: each pieces folder names its job's pid
        try:
            pid = int((d / ".owner").read_text().strip())
        except (OSError, ValueError):
            pid = 0
        if d.is_dir() and not (pid and proc_cpu(pid) is not None):   # a job running beside this one keeps its own (Merge Goat)
            drop_parts(d)


PIECE_SPAN = 8.0      # a piece's ffmpeg sees at most this much source when it holds more than one cut (bounded memory by design)
PIECE_MAX = 20        # and at most this many cuts


FPS = 30                                             # the render's frame rate (every piece is made at it)


def on_grid(ranges):
    """the cuts on the render's frame grid (1/FPS s of the source), each one widened outward to whole frames (so no edge moves into a
    word), the next one never starting inside the last (both from the same source run). Every cut then has the same length in picture
    and in sound: before this the picture of each cut was rounded to whole frames and its sound was not, the concat started the next
    cut after the longer of the two, and a long take played later and later than its cut list (Anorak 8 Dec, the 60-minute proof:
    +7.2 s by its last cuts, the last 8 s never played; a 12-minute take lost its closing 1.2 s, and the captions, placed on the cut
    list's clock, ran ahead of the voice by as much)."""
    out, prev_b = [], None
    for a, b in ranges:
        a2 = math.floor(a * FPS + 1e-3) / FPS        # a thousandth of a frame of slack: a cut already on the grid (stored to 6 decimals)
        b2 = math.ceil(b * FPS - 1e-3) / FPS         # stays where it is when snapped again (render_pieces snaps once more)
        if out and prev_b is not None and a >= prev_b and a2 < out[-1][1]:   # it follows the cut before in the source: never inside it
            a2 = out[-1][1]
        out.append((round(a2, 6), round(max(b2, a2 + 1.0 / FPS), 6)))
        prev_b = b
    return out


def render_pieces(clip, cuts, work, tag, progress_stage=None, weight=(0.0, 1.0)):
    """THE CUT IN BOUNDED PIECES (5 Dec): one ffmpeg over a whole take with hundreds of trims from its one stream keeps every decoded frame
    until its branch's turn (42 GB on his 14-min take). Here the cuts, in their order, are grouped into pieces of at most PIECE_MAX cuts
    whose source spans at most PIECE_SPAN s (a single cut may be longer: one branch buffers nothing); each piece is its own ffmpeg, seeked
    to its span, writing a near-lossless part; the parts are read back in order through the concat demuxer (no join encode). cuts:
    [(a, b, vfilter_tail)]. Returns the concat list file, an input for the next ffmpeg (-f concat -safe 0 -i <it>)."""
    groups, cur = [], []
    for c in cuts:
        if cur and (len(cur) >= PIECE_MAX or max(x[1] for x in cur + [c]) - min(x[0] for x in cur + [c]) > PIECE_SPAN):
            groups.append(cur)
            cur = []
        cur.append(c)
    if cur:
        groups.append(cur)
    d = work / f"pieces_{tag}"
    d.mkdir(parents=True, exist_ok=True)
    (d / ".owner").write_text(str(os.getpid()), encoding="utf-8")      # the sweep leaves a live job's parts alone
    mid = ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-pix_fmt", "yuv420p", "-g", "30", "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2"]
    lst = []
    for k, g in enumerate(groups):
        # on the frame grid (on_grid; run() snaps the cut list itself, so the captions use the same cuts): the seek on a frame, the picture
        # made FPS first (its clock is then whole frames, whatever the source's rate) and trimmed by FRAME NUMBER, so it keeps exactly the
        # cut's frames (trim's seconds are rounded to the nearest frame and a half-frame edge tipped either way: +-1 frame on half the
        # cuts), and the sound trimmed to the cut exactly: the same length, so the concat starts every cut where the cut list says
        g = [(x, y, vf) for (x, y), (_, _, vf) in zip(on_grid([(a, b) for a, b, _ in g]), g)]
        s0 = max(0.0, math.floor((min(x[0] for x in g) - 1.0) * FPS + 1e-3) / FPS)
        span = max(x[1] for x in g) - s0 + 0.5
        fc = []
        for i, (a, b, vf) in enumerate(g):
            fa, fb = round((a - s0) * FPS), round((b - s0) * FPS)
            fc.append(f"[0:v]fps={FPS},trim=start_pts={fa}:end_pts={fb},setpts=PTS-STARTPTS{vf}[v{i}]")
            fc.append(f"[0:a]atrim={a - s0:.6f}:{b - s0:.6f},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,"
                      f"afade=t=in:d=0.01,afade=t=out:st={max(0.0, b - a - 0.012):.3f}:d=0.012[a{i}]")
        fc.append("".join(f"[v{i}][a{i}]" for i in range(len(g))) + f"concat=n={len(g)}:v=1:a=1[vc][ac]")
        gf = d / f"p{k:04d}.txt"
        gf.write_text(";\n".join(fc), encoding="utf-8")
        part = d / f"p{k:04d}.mkv"
        run_ff([FF, "-v", "error", "-y", "-ss", f"{s0:.3f}", "-t", f"{span:.3f}", "-i", str(clip), "-filter_complex_script", str(gf),
                "-map", "[vc]", "-map", "[ac]", *mid, str(part)])
        lst.append("file '" + part.as_posix().replace("'", "'\\''") + "'")       # a quote in a path (O'Brien) escaped for the concat demuxer
        if progress_stage:
            progress(progress_stage, weight[0] + weight[1] * (k + 1) / len(groups))
    listf = d / "list.txt"
    listf.write_text("\n".join(lst) + "\n", encoding="utf-8")
    return listf


CPU_ENC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21"]


def nvenc_ok():
    """the graphics card's encoder, tried for real: a 2-second 1080p test encode within 20 s (STUDIO_ENCODER=cpu: never)"""
    if os.environ.get("STUDIO_ENCODER", "").lower() == "cpu":
        return False
    try:
        return ff_run([FF, "-hide_banner", "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=30:d=2", "-c:v", "h264_nvenc", "-f", "null", "-"],
                              capture_output=True, timeout=20).returncode == 0
    except subprocess.TimeoutExpired:
        return False


def run_ff_enc(args_of, enc, on_line=None):
    """run_ff with the chosen encoder; a STALL on the graphics card's encoder is retried ONCE on the processor's (Anorak 5 Dec: the card
    froze his render at 61% for 80 min). args_of(enc) builds the command. Returns the line to add to the result, or None."""
    def staged(args, e):
        """TEST SWITCHES for the release gate (Hustler 6 Dec): STUDIO_TEST_STALL=nvenc stands the graphics card's encode still,
        STUDIO_TEST_STALL=render stands any render still: the same output path, read from a socket nobody writes to"""
        t = os.environ.get("STUDIO_TEST_STALL", "")
        if t == "render" or (t == "nvenc" and "h264_nvenc" in e):
            import random
            return [FF, "-v", "error", "-y", "-i", f"tcp://127.0.0.1:{random.randint(40000, 60000)}?listen=1", args[-1]]
        return args
    try:
        run_ff(staged(args_of(enc), enc), on_line)
        return None
    except Stalled:
        if "h264_nvenc" not in enc:
            raise
        run_ff(staged(args_of(CPU_ENC), CPU_ENC), on_line)
        return "the graphics card's encoder stopped moving; this render was redone on the processor's"


def layout_of(clip, dur, W, H, samples=20):
    """THE LAYOUT of a screen recording with a face camera (5 Dec, his ask twice: 'the fullscreen Oasis as the main canvas and my face,
    just me, in an amazingly looking frame'): from `samples` frames, the face (the LARGEST face the finder sees, his on his own takes:
    the person nearest the camera), the face camera's box around it, and the screen: the active pixels outside that box. None when no
    face shows in at least a third of the frames, or no screen region of a fair size is left (a camera clip keeps its own frame)."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return None
    finder = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    frames, faces = [], []
    for k in range(samples):
        t = dur * (k + 0.5) / samples
        raw = ff_run([FF, "-v", "error", "-ss", f"{t:.2f}", "-i", str(clip), "-frames:v", "1", "-vf", f"scale={W}:{H}",
                              "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, timeout=30).stdout
        if len(raw) != W * H:
            continue
        g = np.frombuffer(raw, np.uint8).reshape(H, W)
        frames.append(g)
        found = finder.detectMultiScale(g, 1.1, 6, minSize=(int(H * 0.06), int(H * 0.06)))
        if len(found):
            faces.append(max(found, key=lambda f: f[2] * f[3]))
    if len(frames) < 4 or len(faces) < len(frames) / 3:
        return None
    fx, fy, fw = (int(np.median([f[i] for f in faces])) for i in (0, 1, 2))
    act = np.stack(frames).max(0) > 20
    cx, cy = fx + fw // 2, fy + fw // 2
    # the screen, measured AWAY from the face (a face camera often overlaps the screen's corner): its rows from the columns well left or
    # right of the face, its columns from the rows well above or below it
    far = 3 * fw
    col_mask = np.ones(W, bool)
    col_mask[max(0, cx - far):min(W, cx + far)] = False
    row_mask = np.ones(H, bool)
    row_mask[max(0, cy - far):min(H, cy + far)] = False
    if not col_mask.any() or not row_mask.any():
        return None
    rows = np.where(act[:, col_mask].mean(1) > 0.5)[0]
    cols = np.where(act[row_mask, :].mean(0) > 0.5)[0]
    if not len(rows) or not len(cols):
        return None
    sx, sy, sx2, sy2 = int(cols.min()), int(rows.min()), int(cols.max()), int(rows.max())
    sw, sh = (sx2 - sx + 1) // 2 * 2, (sy2 - sy + 1) // 2 * 2
    if sw * sh < 0.3 * W * H or (sx <= cx <= sx2 and sy <= cy <= sy2 and sw * sh > 0.9 * W * H):
        return None                                   # no separate screen (a full-frame camera, or the face inside the screen itself)
    side = min(int(fw * 2.2) // 2 * 2, W, H)
    ox = max(0, min(cx - side // 2, W - side))
    oy = max(0, min(cy - side // 2, H - side))
    return {"screen": [sx, sy, sw, sh], "face": [ox, oy, side], "faces_seen": f"{len(faces)} of {len(frames)} frames"}


def compose_graph(lay, W, H, zoom_spans):
    """the filter chain [0:v] -> [vc]: the screen fitted to the canvas over a blurred, darkened copy of itself, punch-ins on the screen
    only (zoompan per frame on the edit's own clock), his face in a gold-ringed circle bottom right"""
    sx, sy, sw, sh = lay["screen"]
    ox, oy, side = lay["face"]
    fh = H
    fw = min(W, int(sw * H / sh) // 2 * 2)
    z = "+".join(f"between(it,{a:.3f},{b:.3f})" for a, b in zoom_spans) or "0"
    D = round(H * 0.28) // 2 * 2
    ring = D + 12
    return [f"[0:v]split=3[lsc][lbg][lfc]",
            f"[lsc]crop={sw}:{sh}:{sx}:{sy},scale={fw}:{fh}:flags=lanczos,setsar=1,"
            f"zoompan=z='1+0.08*({z})':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s={fw}x{fh}:fps=30[lfg]",
            f"[lbg]crop={sw}:{sh}:{sx}:{sy},scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=40,eq=brightness=-0.3,setsar=1[lbb]",
            f"[lbb][lfg]overlay=({W}-w)/2:0[lbase]",
            f"color=c=0xD4AF37:s={ring}x{ring}:r=30,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(hypot(X-{ring / 2},Y-{ring / 2}),{ring / 2 - 1}),255,0)'[lring]",
            f"[lfc]crop={side}:{side}:{ox}:{oy},scale={D}:{D}:flags=lanczos,format=rgba,"
            f"geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(hypot(X-{D / 2},Y-{D / 2}),{D / 2 - 1}),255,0)'[lface]",
            f"[lbase][lring]overlay={W - ring - round(W * 0.025)}:{H - ring - round(H * 0.04)}:shortest=1[lb2]",
            f"[lb2][lface]overlay={W - ring - round(W * 0.025) + 6}:{H - ring - round(H * 0.04) + 6},setsar=1,format=yuv420p[vc]"]


def cut_in_words(words, ranges, audio, sr=16000, margin=0.03, loud_db=-32.0):
    """THE NO-CUT-IN-A-WORD GATE (Anorak 5 Dec): every edge of every kept piece, against the transcript's own word times (inside a word by
    more than `margin`) AND the sound at that point (louder than `loud_db` over 40 ms: a word Whisper stretched over a pause is quiet
    there and is no violation). Returns [(source_s, 'end'|'start', word)]."""
    import numpy as np
    out = []
    for i, (a, b) in enumerate(ranges):
        for t, side in ((a, "start"), (b, "end")):
            if (side == "start" and i == 0) or (side == "end" and i == len(ranges) - 1):
                continue
            w = next((x for x in words if x[1] + margin < t < x[2] - margin), None)
            if not w:
                continue
            k0, k1 = int((t - 0.02) * sr), int((t + 0.02) * sr)
            seg = audio[max(0, k0):max(0, k1)]
            db = 20 * np.log10(max(1e-9, float(np.sqrt(np.mean(seg ** 2))))) if len(seg) else -120
            if db > loud_db:
                out.append((t, side, w[0]))                  # exact: the repair finds the edge by it (rounded only for display)
    return out


def fix_cut_in_words(words, ranges, hits):
    """moves each violating edge OUT of its word, never into the next piece: an end goes to the word's end + EDGE_END, a start to the
    word's start - EDGE_START; where that reaches the neighbouring piece in the source (a cut inside running speech, e.g. 'bro|what'),
    the two pieces are JOINED and the cut is gone (keeping a sound beats chopping a word). Returns the new ranges."""
    rs = [list(r) for r in ranges]
    for t, side, _ in hits:
        w = next((x for x in words if x[1] < t < x[2]), None)
        if not w:
            continue
        for i, r in enumerate(rs):
            if side == "end" and abs(r[1] - t) < 1e-6:
                r[1] = w[2] + EDGE_END
                if i + 1 < len(rs) and rs[i + 1][0] >= t and r[1] >= rs[i + 1][0] - 0.02:
                    r[1] = rs[i + 1][1]                          # joined with the next piece
                    rs[i + 1] = None
                break
            if side == "start" and abs(r[0] - t) < 1e-6:
                r[0] = max(0.0, w[1] - EDGE_START)
                if i and rs[i - 1] and rs[i - 1][1] <= t and r[0] <= rs[i - 1][1] + 0.02:
                    rs[i - 1][1] = r[1]                          # joined with the piece before
                    rs[i] = None
                break
        rs = [r for r in rs if r]
    return [tuple(r) for r in rs]


def repair_cut_in_words(words, ranges, audio, loud_db, rounds=3):
    """(ranges, found, left): measure, repair, measure again, up to `rounds` times"""
    found = cut_in_words(words, ranges, audio, loud_db=loud_db)
    hits = found
    for _ in range(rounds):
        if not hits:
            break
        ranges = fix_cut_in_words(words, ranges, hits)
        hits = cut_in_words(words, ranges, audio, loud_db=loud_db)
    return ranges, found, hits


def loudness(args):
    """integrated loudness (LUFS) of an ffmpeg audio input + filter chain, by ebur128"""
    r = ff_run([FF, "-hide_banner", "-nostats", *args, "-f", "null", "-"], capture_output=True, text=True, errors="replace")
    m = re.findall(r"I:\s+(-?[\d.]+) LUFS", r.stderr)
    return float(m[-1]) if m else None


def clip_kind(clip, samples=24):
    """'screen' or 'camera', and why: a screen recording shows no big face most of the time (a cursor, UI, a 3D world; a small facecam
    in a corner does not count). 24 frames spread over the clip (up to MAX_S), OpenCV's Haar face finder on each; a face at least 20%
    of the frame's height counts (measured on his own recordings: facecam bubbles 11-15%, talking heads 23-64%). Under 25% of the
    frames with one: a screen recording. None when OpenCV is missing (older setup)."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return None, "the face check needs OpenCV (run setup.py again)"
    _, _, dur = probe(clip)
    dur = min(dur, MAX_S)
    W = 480
    finder = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    seen = faces = 0
    for i in range(samples):
        t = dur * (i + 0.5) / samples
        try:                                                     # a broken clip must not stall the job (Merge Goat, ab57f56f)
            raw = ff_run([FF, "-v", "error", "-ss", f"{t:.2f}", "-i", str(clip), "-frames:v", "1", "-vf", f"scale={W}:-2,format=gray",
                                  "-f", "rawvideo", "-"], capture_output=True, timeout=20).stdout
        except subprocess.TimeoutExpired:
            continue
        if not raw or len(raw) % W:
            continue
        img = np.frombuffer(raw, np.uint8).reshape(-1, W)
        H = img.shape[0]
        seen += 1
        found = finder.detectMultiScale(img, scaleFactor=1.1, minNeighbors=6, minSize=(int(H * 0.2), int(H * 0.2)))
        faces += len(found) > 0
    if not seen:
        return None, "no frames could be read for the face check"
    kind = "screen" if faces < 0.25 * seen else "camera"
    return kind, f"a face in {faces} of {seen} frames"


def run(clip, captions, pacing, music, job, out, sfx=True, vfx=True, bed=None, corner=False, upload=False, hook=False, shorts=False, thumbnail=False,
        gap=None, fillers_on=None, quiet_db=-38.0, prompt=False, cloud_speakers=False, overlap_s=0.0, air_s=None):
    t0 = time.time()
    clip, out = Path(clip), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    work = HERE / "work" / job
    work.mkdir(parents=True, exist_ok=True)
    sweep_parts(HERE / "work")                       # parts a stopped job left behind (Anorak 5 Dec: they filled his disk's way)
    w, h, dur = probe(clip)
    dur = min(dur, MAX_S)
    hook, shorts, auto_skipped = honest_auto(hook, shorts, dur)   # what an auto station leaves alone on this take, and why
    H = 1080
    W = round(w * H / h / 2) * 2
    mode = ("thorough" if fillers_on is True else fillers_on) or None        # Filler words: None (off) | "fast" | "thorough"
    words = words_of(clip, dur, work, THOROUGH if (gap is not None and mode == "thorough") else None)
    spoken, note_spans = [], []
    if prompt:                                       # PROMPT INSIDE THE VIDEO: the instructions spoken into the take (notes.py), cut from it
        import notes as spoken_notes
        spoken = spoken_notes.find(words)
        note_spans = [(n["start"], n["end"]) for n in spoken if n["cut"]]
        words = [w for w in words if not any(a <= w[1] < b for a, b in note_spans)]
        (work / "spoken_notes.json").write_text(json.dumps(spoken, indent=1, ensure_ascii=False), encoding="utf-8")
    who, voiced, spk, diar_note = None, None, None, None
    setup = []
    if words:
        import http.client
        import diarize
        models = diarize.models_dir(CFG)
        progress("telling the voices apart", 0.0, None, force=True)
        d0 = time.time()
        key = _voice_key() if cloud_speakers else ""
        if key:
            try:
                flac = ff_run([FF, "-v", "error", "-t", f"{dur:.3f}", "-i", str(clip), "-map", "0:a:0",
                               "-af", "aresample=async=1:min_hard_comp=0.02:first_pts=0", "-ac", "1",
                               "-ar", "16000", "-f", "flac", "-"], capture_output=True, check=True).stdout
                who = diarize.scribe_turns(flac, key)
            except (OSError, ValueError, TypeError, KeyError, http.client.HTTPException, subprocess.CalledProcessError):
                who = None
        if not who and models:
            try:
                who = diarize.turns(load_audio(clip, dur), models)
            except (ImportError, RuntimeError, OSError, subprocess.CalledProcessError):
                who = None
        if who is None:
            diar_note = "Speaker labels are unavailable. Run Studio setup to install the local speaker models."
        else:
            voiced = who
            n = len({k for _, _, k in who})
            spk = [diarize.speaker_at(who, s0, e0) for _, s0, e0 in words]
            (work / "speakers.json").write_text(json.dumps({"speakers": n, "turns": who, "words": [[w0, s0, e0, k]
                                                           for (w0, s0, e0), k in zip(words, spk)]}, ensure_ascii=False), encoding="utf-8")
            diar_note = (f"diarization: {n} voice{'s' if n != 1 else ''} in {time.time() - d0:.0f} s"
                         + ("; captions coloured per speaker" if n > 1 and captions != "off" else ""))
            if n < 2:
                who = None                           # one voice: nothing to tell apart
    heard = time.time() - t0
    progress("cutting", 0.0, None, force=True)
    # NO REAL SPEECH, NO CUT (Anorak 8 Dec, Hustler's 12-s clip cut to 1.6 s from a misheard 'Ooooo'): with fewer than FEW_WORDS real
    # words there is nothing to pace by, so the clip is kept whole, uncut, and the result says so (kept_whole); the upload text is
    # still written (the guide's 4b)
    n_real = len(real_words(words))
    kept_whole = None
    if n_real < FEW_WORDS:
        kept_whole = f"the hearing found {n_real} real word(s), so the clip is kept whole, uncut"
        ranges, gate = [(0.0, dur)], None
        words = [x for x in words if _plain(x[0]) not in FILLERS]
    elif gap is not None:                            # the PACING and FILLER WORDS stations (4 Dec): measured, the same for every clip kind
        gate, extra = None, list(note_spans)          # the spoken notes are cut like the fillers the gate finds
        for attempt in range(4):
            for db in (quiet_db, quiet_db + 6, quiet_db + 10):  # a cut that fails the pacing gate is re-cut, stricter, never shown as it is
                quiet = minus_voiced(quiet_spans(clip, dur, db, gap + 0.05), voiced, gap + 0.05)   # a quiet voice is not a silence
                ranges, dropped = keep_ranges_paced(words, dur, gap, bool(mode), quiet, extra, spk)
                ranges = on_grid(ranges)              # the gate hears the cuts the render will make (whole frames)
                left = voice_silences(clip, ranges, work, gap, voiced=voiced)
                gate = {"pacing_s": gap, "fillers_cut": len(dropped) + len(extra), "silences_over": left, "quiet_db": db, "fillers_mode": mode}
                if not left:
                    break
            if gate["silences_over"]:
                raise ValueError(f"the pacing gate failed after 3 cuts: {len(gate['silences_over'])} silence(s) over {gap + PACE_MARGIN:.2f} s "
                                 f"in the cut's own voice, e.g. {gate['silences_over'][:3]}")
            if mode != "thorough":
                break
            # THE FILLERS-LEFT GATE (Anorak 4 Dec 14:05): a SECOND hearing of the cut's own voice; each filler still in it goes back to
            # the source and is cut; at most one per 5 minutes of the cut may stay, else the job refuses
            total_cut = sum(b - a for a, b in ranges)
            allowed = int(total_cut // 300)
            heard_cut = hear(load_audio(work / "gate_voice.wav", total_cut), THOROUGH, stage="gate")
            heard_all = [(s0, e0) for w0, s0, e0 in heard_cut if _plain(w0) in FILLERS]
            # a JOIN is where two kept pieces meet: the hearing often writes the click of a join down as "uh" (5 Dec, his tight-paced
            # 14-min take: 7 such "fillers" came back after every re-cut, each one at a join, and cutting there only made a new join).
            # Those are counted apart and never fail the gate; a filler away from any join is a real one and goes back to the source.
            joins, acc = [], 0.0
            for x, y in ranges[:-1]:
                acc += y - x
                joins.append(acc)
            at_join = lambda a, b: any(a - 0.25 <= j <= b + 0.25 for j in joins)     # noqa: E731
            still = [(a, b) for a, b in heard_all if not at_join(a, b)]
            gate.update(fillers_left=len(still), fillers_allowed=allowed, fillers_left_at=[round(a, 1) for a, _ in still[:5]],
                        fillers_heard_at_joins=len(heard_all) - len(still))
            # THE RECORD (Anorak 5 Dec: 'proven, not assumed'): every 'uh' the gate heard, its time in the cut, at a join or not, and
            # where it sits in the source (a join: the end of the piece before it and the start of the piece after), so each can be
            # heard in both and called a click or a real filler
            def src_of(t):
                acc2 = 0.0
                for x, y in ranges:
                    if acc2 <= t <= acc2 + (y - x):
                        return round(x + t - acc2, 2)
                    acc2 += y - x
                return None
            rec = [{"cut_s": round(a, 2), "len_s": round(b - a, 2), "at_join": at_join(a, b), "source_s": src_of(a),
                    "joins_near": [round(j, 2) for j in joins if a - 0.25 <= j <= b + 0.25]} for a, b in heard_all]
            (work / f"gate_round{attempt + 1}.json").write_text(json.dumps({"ranges": ranges, "heard": rec}, indent=1), encoding="utf-8")
            if len(still) <= allowed:
                break
            if attempt and len(still) >= gate.get("_prev_left", 1 << 30):    # FAIL EARLY: a re-cut that removed none gets no third try
                raise ValueError(f"the fillers gate failed: {len(still)} filler(s) left away from joins after a re-cut removed none "
                                 f"(at most {allowed}), e.g. at {[round(a, 1) for a, _ in still[:3]]} s")
            gate["_prev_left"] = len(still)
            back = [unmap(a, b, ranges) for a, b in still]
            new_spans = [x for x in back if x and not any(abs(x[0] - e[0]) < 0.05 and abs(x[1] - e[1]) < 0.05 for e in extra)]
            if not new_spans or attempt == 3:
                raise ValueError(f"the fillers gate failed: {len(still)} filler(s) left in the cut (at most {allowed}), e.g. at "
                                 f"{[round(a, 1) for a, _ in still[:3]]} s")
            extra += new_spans
        # the captions never show a filler: with Filler words OFF the um stays in the sound, not in the words on screen (Merge Goat)
        words = [x for i, x in enumerate(words) if i not in dropped and _plain(x[0]) not in FILLERS]
        drop_parts(work / "pieces_gate")             # the gate's 16 kHz copy of the source sound (join_voice)
    else:
        ranges = keep_ranges(words, dur, pacing)
        if pacing not in ("slow", "screen"):
            words = [x for x in words if not is_filler(x[0], pacing)]
    hook_note, hook_len = None, 0.0
    body = list(ranges)                              # the edit without the hook (the short is cut from it)
    if hook:
        hook_src, hook_note = pick_hook(words, ranges)
        if hook_src:
            ranges = hook_src + ranges
            hook_len = sum(b - a for a, b in hook_src)
    # PUNCH-INS, SPARINGLY (5 Dec, his note on the first tight-paced Studio edit: a zoom on every other cut flickered every 300 ms):
    # one only on a piece of at least 2.5 s, at least ZOOM_EVERY s of edit after the last one, held for that piece
    zooms, acc_z, last_z = [], 0.0, -1e9
    for i, (a, b) in enumerate(ranges):
        if i and b - a >= 2.5 and acc_z - last_z >= ZOOM_EVERY:
            zooms.append(1.12 if pacing in ("fast", "schizo") else 1.08)
            last_z = acc_z
        else:
            zooms.append(1.0)
        acc_z += b - a
    if not vfx:
        zooms = [1.0] * len(ranges)
    # the cut itself in bounded pieces (render_pieces; 5 Dec: one graph over the whole take reached 42 GB); the pass below reads them
    # GATE 1, NO CUT INSIDE A WORD (Anorak 5 Dec): measured on the transcript AND the sound; a violating edge is moved out of its word once,
    # then measured again: any left refuses the job before the render
    src_audio = load_audio(clip, dur)
    ranges, hits, left_hits = repair_cut_in_words(words, ranges, src_audio, (gate or {}).get("quiet_db", -32.0) if gap is not None else -32.0)
    zooms = (zooms + [1.0] * len(ranges))[:len(ranges)]      # a joined piece shortens the list: the zoom picks stay in order
    if left_hits:
        raise ValueError(f"the cut-in-a-word gate failed: {len(left_hits)} cut(s) inside a word, e.g. "
                         f"{[(round(float(t), 2), sd, wd) for t, sd, wd in left_hits[:3]]}")
    # ON THE FRAME GRID (on_grid, Anorak 8 Dec): from here every cut is whole frames, widened outward, so the captions, the punch-ins,
    # the hook and the render all run on one clock and the last words stay in
    ranges = on_grid(ranges)
    # SCHIZO AND MACHINE GUN: from here `ranges` is the PICTURE's cut list; a piece with a lead is heard that much before it is seen (overlap.py). The shorts
    # keep the plain cut (`body`, `body_words`)
    body_words, leads = words, []
    if (overlap_s or air_s is not None) and not kept_whole:
        import overlap
        ranges, leads = overlap.plan(ranges, words, src_audio, overlap_s, air_s)
        words = overlap.on_screen(words, ranges, leads)
        if hook_len:
            hook_len = sum(b - a for a, b in ranges[:len(hook_src)])
    # GATE 3, PUNCH-INS SPARING: at most one per ZOOM_EVERY s of edit (a station asking for more is the only way past it)
    zoom_spans, accz = [], 0.0
    for (a, b), z in zip(ranges, zooms):
        if z != 1.0:
            zoom_spans.append((accz, accz + b - a))
        accz += b - a
    if len(zoom_spans) > max(1, int(accz // ZOOM_EVERY) + 1):
        raise ValueError(f"the punch-in gate failed: {len(zoom_spans)} punch-ins in {accz:.0f} s (at most one per {ZOOM_EVERY:.0f} s)")
    lay = layout_of(clip, dur, W, H) if vfx is not None else None
    cuts = []
    for (a, b), z in zip(ranges, zooms):
        crop = f",crop=iw/{z}:ih/{z},scale={W}:{H}:flags=lanczos,setsar=1" if (z != 1.0 and not lay) else ""   # with a layout: on the screen only
        cuts.append((a, b, f",scale={W}:{H}:flags=lanczos,setsar=1{crop}"))
    progress("rendering", 0.0, None, force=True)
    r0 = time.time()
    pieces = render_pieces(clip, cuts, work, "main", "rendering", (0.0, 0.6))
    vchain = compose_graph(lay, W, H, zoom_spans) if lay else ["[0:v]setpts=PTS-STARTPTS[vc]"]
    # ONE LEVELER ONLY (5 Dec: two loudnorm in series stalled the final pass): the voice measured once and set to -16 LUFS by a fixed gain
    v_src = loudness(["-f", "concat", "-safe", "0", "-i", str(pieces), "-vn", "-af", "ebur128"])
    v_gain = (-16.0 - v_src) if v_src is not None else 0.0
    fc = [*vchain, f"[0:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume={v_gain:.2f}dB[voice]"]
    gates = {"cuts_in_words_found": len(hits), "cuts_in_words_left": 0, "punch_ins": len(zoom_spans),
             "layout": ({"screen": lay["screen"], "face": lay["face"], "faces_seen": lay["faces_seen"]} if lay else None)}
    total = sum(b - a for a, b in ranges)
    bed_file = MEDIA / "music" / f"{BEDS.get(bed) or PACE_BED.get(pacing, 'library/drive')}.mp3"
    vlast = "[vc]"
    if captions != "off":
        ass = work / "captions.ass"
        captions_ass(words, ranges, captions, W, H, ass, who)
        fc.append(f"{vlast}subtitles='{ass.as_posix().replace(':', chr(92) + ':')}'[vs]")
        vlast = "[vs]"
    if corner:
        zoomed = []
        acc2 = 0.0
        for (a, b), z in zip(ranges, zooms):
            if z != 1.0:
                zoomed.append((acc2, acc2 + b - a))
            acc2 += b - a
        cuts2, acc3 = [], 0.0
        for a, b in ranges[:-1]:
            acc3 += b - a
            cuts2.append(acc3)
        rows = []
        if captions != "off":
            rows.append((0, total, 0, f"CAPTIONS · {captions.upper()}"))
        if music == "on" and bed_file.exists():
            rows.append((0, total, 1, f"MUSIC · {(bed or PACE_BED.get(pacing, 'library/drive').split('/')[-1]).upper()}"))
        rows += [(s, e, 2, "PUNCH-IN ZOOM") for s, e in zoomed]
        if hook_len:
            rows.append((0, hook_len, 4, "HOOK · THE BEST SECONDS FIRST"))
        setup = setup_labels(job, clip, body, hook_len, total)         # a teaching film: each station named as it is set up
        rows += setup
        if sfx:
            rows.append((0, 0.9, 3, "SOUND · WHOOSH"))
            rows += [(t1, t1 + 0.6, 3, "SOUND · TICK") for t1 in tick_times(ranges, sfx)]    # only where a tick really plays (5 Dec)
        cass = work / "corner.ass"
        fs = round(H * 0.026)
        head = (f"[Script Info]\nScriptType: v4.00+\nPlayResX: {W}\nPlayResY: {H}\n\n[V4+ Styles]\n"
                "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
                "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
                f"Style: F,Arial,{fs},&H00FFFFFF,&H00FFFFFF,&H00000000,&HA0000000,1,0,0,0,100,100,1,0,3,6,0,9,0,{round(W * 0.03)},0,1\n\n"
                "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
        cass.write_text(head + "".join(f"Dialogue: 0,{ass_time(s)},{ass_time(e)},F,,0,0,{round(H * 0.04) + r * round(fs * 1.9)},,{txt}\n"
                                       for s, e, r, txt in rows if e > s), encoding="utf-8")
        fc.append(f"{vlast}subtitles='{cass.as_posix().replace(':', chr(92) + ':')}'[vk]")
        vlast = "[vk]"
    inputs, mix, k = ["-f", "concat", "-safe", "0", "-i", str(pieces)], ["[voice]"], 1
    cut_times = tick_times(ranges, sfx)
    if any(leads):                                   # the next sentence's first words, over the last ones of this, at the voice's own level
        inputs += ["-i", str(overlap.track(FF, clip, ranges, leads, work / "overlap.wav", ff_run))]
        fc.append(f"[{k}:a]aformat=sample_fmts=fltp:channel_layouts=stereo,volume={v_gain:.2f}dB[early]")
        mix.append("[early]")
        k += 1
        gates["joins_closed"] = sum(1 for x in leads if x)
    if sfx and (MEDIA / "sfx" / "open.mp3").exists():
        inputs += ["-i", str(MEDIA / "sfx" / "open.mp3")]
        fc.append(f"[{k}:a]aresample=48000,aformat=channel_layouts=stereo,volume={0.35 * float(sfx):.3f}[op]")
        mix.append("[op]")
        k += 1
    if sfx and cut_times and (MEDIA / "sfx" / "cut.mp3").exists():
        inputs += ["-i", str(MEDIA / "sfx" / "cut.mp3")]
        fc.append(f"[{k}:a]aresample=48000,aformat=channel_layouts=stereo,volume={0.22 * float(sfx):.3f},asplit={len(cut_times)}"
                  + "".join(f"[c{i}]" for i in range(len(cut_times))))
        for i, t in enumerate(cut_times):
            fc.append(f"[c{i}]adelay={int(t * 1000)}|{int(t * 1000)}[cd{i}]")
            mix.append(f"[cd{i}]")
        k += 1
    bed_used = False
    bed_file = MEDIA / "music" / f"{BEDS.get(bed) or PACE_BED.get(pacing, 'library/drive')}.mp3"
    hook_track = MEDIA / "music" / "library" / "hook.mp3"
    hook_cut = None
    if music == "on" and hook_len and hook_track.exists():   # the hook gets its own music, fitted to end on its own ending
        hook_wav = work / "hook_music.wav"
        hook_cut = fit_music(hook_track, hook_len, hook_wav)
        inputs += ["-i", str(hook_wav)]
        h_src = loudness(["-i", str(hook_wav), "-af", "ebur128"])
        h_gain = (-30.0 - h_src) if h_src is not None else -14.0
        fc.append(f"[{k}:a]aresample=48000,aformat=channel_layouts=stereo,volume={h_gain:.2f}dB,afade=t=in:d=0.15[hookm]")
        mix.append("[hookm]")
        k += 1
    if music == "on" and bed_file.exists():
        bed_used = True
        b_src = loudness(["-i", str(bed_file), "-af", "ebur128"])          # the bed measured once, set to -34 LUFS by a fixed gain
        b_gain = (-34.0 - b_src) if b_src is not None else -18.0
        start = hook_len if hook_cut else 0.0                # after a fitted hook the bed comes in under the body
        inputs += ["-stream_loop", "-1", "-i", str(bed_file)]
        bed_chain = (f"aresample=48000,aformat=channel_layouts=stereo,atrim=0:{total - start:.3f},volume={b_gain:.2f}dB,afade=t=in:d=1.5,"
                     f"afade=t=out:st={max(0.0, total - start - 2.5):.3f}:d=2.5")
        fc.append(f"[{k}:a]{bed_chain},adelay={int(start * 1000)}|{int(start * 1000)}[bed]")
        mix.append("[bed]")
        k += 1
    fc.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[aout]")
    enc = (["-c:v", "h264_nvenc", "-preset", "p6", "-tune", "hq", "-rc", "vbr", "-cq", "21", "-b:v", "0"] if nvenc_ok() else CPU_ENC)
    (work / "graph.txt").write_text(";\n".join(fc), encoding="utf-8")
    dst = out / f"{job}.mp4"
    speaker_text = None
    if who:
        lines = diarize.speaker_lines(on_edit_clock(words, ranges), diarize.on_edit_clock(who, ranges))
        if lines:
            speaker_text = out / f"{job}.transcript.txt"
            speaker_text.write_text("".join(f"[{int(t // 60)}:{int(t % 60):02d}] {x}\n" for t, x in lines), encoding="utf-8")
    words_txt = write_words(words, ranges, out / f"{job}.words.txt") if upload or thumbnail else None
    # GATE 2, THE MUSIC UNDER THE VOICE, MEASURED (Merge Goat on e1c81ea2: from the fixed gains it was arithmetic): the voice through its own
    # chain from the cut's pieces and the bed through its own chain (trim, fades), each by ebur128, BEFORE the render: a loud bed costs no render
    if bed_used:
        v_lufs = loudness(["-f", "concat", "-safe", "0", "-i", str(pieces), "-vn", "-af",
                           f"aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume={v_gain:.2f}dB,ebur128"])
        b_lufs = loudness(["-stream_loop", "-1", "-i", str(bed_file), "-af", f"{bed_chain},ebur128"])
        gates.update(voice_lufs=v_lufs, bed_lufs=b_lufs, bed_under_voice_db=round(v_lufs - b_lufs, 1) if v_lufs and b_lufs else None)
        if v_lufs is not None and b_lufs is not None and v_lufs - b_lufs < 18.0:
            drop_parts(pieces.parent)
            raise ValueError(f"the music gate failed: the bed is only {v_lufs - b_lufs:.1f} dB under the voice (at least 18); nothing was rendered")
    def on_line(line):                               # ffmpeg's own progress (out_time_us), turned into the status line (0.6-1.0)
        if line.startswith("out_time_us="):
            try:
                f = 0.6 + 0.4 * min(1.0, int(line.split("=", 1)[1]) / 1e6 / max(total, 1.0))
            except ValueError:
                return
            progress("rendering", f, (time.time() - r0) / f * (1 - f) if f > 0.02 else None)
    try:
        enc_note = run_ff_enc(lambda e: [FF, "-v", "error", "-y", "-nostats", "-progress", "pipe:1", *inputs, "-filter_complex_script",
                                         str(work / "graph.txt"), "-map", vlast, "-map", "[aout]", *e, "-pix_fmt", "yuv420p",
                                         "-bsf:v", "h264_metadata=sample_aspect_ratio=1/1", "-c:a", "aac", "-b:a", "160k",
                                         "-movflags", "+faststart", "-t", f"{total:.3f}", str(dst)], enc, on_line)
        if enc_note:
            gates["encoder"] = enc_note
    finally:                                         # the parts are GBs on a long take: gone once the final pass ends, or fails (Merge Goat)
        drop_parts(pieces.parent)
    # GATE 2, THE MUSIC UNDER THE VOICE (Anorak 5 Dec: at least 18 dB): both measured with ebur128, the voice from the cut's own pieces
    # through its chain, the bed through its own; a film whose bed is closer refuses (its file is set aside, never shown)
    framed = False
    if thumbnail:                                    # the frame now; the pictures after the agent wrote the words (--thumbs)
        framed = thumb_frame(clip, body, pacing == "screen", work)
        if pacing == "screen":
            (work / "screen").write_text("1", encoding="utf-8")
    short, more = None, []
    if shorts:                                       # True = one short; else (least, most) from a count or a range
        want = (1, 1) if shorts is True else shorts
        progress("short", 0.0, None, force=True)
        for n, window in enumerate(pick_shorts(body_words, body, want)):
            sdst = out / (f"{job}-short.mp4" if n == 0 else f"{job}-short-{n + 1}.mp4")
            if sdst.exists():
                continue
            got = render_short(clip, body_words, body, window, pacing == "screen", captions, sdst, enc, work, who)
            if got and n == 0:
                short = got
            elif got:
                more.append(str(got[0]))
    return {"job": job, "out": str(dst), "seconds_in": round(dur, 1), "seconds_out": round(total, 1), "cuts": len(ranges) - 1,
            **({"pace_gate": {k: v for k, v in gate.items() if not k.startswith("_")}} if gap is not None and gate else {}),
            **({"spoken_notes": [{"kind": n["kind"], "at": spoken_notes.at(n["start"]), "cut": n["cut"], "text": n["text"][:300]}
                                 for n in spoken]} if spoken else {}),
            **({"transcript": str(speaker_text)} if speaker_text else {}),
            **({"diarization": diar_note} if diar_note else {}),
            **({"setup_labels": [{"at": round(a, 1), "text": t} for a, _, _, t in setup]} if setup else {}), "heard_s": round(heard, 1), "total_s": round(time.time() - t0, 1), "peak_ffmpeg_gb": round(PEAK_MEM[0] / 1e9, 2), "peak_mem_gb": round(PEAK_TREE[0] / 1e9, 2), "mem_limit_gb": round(MEM_LIMIT / 1e9, 1), "cleaned_gb": round(CLEANED[0] / 1e9, 2), "gates": gates,
            "music": "on" if bed_used else ("off" if music == "off" else "off: no music bed in this install"),
            **({"kept_whole": kept_whole} if kept_whole else {}),
            "upload_text_enabled": bool(upload),
            **({"upload_words": str(words_txt)} if words_txt else {}), **({"hook": hook_note + (f"; its music fitted: {hook_cut}" if hook_cut else "")} if hook_note else {}),
            **({"short": str(short[0]), "short_s": round(short[1], 1)} if short else {}),
            **({"more_shorts": more} if more else {}),
            **({"auto_skipped": auto_skipped} if auto_skipped else {}),
            **({"thumbnail_next": "studio_run thumbs (the Oasis starts it by itself after DONE)"} if framed else {})}


STUDIO = Path(os.environ.get("STUDIO_DIR") or HERE.parent).resolve()     # the pack lives in <studio>/tyler (Summoner's contract)
CLIP_NAME = re.compile(r"^[\w-]{1,120}\.(mp4|mov|m4v|webm|mkv)$", re.I)
JOB_NAME = re.compile(r"^studio-[0-9-]{6,40}$")
NOTES_MARKER = "HIS NOTES"           # the job message's last block (studio.ts notesBlock): his words, never a setting; reading stops here
VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
RECORDING_LINE = re.compile(r"^\s*(recording|clip|video|file|path|take)\s*[:=]\s*(.*)$", re.I)
NOTES_LINE = re.compile(r"^\s*notes?\s*[:=]", re.I)


def settings_lines(lines):
    """a job message's lines up to its notes block (the owner's notes may say "clip: ..." and must never set the clip)"""
    out = []
    for l in lines:
        if l.strip().startswith(NOTES_MARKER):
            break
        out.append(l)
    return out


def rules_recording():
    """the recording the owner pointed the shrine at: <studio>/RULES.md's recording line (studio-rules.ts; the owner, 8 Dec: never
    copied), resolved, or None. Only the owner's routes write that file; this agent's tools cannot."""
    try:
        text = (STUDIO / "RULES.md").read_text(encoding="utf-8-sig")
    except OSError:
        return None
    for line in text.splitlines():
        if NOTES_LINE.match(line):
            return None
        if line.strip().startswith("#"):
            continue
        m = RECORDING_LINE.match(line)
        if m:
            p = m.group(2).strip().strip("\"'`").strip()
            if not local_video_path(p):
                return None
            rec = Path(p).resolve()
            return rec if local_video_path(str(rec)) else None      # a link that leads to a share is refused too
    return None


def local_video_path(p):
    """studio-rules.ts localVideoPath, at the door (Merge Goat on 6053f17b): a video on THIS PC only. On Windows a drive letter then a
    slash, no ':' after the drive (an NTFS stream C:\\v\\a.txt:s.mp4), so never \\\\server\\share (Windows would hand that server the
    user's NTLM credentials on the open) nor \\\\?\\C:\\...; elsewhere a path from /. No control characters; a video's suffix."""
    if not isinstance(p, str) or not p or len(p) > 1024 or re.search(r"[\x00-\x1f]", p):
        return False
    if os.name == "nt":
        if not re.match(r"^[A-Za-z]:[\\/]", p) or ":" in p[2:]:
            return False
    elif not p.startswith("/") or p.startswith("//"):
        return False
    return os.path.splitext(p)[1].lower() in VIDEO_EXTS


def clip_allowed(clip):
    """the clip a job may cut: a plain-named video in <studio>/clips (the old shrine), or exactly the recording RULES.md names"""
    if clip.parent == (STUDIO / "clips").resolve() and CLIP_NAME.match(clip.name) and clip.is_file():
        return True
    rec = rules_recording()
    same = rec is not None and os.path.normcase(str(rec)) == os.path.normcase(str(clip))
    return same and local_video_path(str(clip)) and clip.is_file()


DIALS = {"captions": ("off", "clean", "bold", "plain", "calm", "karaoke", "punch", "full-schizo"), "pacing": ("slow", "medium", "quick", "fast", "schizo"), "music": ("off", "on")}
def _library():
    try:
        return [t["name"] for t in json.loads((MEDIA / "music" / "library" / "library.json").read_text(encoding="utf-8"))["tracks"]]
    except (OSError, ValueError, KeyError):
        return []


# The Studio's music: only the takes the owner picked (1 Dec 2026), public/studio-pack/music/library/<name>.mp3 + library.json.
# music on:<name> picks one; auto picks by the cut (a screen recording or gentle cut: explore; medium: drive; machine-gun: drive-2).
BEDS = {**{n: f"library/{n}" for n in _library()}, "calm": "library/explore", "funk": "library/drive"}   # calm/funk: the old names
PACE_BED = {"slow": "library/explore", "screen": "library/explore", "medium": "library/drive", "quick": "library/drive", "fast": "library/drive-2", "schizo": "library/drive-2"}
# Studio v2 stations (Debugger's sets, 1 Dec): each auto | off | on | on:<detail>. stations.json is the ONE list of what the job really
# does, read by this job and the Oasis page alike (Anorak 15:03): a station moves from "soon" to "works" in the commit that makes it real.
STATIONS = json.loads((HERE / "stations.json").read_text(encoding="utf-8"))
NOT_BUILT = tuple(STATIONS.get("soon", {}))


SFX_GAIN = {"low": 0.55, "medium": 1.0, "max": 1.6}           # the Sound effects levels (the owner's show settings, 2 Dec)
MAX_SHORTS = 20                                                # a count has no ceiling on the station; the job stops at 20
# AUTO STAYS HONEST (a newcomer's defaults, 6 Dec, Tyler + Architect, decisions.md 14:34): on auto, Hook acts only on a take of at
# least a minute (a shorter take keeps its own opening) and Shorts makes none from a take under two minutes. 'on' always acts.
HOOK_AUTO_MIN_S = 60.0
SHORTS_AUTO_MIN_S = 120.0


def honest_auto(hook, shorts, seconds):
    """Hook and Shorts on 'auto' -> what they do on a take this long: (hook, shorts, [why each one left the take alone])."""
    skipped = []
    if hook == "auto":
        hook = seconds >= HOOK_AUTO_MIN_S
        if not hook:
            skipped.append(f"hook: auto, and the take is {seconds:.0f} s (under {HOOK_AUTO_MIN_S:.0f} s): it keeps its own opening")
    if shorts == "auto":
        shorts = seconds >= SHORTS_AUTO_MIN_S
        if not shorts:
            skipped.append(f"shorts: auto, and the take is {seconds:.0f} s (under {SHORTS_AUTO_MIN_S:.0f} s): no short")
    return hook, shorts, skipped


def short_count(value):
    """the Shorts station: off -> False; auto / on -> True (one); on:count:N -> (N, N); on:range:A-B -> (A, B)"""
    v = str(value).lower().replace(" ", "")
    if v == "off":
        return False
    if v in ("auto", "on"):
        return True
    m = re.fullmatch(r"on:count:(\d{1,3})", v) or re.fullmatch(r"on:range:(\d{1,3})-(\d{1,3})", v)
    if not m:
        raise ValueError(f"shorts: {value!r} (auto, off, on, on:count:N, on:range:A-B)")
    a = int(m.group(1))
    b = int(m.group(2)) if m.lastindex == 2 else a
    a, b = max(1, min(a, b)), min(MAX_SHORTS, max(a, b))
    return (min(a, b), b)


def paced(kv):
    """the PACING and FILLER WORDS stations (4 Dec) -> (gap seconds, fillers on). pacing: off (the old style-based pauses) | auto
    (natural, 200 ms) | on:tight | on:natural | on:relaxed | on:<ms> (50-2000). fillers: off | auto (= on) | on."""
    v = kv.get("pacing", "auto").lower().replace(" ", "")
    if v == "off":
        gap = None
    elif v in ("auto", "on"):
        gap = PACE["natural"]
    else:
        d = v.split(":", 1)[1] if v.startswith("on:") else ""
        if d in PACE:
            gap = PACE[d]
        elif d.isdigit() and 50 <= int(d) <= 2000:
            gap = int(d) / 1000
        else:
            raise ValueError(f"pacing: {v!r} (off, auto, on:tight, on:natural, on:relaxed, on:<ms 50-2000>)")
    f = kv.get("fillers", "auto").lower().replace(" ", "")
    modes = {"off": None, "auto": "thorough", "on": "fast", "on:fast": "fast", "on:thorough": "thorough"}
    if f not in modes:
        raise ValueError(f"fillers: {f!r} (off, auto = thorough, on = fast, on:fast, on:thorough)")
    return gap, modes[f]


def v2(kv):
    """the v2 station lines -> run()'s switches; returns (captions, pacing, music, sfx, vfx, bed, corner, notes, auto, upload, hook, shorts, send, thumbnail)"""
    def get(k, ok_details=()):
        v = kv.get(k, "auto").lower().replace(" ", "")
        state, _, detail = v.partition(":")
        if state not in ("auto", "off", "on") or (detail and detail not in ok_details):
            raise ValueError(f"{k}: {v!r} (auto, off, on{', on:' + '|'.join(ok_details) if ok_details else ''})")
        return state, detail
    import caption_styles
    cs, cd = get("captions", caption_styles.STYLES + tuple(caption_styles.ALIASES))
    captions = "off" if cs == "off" else caption_styles.name(cd or "karaoke")
    ss, sd = get("style", (*STYLES, "all"))                    # all: one film in each of the four (the Style skill's prompt)
    pacing = "slow" if ss == "off" else STYLES.get(sd, STYLES["vanilla"])[0]
    ms, md = get("music", tuple(BEDS))
    music = "off" if ms == "off" else "on"
    fs, fd = get("sfx", tuple(SFX_GAIN))                       # off | auto (= medium) | on:low | on:medium | on:max (2 Dec)
    sfx = 0.0 if fs == "off" else SFX_GAIN[fd or "medium"]
    vs = get("vfx")[0]
    vfx = vs != "off"
    corner = get("fx-corner")[0] != "off"                      # auto = on: the station exists for his film idea (1 Dec)
    upload = get("upload-text", tuple(f"parts-{index}" for index in range(1, 8)))[0] != "off"                    # auto = on: the words file is free; the agent writes the text
    hs = get("hook")[0]                                        # a cold open from the clip's own densest seconds; auto: only on a
    hook = "auto" if hs == "auto" else hs == "on"              # take of HOOK_AUTO_MIN_S or more (run() decides, it knows the length)
    sv = str(kv.get("shorts", "auto")).lower().replace(" ", "")  # one 9:16 short, its best 25-60 s; on:count:N; on:range:A-B;
    shorts = "auto" if sv == "auto" else short_count(sv)       # auto: one, only from a take of SHORTS_AUTO_MIN_S or more
    import thumbs
    thumbnail = get("thumbnail", tuple(thumbs.STYLES) + ("1", "2", "3", "4", "5"))[0] != "off"    # auto = on: five local thumbnails, no key (Anorak 15:26)
    us, ud = get("upload", ("unlisted", "public"))             # auto = OFF (Anorak 15:15): only a press of the station for this job
    send = (ud or "unlisted") if us == "on" else None          # uploads; unlisted unless public was chosen. The job itself never
                                                               # uploads: it tells the agent, who does it in the person's browser
    notes = [f"{k}: not built yet, skipped" for k in NOT_BUILT if kv.get(k, "auto").lower().startswith("on")]
    auto = {"style": ss == "auto", "vfx": vs == "auto"}       # what a screen recording may change (Anorak 15:03)
    return captions, pacing, music, sfx, vfx, (md or None), corner, notes, auto, upload, hook, shorts, send, thumbnail


def parse_job(text):
    """the STUDIO JOB message as Tyler saved it, checked (Merge Goat, 1 Dec): a clip only from <studio>/clips with a plain name (or,
    since 8 Dec, exactly the recording <studio>/RULES.md names), read only above the HIS NOTES block, a
    studio-<digits> job name, the output only <studio>/results/<job>.mp4 and never over an existing file, dials only from their lists"""
    lines = [l.strip() for l in settings_lines(text.strip().splitlines()) if l.strip() and not l.strip().startswith("```")]
    if "STUDIO JOB" in lines:                        # a line or a code fence the agent saved above it (0.7.8 gate, 5th try) is not the job
        lines = lines[lines.index("STUDIO JOB"):]
    if not lines or lines[0] != "STUDIO JOB":
        raise ValueError("not a STUDIO JOB message")
    kv = {}
    for l in lines[1:]:
        if ":" in l:
            k, v = l.split(":", 1)
            kv[k.strip().lower()] = v.strip()
    job = kv.get("job", "")
    if not JOB_NAME.match(job):
        raise ValueError(f"bad job name: {job[:60]!r}")
    if not local_video_path(kv.get("clip", "")):                # before resolve(): on Windows it opens the path, a share included
        raise ValueError("the clip must be a video on this PC (a drive path, never a \\\\server\\share or a stream)")
    clip = Path(kv.get("clip", "")).resolve()
    if not clip_allowed(clip):
        raise ValueError(f"the clip must be the recording the Studio's rules file names ({STUDIO / 'RULES.md'}) or a plain-named video file in {STUDIO / 'clips'}")
    out_dir = (STUDIO / "results").resolve()
    want = kv.get("output", "")
    if want and Path(want).resolve() != out_dir / f"{job}.mp4":
        raise ValueError(f"the output must be {out_dir / (job + '.mp4')}")
    if (out_dir / f"{job}.mp4").exists():
        raise ValueError(f"{job}.mp4 already exists: never overwritten")
    if "style" in kv or "sfx" in kv or "vfx" in kv:                     # a Studio v2 job (the stations)
        captions, pacing, music, sfx, vfx, bed, corner, notes, auto, upload, hook, shorts, send, thumbnail = v2(kv)
        gap, fillers_on = paced(kv)
        style = kv.get("style", "auto").lower().replace(" ", "").partition(":")[2]
        own = kv.get("pacing", "auto").strip().lower() == "auto"        # the style sets the pauses; before 1 Jan every style was cut at 200 ms
        each = {s: {"pacing": p, "gap": g if own else gap, "overlap_s": o, "air_s": air if own else None} for s, (p, g, o, air) in STYLES.items()}
        level = each.get(style)
        if level:
            gap = level["gap"]
        elif style == "all":
            taken = [s for s in each if (out_dir / f"{job}-{s}.mp4").exists()]
            if taken:
                raise ValueError(f"{job}-{taken[0]}.mp4 already exists: never overwritten")
            shorts = thumbnail = upload = False      # four films and nothing else
            send = None
        prompt_on = kv.get("prompt", "on").lower().replace(" ", "") != "off"        # Prompt inside the video: on unless off (5 Dec)
        return clip, job, out_dir, {"overlap_s": level["overlap_s"] if level else 0.0, "air_s": level["air_s"] if level else None, "each": each if style == "all" else None, "cloud_speakers": kv.get("speaker-labels") == "elevenlabs", "prompt": prompt_on,"gap": gap, "fillers_on": fillers_on, "captions": captions, "pacing": pacing, "music": music, "sfx": sfx, "vfx": vfx, "bed": bed,
                                    "corner": corner, "notes": notes, "auto": auto, "upload": upload, "hook": hook, "shorts": shorts, "send": send, "thumbnail": thumbnail}
    dials = {}
    for k, ok in DIALS.items():
        v = kv.get(k, ok[1] if k != "music" else "off").lower()
        if v not in ok:
            raise ValueError(f"{k}: {v!r} is not one of {', '.join(ok)}")
        dials[k] = v
    return clip, job, out_dir, dials


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="run one STUDIO JOB saved as a text file (never pass its values on a command line)")
    ap.add_argument("--job-file")
    ap.add_argument("--thumbs", metavar="JOB_FILE", help="after the job and the upload text: the five thumbnails")
    ap.add_argument("--voice", metavar="VOICE_FILE", help="AI voice: work/inbox/<job>.voice.json (voice.py): the voiced film")
    ap.add_argument("--pictures", metavar="PICTURES_FILE", help="Illustration: work/inbox/<job>.pictures.json (pictures.py): the film with its pictures")
    a = ap.parse_args()
    job = "?"
    if a.voice:
        try:
            print(json.dumps(make_voice(a.voice)), flush=True)
            os._exit(0)
        except (ValueError, OSError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
            print(json.dumps({"error": f"voice: {e}"}), flush=True)
            os._exit(2)
    if a.pictures:
        try:
            print(json.dumps(make_pictures(a.pictures)), flush=True)
            os._exit(0)
        except (ValueError, OSError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
            print(json.dumps({"error": f"illustration: {e}"}), flush=True)
            os._exit(2)
    if a.thumbs:
        try:
            print(json.dumps(make_thumbs(a.thumbs)), flush=True)
            os._exit(0)
        except (ValueError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
            print(json.dumps({"error": f"thumbnails: {e}"}), flush=True)
            os._exit(2)
    if not a.job_file:
        ap.error("--job-file (or --thumbs, --voice, --pictures)")
    try:
        clip, job, out_dir, d = parse_job(Path(a.job_file).read_text(encoding="utf-8"))
        start_mem_guard(job)                         # the whole job's memory, its own python included (Anorak 7 Dec)
        chose = []
        if any((d.get("auto") or {}).values()):        # auto on a screen recording: gentle pauses, no punch-in zooms (Anorak 15:03)
            kind, why = clip_kind(clip)
            if kind == "screen":
                if d["auto"]["style"]:
                    d["pacing"] = "screen"
                    d["bed"] = d.get("bed") or "explore"
                    chose.append(f"style auto: gentle (a screen recording: {why}); pauses follow the pacing station" if d.get("gap") is not None
                                 else f"style auto: gentle, only pauses over 4 s cut (a screen recording: {why})")
                if d["auto"]["vfx"]:
                    d["vfx"] = False
                    chose.append(f"video fx auto: no punch-in zooms (a screen recording: {why})")
            elif kind == "camera":
                chose.append(f"auto: medium pauses and punch-ins (a camera clip: {why})")
            else:
                chose.append(f"auto: camera defaults ({why})")
        def make(job, d):
            return run(clip, d["captions"], d["pacing"], d["music"], job, out_dir, sfx=d.get("sfx", True), vfx=d.get("vfx", True),
                      bed=d.get("bed"), corner=d.get("corner", False), upload=d.get("upload", False), hook=d.get("hook", False), shorts=d.get("shorts", False), thumbnail=d.get("thumbnail", False),
                      gap=d.get("gap"), fillers_on=d.get("fillers_on"), prompt=d.get("prompt", False),
                      cloud_speakers=d.get("cloud_speakers", False), overlap_s=d.get("overlap_s", 0.0), air_s=d.get("air_s"))
        if d.get("each"):                            # the clip is heard once; every style reads the same words
            res = {"job": job, "styles": []}
            for s, switches in d["each"].items():
                work = HERE / "work" / f"{job}-{s}"
                work.mkdir(parents=True, exist_ok=True)
                for heard_words in (HERE / "work" / f"{job}-{next(iter(d['each']))}").glob("words*.json"):
                    if heard_words.parent != work:
                        shutil.copy2(heard_words, work)
                res["styles"].append({"style": s, **make(f"{job}-{s}", {**d, **switches})})
            res["out"] = [r["out"] for r in res["styles"]]
        else:
            res = make(job, d)
        if d.get("notes"):
            res["notes"] = d["notes"]
        if chose:
            res["auto_chose"] = chose
        if d.get("send"):                        # the agent uploads it in the person's own signed-in browser (the guide's Upload part)
            res["upload_to_youtube"] = d["send"]
        print(json.dumps(res), flush=True)
        code = 0
    except BaseException as e:                       # noqa: BLE001  the memory guard stopped it: whatever broke, its one line
        if not GUARD_OVER[0] and not isinstance(e, (ValueError, MemoryGuard, subprocess.TimeoutExpired, subprocess.CalledProcessError)):
            raise
        if GUARD_OVER[0]:
            print(json.dumps({"error": guard_line(), "job": job}), flush=True)
            code = 1
        elif isinstance(e, ValueError):
            print(json.dumps({"error": f"refused: {e}", "job": job}), flush=True)
            code = 2
        elif isinstance(e, MemoryGuard):             # the plain line for the Studio's screen (Anorak 5 Dec)
            print(json.dumps({"error": str(e), "job": job}), flush=True)
            code = 1
        elif isinstance(e, subprocess.TimeoutExpired):   # a short ffmpeg step that ran out of its time limit (ff_run): one plain line
            print(json.dumps({"error": f"an ffmpeg step did not finish in {int(e.timeout)} s; nothing was changed", "job": job}), flush=True)
            code = 1
        else:
            why = (getattr(e, "stderr", None) or "").strip().splitlines()[-1:] or [""]
            print(json.dumps({"error": f"ffmpeg failed ({e.returncode}): {why[0][:300]}", "job": job}), flush=True)
            code = 1
    os._exit(code)                   # skip interpreter teardown: CUDA libraries can crash on unload
