"""Write site/tests/orbits.json: real orbits, and where Python puts those satellites for 24 hours.

Run from the repo root:  python tests/make_orbit_fixture.py <folder with satellites.json and far.json>

The sums share no code with the page's: SGP4 is the sgp4 package's, and skyfield turns the Earth
with its built-in tables, precession and nutation.  Nothing is downloaded.
"""

import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
from scipy.interpolate import CubicSpline
from sgp4 import omm
from sgp4.api import Satrec, jday
from skyfield.api import load
from skyfield.framelib import itrs
from skyfield.sgp4lib import TEME

OUT = Path(__file__).resolve().parents[1] / "site" / "tests" / "orbits.json"
NAMES = ["ISS", "NUSAT-26", "GPS 7", "GOES-19", "QZS-1R (MICHIBIKI-1R)", "Chandra", "James Webb"]
EVERY_MIN = 31          # not 30: the page fills in some satellites between points 10 minutes apart
DAY_MIN = 1440

folder = Path(sys.argv[1])
data = json.loads((folder / "satellites.json").read_text(encoding="utf-8"))
far = json.loads((folder / "far.json").read_text(encoding="utf-8"))
start = datetime.fromisoformat(data["built"])
minutes = np.arange(0, DAY_MIN, EVERY_MIN)
seconds = start.second + 60.0 * minutes
time = load.timescale(builtin=True).utc(start.year, start.month, start.day, start.hour,
                                        start.minute, seconds)
to_itrs = itrs.rotation_at(time)                                        # from ICRF
teme_to_itrs = np.einsum("ijt,kjt->ikt", to_itrs, TEME.rotation_at(time))


def turned(matrices, km):
    return np.einsum("ijt,tj->ti", matrices, km).round(3).tolist()


def from_orbit(orbit):
    satrec = Satrec()
    omm.initialize(satrec, orbit)
    jd, fraction = jday(start.year, start.month, start.day, start.hour, start.minute, start.second)
    errors, km, _ = satrec.sgp4_array(np.full(minutes.size, jd), fraction + minutes / DAY_MIN)
    assert not errors.any()
    return turned(teme_to_itrs, km)


def from_far(body):
    days = (start.replace(tzinfo=None) - datetime(2026, 1, 1)).total_seconds() / 86400
    return turned(to_itrs, CubicSpline(body["t"], body["km"])(days + minutes / DAY_MIN))


by_name = {s["name"]: s for s in data["satellites"]}
satellites = [{key: by_name[name].get(key) for key in ("id", "name", "has_history", "far", "orbit")}
              for name in NAMES]
expected = {s["name"]: from_far(far[s["far"]]) if s["far"] else from_orbit(s["orbit"])
            for s in satellites}
expected["Moon"] = from_far(far["moon"])
far["moon"] = {key: values[:14] for key, values in far["moon"].items()}     # 52 hours are enough
fixture = {"start": data["built"], "minutes": minutes.tolist(), "satellites": satellites,
           "far": far, "expected_km": expected}
text = ",\n".join(f"{json.dumps(key)}: {json.dumps(value)}" for key, value in fixture.items())
OUT.write_text("{\n" + text + "\n}\n", encoding="utf-8", newline="\n")
