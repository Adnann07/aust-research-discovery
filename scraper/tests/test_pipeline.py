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


def test_related_topics_from_cooccurrence_excludes_hierarchy():
    from extract_keywords import related_by_cooccurrence
    from taxonomy import children_map

    rels = []
    for i in range(5):
        for k in ("cv", "healthcare_ai" , "ai"):
            rels.append({"keyword_id": k, "faculty_id": f"f{i}", "interests": ["x"], "publication_ids": [], "project_ids": []})
    rel = related_by_cooccurrence(rels, children_map())
    assert "ai" not in rel["cv"], "parents are not 'related'"
    assert set(rel["cv"]) <= {"healthcare_ai"}


def test_redact_api_key():
    from http_client import redact
    assert "secret" not in redact("https://api.openalex.org/works?filter=x&api_key=secret&page=2")


def test_skip_enrichment_carries_forward_openalex():
    from run_scraper import carry_forward_enrichment
    prev = {"faculty": [{"id": "f1", "openalex": {"author_id": "A1", "match_confidence": "orcid"}}],
            "publications": [
                {"id": "p1", "title": "Ext paper", "sources": ["openalex"], "faculty_ids": ["f1"], "source_urls": ["https://openalex.org/W1"]},
                {"id": "p2", "title": "Profile paper", "sources": ["aust_profile"], "doi": "10.1/x", "faculty_ids": ["f1"], "source_urls": ["u"]},
                {"id": "p3", "title": "Removed paper", "sources": ["aust_profile"], "doi": "10.1/y", "faculty_ids": ["f1"], "source_urls": ["u"]}]}
    matches, pairs = carry_forward_enrichment(prev, {"f1": [{"title": "Profile paper"}]})
    assert matches["f1"]["author_id"] == "A1"
    assert sorted(p["id"] for _, p in pairs) == ["p1", "p2"]


def test_carry_forward_drops_profile_links_removed_by_faculty():
    from run_scraper import carry_forward_enrichment
    prev = {"faculty": [{"id": "f1"}, {"id": "f2"}],
            "publications": [{"id": "p", "title": "Shared paper", "sources": ["aust_profile"], "doi": "10.1/x",
                              "keywords": ["blockchain"], "faculty_ids": ["f1", "f2"], "source_urls": ["u"]}]}
    _, pairs = carry_forward_enrichment(prev, {"f1": [{"title": "Shared paper"}], "f2": []})
    assert [fid for fid, _ in pairs] == ["f1"]
    assert pairs[0][1]["keywords_source"] == [] and pairs[0][1]["explicit_keyword_ids"] == ["blockchain"]
