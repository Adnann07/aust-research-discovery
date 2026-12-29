"""Scrape AUST Internal Research Grant (AIRG) and AUST Student Research Grant (ASRG) projects."""
from __future__ import annotations

import logging
import re
from datetime import datetime

from bs4 import BeautifulSoup, NavigableString, Tag

import scraper_config as cfg
from http_client import FetchError, HttpClient
from text_utils import EMAIL_RE, PHONE_RE, clean, now_iso

log = logging.getLogger("airg")

ROUND_RE = re.compile(r"Round\s*#\s*(\d+)\s*\(([^)]+)\)", re.IGNORECASE)


def normalize_project_id(raw: str) -> str:
    return re.sub(r"\s+", "", clean(raw)).upper()


def _lines(td: Tag) -> list[list[str]]:
    """Split an investigator cell into person blocks (separated by blank lines) of text lines."""
    blocks: list[list[str]] = [[]]
    current = ""
    for node in td.descendants:
        if isinstance(node, Tag) and node.name in ("br",):
            if current.strip():
                blocks[-1].append(clean(current))
                current = ""
            elif blocks[-1]:
                blocks.append([])
        elif isinstance(node, Tag) and node.name == "p":
            if current.strip():
                blocks[-1].append(clean(current))
                current = ""
            if blocks[-1]:
                blocks.append([])
        elif isinstance(node, NavigableString):
            current += str(node)
    if current.strip():
        blocks[-1].append(clean(current))
    return [b for b in blocks if b]


def _dept_from_text(text: str) -> str | None:
    upper = text.upper()
    external = re.search(r"UNIVERSITY|INSTITUTE|COUNCIL|LTD|LIMITED|COMPANY|BUET|KUET|RUET|CUET", upper) and "AHSANULLAH" not in upper
    if "AUST" not in upper and (external or "DEPARTMENT" not in upper and "DEPT" not in upper):
        return None
    m = re.search(r"\b(CSE|EEE|CE|Civil|Arch(?:itecture)?|MPE|IPE|ME|TE|Textile|A&S|Arts|SoB|Business|Education)\b", text, re.IGNORECASE)
    if not m:
        return None
    key = m.group(1).upper()
    key = {"ARTS": "AS", "CIVIL": "CE", "ARCHITECTURE": "ARCH", "TEXTILE": "TE", "EDUCATION": "ED"}.get(key, key)
    return cfg.DEPT_ALIASES.get(key)


def parse_person(lines: list[str], role: str) -> dict | None:
    """Turn the text lines describing one investigator into a structured record (phones dropped)."""
    flat: list[str] = []
    for ln in lines:
        flat += [clean(x) for x in (ln.split(",") if len(lines) == 1 else [ln]) if clean(x)]
    label_role = role
    if flat and re.match(r"^(PI|PM|Co-?PI)\s*:?\s*$", flat[0], re.IGNORECASE):
        label_role = {"PI": "pi", "PM": "project_mentor"}.get(flat[0].rstrip(":").upper(), "co_pi")
        flat = flat[1:]
    if flat:
        m = re.match(r"^(PI|PM)\s*:\s*(.+)$", flat[0], re.IGNORECASE)
        if m:
            label_role = "pi" if m.group(1).upper() == "PI" else "project_mentor"
            flat[0] = m.group(2)
    flat = [clean(x).strip(" ,;") for x in flat]
    flat = [x for x in flat if x and not PHONE_RE.match(x) and not re.fullmatch(r"PI-?", x)]
    flat = [re.sub(r"^PI\s*-\s*", "", x) for x in flat]
    if not flat:
        return None
    emails = [e.lower() for x in flat for e in EMAIL_RE.findall(x)]
    text_lines = [x for x in flat if not EMAIL_RE.search(x)]
    if not text_lines:
        return None
    name = text_lines[0]
    designation = text_lines[1] if len(text_lines) > 1 else None
    affiliation = " ".join(text_lines[2:]) if len(text_lines) > 2 else None
    joined = " ".join(text_lines[1:])
    email = emails[0] if emails else None
    dept = _dept_from_text(joined)
    is_student = bool(re.search(r"\b(year|semester|student|program)\b", joined, re.IGNORECASE)) and "Professor" not in joined
    is_aust = dept is not None or "AUST" in joined.upper() or bool(email and email.endswith("aust.edu"))
    return {
        "name": name,
        "role": label_role,
        "designation": designation,
        "affiliation": affiliation,
        "department": dept,
        "is_aust": is_aust,
        "is_student": is_student,
        # Only keep AUST faculty emails (used for profile matching); student/external emails are dropped.
        "email": email if (email and email.endswith("aust.edu") and not is_student) else None,
        "faculty_id": None,
    }


def _details(button: Tag | None) -> dict:
    if button is None or not button.get("data-details"):
        return {}
    soup = BeautifulSoup(button["data-details"], "lxml")
    text_parts = [clean(p.get_text(" ")) for p in soup.find_all(["p", "li"])]
    awarded = None
    outcomes: list[str] = []
    in_outcomes = False
    for t in text_parts:
        if t.lower().startswith("project awarded"):
            awarded = clean(t.split(":", 1)[-1])
            continue
        if t.lower().startswith("expected research outcomes"):
            in_outcomes = True
            rest = clean(t.split(":", 1)[-1])
            if rest:
                outcomes.append(rest)
            continue
        if in_outcomes and t and not PHONE_RE.match(t) and not EMAIL_RE.search(t):
            outcomes.append(t)
    return {"awarded": awarded, "expected_outcomes": outcomes}


