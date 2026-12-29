"""Polite HTTP client: robots.txt, per-host rate limiting, retries, disk cache."""
from __future__ import annotations

import hashlib
import json
import re
import logging
import time
import urllib.robotparser
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

import requests

import scraper_config as cfg

log = logging.getLogger("http")


def redact(url: str) -> str:
    return re.sub(r"(?i)([?&](?:api_key|apikey|key|token)=)[^&]+", r"\1REDACTED", url)


class FetchError(Exception):
    """Raised when a resource could not be fetched (network/HTTP failure)."""


@dataclass
class Response:
    url: str
    status: int
    text: str
    from_cache: bool


class HttpClient:
    def __init__(self, cache_dir: Path = cfg.CACHE_DIR, offline: bool = False):
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": cfg.USER_AGENT, "Accept-Language": "en"})
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.offline = offline
        self._last_request: dict[str, float] = {}
        self._robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}
        self.stats = {"requests": 0, "cache_hits": 0, "errors": 0}
        self.request_counts: dict[str, int] = {}

    # ------------------------------------------------------------------ utils
    def _cache_path(self, key: str) -> Path:
        digest = hashlib.sha256(key.encode()).hexdigest()
        return self.cache_dir / digest[:2] / f"{digest}.json"

    def _read_cache(self, key: str, ttl_hours: float) -> Response | None:
        path = self._cache_path(key)
        if not path.exists():
            return None
        try:
            data = json.loads(path.read_text())
        except (OSError, json.JSONDecodeError):
            return None
        age_h = (time.time() - data.get("fetched_at", 0)) / 3600
        if not self.offline and age_h > ttl_hours:
            return None
        self.stats["cache_hits"] += 1
        return Response(data["url"], data["status"], data["text"], True)

    def _write_cache(self, key: str, resp: Response) -> None:
        path = self._cache_path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"url": redact(resp.url), "status": resp.status, "text": resp.text, "fetched_at": time.time()}))

    def _allowed(self, url: str) -> bool:
        parsed = urlparse(url)
        host = f"{parsed.scheme}://{parsed.netloc}"
        if host not in self._robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                r = self.session.get(f"{host}/robots.txt", timeout=cfg.REQUEST_TIMEOUT)
                if r.status_code == 200:
                    rp.parse(r.text.splitlines())
                else:
                    rp.parse([])
                self._robots[host] = rp
            except requests.RequestException:
                self._robots[host] = None  # unknown -> allow but stay conservative
        rp = self._robots[host]
        return True if rp is None else rp.can_fetch(cfg.USER_AGENT, url)

    def _throttle(self, host: str) -> None:
        delay = cfg.HOST_DELAY.get(host, 1.0)
        last = self._last_request.get(host, 0.0)
        wait = delay - (time.time() - last)
        if wait > 0:
            time.sleep(wait)
        self._last_request[host] = time.time()

    # ------------------------------------------------------------------- api
    def get(
        self,
        url: str,
        *,
        params: dict | None = None,
        headers: dict | None = None,
        ttl_hours: float = cfg.CACHE_TTL_HOURS,
        check_robots: bool = True,
        allow_404: bool = False,
    ) -> Response:
        key = url + ("?" + json.dumps(params, sort_keys=True) if params else "")
        cached = self._read_cache(key, ttl_hours)
        if cached is not None:
            return cached
        if self.offline:
            raise FetchError(f"offline and not cached: {url}")
        if check_robots and not self._allowed(url):
            raise FetchError(f"disallowed by robots.txt: {url}")
        host = urlparse(url).netloc
        last_exc: Exception | None = None
        for attempt in range(1, cfg.MAX_RETRIES + 1):
            self._throttle(host)
            try:
                self.stats["requests"] += 1
                self.request_counts[host] = self.request_counts.get(host, 0) + 1
                r = self.session.get(url, params=params, headers=headers, timeout=cfg.REQUEST_TIMEOUT)
                if r.status_code == 404 and allow_404:
                    resp = Response(r.url, 404, "", False)
                    return resp
                if r.status_code == 429 or r.status_code >= 500:
                    raise FetchError(f"HTTP {r.status_code} for {url}")
                if r.status_code >= 400:
                    raise FetchError(f"HTTP {r.status_code} for {redact(r.url)[:300]}: {r.text[:200]}")
                r.encoding = r.encoding or "utf-8"
                resp = Response(r.url, r.status_code, r.text, False)
                self._write_cache(key, resp)
                return resp
            except (requests.RequestException, FetchError) as exc:
                last_exc = exc
                if isinstance(exc, FetchError) and "HTTP 4" in str(exc) and "429" not in str(exc):
                    break
                log.warning("attempt %s/%s failed for %s: %s", attempt, cfg.MAX_RETRIES, url, exc)
                time.sleep(cfg.BACKOFF_SECONDS * attempt)
        self.stats["errors"] += 1
        raise FetchError(str(last_exc))

    def get_json(self, url: str, **kwargs) -> dict:
        resp = self.get(url, check_robots=False, **kwargs)
        if resp.status == 404:
            return {}
        return json.loads(resp.text)
