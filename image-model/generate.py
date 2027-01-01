"""Generate a PNG with a trained BLACKBOX Relational Pixel Field."""
import argparse
import json
from pathlib import Path

import torch
from PIL import Image

from model import RelationalPixelField


def generate(checkpoint: Path, prompt: str, output: Path, seed: int = 11):
    if not prompt.strip():
        raise ValueError("prompt must not be empty")
    if not checkpoint.is_file():
        raise FileNotFoundError(f"Model checkpoint not found: {checkpoint}")
    torch.manual_seed(seed)
    torch.set_num_threads(1)
    saved = torch.load(checkpoint, map_location="cpu", weights_only=True)
    classes = saved["classes"]
    matches = [name for name in classes if name.casefold() in prompt.casefold()]
    if not matches:
        raise ValueError("Prompt must include one trained class: " + ", ".join(classes))
    label_name = max(matches, key=len)
    model = RelationalPixelField(len(classes), saved["field_size"], saved["steps"])
    model.load_state_dict(saved["state_dict"])
    model.eval()
    with torch.no_grad():
        label = torch.tensor([classes.index(label_name)])
        pixels = model(label, image_size=saved["image_size"], noise_scale=0.015)[0]
        pixels = (pixels.permute(1, 2, 0).clamp(0, 1).numpy() * 255).astype("uint8")
    output.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(pixels, "RGB").save(output, format="PNG")
    return {"output": str(output), "class": label_name,
            "width": saved["image_size"], "height": saved["image_size"],
            "architecture": saved["architecture"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", default="data/models/blackbox-rpf.pt")
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--output", default="data/generated/image.png")
    parser.add_argument("--seed", type=int, default=11)
    args = parser.parse_args()
    print(json.dumps(generate(Path(args.checkpoint), args.prompt, Path(args.output), args.seed), indent=2))


if __name__ == "__main__":
    main()
