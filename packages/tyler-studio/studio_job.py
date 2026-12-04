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
import os
import re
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


for _own in ("caption_styles", "thumbs"):               # the pack's own modules, by explicit path only
    _load_own(_own)
CFG = json.loads((HERE / "config.json").read_text(encoding="utf-8")) if (HERE / "config.json").exists() else {}
FF = CFG.get("ffmpeg") or "ffmpeg"
FP = CFG.get("ffprobe") or ""
MEDIA = Path(CFG.get("media") or HERE / "media")
os.environ.setdefault("HF_HOME", str(HERE / ".cache"))
MODEL = CFG.get("model_path") or CFG.get("model") or "small"
GAP = {"slow": 1.2, "medium": 0.6, "fast": 0.3, "screen": 4.0}       # "screen": auto on a screen recording, where the picture carries
KEEP = {"slow": 0.5, "medium": 0.25, "fast": 0.1, "screen": 2.0}      # the quiet stretches: only pauses over 4 s go, ~1 s kept each side
LEAD = {"screen": 1.5}                                                   # seconds kept before the first word and after the last
FILLERS = {"uh", "um", "uhm", "erm", "hmm", "mm", "ah"}
MAX_S = 1800.0                                  # 30 min (was 3: the owner's OBS film runs 10-15 min, Anorak 1 Dec)
_KEEP = None


def probe(clip):
    """(display width, height, seconds) through ffmpeg itself (an ffprobe is not always shipped)"""
    r = subprocess.run([FF, "-hide_banner", "-i", str(clip)], capture_output=True, text=True, errors="replace")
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
    r = subprocess.run([FF, "-hide_banner", "-i", str(path)], capture_output=True, text=True, errors="replace", timeout=30)
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", r.stderr)
    return int(d.group(1)) * 3600 + int(d.group(2)) * 60 + float(d.group(3)) if d else 0.0


def load_audio(clip, dur):
    import numpy as np
    raw = subprocess.run([FF, "-v", "error", "-t", f"{dur:.3f}", "-i", str(clip), "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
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


def whisper_model():
    from faster_whisper import WhisperModel
    try:
        import ctranslate2
        gpu = ctranslate2.get_cuda_device_count() > 0 and gpu_libs_ready()
    except Exception:                                                     # noqa: BLE001
        gpu = False
    if gpu:
        try:
            return WhisperModel(MODEL, device="cuda", compute_type="float16")
        except Exception:                                                 # noqa: BLE001
            pass
    return WhisperModel(MODEL, device="cpu", compute_type="int8")        # no NVIDIA GPU or its libraries: the CPU, slower


def words_of(clip, dur, work):
    cache = work / "words.json"
    if cache.exists():
        return [tuple(w) for w in json.loads(cache.read_text(encoding="utf-8"))]
    global _KEEP
    m = _KEEP = whisper_model()      # kept alive: freeing a CUDA model mid-run kills the process silently on Windows (1 Dec)
    # a prompt full of fillers makes Whisper WRITE the ums and uhs (it drops them otherwise: 4 Dec, the first live test cut none),
    # so the FILLER WORDS station can find them
    segs, _ = m.transcribe(load_audio(clip, dur), beam_size=5, word_timestamps=True, condition_on_previous_text=False,
                           initial_prompt="Umm, let me think, like, hmm... Okay, uh, here's what I'm, um, thinking.")
    words = [(w.word.strip(), w.start, w.end) for s in segs for w in (s.words or []) if w.word.strip()]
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


def drop_words(words, fillers_on):
    """FILLER-WORD REMOVAL (the owner, 4 Dec): ums and uhs, and the stumble he named on 2 Dec (a word or two said twice:
    'the the', 'if they, if they') -> the indexes to cut. Off = none."""
    if not fillers_on:
        return set()
    out = {i for i, (w, _, _) in enumerate(words) if _plain(w) in FILLERS}
    keep = [i for i in range(len(words)) if i not in out]
    for n in (2, 1):                                        # a repeated 2-word, then 1-word, run: the FIRST copy goes
        for k in range(len(keep) - 2 * n + 1):
            a, b = keep[k:k + n], keep[k + n:k + 2 * n]
            if any(i in out for i in a + b) or not all(_plain(words[i][0]) for i in a + b):
                continue
            if [_plain(words[i][0]) for i in a] == [_plain(words[i][0]) for i in b] and words[b[0]][1] - words[a[-1]][2] < 0.8:
                out.update(a)
    return out


def quiet_spans(clip, dur, db=-38.0, min_s=0.3):
    """the source's silences by the SOUND (ffmpeg silencedetect), not by the transcript: a breath, a pause the words don't show"""
    r = subprocess.run([FF, "-hide_banner", "-t", f"{dur:.3f}", "-i", str(clip), "-map", "0:a:0", "-af", f"silencedetect=noise={db}dB:d={min_s}",
                        "-f", "null", "-"], capture_output=True, text=True, errors="replace")
    st = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", r.stderr)]
    en = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r.stderr)]
    return list(zip(st, en + [dur] * (len(st) - len(en))))


