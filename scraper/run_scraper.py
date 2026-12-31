"""Entry point for the full AUST research data synchronisation pipeline.

Usage:  python scraper/run_scraper.py [--offline] [--skip-enrichment] [--dry-run]
Exit codes: 0 = success (datasets updated or unchanged), 2 = validation failed (datasets untouched).
"""
from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import enrich_crossref
import enrich_openalex
import enrich_semantic_scholar
import scraper_config as cfg
from detect_changes import content_hash, diff
from discover_departments import build_departments, discover_directories
from export_json import load_previous, write_atomic
from extract_keywords import build_keyword_index, extract
from http_client import HttpClient
from normalize_data import FacultyIndex, finalize_faculty, link_projects, merge_publications
from scrape_airg import project_status, scrape_projects
from scrape_faculty import scrape_department
from scrape_publications import scrape_rpo_publications
from text_utils import now_iso, title_key

log = logging.getLogger("run")


def setup_logging() -> None:
    cfg.LOG_DIR.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=[logging.StreamHandler(), logging.FileHandler(cfg.LOG_DIR / "last_run.log", mode="w")],
    )


def carry_forward_enrichment(previous: dict, profile_pubs: dict[str, list[dict]]) -> tuple[dict, list]:
    """When enrichment is skipped or fails, reuse last run's OpenAlex links and metadata instead of dropping them."""
    fac_ids = {f["id"] for f in previous.get("faculty", [])} & set(profile_pubs)
    matches = {f["id"]: {"author_id": f["openalex"]["author_id"], "confidence": f["openalex"]["match_confidence"]}
               for f in previous.get("faculty", []) if f.get("openalex") and f["id"] in fac_ids}
    titles_by_fac = {fid: {title_key(p["title"]) for p in pubs} for fid, pubs in profile_pubs.items()}
    current_titles = set().union(*titles_by_fac.values()) if titles_by_fac else set()
    pairs = []
    for p in previous.get("publications", []):
        if "openalex" in p.get("sources", []):
            src = "openalex"
        elif (p.get("doi") or p.get("abstract")) and title_key(p["title"]) in current_titles:
            src = "aust_profile"
        else:
            continue
        rec = dict(p, source=src, source_url=(p.get("source_urls") or [None])[0], keywords_source=[],
                   explicit_keyword_ids=sorted(set(p.get("keywords", [])) - set(extract(p["title"]))))
        linked = [f for f in p.get("faculty_ids", []) if f in fac_ids
                  and (src == "openalex" or title_key(p["title"]) in titles_by_fac.get(f, ()))]
        for fid in linked or [None]:
            pairs.append((fid, rec))
    return matches, pairs


