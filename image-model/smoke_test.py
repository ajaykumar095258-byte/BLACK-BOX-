"""CPU end-to-end tests for BLACKBOX RPF training and PNG inference."""
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageChops

from train import train
from generate import generate


class ImagePipelineTest(unittest.TestCase):
    def test_train_generate_and_repeatable_png(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for class_name, offset in (("landscape", 0), ("objects", 25)):
                folder = root / "images" / class_name
                folder.mkdir(parents=True)
                for index in range(4):
                    image = Image.new("RGB", (32, 32))
                    image.putdata([((x * 7 + offset) % 256, (y * 7 + index * 9) % 256,
                                    (x + y + index * 11 + offset) % 256)
                                   for y in range(32) for x in range(32)])
                    image.save(folder / f"sample-{index}.png")
            checkpoint = root / "blackbox-rpf.pt"
            result = train(root / "images", checkpoint, epochs=3, batch_size=4)
            self.assertTrue(checkpoint.is_file())
            self.assertEqual(result["samples"], 8)
            self.assertEqual(result["architecture"], "BLACKBOX-Relational-Pixel-Field-v2")
            first, second = root / "first.png", root / "second.png"
            generated = generate(checkpoint, "a landscape scene", first, seed=3)
            generate(checkpoint, "a landscape scene", second, seed=3)
            self.assertEqual(generated["class"], "landscape")
            with Image.open(first) as image:
                self.assertEqual(image.format, "PNG")
                self.assertEqual(image.size, (32, 32))
                self.assertEqual(image.mode, "RGB")
                self.assertGreater(len(set(image.getdata())), 8)
            with Image.open(first) as a, Image.open(second) as b:
                self.assertIsNone(ImageChops.difference(a, b).getbbox())


if __name__ == "__main__":
    unittest.main()
