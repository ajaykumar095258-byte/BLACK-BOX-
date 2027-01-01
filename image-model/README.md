# BLACKBOX Relational Pixel Field (RPF) v2

RPF is the project-authored experimental image-learning mechanism in this repository. It is not a pretrained model and does not download or call an external AI service. It learns class-specific spatial fields, per-training-image memory codes, a local relation update rule, and an RGB output mapping from the user's local dataset.

## Dataset

Place your own licensed images in class-named folders:

```text
data/images/
  landscape/
    001.jpg
    002.png
  anime/
    001.png
```

Each folder is a class. The current prompt parser selects a class when the prompt contains that folder name. It does not understand arbitrary natural-language instructions.

## Train

```bash
python -m pip install -r image-model/requirements.txt
python image-model/train.py --data data/images --epochs 30 --batch-size 8 --image-size 32
```

Checkpoint: `data/models/blackbox-rpf.pt`. CPU is supported.

## Generate

```bash
python image-model/generate.py --prompt "landscape at sunset" --output data/generated/result.png --seed 11
```

Different seeds can select different learned training-image memory codes in the selected class. This is a learned class/sample-conditioned synthesis experiment, not unrestricted text-to-image generation.

## Verification

```bash
python image-model/smoke_test.py
```

The automated test trains from random initialization on a temporary dataset, verifies an actual PNG, checks that the output is non-constant, and checks repeatability for a fixed seed. This verifies the pipeline, not aesthetic quality or generalization.

RPF is authored for BLACKBOX, but no claim is made that every idea is globally unprecedented; similarity to prior research requires independent literature and patent review. The current small field and training setup are not photorealistic.
