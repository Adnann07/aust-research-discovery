"""Optional: fill missing abstracts for DOI-identified publications via Semantic Scholar.

Disabled by default (ENABLE_SEMANTIC_SCHOLAR=1 to enable) because the public API is strictly
rate limited. Never used to associate new publications with faculty members.
"""
from __future__ import annotations

import logging

import scraper_config as cfg
from http_client import FetchError, HttpClient
from text_utils import clean

log = logging.getLogger("semantic_scholar")
API = "https://api.semanticscholar.org/graph/v1/paper/DOI:{doi}"


def enrich(client: HttpClient, pubs: list[dict]) -> dict:
    report = {"enabled": cfg.ENABLE_SEMANTIC_SCHOLAR, "requests": 0, "enriched": 0, "errors": 0}
    if not cfg.ENABLE_SEMANTIC_SCHOLAR:
        return report
    headers = {"x-api-key": cfg.SEMANTIC_SCHOLAR_API_KEY} if cfg.SEMANTIC_SCHOLAR_API_KEY else None
    for pub in pubs:
        if report["requests"] >= cfg.MAX_SEMANTIC_SCHOLAR_REQUESTS:
            break
        if pub.get("abstract") or not pub.get("doi"):
            continue
        try:
            report["requests"] += 1
            data = client.get_json(API.format(doi=pub["doi"]), params={"fields": "abstract,externalIds"}, headers=headers, ttl_hours=cfg.API_CACHE_TTL_HOURS, allow_404=True)
            if data.get("abstract"):
                pub["abstract"] = clean(data["abstract"])
                pub["abstract_source"] = "semantic_scholar"
                pub.setdefault("enriched_by", []).append("semantic_scholar")
                report["enriched"] += 1
        except (FetchError, ValueError) as exc:
            report["errors"] += 1
            log.warning("semantic scholar failed for %s: %s", pub["doi"], exc)
    return report
