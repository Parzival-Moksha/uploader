"""A local recording, separate from the streaming mic. PCM16 mono in, labeled turns out."""
import argparse
import hashlib
import os
import sys
import tarfile
import threading
from pathlib import Path

import numpy as np

from ears import RATE, MODELS, PARAKEET, Moonshine, fetch, offline, say

RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
SEG = "sherpa-onnx-pyannote-segmentation-3-0"
EMB = "wespeaker_en_voxceleb_resnet34_LM.onnx"
ARCHIVE = (6958444, "sha256", "24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488")
WEIGHTS = (26530589, "sha256", "ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b")
SEG_HASH = "220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079"


def speaker_models(root):
    # Only the two ONNX files are used. Never extract paths or code from a downloaded archive.
    folder = Path(root) / "sherpa" / "conversation"
    model = folder / "model.onnx"
    if not model.is_file() or hashlib.sha256(model.read_bytes()).hexdigest() != SEG_HASH:
        archive = folder / f"{SEG}.tar.bz2"
        if archive.exists() and hashlib.sha256(archive.read_bytes()).hexdigest() != ARCHIVE[2]:
            archive.unlink()
        archive = fetch(RELEASES + f"speaker-segmentation-models/{SEG}.tar.bz2",
                        archive, "speaker turns", ARCHIVE)
        with tarfile.open(archive, "r:bz2") as tar:
            data = tar.extractfile(f"{SEG}/model.onnx").read(5992914)
            if hashlib.sha256(data).hexdigest() != SEG_HASH:
                raise ValueError("Invalid speaker model. Remove the damaged model archive and retry.")
            (folder / "LICENSE").write_bytes(tar.extractfile(f"{SEG}/LICENSE").read(4096))
        part = folder / "model.part"
        part.write_bytes(data)
        part.replace(model)
        archive.unlink()
    # The spelling of 'recongition' is the upstream release tag.
    emb = folder / EMB
    if emb.is_file() and hashlib.sha256(emb.read_bytes()).hexdigest() != WEIGHTS[2]:
        emb.unlink()
    fetch(RELEASES + "speaker-recongition-models/" + EMB, emb, "WeSpeaker", WEIGHTS)
    return str(model), str(emb)


def speakers(audio, root, count):
    import sherpa_onnx as sh

    seg, emb = speaker_models(root)
    cfg = sh.OfflineSpeakerDiarizationConfig(
        segmentation=sh.OfflineSpeakerSegmentationModelConfig(
            pyannote=sh.OfflineSpeakerSegmentationPyannoteModelConfig(model=seg),
            num_threads=4, provider="cpu"),
        embedding=sh.SpeakerEmbeddingExtractorConfig(model=emb, num_threads=4, provider="cpu"),
        clustering=sh.FastClusteringConfig(num_clusters=count, threshold=0.80),
        min_duration_on=0.8 if count == -1 else 0.2, min_duration_off=0.5)
    if not cfg.validate():
        raise ValueError("Cannot load the two speaker models.")
    last = 0

    def progress(done, total):
        nonlocal last
        percent = min(100, 100 * done // max(1, total))
        if percent != last:
            last = percent
            say(t="status", text=f"Finding speakers · {percent}%")
        return 0

    say(t="status", text="Detecting speech before matching voices…")
    return sh.OfflineSpeakerDiarization(cfg).process(audio, progress).sort_by_start_time()


def pieces(audio):
    # Every sample goes to ASR once, including speech the speaker detector missed.
    # Prefer a quiet 40 ms near each cut. Keep peak memory independent of ASR length.
    offset = 0
    while len(audio) > RATE * 32:
        window = audio[24 * RATE:32 * RATE].reshape(-1, RATE // 25)
        cut = 24 * RATE + int(np.argmin(np.mean(window ** 2, axis=1))) * (RATE // 25) + RATE // 50
        yield offset / RATE, audio[:cut]
        audio = audio[cut:]
        offset += cut
    if len(audio):
        yield offset / RATE, audio


def label(lines, segments):
    """Match timed ASR lines to raw speaker intervals, retaining overlaps and gaps."""
    turns, labels = [], {}
    first = 0
    for start, end, text in lines:
        if not text.strip():
            continue
        while first < len(segments) and segments[first].end <= start:
            first += 1
        scores = {}
        for j in range(first, len(segments)):
            seg = segments[j]
            if seg.start >= end:
                break
            overlap = min(end, seg.end) - max(start, seg.start)
            if overlap > 0:
                scores[seg.speaker] = scores.get(seg.speaker, 0) + overlap
        best = max(scores, key=scores.get, default=None)
        speaker = labels.setdefault(best, len(labels) + 1) if scores else 0
        unsure = len(scores) != 1 or scores[best] < 0.8 * (end - start)
        turns.append(dict(speaker=speaker, unsure=unsure, start=round(start, 2), text=text.strip()))
    return turns


def phrases(result, duration):
    """Split at sentence boundaries only when timed tokens reproduce every word."""
    times, tokens = result.timestamps, result.tokens
    if not times or len(times) != len(tokens) or "".join(tokens).strip() != result.text.strip():
        yield 0, duration, result.text
        return
    first = 0
    for i, token in enumerate(tokens):
        if i == len(tokens) - 1 or (token.endswith((".", "!", "?")) and tokens[i+1].startswith(" ")):
            yield times[first], min(duration, times[i] + 0.1), "".join(tokens[first:i+1])
            first = i + 1


def recognize(audio, root, model):
    if model == "parakeet-v3":
        rec = offline(root, PARAKEET, 2)

        def decode(part):
            stream = rec.create_stream()
            stream.accept_waveform(RATE, part)
            rec.decode_stream(stream)
            yield from phrases(stream.result, len(part) / RATE)
    else:
        rec = Moonshine(MODELS["moonshine-medium"], root, 1).transcriber

        def decode(part):
            result = rec.transcribe_without_streaming(part.tolist(), RATE)
            for line in result.lines:
                yield line.start_time, line.start_time + line.duration, line.text

    for offset, part in pieces(audio):
        say(t="status", text=f"Transcribing · {int(100 * offset * RATE / len(audio))}%")
        for start, end, text in decode(part):
            yield offset + start, offset + end, text


def transcribe(audio, root, count, model):
    # Load sherpa first. On Windows, Moonshine bundles an older ONNX Runtime.
    segments = speakers(audio, root, count)
    say(t="status", text="Loading the local speech model…")
    return label(recognize(audio, root, model), segments)


def stop_on_disconnect():
    # Windows venv launchers can outlive a signal or leave Python behind. The engine
    # holds stdin open for the duration of this job only. EOF also covers an engine exit.
    os.read(sys.stdin.fileno(), 1)
    os._exit(130)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--models-dir", required=True)
    parser.add_argument("--speakers", type=int, choices=(-1, 2, 3, 4), required=True)
    parser.add_argument("--model", choices=("moonshine-medium", "parakeet-v3"), required=True)
    parser.add_argument("--bytes", type=int, required=True)
    args = parser.parse_args()
    raw = sys.stdin.buffer.read(args.bytes)
    if len(raw) != args.bytes:
        sys.exit(130)
    threading.Thread(target=stop_on_disconnect, daemon=True).start()
    samples = np.frombuffer(raw, dtype="<i2").astype(np.float32)
    samples /= 32768
    del raw
    say(t="turns", turns=transcribe(samples, args.models_dir, args.speakers, args.model))
