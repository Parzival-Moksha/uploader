"""The ILLUSTRATION station (Anorak 6 Dec: "as you plan it"; the owner's take: pictures drawn into the video where words alone don't land).

The agent picks the moments and writes the prompts; this module makes the pictures and shows them beside the speaker. One file,
work/inbox/<job>.pictures.json:

    {"job": "studio-...",
     "pictures": [{"at": 12.5, "hold": 4, "prompt": "a lighthouse made of circuit boards at dusk, watercolour"}, ...]}  # 3 to 8

- "at" is a second on the FINISHED film's clock (results/<job>.mp4), "hold" how long the picture stays (2 to 8 s, default 4).
- Made with the person's own key: OpenRouter (OPENROUTER_API_KEY; model OASIS_STUDIO_IMAGE_MODEL, else the cheapest image model,
  Gemini 3.1 Flash Lite Image, about 4 cents a picture) or fal (FAL_KEY; FLUX schnell). No key: the station skips itself, nothing is
  bought, and the result says so.
- Shown as a card beside the speaker: on the half of the frame away from the face (found in the film's own frame at that moment),
  above the captions, a short fade in and out. The film without pictures is kept as results/<job>-nopictures.mp4.
"""
import base64
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

OPENROUTER_MODEL = os.environ.get("OASIS_STUDIO_IMAGE_MODEL") or "google/gemini-3.1-flash-lite-image"
FAL_MODEL = "fal-ai/flux/schnell"
MIN_PICTURES, MAX_PICTURES = 3, 8
MAX_PROMPT = 600
HOLD_MIN, HOLD_MAX, HOLD_DEFAULT = 2.0, 8.0, 4.0
FADE = 0.3


def read_pictures(path, job, total):
    """the pictures file, checked: its job is this job, 3 to 8 pictures, each at a second inside the film with plain prompt text, never
    two on screen at once"""
    d = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(d, dict) or d.get("job") != job:
        raise ValueError(f"the pictures file is not for {job}")
    items = d.get("pictures")
    if not isinstance(items, list) or not MIN_PICTURES <= len(items) <= MAX_PICTURES:
        raise ValueError(f"pictures: a list of {MIN_PICTURES} to {MAX_PICTURES}")
    out = []
    for i, p in enumerate(items):
        if not isinstance(p, dict):
            raise ValueError(f"picture {i + 1}: an object with at, hold and prompt")
        prompt = " ".join(str(p.get("prompt") or "").split())
        if not prompt or len(prompt) > MAX_PROMPT:
            raise ValueError(f"picture {i + 1}: prompt, 1 to {MAX_PROMPT} characters")
        try:
            at = float(p.get("at"))
            hold = float(p.get("hold", HOLD_DEFAULT))
        except (TypeError, ValueError):
            raise ValueError(f"picture {i + 1}: at and hold are seconds") from None
        hold = min(HOLD_MAX, max(HOLD_MIN, hold))
        if not 0 <= at <= total - 1:
            raise ValueError(f"picture {i + 1}: at {at} s is outside the film (0 to {total - 1:.0f} s)")
        out.append({"at": at, "hold": min(hold, total - at), "prompt": prompt})
    out.sort(key=lambda p: p["at"])
    for a, b in zip(out, out[1:]):
        if b["at"] < a["at"] + a["hold"]:
            raise ValueError(f"two pictures overlap at {b['at']:.1f} s: one at a time")
    return out