def keep_ranges_paced(words, dur, gap, fillers_on, quiet=()):
    """the cut by the two stations: every pause longer than `gap` becomes exactly `gap` (half each side), fillers and stumbles go,
    and quiet the words don't show (quiet_spans) is cut the same way. Returns (ranges, dropped word indexes)."""
    drop = drop_words(words, fillers_on)
    ws = [w for i, w in enumerate(words) if i not in drop]
    if not ws:
        return [(0.0, dur)], drop
    half = gap / 2
    cut_words = sorted((words[i][1], words[i][2]) for i in drop)
    quiet_long = [(a, b) for a, b in quiet if b - a > gap]
    out, a = [], max(0.0, ws[0][1] - max(half, 0.12))
    for (_, _, e0), (_, s1, _) in zip(ws, ws[1:]):
        gone = [d for d in cut_words if d[1] > e0 and d[0] < s1]        # a filler or a stumble between these two words
        hush = any(q[1] > e0 and q[0] < s1 for q in quiet_long)        # or a silence the sound shows
        if s1 - e0 > gap or gone or hush:
            # only a REMOVED word holds an edge back; silence just triggers the cut (the word's own decay keeps its half gap)
            end = min([e0 + half] + [d[0] for d in gone if d[0] >= e0])
            start = max([s1 - half] + [d[1] for d in gone if d[1] <= s1])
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
    return [(max(0.0, x), min(dur, y)) for x, y in pieces if y - x > 0.1], drop


def voice_silences(clip, ranges, work, gap, db=-38.0):
    """THE GATE, by measure: the CUT's own voice (the ranges' source sound joined, no music, no effects: those would fill a pause)
    -> every silence longer than gap + PACE_MARGIN, in seconds of the cut"""
    wav = work / "gate_voice.wav"
    parts = "".join(f"[0:a]atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS[g{i}];" for i, (a, b) in enumerate(ranges))
    graph = parts + "".join(f"[g{i}]" for i in range(len(ranges))) + f"concat=n={len(ranges)}:v=0:a=1[o]"
    (work / "gate_graph.txt").write_text(graph, encoding="utf-8")
    subprocess.run([FF, "-v", "error", "-y", "-i", str(clip), "-filter_complex_script", str(work / "gate_graph.txt"), "-map", "[o]", "-ac", "1",
                    "-ar", "16000", str(wav)], check=True)
    total = sum(b - a for a, b in ranges)
    return [(round(a, 2), round(b, 2)) for a, b in quiet_spans(wav, total, db, gap + PACE_MARGIN)]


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
    """every word at every place it plays in the edit (a hook plays its words twice: up front and again in place), in edit order"""
    out, acc = [], 0.0
    for a, b in ranges:
        out += [(w, acc + s - a, acc + min(e, b) - a) for w, s, e in words if a <= s <= b]
        acc += b - a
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


