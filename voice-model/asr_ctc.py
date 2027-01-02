#!/usr/bin/env python3
"""BLACKBOX original character-CTC ASR model (no pretrained weights).

This is a trainable acoustic recognizer. It only becomes useful after training
on licensed audio/transcript pairs; the repository does not ship a trained model.
"""
from __future__ import annotations

import argparse
import json
import math
import random
import wave
import unicodedata
from pathlib import Path

import torch
from torch import nn
from torch.nn.utils.rnn import pad_sequence

SAMPLE_RATE = 16000
BLANK = 0


def normalize_text(text: str) -> str:
    return " ".join(unicodedata.normalize("NFC", str(text)).split())


def read_audio(path: str) -> torch.Tensor:
    with wave.open(path, "rb") as wav:
        if wav.getnchannels() != 1 or wav.getsampwidth() != 2 or wav.getframerate() != SAMPLE_RATE:
            raise ValueError("audio must be mono 16-bit PCM WAV at 16000 Hz")
        raw = wav.readframes(wav.getnframes())
    import array, sys
    pcm = array.array("h")
    pcm.frombytes(raw)
    if sys.byteorder != "little":
        pcm.byteswap()
    if not pcm:
        raise ValueError("empty audio")
    audio = torch.tensor(pcm, dtype=torch.float32) / 32768.0
    return audio.clamp(-1, 1)


def acoustic_features(audio: torch.Tensor) -> torch.Tensor:
    """Return normalized log-magnitude STFT frames: [time, 257]."""
    if audio.ndim != 1 or audio.numel() < 400:
        raise ValueError("audio must be mono and at least 25 ms long")
    window = torch.hann_window(400)
    spec = torch.stft(audio, n_fft=512, hop_length=160, win_length=400,
                      window=window, center=True, return_complex=True)
    feat = torch.log1p(spec.abs()).transpose(0, 1)
    mean = feat.mean(dim=0, keepdim=True)
    std = feat.std(dim=0, keepdim=True).clamp_min(1e-4)
    return ((feat - mean) / std).clamp(-5, 5)


class Alphabet:
    def __init__(self, symbols: list[str]):
        self.symbols = ["<blank>"] + [s for s in symbols if s != "<blank>"]
        self.to_id = {s: i for i, s in enumerate(self.symbols)}

    @classmethod
    def from_texts(cls, texts):
        return cls(sorted(set("".join(normalize_text(text) for text in texts))))

    def encode(self, text: str) -> list[int]:
        text = normalize_text(text)
        unknown = sorted(set(text) - self.to_id.keys())
        if unknown:
            raise ValueError("transcript contains characters absent from training vocabulary")
        return [self.to_id[c] for c in text]

    def decode(self, ids) -> str:
        output, previous = [], BLANK
        for token in ids:
            token = int(token)
            if token != BLANK and token != previous:
                output.append(self.symbols[token])
            previous = token
        return "".join(output)

    def save(self, path: Path):
        path.write_text(json.dumps(self.symbols, ensure_ascii=False), encoding="utf-8")


class AcousticCTC(nn.Module):
    def __init__(self, vocab_size: int, hidden: int = 192):
        super().__init__()
        self.encoder = nn.Sequential(
            nn.Conv2d(1, 32, 3, stride=(1, 2), padding=1), nn.GELU(),
            nn.Conv2d(32, 64, 3, stride=(1, 2), padding=1), nn.GELU(),
        )
        self.rnn = nn.GRU(64 * 65, hidden, num_layers=2, batch_first=True,
                          bidirectional=True, dropout=0.15)
        self.head = nn.Linear(hidden * 2, vocab_size)

    def forward(self, features: torch.Tensor) -> torch.Tensor:
        # features: [batch, time, 257]
        x = self.encoder(features.unsqueeze(1))
        x = x.permute(0, 2, 1, 3).reshape(x.shape[0], x.shape[2], -1)
        x, _ = self.rnn(x)
        return self.head(x).log_softmax(dim=-1)


