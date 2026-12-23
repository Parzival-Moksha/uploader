# Conversation

The owner's page submits 16 kHz mono PCM16 in 1 MiB chunks with a random job ID. A single worker handles up to three hours at a time. Incomplete uploads expire after five minutes without a chunk. A disconnected page can resume from the acknowledged byte offset, check progress or stop a job. Completed results stay in engine memory for up to twelve hours or until discarded. Restarting the engine clears them.

The first use fetches about 32 MiB of speaker models. There is no account or cloud transcription step. English uses Moonshine. Parakeet v3 is the larger multilingual option. The speech recognizer receives the entire recording regardless of which voices were detected. Overlapping, missing or weak speaker matches are marked unsure. Speaker 0 means no match.

Pass 2, 3 or 4 when known. A count of -1 is an editable estimate (threshold 0.80 and minimum speech duration 0.8 seconds). No single threshold worked reliably across meetings and interviews. Short turns and simultaneous speech are especially difficult.

## Review and storage

Open Conversation in the agent composer and choose a file up to 1 GB or record. Start transcription before closing the box. The browser keeps the original recording in IndexedDB until you discard or add to the draft. Reopen Conversation for progress or to stop. Speaker corrections survive reload in the same tab. Check uncertain labels against the recording, merge voices, or repeat with a known count.

Up to 2,000 spoken words go into the draft as text. For longer transcripts, Attach saves a Markdown file in the voice folder under conversations. The draft holds a removable reference. Send gives the agent the local path. Removing the reference leaves the saved file on disk.

## Model credits

- [pyannote segmentation 3.0](https://huggingface.co/pyannote/segmentation-3.0), © 2022 CNRS, MIT. The [sherpa-onnx conversion](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-segmentation-models) includes the license, kept beside the model.
- [WeSpeaker VoxCeleb ResNet34-LM](https://huggingface.co/pyannote/wespeaker-voxceleb-resnet34-LM) by the [WeSpeaker project](https://github.com/wenet-e2e/wespeaker), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The helper uses the [sherpa-onnx ONNX release](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models) unchanged.
- When no compatible Python is available, the helper installs a private [standalone CPython build](https://github.com/astral-sh/python-build-standalone/releases/tag/20261215) in its own virtual environment folder. Its licenses stay with the runtime.
