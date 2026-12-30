"""Sun activity as F10.7, the Sun's radio flux in solar flux units.  Files are in <folder>/sun.

Run with src on PYTHONPATH, python -m orbitkeeper.sun --data <folder> fails if the newest
measured day is over a week old.

Past: the measured days in CelesTrak's table.  Forecast: NOAA's monthly table, then
CelesTrak's from the month after NOAA's ends.  t is in days since 1 January 2026 UTC.
"""

import argparse
import csv
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import NamedTuple

import numpy as np
import requests

from orbitkeeper import store

MAX_AGE = timedelta(days=1)     # download each file at most once a day
MAX_LOSS_DAYS = 365             # our choice: a forecast this much shorter than the last was cut off
OLD_DAYS = 7                    # as in site/js/lifestory.js: the page then says when the Sun was last measured
TIMEOUT_S = 120
UNREADABLE = csv.Error, KeyError, TypeError, ValueError     # what a parser raises on a bad file

# Assumed, as in the sketch.
SPREAD = 0.2        # CelesTrak gives no high or low case, so its values are taken as +-20%
FLOOR = 67.0        # quietest Sun allowed in a forecast; the 20% cut would go lower

# Our name for each case: NOAA's column, and what CelesTrak's value is multiplied by.
CASES = {"low": ("low_f10.7", 1 - SPREAD), "mid": ("predicted_f10.7", 1.0),
         "high": ("high_f10.7", 1 + SPREAD)}


# What air.py needs beside F10.7: CelesTrak's 81-day means and daily Ap.  NaN where not known.
# Near today the centred mean takes in CelesTrak's own predictions.
DAILY = {"centred": "F10.7_OBS_CENTER81", "trailing": "F10.7_OBS_LAST81", "ap": "AP_AVG"}


class Sun(NamedTuple):
    past: tuple[np.ndarray, np.ndarray]                 # days, F10.7
    months: dict[str, tuple[np.ndarray, np.ndarray]]    # the same, for each case
    daily: dict[str, np.ndarray] | None = None          # for each day in past, see DAILY and _daily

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
    texts = [(Path(folder) / "sun" / name).read_text(encoding="utf-8") for name in SOURCES]
    (past, later), (_, noaa) = [parse(text) for text, (_, parse) in zip(texts, SOURCES.values())]
    months = {}
    for case in CASES:
        (t, f107), (later_t, later_f107) = noaa[case], later[case]
        new = later_t > t[-1]
        months[case] = np.r_[t, later_t[new]], np.r_[f107, later_f107[new]]
    return Sun(past, months, _daily(texts[0], past))


def fetch(folder, session=None, now=None) -> list[str]:
    """Download each file whose stored copy is over a day old.  Returns what failed, if anything.

    A failed download, text that can't be read as a Sun table, or a table cut short leaves
    the old copy in place.
    """
    folder = Path(folder) / "sun"
    now = now or datetime.now(timezone.utc)
    session = session or requests.Session()
    session.headers["User-Agent"] = "orbitkeeper"
    # Not the files' own dates: git gives every file a new one at each checkout.
    times = folder / "retrieved.json"
    retrieved = _read_times(times)

    failures = []
    for name, (url, parse) in SOURCES.items():
        path = folder / name
        if path.exists() and name in retrieved and timedelta(0) <= now - retrieved[name] < MAX_AGE:
            continue
        try:
            reply = session.get(url, timeout=TIMEOUT_S)
            if reply.status_code != 200:
                raise ValueError(f"status {reply.status_code}")
            end, old_end = _end(parse(reply.text)), _stored_end(path, parse)
            if old_end is not None and end < old_end - MAX_LOSS_DAYS:
                raise ValueError(f"forecast ends {old_end - end:.0f} days before the stored one")
        except (requests.RequestException, *UNREADABLE) as error:
            failures.append(f"{name} not updated ({type(error).__name__}: {error})")
            continue
        store.write_text(path, reply.text)
        retrieved[name] = now
        store.write_text(times, json.dumps({n: t.isoformat() for n, t in retrieved.items()}) + "\n")
    return failures


def _read_times(path) -> dict[str, datetime]:
    """When each file was downloaded.  Empty if there is no record or it is damaged."""
    try:
        return {name: datetime.fromisoformat(t).replace(tzinfo=timezone.utc)
                for name, t in json.loads(path.read_text(encoding="utf-8")).items()}
    except (OSError, AttributeError, TypeError, ValueError):
        return {}


def _end(parsed):
    """The day a parsed file's forecast ends."""
    _, months = parsed
    return months["mid"][0][-1]


def _stored_end(path, parse):
    """The same for the stored copy, or None if there is none or it can't be read."""
    try:
        return _end(parse(path.read_text(encoding="utf-8")))
    except (OSError, *UNREADABLE):
        return None


MEASURED = "OBS", "INT"         # F10.7_DATA_TYPE of a day that counts as measured


# Both parsers return the measured days, if the file has any, and the months for each case.

def _parse_celestrak(text):
    rows = [r for r in csv.DictReader(text.splitlines()) if r["F10.7_OBS"]]
    # OBS is measured, INT fills a missing day, PRM is a monthly forecast.
    past = [(_day(r["DATE"]) + 0.5, r["F10.7_OBS"]) for r in rows      # placed at noon
            if r["F10.7_DATA_TYPE"] in MEASURED]
    later = [(_mid_month(r["DATE"]), r["F10.7_OBS"]) for r in rows if r["F10.7_DATA_TYPE"] == "PRM"]
    t, f107 = _curve(later)
    _daily(text, _curve(past))          # raises if a column is gone or empty
    return _curve(past), {case: (t, f107 * factor) for case, (_, factor) in CASES.items()}


def _daily(text, past):
    """The columns in DAILY, and F10.7 of the day before, for each measured day."""
    rows = [r for r in csv.DictReader(text.splitlines()) if r["F10.7_OBS"] and r["F10.7_DATA_TYPE"] in MEASURED]
    daily = {name: np.array([float(r[column] or "nan") for r in rows]) for name, column in DAILY.items()}
    if not all(np.isfinite(x).any() for x in daily.values()):
        raise ValueError("a column of the Sun's daily activity is empty")
    return {**daily, "previous": np.interp(past[0] - 1, *past)}


def _parse_noaa(text):
    rows = json.loads(text)
    return None, {case: _curve([(_mid_month(r["time-tag"]), r[column]) for r in rows])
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


def main(argv=None, now=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--data", required=True, type=Path, help="folder holding the data")
    last = store.ORIGIN + timedelta(days=float(load(parser.parse_args(argv).data).past[0][-1]))
    now = now or datetime.now(timezone.utc)
    old = now.replace(tzinfo=None) - last > timedelta(days=OLD_DAYS)
    print(f"{'::error::' if old else ''}The Sun's activity was last measured on {last:%Y-%m-%d}.")
    return int(old)


if __name__ == "__main__":
    sys.exit(main())
