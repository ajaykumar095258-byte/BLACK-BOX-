# BLACKBOX voice data pipeline

The source catalogue is in `dataset_sources.json`. It starts with four documented speech sources; it is not a claim that 100 sources have already been audited.

## Data classes

- Text/knowledge sources (for example, encyclopedias and dictionaries) can help build language vocabulary, normalization rules, pronunciation lexicons and conversational content.
- Speech training requires audio paired with accurate transcripts. Text-only pages cannot train acoustic recognition or natural speech generation.
- Every downloaded dataset must be checked at the exact release/locale level. The registry is a shortlist, not a substitute for the dataset's own terms.
- Speaker permission, attribution obligations and evaluation-set separation are mandatory.

## Prepare locally collected/licensed audio

Create a CSV with these columns:

`audio_path,text,source_id,license,consent,speaker_id`

Normalize recordings to mono, 16-bit PCM WAV at 16 kHz and 0.5–30 seconds. Use a source ID and license exactly as listed in `dataset_sources.json`. Set consent to `yes` only when the dataset terms and speaker permissions allow this use.

Run:

```bash
python voice-model/prepare_voice_data.py --manifest /path/to/manifest.csv --output voice-model/data/prepared
python voice-model/test_prepare_voice_data.py
```

The preparer rejects unknown sources, unapproved/mismatched licenses, missing speaker permission, malformed audio and duplicate recordings. It splits by speaker (not by clip) to prevent the same speaker leaking across train/validation/test.

This prepares an auditable dataset; it does not claim that ASR or TTS has been trained. Actual model training, held-out evaluation and real microphone tests remain required before any voice phase can be marked complete.
