"""Acquire a real-photo training subset with per-image license filtering.

Downloads the official COCO 2017 validation archive and annotations directly
from the published static files (no model/API service). Only CC0, CC-BY and
CC-BY-SA images are admitted. Original images and attribution are retained.
"""
import argparse
import json
import re
import shutil
import urllib.request
import zipfile
from collections import Counter
from pathlib import Path

IMAGES_URL = "https://images.cocodataset.org/zips/val2017.zip"
ANNOTATIONS_URL = "https://images.cocodataset.org/annotations/annotations_trainval2017.zip"


def download(url: str, destination: Path):
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists() and zipfile.is_zipfile(destination):
        return
    temporary = destination.with_suffix(destination.suffix + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": "BLACKBOX-dataset-preparer/1.0"})
    with urllib.request.urlopen(request, timeout=60) as response, temporary.open("wb") as output:
        shutil.copyfileobj(response, output)
    if not zipfile.is_zipfile(temporary):
        temporary.unlink(missing_ok=True)
        raise ValueError(f"Downloaded file is not a valid ZIP: {url}")
    temporary.replace(destination)


def allowed_license(name: str, url: str) -> bool:
    text = (name + " " + url).casefold().replace("_", "-")
    if any(term in text for term in ("noncommercial", "non-commercial", "no derivatives", "no-derivatives", "nd 2", "nc 2")):
        return False
    return any(term in text for term in ("cc0", "public domain", "attribution 2.0", "attribution 4.0", "by-sa"))


def prepare(root: Path, output: Path, limit: int = 0):
    cache = root / "downloads"
    image_zip = cache / "val2017.zip"
    annotation_zip = cache / "annotations_trainval2017.zip"
    download(IMAGES_URL, image_zip)
    download(ANNOTATIONS_URL, annotation_zip)

    with zipfile.ZipFile(annotation_zip) as archive:
        member = "annotations/instances_val2017.json"
        if member not in archive.namelist():
            raise ValueError(f"Missing {member} in official annotation archive")
        annotations = json.loads(archive.read(member))

    licenses = {item["id"]: item for item in annotations.get("licenses", [])}
    categories = {item["id"]: item["name"] for item in annotations.get("categories", [])}
    permitted = {
        license_id: item for license_id, item in licenses.items()
        if allowed_license(item.get("name", ""), item.get("url", ""))
    }
    by_image = {}
    for annotation in annotations.get("annotations", []):
        if annotation.get("iscrowd", 0):
            continue
        bucket = by_image.setdefault(annotation["image_id"], Counter())
        bucket[annotation["category_id"]] += float(annotation.get("area", 0))

    candidates = []
    for image in annotations.get("images", []):
        license_info = permitted.get(image.get("license"))
        if not license_info:
            continue
        counts = by_image.get(image["id"], Counter())
        if not counts:
            continue
        category_id = counts.most_common(1)[0][0]
        candidates.append((image, license_info, categories.get(category_id, "uncategorized")))
    candidates.sort(key=lambda item: item[0]["file_name"])
    if limit:
        candidates = candidates[:limit]
    if not candidates:
        raise ValueError("No images passed the explicit CC0/CC-BY/CC-BY-SA license filter")

    manifest = {
        "dataset": "MS COCO 2017 validation images",
        "source": "https://cocodataset.org/",
        "terms": "https://cocodataset.org/dataset/termsofuse.htm",
        "selection": "Only per-image CC0, CC-BY or CC-BY-SA license records; NC and ND excluded.",
        "image_count": 0,
        "images": [],
    }
    output.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(image_zip) as archive:
        available = set(archive.namelist())
        for image, license_info, category in candidates:
            member = "val2017/" + image["file_name"]
            if member not in available:
                continue
            destination = output / re.sub(r"[^a-z0-9_-]+", "_", category.casefold()) / image["file_name"]
            destination.parent.mkdir(parents=True, exist_ok=True)
            if not destination.exists():
                with archive.open(member) as source, destination.open("wb") as target:
                    shutil.copyfileobj(source, target)
            manifest["images"].append({
                "file": str(destination.relative_to(output)),
                "coco_image_id": image["id"],
                "width": image["width"],
                "height": image["height"],
                "license": license_info.get("name", "unknown"),
                "license_url": license_info.get("url", ""),
                "source_url": f"https://cocodataset.org/#explore?id={image['id']}",
            })
    manifest["image_count"] = len(manifest["images"])
    (output / "dataset-manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return {"images": manifest["image_count"], "classes": len({Path(x["file"]).parent.name for x in manifest["images"]}),
            "manifest": str(output / "dataset-manifest.json"), "dataset": manifest["dataset"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default="data/coco-cache")
    parser.add_argument("--output", default="data/images")
    parser.add_argument("--limit", type=int, default=0, help="Optional maximum number of eligible photos; 0 means all.")
    args = parser.parse_args()
    print(json.dumps(prepare(Path(args.root), Path(args.output), args.limit), indent=2))


if __name__ == "__main__":
    main()
