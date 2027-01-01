"""Train BLACKBOX TinyGen from a local folder of labeled images."""
import argparse
import json
import random
from pathlib import Path

import torch
from PIL import Image
from torch import nn
from torch.utils.data import DataLoader, Dataset

from model import TinyGen


class FolderImages(Dataset):
    def __init__(self, root: Path, image_size: int):
        self.root = root
        self.image_size = image_size
        self.classes = sorted(p.name for p in root.iterdir() if p.is_dir())
        if not self.classes:
            raise ValueError(f"No class folders found in {root}")
        self.items = []
        for label, name in enumerate(self.classes):
            for path in sorted((root / name).rglob("*")):
                if path.suffix.lower() in {".png", ".jpg", ".jpeg", ".bmp", ".webp"}:
                    self.items.append((path, label))
        if not self.items:
            raise ValueError(f"No supported images found under {root}")

    def __len__(self):
        return len(self.items)

    def __getitem__(self, index):
        path, label = self.items[index]
        image = Image.open(path).convert("RGB").resize((self.image_size, self.image_size))
        pixels = torch.tensor(list(image.getdata()), dtype=torch.float32).view(
            self.image_size, self.image_size, 3).permute(2, 0, 1) / 255.0
        return pixels, label


def train(data_dir: Path, output: Path, epochs: int = 5, batch_size: int = 8,
          image_size: int = 32, latent_dim: int = 64, seed: int = 7):
    if epochs < 1 or batch_size < 1:
        raise ValueError("epochs and batch size must be positive")
    random.seed(seed)
    torch.manual_seed(seed)
    torch.set_num_threads(1)
    dataset = FolderImages(data_dir, image_size)
    loader = DataLoader(dataset, batch_size=batch_size, shuffle=True)
    model = TinyGen(len(dataset.classes), latent_dim, image_size)
    optimizer = torch.optim.Adam(model.parameters(), lr=0.001)
    history = []
    model.train()
    for epoch in range(epochs):
        total = 0.0
        for images, labels in loader:
            reconstruction, mu, logvar = model(images, labels)
            target = images.flatten(start_dim=1)
            reconstruction_loss = nn.functional.binary_cross_entropy(
                reconstruction, target, reduction="sum") / images.size(0)
            kl = -0.5 * torch.sum(1 + logvar - mu.pow(2) - logvar.exp()) / images.size(0)
            loss = reconstruction_loss + 0.001 * kl
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            total += loss.item()
        history.append(total / len(loader))
    output.parent.mkdir(parents=True, exist_ok=True)
    torch.save({
        "state_dict": model.state_dict(),
        "classes": dataset.classes,
        "image_size": image_size,
        "latent_dim": latent_dim,
        "architecture": "BLACKBOX-TinyGen-MLP-VAE-v1",
        "epochs": epochs,
        "samples": len(dataset),
        "loss": history[-1],
    }, output)
    return {"checkpoint": str(output), "classes": dataset.classes,
            "samples": len(dataset), "epochs": epochs, "loss": history[-1]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", default="data/images")
    parser.add_argument("--output", default="data/models/tinygen.pt")
    parser.add_argument("--epochs", type=int, default=5)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--image-size", type=int, default=32)
    parser.add_argument("--latent-dim", type=int, default=64)
    args = parser.parse_args()
    print(json.dumps(train(Path(args.data), Path(args.output), args.epochs,
                           args.batch_size, args.image_size, args.latent_dim), indent=2))


if __name__ == "__main__":
    main()
