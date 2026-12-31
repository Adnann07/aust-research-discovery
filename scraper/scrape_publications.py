"""Publication extraction: faculty profile publication lists and the RPO publication register."""
from __future__ import annotations

import logging
import re

from bs4 import BeautifulSoup

import scraper_config as cfg
from http_client import FetchError, HttpClient
from text_utils import clean, extract_doi, now_iso, parse_year

log = logging.getLogger("publications")

PROFILE_TYPE_MAP = {
    "book": "book_chapter",
    "journal": "journal_article",
    "conference": "conference_paper",
    "others": "other",
    "other": "other",
}


def _type_from_label(label: str) -> str:
    l = label.lower()
    if "journal" in l:
        return "journal_article"
    if "conference" in l or "proceeding" in l:
        return "conference_paper"
    if "book" in l:
        return "book_chapter"
    if "thesis" in l:
        return "thesis"
    return "other"


def parse_profile_publications(soup: BeautifulSoup, profile_url: str) -> list[dict]:
    """Parse the publication lists shown on an AUST faculty profile page."""
    pubs: list[dict] = []
    for ol in soup.find_all("ol", class_="publication_list"):
        classes = [c for c in ol.get("class", []) if c not in ("page_heading", "publication_list")]
        label_div = ol.find_previous_sibling("div", class_="publication_type")
        label = clean(label_div.get_text()) if label_div else (classes[0] if classes else "other")
        ptype = PROFILE_TYPE_MAP.get(classes[0], _type_from_label(label)) if classes else _type_from_label(label)
        for li in ol.find_all("li", recursive=False):
            strong = li.find("strong")
            title = clean(strong.get_text(" ")) if strong else ""
            em = li.find("em")
            venue = clean(em.get_text(" ")).rstrip(", ") if em else ""
            a = li.find("a", href=True)
            url = a["href"].strip() if a else None
            if url and not url.startswith("http"):
                url = None
            full = clean(li.get_text(" "))
            if not title:
                title = clean(full.split(",")[0])
            rest = full
            for part in (title, venue):
                if part:
                    rest = rest.replace(part, "", 1)
            rest = clean(re.sub(r"\bURL\b", "", rest)).strip(" ,.")
            year = parse_year(rest) or parse_year(venue)
            publisher = clean(re.sub(r"\b(19|20)\d{2}\b", "", rest)).strip(" ,.") or None
            if len(title) < 8:
                continue
            pubs.append({
                "title": title.rstrip(" ,."),
                "venue": venue or None,
                "year": year,
                "publisher": publisher,
                "type": ptype,
                "type_label": label,
                "url": url,
                "doi": extract_doi(url),
                "source": "aust_profile",
                "source_url": profile_url,
                "collected_at": now_iso(),
            })
    return pubs


RPO_COLUMNS = [
    "grant_type", "round", "project_id", "title", "authors", "type", "year", "venue", "issn",
    "volume", "issue", "publisher", "pages", "doi", "url", "scopus", "impact_factor", "quartile",
]


def scrape_rpo_publications(client: HttpClient) -> tuple[list[dict], dict]:
    """Publications produced under AUST research grants (RPO register)."""
    report = {"source": cfg.RPO_PUBLICATIONS_URL, "ok": False, "records": 0, "error": None}
    try:
        page = client.get(cfg.RPO_PUBLICATIONS_URL)
    except FetchError as exc:
        report["error"] = str(exc)
        return [], report
    soup = BeautifulSoup(page.text, "lxml")
    table = soup.find("table")
    if table is None:
        report["error"] = "publication table not found"
        return [], report
    headers = [clean(th.get_text()).lower() for th in table.find_all("th")]
    out = []
    for tr in table.select("tbody tr"):
        tds = tr.find_all("td")
        if len(tds) < 8:
            continue
        row = {}
        for i, td in enumerate(tds[: len(RPO_COLUMNS)]):
            a = td.find("a", href=True)
            row[RPO_COLUMNS[i]] = a["href"].strip() if (a and RPO_COLUMNS[i] == "url") else clean(td.get_text(" "))
        title = row.get("title", "")
        if len(title) < 8:
            continue
        authors = [clean(x) for x in re.split(r",|\band\b|;", row.get("authors", "")) if clean(x)]
        doi = extract_doi(row.get("doi")) or extract_doi(row.get("url"))
        out.append({
            "title": title,
            "authors": authors,
            "venue": row.get("venue") or None,
            "year": parse_year(row.get("year")),
            "publisher": row.get("publisher") or None,
            "type": _type_from_label(row.get("type", "")),
            "type_label": row.get("type") or None,
            "url": row.get("url") if (row.get("url") or "").startswith("http") else (f"https://doi.org/{doi}" if doi else None),
            "doi": doi,
            "grant_type": row.get("grant_type") or None,
            "grant_project_id": row.get("project_id") or None,
            "quartile": row.get("quartile") or None,
            "source": "aust_rpo",
            "source_url": cfg.RPO_PUBLICATIONS_URL,
            "collected_at": now_iso(),
        })
    report.update(ok=True, records=len(out), headers=headers)
    return out, report
