#!/usr/bin/env python3
"""Prepare a reproducible, license-audited BLACKBOX voice dataset manifest.

Input CSV columns:
audio_path,text,source_id,license,consent,speaker_id

Audio must already be normalized to mono, 16-bit PCM WAV at 16 kHz.
The tool never downloads, scrapes, or transcribes third-party content.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import wave
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REGISTRY_PATH = ROOT / "dataset_sources.json"
MIN_SECONDS = 0.5
MAX_SECONDS = 30.0


def load_registry(path: Path = REGISTRY_PATH) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("version") != 1 or not isinstance(data.get("sources"), list):
        raise ValueError("invalid voice dataset source registry")
    return data


def audio_info(path: Path) -> tuple[int, str]:
    if not path.is_file() or path.suffix.lower() != ".wav":
        raise ValueError(f"audio file is missing or not WAV: {path}")
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    with wave.open(str(path), "rb") as wav:
        if wav.getnchannels() != 1 or wav.getsampwidth() != 2 or wav.getframerate() != 16000:
            raise ValueError(f"audio must be mono 16-bit PCM WAV at 16000 Hz: {path}")
        frames = wav.getnframes()
        seconds = frames / wav.getframerate()
        if seconds < MIN_SECONDS or seconds > MAX_SECONDS:
            raise ValueError(f"audio duration must be {MIN_SECONDS}-{MAX_SECONDS}s: {path}")
    return frames, digest.hexdigest()


def speaker_split(speaker_id: str) -> str:
    bucket = int(hashlib.sha256(speaker_id.encode("utf-8")).hexdigest()[:8], 16) % 100
    if bucket < 80:
        return "train"
    if bucket < 90:
        return "validation"
    return "test"


def prepare(input_csv: Path, output_dir: Path, registry_path: Path = REGISTRY_PATH) -> dict:
    registry = load_registry(registry_path)
    sources = {item["id"]: item for item in registry["sources"]}
    allowed = set(registry["policy"]["allowedLicenses"])
    required = {"audio_path", "text", "source_id", "license", "consent", "speaker_id"}
    rows = []
    seen_audio = set()
    seen_pairs = set()
    counts = Counter()
    source_counts = Counter()
    with input_csv.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        missing = required - set(reader.fieldnames or [])
        if missing:
            raise ValueError("manifest missing columns: " + ", ".join(sorted(missing)))
        for line, row in enumerate(reader, start=2):
            source_id = row["source_id"].strip()
            license_id = row["license"].strip()
            source = sources.get(source_id)
            if not source:
                raise ValueError(f"line {line}: source_id is not in the verified registry")
            if license_id not in allowed or license_id != source["license"]:
                raise ValueError(f"line {line}: license is not approved or does not match registry")
            if row["consent"].strip().lower() not in {"yes", "true", "1", "granted"}:
                raise ValueError(f"line {line}: explicit speaker permission is required")
            speaker = row["speaker_id"].strip()
            text = " ".join(row["text"].split())
            if not speaker or not text or len(text) > 2000:
                raise ValueError(f"line {line}: speaker_id and text are required; text max is 2000 chars")
            audio_path = Path(row["audio_path"].strip())
            if not audio_path.is_absolute():
                audio_path = (input_csv.parent / audio_path).resolve()
            frames, digest = audio_info(audio_path)
            if digest in seen_audio:
                raise ValueError(f"line {line}: duplicate audio recording")
            pair = (speaker, text.casefold())
            if pair in seen_pairs:
                raise ValueError(f"line {line}: duplicate speaker/text pair")
            seen_audio.add(digest)
            seen_pairs.add(pair)
            split = speaker_split(speaker)
            rows.append({
                "audio_path": str(audio_path),
                "text": text,
                "source_id": source_id,
                "license": license_id,
                "speaker_id": speaker,
                "split": split,
                "samples": frames
            })
            counts[split] += 1
            source_counts[source_id] += 1
    if not rows:
        raise ValueError("manifest contains no eligible voice samples")
    output_dir.mkdir(parents=True, exist_ok=True)
    for split in ("train", "validation", "test"):
        target = output_dir / f"{split}.jsonl"
        with target.open("w", encoding="utf-8") as stream:
            for row in rows:
                if row["split"] == split:
                    stream.write(json.dumps(row, ensure_ascii=False) + "\n")
    report = {
        "version": 1,
        "samples": len(rows),
        "splits": dict(counts),
        "sources": dict(source_counts),
        "licenses": sorted({row["license"] for row in rows}),
        "speaker_split_policy": "stable SHA-256 split by speaker_id; no speaker crosses splits",
        "audio": {"sample_rate": 16000, "channels": 1, "sample_width_bits": 16},
        "training_started": False,
        "note": "Prepared data only. Model training and quality evaluation are separate gated steps."
    }
    (output_dir / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(prepare(args.manifest, args.output), indent=2))


if __name__ == "__main__":
    main()
