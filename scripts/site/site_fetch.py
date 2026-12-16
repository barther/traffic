"""Cached downloads with a manifest of URL, retrieval time, size and SHA-256.

Every byte the pipeline uses comes through `Cache.fetch`. A file already in the cache is reused
only if its SHA-256 still matches the manifest, so a rerun against the same cache is deterministic
and a rerun against an empty cache records fresh hashes.
"""

from __future__ import annotations

import datetime as _dt
import hashlib
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

USER_AGENT = "sweetwater-site-data/1 (python-requests)"


def sha256_file(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class Cache:
    def __init__(self, root):
        self.root = Path(root)
        self.downloads = self.root / "downloads"
        self.work = self.root / "work"
        self.analysis = self.root / "analysis"
        self.review = self.root / "review"
        for d in (self.downloads, self.work, self.analysis, self.review):
            d.mkdir(parents=True, exist_ok=True)
        self.manifest_path = self.downloads / "manifest.json"
        self.manifest = json.loads(self.manifest_path.read_text()) if self.manifest_path.exists() else {}
        # requests.Session is not safe to share between threads (fetch_many downloads on several): one per thread.
        self._local = threading.local()
        self.expected = {}  # rel -> sha256 recorded in data/site/sources.json by the run that produced the committed data
        self.changed = []  # files whose content differs from that record

    @property
    def session(self):
        """This thread's HTTP session."""
        session = getattr(self._local, "session", None)
        if session is None:
            session = requests.Session()
            session.headers["User-Agent"] = USER_AGENT
            self._local.session = session
        return session

    def expect(self, records_path):
        """Load the hashes of the committed data set so that a fresh download can be compared with them."""
        if not Path(records_path).exists():
            return
        doc = json.loads(Path(records_path).read_text())
        for rec in doc.get("records", []):
            for f in rec.get("files", []):
                if f.get("cachePath") and f.get("sha256"):
                    self.expected[f["cachePath"]] = (f["sha256"], bool(rec.get("immutable")))

    def _check(self, rel):
        want = self.expected.get(rel)
        if want and self.manifest[rel]["sha256"] != want[0]:
            if want[1]:
                raise RuntimeError(f"{rel}: sha256 {self.manifest[rel]['sha256']} differs from the {want[0]} recorded in data/site/sources.json. "
                                   "This source is published as immutable; the download is corrupt or the archive changed. Nothing was regenerated.")
            if rel not in self.changed:
                self.changed.append(rel)

    def save_manifest(self):
        tmp = self.manifest_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.manifest, indent=1, sort_keys=True) + "\n")
        os.replace(tmp, self.manifest_path)

    def entry(self, rel):
        return self.manifest.get(rel)

    def record(self, rel, url, note=None):
        """Record a file written into downloads/ by some other reader (e.g. a COG window)."""
        path = self.downloads / rel
        self.manifest[rel] = {
            "url": url,
            "sha256": sha256_file(path),
            "bytes": path.stat().st_size,
            "retrieved": _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        if note:
            self.manifest[rel]["note"] = note
        self.save_manifest()
        self._check(rel)
        return path

    def have(self, rel):
        path = self.downloads / rel
        e = self.manifest.get(rel)
        return bool(e) and path.exists() and sha256_file(path) == e["sha256"]

    def fetch(self, rel, url, *, params=None, expect_sha256=None, retries=4, timeout=120, save=True):
        """Download `url` to downloads/`rel` unless a verified copy is cached. Returns the path."""
        path = self.downloads / rel
        if not self.have(rel):
            path.parent.mkdir(parents=True, exist_ok=True)
            last = None
            for attempt in range(retries):
                try:
                    r = self.session.get(url, params=params, timeout=timeout)
                except requests.RequestException as err:
                    last = err
                else:
                    if r.status_code in (403, 407):
                        r.raise_for_status()  # policy denial: do not retry
                    if r.status_code < 400:
                        data = r.content
                        break
                    # Retried on any other status; decided by the status, not by digits in the URL.
                    last = requests.HTTPError(f"{r.status_code} for {url}", response=r)
                time.sleep(2 + 3 * attempt)
            else:
                raise RuntimeError(f"could not fetch {url}: {last}")
            # A source published as immutable whose download does not match its record is refused before anything is
            # written: a corrupt file is neither cached nor entered in the manifest.
            got = sha256_bytes(data)
            want = self.expected.get(rel)
            if want and want[1] and got != want[0]:
                raise RuntimeError(f"{rel}: sha256 {got} differs from the {want[0]} recorded in data/site/sources.json. "
                                   "This source is published as immutable; the download is corrupt or the archive changed. Nothing was written.")
            tmp = path.with_name(path.name + ".part")
            tmp.write_bytes(data)
            os.replace(tmp, path)
            self.manifest[rel] = {
                "url": r.url if params else url,
                "sha256": got,
                "bytes": len(data),
                "retrieved": _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
            if r.headers.get("Last-Modified"):
                self.manifest[rel]["lastModified"] = r.headers["Last-Modified"]
            if save:
                self.save_manifest()
        self._check(rel)
        if expect_sha256 and self.manifest[rel]["sha256"] != expect_sha256:
            raise RuntimeError(
                f"{rel}: sha256 {self.manifest[rel]['sha256']} differs from the recorded {expect_sha256}; "
                "the source changed. Review the change before accepting new data."
            )
        return path

    def fetch_many(self, items, workers=4):
        """items: iterable of (rel, url). Downloads with a few workers; returns the paths in order."""
        items = list(items)

        def one(item):
            return self.fetch(item[0], item[1], save=False)

        with ThreadPoolExecutor(max_workers=workers) as pool:
            paths = list(pool.map(one, items))
        self.save_manifest()
        return paths
