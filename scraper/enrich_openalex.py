"""Enrich faculty publication records using OpenAlex (https://openalex.org).

Faculty -> OpenAlex author matching is conservative:
  * ORCID listed on the official AUST profile  -> confidence 'orcid'
  * exact normalised full-name match against authors affiliated with AUST in OpenAlex,
    and only when exactly one such author exists          -> confidence 'name_affiliation'
For 'name_affiliation' matches, only works whose authorship for that author lists AUST
as an institution (or that match a title already on the AUST profile) are attached.
"""
from __future__ import annotations

import logging

import scraper_config as cfg
from http_client import FetchError, HttpClient
from text_utils import clean, name_key, now_iso, title_key

log = logging.getLogger("openalex")
API = "https://api.openalex.org"
WORK_FIELDS = "id,doi,title,publication_year,type,primary_location,authorships,abstract_inverted_index,keywords,topics,ids"


class Budget:
    def __init__(self, limit: int):
        self.limit, self.used = limit, 0

    def take(self) -> bool:
        if self.used >= self.limit:
            return False
        self.used += 1
        return True


def _params(extra: dict) -> dict:
    p = dict(extra)
    if cfg.OPENALEX_API_KEY:
        p["api_key"] = cfg.OPENALEX_API_KEY
    if cfg.CONTACT_EMAIL:
        p["mailto"] = cfg.CONTACT_EMAIL
    return p


def _paged(client: HttpClient, budget: Budget, path: str, params: dict, max_pages: int = 60) -> list[dict]:
    """Cursor paging needs an API key; without one, use basic page= paging (OpenAlex caps it at 10,000 results)."""
    out, pages = [], 0
    use_cursor = bool(cfg.OPENALEX_API_KEY)
    cursor: str | None = "*"
    while pages < max_pages and budget.take():
        paging = {"cursor": cursor} if use_cursor else {"page": pages + 1}
        data = client.get_json(f"{API}{path}", params=_params({**params, "per-page": 200, **paging}), ttl_hours=cfg.API_CACHE_TTL_HOURS)
        results = data.get("results", [])
        out += results
        pages += 1
        meta = data.get("meta") or {}
        if use_cursor:
            cursor = meta.get("next_cursor")
            if not cursor:
                break
        elif len(results) < 200 or pages * 200 >= min(meta.get("count") or 0, 10_000):
            break
    return out


def abstract_from_index(idx: dict | None) -> str | None:
    if not idx:
        return None
    pos = [(i, w) for w, ids in idx.items() for i in ids]
    return clean(" ".join(w for _, w in sorted(pos))) or None


def short_id(oa_id: str | None) -> str | None:
    return oa_id.rsplit("/", 1)[-1] if oa_id else None


def match_authors(client: HttpClient, faculty: list[dict], budget: Budget) -> dict[str, dict]:
    """Return {faculty_id: {author_id, confidence, display_name}}."""
    matches: dict[str, dict] = {}
    orcid_fac = {f["orcid"]: f for f in faculty if f.get("orcid")}
    orcids = list(orcid_fac)
    for i in range(0, len(orcids), 50):
        batch = orcids[i:i + 50]
        try:
            found = _paged(client, budget, "/authors", {"filter": "orcid:" + "|".join(batch), "select": "id,orcid,display_name"}, 2)
        except FetchError as exc:
            log.warning("OpenAlex ORCID lookup failed (continuing with name matching): %s", exc)
            found = []
        for a in found:
            oc = (a.get("orcid") or "").rsplit("/", 1)[-1]
            f = orcid_fac.get(oc)
            if f:
                matches[f["id"]] = {"author_id": short_id(a["id"]), "confidence": "orcid", "display_name": a["display_name"]}
    aust_authors = _paged(client, budget, "/authors", {"filter": f"affiliations.institution.id:{cfg.OPENALEX_INSTITUTION_ID}", "select": "id,display_name,display_name_alternatives,works_count"}, 40)
    by_key: dict[str, list[dict]] = {}
    for a in aust_authors:
        keys = {name_key(a["display_name"])} | {name_key(x) for x in (a.get("display_name_alternatives") or [])}
        for k in keys:
            if k:
                by_key.setdefault(k, []).append(a)
    fac_keys: dict[str, int] = {}
    for f in faculty:
        fac_keys[name_key(f["name"])] = fac_keys.get(name_key(f["name"]), 0) + 1
    for f in faculty:
        if f["id"] in matches:
            continue
        k = name_key(f["name"])
        if len(k.split()) < 2 or fac_keys.get(k, 0) > 1:
            continue
        cands = {a["id"]: a for a in by_key.get(k, [])}
        if len(cands) == 1:
            a = next(iter(cands.values()))
            matches[f["id"]] = {"author_id": short_id(a["id"]), "confidence": "name_affiliation", "display_name": a["display_name"]}
    log.info("OpenAlex author matches: %s (orcid=%s)", len(matches), sum(1 for m in matches.values() if m["confidence"] == "orcid"))
    return matches


