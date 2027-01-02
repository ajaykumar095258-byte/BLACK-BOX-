#!/usr/bin/env python3
"""BLACKBOX local voice primitives.

The recognizer is an original, train-from-user-samples command recognizer. It does
not use pretrained weights or network services. It recognizes enrolled phrases;
it is not an unrestricted speech-to-text model.
"""
from __future__ import annotations

import argparse
import array
import json
import math
import os
import struct
import wave
from pathlib import Path

SAMPLE_RATE = 16000
FRAME = 400
HOP = 160
MAX_SECONDS = 12
MAX_TEMPLATES = 300


def read_pcm(path: str) -> list[int]:
    with wave.open(path, "rb") as wav:
        if wav.getnchannels() != 1 or wav.getsampwidth() != 2 or wav.getframerate() != SAMPLE_RATE:
            raise ValueError("audio must be mono, 16-bit PCM WAV at 16000 Hz")
        if wav.getnframes() > SAMPLE_RATE * MAX_SECONDS:
            raise ValueError("audio exceeds 12 seconds")
        raw = wav.readframes(wav.getnframes())
    values = array.array("h")
    values.frombytes(raw)
    if os.sys.byteorder != "little":
        values.byteswap()
    if len(values) < FRAME:
        raise ValueError("audio is too short")
    peak = max(1, max(abs(x) for x in values))
    return [int(x * 28000 / peak) for x in values]


def features(samples: list[int]) -> list[list[float]]:
    rows = []
    for start in range(0, max(1, len(samples) - FRAME + 1), HOP):
        frame = samples[start:start + FRAME]
        if len(frame) < FRAME:
            break
        energy = math.sqrt(sum(x * x for x in frame) / FRAME) / 28000
        crossings = sum((frame[i] >= 0) != (frame[i - 1] >= 0) for i in range(1, FRAME)) / FRAME
        mean = sum(frame) / FRAME
        centered = [x - mean for x in frame]
        norm = math.sqrt(sum(x * x for x in centered)) or 1.0
        corr = []
        for lag in range(1, 13):
            value = sum(centered[i] * centered[i - lag] for i in range(lag, FRAME)) / (norm * norm)
            corr.append(max(-1.0, min(1.0, value)))
        rows.append([energy, crossings, *corr])
    if not rows:
        raise ValueError("audio contains no usable frames")
    return rows


def distance(a: list[float], b: list[float]) -> float:
    return sum((x - y) ** 2 for x, y in zip(a, b)) / max(1, len(a))


def dtw(left: list[list[float]], right: list[list[float]]) -> float:
    n, m = len(left), len(right)
    if not n or not m or n > 1200 or m > 1200:
        return 1e9
    previous = [float("inf")] * (m + 1)
    previous[0] = 0.0
    for i in range(1, n + 1):
        current = [float("inf")] * (m + 1)
        lo, hi = max(1, i - 40), min(m, i + 40)
        for j in range(lo, hi + 1):
            current[j] = distance(left[i - 1], right[j - 1]) + min(
                previous[j], current[j - 1], previous[j - 1]
            )
        previous = current
    return previous[m] / (n + m)


def load_templates(path: Path) -> dict:
    if not path.exists():
        return {"version": 1, "templates": []}
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("version") != 1 or not isinstance(data.get("templates"), list):
        raise ValueError("invalid voice template store")
    return data


def enroll(audio_path: str, label: str, store_path: str) -> dict:
    label = " ".join(label.split())
    if not label or len(label) > 240:
        raise ValueError("label must contain 1 to 240 characters")
    path = Path(store_path)
    data = load_templates(path)
    if len(data["templates"]) >= MAX_TEMPLATES:
        raise ValueError("voice template store is full")
    vector = features(read_pcm(audio_path))
    data["templates"].append({"label": label, "features": vector})
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    temporary.replace(path)
    return {"enrolled": True, "label": label, "templates": len(data["templates"])}


def recognize(audio_path: str, store_path: str, threshold: float) -> dict:
    data = load_templates(Path(store_path))
    if not data["templates"]:
        return {"matched": False, "text": "", "reason": "no enrolled voice phrases"}
    vector = features(read_pcm(audio_path))
    ranked = sorted(
        ((dtw(vector, item["features"]), item["label"]) for item in data["templates"]),
        key=lambda item: item[0],
    )
    score, label = ranked[0]
    matched = score <= threshold
    confidence = max(0.0, min(1.0, 1.0 - score / max(threshold, 1e-9)))
    return {
        "matched": matched,
        "text": label if matched else "",
        "confidence": round(confidence, 4),
        "distance": round(score, 6),
        "reason": "matched enrolled phrase" if matched else "no enrolled phrase matched",
    }


# A compact deterministic formant-style synthesizer. It is an early local voice
# output engine, not a claim of natural or multilingual speech quality.
VOWELS = {
    "a": (730, 1090, 2440), "e": (530, 1840, 2480),
    "i": (270, 2290, 3010), "o": (570, 840, 2410),
    "u": (300, 870, 2240), "ə": (500, 1500, 2500),
}


def synthesize(text: str, output: str, seconds_per_char: float = 0.055) -> dict:
    text = " ".join(text.split())
    if not text or len(text) > 1000:
        raise ValueError("speech text must contain 1 to 1000 characters")
    rate = SAMPLE_RATE
    pcm = []
    phase = 0.0
    for char in text.lower():
        if char.isspace():
            pcm.extend([0] * int(rate * 0.075))
            continue
        duration = seconds_per_char * (1.7 if char in ".,!?;:" else 1.0)
        count = max(500, int(rate * duration))
        vowel = VOWELS.get(char, VOWELS["ə"])
        voiced = char.isalpha()
        for index in range(count):
            t = index / rate
            envelope = min(1.0, index / 180, (count - index) / 220)
            if voiced:
                fundamental = 125 + (ord(char) % 28)
                value = 0.0
                for harmonic in range(1, 18):
                    frequency = fundamental * harmonic
                    formant_weight = sum(
                        math.exp(-((frequency - formant) / 190) ** 2)
                        for formant in vowel
                    )
                    value += math.sin(2 * math.pi * frequency * t + phase) * formant_weight / harmonic
                sample = value * 2100 * envelope
            else:
                sample = 0.0
            pcm.append(max(-32767, min(32767, int(sample))))
        phase += 0.13
    path = Path(output)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(struct.pack("<" + "h" * len(pcm), *pcm))
    return {"generated": True, "sampleRate": rate, "samples": len(pcm), "durationSeconds": round(len(pcm) / rate, 3), "quality": "experimental-formant"}


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    add = sub.add_parser("enroll")
    add.add_argument("--audio", required=True)
    add.add_argument("--label", required=True)
    add.add_argument("--store", required=True)
    rec = sub.add_parser("recognize")
    rec.add_argument("--audio", required=True)
    rec.add_argument("--store", required=True)
    rec.add_argument("--threshold", type=float, default=0.045)
    speak = sub.add_parser("synthesize")
    speak.add_argument("--text", required=True)
    speak.add_argument("--output", required=True)
    args = parser.parse_args()
    if args.command == "enroll":
        result = enroll(args.audio, args.label, args.store)
    elif args.command == "recognize":
        result = recognize(args.audio, args.store, args.threshold)
    else:
        result = synthesize(args.text, args.output)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
