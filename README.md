# BLACKBOX

A local-first knowledge, reasoning and project-authored image-learning runtime.

## Implemented foundation (v0.6.0)

- Knowledge storage, provenance, duplicate detection and relationships
- Atomic persistence for knowledge and chat sessions
- Rule/retrieval chat, bounded conversation history and context recall
- Conflict checks, evidence-backed retrieval and explainable arithmetic
- **BLACKBOX Relational Pixel Field (RPF) v2**: a project-authored trainable spatial-field image generator
- Local dataset ingestion, training, checkpoint saving and PNG inference
- HTTP image-generation endpoint and generated PNG serving
- Automated Node and Python CPU smoke tests

## No external AI model or API

The image path does not download pretrained weights or call an external AI API. Its trainable field, local-relation refinement and RGB mapping are implemented in this repository. PyTorch supplies tensor operations and automatic differentiation; it is not supplying a pretrained model.

RPF is a project-authored experimental design, not a claim of globally unprecedented research. Similarity to prior academic work has not been ruled out by a literature or patent review.

## Requirements

Node.js 20+, Python 3.11+, PyTorch and Pillow.

```bash
npm test
npm start
```

Open http://127.0.0.1:3000.

## Train using your own licensed images

Put images in class-named folders:

```text
data/images/
  landscape/
    image-001.jpg
    image-002.png
  anime/
    image-001.png
```

Install the local training dependencies:

```bash
python -m pip install -r image-model/requirements.txt
```

Train:

```bash
npm run image:train -- --data data/images --epochs 30 --batch-size 8 --image-size 32
```

Checkpoint: `data/models/blackbox-rpf.pt`.

## Generate

```bash
npm run image:generate -- --prompt "landscape at sunset" --output data/generated/result.png
```

Or call the local server after training:

```bash
curl -X POST http://127.0.0.1:3000/media/generate -H "content-type: application/json" -d '{"prompt":"landscape at sunset"}'
```

The response includes an `imageUrl` under `/generated/`.

## Test

```bash
npm test
npm run check
npm run image:test
```

## Chat session controls\n\nThe local chat runtime supports persistent sessions plus message copy, edit-and-regenerate, delete, latest-answer regeneration and new-session deletion. HTTP routes: `PATCH /chat/:sessionId/:index`, `DELETE /chat/:sessionId/:index`, `POST /chat/:sessionId/regenerate`, and `DELETE /chat/:sessionId`.\n\n## Real-photo training workflow\n\nGitHub Actions workflow `BLACKBOX Real Photo Training` downloads the official COCO 2017 validation archive, applies the image-level license filter, trains RPF v2 from random initialization and uploads a checkpoint, manifest and sample as a short-lived artifact. This is a first pipeline-validation run, not evidence of photorealistic quality.\n\n## Honest status

RPF currently learns a small class-conditioned spatial field and generates 32x32 RGB images by default. Prompt handling currently selects a trained class folder and a learned sample-memory code; it does not understand arbitrary descriptions or open-ended text instructions. The small model and simple training objective are not capable of photorealistic results. The automated smoke test verifies that training runs and a valid PNG is written; it does not prove image quality. Higher resolution, diverse data, robust text conditioning, quality evaluation and performance work remain necessary. Video generation is not implemented. The chat runtime is not a trained general-purpose language model.


### Saved chat lifecycle

The web UI can now delete a selected saved conversation. The session list refreshes after sending, editing, deleting or regenerating messages. Chat persistence is covered by a restart test that verifies history is restored and deleted sessions stay deleted after the next load.


## Knowledge backup and restore

- Export the full knowledge snapshot from `GET /knowledge/export` or the web UI.
- Restore a JSON snapshot with `POST /knowledge/import` using `{"snapshot":{...},"mode":"merge"}` or `"replace"`.
- Merge preserves existing records and deduplicates matching facts while remapping relationship IDs.
- Replace validates the complete backup before changing the active store, then saves it atomically.
- The web UI supports downloading a backup and selecting a JSON file to restore. Replace mode requires confirmation.
- Backups include record provenance, confidence, timestamps and knowledge relationships.


## Ranked knowledge search

- Knowledge search ranks matches using subject, predicate and object relevance, with multi-term coverage and confidence as tie-breakers.
- Results are deterministic and support pagination through `GET /knowledge?q=...&limit=50&offset=0`.
- Reasoning retrieval includes explicitly linked records after direct query matches. This is transparent keyword ranking, not semantic embedding search.

- Filter results by `source`, `minConfidence`, `subject`, `predicate` and `object`.
- Choose deterministic ordering with `sortBy=relevance|confidence|newest|oldest`.
- Use `related=true` to include explicitly linked records; source and confidence constraints also apply to related results.
- Example: `GET /knowledge?q=planet&source=science&minConfidence=0.8&sortBy=confidence&limit=25`.
- The `/reason` and `/reason/explain` endpoints accept an optional `filters` object for evidence-constrained retrieval.


## Knowledge record management

