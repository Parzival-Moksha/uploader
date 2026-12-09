"""The AI VOICE station (Anorak 6 Dec, from the owner's take: "the past 100 videos we made with my AI voice"; "please don't give me soon").

The agent writes what needs a voice; this module voices it and places it. One file, work/inbox/<job>.voice.json:

    {"job": "studio-...", "voice_id": "<optional: the person's own ElevenLabs voice>",
     "pieces": [{"place": "before", "text": "..."},                       # before the take, over its first frame
                {"place": "after",  "text": "..."},                       # after it, over its last frame
                {"place": "scene",  "text": "...", "picture": "<file>"}]} # a picture or a screen still, while the line is said

- On a take (results/<job>.mp4 exists): every "before" piece plays before it, every "after" piece after it, each over a still of
  the film with the line as a caption. The take itself is never touched: a person's own words are never replaced.
- With no take (narrate from scratch): the "scene" pieces in order make the whole film, each picture held while its line is said.
- The voice: the person's own (voice_id here, else OASIS_STUDIO_VOICE_ID), else a plain stock voice. Never anyone's cloned voice
  by default. The key: ELEVENLABS_API_KEY from the environment the Oasis starts the job with; none: a plain refusal.
- Pictures only from the studio's own folders (results/, clips/) or the Oasis's studio-pack; nothing else is read.
"""
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

STOCK_VOICE = "JBFqnCBsd6RMkjVDRZzb"           # ElevenLabs' premade "George": a plain narrator every account has
MODEL = os.environ.get("OASIS_STUDIO_VOICE_MODEL") or "eleven_v4_turbo"
FALLBACK_MODEL = "eleven_multilingual_v2"      # an account without v4 turbo
VOICE_ID = re.compile(r"^[A-Za-z0-9]{16,40}$")
PLACES = ("before", "after", "scene")
MAX_PIECES = 60
MAX_CHARS = 1200                                # one piece: about a minute of speech
PICTURE = re.compile(r"\.(png|jpe?g|webp)$", re.I)


def read_pieces(path, job, allowed_roots):
    """the voice file, checked: its job is this job, each piece a known place with plain text, pictures only under allowed_roots"""
    d = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(d, dict) or d.get("job") != job:
        raise ValueError(f"the voice file is not for {job}")
    vid = d.get("voice_id") or os.environ.get("OASIS_STUDIO_VOICE_ID") or STOCK_VOICE
    if not VOICE_ID.match(str(vid)):
        raise ValueError("voice_id: an ElevenLabs voice id (letters and digits)")
    pieces = d.get("pieces")
    if not isinstance(pieces, list) or not pieces or len(pieces) > MAX_PIECES:
        raise ValueError(f"pieces: a list of 1 to {MAX_PIECES}")
    roots = [Path(r).resolve() for r in allowed_roots]
    out = []
    for i, p in enumerate(pieces):
        if not isinstance(p, dict) or p.get("place") not in PLACES:
            raise ValueError(f"piece {i + 1}: place is one of {', '.join(PLACES)}")
        text = str(p.get("text") or "").strip()
        if not text or len(text) > MAX_CHARS:
            raise ValueError(f"piece {i + 1}: text, 1 to {MAX_CHARS} characters")
        pic = None
        if p.get("picture"):
            pic = Path(str(p["picture"])).resolve()
            if not PICTURE.search(pic.name) or not pic.is_file() or not any(r in pic.parents for r in roots):
                raise ValueError(f"piece {i + 1}: picture must be a png/jpg/webp inside the studio's folders")
        if p["place"] == "scene" and not pic:
            raise ValueError(f"piece {i + 1}: a scene needs its picture")
        out.append({"place": p["place"], "text": text, "picture": str(pic) if pic else None})
    return str(vid), out


def spoken(text):
    """the words as said: v4 voice tags like [laughs] are voiced, never shown"""
    return re.sub(r"\s+", " ", re.sub(r"\[[a-z ]{2,24}\]", " ", text)).strip()


