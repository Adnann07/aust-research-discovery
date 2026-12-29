"""Record-level change detection between the previous and the newly generated datasets."""
from __future__ import annotations

import hashlib
import json

VOLATILE = {"collected_at", "first_collected_at", "last_changed_at", "content_hash"}


def content_hash(record: dict) -> str:
    stable = {k: v for k, v in record.items() if k not in VOLATILE}
    return hashlib.sha1(json.dumps(stable, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def diff(previous: list[dict], current: list[dict], now: str) -> tuple[list[dict], dict]:
    """Stamp timestamps on current records (keeping old ones for unchanged records) and summarise changes."""
    prev = {r["id"]: r for r in previous}
    added, modified, unchanged = [], [], 0
    out = []
    for rec in current:
        h = content_hash(rec)
        old = prev.get(rec["id"])
        if old is None:
            rec.update(first_collected_at=now, last_changed_at=now, collected_at=now, content_hash=h)
            added.append(rec["id"])
        elif old.get("content_hash") == h:
            rec.update(first_collected_at=old.get("first_collected_at", now), last_changed_at=old.get("last_changed_at", now), collected_at=old.get("collected_at", now), content_hash=h)
            unchanged += 1
        else:
            rec.update(first_collected_at=old.get("first_collected_at", now), last_changed_at=now, collected_at=now, content_hash=h)
            modified.append(rec["id"])
        out.append(rec)
    removed = sorted(set(prev) - {r["id"] for r in current})
    return out, {"added": added, "modified": modified, "removed": removed, "unchanged": unchanged}
