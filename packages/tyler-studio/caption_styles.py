"""The Studio's five caption styles: ONE set of names everywhere (the owner, 1 Dec: the selector and the previews must 'rhyme').

    plain        the phrase, white with a soft shadow, at the bottom
    calm         two lines in a dark box, each word filling from grey to warm orange as it is said
    karaoke      the phrase in bold white caps, the spoken word gold and a touch bigger
    punch        one word at a time, huge in the centre, popping in
    full-schizo  one word at a time, slammed in from 2.6x, each its own neon colour and tilt

write_ass(words, W, H, style, path): words = [(text, start_s, end_s)] already on the edit's clock. Burn it with ffmpeg's subtitles filter."""
import random

STYLES = ("plain", "calm", "karaoke", "punch", "full-schizo")
ALIASES = {"clean": "plain", "bold": "karaoke", "schizo": "full-schizo", "full_schizo": "full-schizo", "calm-box": "calm", "calm_box": "calm"}
NEON = ["&H00F5E13E&", "&H00FF4DFF&", "&H0040FF7A&", "&H0000D7FF&", "&H00FF9A2E&", "&H003CF0FF&", "&H00B469FF&"]


def name(style):
    s = ALIASES.get(style, style)
    if s not in STYLES:
        raise ValueError(f"caption style {style!r} (one of {', '.join(STYLES)})")
    return s


def _t(t):
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"


# DIARIZATION (6 Dec): with two voices or more, the first keeps the style's own colour and the others get one each, a line never
# mixing two speakers. full-schizo keeps its random neon (a colour there means nothing).
VOICE = [None, "&H00FFD8A0&", "&H00A8F0B4&", "&H00D8B4FF&", "&H0080E0FF&"]


def write_ass(words, W, H, style, path, who=None):
    """who: the speaker turns on the edit clock [(start, end, speaker)] (diarize.py), or None"""
    style = name(style)

    def voice(s, e):
        if not who or style == "full-schizo":
            return None
        from diarize import speaker_at
        k = speaker_at(who, s, e)
        return VOICE[k % len(VOICE)] if k else None

    def tint(col, tag="c"):
        return "{\\" + tag + col + "}" if col else ""
    rnd = random.Random(7)
    ew = [(w, s, e) for w, s, e in words if e > s]
    m = min(W, H)
    size = round(m * {"plain": 0.055, "calm": 0.05, "karaoke": 0.075, "punch": 0.16, "full-schizo": 0.15}[style] * (1.0 if W >= H else 1.15))
    margin = round(H * {"plain": 0.07, "calm": 0.08, "karaoke": 0.2, "punch": 0.0, "full-schizo": 0.0}[style])
    align = 5 if style in ("punch", "full-schizo") else 2
    if style == "calm":
        primary, secondary, outline_c, border, outline, shadow = "&H002E9AFF&", "&H00A0A0A0&", "&H50101010&", 3, max(4, size // 5), 0
    else:
        primary, secondary, outline_c, border, outline, shadow = "&H00FFFFFF&", "&H00FFFFFF&", "&H00000000&", 1, max(2, size // 12), max(1, size // 28)
    head = ("[Script Info]\nScriptType: v4.00+\n"
            f"PlayResX: {W}\nPlayResY: {H}\nWrapStyle: 0\n\n[V4+ Styles]\n"
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
            "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
            f"Style: C,Arial,{size},{primary},{secondary},{outline_c},&H64000000,1,0,0,0,100,100,0,0,{border},{outline},{shadow},"
            f"{align},{W // 12},{W // 12},{margin},1\n\n[Events]\n"
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
    ev = []
    if style in ("punch", "full-schizo"):                       # one word at a time
        for i, (w, s, e) in enumerate(ew):
            nxt = ew[i + 1][1] if i + 1 < len(ew) else e + 0.4
            word = w.upper().strip(",.")
            if style == "punch":
                tags = "{\\fscx150\\fscy150\\t(0,120,\\fscx100\\fscy100)}" + tint(voice(s, e))
            else:
                tags = ("{\\c" + rnd.choice(NEON) + "\\3c&H000000&\\frz" + f"{rnd.uniform(-9, 9):.1f}"
                        + "\\fscx260\\fscy260\\t(0,90,\\fscx100\\fscy100)}")
            ev.append((s, max(e, nxt - 0.02), tags + word))
    else:
        group, maxc = [], (42 if style in ("plain", "calm") else 18)

        def flush():
            if not group:
                return
            s0, e0 = group[0][1], group[-1][2] + 0.15
            col = voice(s0, group[-1][2])
            if style == "plain":
                ev.append((s0, e0, tint(col) + " ".join(w for w, _, _ in group)))
            elif style == "calm":                                # \kf: each word fills grey -> orange over its own length
                parts, t = [], s0
                for w, s, e in group:
                    if s - t > 0.01:
                        parts.append("{\\k" + str(round((s - t) * 100)) + "}")
                    parts.append("{\\kf" + str(max(1, round((e - s) * 100))) + "}" + w + " ")
                    t = e
                ev.append((s0, e0, tint(col, "1c") + "".join(parts).strip()))
            else:                                                # karaoke
                base = col or "&HFFFFFF&"
                for i, (w, s, e) in enumerate(group):
                    nxt = group[i + 1][1] if i + 1 < len(group) else e0
                    parts = [("{\\c&H4CC9F5&\\fscx107\\fscy107}" + x.upper() + "{\\c" + base + "\\fscx100\\fscy100}") if j == i
                             else x.upper() for j, (x, _, _) in enumerate(group)]
                    ev.append((s, nxt, tint(col) + " ".join(parts)))
            group.clear()

        for w, s, e in ew:
            if group and (len(" ".join(x for x, _, _ in group)) + len(w) > (maxc * 2 if style in ("plain", "calm") else maxc)
                          or s - group[-1][2] > 0.6 or group[-1][0][-1:] in ".?!"
                          or (who and voice(s, e) != voice(group[-1][1], group[-1][2]))):
                flush()
            group.append((w, s, e))
        flush()
    ev.sort(key=lambda x: x[0])                                  # never two captions at once
    # Each caption ends where the next begins when they are under 0.1 s apart: a gap of a frame or two shows as a blink (the old
    # 0.02 s gap between two words of one line left a frame without its caption, about one in eight words; check_frame_order
    # flagged them in every Studio film, 6 Dec). The end is exclusive in libass and both ends round alike in _t: no overlap.
    def end(i, s, e):
        own = max(e, s + 0.25) if i + 1 < len(ev) else max(e, s + 0.3)
        if i + 1 == len(ev):
            return own
        nxt = ev[i + 1][0]
        return nxt if own > nxt or nxt - own < 0.1 else own
    ev = [(s, end(i, s, e), x) for i, (s, e, x) in enumerate(ev)]
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + "".join(f"Dialogue: 0,{_t(s)},{_t(e)},C,,0,0,0,,{x}\n" for s, e, x in ev if e > s))
