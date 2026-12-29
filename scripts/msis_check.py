"""Rerun OrbitKeeper's look-ahead checks with NRLMSIS air density in place of the F10.7 scaling.

From the repo root, with the data branch checked out as in the README:

    pip install pymsis
    python scripts/msis_check.py --data ../orbitkeeper-data

A quick experiment, not production code.  It replaces atm_density in memory and changes no files.
Density is averaged around the orbit and over all local times, once a day, on a 10 km grid.
"mean81" says which 81-day F10.7 mean is used: centred (looks 40 days ahead) or trailing.
"""

import argparse
import csv
import json
import sys
from collections import defaultdict
from multiprocessing import Pool
from pathlib import Path

import numpy as np
import pymsis

for src in (Path(__file__).resolve().parents[1] / "src", Path.cwd() / "src"):
    if src.exists():
        sys.path.insert(0, str(src))
        break
import propagator
from orbitkeeper import build, decay, store, sun

DAYS = np.arange(-560, 365)             # days since 1 January 2026
HEIGHTS_KM = np.arange(150, 700, 10.0)  # a - 6378.137 km
INCLINATIONS = 97.5, 51.6, 40.0         # each satellite uses the nearest
RUNS = [("current model", None), ("MSISE-00, centred", (0, "F10.7_OBS_CENTER81")),
        ("MSISE-00, trailing", (0, "F10.7_OBS_LAST81")), ("MSIS 2.1, centred", (2.1, "F10.7_OBS_CENTER81")),
        ("MSIS 2.1, trailing", (2.1, "F10.7_OBS_LAST81"))]
GRID = None


def log_density(job):
    data, version, mean81, inclination = job
    with open(data / "sun/SW-Last5Years.csv", encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if r["F10.7_OBS"]]
    day = np.array([sun._day(r["DATE"]) for r in rows])
    f107, f107a, ap = (np.array([float(r[c] or "nan") for r in rows]) for c in ("F10.7_OBS", mean81, "AP_AVG"))
    u = np.linspace(0, 2 * np.pi, 16, endpoint=False)
    sin_lat = np.sin(np.radians(inclination)) * np.sin(u)
    lats, radii = np.degrees(np.arcsin(sin_lat)), 6378.137 * (1 - sin_lat**2 / 298.257)
    lons = np.arange(0, 360, 45.0)      # at one moment, so this covers the local times
    grid = np.zeros((DAYS.size, HEIGHTS_KM.size))
    for i, d in enumerate(DAYS):
        k = np.searchsorted(day, d)
        when = np.datetime64("2026-01-01T12:00") + np.timedelta64(int(d), "D")
        today_ap = ap[k] if np.isfinite(ap[k]) else 10.0
        for lat, radius in zip(lats, radii):
            out = pymsis.calculate(when, lons, [lat], HEIGHTS_KM + 6378.137 - radius,
                                   [f107[k - 1]], [f107a[k]], [[today_ap] * 7], version=version)
            grid[i] += np.nanmean(out[..., 0].reshape(lons.size, -1), axis=0) / lats.size
    return np.log(grid)


def msis_density(alt_m, t):
    """Stands in for propagator.atm_density.  Its second argument is the day, not F10.7."""
    x = np.clip(t - 0.5 - DAYS[0], 0, DAYS.size - 1.001)
    y = np.clip(((alt_m + propagator.RE_MEAN) / 1000 - 6378.137 - HEIGHTS_KM[0]) / 10, 0, HEIGHTS_KM.size - 1.001)
    i, j = int(x), int(y)
    a, b = x - i, y - j
    g = GRID
    return float(np.exp((1 - a) * ((1 - b) * g[i, j] + b * g[i, j + 1])
                        + a * ((1 - b) * g[i + 1, j] + b * g[i + 1, j + 1])))


class DayAsSun:
    """Passes the day through where the model asks for F10.7."""
    @staticmethod
    def observed(t):
        return t


def look_ahead(job):
    global GRID
    data, sat_id, grid = job
    t, h = store.load(data, sat_id)
    if not t.size:
        return sat_id, {}
    activity = sun.load(data)
    if grid is not None:
        GRID, activity = grid, DayAsSun
        decay.atm_density = propagator.atm_density = msis_density
    found = build._shown(t, h)[2]
    return sat_id, build._look_ahead(t, h, found, activity)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--data", required=True, type=Path)
    data = parser.parse_args().data
    orbits = json.loads((data / "latest.json").read_text(encoding="utf-8"))["orbits"]
    inclination = {r["NORAD_CAT_ID"]: float(r["INCLINATION"]) for r in orbits}
    launch = {r["NORAD_CAT_ID"]: r["LAUNCH"]
              for r in json.loads((data / "catalogue.json").read_text(encoding="utf-8"))}
    ids = sorted(p.stem for p in (data / "history").glob("*.csv"))
    print(f"{'':20}{'days':>5}{'n':>5}{'in 25%':>8}{'median':>8}{'10%':>6}{'90%':>6}{'launches in 25%':>18}")
    for name, model in RUNS:
        grids = {}
        if model:
            with Pool() as pool:
                grids = dict(zip(INCLINATIONS, pool.map(log_density, [(data, *model, i) for i in INCLINATIONS])))
        nearest = {i: min(INCLINATIONS, key=lambda x: abs(x - inclination.get(i, 97.5))) for i in ids}
        with Pool() as pool:        # a new pool each time, so that no worker keeps an old model
            results = dict(pool.map(look_ahead, [(data, i, grids.get(nearest[i])) for i in ids], chunksize=4))
        for days in build.AHEAD_DAYS:
            ratio = {i: r[days]["model_km"] / r[days]["real_km"] for i, r in results.items() if days in r}
            x = np.array(list(ratio.values()))
            by_launch = defaultdict(list)
            for i, value in ratio.items():
                by_launch[launch[i]].append(value)
            votes = np.array([np.median(v) for v in by_launch.values()])
            low, mid, high = np.percentile(x, [10, 50, 90])
            print(f"{name:20}{days:5}{x.size:5}{(abs(x - 1) <= .25).sum():8}{mid:8.2f}{low:6.2f}{high:6.2f}"
                  f"{(abs(votes - 1) <= .25).sum():12} of {votes.size}", flush=True)


if __name__ == "__main__":
    main()
