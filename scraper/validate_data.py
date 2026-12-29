"""Validation gate: nothing is published unless every check passes."""
from __future__ import annotations

import json
from pathlib import Path

import scraper_config as cfg

REQUIRED = {
    "faculty": ["id", "name", "department", "profile_url", "source"],
    "publications": ["id", "title", "sources", "faculty_ids", "verification"],
    "airg_projects": ["id", "title", "grant_type", "source_url", "investigators"],
    "departments": ["id", "name"],
    "research_keywords": ["id", "label"],
    "research_relationships": ["faculty_id", "keyword_id"],
}


def validate(datasets: dict[str, list[dict]], previous: dict[str, list[dict]] | None = None) -> list[str]:
    errors: list[str] = []
    for name, fields in REQUIRED.items():
        records = datasets.get(name)
        if not isinstance(records, list):
            errors.append(f"{name}: missing or not a list")
            continue
        for r in records:
            missing = [f for f in fields if r.get(f) in (None, "")]
            if missing:
                errors.append(f"{name}: record {r.get('id', '?')} missing {missing}")
        if name != "research_relationships":
            ids = [r.get("id") for r in records]
            dupes = {i for i in ids if ids.count(i) > 1} if len(ids) < 5000 else {i for i in set(ids) if ids.count(i) > 1}
            if dupes:
                errors.append(f"{name}: duplicate ids {sorted(dupes)[:10]}")
    fac_ids = {f["id"] for f in datasets.get("faculty", [])}
    pub_ids = {p["id"] for p in datasets.get("publications", [])}
    proj_ids = {p["id"] for p in datasets.get("airg_projects", [])}
    kw_ids = {k["id"] for k in datasets.get("research_keywords", [])}
    for p in datasets.get("publications", []):
        bad = [f for f in p["faculty_ids"] if f not in fac_ids]
        if bad:
            errors.append(f"publication {p['id']} references unknown faculty {bad}")
        if not p["faculty_ids"] and "aust_rpo" not in (p.get("sources") or []):
            errors.append(f"publication {p['id']} has no AUST faculty association")
    for f in datasets.get("faculty", []):
        if any(pid not in pub_ids for pid in f.get("publication_ids", [])):
            errors.append(f"faculty {f['id']} references unknown publications")
        if any(pid not in proj_ids for pid in f.get("project_ids", [])):
            errors.append(f"faculty {f['id']} references unknown projects")
    for pr in datasets.get("airg_projects", []):
        for inv in pr["investigators"]:
            if inv.get("faculty_id") and inv["faculty_id"] not in fac_ids:
                errors.append(f"project {pr['id']} references unknown faculty {inv['faculty_id']}")
    for r in datasets.get("research_relationships", []):
        if r["faculty_id"] not in fac_ids or r["keyword_id"] not in kw_ids:
            errors.append(f"relationship {r['faculty_id']}->{r['keyword_id']} broken")
            break
    if len(fac_ids) < cfg.MIN_FACULTY_RECORDS:
        errors.append(f"only {len(fac_ids)} faculty records (minimum {cfg.MIN_FACULTY_RECORDS})")
    if previous:
        for name, ratio in (("faculty", cfg.MAX_FACULTY_DROP_RATIO), ("publications", cfg.MAX_PUBLICATION_DROP_RATIO), ("airg_projects", cfg.MAX_PROJECT_DROP_RATIO)):
            before, after = len(previous.get(name, [])), len(datasets.get(name, []))
            if before and after < before * (1 - ratio):
                errors.append(f"suspicious mass deletion in {name}: {before} -> {after}")
    return errors


def validate_directory(path: Path = cfg.DATA_DIR) -> list[str]:
    names = {"faculty": "faculty.json", "publications": "publications.json", "airg_projects": "airg_projects.json", "departments": "departments.json", "research_keywords": "research_keywords.json", "research_relationships": "research_relationships.json"}
    data = {}
    for key, fname in names.items():
        try:
            data[key] = json.loads((path / fname).read_text())
        except (OSError, json.JSONDecodeError) as exc:
            return [f"{fname}: {exc}"]
    try:
        json.loads((path / "dataset_metadata.json").read_text())
    except (OSError, json.JSONDecodeError) as exc:
        return [f"dataset_metadata.json: {exc}"]
    return validate(data)


if __name__ == "__main__":
    import sys
    errs = validate_directory()
    for e in errs[:50]:
        print("ERROR:", e)
    print("OK" if not errs else f"{len(errs)} validation errors")
    sys.exit(1 if errs else 0)
