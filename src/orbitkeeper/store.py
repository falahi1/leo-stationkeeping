"""Stored tracking histories: history/<id>.csv under the data folder, one row per epoch."""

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

    A row already stored is never rewritten.
    """
    by_satellite = {}
    for r in records:
        by_satellite.setdefault(r["NORAD_CAT_ID"], []).append((r["EPOCH"], r["MEAN_MOTION"]))

    added = 0
    for sat_id, new in by_satellite.items():
        path = history_path(folder, sat_id)
        rows = dict(_read(path)) if path.exists() else {}
        before = len(rows)
        for epoch, mean_motion in new:
            rows.setdefault(epoch, mean_motion)
        if len(rows) > before:
            path.parent.mkdir(parents=True, exist_ok=True)
            lines = [HEADER] + [f"{epoch},{rows[epoch]}" for epoch in sorted(rows)]
            path.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
            added += len(rows) - before
    return added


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
