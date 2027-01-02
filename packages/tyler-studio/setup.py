"""One-time setup of Tyler's studio pack (Summoner's contract, 1 Dec): everything goes INSIDE this folder.

    python setup.py --oasis-root <the Oasis folder> [--model small]

  <here>/.venv          a Python venv with faster-whisper 1.2.1, OpenCV 4 (the screen-recording check), sherpa-onnx (Diarization) and their dependencies, pinned with hashes (requirements.txt, ~430 MB)
  <here>/.cache         the speech model from Hugging Face at a pinned commit (small: ~464 MB); diarization/ the two speaker models (~33 MB, sha256-checked)
  <here>/config.json    the ffmpeg to use (the Oasis's own ffmpeg-static when it has libass), the venv's python, the model, the media folder
  <here>/.setup-done    SETUP_MARK, written last

Prints one line per step, "SETUP <n>/5: <what>", then "SETUP DONE" or "SETUP FAILED: <why, in plain words>". Any Python 3.9+ can start
it (the Oasis's voice typing uses 'py -3.13' on Windows, 'python3' elsewhere, or OASIS_STT_PYTHON); the pinned tools need 3.12+, so an
older one hands over to a 3.12+ it finds (py launcher, pythonX.Y, uv's Pythons), else says exactly what to install. No key, no account. Safe to re-run."""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import venv
from pathlib import Path

HERE = Path(__file__).resolve().parent
VENV = HERE / ".venv"
# the Hugging Face commit each model is fetched at, so a new machine can never pull a different build (Merge Goat, 1 Dec)
MODEL_REVISIONS = {"small": "536b0662742c02347bc0e980a01041f333bce120"}
CACHE = HERE / ".cache"
SETUP_MARK = "2"    # 2: with the C++ runtime (23 Dec). tyler-pack.ts holds the same number: raise both when an older setup has to run again
# Diarization runs here with no key or token (the owner, 5 Dec: "Diarization, that's already included"): pyannote's segmentation
# 3.0 (MIT) and WeSpeaker ResNet34 on VoxCeleb (CC BY 4.0) as ONNX, from sherpa-onnx's own maker, each checked by its sha256.
# embedding.onnx at a fixed commit: on the GitHub release the same address gave another file from 7 Dec, and every new setup went without it
# (Hacker compared both, order 2034: one added line makes the numbers differ, and diarize.py's THRESHOLD was measured with this one).
DIAR = CACHE / "diarization"
DIAR_MODELS = {
    "segmentation.tar.bz2": ("https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2",
                             "24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488"),
    "embedding.onnx": ("https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/a8055d6daef723a6a4ecf4de233708575bf4994f/wespeaker_en_voxceleb_resnet34_LM.onnx",
                       "e9848563da86f263117134dfd7ad63c92355b37de492b55e325400c9d9c39012"),
}
SEGMENTATION_SHA = "220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079"   # model.onnx inside the archive


def say(n, what):
    print(f"SETUP {n}/5: {what}", flush=True)


def fail(why):
    print(f"SETUP FAILED: {why}", flush=True)
    sys.exit(1)


def find_ffmpeg(root):
    cands = [os.environ.get("STUDIO_FFMPEG")]
    if root:
        r = Path(root)
        cands += [str(p) for p in r.glob("node_modules/.pnpm/ffmpeg-static@*/node_modules/ffmpeg-static/ffmpeg*") if p.suffix in ("", ".exe")]
        cands += [str(r / "node_modules/ffmpeg-static/ffmpeg.exe"), str(r / "node_modules/ffmpeg-static/ffmpeg")]
    cands += [shutil.which("ffmpeg")]
    last = None
    for c in cands:
        if c and Path(c).exists():
            out = subprocess.run([c, "-hide_banner", "-filters"], capture_output=True, text=True, errors="replace").stdout
            if re.search(r"\bsubtitles\b", out):
                return c, True
            last = last or c
    return last, False


def vpy():
    return VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