- Edit an existing record with `PATCH /knowledge/:id`; supported fields are `subject`, `predicate`, `object`, `source` and `confidence`.
- Updates preserve the record ID and creation timestamp, refresh the duplicate-detection fingerprint, and reject collisions with another record.
- Delete a record with `DELETE /knowledge/:id`; all relationships connected to that record are removed in the same operation.
- Both operations persist changes immediately. The Knowledge Manager panel in the web UI provides search, edit and delete controls.
- Management tests cover duplicate safety, fingerprint updates, relationship preservation and relationship cleanup.


## Bulk knowledge ingestion

- Send up to 500 knowledge records in one request to `POST /knowledge/bulk`.
- Optional `links` connect records by their zero-based positions in the submitted `records` array. Each link has `from`, `to` and `relation`.
- Records are validated and all link indexes checked before any records are added. Duplicate facts are deduplicated through the existing store fingerprint and their provenance is combined.
- The response reports accepted, newly created and duplicate records, created relationships and verification results.
- The web UI includes a JSON bulk-import panel. Example:

```json
{
  "records": [
    {"subject":"Earth","predicate":"is","object":"a planet","source":"manual"},
    {"subject":"Mars","predicate":"is","object":"a planet","source":"manual"}
  ],
  "links": [{"from":0,"to":1,"relation":"same solar system"}]
}
```


## Knowledge conflict review

- `GET /knowledge/conflicts` groups records sharing a subject and predicate but containing different objects.
- Evidence is displayed with confidence, independent source count, recency and a transparent heuristic score. The score is a review aid, not proof of truth.
- `POST /knowledge/conflicts/resolve` records a human-selected fact under the `human-conflict-resolution` provenance source. Competing records are preserved; no alternative is silently deleted.
- The web UI provides a conflict scan and explicit per-record resolution action.


## Knowledge audit history

BLACKBOX stores an append-only audit log separately from the knowledge snapshot at `data/knowledge-audit.json` (override with `BLACKBOX_AUDIT_DATA`). Knowledge create/update/delete, learning and bulk imports, backup imports, and conflict resolutions record timestamped events with affected record IDs and concise operation summaries. Existing knowledge backups remain version 1 and need no migration. Read recent events with `GET /knowledge/audit`; filter by `recordId` or `action`, and read one record's events with `GET /knowledge/:id/history`. Audit events are validated when loaded and are not editable through the HTTP API.


## Knowledge evidence sources

Knowledge records can carry structured evidence entries with a source name, evidence type, optional HTTP(S) reference URL, a 0–1 reliability estimate, and notes. Add an entry with `POST /knowledge/:id/evidence`, read entries with `GET /knowledge/:id/evidence`, or include an `evidence` array when creating a record with `POST /knowledge`. Evidence is stored in the existing knowledge snapshot, so normal backup/export and import preserve it; old version-1 snapshots without evidence remain supported. Verification responses expose `evidenceCount`, average `evidenceReliability`, and the evidence entries. URLs are recorded only; BLACKBOX does not automatically fetch or trust external pages. Reliability values are recorded estimates, not independently verified truth scores.


## Knowledge source reputation

- `GET /knowledge/sources` lists every recorded source with an explainable reputation estimate.
- `GET /knowledge/sources/:source/reputation` returns one source's observation history.
- Estimates use a smoothed average of the confidence values already recorded on knowledge records and evidence entries. The default prior is 0.5 with weight 2.
- Each observation identifies its record, type, timestamp and declared confidence. Evidence and record-source observations are counted separately; recordCount reports distinct facts.
- These are declared-confidence estimates, not independently verified source-quality scores. BLACKBOX does not fetch source URLs or claim that repeated use proves reliability. New evidence changes the derived estimate automatically; no separate reputation database or backup migration is required.


## Knowledge quality scoring

- `GET /knowledge/quality` returns an overall summary and every record's quality estimate.
- `GET /knowledge/:id/quality` returns the estimate for one record.
- The explainable score combines record completeness, declared confidence, evidence coverage, evidence reliability, source diversity, and a conflict penalty.
- Grades are `high`, `medium`, or `low`. The summary includes average score and grade/conflict counts.
- Scores are heuristic review aids, not truth probabilities. Declared confidence and evidence reliability are not independently verified. Conflicting facts remain stored and are flagged rather than silently removed.


## Deployment foundation (Phase 7)

- Windows and Linux setup, run and troubleshooting steps: see [DEPLOYMENT.md](DEPLOYMENT.md).
- Run `npm run platform:check` to validate Node.js 20+, Python 3.11+ and required runtime files.
- Run `npm run package:portable` to create `dist/blackbox-portable/`.
- GitHub Actions tests and packages the portable source on Windows and Linux and uploads 30-day build artifacts.
- Android groundwork targets Termux-compatible Node/Python runtime checks. A native Android APK, Android UI and background-service integration are not yet implemented.
- Version tags `v*` trigger a GitHub Release containing the Windows/Linux portable source artifacts.