def fetch_works(client: HttpClient, author_ids: list[str], budget: Budget) -> list[dict]:
    works: dict[str, dict] = {}
    for i in range(0, len(author_ids), 40):
        batch = author_ids[i:i + 40]
        for w in _paged(client, budget, "/works", {"filter": "authorships.author.id:" + "|".join(batch), "select": WORK_FIELDS}):
            works[w["id"]] = w
    return list(works.values())


def work_to_publication(w: dict) -> dict:
    loc = w.get("primary_location") or {}
    src = loc.get("source") or {}
    doi = (w.get("doi") or "").replace("https://doi.org/", "").lower() or None
    oa_type = w.get("type") or "other"
    ptype = {"article": "journal_article", "book-chapter": "book_chapter", "book": "book", "dissertation": "thesis", "preprint": "preprint", "review": "journal_article"}.get(oa_type, "other")
    if src.get("type") == "conference":
        ptype = "conference_paper"
    return {
        "title": clean(w.get("title")),
        "authors": [clean((a.get("author") or {}).get("display_name")) for a in w.get("authorships", [])],
        "venue": src.get("display_name"),
        "year": w.get("publication_year"),
        "publisher": src.get("host_organization_name"),
        "type": ptype,
        "type_label": oa_type,
        "url": f"https://doi.org/{doi}" if doi else (loc.get("landing_page_url") or w["id"]),
        "doi": doi,
        "abstract": abstract_from_index(w.get("abstract_inverted_index")),
        "abstract_source": "openalex" if w.get("abstract_inverted_index") else None,
        "keywords_source": [k.get("display_name") for k in (w.get("keywords") or [])] + [t.get("display_name") for t in (w.get("topics") or [])[:3]],
        "openalex_id": short_id(w["id"]),
        "source": "openalex",
        "source_url": w["id"],
        "collected_at": now_iso(),
    }


def enrich(client: HttpClient, faculty: list[dict], profile_pubs: dict[str, list[dict]]) -> tuple[dict, list[tuple[str, dict]], dict]:
    """Returns (author_matches, [(faculty_id, publication)], report).

    profile_pubs: {faculty_id: [publication dicts from AUST profile]} -- updated in place with
    DOI/abstract/authors when a title match is found.
    """
    report = {"enabled": cfg.ENABLE_OPENALEX, "requests": 0, "author_matches": 0, "works": 0, "profile_pubs_enriched": 0, "error": None}
    if not cfg.ENABLE_OPENALEX:
        return {}, [], report
    budget = Budget(cfg.MAX_OPENALEX_REQUESTS)
    try:
        matches = match_authors(client, faculty, budget)
        author_to_fac = {m["author_id"]: (fid, m["confidence"]) for fid, m in matches.items()}
        works = fetch_works(client, list(author_to_fac), budget)
    except (FetchError, ValueError) as exc:
        report["error"] = str(exc)
        log.error("OpenAlex enrichment failed: %s", exc)
        return {}, [], report
    out: list[tuple[str, dict]] = []
    profile_index = {fid: {title_key(p["title"]): p for p in pubs} for fid, pubs in profile_pubs.items()}
    for w in works:
        if not w.get("title"):
            continue
        tk = title_key(w["title"])
        for au in w.get("authorships", []):
            aid = short_id((au.get("author") or {}).get("id"))
            if aid not in author_to_fac:
                continue
            fid, conf = author_to_fac[aid]
            insts = {short_id(i.get("id")) for i in au.get("institutions", [])}
            on_profile = tk in profile_index.get(fid, {})
            if conf != "orcid" and cfg.OPENALEX_INSTITUTION_ID not in insts and not on_profile:
                continue
            pub = work_to_publication(w)
            pub["match_confidence"] = conf
            if on_profile:
                pp = profile_index[fid][tk]
                for field in ("doi", "abstract", "abstract_source", "openalex_id", "keywords_source"):
                    if not pp.get(field) and pub.get(field):
                        pp[field] = pub[field]
                if not pp.get("authors"):
                    pp["authors"] = pub["authors"]
                pp.setdefault("enriched_by", []).append("openalex")
                report["profile_pubs_enriched"] += 1
            out.append((fid, pub))
    report.update(requests=budget.used, author_matches=len(matches), works=len(works))
    return matches, out, report
