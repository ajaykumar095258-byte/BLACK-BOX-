"""Train or resume BLACKBOX's decoder-only transformer from local text files."""
import argparse
import hashlib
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
    text = "\\n".join(part for part in texts if part.strip())
    if len(text) < 20:
        raise ValueError("training corpus must contain at least 20 characters")
    return text


def save_checkpoint(target, payload):
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(target.name + ".tmp")
    torch.save(payload, temporary)
    temporary.replace(target)


def train(paths, output, steps=1000, batch_size=32, context_length=128,
          width=128, layers=4, heads=4, learning_rate=3e-4, seed=7,
          resume=False, checkpoint_interval=100):
    if steps < 1 or batch_size < 1 or context_length < 2 or checkpoint_interval < 1:
        raise ValueError("steps, batch size and checkpoint interval must be positive; context length at least 2")
    if learning_rate <= 0:
        raise ValueError("learning rate must be positive")
    random.seed(seed)
    torch.manual_seed(seed)
    torch.set_num_threads(1)
    text = load_corpus(paths)
    corpus_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
    tokenizer = CharacterTokenizer.train(text)
    data = torch.tensor(tokenizer.encode(text), dtype=torch.long)
    if len(data) < 2 * (context_length + 1):
        raise ValueError("corpus must contain at least 2 * (context_length + 1) characters for separate training and validation")
    split = int(len(data) * 0.9)
    split = max(context_length + 1, min(split, len(data) - context_length - 1))
    train_data, validation_data = data[:split], data[split:]
    config = {"vocab_size": len(tokenizer.characters), "context_length": context_length,
              "width": width, "layers": layers, "heads": heads}
    target = Path(output)
    model = BLACKBOXLanguageTransformer(**config)
    optimizer = torch.optim.AdamW(model.parameters(), lr=learning_rate, weight_decay=0.01)
    history = []
    completed_steps = 0

    if resume:
        if not target.is_file():
            raise FileNotFoundError(f"cannot resume: checkpoint not found: {target}")
        checkpoint = torch.load(target, map_location="cpu", weights_only=True)
        if checkpoint.get("version") != 2 or checkpoint.get("architecture") != "BLACKBOX-Causal-Transformer-v1":
            raise ValueError("checkpoint is not resumable; create a new checkpoint first")
        if checkpoint.get("model_config") != config:
            raise ValueError("resume model settings do not match checkpoint")
        if checkpoint.get("tokenizer") != tokenizer.state_dict():
            raise ValueError("resume tokenizer does not match current corpus")
        if checkpoint.get("training", {}).get("corpus_sha256") != corpus_hash:
            raise ValueError("resume corpus does not match checkpoint")
        model.load_state_dict(checkpoint["state_dict"])
        optimizer.load_state_dict(checkpoint["optimizer_state"])
        completed_steps = int(checkpoint["training"]["total_steps"])
        history = list(checkpoint["training"].get("history", []))
        if "torch_rng_state" in checkpoint["training"]:
            torch.set_rng_state(checkpoint["training"]["torch_rng_state"])

    def batch(source):
        max_start = len(source) - context_length - 1
        if max_start < 0:
            raise ValueError("batch source is too short for the configured context length")
        starts = torch.randint(max_start + 1, (batch_size,))
        x = torch.stack([source[i:i + context_length] for i in starts])
        y = torch.stack([source[i + 1:i + context_length + 1] for i in starts])
        return x, y

    def checkpoint_payload():
        return {
            "version": 2, "architecture": "BLACKBOX-Causal-Transformer-v1",
            "model_config": config, "tokenizer": tokenizer.state_dict(),
            "state_dict": model.state_dict(), "optimizer_state": optimizer.state_dict(),
            "training": {"total_steps": completed_steps, "corpus_characters": len(text),
                         "corpus_sha256": corpus_hash, "history": history,
                         "torch_rng_state": torch.get_rng_state()},
        }

    report_every = max(1, steps // 10)
    for local_step in range(1, steps + 1):
        model.train()
        x, y = batch(train_data)
        logits = model(x)
        loss = F.cross_entropy(logits.reshape(-1, logits.shape[-1]), y.reshape(-1))
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        completed_steps += 1
        if local_step % report_every == 0 or local_step == steps:
            model.eval()
            with torch.no_grad():
                vx, vy = batch(validation_data)
                val_logits = model(vx)
                val_loss = F.cross_entropy(val_logits.reshape(-1, val_logits.shape[-1]), vy.reshape(-1))
            history.append({"step": completed_steps, "train_loss": round(loss.item(), 6),
                            "validation_loss": round(val_loss.item(), 6)})
        if local_step % checkpoint_interval == 0 or local_step == steps:
            save_checkpoint(target, checkpoint_payload())

    return {"checkpoint": str(target), "vocabulary_size": len(tokenizer.characters),
            "corpus_characters": len(text), "steps_this_run": steps,
            "total_steps": completed_steps, "resumed": resume, "history": history}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", nargs="+", required=True, help="UTF-8 text files or folders containing .txt files")
    parser.add_argument("--output", default="data/models/blackbox-language.pt")
    parser.add_argument("--steps", type=int, default=1000, help="additional optimizer steps to run")
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--context-length", type=int, default=128)
    parser.add_argument("--width", type=int, default=128)
    parser.add_argument("--layers", type=int, default=4)
    parser.add_argument("--heads", type=int, default=4)
    parser.add_argument("--learning-rate", type=float, default=3e-4)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--resume", action="store_true", help="resume model and optimizer from --output checkpoint")
    parser.add_argument("--checkpoint-interval", type=int, default=100)
    args = parser.parse_args()
    print(json.dumps(train(args.data, args.output, args.steps, args.batch_size,
                           args.context_length, args.width, args.layers, args.heads,
                           args.learning_rate, args.seed, args.resume,
                           args.checkpoint_interval), indent=2))


if __name__ == "__main__":
    main()
