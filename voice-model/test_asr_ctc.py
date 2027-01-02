import unittest
import tempfile
import wave
from pathlib import Path
import torch

from asr_ctc import AcousticCTC, Alphabet, acoustic_features, edit_distance, infer, evaluate_rows, normalize_text


class ASRCTCTests(unittest.TestCase):
    def test_alphabet_collapses_ctc_repeats_and_blanks(self):
        alphabet = Alphabet(["a", "b", " "])
        self.assertEqual(alphabet.decode([1, 1, 0, 2, 2, 0, 1]), "aba")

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

    def test_checkpoint_inference_accepts_local_pcm_wav(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            audio_path = root / "sample.wav"
            with wave.open(str(audio_path), "wb") as wav:
                wav.setnchannels(1)
                wav.setsampwidth(2)
                wav.setframerate(16000)
                wav.writeframes(torch.zeros(1600, dtype=torch.int16).numpy().tobytes())
            alphabet = Alphabet(["a", "b", " "])
            model = AcousticCTC(len(alphabet.symbols))
            checkpoint_path = root / "model.pt"
            torch.save({"state_dict": model.state_dict(), "vocab": alphabet.symbols,
                        "sample_rate": 16000, "feature_bins": 257,
                        "architecture": "BLACKBOX-AcousticCTC-v1", "validation_cer": 1.0}, checkpoint_path)
            result = infer(audio_path, checkpoint_path)
            self.assertEqual(result["architecture"], "BLACKBOX-AcousticCTC-v1")
            self.assertTrue(result["trained_checkpoint"])
            self.assertIn("text", result)


    def test_unicode_normalization_keeps_devanagari_composed(self):
        self.assertEqual(normalize_text("क\u093c  hello"), normalize_text("क़ hello"))

    def test_held_out_evaluation_reports_cer_and_wer(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            audio_path = root / "sample.wav"
            with wave.open(str(audio_path), "wb") as wav:
                wav.setnchannels(1)
                wav.setsampwidth(2)
                wav.setframerate(16000)
                wav.writeframes(torch.zeros(16000, dtype=torch.int16).numpy().tobytes())
            alphabet = Alphabet(["a", "b", " "])
            model = AcousticCTC(len(alphabet.symbols))
            checkpoint_path = root / "model.pt"
            torch.save({"state_dict": model.state_dict(), "vocab": alphabet.symbols,
                        "sample_rate": 16000, "feature_bins": 257,
                        "architecture": "BLACKBOX-AcousticCTC-v1", "validation_cer": 1.0},
                       checkpoint_path)
            report = evaluate_rows([(str(audio_path), "ab ba")], checkpoint_path)
            self.assertEqual(report["samples"], 1)
            self.assertIn("character_error_rate", report)
            self.assertIn("word_error_rate", report)

    def test_character_error_distance(self):
        self.assertEqual(edit_distance("hello", "hallo"), 1)
        self.assertEqual(edit_distance("", "abc"), 3)


if __name__ == "__main__":
    unittest.main()
