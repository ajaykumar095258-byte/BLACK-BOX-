"""Generate a class-conditioned image using a trained BLACKBOX RPF checkpoint."""
import argparse
import json
from pathlib import Path

import torch
from PIL import Image

from model import RelationalPixelField


def generate(checkpoint: Path, prompt: str, output: Path, seed: int = 11):
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("prompt must not be empty")
    if not checkpoint.is_file():
        raise FileNotFoundError(f"Model checkpoint not found: {checkpoint}")
    torch.manual_seed(seed)
    torch.set_num_threads(1)
    saved = torch.load(checkpoint, map_location="cpu", weights_only=True)
    classes = saved["classes"]
    normalize = lambda value: " ".join(value.casefold().replace("_", " ").replace("-", " ").split())
    normalized_prompt = normalize(prompt)
    matches = [name for name in classes if normalize(name) in normalized_prompt]
    if not matches:
        raise ValueError("Prompt must include one trained class: " + ", ".join(classes))
    class_name = max(matches, key=len)
    choices = saved["class_sample_ids"][class_name]
    if not choices:
        raise ValueError(f"No training samples exist for class {class_name}")
    model = RelationalPixelField(len(classes), saved["sample_count"],
                                 saved["field_size"], saved["steps"], saved["latent_size"])
    model.load_state_dict(saved["state_dict"])
    model.eval()
    sample_id = choices[seed % len(choices)]
    with torch.no_grad():
        label = torch.tensor([classes.index(class_name)])
        sample = torch.tensor([sample_id])
        pixels = model(label, sample, image_size=saved["image_size"],
                       noise_scale=0.012)[0]
        pixels = (pixels.permute(1, 2, 0).clamp(0, 1) * 255).round().to(torch.uint8).tolist()
    output.parent.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", (saved["image_size"], saved["image_size"]))
    image.putdata([tuple(pixel) for row in pixels for pixel in row])
    image.save(output, format="PNG")
    return {"output": str(output), "class": class_name, "sample_id": sample_id,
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
