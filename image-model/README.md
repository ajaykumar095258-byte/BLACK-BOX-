# BLACKBOX Relational Pixel Field (RPF)

RPF is the project-authored experimental image-generation mechanism in this repository. It is not a VAE, GAN, diffusion model, or imported pretrained model. It learns a class-specific spatial seed field, refines that field through learned local relations, then maps the result to RGB pixels.

## Data

Place your own licensed images in class-named folders:

```text
data/images/
  landscape/
    001.jpg
    002.png
  anime/
    001.png
```

The current prompt parser selects a class by matching its folder name. It is not open-ended language understanding.

## Train

```bash
python -m pip install -r image-model/requirements.txt
python image-model/train.py --data data/images --epochs 30 --batch-size 8 --image-size 32
```

Checkpoint: `data/models/blackbox-rpf.pt`. CPU is supported.

## Generate

```bash
python image-model/generate.py --prompt "landscape at sunset" --output data/generated/result.png
```

## Verification

```bash
python image-model/smoke_test.py
```

The smoke test creates a tiny temporary dataset, trains from random initialization, and verifies a valid PNG. It does not evaluate aesthetic quality. RPF is authored for BLACKBOX, but no claim is made that every idea is globally unprecedented; that requires independent literature and patent review. The current small spatial field is experimental and does not produce photorealistic images.