def captions_ass(words, ranges, style, W, H, path):
    """the words moved onto the edit's clock, then one of the five named styles (caption_styles.py)"""
    import caption_styles
    caption_styles.write_ass(on_edit_clock(words, ranges), W, H, style, path)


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


def render_short(clip, words, ranges, window, screen, style, dst, enc, work):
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
    fc = []
    for i, (a, b) in enumerate(src):
        fc.append(f"[0:v]trim={a:.3f}:{b:.3f},setpts=PTS-STARTPTS,fps=30[v{i}]")
        fc.append(f"[0:a]atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,"
                  f"afade=t=in:d=0.01,afade=t=out:st={max(0.0, b - a - 0.012):.3f}:d=0.012[a{i}]")
    fc.append("".join(f"[v{i}][a{i}]" for i in range(len(src))) + f"concat=n={len(src)}:v=1:a=1[vc][ac]")
    if screen:
        fc.append("[vc]split[bg][fg];[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=30,"
                  "eq=brightness=-0.15[bgb];[fg]scale=1080:-2:flags=lanczos[fgs];[bgb][fgs]overlay=(W-w)/2:(H-h)/2,setsar=1[vt]")
    else:
        fc.append("[vc]crop=ih*9/16:ih,scale=1080:1920:flags=lanczos,setsar=1[vt]")
    last = "[vt]"
    if style != "off":
        import caption_styles
        ass = work / "short.ass"
        caption_styles.write_ass(on_edit_clock(words, src), 1080, 1920, style if style in ("punch", "full-schizo") else "karaoke", ass)   # karaoke sits low, off the face
        fc.append(f"[vt]subtitles='{ass.as_posix().replace(':', chr(92) + ':')}'[vsub]")
        last = "[vsub]"
    fc.append("[ac]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]")
    (work / "short_graph.txt").write_text(";\n".join(fc), encoding="utf-8")
    total = sum(b - a for a, b in src)
    subprocess.run([FF, "-v", "error", "-y", "-i", str(clip), "-filter_complex_script", str(work / "short_graph.txt"), "-map", last,
                    "-map", "[aout]", *enc, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
                    "-t", f"{total:.3f}", str(dst)], check=True)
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
            raw = subprocess.run([FF, "-v", "error", "-ss", f"{t:.2f}", "-i", str(clip), "-frames:v", "1", "-vf",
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
    for line in Path(job_file).read_text(encoding="utf-8").splitlines()[1:]:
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
    if inbox.is_file():                                  # the agent's upload text goes beside the video, by this script only
        shutil.copyfile(inbox, up)
        filed = str(up)
    title = ""
    if up.is_file():
        for line in up.read_text(encoding="utf-8").splitlines():
            if line.strip().upper() in ("TITLE", "DESCRIPTION", "CHAPTERS", "THUMBNAIL"):
                sect = line.strip().upper()
                continue
            if line.strip() and sect == "THUMBNAIL" and not words:
                words = line.strip()
            if line.strip() and sect == "TITLE" and not title:
                title = line.strip()
    words = words or " ".join(title.split()[:3]) or "WATCH THIS"
    if not (work / "thumb_frame.png").is_file():           # Thumbnail off for this job: only the upload text was filed
        return {"job": job, "upload_text": filed, "thumbnail": None}
    state, _, detail = kv.get("thumbnail", "auto").lower().replace(" ", "").partition(":")
    face = json.loads((work / "thumb_face.json").read_text(encoding="utf-8"))
    pick = detail if detail in thumbs.STYLES else ("screenshot" if (work / "screen").exists() else "default")
    made = []
    for st in thumbs.STYLES:
        dst = out_dir / f"{job}-thumb-{st}.jpg"
        thumbs.compose(work / "thumb_frame.png", face, words, st, dst, FF, MEDIA / "fonts", work / "thumbs")
        made.append(str(dst))
    shutil.copyfile(out_dir / f"{job}-thumb-{pick}.jpg", out_dir / f"{job}-thumb.jpg")
    return {"job": job, "upload_text": filed, "thumbnail": str(out_dir / f"{job}-thumb.jpg"), "style": pick, "words": words, "all": made}


def beats_of(path, sr=22050):
    """the track's beat times (s): an onset envelope, its tempo by autocorrelation (70-180 bpm), the grid's phase by the strongest
    alignment. Good enough to cut music on a beat; returns [] when there is no clear pulse."""
    import numpy as np
    raw = subprocess.run([FF, "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"], capture_output=True,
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
        subprocess.run([FF, "-v", "error", "-y", "-i", str(track), "-t", f"{length:.3f}", str(dst)], check=True, timeout=60)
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
    subprocess.run([FF, "-v", "error", "-y", "-i", str(track), "-i", str(track), "-filter_complex",
                    f"[0:a]atrim=0:{bh:.3f},asetpts=PTS-STARTPTS[h];[1:a]atrim={bt:.3f},asetpts=PTS-STARTPTS[t];"
                    f"[h][t]acrossfade=d={xfade}:c1=qsin:c2=qsin[a]", "-map", "[a]", str(dst)], check=True, timeout=60)
    return f"{bh:.1f}s + the last {dur - bt:.1f}s"


def nvenc_ok():
    return subprocess.run([FF, "-hide_banner", "-f", "lavfi", "-i", "color=c=black:s=256x144:d=0.1", "-c:v", "h264_nvenc", "-f", "null", "-"],
                          capture_output=True).returncode == 0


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
            raw = subprocess.run([FF, "-v", "error", "-ss", f"{t:.2f}", "-i", str(clip), "-frames:v", "1", "-vf", f"scale={W}:-2,format=gray",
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
        gap=None, fillers_on=None, quiet_db=-38.0):
    t0 = time.time()
    clip, out = Path(clip), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    work = HERE / "work" / job
    work.mkdir(parents=True, exist_ok=True)
    w, h, dur = probe(clip)
    dur = min(dur, MAX_S)
    H = 1080
    W = round(w * H / h / 2) * 2
    words = words_of(clip, dur, work)
    heard = time.time() - t0
    if gap is not None:                              # the PACING and FILLER WORDS stations (4 Dec): measured, the same for every clip kind
        gate = None
        for db in (quiet_db, quiet_db + 6, quiet_db + 10):  # a cut that fails the gate is re-cut, stricter, never shown as it is
            ranges, dropped = keep_ranges_paced(words, dur, gap, bool(fillers_on), quiet_spans(clip, dur, db, gap + 0.05))
            left = voice_silences(clip, ranges, work, gap)
            gate = {"pacing_s": gap, "fillers_cut": len(dropped), "silences_over": left, "quiet_db": db}
            if not left:
                break
        if gate["silences_over"]:
            raise ValueError(f"the pacing gate failed after 3 cuts: {len(gate['silences_over'])} silence(s) over {gap + PACE_MARGIN:.2f} s "
                             f"in the cut's own voice, e.g. {gate['silences_over'][:3]}")
        # the captions never show a filler: with Filler words OFF the um stays in the sound, not in the words on screen (Merge Goat)
        words = [x for i, x in enumerate(words) if i not in dropped and _plain(x[0]) not in FILLERS]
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
    zooms = [1.0 if i % 2 == 0 else 1.12 for i in range(len(ranges))] if pacing == "fast" else \
            [1.0 if i % 2 == 0 or i == 0 else 1.08 for i in range(len(ranges))]
    if not vfx:
        zooms = [1.0] * len(ranges)
    fc, vs, as_ = [], [], []
    for i, ((a, b), z) in enumerate(zip(ranges, zooms)):
        crop = f",crop=iw/{z}:ih/{z},scale={W}:{H}:flags=lanczos,setsar=1" if z != 1.0 else ""
        fc.append(f"[0:v]trim={a:.3f}:{b:.3f},setpts=PTS-STARTPTS,scale={W}:{H}:flags=lanczos,setsar=1{crop},fps=30[v{i}]")
        fc.append(f"[0:a]atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,"
                  f"afade=t=in:d=0.01,afade=t=out:st={max(0.0, b - a - 0.012):.3f}:d=0.012[a{i}]")
        vs.append(f"[v{i}]")
        as_.append(f"[a{i}]")
    fc.append("".join(v + a for v, a in zip(vs, as_)) + f"concat=n={len(ranges)}:v=1:a=1[vc][voice]")
    total = sum(b - a for a, b in ranges)
    bed_file = MEDIA / "music" / f"{BEDS.get(bed) or PACE_BED.get(pacing, 'library/drive')}.mp3"
    vlast = "[vc]"
    if captions != "off":
        ass = work / "captions.ass"
        captions_ass(words, ranges, captions, W, H, ass)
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
        if sfx:
            rows.append((0, 0.9, 3, "SOUND · WHOOSH"))
            rows += [(t1, t1 + 0.6, 3, "SOUND · TICK") for t1 in cuts2]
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
    inputs, mix, k = ["-i", str(clip)], ["[voice]"], 1
    cut_times, acc = [], 0.0
    for a, b in ranges[:-1]:
        acc += b - a
        cut_times.append(acc)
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
        fc.append(f"[{k}:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.2,afade=t=in:d=0.15[hookm]")
        mix.append("[hookm]")
        k += 1
    if music == "on" and bed_file.exists():
        bed_used = True
        start = hook_len if hook_cut else 0.0                # after a fitted hook the bed comes in under the body
        inputs += ["-stream_loop", "-1", "-i", str(bed_file)]
        fc.append(f"[{k}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{total - start:.3f},volume=0.11,afade=t=in:d=1.5,"
                  f"afade=t=out:st={max(0.0, total - start - 2.5):.3f}:d=2.5,adelay={int(start * 1000)}|{int(start * 1000)}[bed]")
        mix.append("[bed]")
        k += 1
    fc.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]")
    enc = (["-c:v", "h264_nvenc", "-preset", "p6", "-tune", "hq", "-rc", "vbr", "-cq", "21", "-b:v", "0"] if nvenc_ok()
           else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21"])
    (work / "graph.txt").write_text(";\n".join(fc), encoding="utf-8")
    dst = out / f"{job}.mp4"
    words_txt = write_words(words, ranges, out / f"{job}.words.txt") if upload else None
    subprocess.run([FF, "-v", "error", "-y", *inputs, "-filter_complex_script", str(work / "graph.txt"), "-map", vlast, "-map", "[aout]",
                    *enc, "-pix_fmt", "yuv420p", "-bsf:v", "h264_metadata=sample_aspect_ratio=1/1", "-c:a", "aac", "-b:a", "160k",
                    "-movflags", "+faststart", "-t", f"{total:.3f}", str(dst)], check=True)
    framed = False
    if thumbnail:                                    # the frame now; the pictures after the agent wrote the words (--thumbs)
        framed = thumb_frame(clip, body, pacing == "screen", work)
        if pacing == "screen":
            (work / "screen").write_text("1", encoding="utf-8")
    short, more = None, []
    if shorts:                                       # True = one short; else (least, most) from a count or a range
        want = (1, 1) if shorts is True else shorts
        for n, window in enumerate(pick_shorts(words, body, want)):
            sdst = out / (f"{job}-short.mp4" if n == 0 else f"{job}-short-{n + 1}.mp4")
            if sdst.exists():
                continue
            got = render_short(clip, words, body, window, pacing == "screen", captions, sdst, enc, work)
            if got and n == 0:
                short = got
            elif got:
                more.append(str(got[0]))
    return {"job": job, "out": str(dst), "seconds_in": round(dur, 1), "seconds_out": round(total, 1), "cuts": len(ranges) - 1,
            **({"pace_gate": gate} if gap is not None else {}),
            "heard_s": round(heard, 1), "total_s": round(time.time() - t0, 1),
            "music": "on" if bed_used else ("off" if music == "off" else "off: no music bed in this install"),
            **({"upload_words": str(words_txt)} if words_txt else {}), **({"hook": hook_note + (f"; its music fitted: {hook_cut}" if hook_cut else "")} if hook_note else {}),
            **({"short": str(short[0]), "short_s": round(short[1], 1)} if short else {}),
            **({"more_shorts": more} if more else {}),
            **({"thumbnail_next": "studio_job.py --thumbs <the same job file>"} if framed else {})}


STUDIO = Path(os.environ.get("STUDIO_DIR") or HERE.parent).resolve()     # the pack lives in <studio>/tyler (Summoner's contract)
CLIP_NAME = re.compile(r"^[\w-]{1,120}\.(mp4|mov|m4v|webm|mkv)$", re.I)
JOB_NAME = re.compile(r"^studio-[0-9-]{6,40}$")
DIALS = {"captions": ("off", "clean", "bold", "plain", "calm", "karaoke", "punch", "full-schizo"), "pacing": ("slow", "medium", "fast"), "music": ("off", "on")}
def _library():
    try:
        return [t["name"] for t in json.loads((MEDIA / "music" / "library" / "library.json").read_text(encoding="utf-8"))["tracks"]]
    except (OSError, ValueError, KeyError):
        return []


# The Studio's music: only the takes the owner picked (1 Dec 2026), public/studio-pack/music/library/<name>.mp3 + library.json.
# music on:<name> picks one; auto picks by the cut (a screen recording or gentle cut: explore; medium: drive; machine-gun: drive-2).
BEDS = {**{n: f"library/{n}" for n in _library()}, "calm": "library/explore", "funk": "library/drive"}   # calm/funk: the old names
PACE_BED = {"slow": "library/explore", "screen": "library/explore", "medium": "library/drive", "fast": "library/drive-2"}
# Studio v2 stations (Debugger's sets, 1 Dec): each auto | off | on | on:<detail>. stations.json is the ONE list of what the job really
# does, read by this job and the Oasis page alike (Anorak 15:03): a station moves from "soon" to "works" in the commit that makes it real.
STATIONS = json.loads((HERE / "stations.json").read_text(encoding="utf-8"))
NOT_BUILT = tuple(STATIONS.get("soon", {}))


SFX_GAIN = {"low": 0.55, "medium": 1.0, "max": 1.6}           # the Sound effects levels (the owner's show settings, 2 Dec)
MAX_SHORTS = 20                                                # a count has no ceiling on the station; the job stops at 20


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
    if f not in ("off", "on", "auto"):
        raise ValueError(f"fillers: {f!r} (off, on, auto)")
    return gap, f != "off"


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
    ss, sd = get("style", ("vanilla", "machine-gun"))
    pacing = "slow" if ss == "off" else ("fast" if sd == "machine-gun" else "medium")
    ms, md = get("music", tuple(BEDS))
    music = "off" if ms == "off" else "on"
    fs, fd = get("sfx", tuple(SFX_GAIN))                       # off | auto (= medium) | on:low | on:medium | on:max (2 Dec)
    sfx = 0.0 if fs == "off" else SFX_GAIN[fd or "medium"]
    vs = get("vfx")[0]
    vfx = vs != "off"
    corner = get("fx-corner")[0] != "off"                      # auto = on: the station exists for his film idea (1 Dec)
    upload = get("upload-text")[0] != "off"                    # auto = on: the words file is free; the agent writes the text
    hook = get("hook")[0] != "off"                             # auto = on: a cold open from the clip's own densest seconds
    shorts = short_count(kv.get("shorts", "auto"))             # auto = on: one 9:16 short, its best 25-60 s; on:count:N; on:range:A-B
    import thumbs
    thumbnail = get("thumbnail", thumbs.STYLES)[0] != "off"    # auto = on: five local thumbnails, no key (Anorak 15:26)
    us, ud = get("upload", ("unlisted", "public"))             # auto = OFF (Anorak 15:15): only a press of the station for this job
    send = (ud or "unlisted") if us == "on" else None          # uploads; unlisted unless public was chosen. The job itself never
                                                               # uploads: it tells the agent, who does it in the person's browser
    notes = [f"{k}: not built yet, skipped" for k in NOT_BUILT if kv.get(k, "auto").lower().startswith("on")]
    auto = {"style": ss == "auto", "vfx": vs == "auto"}       # what a screen recording may change (Anorak 15:03)
    return captions, pacing, music, sfx, vfx, (md or None), corner, notes, auto, upload, hook, shorts, send, thumbnail


def parse_job(text):
    """the STUDIO JOB message as Tyler saved it, checked (Merge Goat, 1 Dec): a clip only from <studio>/clips with a plain name, a
    studio-<digits> job name, the output only <studio>/results/<job>.mp4 and never over an existing file, dials only from their lists"""
    lines = [l.strip() for l in text.strip().splitlines() if l.strip()]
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
    clip = Path(kv.get("clip", "")).resolve()
    if clip.parent != (STUDIO / "clips").resolve() or not CLIP_NAME.match(clip.name) or not clip.is_file():
        raise ValueError(f"the clip must be a plain-named video file in {STUDIO / 'clips'}")
    out_dir = (STUDIO / "results").resolve()
    want = kv.get("output", "")
    if want and Path(want).resolve() != out_dir / f"{job}.mp4":
        raise ValueError(f"the output must be {out_dir / (job + '.mp4')}")
    if (out_dir / f"{job}.mp4").exists():
        raise ValueError(f"{job}.mp4 already exists: never overwritten")
    if "style" in kv or "sfx" in kv or "vfx" in kv:                     # a Studio v2 job (the stations)
        captions, pacing, music, sfx, vfx, bed, corner, notes, auto, upload, hook, shorts, send, thumbnail = v2(kv)
        gap, fillers_on = paced(kv)
        return clip, job, out_dir, {"gap": gap, "fillers_on": fillers_on, "captions": captions, "pacing": pacing, "music": music, "sfx": sfx, "vfx": vfx, "bed": bed,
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
    a = ap.parse_args()
    job = "?"
    if a.thumbs:
        try:
            print(json.dumps(make_thumbs(a.thumbs)), flush=True)
            os._exit(0)
        except (ValueError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
            print(json.dumps({"error": f"thumbnails: {e}"}), flush=True)
            os._exit(2)
    if not a.job_file:
        ap.error("--job-file (or --thumbs)")
    try:
        clip, job, out_dir, d = parse_job(Path(a.job_file).read_text(encoding="utf-8"))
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
        res = run(clip, d["captions"], d["pacing"], d["music"], job, out_dir, sfx=d.get("sfx", True), vfx=d.get("vfx", True),
                  bed=d.get("bed"), corner=d.get("corner", False), upload=d.get("upload", False), hook=d.get("hook", False), shorts=d.get("shorts", False), thumbnail=d.get("thumbnail", False),
                  gap=d.get("gap"), fillers_on=d.get("fillers_on"))
        if d.get("notes"):
            res["notes"] = d["notes"]
        if chose:
            res["auto_chose"] = chose
        if d.get("send"):                        # the agent uploads it in the person's own signed-in browser (the guide's Upload part)
            res["upload_to_youtube"] = d["send"]
        print(json.dumps(res), flush=True)
        code = 0
    except ValueError as e:
        print(json.dumps({"error": f"refused: {e}", "job": job}), flush=True)
        code = 2
    except subprocess.CalledProcessError as e:
        print(json.dumps({"error": f"ffmpeg failed ({e.returncode})", "job": job}), flush=True)
        code = 1
    os._exit(code)                   # skip interpreter teardown: CUDA libraries can crash on unload
