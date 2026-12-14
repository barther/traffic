#!/usr/bin/env python3
"""Build the public-data foundation of the site reconstruction.

    python3 scripts/site/build_site_data.py [--cache DIR] [--only STEP[,STEP...]] [--offline]

Downloads go to DIR/downloads (hashes in DIR/downloads/manifest.json), intermediate arrays to
DIR/work, analysis rasters to DIR/analysis and review images to DIR/review. The committed outputs go
to data/site and public/site. See scripts/site/README.md.
"""

from __future__ import annotations

import argparse
import importlib
import os
import sys
import tempfile
import time
from pathlib import Path

sys.dont_write_bytecode = True  # keep __pycache__ out of the repository
HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
sys.path.insert(0, str(HERE))

from site_fetch import Cache  # noqa: E402

STEPS = [
    ("lidar", "step_lidar"),
    ("terrain", "step_terrain"),
    ("rasters", "step_rasters"),
    ("osm", "step_osm"),
    ("naip", "step_naip"),
    ("structures", "step_structures"),
    ("registration", "step_registration"),
    ("pavement", "step_pavement"),
    ("review", "step_review"),
    ("sources", "step_sources"),
]


def main(argv=None):
    default_cache = os.environ.get("SWEETWATER_SITE_CACHE") or str(Path(tempfile.gettempdir()) / "sweetwater-site")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--cache", default=default_cache, help=f"cache directory outside the repository (default {default_cache})")
    ap.add_argument("--only", default="", help="comma-separated step names: " + ", ".join(s for s, _ in STEPS))
    args = ap.parse_args(argv)
    cache_root = Path(args.cache).resolve()
    if REPO in cache_root.parents or cache_root == REPO:
        ap.error("the cache directory must be outside the repository")
    cache = Cache(cache_root)
    cache.repo = REPO
    cache.data_dir = REPO / "data" / "site"
    cache.public_dir = REPO / "public" / "site"
    cache.data_dir.mkdir(parents=True, exist_ok=True)
    cache.public_dir.mkdir(parents=True, exist_ok=True)
    cache.expect(cache.data_dir / "sources.json")
    only = [s for s in args.only.split(",") if s]
    unknown = set(only) - {s for s, _ in STEPS}
    if unknown:
        ap.error(f"unknown step(s): {sorted(unknown)}")
    t0 = time.time()

    def log(msg):
        print(f"[{time.time() - t0:7.1f}s] {msg}", flush=True)

    for name, module in STEPS:
        if only and name not in only:
            continue
        log(f"== {name}")
        importlib.import_module(module).run(cache, log)
    for rel in cache.changed:
        if rel == "osm/map.osm.xml":
            continue  # its file hash changes on every download; step_osm compares the content hash and reports a real change
        log(f"NOTE {rel} differs from the copy the committed data was built from (a live source: OSM or the catalogue); review the new outputs")
    log("done")


if __name__ == "__main__":
    main()
