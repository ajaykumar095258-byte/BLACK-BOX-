"""Evaluate a BLACKBOX language checkpoint on a held-out UTF-8 text file."""
import argparse
import math
from pathlib import Path

import torch
import torch.nn.functional as F

from generate import load_checkpoint


def evaluate(checkpoint_path, corpus_path):
    model, tokenizer = load_checkpoint(checkpoint_path)
    text = Path(corpus_path).read_text(encoding="utf-8")
    if not text.strip():
        raise ValueError("evaluation corpus must not be empty")
    encoded = tokenizer.encode(text)
    context = model.context_length
    if len(encoded) <= context:
        raise ValueError("evaluation corpus must be longer than the model context length")
    data = torch.tensor(encoded, dtype=torch.long)
    total_loss = 0.0
    total_tokens = 0
    model.eval()
    with torch.no_grad():
        for start in range(0, len(data) - 1, context):
            chunk = data[start:start + context + 1]
            if len(chunk) < 2:
                continue
            inputs = chunk[:-1].unsqueeze(0)
            targets = chunk[1:].unsqueeze(0)
            logits = model(inputs)
            loss = F.cross_entropy(
                logits.reshape(-1, logits.shape[-1]),
                targets.reshape(-1),
                reduction="sum",
            )
            total_loss += float(loss.item())
            total_tokens += targets.numel()
    mean_loss = total_loss / total_tokens
    return {
        "tokens": total_tokens,
        "loss": mean_loss,
        "perplexity": math.exp(min(mean_loss, 50.0)),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", default="data/models/blackbox-language.pt")
    parser.add_argument("--data", required=True, help="held-out UTF-8 text file")
    args = parser.parse_args()
    print(evaluate(args.checkpoint, args.data))


if __name__ == "__main__":
    main()
