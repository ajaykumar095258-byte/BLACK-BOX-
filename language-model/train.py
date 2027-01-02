"""Train BLACKBOX's decoder-only transformer from local text files."""
import argparse
import json
import random
from pathlib import Path

import torch
import torch.nn.functional as F

from model import BLACKBOXLanguageTransformer, CharacterTokenizer


def load_corpus(paths):
    texts = []
    for path in paths:
        file = Path(path)
        if file.is_dir():
            texts.extend(p.read_text(encoding="utf-8") for p in sorted(file.rglob("*.txt")))
        elif file.is_file():
            texts.append(file.read_text(encoding="utf-8"))
        else:
            raise FileNotFoundError(file)
    text = "\n".join(part for part in texts if part.strip())
    if len(text) < 20:
        raise ValueError("training corpus must contain at least 20 characters")
    return text


def train(paths, output, steps=1000, batch_size=32, context_length=128,
          width=128, layers=4, heads=4, learning_rate=3e-4, seed=7):
    if steps < 1 or batch_size < 1 or context_length < 2:
        raise ValueError("steps and batch size must be positive; context length at least 2")
    if learning_rate <= 0:
        raise ValueError("learning rate must be positive")
    random.seed(seed)
    torch.manual_seed(seed)
    torch.set_num_threads(1)
    text = load_corpus(paths)
    tokenizer = CharacterTokenizer.train(text)
    data = torch.tensor(tokenizer.encode(text), dtype=torch.long)
    if len(data) < 2 * (context_length + 1):
        raise ValueError("corpus must contain at least 2 * (context_length + 1) characters for separate training and validation")
    split = int(len(data) * 0.9)
    split = max(context_length + 1, min(split, len(data) - context_length - 1))
    train_data, validation_data = data[:split], data[split:]
    model = BLACKBOXLanguageTransformer(len(tokenizer.characters), context_length, width, layers, heads)
    optimizer = torch.optim.AdamW(model.parameters(), lr=learning_rate, weight_decay=0.01)

    def batch(source):
        max_start = len(source) - context_length - 1
        if max_start < 0:
            raise ValueError("batch source is too short for the configured context length")
        starts = torch.randint(max_start + 1, (batch_size,))
        x = torch.stack([source[i:i + context_length] for i in starts])
        y = torch.stack([source[i + 1:i + context_length + 1] for i in starts])
        return x, y

    history = []
    for step in range(steps):
        model.train()
        x, y = batch(train_data)
        logits = model(x)
        loss = F.cross_entropy(logits.reshape(-1, logits.shape[-1]), y.reshape(-1))
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        if (step + 1) % max(1, steps // 10) == 0 or step == steps - 1:
            model.eval()
            with torch.no_grad():
                vx, vy = batch(validation_data)
                val_logits = model(vx)
                val_loss = F.cross_entropy(val_logits.reshape(-1, val_logits.shape[-1]), vy.reshape(-1))
            history.append({"step": step + 1, "train_loss": round(loss.item(), 6),
                            "validation_loss": round(val_loss.item(), 6)})

    target = Path(output)
    target.parent.mkdir(parents=True, exist_ok=True)
    torch.save({
        "version": 1, "architecture": "BLACKBOX-Causal-Transformer-v1",
        "model_config": {"vocab_size": len(tokenizer.characters), "context_length": context_length,
                         "width": width, "layers": layers, "heads": heads},
        "tokenizer": tokenizer.state_dict(), "state_dict": model.state_dict(),
        "training": {"steps": steps, "corpus_characters": len(text), "history": history},
    }, target)
    return {"checkpoint": str(target), "vocabulary_size": len(tokenizer.characters),
            "corpus_characters": len(text), "steps": steps, "history": history}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", nargs="+", required=True, help="UTF-8 text files or folders containing .txt files")
    parser.add_argument("--output", default="data/models/blackbox-language.pt")
    parser.add_argument("--steps", type=int, default=1000)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--context-length", type=int, default=128)
    parser.add_argument("--width", type=int, default=128)
    parser.add_argument("--layers", type=int, default=4)
    parser.add_argument("--heads", type=int, default=4)
    parser.add_argument("--learning-rate", type=float, default=3e-4)
    parser.add_argument("--seed", type=int, default=7)
    args = parser.parse_args()
    print(json.dumps(train(args.data, args.output, args.steps, args.batch_size,
                           args.context_length, args.width, args.layers, args.heads,
                           args.learning_rate, args.seed), indent=2))


if __name__ == "__main__":
    main()
