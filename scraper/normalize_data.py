"""Normalise, deduplicate and link faculty, publications and projects."""
from __future__ import annotations

import logging
import re

from text_utils import clean, name_key, stable_id, title_key

log = logging.getLogger("normalize")

SOURCE_RANK = {"manual": 0, "aust_profile": 1, "aust_rpo": 2, "openalex": 3}


def publication_id(title: str) -> str:
    return stable_id("pub", title_key(title))


class FacultyIndex:
    def __init__(self, faculty: list[dict]):
        self.by_email: dict[str, str] = {}
        self.by_name: dict[str, list[dict]] = {}
        for f in faculty:
            for e in f.get("emails") or ([f["email"]] if f.get("email") else []):
                self.by_email[e.lower()] = f["id"]
            self.by_name.setdefault(name_key(f["name"]), []).append(f)

    def match(self, name: str, email: str | None = None, dept: str | None = None) -> tuple[str | None, str]:
        if email and email.lower() in self.by_email:
            return self.by_email[email.lower()], "email"
        cands = self.by_name.get(name_key(name), [])
        if dept:
            same = [f for f in cands if f["department"] == dept]
            if len(same) == 1:
                return same[0]["id"], "name_department"
        if len(cands) == 1 and len(name_key(name).split()) >= 2:
            return cands[0]["id"], "name"
        return None, "ambiguous" if len(cands) > 1 else "unmatched"


def link_projects(projects: list[dict], index: FacultyIndex) -> list[dict]:
    review = []
    for p in projects:
        for inv in p["investigators"]:
            if inv.get("is_student") or not inv.get("is_aust"):
                continue
            fid, how = index.match(inv["name"], inv.get("email"), inv.get("department"))
            inv["faculty_id"], inv["match_method"] = fid, how
            if not fid:
                review.append({"type": "project_investigator_unmatched", "project_id": p["id"], "name": inv["name"], "reason": how})
        p["faculty_ids"] = sorted({i["faculty_id"] for i in p["investigators"] if i.get("faculty_id")})
    return review


def merge_publications(entries: list[tuple[str | None, dict]], index: FacultyIndex, faculty_by_id: dict[str, dict], project_ids: set[str], overrides: dict) -> tuple[list[dict], list[dict]]:
    """entries: (faculty_id or None, raw publication). Returns (publications, review_flags)."""
    pubs: dict[str, dict] = {}
    doi_to_id: dict[str, str] = {}
    review: list[dict] = []
    excluded = set(overrides.get("exclude_publication_ids", []))
    excluded_links = {(x["publication_id"], x["faculty_id"]) for x in overrides.get("exclude_faculty_publication_links", [])}
    for fid, raw in entries:
        title = clean(raw.get("title"))
        if len(title) < 8:
            continue
        pid = doi_to_id.get(raw.get("doi") or "") or publication_id(title)
        if pid in excluded:
            continue
        rec = pubs.get(pid)
        if rec is None:
            rec = pubs[pid] = {
                "id": pid, "title": title, "authors": [], "faculty_ids": [], "departments": [], "abstract": None,
                "abstract_source": None, "year": None, "venue": None, "publisher": None, "doi": None, "type": "other",
                "url": None, "openalex_id": None, "project_ids": [], "keywords_source": [], "sources": [],
                "source_urls": [], "verification": "external", "match_confidence": None, "collected_at": raw.get("collected_at"),
            }
        src = raw.get("source", "openalex")
        better = not rec["sources"] or SOURCE_RANK.get(src, 9) < min(SOURCE_RANK.get(s, 9) for s in rec["sources"])
        for field in ("year", "venue", "publisher", "type", "url"):
            if raw.get(field) and (better or not rec.get(field) or rec.get(field) == "other"):
                rec[field] = raw[field]
        for field in ("doi", "abstract", "abstract_source", "openalex_id"):
            if raw.get(field) and not rec.get(field):
                rec[field] = raw[field]
        if raw.get("authors") and (better or not rec["authors"]):
            rec["authors"] = [a for a in raw["authors"] if a]
        rec["explicit_keyword_ids"] = sorted(set(rec.get("explicit_keyword_ids", [])) | set(raw.get("explicit_keyword_ids") or []))
        rec["keywords_source"] = sorted(set(rec["keywords_source"]) | {k for k in raw.get("keywords_source") or [] if k})
        if src not in rec["sources"]:
            rec["sources"].append(src)
        for url in [raw.get("source_url"), *(raw.get("source_urls") or [])]:
            if url and url not in rec["source_urls"]:
                rec["source_urls"].append(url)
        if rec["doi"]:
            doi_to_id[rec["doi"]] = pid
        if src in ("aust_profile", "aust_rpo"):
            rec["verification"] = "official" if rec["verification"] != "manual" else "manual"
        if src == "manual":
            rec["verification"] = "manual"
        if raw.get("match_confidence") and src == "openalex":
            rec["match_confidence"] = rec["match_confidence"] or raw["match_confidence"]
        gp = raw.get("grant_project_id")
        if gp:
            gpn = re.sub(r"\s+", "", gp).upper()
            if gpn in project_ids and gpn not in rec["project_ids"]:
                rec["project_ids"].append(gpn)
        if src == "aust_rpo":
            for author in raw.get("authors", []):
                afid, how = index.match(author)
                if afid and afid not in rec["faculty_ids"]:
                    rec["faculty_ids"].append(afid)
        if fid and fid not in rec["faculty_ids"] and (pid, fid) not in excluded_links:
            rec["faculty_ids"].append(fid)
    out = []
    for rec in pubs.values():
        rec["faculty_ids"] = sorted(set(rec["faculty_ids"]))
        rec["departments"] = sorted({faculty_by_id[f]["department"] for f in rec["faculty_ids"] if f in faculty_by_id})
        rec["sources"] = sorted(rec["sources"], key=lambda s: SOURCE_RANK.get(s, 9))
        if not rec["url"] and rec["doi"]:
            rec["url"] = f"https://doi.org/{rec['doi']}"
        if not rec["year"]:
            review.append({"type": "publication_missing_year", "publication_id": rec["id"], "title": rec["title"][:120]})
        out.append(rec)
    out.sort(key=lambda p: (-(p["year"] or 0), p["title"]))
    return out, review


def finalize_faculty(faculty: list[dict], publications: list[dict], projects: list[dict], openalex_matches: dict) -> None:
    pubs_by_fac: dict[str, list[str]] = {}
    for p in publications:
        for fid in p["faculty_ids"]:
            pubs_by_fac.setdefault(fid, []).append(p["id"])
    proj_by_fac: dict[str, list[str]] = {}
    for pr in projects:
        for fid in pr.get("faculty_ids", []):
            proj_by_fac.setdefault(fid, []).append(pr["id"])
    for f in faculty:
        f.pop("_publications", None)
        f["publication_ids"] = pubs_by_fac.get(f["id"], [])
        f["project_ids"] = proj_by_fac.get(f["id"], [])
        f["official_publication_count"] = sum(1 for _ in f["publication_ids"])
        m = openalex_matches.get(f["id"])
        f["openalex"] = {"author_id": m["author_id"], "match_confidence": m["confidence"], "url": f"https://openalex.org/{m['author_id']}"} if m else None
