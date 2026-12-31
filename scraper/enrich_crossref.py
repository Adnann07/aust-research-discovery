"""Fill missing DOI / authors / abstracts for AUST-listed publications using Crossref."""
from __future__ import annotations

import logging
import re

import scraper_config as cfg
from http_client import FetchError, HttpClient
from text_utils import clean, title_key

log = logging.getLogger("crossref")
API = "https://api.crossref.org/works"


def _strip_jats(text: str | None) -> str | None:
    return clean(re.sub(r"<[^>]+>", " ", text)) or None if text else None


def _apply(pub: dict, item: dict) -> None:
    if not pub.get("doi") and item.get("DOI"):
        pub["doi"] = item["DOI"].lower()
    if not pub.get("authors") and item.get("author"):
        pub["authors"] = [clean(f"{a.get('given', '')} {a.get('family', '')}") for a in item["author"]]
    if not pub.get("abstract") and item.get("abstract"):
        pub["abstract"] = _strip_jats(item["abstract"])
        pub["abstract_source"] = "crossref"
    if not pub.get("venue") and item.get("container-title"):
        pub["venue"] = item["container-title"][0]
    pub.setdefault("enriched_by", []).append("crossref")


def enrich(client: HttpClient, pubs: list[dict]) -> dict:
    report = {"enabled": cfg.ENABLE_CROSSREF, "requests": 0, "enriched": 0, "errors": 0}
    if not cfg.ENABLE_CROSSREF:
        return report
    headers = {"User-Agent": f"{cfg.USER_AGENT} mailto:{cfg.CONTACT_EMAIL}" if cfg.CONTACT_EMAIL else cfg.USER_AGENT}
    for pub in pubs:
        if report["requests"] >= cfg.MAX_CROSSREF_REQUESTS:
            break
        if pub.get("doi") and pub.get("authors") and pub.get("abstract"):
            continue
        try:
            report["requests"] += 1
            if pub.get("doi"):
                data = client.get_json(f"{API}/{pub['doi']}", headers=headers, ttl_hours=cfg.API_CACHE_TTL_HOURS, allow_404=True)
                item = data.get("message") if data else None
                if item:
                    _apply(pub, item)
                    report["enriched"] += 1
            else:
                data = client.get_json(API, params={"query.bibliographic": pub["title"], "rows": 2, "select": "DOI,title,author,abstract,container-title,issued"}, headers=headers, ttl_hours=cfg.API_CACHE_TTL_HOURS)
                for item in (data.get("message") or {}).get("items", []):
                    titles = item.get("title") or []
                    year = ((item.get("issued") or {}).get("date-parts") or [[None]])[0][0]
                    if titles and title_key(titles[0]) == title_key(pub["title"]) and (not pub.get("year") or not year or abs(year - pub["year"]) <= 1):
                        _apply(pub, item)
                        report["enriched"] += 1
                        break
        except (FetchError, ValueError) as exc:
            report["errors"] += 1
            log.warning("crossref lookup failed for %s: %s", pub["title"][:60], exc)
    return report
