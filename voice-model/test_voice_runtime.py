import json
import math
import tempfile
import unittest
import wave
from pathlib import Path

from voice_runtime import enroll, features, read_pcm, recognize, synthesize


def write_tone(path, frequency=220, seconds=0.8):
    rate = 16000
    count = int(rate * seconds)
    samples = [int(12000 * math.sin(2 * math.pi * frequency * i / rate)) for i in range(count)]
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        import struct
        wav.writeframes(struct.pack("<" + "h" * count, *samples))


class VoiceRuntimeTests(unittest.TestCase):
    def test_feature_extraction_produces_finite_frame_vectors(self):
        with tempfile.TemporaryDirectory() as folder:
            audio = Path(folder) / "sample.wav"
            write_tone(audio)
            vectors = features(read_pcm(str(audio)))
            self.assertGreater(len(vectors), 10)
            self.assertEqual(len(vectors[0]), 14)
            self.assertTrue(all(math.isfinite(value) for row in vectors for value in row))

    def test_enrollment_and_local_recognition_round_trip(self):
        with tempfile.TemporaryDirectory() as folder:
            audio = Path(folder) / "sample.wav"
            store = Path(folder) / "templates.json"
            write_tone(audio)
            result = enroll(str(audio), "hello blackbox", str(store))
            self.assertTrue(result["enrolled"])
            recognized = recognize(str(audio), str(store), 0.045)
            self.assertTrue(recognized["matched"])
            self.assertEqual(recognized["text"], "hello blackbox")

    def test_empty_template_store_reports_unknown(self):
        with tempfile.TemporaryDirectory() as folder:
            audio = Path(folder) / "sample.wav"
            store = Path(folder) / "templates.json"
            write_tone(audio)
            result = recognize(str(audio), str(store), 0.045)
            self.assertFalse(result["matched"])
            self.assertEqual(result["text"], "")

    def test_synthesis_writes_valid_local_wav(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "speech.wav"
            result = synthesize("Hello BLACKBOX", str(output))
            self.assertTrue(result["generated"])
            with wave.open(str(output), "rb") as wav:
                self.assertEqual(wav.getframerate(), 16000)
                self.assertEqual(wav.getnchannels(), 1)
                self.assertGreater(wav.getnframes(), 1000)

    def test_rejects_wrong_audio_format(self):
        with tempfile.TemporaryDirectory() as folder:
            audio = Path(folder) / "wrong.wav"
            with wave.open(str(audio), "wb") as wav:
                wav.setnchannels(1)
                wav.setsampwidth(2)
                wav.setframerate(8000)
                wav.writeframes(b"\0\0" * 8000)
            with self.assertRaisesRegex(ValueError, "16000 Hz"):
                read_pcm(str(audio))


if __name__ == "__main__":
    unittest.main()
