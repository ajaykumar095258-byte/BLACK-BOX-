import csv
import json
import tempfile
import unittest
import wave
from pathlib import Path

from prepare_voice_data import prepare


def make_wav(path: Path, seconds: float = 1.0):
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(16000)
        wav.writeframes(b"\x01\x00" * int(16000 * seconds))


class VoiceDataPreparationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.audio = self.root / "sample.wav"
        make_wav(self.audio)
        self.registry = self.root / "sources.json"
        self.registry.write_text(json.dumps({
            "version": 1,
            "policy": {"allowedLicenses": ["CC0-1.0"]},
            "sources": [{"id": "test-source", "license": "CC0-1.0"}]
        }), encoding="utf-8")
        self.manifest = self.root / "manifest.csv"

    def tearDown(self):
        self.temp.cleanup()

    def write_manifest(self, **overrides):
        row = {
            "audio_path": str(self.audio), "text": "Hello BLACKBOX",
            "source_id": "test-source", "license": "CC0-1.0",
            "consent": "yes", "speaker_id": "speaker-001"
        }
        row.update(overrides)
        with self.manifest.open("w", newline="", encoding="utf-8") as stream:
            writer = csv.DictWriter(stream, fieldnames=list(row))
            writer.writeheader()
            writer.writerow(row)

    def test_prepares_manifest_and_report(self):
        self.write_manifest()
        output = self.root / "prepared"
        report = prepare(self.manifest, output, self.registry)
        self.assertEqual(report["samples"], 1)
        self.assertEqual(sum(report["splits"].values()), 1)
        self.assertTrue((output / "report.json").exists())
        self.assertTrue(any((output / f"{split}.jsonl").read_text().strip()
                            for split in ("train", "validation", "test")))

    def test_rejects_missing_speaker_permission(self):
        self.write_manifest(consent="no")
        with self.assertRaisesRegex(ValueError, "permission"):
            prepare(self.manifest, self.root / "out", self.registry)

    def test_rejects_unknown_source_or_unapproved_license(self):
        self.write_manifest(source_id="random-site")
        with self.assertRaisesRegex(ValueError, "registry"):
            prepare(self.manifest, self.root / "out", self.registry)

    def test_rejects_wrong_license(self):
        self.write_manifest(license="ALL-RIGHTS-RESERVED")
        with self.assertRaisesRegex(ValueError, "license"):
            prepare(self.manifest, self.root / "out", self.registry)

    def test_rejects_invalid_audio_format(self):
        bad = self.root / "bad.wav"
        with wave.open(str(bad), "wb") as wav:
            wav.setnchannels(2)
            wav.setsampwidth(2)
            wav.setframerate(16000)
            wav.writeframes(b"\x00\x00\x00\x00" * 16000)
        self.write_manifest(audio_path=str(bad))
        with self.assertRaisesRegex(ValueError, "mono"):
            prepare(self.manifest, self.root / "out", self.registry)


if __name__ == "__main__":
    unittest.main()