def _parse_date(text: str | None) -> str | None:
    if not text:
        return None
    for fmt in ("%d %B %Y", "%d %b %Y", "%B %Y", "%B, %Y"):
        try:
            return datetime.strptime(clean(text), fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _duration_months(text: str) -> int | None:
    m = re.search(r"(\d+(?:\.\d+)?)\s*(year|month)", text or "", re.IGNORECASE)
    if not m:
        return None
    n = float(m.group(1))
    return int(round(n * 12)) if m.group(2).lower().startswith("year") else int(n)


def parse_projects_page(html: str, source_url: str, grant_type: str) -> list[dict]:
    soup = BeautifulSoup(html, "lxml")
    projects = []
    for table in soup.find_all("table"):
        heading = table.find_previous(string=ROUND_RE)
        round_no, round_label = None, None
        if heading:
            m = ROUND_RE.search(heading)
            round_no, round_label = int(m.group(1)), clean(m.group(2))
        headers = [clean(th.get_text()).lower() for th in table.find_all("th")]
        idx = {h: i for i, h in enumerate(headers)}

        def col(name: str) -> int | None:
            for h, i in idx.items():
                if name in h:
                    return i
            return None

        for tr in table.select("tbody tr"):
            tds = tr.find_all("td")
            if len(tds) < 5:
                continue
            pid_raw = clean(tds[col("project id") or 1].get_text(" "))
            title_td = tds[col("title") or 2]
            button = title_td.find("button")
            title = clean(title_td.get_text(" "))
            if not pid_raw or not title:
                continue
            people = []
            pi_td = tds[col("pi") or 3]
            for block in _lines(pi_td):
                p = parse_person(block, "pi")
                if p:
                    people.append(p)
            copi_i = col("co-pi")
            if copi_i is not None:
                for block in _lines(tds[copi_i]):
                    p = parse_person(block, "co_pi")
                    if p:
                        people.append(p)
            # ASRG: a single PI cell can contain both PI (student) and PM (faculty) blocks.
            if grant_type == "ASRG":
                for p in people:
                    if p["role"] == "co_pi" and p["is_student"]:
                        p["role"] = "student_member"
            duration = clean(tds[col("duration")].get_text(" ")) if col("duration") is not None else ""
            budget = clean(tds[col("budget")].get_text(" ")) if col("budget") is not None else ""
            awarded_cell = clean(tds[col("awarded")].get_text(" ")) if col("awarded") is not None else None
            details = _details(button)
            awarded = _parse_date(details.get("awarded") or awarded_cell)
            pid = normalize_project_id(pid_raw)
            dept_m = re.search(r"/([A-Z&]+)/", pid)
            year_m = re.search(r"/(20\d{2})/", pid)
            depts = sorted({p["department"] for p in people if p.get("department")} | ({cfg.DEPT_ALIASES.get(dept_m.group(1))} if dept_m and cfg.DEPT_ALIASES.get(dept_m.group(1)) else set()))
            budget_num = None
            try:
                budget_num = float(re.sub(r"[^\d.]", "", budget)) if re.search(r"\d", budget) else None
            except ValueError:
                budget_num = None
            projects.append({
                "id": pid,
                "project_id": pid,
                "grant_type": grant_type,
                "title": title,
                "round": round_no,
                "round_label": round_label,
                "year": int(year_m.group(1)) if year_m else None,
                "awarded_date": awarded,
                "duration": duration or None,
                "duration_months": _duration_months(duration),
                "budget": budget or None,
                "budget_bdt": budget_num,
                "departments": depts,
                "investigators": people,
                "description": " ".join(details.get("expected_outcomes", [])) or None,
                "expected_outcomes": details.get("expected_outcomes", []),
                "source": "aust_rpo",
                "source_url": source_url,
                "collected_at": now_iso(),
            })
    return projects


def scrape_projects(client: HttpClient) -> tuple[list[dict], dict]:
    report: dict = {"sources": {}}
    projects: list[dict] = []
    for grant, url in (("AIRG", cfg.AIRG_URL), ("ASRG", cfg.ASRG_URL)):
        try:
            page = client.get(url)
            items = parse_projects_page(page.text, url, grant)
            projects += items
            report["sources"][grant] = {"ok": True, "records": len(items)}
        except FetchError as exc:
            log.error("project source failed %s: %s", url, exc)
            report["sources"][grant] = {"ok": False, "error": str(exc)}
    seen = set()
    unique = []
    for p in projects:
        if p["id"] in seen:
            log.warning("duplicate project id %s", p["id"])
            continue
        seen.add(p["id"])
        unique.append(p)
    return unique, report


def project_status(project: dict, today: datetime | None = None) -> str:
    """Infer status only from the awarded date + stated duration; otherwise 'unknown'."""
    today = today or datetime.utcnow()
    if not project.get("awarded_date") or not project.get("duration_months"):
        return "unknown"
    start = datetime.fromisoformat(project["awarded_date"])
    months = project["duration_months"]
    end_month = start.month - 1 + months
    end = start.replace(year=start.year + end_month // 12, month=end_month % 12 + 1, day=min(start.day, 28))
    return "within_award_period" if today < end else "award_period_ended"
