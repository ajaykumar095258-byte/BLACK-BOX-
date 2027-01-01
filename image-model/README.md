# BLACKBOX TinyGen image model

TinyGen is BLACKBOX-owned starter neural-generation code: a class-conditioned
variational autoencoder (VAE) implemented for this repository. It starts from
random weights and trains only on images placed in the local dataset. It does
not call a hosted image API or load pretrained weights.

## Dataset

Put your own licensed images into class folders:

```text
data/images/
  landscape/
    001.jpg
    002.png
  anime/
    001.png
```

Folder names are the current prompt labels. Use a meaningful collection of
images per class; four tiny test images only verify the pipeline, not image
quality. Keep private or unlicensed images out of the dataset.

## Train

Install the dependencies and train locally:

```bash
python -m pip install -r image-model/requirements.txt
python image-model/train.py --data data/images --epochs 20 --batch-size 8
```

The checkpoint is written to `data/models/tinygen.pt`. CPU training is
supported; a GPU is optional. More diverse, well-curated training images and
more training time are needed for useful results.

## Generate

```bash
python image-model/generate.py --prompt "landscape at sunset" --output data/generated/result.png
```

The prompt must contain a trained folder label. The current starter model
generates 32x32 RGB images by default and is an experimental baseline, not a
photorealistic or general text-to-image system. It is a real trainable neural
model and emits a real PNG, but visual quality and language understanding are
limited. Future work must improve architecture, dataset scale, resolution,
conditioning and evaluation.
