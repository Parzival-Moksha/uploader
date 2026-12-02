"""One-time setup of Tyler's studio pack (Summoner's contract, 1 Dec): everything goes INSIDE this folder.

    python setup.py --oasis-root <the Oasis folder> [--model small]

  <here>/.venv          a Python venv with faster-whisper 1.2.1, OpenCV 4 (the screen-recording check) and their dependencies, pinned with hashes (requirements.txt, ~430 MB)
  <here>/.cache         the speech model from Hugging Face at a pinned commit (small: ~464 MB)
  <here>/config.json    the ffmpeg to use (the Oasis's own ffmpeg-static when it has libass), the venv's python, the model, the media folder
  <here>/.setup-done    empty, written last

Prints one line per step, "SETUP <n>/5: <what>", then "SETUP DONE" or "SETUP FAILED: <why, in plain words>". Any Python 3.9+ can start
it (the Oasis's voice typing uses 'py -3.13' on Windows, 'python3' elsewhere, or OASIS_STT_PYTHON). No key, no account. Safe to re-run."""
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

    say(2, f"checking Python ({sys.version.split()[0]})")
    if sys.version_info < (3, 9):
        fail("Python 3.9 or newer is needed (python.org, or 'winget install Python.Python.3.13').")

    say(3, "making Tyler's own Python folder (.venv)")
    if not vpy().exists():
        venv.EnvBuilder(with_pip=True).create(VENV)
    cfg["python"] = str(vpy())

    say(4, "installing faster-whisper into it (about 150 MB, once)")
    ok = subprocess.run([str(vpy()), "-I", "-c", "import faster_whisper, cv2"], capture_output=True).returncode == 0
    if not ok:
        r = subprocess.run([str(vpy()), "-I", "-m", "pip", "install", "--disable-pip-version-check", "--progress-bar", "off", "--require-hashes",
                            "--only-binary", ":all:", "-r", str(HERE / "requirements.txt")])     # pinned with hashes (Merge Goat, 1 Dec)
        if r.returncode:
            fail("pip could not install faster-whisper (no internet? run it again when online)")
    else:
        print("  already installed", flush=True)
    # what the stations can count on, for the Oasis's needs check (Academy reads config.json): OpenCV = Thumbnail + screen check
    cfg["opencv"] = subprocess.run([str(vpy()), "-I", "-c", "import cv2"], capture_output=True).returncode == 0

    say(5,f"fetching the speech model '{a.model}' (about 480 MB for small, once)")
    env = {**os.environ, "HF_HOME": str(CACHE)}
    rev = MODEL_REVISIONS.get(a.model)
    if not rev:
        fail(f"no pinned revision for the model {a.model!r} (pinned: {', '.join(MODEL_REVISIONS)})")
    r = subprocess.run([str(vpy()), "-I", "-c", f"from faster_whisper.utils import download_model; print(download_model({a.model!r}, revision={rev!r}))"],
                       capture_output=True, text=True, env=env)
    if r.returncode:
        fail(f"the speech model did not download: {(r.stderr or r.stdout).strip()[-200:]}")
    cfg["model_path"] = r.stdout.strip().splitlines()[-1]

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
    (HERE / ".setup-done").write_text("", encoding="utf-8")
    print("SETUP DONE", flush=True)


if __name__ == "__main__":
    main()