def run(offline: bool = False, skip_enrichment: bool = False, dry_run: bool = False, departments: list[str] | None = None) -> int:
    started = now_iso()
    client = HttpClient(offline=offline)
    previous = load_previous()
    prev_meta = previous.get("dataset_metadata") or {}
    overrides = json.loads((cfg.MANUAL_DIR / "overrides.json").read_text()) if (cfg.MANUAL_DIR / "overrides.json").exists() else {}
    report: dict = {"started_at": started, "departments": {}, "errors": [], "preserved": {}}

    # 1. Departments & faculty -------------------------------------------------
    directories = discover_directories(client)
    faculty: list[dict] = []
    dir_status: dict[str, str] = {}
    prev_fac = {f["id"]: f for f in previous.get("faculty", [])}
    prev_pubs = previous.get("publications", [])
    preserved_fac: list[dict] = []
    for code in cfg.DEPARTMENTS:
        if departments and code not in departments:
            preserved_fac += [f for f in prev_fac.values() if f["department"] == code]
            continue
        profiles, rep = scrape_department(client, code, directories.get(code, []))
        report["departments"][code] = rep
        report["errors"] += rep["profile_errors"]
        if not rep["directory_ok"]:
            dir_status[code] = "unavailable_preserved"
            preserved_fac += [f for f in prev_fac.values() if f["department"] == code]
        else:
            dir_status[code] = "ok" if rep["profiles_found"] else "no_faculty_listed"
            failed_ids = {e.get("faculty_id") for e in rep["profile_errors"] if e.get("faculty_id")}
            preserved_fac += [prev_fac[i] for i in failed_ids if i in prev_fac]
        faculty += profiles
    have = {f["id"] for f in faculty}
    for f in preserved_fac:
        if f["id"] not in have:
            # rebuild the profile publication list from the previous dataset so nothing is lost
            f = dict(f)
            f["_publications"] = [dict(p, source="aust_profile") for p in prev_pubs if f["id"] in p["faculty_ids"] and "aust_profile" in p.get("sources", [])]
            faculty.append(f)
            have.add(f["id"])
    report["preserved"]["faculty"] = len(preserved_fac)
    for fid, orcid in (overrides.get("faculty_orcid") or {}).items():
        for f in faculty:
            if f["id"] == fid:
                f["orcid"] = orcid
    faculty.sort(key=lambda f: (f["department"], f["name"]))
    faculty_by_id = {f["id"]: f for f in faculty}
    index = FacultyIndex(faculty)

    # 2. Projects ---------------------------------------------------------------
    projects, proj_report = scrape_projects(client)
    report["projects"] = proj_report
    for grant, st in proj_report["sources"].items():
        if not st["ok"]:
            kept = [p for p in previous.get("airg_projects", []) if p["grant_type"] == grant]
            projects += kept
            report["preserved"][f"projects_{grant}"] = len(kept)
    review = link_projects(projects, index)
    for p in projects:
        p["status"] = project_status(p)

    # 3. Publications -----------------------------------------------------------
    rpo_pubs, rpo_report = scrape_rpo_publications(client)
    report["rpo_publications"] = rpo_report
    if not rpo_report["ok"]:
        rpo_pubs = [
            dict(p, source="aust_rpo", authors=p.get("authors", []),
                 grant_project_id=(p.get("project_ids") or [None])[0],
                 source_url=next((u for u in p.get("source_urls", []) if u.startswith(cfg.RPO_PUBLICATIONS_URL)), cfg.RPO_PUBLICATIONS_URL))
            for p in prev_pubs if "aust_rpo" in p.get("sources", [])
        ]
    profile_pubs = {f["id"]: f.get("_publications", []) for f in faculty}
    oa_matches, oa_pairs, enrich_report = {}, [], {}
    if not skip_enrichment:
        oa_matches, oa_pairs, enrich_report["openalex"] = enrich_openalex.enrich(client, faculty, profile_pubs)
        flat_profile = [p for pubs in profile_pubs.values() for p in pubs]
        enrich_report["crossref"] = enrich_crossref.enrich(client, flat_profile)
        enrich_report["semantic_scholar"] = enrich_semantic_scholar.enrich(client, flat_profile)
    if skip_enrichment or (enrich_report.get("openalex") or {}).get("error"):
        oa_matches, carried = carry_forward_enrichment(previous, profile_pubs)
        oa_pairs += carried
        enrich_report["carried_forward_from_previous"] = len(carried)
    report["enrichment"] = enrich_report
    entries = [(None, {**p, "source": "manual"}) for p in []]
    for v in overrides.get("verified_publications", []):
        entries.append((v.get("faculty_id"), {**v, "source": "manual"}))
    entries += [(fid, p) for fid, pubs in profile_pubs.items() for p in pubs]
    entries += [(None, p) for p in rpo_pubs]
    entries += oa_pairs
    publications, pub_review = merge_publications(entries, index, faculty_by_id, {p["id"] for p in projects}, overrides)
    review += pub_review
    finalize_faculty(faculty, publications, projects, oa_matches)

    # 4. Keywords -----------------------------------------------------------------
    keywords, relationships = build_keyword_index(faculty, publications, projects)
    for p in publications:
        p.pop("keywords_source", None)
        p.pop("explicit_keyword_ids", None)

    # 5. Change detection ----------------------------------------------------------
    now = now_iso()
    faculty, fac_changes = diff(previous.get("faculty", []), faculty, now)
    publications, pub_changes = diff(prev_pubs, publications, now)
    projects, proj_changes = diff(previous.get("airg_projects", []), projects, now)
    counts = {}
    for f in faculty:
        counts[f["department"]] = counts.get(f["department"], 0) + 1
    departments_out = build_departments(directories, counts, dir_status)
    datasets = {
        "departments": departments_out,
        "faculty": faculty,
        "publications": publications,
        "airg_projects": projects,
        "research_keywords": keywords,
        "research_relationships": relationships,
    }

    # 6. Validation --------------------------------------------------------------
    from validate_data import validate

    errors = validate(datasets, previous)
    changed = any(c["added"] or c["modified"] or c["removed"] for c in (fac_changes, pub_changes, proj_changes)) or any(
        content_hash({"v": datasets[k]}) != content_hash({"v": previous.get(k)}) for k in ("departments", "research_keywords", "research_relationships"))
    scrape_errors = len(report["errors"]) + sum(1 for s in proj_report["sources"].values() if not s["ok"]) + (0 if rpo_report["ok"] else 1)
    report.update(finished_at=now_iso(), validation_errors=errors[:200], review_flags=review, http=client.stats, request_counts=client.request_counts,
                  changes={"faculty": fac_changes, "publications": pub_changes, "projects": proj_changes})
    (cfg.LOG_DIR / "last_run_report.json").write_text(json.dumps(report, indent=1, ensure_ascii=False))
    if errors:
        log.error("validation failed (%s errors); previous datasets preserved. First: %s", len(errors), errors[:5])
        return 2
    def n(c: dict) -> int:
        return len(c["added"])
    metadata = {
        "last_successful_sync": now if changed or not prev_meta else prev_meta.get("last_successful_sync"),
        "last_attempted_sync": started,
        "status": "success" if scrape_errors == 0 else "partial_success",
        "counts": {
            "faculty": len(faculty), "publications": len(publications), "airg_projects": sum(1 for p in projects if p["grant_type"] == "AIRG"),
            "asrg_projects": sum(1 for p in projects if p["grant_type"] == "ASRG"), "departments_covered": sum(1 for d in departments_out if d["faculty_count"]),
            "departments_total": len(departments_out), "research_keywords": sum(1 for k in keywords if k["faculty_count"]),
            "faculty_with_openalex": sum(1 for f in faculty if f.get("openalex")),
            "publications_official": sum(1 for p in publications if p["verification"] == "official"),
            "publications_external": sum(1 for p in publications if p["verification"] == "external"),
            "publications_manual": sum(1 for p in publications if p["verification"] == "manual"),
        },
        "changes": {
            "new_records": n(fac_changes) + n(pub_changes) + n(proj_changes),
            "modified_records": len(fac_changes["modified"]) + len(pub_changes["modified"]) + len(proj_changes["modified"]),
            "removed_records": len(fac_changes["removed"]) + len(pub_changes["removed"]) + len(proj_changes["removed"]),
            "detail": {k: {kk: (vv if isinstance(vv, int) else len(vv)) for kk, vv in v.items()} for k, v in report["changes"].items()},
        },
        "scraping_errors": scrape_errors,
        "preserved_from_previous_run": report["preserved"],
        "records_flagged_for_review": len(review),
        "sources": {
            "aust_website": cfg.BASE_URL, "airg": cfg.AIRG_URL, "asrg": cfg.ASRG_URL, "rpo_publications": cfg.RPO_PUBLICATIONS_URL,
            "openalex": "https://openalex.org", "crossref": "https://www.crossref.org",
        },
        "limitations": [
            f"{d['name']}: no faculty listed on the official directory" for d in departments_out if d["directory_status"] == "no_faculty_listed"
        ] + [f"{d['name']}: directory unavailable, previous records preserved" for d in departments_out if d["directory_status"] == "unavailable_preserved"],
        "enrichment": enrich_report,
    }
    if not changed and prev_meta:
        log.info("no record-level changes; datasets left untouched")
        return 0
    datasets["dataset_metadata"] = metadata
    if dry_run:
        log.info("dry run: not writing datasets")
        return 0
    write_atomic(datasets)
    log.info("datasets written: %s", metadata["counts"])
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="use only cached pages")
    ap.add_argument("--skip-enrichment", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--departments", nargs="*", help="limit to department codes (others preserved)")
    args = ap.parse_args()
    setup_logging()
    sys.exit(run(args.offline, args.skip_enrichment, args.dry_run, args.departments))
