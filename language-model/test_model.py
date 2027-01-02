import tempfile
import unittest
from pathlib import Path

from model import BLACKBOXLanguageTransformer, CharacterTokenizer
from train import load_corpus, train
from generate import generate, load_checkpoint
from evaluate import evaluate


class TransformerTests(unittest.TestCase):
    def test_causal_transformer_shapes_and_context_guard(self):
        import torch
        model = BLACKBOXLanguageTransformer(vocab_size=12, context_length=8, width=16, layers=2, heads=4)
        output = model(torch.randint(0, 12, (2, 6)))
        self.assertEqual(tuple(output.shape), (2, 6, 12))
        with self.assertRaises(ValueError):
            model(torch.randint(0, 12, (1, 9)))

    def test_tokenizer_round_trip_for_hindi_and_english(self):
        text = "BLACKBOX सीखता है\nhello world!"
        tokenizer = CharacterTokenizer.train(text)
        self.assertEqual(tokenizer.decode(tokenizer.encode(text)), text)
        restored = CharacterTokenizer.from_state_dict(tokenizer.state_dict())
        self.assertEqual(restored.decode(restored.encode(text)), text)

    def test_training_checkpoint_and_inference(self):
        corpus = ("BLACKBOX language learning. यह भाषा सीखने का परीक्षण है. " * 80)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source = root / "corpus.txt"
            checkpoint = root / "model.pt"
            source.write_text(corpus, encoding="utf-8")
            result = train([source], checkpoint, steps=3, batch_size=2,
                           context_length=16, width=16, layers=1, heads=2)
            self.assertTrue(checkpoint.exists())
            self.assertEqual(result["steps_this_run"], 3)
            self.assertEqual(result["total_steps"], 3)
            resumed = train([source], checkpoint, steps=2, batch_size=2,
                            context_length=16, width=16, layers=1, heads=2,
                            resume=True, checkpoint_interval=1)
            self.assertTrue(resumed["resumed"])
            self.assertEqual(resumed["total_steps"], 5)
            saved = __import__("torch").load(checkpoint, map_location="cpu", weights_only=True)
            self.assertIn("optimizer_state", saved)
            self.assertIn("torch_rng_state", saved["training"])
            model, tokenizer = load_checkpoint(checkpoint)
            self.assertGreater(len(tokenizer.characters), 10)
            output = generate(checkpoint, "BLACKBOX", max_new_tokens=5, seed=4)
            self.assertTrue(output.startswith("BLACKBOX"))
            self.assertGreater(len(output), len("BLACKBOX"))
            metrics = evaluate(checkpoint, source)
            self.assertGreater(metrics["tokens"], 0)
            self.assertGreater(metrics["loss"], 0)
            self.assertGreaterEqual(metrics["perplexity"], 1)

    def test_multiple_corpus_files_are_separated_by_real_newlines(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            first, second = root / "a.txt", root / "b.txt"
            first.write_text("first document", encoding="utf-8")
            second.write_text("second document", encoding="utf-8")
            self.assertEqual(load_corpus([first, second]), "first document\\nsecond document")

    def test_tokenizer_rejects_unknown_characters(self):
        tokenizer = CharacterTokenizer.train("known")
        with self.assertRaises(ValueError):
            tokenizer.encode("unknown!")

    def test_training_rejects_corpus_too_short_for_separate_validation(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "short.txt"
            source.write_text("a" * 30, encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "separate training and validation"):
                train([source], Path(folder) / "model.pt", steps=1,
                      batch_size=1, context_length=16, width=16, layers=1, heads=2)

    def test_training_rejects_non_positive_learning_rate(self):
        corpus = "BLACKBOX training validation corpus. " * 10
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "corpus.txt"
            source.write_text(corpus, encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "learning rate must be positive"):
                train([source], Path(folder) / "model.pt", steps=1,
                      batch_size=1, context_length=8, width=16, layers=1, heads=2,
                      learning_rate=0)


if __name__ == "__main__":
    unittest.main()
