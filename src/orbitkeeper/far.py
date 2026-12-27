"""Where James Webb and the Moon are, from NASA JPL Horizons.  Kept in <folder>/far.json.

Webb for the next 48 hours, and the Moon for 28 days, a little over one lap, so that its
path can be drawn.  Positions are km from the Earth's centre in the ICRF, whose axes are
fixed in space: x towards the March equinox and z towards the north pole of 2000.
t is in days since 1 January 2026 UTC.
"""

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import requests

from orbitkeeper import store

URL = "https://ssd.jpl.nasa.gov/api/horizons.api"
TIMEOUT_S = 60
# Our name for each: its Horizons number, hours covered, and hours between positions.
BODIES = {"webb": ("-170", 48, 2), "moon": ("301", 28 * 24, 4)}
JD_ORIGIN = 2461041.5           # Julian date of store.ORIGIN
TDB_MINUS_UTC_S = 69.184        # 32.184 s + 37 leap seconds, unchanged since 2017
NONE = {"retrieved_utc": None, "webb": None, "moon": None}


def load(folder) -> dict:
    """The stored positions, or None for each body if there are none."""
    try:
        return json.loads((Path(folder) / "far.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return NONE


def fetch(folder, session=None, now=None) -> list[str]:
    """Download new positions.  Returns what failed, if anything; the old copy then stays."""
    now = now or datetime.now(timezone.utc)
    session = session or requests.Session()
    session.headers["User-Agent"] = "orbitkeeper"
    positions = {"retrieved_utc": now.isoformat(timespec="seconds")}
    for name, (number, hours, step_h) in BODIES.items():
        try:
            positions[name] = _positions(session, number, now, hours, step_h)
        except (requests.RequestException, KeyError, TypeError, ValueError) as error:
            return [f"far.json not updated, {name}: {type(error).__name__}: {error}"]
    store.write_text(Path(folder) / "far.json", json.dumps(positions, allow_nan=False) + "\n")
    return []


def _positions(session, number, now, hours, step_h):
    start = now.replace(minute=0)
    query = {"COMMAND": number, "OBJ_DATA": "NO", "MAKE_EPHEM": "YES", "EPHEM_TYPE": "VECTORS",
             "CENTER": "500@399", "REF_PLANE": "FRAME", "START_TIME": f"{start:%Y-%m-%d %H:%M}",
             "STOP_TIME": f"{start + timedelta(hours=hours):%Y-%m-%d %H:%M}",
             "STEP_SIZE": f"{step_h}h", "VEC_TABLE": "1", "OUT_UNITS": "KM-S", "CSV_FORMAT": "YES"}
    params = {"format": "json"} | {name: f"'{value}'" for name, value in query.items()}
    reply = session.get(URL, params=params, timeout=TIMEOUT_S)
    if reply.status_code != 200:
        raise ValueError(f"status {reply.status_code}")

    # Each line: Julian date (TDB), the same as a calendar date, x, y, z.
    _, found, table = reply.json()["result"].partition("$$SOE")
    table, ended, _ = table.partition("$$EOE")
    if not found or not ended:
        raise ValueError("no table of positions")
    rows = [line.split(",") for line in table.strip().splitlines()]
    t = np.array([float(r[0]) for r in rows]) - JD_ORIGIN - TDB_MINUS_UTC_S / 86400
    km = np.array([[float(v) for v in r[2:5]] for r in rows])
    if t.size < 2 or not (np.diff(t) > 0).all() or km.shape[1] != 3 or not np.isfinite(km).all():
        raise ValueError("not a table of positions")
    return {"t": t.round(6).tolist(), "km": km.round().astype(int).tolist()}
