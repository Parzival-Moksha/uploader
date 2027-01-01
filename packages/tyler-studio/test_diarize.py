import importlib.util
import pathlib
import unittest

HERE = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("diarize", HERE / "diarize.py")
diarize = importlib.util.module_from_spec(spec)
spec.loader.exec_module(diarize)


class SpeakerTurnsTest(unittest.TestCase):
    def test_scribe_word_turns_preserve_changes_and_group_words(self):
        rows = [
            {"type": "word", "start": 0.1, "end": 0.3, "speaker_id": "speaker_9"},
            {"type": "spacing", "start": 0.3, "end": 0.4, "speaker_id": "speaker_9"},
            {"type": "word", "start": 0.5, "end": 0.8, "speaker_id": "speaker_9"},
            {"type": "word", "start": 1.0, "end": 1.3, "speaker_id": "speaker_4"},
            {"type": "word", "start": 1.5, "end": 1.7, "speaker_id": "speaker_9"},
        ]
        self.assertEqual(diarize.scribe_word_turns(rows), [(0.1, 0.8, 0), (1.0, 1.3, 1), (1.5, 1.7, 0)])

    def test_transcript_labels_multiple_voices_only(self):
        words = [("Hello", 0.2, 0.5), ("Hi!", 0.9, 1.1)]
        self.assertEqual(diarize.speaker_lines(words, [(0, 1.2, 0)]), [])
        self.assertEqual(diarize.speaker_lines(words, [(0, 0.5, 0), (0.8, 1.2, 1)]),
                         [(0.2, "Speaker 1: Hello"), (0.9, "Speaker 2: Hi!")])


if __name__ == "__main__":
    unittest.main()
