# BLACKBOX Voice Runtime

This directory contains the first offline, project-authored voice primitives.

## Current implementation

- 16 kHz mono PCM WAV validation.
- Frame-level acoustic feature extraction (energy, zero-crossing rate and normalized autocorrelation).
- Dynamic-time-warping comparison against locally enrolled phrase templates.
- Atomic JSON template-store updates.
- Deterministic local formant-style WAV synthesis.
- No pretrained weights, network calls or external AI APIs.

## First-run workflow

The browser voice panel records a short sample. Enter the exact phrase, choose **Enroll my voice**, and say it. Repeat for the commands you want to use. Then choose **Speak to BLACKBOX** and say one of the enrolled phrases.

The command recognizer is deliberately explicit: it matches phrases the user enrolled. It is **not unrestricted speech-to-text**, does not yet transcribe arbitrary conversation, and does not claim broad Hindi/English recognition. The synthesizer is an experimental formant output, not natural human-quality speech. These limitations are exposed by `/voice/status` and must not be hidden in product status.

## API

- `GET /voice/status`
- `POST /voice/enroll` with `{ "phrase": "...", "audioBase64": "..." }`
- `POST /voice/recognize` with `{ "audioBase64": "..." }`
- `POST /voice/turn/audio` with `{ "audioBase64": "...", "sessionId": "optional" }`
- `POST /voice/turn` with `{ "transcript": "...", "sessionId": "optional" }`
- `POST /voice/speak` with `{ "text": "..." }`

Recordings must be mono, 16-bit PCM WAV at 16 kHz and no longer than 12 seconds. The browser UI converts microphone samples to this format before upload.

## Tests

Run:

```bash
npm run voice:test
npm run test:e2e
```

The tests validate signal processing, enrollment/recognition round-trip, WAV output, input validation and the voice-to-task-to-speech server path.