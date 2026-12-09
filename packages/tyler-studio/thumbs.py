"""The Studio's Thumbnail station, keyless (Anorak 1 Dec 15:26): the best frame of the clip and a few words, composed locally in five
styles that follow the five samples on the Studio's wall. No image model, no key: ffmpeg + libass + the pack's own font (Anton, OFL).

    default     the frame full bleed, a big gold word beside the face          (wall: 1, genius hat + OASIS)
    one-word    the face on the left third, ONE huge white word on a gradient    (wall: 2, shocked + one word)
    cinematic   the frame darkened and graded, a white headline top left         (wall: 3, cinematic)
    editorial   paper, a black headline with a marker stroke, the frame as a card (wall: 4, hand-made editorial)
    screenshot  the frame tilted over a blurred copy, a red hand circle, a note  (wall: 5, real screenshot)

compose(frame_png, face, words, style, out_jpg, ff, fonts_dir): face = (x, y, w, h) on the 1280x720 frame or None."""
import subprocess
from pathlib import Path

STYLES = ("default", "one-word", "cinematic", "editorial", "screenshot")
W, H = 1280, 720
FONT = "Anton"


def _ass(path, events, w=W, h=H):
    head = ("[Script Info]\nScriptType: v4.00+\n" f"PlayResX: {w}\nPlayResY: {h}\nWrapStyle: 0\n\n[V4+ Styles]\n"
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
            "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
            f"Style: T,{FONT},100,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,1,0,1,8,4,7,0,0,0,1\n\n[Events]\n"
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
    Path(path).write_text(head + "".join(f"Dialogue: {layer},0:00:00.00,0:00:05.00,T,,0,0,0,,{text}\n" for layer, text in events),
                          encoding="utf-8")
    return path


def _esc(p):
    return Path(p).as_posix().replace(":", "\\:")


def _fit(words, box_w, max_size, per_char=0.27):  # Anton caps run about a quarter of their size wide (measured)
    """a font size so the longest line fits box_w (Anton's caps run about half their size wide)"""
    longest = max((len(x) for x in words.split("\\N")), default=1)
    return int(min(max_size, box_w / max(1, longest) / per_char))


def _lines(words, n):
    ws = words.upper().split()
    if len(ws) <= 1 or n == 1:
        return " ".join(ws)
    per = -(-len(ws) // n)
    return "\\N".join(" ".join(ws[i:i + per]) for i in range(0, len(ws), per))


def compose(frame_png, face, words, style, out_jpg, ff, fonts_dir, work):
    work = Path(work)
    work.mkdir(parents=True, exist_ok=True)
    words = " ".join(str(words).replace("{", "").replace("}", "").replace("\\", "").split())[:60] or "WATCH THIS"
    fx, fy, fw, fh = face or (W // 2 - 150, H // 2 - 150, 300, 300)
    face_left = fx + fw / 2 < W / 2
    fd = _esc(fonts_dir)
    sub = lambda p: f"subtitles='{_esc(p)}':fontsdir='{fd}'"           # noqa: E731
    ass = work / f"{style}.ass"
    inputs = ["-i", str(frame_png)]
    if style == "default":
        text = _lines(words, 2)
        room = (W - (fx + fw) - 70) if face_left else (fx - 70)        # the space beside the face, never over it
        size = _fit(text, max(320, min(620, room)), 300)
        x = 1240 if face_left else 40
        align = 9 if face_left else 7
        _ass(ass, [(1, f"{{\\an{align}\\pos({x},{H // 2 - size})\\fs{size}\\c&H3FC8F5&\\3c&H101010&\\bord12\\shad6\\4c&H80000000&}}{text}")])
        graph = f"[0:v]scale={W}:{H},eq=contrast=1.08:saturation=1.15,vignette=PI/5,{sub(ass)}[v]"
    elif style == "one-word":
        word = max(words.split() or ["WOW"], key=len).upper()          # the longest word carries the most meaning
        size = _fit(word, 760, 400, 0.30)
        cx = max(0, min(W - 430, int(fx + fw / 2 - 215)))
        _ass(ass, [(1, f"{{\\an5\\pos(850,{H // 2})\\fs{size}\\bord16\\shad0}}{word}")])
        inputs += ["-f", "lavfi", "-i", f"gradients=s={W}x{H}:c0=0x6A1FD1:c1=0xFF7A1A:x0=0:y0=0:x1={W}:y1={H}:d=1"]
        graph = (f"[1:v]trim=end_frame=1,setsar=1[bg];[0:v]scale={W}:{H},crop=430:{H}:{cx}:0,eq=contrast=1.1:saturation=1.2[f];"
                 f"[bg][f]overlay=0:0,drawbox=x=428:y=0:w=6:h={H}:color=black@0.9:t=fill,{sub(ass)}[v]")
    elif style == "cinematic":
        text = _lines(words, 2)
        size = _fit(text, 860, 210)
        _ass(ass, [(1, f"{{\\an7\\pos(56,48)\\fs{size}\\bord6\\shad4}}{text}")])
        graph = (f"[0:v]scale={W}:{H},eq=brightness=-0.06:contrast=1.15:saturation=0.9,colorbalance=rs=-0.08:bs=0.1:rh=0.08:bh=-0.06,"
                 f"vignette=PI/4,{sub(ass)}[v]")
    elif style == "editorial":
        lines = _lines(words, 3).split("\\N")
        size = _fit("\\N".join(lines), 640, min(200, int(620 / max(1, len(lines)) / 0.95)))
        ev, y = [], 70
        for i, ln in enumerate(lines):
            if i == len(lines) - 1:              # the marker stroke under the last line
                ev.append((0, f"{{\\an7\\pos(60,{y + int(size * 0.35)})\\bord0\\shad0\\c&H3AE8FF&\\p1}}m 0 0 l {int(len(ln) * size * 0.5)} 6 "
                              f"l {int(len(ln) * size * 0.5) + 8} {int(size * 0.62)} l 4 {int(size * 0.66)}{{\\p0}}"))
            ev.append((1, f"{{\\an7\\pos(64,{y})\\fs{size}\\c&H111111&\\bord0\\shad0}}{ln}"))
            y += int(size * 0.92)
        _ass(ass, ev)
        inputs += ["-f", "lavfi", "-i", f"color=c=0xF2ECE1:s={W}x{H}:d=1"]
        graph = (f"[0:v]scale=460:259,pad=480:279:10:10:color=white,rotate=-3*PI/180:c=none:ow=rotw(-3*PI/180):oh=roth(-3*PI/180)[card];"
                 f"[1:v]trim=end_frame=1,setsar=1[paper];[paper][card]overlay=760:{H // 2 - 150},{sub(ass)}[v]")
    elif style == "screenshot":
        cx, cy = int(190 + (fx + fw / 2) * 900 / W), int(90 + (fy + fh / 2) * 506 / H)
        rx, ry = int(max(fw, 160) * 900 / W * 0.75), int(max(fh, 160) * 506 / H * 0.75)
        text = _lines(words, 1)
        size = _fit(text, 1100, 170)
        ellipse = (f"m {cx - rx} {cy} b {cx - rx} {cy - ry} {cx + rx} {cy - ry} {cx + rx} {cy} "
                   f"b {cx + rx} {cy + ry} {cx - rx} {cy + ry} {cx - rx + 12} {cy + 6}")
        _ass(ass, [(1, f"{{\\an7\\pos(0,0)\\bord7\\3c&H2828E6&\\shad0\\1a&HFF&\\p1}}{ellipse}{{\\p0}}"),
                   (2, f"{{\\an1\\pos(60,{H - 40})\\fs{size}\\bord8\\shad3}}{text}")])
        graph = (f"[0:v]scale={W}:{H},split[a][b];[a]gblur=sigma=18,eq=brightness=-0.25[bg];"
                 f"[b]scale=900:506,rotate=-4*PI/180:c=none:ow=rotw(-4*PI/180):oh=roth(-4*PI/180)[s];[bg][s]overlay=170:70,{sub(ass)}[v]")
    else:
        raise ValueError(f"thumbnail style {style!r} (one of {', '.join(STYLES)})")
    (work / f"{style}_graph.txt").write_text(graph, encoding="utf-8")
    subprocess.run([ff, "-v", "error", "-y", *inputs, "-filter_complex_script", str(work / f"{style}_graph.txt"), "-map", "[v]",
                    "-frames:v", "1", "-q:v", "3", str(out_jpg)], check=True, timeout=60)
    return out_jpg


def sheet(pairs, out_jpg, ff, fonts_dir, work):
    """the five combos side by side, for the person to pick one (Anorak 6 Dec, item 3 of the owner's take): each thumbnail with its
    own title under it, three above and two below, one JPEG for the thread. pairs: [(thumb_jpg, title)]; at most five."""
    work = Path(work)
    work.mkdir(parents=True, exist_ok=True)
    pairs = list(pairs)[:5]
    cw, ch, band = 640, 360, 110
    cols = [(0, 0), (cw, 0), (2 * cw, 0), (cw // 2, ch + band), (cw // 2 + cw, ch + band)][:len(pairs)]
    ev = []
    for i, ((_, title), (x, y)) in enumerate(zip(pairs, cols)):
        ws = f"{i + 1}. " + " ".join(str(title).replace("{", "(").replace("}", ")").replace("\\", "/").split())[:84]
        rows, cur = [], ""
        for w in ws.split():                              # two lines of about 36 characters: the cell is 640 px wide at 30 px
            if cur and len(cur) + 1 + len(w) > 36:
                rows.append(cur)
                cur = w
            else:
                cur = f"{cur} {w}".strip()
        rows.append(cur)
        text = "\\N".join(rows[:2]) + ("..." if len(rows) > 2 else "")
        ev.append((1, f"{{\\an8\\pos({x + cw // 2},{y + ch + 12})\\fs30\\bord0\\shad0\\c&HF0F0F0&\\fnArial}}{text}"))
    ass = _ass(work / "sheet.ass", ev, 3 * cw, 2 * (ch + band))
    inputs = [x for p, _ in pairs for x in ("-i", str(p))]
    inputs += ["-f", "lavfi", "-i", f"color=c=0x141414:s={3 * cw}x{2 * (ch + band)}:d=1"]
    bg = len(pairs)
    graph = "".join(f"[{i}:v]scale={cw - 16}:{ch - 16},setsar=1[t{i}];" for i in range(len(pairs)))
    graph += f"[{bg}:v]trim=end_frame=1,setsar=1[c0];"
    for i, (x, y) in enumerate(cols):
        graph += f"[c{i}][t{i}]overlay={x + 8}:{y + 8}[c{i + 1}];"
    graph += f"[c{len(pairs)}]subtitles='{_esc(ass)}':fontsdir='{_esc(fonts_dir)}'[v]"
    (work / "sheet_graph.txt").write_text(graph, encoding="utf-8")
    subprocess.run([ff, "-v", "error", "-y", *inputs, "-filter_complex_script", str(work / "sheet_graph.txt"), "-map", "[v]",
                    "-frames:v", "1", "-q:v", "3", str(out_jpg)], check=True, timeout=60)
    return out_jpg
