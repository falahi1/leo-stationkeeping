"""Where James Webb and the Moon are, from NASA JPL Horizons.  Kept in <folder>/far.json.

Webb for nearly five days, so that a few missed builds don't lose it, and the Moon for 28
days, a little over one lap, so that its path can be drawn.  Positions are km from the Earth's centre in the ICRF, whose axes are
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
# Our name for each: its Horizons number, hours covered from the last full hour, hours between
# positions, and the distances believed, km.  The Moon keeps to 356,400 to 406,700 km.  Webb
# circles a point 1.5 million km away, up to about 830,000 km from it and mostly sideways: our
# limits are wide around that.
BODIES = {"webb": ("-170", 120, 2, (1.0e6, 2.0e6)), "moon": ("301", 28 * 24, 4, (350e3, 410e3))}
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
    try:
        for name, body in BODIES.items():
            positions[name] = _positions(session, now, *body)
        text = json.dumps(positions, allow_nan=False) + "\n"
    except (requests.RequestException, KeyError, TypeError, ValueError) as error:
        return [f"far.json not updated, {name}: {type(error).__name__}: {error}"]
    store.write_text(Path(folder) / "far.json", text)
    return []


def _positions(session, now, number, hours, step_h, distances_km):
    start = now.replace(minute=0, second=0, microsecond=0)
    query = {"COMMAND": number, "OBJ_DATA": "NO", "MAKE_EPHEM": "YES", "EPHEM_TYPE": "VECTORS",
             "CENTER": "500@399", "REF_PLANE": "FRAME", "START_TIME": f"{start:%Y-%m-%d %H:%M}",
             "STOP_TIME": f"{start + timedelta(hours=hours):%Y-%m-%d %H:%M}",
             "STEP_SIZE": f"{step_h}h", "VEC_TABLE": "1", "OUT_UNITS": "KM-S", "CSV_FORMAT": "YES"}
    params = {"format": "json"} | {name: f"'{value}'" for name, value in query.items()}
    reply = session.get(URL, params=params, timeout=TIMEOUT_S)
    if reply.status_code != 200:
        raise ValueError(f"status {reply.status_code}")

    # Each line: Julian date (TDB), the same as a calendar date, x, y, z.
    result = reply.json()["result"]
    if not isinstance(result, str):
        raise TypeError("no text in the reply")
    _, found, table = result.partition("$$SOE")
    table, ended, _ = table.partition("$$EOE")
    if not found or not ended:
        raise ValueError("no table of positions")
    rows = [line.split(",") for line in table.strip().splitlines()]
    t = np.array([float(r[0]) for r in rows]) - JD_ORIGIN
    km = np.array([[float(v) for v in r[2:5]] for r in rows])

    first = (start.replace(tzinfo=None) - store.ORIGIN).total_seconds() / 86400
    asked = first + np.arange(0, hours + 1, step_h) / 24
    if t.shape != asked.shape or not np.allclose(t, asked, rtol=0, atol=1e-6):     # 0.1 s
        raise ValueError("not the times asked for")
    nearest, farthest = distances_km
    if km.shape != (t.size, 3) or not all(nearest < np.linalg.norm(p) < farthest for p in km):
        raise ValueError("positions out of range")
    utc = t - TDB_MINUS_UTC_S / 86400
    return {"t": utc.round(6).tolist(), "km": km.round().astype(int).tolist()}
