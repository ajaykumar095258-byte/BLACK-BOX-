# BLACKBOX Image Learning

BLACKBOX's image engine is a project-authored learning experiment. It does not load pretrained weights or call a hosted image-generation model. Training starts from random initialization.

## Real-photo dataset acquisition

The repository now includes a downloader for the official MS COCO 2017 validation archive. It is a dataset of real-world photographs, not an illustration or synthetic drawing set. The downloader reads the per-image license metadata and admits only CC0, CC-BY and CC-BY-SA entries; it rejects NonCommercial and NoDerivatives licenses. Every retained image is listed in \`data/images/dataset-manifest.json\` with its COCO image ID, source, dimensions and license URL.

COCO's own terms state that the annotations are CC BY 4.0, but the photographs remain owned by their original copyright holders and use is governed by the individual Flickr terms. BLACKBOX therefore filters using each image's license record instead of assuming every image is freely reusable. Review the manifest and the dataset terms before redistributing trained weights or outputs.

Official sources:
- Dataset download page: https://cocodataset.org/#download
- Terms of use: https://cocodataset.org/dataset/termsofuse.htm
- Dataset paper: Lin et al., Microsoft COCO: Common Objects in Context (ECCV 2014).

Download and prepare the eligible photos (the official validation archive is about 1 GB, plus annotations):

\`\`\`bash
python image-model/prepare_coco.py
\`\`\`

For a smaller local trial, set an eligible-image limit:

\`\`\`bash
python image-model/prepare_coco.py --limit 500
\`\`\`

The source archives are cached under \`data/coco-cache\`; prepared photographs are stored under \`data/images\`. These large data files are not committed to Git.

## Train

\`\`\`bash
python -m pip install -r image-model/requirements.txt
python image-model/train.py --data data/images --epochs 30 --batch-size 8 --image-size 32
\`\`\`

Checkpoint: \`data/models/blackbox-rpf.pt\`.

## Generate

\`\`\`bash
python image-model/generate.py --prompt "person" --output data/generated/result.png --seed 11
\`\`\`

The current RPF v2 generator selects a trained folder/class and a learned training-sample memory code. It is **not** open-ended text-to-image and its current 32-pixel output is **not photorealistic**. A real dataset download and training run are necessary, but they do not by themselves prove high image quality or generalization.

## Tests

\`\`\`bash
python image-model/test_prepare_coco.py
python image-model/smoke_test.py
\`\`\`

The license-filter test checks allowed and rejected license classes. The smoke test uses temporary generated fixtures only to verify the training pipeline; it is not evidence of real-photo training or visual quality.
