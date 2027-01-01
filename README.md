# BLACKBOX

An original, local-first knowledge and reasoning runtime. This repository is the source of truth for BLACKBOX development.

## Implemented foundation (v0.5.0)

- Numeric knowledge IDs, duplicate detection, provenance and relationships
- Atomic JSON persistence for knowledge and chat sessions
- Bounded conversation memory and context recall
- Knowledge conflict detection and source corroboration indicators
- Validated batch knowledge ingestion with source tracking
- Evidence-backed retrieval, explainable reasoning and arithmetic
- Original BLACKBOX TinyGen class-conditioned VAE image model
- Local image-folder training pipeline, checkpoint saving and PNG inference
- HTTP image-generation endpoint and generated PNG serving
- Automated Node.js and Python end-to-end image-pipeline tests

## Requirements and run

Node.js 20+, Python 3.11+, PyTorch and Pillow.

```bash
npm test
npm start
```

Open http://127.0.0.1:3000. Set `HOST=0.0.0.0` only when a remote development environment requires port forwarding.

## Train BLACKBOX image model

Install image dependencies:

```bash
python -m pip install -r image-model/requirements.txt
```

Place your own licensed training images into class folders:

```text
data/images/
  landscape/
    image-001.jpg
    image-002.png
  anime/
    image-001.png
```

Train:

```bash
npm run image:train -- --data data/images --epochs 20 --batch-size 8
```

The trained checkpoint is saved to `data/models/tinygen.pt`. CPU is supported; GPU is optional.

## Generate an image

```bash
npm run image:generate -- --prompt "landscape at sunset" --output data/generated/result.png
```

Or use the local HTTP endpoint after training:

```bash
curl -X POST http://127.0.0.1:3000/media/generate \
  -H "content-type: application/json" \
  -d '{"prompt":"landscape at sunset"}'
```

The response contains an `imageUrl` such as `/generated/<id>.png`.

## API

- `GET /health`
- `GET /knowledge?q=Earth`, `GET /knowledge/:id`
- `POST /knowledge`, `POST /learn`
- `GET /verify`, `GET /verify/:id`
- `POST /chat`, `GET /chat/:sessionId`
- `POST /reason`, `POST /reason/explain`, `POST /calculate`
- `GET /media/capabilities`
- `POST /media/generate` — generate a PNG from a trained TinyGen checkpoint
- `POST /media/jobs`, `GET /media/jobs/:id`

## Honest capability status

TinyGen is original trainable neural code that starts from random weights and learns from a local image dataset. It is a very small class-conditioned VAE baseline, currently 32x32 RGB. Prompt matching selects a trained folder label; it does not yet understand arbitrary natural-language descriptions. It is **not photorealistic** and the test dataset only verifies training and PNG inference, not visual quality. More data, model capacity, resolution, conditioning and evaluation are needed. Video generation is not implemented. The chat engine remains a rule-and-retrieval runtime, not a trained general-purpose language model.