def _post(url, body, headers, timeout=180):
    req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), headers={"content-type": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _openrouter(prompt, key):
    d = _post("https://openrouter.ai/api/v1/chat/completions",
              {"model": OPENROUTER_MODEL, "modalities": ["image", "text"], "image_config": {"aspect_ratio": "16:9"},
               "messages": [{"role": "user", "content": f"Draw this picture, 16:9, no words or letters in it: {prompt}"}]},
              {"authorization": f"Bearer {key}"})
    images = ((d.get("choices") or [{}])[0].get("message") or {}).get("images") or []
    url = (images[0].get("image_url") or {}).get("url", "") if images else ""
    if not url.startswith("data:image/"):
        raise ValueError("OpenRouter sent no picture back (the model may have refused the prompt)")
    return base64.b64decode(url.split(",", 1)[1])


def _fal(prompt, key):
    d = _post(f"https://fal.run/{FAL_MODEL}", {"prompt": prompt, "image_size": "landscape_16_9", "num_images": 1},
              {"authorization": f"Key {key}"})
    url = ((d.get("images") or [{}])[0]).get("url", "")
    host = urllib.parse.urlsplit(url).hostname or ""
    # only fal's own picture hosts (Merge Goat, NIT on 7486ae87): the job never fetches from anywhere an answer names
    if not url.startswith("https://") or not (host == "fal.media" or host.endswith(".fal.media")):
        raise ValueError("fal sent no picture back (or one not on fal.media)")
    with urllib.request.urlopen(url, timeout=120) as r:
        return r.read()


def make_picture(prompt, keys, dst):
    """one picture -> dst (PNG or JPEG bytes as sent). keys: {"openrouter": ..., "fal": ...}, the first one present is used. Retries a
    busy or failed call twice; a refused key is said plainly."""
    route = "openrouter" if keys.get("openrouter") else "fal"
    make = _openrouter if route == "openrouter" else _fal
    last = None
    for attempt in range(3):
        try:
            data = make(prompt, keys[route])
            if len(data) < 2000:
                raise ValueError("the picture came back empty")
            Path(dst).write_bytes(data)
            return route
        except urllib.error.HTTPError as e:
            why = e.read()[:300].decode("utf-8", "replace")
            if e.code in (401, 403):
                raise ValueError(f"{route} refused the key ({e.code}): check it in the keychain") from None
            if e.code == 402:
                raise ValueError(f"{route} says the account is out of credit (402)") from None
            last = f"{route} answered {e.code}: {why}"
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError, IndexError) as e:
            last = str(e)
        time.sleep(2 + 3 * attempt)
    raise ValueError(f"the picture did not come: {last}")


def card_place(face, W, H):
    """where a card goes: 42% of the width, 16:9, on the half away from the face's centre (the right half when no face was found),
    its top 12% down so it stays above the captions. face: (x, y, w, h) on the WxH frame, or None. Returns (x, y, w, h)."""
    cw = int(W * 0.42) // 2 * 2
    ch = int(cw * 9 / 16) // 2 * 2
    left = face is not None and face[0] + face[2] / 2 > W / 2      # the face on the right: the card on the left
    x = int(W * 0.05) if left else W - cw - int(W * 0.05)
    return x, int(H * 0.12), cw, ch


def overlay_args(ff, film, cards, W, H, enc, dst):
    """the film with every card shown at its moment: cards = [(picture, at, hold, (x, y, w, h))]. The picture is fitted whole into its
    card (never stretched), a white border and a soft shadow around it, a FADE s fade in and out; the sound is copied untouched"""
    ins, graph, last = ["-i", str(film)], [], "[0:v]"
    for k, (pic, at, hold, (x, y, w, h)) in enumerate(cards, start=1):
        ins += ["-loop", "1", "-framerate", "30", "-t", f"{hold:.3f}", "-i", str(pic)]
        b = max(4, W // 240)
        graph.append(f"[{k}:v]scale={w - 2 * b}:{h - 2 * b}:force_original_aspect_ratio=decrease,"
                     f"pad={w - 2 * b}:{h - 2 * b}:(ow-iw)/2:(oh-ih)/2:color=0x111111,pad={w}:{h}:{b}:{b}:color=white,"
                     f"format=rgba,fade=in:st=0:d={FADE}:alpha=1,fade=out:st={max(0.0, hold - FADE):.3f}:d={FADE}:alpha=1,"
                     f"setpts=PTS-STARTPTS+{at:.3f}/TB[p{k}]")
        graph.append(f"{last}[p{k}]overlay={x}:{y}:enable='between(t,{at:.3f},{at + hold:.3f})':eof_action=pass[v{k}]")
        last = f"[v{k}]"
    graph.append(f"{last}format=yuv420p,setsar=1[v]")
    return [ff, "-v", "error", "-y", *ins, "-filter_complex", ";".join(graph), "-map", "[v]", "-map", "0:a?", *enc,
            "-c:a", "copy", "-movflags", "+faststart", str(dst)]
