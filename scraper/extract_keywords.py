"""Rule-based research keyword extraction against the hierarchical taxonomy."""
from __future__ import annotations

import re
from collections import defaultdict
from functools import lru_cache

from taxonomy import CONCEPTS, ancestors, children_map


@lru_cache(maxsize=1)
def _patterns() -> list[tuple[str, re.Pattern]]:
    pats = []
    for cid, cc in CONCEPTS.items():
        terms = set(cc["aliases"]) | {cc["label"]}
        ci = sorted({t for t in terms if not (t.isupper() or re.search(r"[A-Z]{2,}", t) and len(t) <= 6)}, key=len, reverse=True)
        cs = sorted({t for t in terms if t not in ci}, key=len, reverse=True)
        if ci:
            pats.append((cid, re.compile(r"(?<![A-Za-z0-9])(?:" + "|".join(re.escape(t) for t in ci) + r")(?![A-Za-z0-9])", re.IGNORECASE)))
        if cs:
            pats.append((cid, re.compile(r"(?<![A-Za-z0-9])(?:" + "|".join(re.escape(t) for t in cs) + r")(?![A-Za-z0-9])")))
    return pats


def extract(text: str | None, include_ancestors: bool = False) -> dict[str, str]:
    """Return {concept_id: 'explicit' | 'inferred_parent'} for concepts found in text."""
    if not text:
        return {}
    found: dict[str, str] = {}
    for cid, pat in _patterns():
        if pat.search(text):
            found[cid] = "explicit"
    if include_ancestors:
        for cid in list(found):
            for a in ancestors(cid):
                found.setdefault(a, "inferred_parent")
    return found


def related_by_cooccurrence(relationships: list[dict], children: dict[str, list[str]], top: int = 6,
                            min_shared: int = 3, min_jaccard: float = 0.15) -> dict[str, list[str]]:
    """Concepts that the same AUST faculty actively work on (excluding hierarchy neighbours), ranked by Jaccard overlap."""
    fac: dict[str, set[str]] = defaultdict(set)
    for r in relationships:
        if r["interests"] or len(r["publication_ids"]) >= 2 or r["project_ids"]:
            fac[r["keyword_id"]].add(r["faculty_id"])
    out: dict[str, list[str]] = {}
    for a, fa in fac.items():
        near = set(ancestors(a)) | set(children.get(a, [])) | {a}
        scored = []
        for b, fb in fac.items():
            if b in near or a in ancestors(b):
                continue
            shared = len(fa & fb)
            if shared >= min_shared and (j := shared / len(fa | fb)) >= min_jaccard:
                scored.append((j, b))
        out[a] = [b for _, b in sorted(scored, reverse=True)[:top]]
    return out


def build_keyword_index(faculty: list[dict], publications: list[dict], projects: list[dict]) -> tuple[list[dict], list[dict]]:
    """Attach keywords to records (in place) and build research_keywords + research_relationships."""
    pub_by_id = {p["id"]: p for p in publications}
    for p in publications:
        kws = extract(p["title"])
        for cid in extract(" ".join(p.get("keywords_source") or [])):
            kws.setdefault(cid, "explicit")
        for cid in p.get("explicit_keyword_ids") or []:
            kws.setdefault(cid, "explicit")
        abstract_kws = extract(p.get("abstract"))
        p["keywords"] = sorted(kws)
        p["keyword_sources"] = {cid: ("title" if cid in kws else "abstract") for cid in set(kws) | set(abstract_kws)}
        p["abstract_keywords"] = sorted(set(abstract_kws) - set(kws))
    for pr in projects:
        kws = extract(pr["title"])
        desc = extract(pr.get("description"))
        pr["keywords"] = sorted(kws)
        pr["description_keywords"] = sorted(set(desc) - set(kws))
    rel: dict[tuple[str, str], dict] = {}

    def entry(fid: str, cid: str) -> dict:
        key = (fid, cid)
        if key not in rel:
            rel[key] = {"faculty_id": fid, "keyword_id": cid, "interests": [], "publication_ids": [], "abstract_publication_ids": [], "project_ids": [], "description_project_ids": []}
        return rel[key]

    for f in faculty:
        f_kws: set[str] = set()
        for interest in f.get("research_interests", []):
            for cid in extract(interest):
                e = entry(f["id"], cid)
                if interest not in e["interests"]:
                    e["interests"].append(interest)
                f_kws.add(cid)
        f["interest_keywords"] = sorted(f_kws)
        for pid in f.get("publication_ids", []):
            p = pub_by_id.get(pid)
            if not p:
                continue
            for cid in p["keywords"]:
                entry(f["id"], cid)["publication_ids"].append(pid)
            for cid in p["abstract_keywords"]:
                entry(f["id"], cid)["abstract_publication_ids"].append(pid)
    for pr in projects:
        for inv in pr["investigators"]:
            fid = inv.get("faculty_id")
            if not fid:
                continue
            for cid in pr["keywords"]:
                entry(fid, cid)["project_ids"].append(pr["id"])
            for cid in pr["description_keywords"]:
                entry(fid, cid)["description_project_ids"].append(pr["id"])
    relationships = sorted(rel.values(), key=lambda r: (r["keyword_id"], r["faculty_id"]))
    per_fac: dict[str, list[tuple[str, int]]] = defaultdict(list)
    for r in relationships:
        weight = 5 * len(r["interests"]) + 2 * len(r["publication_ids"]) + len(r["abstract_publication_ids"]) + 4 * len(r["project_ids"]) + len(r["description_project_ids"])
        r["evidence_weight"] = weight
        per_fac[r["faculty_id"]].append((r["keyword_id"], weight))
    for f in faculty:
        ranked = sorted(per_fac.get(f["id"], []), key=lambda x: -x[1])
        f["research_keywords"] = [cid for cid, _ in ranked[:25]]
    children = children_map()
    related = related_by_cooccurrence(relationships, children)
    keywords = []
    for cid, cc in CONCEPTS.items():
        rels = [r for r in relationships if r["keyword_id"] == cid]
        keywords.append({
            "id": cid,
            "label": cc["label"],
            "aliases": cc["aliases"],
            "parents": cc["parents"],
            "children": children.get(cid, []),
            "ancestors": ancestors(cid),
            "related": list(dict.fromkeys(cc["related"] + related.get(cid, []))),
            "faculty_count": len({r["faculty_id"] for r in rels}),
            "publication_count": len({p for r in rels for p in r["publication_ids"]}),
            "project_count": len({p for r in rels for p in r["project_ids"]}),
            "interest_faculty_count": len({r["faculty_id"] for r in rels if r["interests"]}),
            "source": "taxonomy",
        })
    return keywords, relationships
