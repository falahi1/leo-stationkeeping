"""Sun activity as F10.7, the Sun's radio flux in solar flux units.  Files are in <folder>/sun.

Past: the measured days in CelesTrak's table.  Forecast: NOAA's monthly table, then
CelesTrak's from the month after NOAA's ends.  t is in days since 1 January 2026 UTC.
"""

import csv
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import NamedTuple

import numpy as np
import requests

from orbitkeeper import store

MAX_AGE = timedelta(days=1)     # download each file at most once a day
TIMEOUT_S = 120

# Assumed, as in the sketch.
SPREAD = 0.2        # CelesTrak gives no high or low case, so its values are taken as +-20%
FLOOR = 67.0        # quietest Sun allowed in a forecast; the 20% cut would go lower

# Our name for each case: NOAA's column, and what CelesTrak's value is multiplied by.
CASES = {"low": ("low_f10.7", 1 - SPREAD), "mid": ("predicted_f10.7", 1.0),
         "high": ("high_f10.7", 1 + SPREAD)}


class Sun(NamedTuple):
    past: tuple[np.ndarray, np.ndarray]                 # days, F10.7
    months: dict[str, tuple[np.ndarray, np.ndarray]]    # the same, for each case

    @property
    def end(self) -> float:
        """The day the forecast table ends."""
        return float(self.months["mid"][0][-1])

    def observed(self, t):
        """Measured F10.7.  Outside the measured days it holds the nearest one."""
        return np.interp(t, *self.past)

    def forecast(self, t, case):
        """F10.7 for case "low", "mid" or "high".  Means nothing after end, where it stays flat."""
        return np.maximum(FLOOR, np.interp(t, *self.months[case]))


def load(folder) -> Sun:
    (past, later), noaa = [parse((Path(folder) / "sun" / name).read_text(encoding="utf-8"))
                           for name, (_, parse) in SOURCES.items()]
    months = {}
    for case, (_, factor) in CASES.items():
        t, f107 = noaa[case]
        new = later[0] > t[-1]
        months[case] = np.r_[t, later[0][new]], np.r_[f107, later[1][new] * factor]
    return Sun(past, months)


def fetch(folder, session=None, now=None) -> list[str]:
    """Download each file whose stored copy is over a day old.  Returns what failed, if anything.

    A failed download, or text that can't be read as a Sun table, leaves the old copy in place.
    """
    folder = Path(folder) / "sun"
    now = now or datetime.now(timezone.utc)
    session = session or requests.Session()
    session.headers["User-Agent"] = "orbitkeeper"
    # Not the files' own dates: git gives every file a new one at each checkout.
    times = folder / "retrieved.json"
    retrieved = json.loads(times.read_text(encoding="utf-8")) if times.exists() else {}

    failures = []
    for name, (url, parse) in SOURCES.items():
        if name in retrieved and now - datetime.fromisoformat(retrieved[name]) < MAX_AGE:
            continue
        try:
            reply = session.get(url, timeout=TIMEOUT_S)
            if reply.status_code != 200:
                raise ValueError(f"status {reply.status_code}")
            parse(reply.text)
        except (requests.RequestException, KeyError, TypeError, ValueError) as error:
            failures.append(f"{name} not updated ({type(error).__name__}: {error})")
            continue
        store.write_text(folder / name, reply.text)
        retrieved[name] = now.isoformat(timespec="seconds")
        store.write_text(times, json.dumps(retrieved) + "\n")
    return failures


def _parse_celestrak(text):
    """The measured days, and the monthly forecast."""
    rows = [r for r in csv.DictReader(text.splitlines()) if r["F10.7_OBS"]]
    # OBS is measured, INT fills a missing day, PRM is a monthly forecast.
    past = [(_day(r["DATE"]) + 0.5, r["F10.7_OBS"]) for r in rows      # placed at noon
            if r["F10.7_DATA_TYPE"] in ("OBS", "INT")]
    later = [(_mid_month(r["DATE"]), r["F10.7_OBS"]) for r in rows if r["F10.7_DATA_TYPE"] == "PRM"]
    return _curve(past), _curve(later)


def _parse_noaa(text):
    rows = json.loads(text)
    return {case: _curve([(_mid_month(r["time-tag"]), r[column]) for r in rows])
            for case, (column, _) in CASES.items()}


def _curve(points):
    t, f107 = np.array([(t, float(f)) for t, f in points]).reshape(-1, 2).T
    if not t.size or not (np.diff(t) > 0).all() or not (np.isfinite(f107) & (f107 > 0)).all():
        raise ValueError("not a table of Sun activity")
    return t, f107


def _day(date_text) -> int:
    return (datetime.fromisoformat(date_text) - store.ORIGIN).days


def _mid_month(date_text) -> int:
    return _day(date_text[:7] + "-15")      # a monthly mean belongs mid-month


SOURCES = {
    "SW-Last5Years.csv": ("https://celestrak.org/SpaceData/SW-Last5Years.csv", _parse_celestrak),
    "predicted-solar-cycle.json": (
        "https://services.swpc.noaa.gov/json/solar-cycle/predicted-solar-cycle.json", _parse_noaa),
}
