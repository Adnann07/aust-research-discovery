"""Shared text normalisation helpers."""
from __future__ import annotations

import hashlib
import re
import unicodedata
from datetime import datetime, timezone

HONORIFICS = re.compile(
    r"^(?:(?:prof(?:essor)?|dr|engr|eng|mr|mrs|ms|miss|md\.?|mohd)\.?\s+)+", re.IGNORECASE
)
TITLE_PREFIX = re.compile(r"\b(prof|professor|dr|engr|mr|mrs|ms|miss)\b\.?", re.IGNORECASE)
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"^\+?[\d\s\-()]{7,}$")
DOI_RE = re.compile(r"10\.\d{4,9}/[^\s\"<>]+", re.IGNORECASE)


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def clean(text: str | None) -> str:
    if not text:
        return ""
    text = unicodedata.normalize("NFKC", text).replace("\xa0", " ")
    return re.sub(r"\s+", " ", text).strip()


def strip_honorifics(name: str) -> str:
    name = clean(name)
    name = TITLE_PREFIX.sub(" ", name)
    return clean(name.replace("..", "."))


def name_key(name: str) -> str:
    """Canonical comparison key for a person name (no titles, punctuation, 'md'/'mohammad' variants)."""
    n = strip_honorifics(name).lower()
    n = unicodedata.normalize("NFKD", n).encode("ascii", "ignore").decode()
    n = re.sub(r"[^a-z\s]", " ", n)
    tokens = [t for t in n.split() if t]
    canon = {"mohammad": "md", "mohammed": "md", "muhammad": "md", "mohd": "md", "mohamed": "md"}
    tokens = [canon.get(t, t) for t in tokens]
    # drop leading 'md' which is used inconsistently
    tokens = [t for t in tokens if t != "md"]
    return " ".join(tokens)


def title_key(title: str) -> str:
    t = unicodedata.normalize("NFKD", clean(title).lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "", t)


def stable_id(prefix: str, *parts: str, length: int = 12) -> str:
    digest = hashlib.sha1("|".join(parts).encode()).hexdigest()[:length]
    return f"{prefix}-{digest}"


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", clean(text).lower()).strip("-")


def extract_doi(text: str | None) -> str | None:
    if not text:
        return None
    m = DOI_RE.search(text)
    if not m:
        return None
    doi = re.split(r"[?#\s]", m.group(0))[0].rstrip(".,;)")
    return doi.lower()


def parse_year(text: str | None) -> int | None:
    if not text:
        return None
    years = [int(y) for y in re.findall(r"\b(19[5-9]\d|20[0-4]\d)\b", text)]
    return years[0] if years else None
