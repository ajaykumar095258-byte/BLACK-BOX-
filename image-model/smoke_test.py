"""CPU end-to-end test: train the BLACKBOX RPF and verify a generated PNG."""
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from train import train
from generate import generate


class ImagePipelineTest(unittest.TestCase):
    def test_train_then_generate_real_png(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            dataset = root / "images" / "landscape"
            dataset.mkdir(parents=True)
            for index in range(4):
                image = Image.new("RGB", (32, 32))
                image.putdata([(x * 7, y * 7, (x + y + index) * 3)
                               for y in range(32) for x in range(32)])
                image.save(dataset / f"sample-{index}.png")
            checkpoint = root / "blackbox-rpf.pt"
            result = train(root / "images", checkpoint, epochs=2, batch_size=2)
            self.assertTrue(checkpoint.is_file())
            self.assertEqual(result["samples"], 4)
            self.assertEqual(result["architecture"], "BLACKBOX-Relational-Pixel-Field-v1")
            output = root / "generated.png"
            generated = generate(checkpoint, "a landscape scene", output)
            self.assertTrue(output.is_file())
            with Image.open(output) as image:
                self.assertEqual(image.format, "PNG")
                self.assertEqual(image.size, (32, 32))
                self.assertEqual(image.mode, "RGB")
            self.assertEqual(generated["class"], "landscape")


if __name__ == "__main__":
    unittest.main()
