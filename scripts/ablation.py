"""Which part of the new air density fixed the model?  Changes one thing at a time.

From the repo root, with the data branch checked out as in the README:

    python scripts/ablation.py --data ../orbitkeeper-data

Each row is scored with the build's own look-ahead check: fit the drag 90, 180 and 365 days ago,
run the model to today under the Sun as it was, and compare the drop with tracking.  The first and
last rows are the older model and the one in use.  Takes about 5 minutes.
"""

import argparse
import json
import math
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import propagator
from orbitkeeper import air, build, store, sun

USUAL_F107 = 150.0      # sfu, where the older model leaves its table alone
BETA_KM = 150, 250, 350, 450, 550, 650                  # the middles of the older model's bands
BETA = 0.004, 0.006, 0.010, 0.013, 0.017, 0.020         # and its values, from propagator._f107_scale


class Smooth:
    """The older model, with its Sun response in straight lines between the band middles."""
    def __init__(self, activity):
        self.activity = activity

    def observed(self, t, h_km):
        km = h_km + (air.R_EARTH_M - propagator.RE_MEAN) / 1000
        beta = np.interp(km, BETA_KM, BETA)
        return propagator.atm_density(km * 1000) * math.exp(beta * (self.activity.observed(t) - USUAL_F107))


class Stepped:
    """MSIS under a usual Sun, with the older model's Sun response."""
    def __init__(self, activity, usual):
        self.activity, self.usual = activity, usual

    def observed(self, t, h_km):
        km = h_km + (air.R_EARTH_M - propagator.RE_MEAN) / 1000
        return self.usual.observed(t, h_km) * propagator._f107_scale(km, self.activity.observed(t), USUAL_F107)


def density(kind, activity, grid):
    return {"older": lambda: None, "smooth": lambda: Smooth(activity),
            "stepped": lambda: Stepped(activity, grid), "msis": lambda: grid}[kind]()


def look_ahead(job):
    data, sat_id, kind, grid = job
    t, h = store.load(data, sat_id)
    if not t.size:
        return sat_id, {}
    activity = sun.load(data)
    return sat_id, build._look_ahead(t, h, build._shown(t, h)[2], activity, density(kind, activity, grid))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--data", required=True, type=Path)
    data = parser.parse_args().data
    activity = sun.load(data)
    daily, size = activity.daily, activity.past[0].size
    usual, quiet = np.full(size, USUAL_F107), np.full(size, air.FUTURE_AP)

    def table(**changed):
        return air.table(activity._replace(daily={**daily, **changed}))
    rows = [("Older model", "older", None),
            ("Older model, smooth Sun response", "smooth", None),
            ("MSIS heights, older Sun response", "stepped", table(previous=usual, centred=usual, ap=quiet)),
            ("MSIS, daily F10.7 only", "msis", table(centred=usual, ap=quiet)),
            ("  and the real 81-day mean", "msis", table(ap=quiet)),
            ("  and the real Ap (in use)", "msis", table())]

    orbits = json.loads((data / "latest.json").read_text(encoding="utf-8"))["orbits"]
    inclination = {r["NORAD_CAT_ID"]: float(r["INCLINATION"]) for r in orbits}
    launches = {r["NORAD_CAT_ID"]: r["OBJECT_ID"][:8]
                for r in json.loads((data / "catalogue.json").read_text(encoding="utf-8"))}
    ids = [p.stem for p in sorted((data / "history").glob("*.csv")) if p.stem in inclination]
    print(f"{'':34}{'days':>5}{'in 25%':>12}{'launches':>11}{'median':>8}{'10%':>6}{'90%':>6}")
    for name, kind, grid in rows:
        jobs = [(data, i, kind, grid and grid.at(inclination[i])._replace(future={})) for i in ids]
        with Pool() as pool:
            results = dict(pool.map(look_ahead, jobs, chunksize=4))
        for days in build.AHEAD_DAYS:
            drops = {i: r[days] for i, r in results.items() if days in r}
            s, by = build._summary(list(drops.values())), build._by_launch(drops, launches)
            print(f"{name:34}{days:5}{s['within_25_percent']:5} of {s['n']}"
                  f"{by['launches_within_25_percent']:5} of {by['launches']}"
                  f"{s['median_ratio']:8.2f}{s['low_ratio']:6.2f}{s['high_ratio']:6.2f}", flush=True)


if __name__ == "__main__":
    main()
