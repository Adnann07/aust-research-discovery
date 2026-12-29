"""Discover department faculty directories from the official AUST website."""
from __future__ import annotations

import logging
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

import scraper_config as cfg
from http_client import FetchError, HttpClient

log = logging.getLogger("discover")

DIRECTORY_RE = re.compile(r"^/(?P<prefix>[a-z]+)/faculty_members(?P<suffix>_[a-z]+)?/?$")


def _dept_code(prefix: str, suffix: str | None) -> str | None:
    if prefix == "mpe":
        return {"_me": "ME", "_ipe": "IPE"}.get(suffix or "")
    for code, info in cfg.DEPARTMENTS.items():
        if info["home"] == f"/{prefix}" and code not in ("ME", "IPE"):
            return code
    return None


def discover_directories(client: HttpClient) -> dict[str, list[str]]:
    """Return {dept_code: [directory_url, ...]} using the sitemap plus known starting points."""
    found: dict[str, set[str]] = {code: {urljoin(cfg.BASE_URL, p) for p in paths} for code, paths in cfg.KNOWN_DIRECTORIES.items()}
    candidates: set[str] = set()
    try:
        sm = client.get(cfg.SITEMAP_URL)
        candidates |= {loc.strip() for loc in re.findall(r"<loc>([^<]+)</loc>", sm.text)}
    except FetchError as exc:
        log.warning("sitemap unavailable: %s", exc)
    # Department home pages link to their directories; follow them too.
    for info in cfg.DEPARTMENTS.values():
        try:
            page = client.get(urljoin(cfg.BASE_URL, info["home"]))
        except FetchError as exc:
            log.warning("department home unavailable %s: %s", info["home"], exc)
            continue
        soup = BeautifulSoup(page.text, "lxml")
        for a in soup.find_all("a", href=True):
            candidates.add(urljoin(cfg.BASE_URL, a["href"]))
    for url in candidates:
        path = re.sub(r"^https?://(www\.)?aust\.edu", "", url)
        m = DIRECTORY_RE.match(path)
        if not m:
            continue
        code = _dept_code(m.group("prefix"), m.group("suffix"))
        if code:
            found.setdefault(code, set()).add(urljoin(cfg.BASE_URL, path.rstrip("/")))
    result = {code: sorted(urls) for code, urls in found.items()}
    log.info("discovered directories: %s", result)
    return result


def build_departments(directories: dict[str, list[str]], faculty_counts: dict[str, int], status: dict[str, str]) -> list[dict]:
    out = []
    for code, info in cfg.DEPARTMENTS.items():
        out.append({
            "id": code,
            "code": code,
            "name": info["name"],
            "faculty_group": info["faculty"],
            "home_url": urljoin(cfg.BASE_URL, info["home"]),
            "directory_urls": directories.get(code, []),
            "faculty_count": faculty_counts.get(code, 0),
            "directory_status": status.get(code, "unknown"),
        })
    return out
