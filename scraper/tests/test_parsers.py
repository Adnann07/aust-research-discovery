from bs4 import BeautifulSoup

from pathlib import Path

FIXTURES = Path(__file__).parent / "fixtures"
from scrape_airg import normalize_project_id, parse_person, parse_projects_page, project_status
from scrape_faculty import faculty_id_from_url, parse_profile, profile_links_from_directory
from discover_departments import _dept_code
from text_utils import extract_doi, name_key, title_key


def read(name):
    return (FIXTURES / name).read_text(encoding="utf-8")


def test_directory_discovery_codes():
    assert _dept_code("cse", None) == "CSE"
    assert _dept_code("mpe", "_ipe") == "IPE"
    assert _dept_code("mpe", "_me") == "ME"


def test_faculty_directory_extraction():
    links = profile_links_from_directory(read("cse_faculty_members.html"))
    assert len(links) >= 40
    assert all(l.startswith("https://aust.edu/cse/faculty_member/") for l in links)
    assert len(links) == len(set(links)), "duplicate profile links"


def test_ipe_directory_uses_suffix_profile_urls():
    links = profile_links_from_directory(read("dir_mpe_faculty_members_ipe.html"))
    assert links and all("/mpe/faculty_member_ipe/" in l for l in links)


def test_directory_without_profiles_returns_empty():
    assert profile_links_from_directory(read("dir_ed_faculty_members.html")) == []


def test_profile_visit_parses_real_page():
    url = "https://aust.edu/cse/faculty_member/example_profile"
    p = parse_profile(read("p1.html"), url, "CSE")
    assert p["name"] and len(p["name"]) > 3
    assert p["designation"]
    assert p["department"] == "CSE" and p["profile_url"] == url
    assert isinstance(p["research_interests"], list)
    assert p["_publications"], "profile publications should be parsed"
    for pub in p["_publications"]:
        assert pub["title"] and pub["source"] == "aust_profile" and pub["source_url"] == url


def test_faculty_id_is_stable():
    a = faculty_id_from_url("https://aust.edu/cse/faculty_member/john_doe", "CSE")
    b = faculty_id_from_url("https://aust.edu/cse/faculty_member/john_doe/", "CSE")
    assert a == b == "cse-john-doe"


def test_asrg_extraction():
    projects = parse_projects_page(read("asrg.html"), "https://aust.edu/rpo/asrg_projects", "ASRG")
    assert len(projects) >= 20
    ids = [p["id"] for p in projects]
    assert len(ids) == len(set(ids))
    for p in projects:
        assert p["title"] and p["source_url"].endswith("asrg_projects")
        assert p["investigators"], f"{p['id']} has no investigators"


def test_parse_person_external_affiliation_not_aust():
    person = parse_person(["Dr. Jane Roe", "Professor", "Department of CSE, University of Dhaka"], "Co-PI")
    assert person and person["is_aust"] is False
    person = parse_person(["Dr. A. Rahman", "Associate Professor", "Dept. of EEE, AUST", "rahman.eee@aust.edu"], "PI")
    assert person and person["is_aust"] is True and person["email"] == "rahman.eee@aust.edu"


def test_project_status_only_from_dates():
    assert project_status({"awarded_date": None, "duration_months": 12}) == "unknown"
    assert project_status({"awarded_date": "2020-01-01", "duration_months": 12}) == "award_period_ended"


def test_normalize_project_id():
    assert normalize_project_id(" ARP/2022/ EEE/03/09 ") == "ARP/2022/EEE/03/09"


def test_rpo_publication_table_present():
    soup = BeautifulSoup(read("rpo_publications.html"), "lxml")
    assert len(soup.select("table tr")) > 50


def test_text_utils():
    assert name_key("Dr. Md. Ahmed") == name_key("Mohammad Ahmed")
    assert title_key("Deep Learning: A Survey.") == title_key("deep learning a survey")
    assert extract_doi("https://doi.org/10.1109/ABC.2020.123") == "10.1109/abc.2020.123"
