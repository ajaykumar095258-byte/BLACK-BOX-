"""Load a trained BLACKBOX language checkpoint and generate text."""
import argparse
import math
import torch

from model import BLACKBOXLanguageTransformer, CharacterTokenizer


def load_checkpoint(path):
    checkpoint = torch.load(path, map_location="cpu", weights_only=True)
    if not isinstance(checkpoint, dict):
        raise ValueError("invalid BLACKBOX language checkpoint")
    if checkpoint.get("version") not in (1, 2) or checkpoint.get("architecture") != "BLACKBOX-Causal-Transformer-v1":
        raise ValueError("unsupported BLACKBOX language checkpoint")
    tokenizer = CharacterTokenizer.from_state_dict(checkpoint["tokenizer"])
    model = BLACKBOXLanguageTransformer(**checkpoint["model_config"])
    model.load_state_dict(checkpoint["state_dict"], strict=True)
    model.eval()
    return model, tokenizer


def generate(checkpoint_path, prompt, max_new_tokens=160, temperature=0.8, top_k=40, seed=7, continuation_only=False):
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("prompt is required")
    if not isinstance(max_new_tokens, int) or not 1 <= max_new_tokens <= 512:
        raise ValueError("max_new_tokens must be between 1 and 512")
    if not isinstance(temperature, (int, float)) or not math.isfinite(temperature) or temperature <= 0:
        raise ValueError("temperature must be a positive finite number")
    if not isinstance(top_k, int) or top_k < 1:
        raise ValueError("top_k must be a positive integer")
    if not isinstance(seed, int):
        raise ValueError("seed must be an integer")
    model, tokenizer = load_checkpoint(checkpoint_path)
    encoded = tokenizer.encode(prompt)
    if not encoded:
        raise ValueError("prompt must contain at least one known character")
    torch.manual_seed(seed)
    tokens = torch.tensor([encoded], dtype=torch.long)
    result = model.generate(tokens, max_new_tokens=max_new_tokens, temperature=temperature, top_k=top_k)
    output = result[0].tolist()
    return tokenizer.decode(output[len(encoded):] if continuation_only else output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", default="data/models/blackbox-language.pt")
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--max-new-tokens", type=int, default=160)
    parser.add_argument("--temperature", type=float, default=0.8)
    parser.add_argument("--top-k", type=int, default=40)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--continuation-only", action="store_true")
    args = parser.parse_args()
    print(generate(args.checkpoint, args.prompt, args.max_new_tokens,
                   args.temperature, args.top_k, args.seed, args.continuation_only))


if __name__ == "__main__":
    main()