# requirements.txt is pinned for Python 3.12+ (av 19 and numpy 2.5 need it). The owner's first real install (4 Dec, the second laptop):
# no 'py' launcher, so the Oasis started this with the first 'python' on the PATH, Hermes's own venv (3.11), and pip failed on av==19.0.2
# while the message blamed the internet. A 3.12 was on that machine all along (uv's, for Hermes). So: find one, and say exactly what is missing.
MIN_PY = (3, 12)


def _version(cmd):
    try:
        r = subprocess.run([*cmd, "-I", "-c", "import sys; print('%d.%d' % sys.version_info[:2])"], capture_output=True, text=True, timeout=20)
        return tuple(int(x) for x in r.stdout.strip().split(".")) if r.returncode == 0 else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def better_python():
    """a Python >= MIN_PY on this machine (never a Store stub): the py launcher, pythonX.Y on the PATH, uv's own Pythons; None if none"""
    cands = [["py", "-3.13"], ["py", "-3.12"], ["python3.13"], ["python3.12"], ["python3"], ["python"]]
    uv = shutil.which("uv")
    if uv:
        r = subprocess.run([uv, "python", "find", ">=3.12"], capture_output=True, text=True)
        if r.returncode == 0 and r.stdout.strip():
            cands.insert(0, [r.stdout.strip().splitlines()[-1]])
    home = Path(os.environ.get("APPDATA") or Path.home() / ".local" / "share") / "uv" / "python"
    cands += [[str(p)] for p in sorted(home.glob("cpython-3.1[2-9]*/python*"), reverse=True) if p.name in ("python.exe", "python3", "python")]
    for c in cands:
        exe = shutil.which(c[0]) or (c[0] if Path(c[0]).exists() else None)
        if not exe or "WindowsApps" in exe:
            continue
        v = _version([exe, *c[1:]])
        if v and v >= MIN_PY:
            return [exe, *c[1:]]
    return None


# The C++ runtime (msvc-runtime, pinned) lies in .venv/Scripts; Windows would still take its own copy first. On a PC whose copy is from 2020
# (14.25) the speech tool crashed while loading its model, and a bare Windows has none at all (the i5, 23 Dec). A .pth line runs whenever the
# .venv's Python starts, before any tool is imported, and a DLL already loaded under that name is the one every tool gets.
RUNTIME = ("msvcp140.dll", "msvcp140_1.dll")
RUNTIME_PTH = ("import os, sys, ctypes; [ctypes.WinDLL(p) for p in (os.path.join(sys.prefix, 'Scripts', n) for n in " + repr(RUNTIME) + ") if os.path.exists(p)]\n")


def has_runtime():
    return os.name != "nt" or all((VENV / "Scripts" / n).exists() for n in RUNTIME)


def use_runtime():
    if os.name == "nt" and has_runtime():
        (VENV / "Lib" / "site-packages" / "tyler_runtime.pth").write_text(RUNTIME_PTH, encoding="utf-8")


def venv_version():
    cfg = VENV / "pyvenv.cfg"
    if not cfg.exists():
        return None
    m = re.search(r"^version(?:_info)?\s*=\s*(\d+)\.(\d+)", cfg.read_text(encoding="utf-8", errors="replace"), re.M)
    return (int(m.group(1)), int(m.group(2))) if m else None


def _sha(path):
    import hashlib
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


class Changed(RuntimeError):
    """A file that came down whole but is not the one we checked."""


