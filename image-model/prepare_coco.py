"""Prepare a licensed real-photo subset from the official COCO public GCS bucket.

No pretrained model or AI API is used. The COCO download page documents the
public bucket and its val2017 prefix. Per-image licenses are filtered before
image bytes are downloaded.
"""
import argparse
import json
import re
import shutil
import time
import urllib.error
import urllib.request
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

BUCKET_URL = "https://storage.googleapis.com/images.cocodataset.org"
ANNOTATIONS_URL = f"{BUCKET_URL}/annotations/annotations_trainval2017.zip"


def download(url: str, destination: Path, *, expect_zip: bool = False):
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists() and destination.stat().st_size > 0:
        if not expect_zip or zipfile.is_zipfile(destination):
            return
    temporary = destination.with_suffix(destination.suffix + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": "BLACKBOX-dataset-preparer/1.1"})
    last_error = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=90) as response, temporary.open("wb") as output:
                shutil.copyfileobj(response, output)
            if expect_zip and not zipfile.is_zipfile(temporary):
                raise ValueError(f"Downloaded file is not a valid ZIP: {url}")
            temporary.replace(destination)
            return
        except (OSError, urllib.error.URLError, ValueError) as error:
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


def prepare(root: Path, output: Path, limit: int = 0, workers: int = 12):
    cache = root / "downloads"
    annotation_zip = cache / "annotations_trainval2017.zip"
    download(ANNOTATIONS_URL, annotation_zip, expect_zip=True)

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

    output.mkdir(parents=True, exist_ok=True)
    manifest = {
        "dataset": "MS COCO 2017 validation images",
        "source": "https://cocodataset.org/",
        "terms": "https://cocodataset.org/dataset/termsofuse.htm",
        "selection": "Only per-image CC0, CC-BY or CC-BY-SA license records; NC and ND excluded.",
        "image_count": 0,
        "images": [],
    }

    def fetch_one(item):
        image, license_info, category = item
        safe_category = re.sub(r"[^a-z0-9_-]+", "_", category.casefold())
        destination = output / safe_category / image["file_name"]
        url = f"{BUCKET_URL}/val2017/{image['file_name']}"
        download(url, destination)
        return {
            "file": str(destination.relative_to(output)),
            "coco_image_id": image["id"],
            "width": image["width"],
            "height": image["height"],
            "license": license_info.get("name", "unknown"),
            "license_url": license_info.get("url", ""),
            "source_url": f"https://cocodataset.org/#explore?id={image['id']}",
        }

    failures = []
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = {pool.submit(fetch_one, item): item[0]["file_name"] for item in candidates}
        for index, future in enumerate(as_completed(futures), start=1):
            try:
                manifest["images"].append(future.result())
            except Exception as error:
                failures.append({"file": futures[future], "error": str(error)})
            if index % 100 == 0:
                print(f"Processed {index}/{len(candidates)} eligible photos")

    manifest["images"].sort(key=lambda item: item["file"])
    manifest["image_count"] = len(manifest["images"])
    manifest["download_failures"] = failures
    (output / "dataset-manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    if not manifest["images"]:
        raise RuntimeError("No eligible photos could be downloaded")
    return {
        "images": manifest["image_count"],
        "classes": len({Path(item["file"]).parent.name for item in manifest["images"]}),
        "failures": len(failures),
        "manifest": str(output / "dataset-manifest.json"),
        "dataset": manifest["dataset"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default="data/coco-cache")
    parser.add_argument("--output", default="data/images")
    parser.add_argument("--limit", type=int, default=0, help="Maximum eligible photos; 0 means all.")
    parser.add_argument("--workers", type=int, default=12)
    args = parser.parse_args()
    print(json.dumps(prepare(Path(args.root), Path(args.output), args.limit, args.workers), indent=2))


if __name__ == "__main__":
    main()
