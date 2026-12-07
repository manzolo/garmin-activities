"""Scan a folder of .fit files (and .zip archives of them), cache what was parsed."""

from __future__ import annotations

import hashlib
import json
import os
import threading
import zipfile
from pathlib import Path

from .fitparse import FitError, parse_fit

MIN_DURATION_S = 30  # shorter than this is a button pressed by mistake


class Store:
    def __init__(self, data_dir: str | Path, cache_dir: str | Path, tz: str = "Europe/Rome"):
        self.data_dir = Path(data_dir)
        self.cache_dir = Path(cache_dir)
        self.tz = tz
        self.lock = threading.Lock()
        self.activities: dict[str, dict] = {}
        self.errors: dict[str, str] = {}
        self.duplicates = 0
        self.scanning = False
        self.done = 0
        self.total = 0
        (self.cache_dir / "tracks").mkdir(parents=True, exist_ok=True)
        self.index_path = self.cache_dir / "index.json"
        self.index = self._load_index()
        # Show what is already cached at once, even before (or without) the data folder.
        for entry in self.index.values():
            if entry.get("summary"):
                self._add(entry["summary"])

    def _load_index(self) -> dict:
        try:
            return json.loads(self.index_path.read_text())
        except (OSError, ValueError):
            return {}

    def _save_index(self) -> None:
        tmp = self.index_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.index))
        tmp.replace(self.index_path)

    def _sources(self, errors: dict):
        """Yield (key, signature, loader) for every .fit, loose or inside a .zip."""
        if not self.data_dir.is_dir():
            return
        for root, _dirs, files in os.walk(self.data_dir):
            for name in sorted(files):
                path = Path(root) / name
                rel = path.relative_to(self.data_dir).as_posix()
                low = name.lower()
                if not low.endswith((".fit", ".zip")):
                    continue
                # content hash: a file rewritten with the same size and date must be read again
                sig = hashlib.sha1(path.read_bytes()).hexdigest()
                if low.endswith(".fit"):
                    yield rel, sig, path.read_bytes
                elif low.endswith(".zip"):
                    try:
                        with zipfile.ZipFile(path) as zf:
                            members = [m for m in zf.namelist() if m.lower().endswith(".fit")]
                    except zipfile.BadZipFile:
                        errors[rel] = "zip illeggibile"
                        continue
                    for m in sorted(members):
                        yield f"{rel}::{m}", sig, (lambda p=path, m=m: zipfile.ZipFile(p).read(m))

    def _add(self, summary: dict) -> None:
        if summary["duration_s"] < MIN_DURATION_S and not summary["has_track"]:
            return
        if summary["id"] in self.activities:
            self.duplicates += 1
            return
        self.activities[summary["id"]] = summary

    def scan(self) -> None:
        with self.lock:
            if self.scanning:
                return
            self.scanning = True
        try:
            errors: dict[str, str] = {}
            sources = list(self._sources(errors))
            self.total, self.done = len(sources), 0
            activities, dup = {}, 0
            seen = set()
            for key, sig, load in sources:
                entry = self.index.get(key)
                if not entry or entry.get("sig") != sig:
                    try:
                        parsed = parse_fit(load(), self.tz)
                        sid = parsed["summary"]["id"]
                        (self.cache_dir / "tracks" / f"{sid}.json").write_text(
                            json.dumps({"track": parsed["track"], "series": parsed["series"]}))
                        entry = {"sig": sig, "summary": parsed["summary"]}
                    except (FitError, OSError, zipfile.BadZipFile, KeyError) as exc:
                        entry = {"sig": sig, "error": str(exc)}
                    self.index[key] = entry
                seen.add(key)
                if "error" in entry:
                    errors[key] = entry["error"]
                else:
                    s = entry["summary"]
                    if not (s["duration_s"] < MIN_DURATION_S and not s["has_track"]):
                        if s["id"] in activities:
                            dup += 1
                        else:
                            activities[s["id"]] = s
                self.done += 1
            if sources:  # an unmounted disk must not wipe the cache
                self.index = {k: v for k, v in self.index.items() if k in seen}
                self.activities, self.errors, self.duplicates = activities, errors, dup
            self._save_index()
        finally:
            self.scanning = False

    def listing(self) -> list[dict]:
        return sorted(self.activities.values(), key=lambda s: s["id"])

    def detail(self, activity_id: str) -> dict | None:
        summary = self.activities.get(activity_id)
        if summary is None:
            return None
        try:
            extra = json.loads((self.cache_dir / "tracks" / f"{activity_id}.json").read_text())
        except (OSError, ValueError):
            extra = {"track": [], "series": {}}
        ordered = self.listing()
        pos = next(i for i, s in enumerate(ordered) if s["id"] == activity_id)
        return {
            **summary,
            **extra,
            "prev": ordered[pos - 1]["id"] if pos > 0 else None,
            "next": ordered[pos + 1]["id"] if pos + 1 < len(ordered) else None,
        }