def fetch_diarization():
    """The two speaker models into .cache/diarization; returns (the folder, ""), or (None, "changed" or "offline"). The setup goes on
    without them, and the Oasis says so (tyler-pack.ts tylerVoicesMissing): the 7 Dec file was refused and every new setup still said ready."""
    import tarfile
    import urllib.request
    seg, emb = DIAR / "segmentation.onnx", DIAR / "embedding.onnx"
    if seg.exists() and emb.exists() and _sha(seg) == SEGMENTATION_SHA and _sha(emb) == DIAR_MODELS["embedding.onnx"][1]:
        return DIAR, ""
    DIAR.mkdir(parents=True, exist_ok=True)
    try:
        for name, (url, sha) in DIAR_MODELS.items():
            part = DIAR / (name + ".part")
            with urllib.request.urlopen(url, timeout=120) as r, open(part, "wb") as f:
                shutil.copyfileobj(r, f)
            if _sha(part) != sha:
                part.unlink()
                raise Changed(f"{name} did not match its checksum")
            part.replace(DIAR / name)
        with tarfile.open(DIAR / "segmentation.tar.bz2") as t:
            member = next(m for m in t.getmembers() if m.name.endswith("/model.onnx") and m.isfile())
            with t.extractfile(member) as src, open(DIAR / "segmentation.onnx.part", "wb") as dst:
                shutil.copyfileobj(src, dst)
        if _sha(DIAR / "segmentation.onnx.part") != SEGMENTATION_SHA:
            raise Changed("the segmentation model did not match its checksum")
        (DIAR / "segmentation.onnx.part").replace(seg)
        (DIAR / "segmentation.tar.bz2").unlink()
        return DIAR, ""
    except Exception as e:
        print(f"  note: the speaker models did not download ({e}); Diarization stays off until setup fetches them.", flush=True)
        return None, "changed" if isinstance(e, Changed) else "offline"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--oasis-root", default=os.environ.get("OASIS_ROOT") or str(HERE.parent.parent))
    ap.add_argument("--model", default="small")
    a = ap.parse_args()
    cfg = {"model": a.model}

    say(1, "looking for ffmpeg with captions (libass)")
    ff, has_ass = find_ffmpeg(a.oasis_root)
    if not ff:
        fail("no ffmpeg found. Install a full build: Windows 'winget install Gyan.FFmpeg', Mac 'brew install ffmpeg', Linux 'apt install ffmpeg'.")
    if not has_ass:
        print(f"  note: {ff} can't burn captions (no libass): captions will be off until a full ffmpeg is installed.", flush=True)
    cfg["ffmpeg"], cfg["captions_ok"] = ff, has_ass

    say(2, f"checking Python ({sys.version.split()[0]} at {sys.executable})")
    if sys.version_info[:2] < MIN_PY and not os.environ.get("STUDIO_SETUP_REEXEC"):
        better = better_python()
        if not better:
            fail(f"Tyler's tools need Python {MIN_PY[0]}.{MIN_PY[1]} or newer, and the newest Python found here is {sys.version.split()[0]} "
                 f"({sys.executable}). Install Python 3.13 (Windows: 'winget install Python.Python.3.13', Mac: 'brew install python@3.13', "
                 "Linux: your package manager), then press the setup button again.")
        print(f"  {sys.version.split()[0]} is too old for the pinned tools: using {' '.join(better)}", flush=True)
        r = subprocess.run([*better, "-I", str(Path(__file__).resolve()), *sys.argv[1:]], env={**os.environ, "STUDIO_SETUP_REEXEC": "1"})
        sys.exit(r.returncode)
    if sys.version_info[:2] < MIN_PY:
        fail(f"Tyler's tools need Python {MIN_PY[0]}.{MIN_PY[1]} or newer (this is {sys.version.split()[0]}).")

    say(3, "making Tyler's own Python folder (.venv)")
    old = venv_version()
    if old and old < MIN_PY:                       # a folder made by an older Python (the 4 Dec laptop: 3.11) can never take the pins
        print(f"  its .venv was made with Python {old[0]}.{old[1]}: making it again", flush=True)
        shutil.rmtree(VENV)
    if not vpy().exists():
        venv.EnvBuilder(with_pip=True).create(VENV)
    cfg["python"] = str(vpy())

    say(4, "installing faster-whisper and OpenCV into it (about 420 MB on disk, once)")
    ok = subprocess.run([str(vpy()), "-I", "-c", "import faster_whisper, cv2, sherpa_onnx"], capture_output=True).returncode == 0
    if not (ok and has_runtime()):
        # pinned with hashes (Merge Goat, 1 Dec); a slow line gets a long timeout and retries (the 4 Dec laptop: "my internet is super slow")
        r = subprocess.run([str(vpy()), "-I", "-m", "pip", "install", "--disable-pip-version-check", "--progress-bar", "off", "--require-hashes",
                            "--only-binary", ":all:", "--timeout", "120", "--retries", "8", "-r", str(HERE / "requirements.txt")],
                           capture_output=True, text=True, errors="replace")
        if r.returncode and not ok:                # only the runtime is missing and we are offline: the test below says whether it runs without
            out = (r.stdout or "") + (r.stderr or "")
            errs = [l.strip() for l in out.splitlines() if l.strip().startswith("ERROR")]
            why = errs[-1][6:].strip() if errs else (out.strip().splitlines() or ["no output"])[-1]
            net = re.search(r"(?i)(connection|timed? ?out|resolve|network|proxy|SSL|getaddrinfo)", out)
            fail(f"pip could not install Tyler's tools: {why[:300]}" + (" (the connection failed: run it again when online)" if net else ""))
    else:
        print("  already installed", flush=True)
    use_runtime()
    # what the stations can count on, for the Oasis's needs check (Academy reads config.json): OpenCV = Thumbnail + screen check
    cfg["opencv"] = subprocess.run([str(vpy()), "-I", "-c", "import cv2"], capture_output=True).returncode == 0

    say(5, f"fetching the speech model '{a.model}' (about 490 MB for small, once) and the speaker models (33 MB)")
    env = {**os.environ, "HF_HOME": str(CACHE), "HF_HUB_DISABLE_XET": "1"}   # plain HTTP: 24 s for the model here, against 8 min through
    # Xet, which also writes outside .cache until the end, so the button's count stood still (measured 4 Dec, Hustler's 0.7.7 gate)
    rev = MODEL_REVISIONS.get(a.model)
    if not rev:
        fail(f"no pinned revision for the model {a.model!r} (pinned: {', '.join(MODEL_REVISIONS)})")
    r = subprocess.run([str(vpy()), "-I", "-c", f"from faster_whisper.utils import download_model; print(download_model({a.model!r}, revision={rev!r}))"],
                       capture_output=True, text=True, env=env)
    if r.returncode:
        fail(f"the speech model did not download: {(r.stderr or r.stdout).strip()[-200:]}")
    cfg["model_path"] = r.stdout.strip().splitlines()[-1]
    # load it once here: a computer the speech tool can't run on is told now, not after the first recording
    r = subprocess.run([str(vpy()), "-I", "-c", "import sys; from faster_whisper import WhisperModel; WhisperModel(sys.argv[1], device='cpu', compute_type='int8')", cfg["model_path"]],
                       capture_output=True, text=True, errors="replace")
    if r.returncode:
        last = (r.stderr.strip().splitlines() or [f"it crashed, code {r.returncode & 0xFFFFFFFF:#x}"])[-1]
        fail(f"the speech tool does not run on this computer: {last[:200]}")
    print("  and the two speaker models for Diarization (about 33 MB, no key)", flush=True)
    diar, cfg["diarization_why"] = fetch_diarization()
    cfg["diarization"] = str(diar) if diar else ""

    media = Path(a.oasis_root) / "public" / "studio-pack"
    cfg["media"] = str(media if media.exists() else HERE / "media")
    # the exact command lines the guide tells Tyler to copy (only <job> to fill in), so what he types is what allow.json allows
    py = str(vpy())
    cfg["commands"] = {"job": f'"{py}" -I studio_job.py --job-file work/inbox/<job>.txt',
                       "thumbs": f'"{py}" -I studio_job.py --thumbs work/inbox/<job>.txt'}
    (HERE / "config.json").write_text(json.dumps(cfg, indent=1), encoding="utf-8")
    # the folder Tyler writes his job sheets in: a summoned Tyler may write ONLY there, and the engine needs it to exist
    # (Hustler's 0.7.4 gate pass 4: git keeps no empty folder, so a fresh pack had none and the first Write was refused)
    (HERE / "work" / "inbox").mkdir(parents=True, exist_ok=True)
    studio = Path(os.environ.get("STUDIO_DIR") or HERE.parent)              # the studio's results, the second belt (Anorak 2 Dec)
    (studio / "results").mkdir(parents=True, exist_ok=True)
    (HERE / ".setup-done").write_text(SETUP_MARK, encoding="utf-8")
    print("SETUP DONE" if diar else "SETUP DONE, but without the speaker models: voices cannot be told apart yet", flush=True)


if __name__ == "__main__":
    main()
