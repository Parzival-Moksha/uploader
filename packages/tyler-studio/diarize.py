"""Automatic speaker labels: who speaks when, on this machine, with no key or token (Anorak 6 Dec, from the owner's take of 5 Dec:
"Diarization, that's already included").

pyannote's segmentation 3.0 finds the voices, WeSpeaker's ResNet34 tells them apart, sherpa-onnx runs both on the CPU (measured on his
take with his sister: 3 min of talk in 27 s on 8 threads, her four lines found as the second voice). setup.py fetches the two models
into .cache/diarization, each checked by its sha256.

Speakers are numbered in the order they first speak: 0 is whoever talks first.
"""
import os
from pathlib import Path

HERE = Path(__file__).resolve().parent
MIN_TURN = 0.3          # a voice shorter than this is a breath or a click, not a speaker
# The clustering moves with the recording's loudness (measured 6 Dec on his take with his sister: the same 98 s gave two voices at its
# own level and one when louder), so the sound is first set to one level, and the threshold was chosen at that level: RMS 0.03 and
# 0.6 gave two voices on both pieces of that take (her 28 s and 43 s, the same split at RMS 0.02 and 0.035) and one on two solo takes.
LEVEL_RMS = 0.03
THRESHOLD = 0.6


def models_dir(cfg):
    """the folder with segmentation.onnx + embedding.onnx, or None when setup has not fetched them"""
    for d in (cfg.get("diarization") or "", HERE / ".cache" / "diarization"):
        if d and (Path(d) / "segmentation.onnx").is_file() and (Path(d) / "embedding.onnx").is_file():
            return Path(d)
    return None


def turns(audio, models, threads=None):
    """[(start, end, speaker)] over a 16 kHz mono float32 array, sorted, speakers renumbered by first appearance"""
    import sherpa_onnx as so
    threads = threads or max(1, min(8, (os.cpu_count() or 2) - 1))
    cfg = so.OfflineSpeakerDiarizationConfig(
        segmentation=so.OfflineSpeakerSegmentationModelConfig(
            pyannote=so.OfflineSpeakerSegmentationPyannoteModelConfig(model=str(models / "segmentation.onnx")), num_threads=threads),
        embedding=so.SpeakerEmbeddingExtractorConfig(model=str(models / "embedding.onnx"), num_threads=threads),
        clustering=so.FastClusteringConfig(num_clusters=-1, threshold=THRESHOLD),
        min_duration_on=MIN_TURN, min_duration_off=0.5)
    if not cfg.validate():
        raise RuntimeError("the speaker models did not load")
    import numpy as np
    rms = float(np.sqrt(np.mean(np.square(audio, dtype=np.float64)))) if len(audio) else 0.0
    if rms > 1e-5:
        audio = np.clip(audio * (LEVEL_RMS / rms), -1.0, 1.0).astype(np.float32)
    found = so.OfflineSpeakerDiarization(cfg).process(audio).sort_by_start_time()
    order, out = {}, []
    for t in found:
        if t.end - t.start < MIN_TURN:
            continue
        spk = order.setdefault(t.speaker, len(order))
        out.append((round(t.start, 3), round(t.end, 3), spk))
    return out


def speaker_at(trs, a, b):
    """the speaker who holds most of [a, b], or the nearest turn's speaker when none overlaps"""
    best, most = None, 0.0
    for s, e, k in trs:
        o = min(b, e) - max(a, s)
        if o > most:
            best, most = k, o
    if best is None and trs:
        mid = (a + b) / 2
        best = min(trs, key=lambda t: min(abs(mid - t[0]), abs(mid - t[1])))[2]
    return best


def on_edit_clock(trs, ranges):
    """the turns moved onto the edit's clock, like the words (studio_job.on_edit_clock): a piece of a turn per kept range"""
    out, acc = [], 0.0
    for a, b in ranges:
        for s, e, k in trs:
            lo, hi = max(s, a), min(e, b)
            if hi > lo:
                out.append((acc + lo - a, acc + hi - a, k))
        acc += b - a
    return out
def scribe_turns(flac, key):
    """Use Scribe's word timestamps solely to find which voice is speaking."""
    import http.client
    import json
    from uuid import uuid4

    boundary = uuid4().hex
    fields = {"model_id": "scribe_v2", "diarize": "true", "tag_audio_events": "false"}
    body = b"".join(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"\r\n\r\n{value}\r\n'.encode()
        for field, value in fields.items()
    )
    body += (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="speech.flac"\r\n'
             'Content-Type: audio/flac\r\n\r\n').encode() + flac + f'\r\n--{boundary}--\r\n'.encode()
    connection = http.client.HTTPSConnection("api.elevenlabs.io", timeout=120)
    try:
        connection.request("POST", "/v1/speech-to-text", body, {
            "xi-api-key": key,
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        })
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError("ElevenLabs speaker detection unavailable")
        result = json.load(response)
    finally:
        connection.close()
    return scribe_word_turns(result.get("words", []))


def scribe_word_turns(words):
    """Collapse adjacent words by speaker, numbering voices in order of appearance."""
    out, order = [], {}
    for word in words:
        if word.get("type") != "word" or not word.get("speaker_id"):
            continue
        start, end = float(word["start"]), float(word["end"])
        if not (0 <= start < end):
            continue
        speaker = order.setdefault(word["speaker_id"], len(order))
        if out and out[-1][2] == speaker and start - out[-1][1] <= 0.5:
            out[-1] = (out[-1][0], max(end, out[-1][1]), speaker)
        else:
            out.append((start, end, speaker))
    return out


def speaker_lines(words, speaker_turns):
    """Keep the original transcript words and break lines when a voice changes."""
    if len({speaker for _, _, speaker in speaker_turns}) < 2:
        return []
    lines = []
    for word, start, end in words:
        speaker = speaker_at(speaker_turns, start, end)
        if not lines or lines[-1][1] != speaker:
            lines.append((start, speaker, []))
        lines[-1][2].append(word)
    return [(start, f"Speaker {speaker + 1}: {' '.join(words)}") for start, speaker, words in lines]
