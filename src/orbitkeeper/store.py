"""Stored tracking histories: history/<id>.csv under the data folder, one row per epoch."""

import os
from datetime import datetime
from pathlib import Path

import numpy as np

from orbitkeeper.orbit import height_km

HEADER = "epoch_utc,mean_motion_rev_day"
ORIGIN = datetime(2026, 1, 1)           # day zero for load()
HISTORY_START = datetime(2024, 6, 27)   # the first day downloaded
SETTLE_DAYS = 14                        # skipped after launch while the orbit settles


def history_path(folder, sat_id) -> Path:
    return Path(folder) / "history" / f"{sat_id}.csv"


def merge(folder, records) -> int:
    """Add Space-Track records to the histories.  Returns how many rows were new.

    A row already stored is never rewritten.  Records with no mean motion are skipped.
    """
    by_satellite = {}
    for r in records:
        if not r["MEAN_MOTION"]:
            continue
        # One spelling per instant, so the same epoch can't be stored twice.
        epoch = datetime.fromisoformat(r["EPOCH"]).isoformat(timespec="microseconds")
        by_satellite.setdefault(r["NORAD_CAT_ID"], []).append((epoch, r["MEAN_MOTION"]))

    added = 0
    for sat_id, new in by_satellite.items():
        path = history_path(folder, sat_id)
        rows = dict(_read(path)) if path.exists() else {}
        before = len(rows)
        for epoch, mean_motion in new:
            rows.setdefault(epoch, mean_motion)
        if len(rows) > before:
            lines = [HEADER] + [f"{epoch},{rows[epoch]}" for epoch in sorted(rows)]
            write_text(path, "\n".join(lines) + "\n")
            added += len(rows) - before
    return added


def write_text(path: Path, text: str) -> None:
    """Replace the file in one step, so a killed job can't leave it cut off."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + ".tmp")     # seed.yml never commits *.tmp
    part.write_text(text, encoding="utf-8", newline="\n")
    os.replace(part, path)


def epochs(folder, sat_id) -> list[datetime]:
    """The stored epochs, oldest first."""
    return [datetime.fromisoformat(e) for e, _ in _read(history_path(folder, sat_id))]


def load(folder, sat_id) -> tuple[np.ndarray, np.ndarray]:
    """Days since 1 January 2026, and height in km.

    Assumption: a satellite whose first stored epoch is more than 14 days after
    27 June 2024, where the download starts, was launched later.  Its first
    14 days are left out while the orbit settles.
    """
    rows = _read(history_path(folder, sat_id))
    days = np.array([(datetime.fromisoformat(e) - ORIGIN).total_seconds() / 86400 for e, _ in rows])
    heights = height_km(np.array([float(n) for _, n in rows]))
    first_downloaded = (HISTORY_START - ORIGIN).days
    if days.size and days[0] > first_downloaded + SETTLE_DAYS:
        settled = days >= days[0] + SETTLE_DAYS
        days, heights = days[settled], heights[settled]
    return days, heights


def _read(path: Path) -> list[list[str]]:
    return [line.split(",") for line in path.read_text(encoding="utf-8").splitlines()[1:]]
