"""Order 2034: a speaker file that is not the checked one is refused, never kept, and the setup says why."""
import importlib.util
import io
import pathlib
import tempfile
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("studio_setup", HERE / "setup.py")
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


class SpeakerModelsTest(unittest.TestCase):
    def fetch(self, opener):
        with tempfile.TemporaryDirectory() as d:
            with mock.patch.object(setup, "DIAR", pathlib.Path(d)), mock.patch("urllib.request.urlopen", opener), mock.patch("builtins.print"):
                answer = setup.fetch_diarization()
            return answer, sorted(p.name for p in pathlib.Path(d).iterdir())

    def test_a_replaced_file_is_refused_and_not_kept(self):
        answer, left = self.fetch(lambda *a, **k: io.BytesIO(b"not the file we checked"))
        self.assertEqual(answer, (None, "changed"))
        self.assertEqual(left, [])

    def test_no_connection_is_said_as_that(self):
        answer, left = self.fetch(mock.Mock(side_effect=OSError("offline")))
        self.assertEqual(answer, (None, "offline"))
        self.assertEqual(left, [])

    def test_the_checksum_is_the_one_of_6_december(self):
        self.assertEqual(setup.DIAR_MODELS["embedding.onnx"][1], "e9848563da86f263117134dfd7ad63c92355b37de492b55e325400c9d9c39012")


if __name__ == "__main__":
    unittest.main()
