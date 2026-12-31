"""Scrape AUST faculty directories and individual faculty profile pages."""
from __future__ import annotations

import logging
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup, Tag

import scraper_config as cfg
from http_client import FetchError, HttpClient
from scrape_publications import parse_profile_publications
from text_utils import EMAIL_RE, clean, now_iso

log = logging.getLogger("faculty")

PROFILE_RE = re.compile(r"^/(?P<prefix>[a-z]+)/faculty_member(?:_(?P<sub>[a-z]+))?/(?P<slug>[a-z0-9_\-]+)/?$")


def profile_links_from_directory(html: str) -> list[str]:
    soup = BeautifulSoup(html, "lxml")
    links: list[str] = []
    for a in soup.find_all("a", href=True):
        path = re.sub(r"^(https?:)?//(www\.)?aust\.edu", "", a["href"].strip())
        if PROFILE_RE.match(path):
            url = urljoin(cfg.BASE_URL, path.rstrip("/"))
            if url not in links:
                links.append(url)
    return links


def faculty_id_from_url(url: str, dept: str) -> str:
    path = re.sub(r"^https?://(www\.)?aust\.edu", "", url)
    m = PROFILE_RE.match(path)
    slug = m.group("slug") if m else path.strip("/").replace("/", "_")
    return f"{dept.lower()}-{slug.replace('_', '-')}"


def _section_items(soup: BeautifulSoup, cls: str) -> list[str]:
    ul = soup.find("ul", class_=cls)
    if not ul:
        return []
    items = [clean(li.get_text(" ", strip=True)) for li in ul.find_all("li")]
    return [i for i in items if i]


def _labelled_value(soup: BeautifulSoup, label: str) -> str:
    for strong in soup.find_all("strong"):
        if clean(strong.get_text()).rstrip(":").lower() == label.lower():
            p = strong.parent
            if isinstance(p, Tag):
                return clean(p.get_text(" ", strip=True)[len(strong.get_text(strip=True)):]).lstrip(":").strip()
    return ""


def split_interests(items: list[str]) -> list[str]:
    out: list[str] = []
    for item in items:
        parts = re.split(r"\s*[;,•|]\s*|\s+\u2022\s+", item) if len(item) > 60 or ";" in item else [item]
        for p in parts:
            p = clean(p).strip(".-– ")
            if 2 <= len(p) <= 120 and p.lower() not in {x.lower() for x in out}:
                out.append(p)
    return out


def parse_profile(html: str, url: str, dept: str) -> dict:
    soup = BeautifulSoup(html, "lxml")
    heading = soup.find("h3", class_="page_heading")
    name = clean(heading.get_text()) if heading else ""
    designation = _labelled_value(soup, "Designation")
    email_raw = _labelled_value(soup, "Email")
    emails = sorted({e.lower() for e in EMAIL_RE.findall(email_raw)})
    official = [e for e in emails if e.endswith("aust.edu")]
    links = {"google_scholar": None, "scopus": None, "orcid": None, "researchgate": None, "other": []}
    social = soup.find("div", class_="social-profile")
    if social:
        for a in social.find_all("a", href=True):
            href = a["href"].strip()
            if "scholar.google" in href:
                links["google_scholar"] = href
            elif "scopus.com" in href:
                links["scopus"] = href
            elif "orcid.org" in href:
                links["orcid"] = href
            elif "researchgate" in href:
                links["researchgate"] = href
            elif href.startswith("http"):
                links["other"].append(href)
    orcid = None
    if links["orcid"]:
        m = re.search(r"(\d{4}-\d{4}-\d{4}-\d{3}[\dX])", links["orcid"])
        orcid = m.group(1) if m else None
    photo = soup.find("img", class_="faculty_image")
    interests_raw = _section_items(soup, "research")
    return {
        "id": faculty_id_from_url(url, dept),
        "name": name,
        "department": dept,
        "designation": designation,
        "email": official[0] if official else (emails[0] if emails else None),
        "emails": emails,
        "profile_url": url,
        "photo_url": urljoin("https:", photo["src"]) if photo and photo.get("src") else None,
        "research_interests": split_interests(interests_raw),
        "education": _section_items(soup, "educational"),
        "achievements": _section_items(soup, "achievements"),
        "external_profiles": links,
        "orcid": orcid,
        "source": "aust_official",
        "collected_at": now_iso(),
        "_publications": parse_profile_publications(soup, url),
    }


def scrape_department(client: HttpClient, dept: str, directory_urls: list[str]) -> tuple[list[dict], dict]:
    """Return (profiles, report). Raises nothing; failures are reported."""
    report = {"department": dept, "directory_ok": False, "profiles_found": 0, "profiles_ok": 0, "profile_errors": []}
    profile_urls: list[str] = []
    any_ok = False
    for durl in directory_urls:
        try:
            page = client.get(durl)
            any_ok = True
            profile_urls += [u for u in profile_links_from_directory(page.text) if u not in profile_urls]
        except FetchError as exc:
            log.error("directory failed %s: %s", durl, exc)
            report["profile_errors"].append({"url": durl, "error": str(exc)})
    report["directory_ok"] = any_ok
    report["profiles_found"] = len(profile_urls)
    profiles = []
    for purl in profile_urls:
        try:
            page = client.get(purl)
            prof = parse_profile(page.text, purl, dept)
            if not prof["name"]:
                raise ValueError("profile without name")
            profiles.append(prof)
            report["profiles_ok"] += 1
        except (FetchError, ValueError) as exc:
            log.error("profile failed %s: %s", purl, exc)
            report["profile_errors"].append({"url": purl, "error": str(exc), "faculty_id": faculty_id_from_url(purl, dept)})
    return profiles, report
