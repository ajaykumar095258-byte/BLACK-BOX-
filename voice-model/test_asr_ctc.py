import unittest
import torch

from asr_ctc import AcousticCTC, Alphabet, acoustic_features, edit_distance


class ASRCTCTests(unittest.TestCase):
    def test_alphabet_collapses_ctc_repeats_and_blanks(self):
        alphabet = Alphabet(["a", "b", " "])
        self.assertEqual(alphabet.decode([1, 1, 0, 2, 2, 0, 1]), "a ba")

    def test_model_returns_framewise_log_probabilities(self):
        model = AcousticCTC(vocab_size=12, hidden=24)
        output = model(torch.randn(2, 40, 257))
        self.assertEqual(tuple(output.shape), (2, 40, 12))
        probabilities = output.exp().sum(dim=-1)
        self.assertTrue(torch.allclose(probabilities, torch.ones_like(probabilities), atol=1e-5))

    def test_features_are_finite_and_have_expected_bins(self):
        audio = torch.randn(16000)
        features = acoustic_features(audio)
        self.assertEqual(features.shape[1], 257)
        self.assertTrue(torch.isfinite(features).all())

    def test_character_error_distance(self):
        self.assertEqual(edit_distance("hello", "hallo"), 1)
        self.assertEqual(edit_distance("", "abc"), 3)


if __name__ == "__main__":
    unittest.main()
