"""Acquire a real-photo training subset from the official COCO 2017 files.

No pretrained model or AI API is used. Image licenses are checked against the
per-image metadata before any image is extracted into the training folder.
"""
import argparse
import json
import re
import shutil
import subprocess
import time
import zipfile
from collections import Counter
from pathlib import Path

IMAGES_URL = "http://images.cocodataset.org/zips/val2017.zip"
ANNOTATIONS_URL = "http://images.cocodataset.org/annotations/annotations_trainval2017.zip"


def download(url: str, destination: Path):
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists() and zipfile.is_zipfile(destination):
        return
    temporary = destination.with_suffix(destination.suffix + ".part")
    last_error = None
    for attempt in range(3):
        try:
            # curl follows the dataset host's published redirects while retaining
            # normal TLS certificate verification (no --insecure / -k).
            subprocess.run([
                "curl", "--fail", "--location", "--show-error",
                "--retry", "2", "--retry-all-errors", "--connect-timeout", "30",
                "--max-time", "3600", "--output", str(temporary), url,
            ], check=True)
            if not zipfile.is_zipfile(temporary):
                raise ValueError(f"Downloaded file is not a valid ZIP: {url}")
            temporary.replace(destination)
            return
        except (OSError, subprocess.CalledProcessError, ValueError) as error:
            last_error = error
            temporary.unlink(missing_ok=True)
            if attempt < 2:
                time.sleep(2 ** attempt)
    raise RuntimeError(f"Download failed after 3 attempts: {url}") from last_error


def allowed_license(name: str, url: str) -> bool:
    text = (name + " " + url).casefold().replace("_", "-")
    if any(term in text for term in ("noncommercial", "non-commercial", "no derivatives", "no-derivatives", "nd 2", "nc 2")):
        return False
    return any(term in text for term in ("cc0", "public domain", "attribution 2.0", "attribution 4.0", "by-sa"))


def prepare(root: Path, output: Path, limit: int = 0):
    cache = root / "downloads"
    image_zip = cache / "val2017.zip"
    annotation_zip = cache / "annotations_trainval2017.zip"
    download(ANNOTATIONS_URL, annotation_zip)
    download(IMAGES_URL, image_zip)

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
        counts = by_image.get(image["id"], Counter())
        if license_info and counts:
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
        for index, (image, license_info, category) in enumerate(candidates, start=1):
            member = "val2017/" + image["file_name"]
            if member not in available:
                continue
            safe_category = re.sub(r"[^a-z0-9_-]+", "_", category.casefold())
            destination = output / safe_category / image["file_name"]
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
            if index % 500 == 0:
                print(f"Prepared {index}/{len(candidates)} eligible photos")

    manifest["image_count"] = len(manifest["images"])
    (output / "dataset-manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    if not manifest["images"]:
        raise RuntimeError("No eligible photos were extracted")
    return {
        "images": manifest["image_count"],
        "classes": len({Path(item["file"]).parent.name for item in manifest["images"]}),
        "manifest": str(output / "dataset-manifest.json"),
        "dataset": manifest["dataset"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default="data/coco-cache")
    parser.add_argument("--output", default="data/images")
    parser.add_argument("--limit", type=int, default=0, help="Maximum eligible photos; 0 means all.")
    args = parser.parse_args()
    print(json.dumps(prepare(Path(args.root), Path(args.output), args.limit), indent=2))


if __name__ == "__main__":
    main()
