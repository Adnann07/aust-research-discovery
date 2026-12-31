"""Atomic export of datasets: write to a staging dir, validate, then swap into public/data."""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import scraper_config as cfg


def dumps(data) -> str:
    """Compact JSON with one record per line, so weekly commits produce readable per-record diffs."""
    if isinstance(data, list):
        rows = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in data)
        return "[\n" + rows + "\n]\n" if rows else "[]\n"
    return json.dumps(data, ensure_ascii=False, indent=1) + "\n"


def load_previous(path: Path = cfg.DATA_DIR) -> dict[str, list | dict]:
    out: dict = {}
    for fname in cfg.DATASET_FILES:
        f = path / fname
        key = fname.removesuffix(".json")
        try:
            out[key] = json.loads(f.read_text()) if f.exists() else ([] if key != "dataset_metadata" else {})
        except json.JSONDecodeError:
            out[key] = [] if key != "dataset_metadata" else {}
    return out


def write_atomic(datasets: dict[str, list | dict], target: Path = cfg.DATA_DIR, staging: Path = cfg.STAGING_DIR) -> None:
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir(parents=True)
    for key, data in datasets.items():
        (staging / f"{key}.json").write_text(dumps(data))
    # re-read to make sure every file is valid JSON before swapping
    for f in staging.glob("*.json"):
        json.loads(f.read_text())
    target.mkdir(parents=True, exist_ok=True)
    for f in staging.glob("*.json"):
        shutil.copyfile(f, target / f".{f.name}.tmp")
        (target / f".{f.name}.tmp").replace(target / f.name)
    shutil.rmtree(staging)
