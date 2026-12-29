import json

import scraper_config as cfg
from detect_changes import content_hash, diff
from export_json import load_previous, write_atomic
from extract_keywords import build_keyword_index, extract
from normalize_data import FacultyIndex, link_projects, merge_publications
from validate_data import validate


def fac(i, name, dept="CSE", interests=None, email=None):
    return {"id": f"f{i}", "name": name, "department": dept, "profile_url": f"https://aust.edu/x/{i}", "source": "aust_official",
            "email": email, "research_interests": interests or [], "publication_ids": [], "project_ids": []}


def test_keyword_extraction_synonyms_and_parents():
    k = extract("A CNN approach for object detection", include_ancestors=True)
    assert "cv" in k and k["cv"] == "explicit"
    assert k.get("ml") == "inferred_parent" and "ai" in k


def test_duplicate_publications_merge_and_no_name_only_links():
    faculty = [fac(1, "Md. Ahmed Hossain"), fac(2, "Rina Akter", "EEE")]
    idx = FacultyIndex(faculty)
    entries = [
        ("f1", {"title": "Solar Energy Forecasting with LSTM", "year": 2022, "source": "aust_profile", "source_url": "u1"}),
        ("f1", {"title": "Solar energy forecasting with LSTM.", "year": 2022, "doi": "10.1/x", "source": "openalex", "source_url": "u2"}),
        (None, {"title": "Unrelated paper by someone named similar", "authors": ["Ahmed Hossaini"], "source": "aust_rpo", "source_url": "u3"}),
    ]
    pubs, _ = merge_publications(entries, idx, {f["id"]: f for f in faculty}, set(), {})
    titles = {p["title"]: p for p in pubs}
    assert len([p for p in pubs if "Solar" in p["title"]]) == 1
    solar = next(p for p in pubs if "Solar" in p["title"])
    assert solar["verification"] == "official" and solar["doi"] == "10.1/x" and solar["faculty_ids"] == ["f1"]
    assert titles["Unrelated paper by someone named similar"]["faculty_ids"] == []


def test_project_investigator_matching_by_email_and_ambiguity():
    faculty = [fac(1, "A. Karim", email="karim@aust.edu"), fac(2, "Nusrat Jahan", "CSE"), fac(3, "Nusrat Jahan", "EEE")]
    projects = [{"id": "P1", "investigators": [
        {"name": "Dr. Abdul Karim", "email": "karim@aust.edu", "is_aust": True, "role": "PI"},
        {"name": "Nusrat Jahan", "is_aust": True, "role": "Co-PI"},
        {"name": "External Person", "is_aust": False, "role": "Co-PI"}]}]
    review = link_projects(projects, FacultyIndex(faculty))
    assert projects[0]["faculty_ids"] == ["f1"]
    assert any(r["reason"] == "ambiguous" for r in review)


def test_change_detection():
    old = [{"id": "a", "v": 1}, {"id": "b", "v": 1}]
    for r in old:
        r["content_hash"] = content_hash(r)
        r["last_changed_at"] = "2020"
    new = [{"id": "a", "v": 1}, {"id": "b", "v": 2}, {"id": "c", "v": 1}]
    out, ch = diff(old, new, "2026")
    assert ch["added"] == ["c"] and ch["modified"] == ["b"] and ch["unchanged"] == 1 and ch["removed"] == []
    assert next(r for r in out if r["id"] == "a")["last_changed_at"] == "2020"
    _, ch2 = diff(out, [{"id": "a", "v": 1}], "2027")
    assert sorted(ch2["removed"]) == ["b", "c"]


def _datasets(n_fac):
    faculty = [fac(i, f"Person {i}", interests=["machine learning"]) for i in range(n_fac)]
    pubs, projects = [], []
    kws, rels = build_keyword_index(faculty, pubs, projects)
    return {"faculty": faculty, "publications": pubs, "airg_projects": projects, "departments": [{"id": "CSE", "name": "CSE"}],
            "research_keywords": kws, "research_relationships": rels}


def test_validation_blocks_mass_deletion():
    prev = _datasets(100)
    assert validate(prev) == []
    cur = _datasets(60)
    errs = validate(cur, prev)
    assert any("mass deletion" in e for e in errs)


def test_validation_blocks_broken_references():
    d = _datasets(60)
    d["publications"] = [{"id": "p", "title": "x", "sources": ["aust_profile"], "faculty_ids": ["missing"], "verification": "official"}]
    assert any("unknown faculty" in e for e in validate(d))


def test_failed_run_preserves_previous_files(tmp_path, monkeypatch):
    target = tmp_path / "data"
    staging = tmp_path / "staging"
    write_atomic({"faculty": [{"id": "keep"}]}, target, staging)
    before = (target / "faculty.json").read_text()

    class Boom(dict):
        def items(self):
            raise RuntimeError("source failure")
    try:
        write_atomic(Boom(), target, staging)
    except RuntimeError:
        pass
    assert (target / "faculty.json").read_text() == before
    monkeypatch.setattr(cfg, "DATASET_FILES", ["faculty.json"])
    assert load_previous(target)["faculty"] == [{"id": "keep"}]
    assert json.loads(before) == [{"id": "keep"}]
