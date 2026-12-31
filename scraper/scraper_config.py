"""Central configuration for the AUST research data pipeline."""
from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRAPER_DIR = ROOT_DIR / "scraper"
DATA_DIR = ROOT_DIR / "public" / "data"
STAGING_DIR = SCRAPER_DIR / ".staging"
CACHE_DIR = Path(os.environ.get("SCRAPER_CACHE_DIR", SCRAPER_DIR / ".cache"))
LOG_DIR = SCRAPER_DIR / "logs"
MANUAL_DIR = SCRAPER_DIR / "manual"

BASE_URL = "https://aust.edu"
SITEMAP_URL = f"{BASE_URL}/sitemap.xml"
AIRG_URL = f"{BASE_URL}/rpo/airg_projects"
ASRG_URL = f"{BASE_URL}/rpo/asrg_projects"
RPO_PUBLICATIONS_URL = f"{BASE_URL}/rpo/publications"
RPO_URL = f"{BASE_URL}/rpo"

USER_AGENT = (
    "AUSTResearchDiscoveryBot/1.0 (+https://github.com/; academic research discovery; "
    "contact via repository issues)"
)
CONTACT_EMAIL = os.environ.get("SCRAPER_CONTACT_EMAIL", "")

REQUEST_TIMEOUT = 40
MAX_RETRIES = 3
BACKOFF_SECONDS = 3.0
# Minimum delay between two requests to the same host (seconds).
HOST_DELAY = {
    "aust.edu": float(os.environ.get("AUST_DELAY", "1.0")),
    "www.aust.edu": float(os.environ.get("AUST_DELAY", "1.0")),
    "api.openalex.org": 0.25,
    "api.crossref.org": 0.5,
    "api.semanticscholar.org": 3.5,
}
# How long a cached HTML page is considered fresh (hours). Weekly runs use a
# value below 7 days so every profile is re-verified once per sync.
CACHE_TTL_HOURS = float(os.environ.get("CACHE_TTL_HOURS", "144"))
API_CACHE_TTL_HOURS = float(os.environ.get("API_CACHE_TTL_HOURS", str(24 * 30)))

# Known starting points (verified against the official sitemap). Discovery adds
# anything else it finds.
KNOWN_DIRECTORIES = {
    "CSE": ["/cse/faculty_members"],
    "EEE": ["/eee/faculty_members"],
    "CE": ["/ce/faculty_members"],
    "ARCH": ["/arch/faculty_members"],
    "ME": ["/mpe/faculty_members_me"],
    "IPE": ["/mpe/faculty_members_ipe"],
    "TE": ["/te/faculty_members"],
    "AS": ["/as/faculty_members"],
    "SOB": ["/sob/faculty_members"],
    "ED": ["/ed/faculty_members"],
}

DEPARTMENTS = {
    "CSE": {"name": "Computer Science and Engineering", "faculty": "Faculty of Engineering", "home": "/cse"},
    "EEE": {"name": "Electrical and Electronic Engineering", "faculty": "Faculty of Engineering", "home": "/eee"},
    "CE": {"name": "Civil Engineering", "faculty": "Faculty of Engineering", "home": "/ce"},
    "ARCH": {"name": "Architecture", "faculty": "Faculty of Architecture and Planning", "home": "/arch"},
    "ME": {"name": "Mechanical Engineering (MPE)", "faculty": "Faculty of Engineering", "home": "/mpe"},
    "IPE": {"name": "Industrial and Production Engineering (MPE)", "faculty": "Faculty of Engineering", "home": "/mpe"},
    "TE": {"name": "Textile Engineering", "faculty": "Faculty of Engineering", "home": "/te"},
    "AS": {"name": "Arts and Sciences", "faculty": "Faculty of Arts and Sciences", "home": "/as"},
    "SOB": {"name": "School of Business", "faculty": "Faculty of Business and Social Sciences", "home": "/sob"},
    "ED": {"name": "Faculty of Education", "faculty": "Faculty of Education", "home": "/ed"},
}

# Department codes used inside AIRG / ASRG project IDs and investigator text.
DEPT_ALIASES = {
    "CSE": "CSE", "EEE": "EEE", "CE": "CE", "CIVIL": "CE", "ARCH": "ARCH", "ARCHITECTURE": "ARCH",
    "MPE": "ME", "ME": "ME", "IPE": "IPE", "TE": "TE", "TEX": "TE", "TEXTILE": "TE",
    "A&S": "AS", "AS": "AS", "SOB": "SOB", "BBA": "SOB", "BUSINESS": "SOB", "ED": "ED", "EDU": "ED",
}

OPENALEX_INSTITUTION_ID = "I135564639"  # Ahsanullah University of Science and Technology
OPENALEX_API_KEY = os.environ.get("OPENALEX_API_KEY", "")
ENABLE_OPENALEX = os.environ.get("ENABLE_OPENALEX", "1") == "1"
ENABLE_CROSSREF = os.environ.get("ENABLE_CROSSREF", "1") == "1"
ENABLE_SEMANTIC_SCHOLAR = os.environ.get("ENABLE_SEMANTIC_SCHOLAR", "0") == "1"
SEMANTIC_SCHOLAR_API_KEY = os.environ.get("SEMANTIC_SCHOLAR_API_KEY", "")
# Cap external lookups per run so a single sync stays polite and bounded.
MAX_OPENALEX_REQUESTS = int(os.environ.get("MAX_OPENALEX_REQUESTS", "95"))
MAX_CROSSREF_REQUESTS = int(os.environ.get("MAX_CROSSREF_REQUESTS", "600"))
MAX_SEMANTIC_SCHOLAR_REQUESTS = int(os.environ.get("MAX_SEMANTIC_SCHOLAR_REQUESTS", "100"))

# Safety thresholds for synchronisation.
MAX_FACULTY_DROP_RATIO = 0.15
MAX_PUBLICATION_DROP_RATIO = 0.15
MAX_PROJECT_DROP_RATIO = 0.10
MIN_FACULTY_RECORDS = 50

DATASET_FILES = [
    "departments.json",
    "faculty.json",
    "publications.json",
    "airg_projects.json",
    "research_keywords.json",
    "research_relationships.json",
    "dataset_metadata.json",
]