def load_rows(path: Path):
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            row = json.loads(line)
            rows.append((row["audio_path"], normalize_text(row["text"])))
    if not rows:
        raise ValueError(f"no samples in {path}")
    return rows


def collate(rows, alphabet):
    feats, targets, lengths = [], [], []
    for audio_path, text in rows:
        feat = acoustic_features(read_audio(audio_path))
        feats.append(feat)
        encoded = alphabet.encode(text)
        targets.extend(encoded)
        lengths.append(len(encoded))
    padded = pad_sequence(feats, batch_first=True)
    input_lengths = torch.tensor([x.shape[0] for x in feats], dtype=torch.long)
    return padded, torch.tensor(targets, dtype=torch.long), input_lengths, torch.tensor(lengths, dtype=torch.long)


def edit_distance(a: str, b: str) -> int:
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        current = [i]
        for j, cb in enumerate(b, 1):
            current.append(min(current[-1] + 1, previous[j] + 1,
                               previous[j - 1] + (ca != cb)))
        previous = current
    return previous[-1]


def train(args):
    random.seed(args.seed)
    torch.manual_seed(args.seed)
    train_rows = load_rows(args.train)
    val_rows = load_rows(args.validation)
    alphabet = Alphabet.from_texts(text for _, text in train_rows)
    unseen = sorted(set("".join(text for _, text in val_rows)) - alphabet.to_id.keys())
    if unseen:
        raise ValueError("validation transcripts contain characters absent from training vocabulary: " + repr(unseen))
    if len(alphabet.symbols) < 3:
        raise ValueError("training transcripts need at least two distinct characters")
    model = AcousticCTC(len(alphabet.symbols)).to(args.device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr)
    loss_fn = nn.CTCLoss(blank=BLANK, zero_infinity=True)
    best = float("inf")
    for epoch in range(1, args.epochs + 1):
        random.shuffle(train_rows)
        model.train()
        total = 0.0
        for start in range(0, len(train_rows), args.batch_size):
            batch = train_rows[start:start + args.batch_size]
            x, y, input_lengths, target_lengths = collate(batch, alphabet)
            x, y = x.to(args.device), y.to(args.device)
            logp = model(x).transpose(0, 1)
            optimizer.zero_grad(set_to_none=True)
            loss = loss_fn(logp, y, input_lengths.to(args.device), target_lengths.to(args.device))
            if not torch.isfinite(loss):
                raise RuntimeError("non-finite CTC loss; inspect transcripts and audio")
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 5.0)
            optimizer.step()
            total += float(loss.detach())
        model.eval()
        edits = chars = 0
        with torch.no_grad():
            for row in val_rows:
                x, _, lengths, _ = collate([row], alphabet)
                prediction = alphabet.decode(model(x.to(args.device)).argmax(-1)[0, :lengths[0]].cpu())
                edits += edit_distance(prediction, row[1])
                chars += len(row[1])
        cer = edits / max(1, chars)
        print(json.dumps({"epoch": epoch, "train_loss": total / max(1, math.ceil(len(train_rows) / args.batch_size)),
                          "validation_CER": cer}))
        if cer < best:
            best = cer
            args.output.parent.mkdir(parents=True, exist_ok=True)
            torch.save({"state_dict": model.cpu().state_dict(), "vocab": alphabet.symbols,
                        "sample_rate": SAMPLE_RATE, "feature_bins": 257,
                        "architecture": "BLACKBOX-AcousticCTC-v1", "validation_cer": cer}, args.output)
            model.to(args.device)
    print(json.dumps({"checkpoint": str(args.output), "best_validation_CER": best,
                      "trained_from_scratch": True}))



