"""Train BLACKBOX RPF v2 from local labeled image folders."""
import argparse
import json
import random
from pathlib import Path

import torch
from PIL import Image
from torch.utils.data import DataLoader, Dataset

from model import RelationalPixelField


class FolderImages(Dataset):
    def __init__(self, root: Path, image_size: int):
        self.image_size = image_size
        self.classes = sorted(p.name for p in root.iterdir() if p.is_dir())
        if not self.classes:
            raise ValueError(f"No class folders found in {root}")
        self.items = []
        self.class_sample_ids = {name: [] for name in self.classes}
        for label, name in enumerate(self.classes):
            for path in sorted((root / name).rglob("*")):
                if path.suffix.lower() in {".png", ".jpg", ".jpeg", ".bmp", ".webp"}:
                    sample_id = len(self.items)
                    self.items.append((path, label, sample_id))
                    self.class_sample_ids[name].append(sample_id)
        if not self.items:
            raise ValueError(f"No supported images found under {root}")

    def __len__(self):
        return len(self.items)

    def __getitem__(self, index):
        path, label, sample_id = self.items[index]
        with Image.open(path) as source:
            image = source.convert("RGB").resize((self.image_size, self.image_size))
            pixels = torch.tensor(list(image.getdata()), dtype=torch.float32).view(
                self.image_size, self.image_size, 3).permute(2, 0, 1) / 255.0
        return pixels, label, sample_id


def train(data_dir: Path, output: Path, epochs: int = 10, batch_size: int = 8,
          image_size: int = 32, field_size: int = 8, steps: int = 4, seed: int = 7):
    if epochs < 1 or batch_size < 1 or image_size < 8:
        raise ValueError("epochs/batch size must be positive and image_size at least 8")
    random.seed(seed)
    torch.manual_seed(seed)
    torch.set_num_threads(1)
    dataset = FolderImages(data_dir, image_size)
    loader = DataLoader(dataset, batch_size=batch_size, shuffle=True)
    model = RelationalPixelField(len(dataset.classes), len(dataset), field_size, steps)
    optimizer = torch.optim.Adam(model.parameters(), lr=0.004)
    history = []
    for _ in range(epochs):
        total = 0.0
        for images, labels, sample_ids in loader:
            prediction = model(labels, sample_ids, image_size=image_size)
            pixel_loss = torch.nn.functional.l1_loss(prediction, images)
            horizontal = (prediction[:, :, :, 1:] - prediction[:, :, :, :-1]).abs().mean()
            vertical = (prediction[:, :, 1:, :] - prediction[:, :, :-1, :]).abs().mean()
            loss = pixel_loss + 0.008 * (horizontal + vertical)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            total += loss.item()
        history.append(total / len(loader))
    output.parent.mkdir(parents=True, exist_ok=True)
    torch.save({
        "state_dict": model.state_dict(), "classes": dataset.classes,
        "class_sample_ids": dataset.class_sample_ids, "sample_count": len(dataset),
        "image_size": image_size, "field_size": field_size, "steps": steps,
        "latent_size": model.latent_size,
        "architecture": "BLACKBOX-Relational-Pixel-Field-v2",
        "epochs": epochs, "samples": len(dataset), "loss_history": history,
    }, output)
    return {"checkpoint": str(output), "classes": dataset.classes,
            "samples": len(dataset), "epochs": epochs, "loss": history[-1],
            "architecture": "BLACKBOX-Relational-Pixel-Field-v2"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", default="data/images")
    parser.add_argument("--output", default="data/models/blackbox-rpf.pt")
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--image-size", type=int, default=32)
    parser.add_argument("--field-size", type=int, default=8)
    parser.add_argument("--steps", type=int, default=4)
    args = parser.parse_args()
    print(json.dumps(train(Path(args.data), Path(args.output), args.epochs,
                           args.batch_size, args.image_size, args.field_size, args.steps), indent=2))


if __name__ == "__main__":
    main()