def tts(text, voice_id, key, dst, model=MODEL):
    """one line through ElevenLabs' text to speech -> an MP3 at dst. Retries a busy or failed call twice; a model the account
    lacks falls back to Multilingual v2 once."""
    body = json.dumps({"text": text, "model_id": model}).encode("utf-8")
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128"
    last = None
    for attempt in range(3):
        req = urllib.request.Request(url, data=body, headers={"xi-api-key": key, "content-type": "application/json", "accept": "audio/mpeg"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r, open(dst, "wb") as f:
                f.write(r.read())
            if Path(dst).stat().st_size < 1000:
                raise ValueError("the voice came back empty")
            return dst
        except urllib.error.HTTPError as e:
            why = e.read()[:300].decode("utf-8", "replace")
            if e.code in (400, 422) and model != FALLBACK_MODEL and "model" in why.lower():
                return tts(text, voice_id, key, dst, FALLBACK_MODEL)
            if e.code == 401:
                raise ValueError("ElevenLabs refused the key (401): check it in the keychain") from None
            if e.code == 404:
                raise ValueError(f"ElevenLabs has no voice {voice_id} on this account") from None
            last = f"ElevenLabs answered {e.code}: {why}"
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            last = str(e)
        time.sleep(2 + 3 * attempt)
    raise ValueError(f"the voice did not come: {last}")


def caption_ass(text, W, H, dur, path):
    """the line said, as a plain caption low in the frame (the house karaoke size, no animation), wrapped by libass"""
    size = round(min(W, H) * 0.06)
    t = lambda s: f"{int(s // 3600)}:{int(s % 3600 // 60):02d}:{s % 60:05.2f}"
    safe = text.replace("{", "(").replace("}", ")").replace("\\", "/").replace("\n", " ")
    Path(path).write_text(
        "[Script Info]\nScriptType: v4.00+\n"
        f"PlayResX: {W}\nPlayResY: {H}\nWrapStyle: 0\n\n[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
        "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: C,Arial,{size},&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H64000000,1,0,0,0,100,100,0,0,1,{max(2, size // 12)},{max(1, size // 28)},"
        f"2,{W // 10},{W // 10},{round(H * 0.1)},1\n\n[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
        f"Dialogue: 0,{t(0.15)},{t(max(0.3, dur - 0.1))},C,,0,0,0,,{safe}\n", encoding="utf-8")
    return path


def scene_args(ff, picture, audio, dur, W, H, ass, enc, dst, dim=False):
    """one scene: the picture fitted whole into WxH over a blurred copy of itself (never stretched or cropped), held while the
    line is said, the caption on it; 30 fps, the sound at 48 kHz stereo like the film"""
    sub = ass.as_posix().replace(":", "\\:")
    look = ",eq=brightness=-0.12" if dim else ""
    graph = (f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=28,eq=brightness=-0.2[bg];"
             f"[0:v]scale={W}:{H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2{look},"
             f"fps=30,format=yuv420p,setsar=1,subtitles='{sub}'[v];"
             "[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad[a]")
    return [ff, "-v", "error", "-y", "-loop", "1", "-framerate", "30", "-i", str(picture), "-i", str(audio),
            "-filter_complex", graph, "-map", "[v]", "-map", "[a]", "-t", f"{dur:.3f}", *enc,
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", str(dst)]


def join_args(ff, parts, enc, dst):
    """the parts joined by the concat FILTER (never the concat demuxer: parts made apart keep their own clocks), one encode"""
    ins = [x for p in parts for x in ("-i", str(p))]
    pre = "".join(f"[{i}:v]fps=30,format=yuv420p,setsar=1,settb=AVTB,setpts=PTS-STARTPTS[v{i}];"
                  f"[{i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[a{i}];" for i in range(len(parts)))
    cat = "".join(f"[v{i}][a{i}]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=1:a=1[v][a]"
    return [ff, "-v", "error", "-y", *ins, "-filter_complex", pre + cat, "-map", "[v]", "-map", "[a]", *enc,
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart", str(dst)]