def infer(audio_path: Path, checkpoint_path: Path, device: str = "cpu"):
    checkpoint = torch.load(checkpoint_path, map_location=device, weights_only=True)
    if checkpoint.get("architecture") != "BLACKBOX-AcousticCTC-v1":
        raise ValueError("unsupported ASR checkpoint architecture")
    if checkpoint.get("sample_rate") != SAMPLE_RATE or checkpoint.get("feature_bins") != 257:
        raise ValueError("checkpoint audio feature configuration is incompatible")
    alphabet = Alphabet(checkpoint["vocab"])
    model = AcousticCTC(len(alphabet.symbols)).to(device)
    model.load_state_dict(checkpoint["state_dict"])
    model.eval()
    features = acoustic_features(read_audio(str(audio_path))).unsqueeze(0).to(device)
    with torch.no_grad():
        token_ids = model(features)[0].argmax(dim=-1).cpu().tolist()
    transcript = alphabet.decode(token_ids)
    return {"text": transcript, "recognized": bool(transcript.strip()),
            "architecture": checkpoint["architecture"],
            "validation_cer": checkpoint.get("validation_cer"),
            "trained_checkpoint": True}



def evaluate_rows(rows, checkpoint_path: Path, device: str = "cpu"):
    checkpoint = torch.load(checkpoint_path, map_location=device, weights_only=True)
    if checkpoint.get("architecture") != "BLACKBOX-AcousticCTC-v1":
        raise ValueError("unsupported ASR checkpoint architecture")
    alphabet = Alphabet(checkpoint["vocab"])
    model = AcousticCTC(len(alphabet.symbols)).to(device)
    model.load_state_dict(checkpoint["state_dict"])
    model.eval()
    char_edits = char_total = word_edits = word_total = 0
    with torch.no_grad():
        for audio_path, reference in rows:
            features = acoustic_features(read_audio(audio_path)).unsqueeze(0).to(device)
            prediction = alphabet.decode(model(features)[0].argmax(dim=-1).cpu().tolist())
            reference = normalize_text(reference)
            prediction = normalize_text(prediction)
            char_edits += edit_distance(prediction, reference)
            char_total += len(reference)
            ref_words = reference.split()
            pred_words = prediction.split()
            word_edits += _word_edit_distance(pred_words, ref_words)
            word_total += len(ref_words)
    return {
        "samples": len(rows),
        "character_error_rate": char_edits / max(1, char_total),
        "word_error_rate": word_edits / max(1, word_total),
        "characters": char_total,
        "words": word_total,
        "checkpoint": str(checkpoint_path)
    }


def _word_edit_distance(a: list[str], b: list[str]) -> int:
    previous = list(range(len(b) + 1))
    for i, left in enumerate(a, 1):
        current = [i]
        for j, right in enumerate(b, 1):
            current.append(min(current[-1] + 1, previous[j] + 1,
                               previous[j - 1] + (left != right)))
        previous = current
    return previous[-1]


def evaluate(args):
    rows = load_rows(args.test)
    result = evaluate_rows(rows, args.checkpoint, args.device)
    print(json.dumps(result, ensure_ascii=False))


def recognize(args):
    print(json.dumps(infer(args.audio, args.checkpoint, args.device), ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    fit = sub.add_parser("train")
    fit.add_argument("--train", type=Path, required=True)
    fit.add_argument("--validation", type=Path, required=True)
    fit.add_argument("--output", type=Path, required=True)
    fit.add_argument("--epochs", type=int, default=20)
    fit.add_argument("--batch-size", type=int, default=8)
    fit.add_argument("--lr", type=float, default=0.001)
    fit.add_argument("--seed", type=int, default=17)
    fit.add_argument("--device", default="cpu")
    fit.set_defaults(func=train)
    infer = sub.add_parser("recognize")
    infer.add_argument("--audio", type=Path, required=True)
    infer.add_argument("--checkpoint", type=Path, required=True)
    infer.add_argument("--device", default="cpu")
    infer.set_defaults(func=recognize)
    test = sub.add_parser("evaluate")
    test.add_argument("--test", type=Path, required=True)
    test.add_argument("--checkpoint", type=Path, required=True)
    test.add_argument("--device", default="cpu")
    test.set_defaults(func=evaluate)
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
