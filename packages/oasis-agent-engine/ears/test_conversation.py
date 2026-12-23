"""Run with the ears environment. No downloads or models required."""
import unittest
from types import SimpleNamespace as Record

import numpy as np

from conversation import RATE, label, phrases, pieces


class ConversationTest(unittest.TestCase):
    def test_missing_nested_and_competing_speakers_keep_every_line(self):
        lines = [(0, 1, "Solo"), (1, 3, "Both"), (3, 5, "Change"), (6, 8, "Missing")]
        segments = [Record(start=0, end=4, speaker=9), Record(start=1.5, end=2, speaker=1),
                    Record(start=4, end=5, speaker=1)]
        turns = label(lines, segments)
        self.assertEqual([t['text'] for t in turns], [x[2] for x in lines])
        self.assertEqual([t['unsure'] for t in turns], [False, True, True, True])
        self.assertEqual(turns[-1]['speaker'], 0)
        self.assertEqual(len(label(lines, [])), len(lines))

    def test_parakeet_keeps_the_full_text_if_tokens_disagree(self):
        result = Record(tokens=[' One', '.', ' Two'], timestamps=[0, 1, 2], text='One. Two')
        self.assertEqual([t[2].strip() for t in phrases(result, 3)], ['One.', 'Two'])
        result.text = 'One. Two more.'
        self.assertEqual(list(phrases(result, 3)), [(0, 3, result.text)])

    def test_quiet_cuts_have_no_gaps_or_duplicates(self):
        audio = np.arange(70 * RATE, dtype=np.float32)
        parts = list(pieces(audio))
        self.assertTrue(all(offset * RATE == part[0] for offset, part in parts))
        np.testing.assert_array_equal(np.concatenate([part for _, part in parts]), audio)


if __name__ == '__main__':
    unittest.main()
