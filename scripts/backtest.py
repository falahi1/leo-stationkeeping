"""How long would the model have said satellites had left, and how long did they have?

From the repo root:  python scripts/backtest.py

14 satellites that came down in 2026, 30 to 365 days before, and 13 that were still up on
25 December 2026, 180 days before: for those, the time to reach their height on that day.

Uses only what was known on the start day: 60 days of tracking to fit the drag, and from then on the
mean F10.7 of the 81 days before, and an Ap of 11 (assumed).  The 81-day mean that MSIS wants is
centred, so the days of it not yet known are taken to be that same mean.

data/backtest has the tracking and the Sun's activity, from CelesTrak, saved on 26 December 2026.
Takes about 2 minutes.
"""

import csv
import sys
from datetime import date
from multiprocessing import Pool
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import propagator
from orbitkeeper import air, decay

START = date(2026, 1, 1)
LEFT_DAYS, STILL_UP_DAYS = (30, 90, 180, 365), 180
MOST_DAYS = 1600        # a run stops here, over 4 times the longest real one
ENOUGH = 0.9            # of the satellites left out must be inside the others' range to change ours


def read(name):
    with open(ROOT / "data/backtest" / name, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def day(text):
    return (date.fromisoformat(text) - START).days


class Sun:
    """F10.7 and Ap as measured up to a day, and then assumed."""
    def __init__(self, until):
        rows = read("sun.csv")
        t = np.array([day(r["date"]) + 0.5 for r in rows])
        f107, ap = (np.array([float(r[c] or "nan") for r in rows]) for c in ("f107", "ap"))
        known = t <= until
        self.mean = f107[known & (t > until - 81)].mean()
        self.t = np.arange(t[0], until + MOST_DAYS + 100)
        self.f107, self.ap = np.full(self.t.size, self.mean), np.full(self.t.size, air.FUTURE_AP)
        self.f107[:known.sum()] = f107[known]
        self.ap[:known.sum()] = np.where(np.isfinite(ap[known]), ap[known], air.FUTURE_AP)

    def observed(self, t):
        return np.interp(t, self.t, self.f107)


class Older:
    def __init__(self, sun):
        self.sun = sun

    def observed(self, t, h_km):
        return propagator.atm_density(h_km * 1000 + air.R_EARTH_M - propagator.RE_MEAN, float(self.sun.observed(t)))


def newer(sun, start, inclination):
    """NRLMSISE-00 every day while the drag is fitted, and every 10 days after."""
    mean81 = np.convolve(sun.f107, np.full(81, 1 / 81), "same")
    k = np.flatnonzero((sun.t > start - decay.WINDOW_DAYS - 3) & (sun.t < start + MOST_DAYS))
    k = np.r_[k[sun.t[k] < start + 2], k[sun.t[k] >= start + 2][::10]]
    ln = air.log_density(sun.t[k], sun.f107[k - 1], mean81[k], sun.ap[k], inclination, air.HEIGHTS_KM)
    return air.Air(sun.t[k].tolist(), ln, [], {})


def ratio(job):
    """Real time over predicted time, or None if the drag can't be fitted."""
    t, h, start, end, end_km, inclination, model = job
    window = (t >= start - decay.WINDOW_DAYS) & (t <= start)
    t, h = t[window], h[window]
    if not t.size:
        return None
    # From the middle of the last points, as in decay.fit_drag, so a bad orbit fit doesn't matter.
    n = max(3, t.size // 12)
    from_t, from_h = np.median(t[-n:]), np.median(h[-n:])
    sun = Sun(from_t)
    density = Older(sun) if model == "older" else newer(sun, from_t, inclination)
    B = decay.fit_drag(t, h, None, sun, density)
    if isinstance(B, str):
        return None
    path_t, path_h = decay.sink(from_h, from_t, MOST_DAYS, B, None, density.observed)
    if path_h[-1] > end_km + 0.01:
        raise RuntimeError("still up at the end of the run")
    return (end - from_t) / (np.interp(-end_km, -path_h, path_t) - from_t)


def left_out(launch, ratios):
    """How many satellites are inside the range of the other launches' satellites."""
    inside = 0
    for one in set(launch):
        others = ratios[launch != one]
        inside += ((ratios[launch == one] >= others.min()) & (ratios[launch == one] <= others.max())).sum()
    return inside


def main():
    tracking = {}
    for r in read("tracking.csv"):
        tracking.setdefault(r["id"], []).append((float(r["day"]), float(r["height_km"])))
    cases, jobs = [], []
    for s in read("satellites.csv"):
        t, h = np.array(tracking[s["id"]]).T
        for days in LEFT_DAYS if s["came_down"] else [STILL_UP_DAYS]:
            if s["came_down"]:
                last, end, end_km = day(s["came_down"]), day(s["came_down"]), decay.STOP_KM
            else:
                last, end, end_km = t[-1], np.median(t[-5:]), np.median(h[-5:])
            for model in ("older", "MSIS"):
                cases.append((model, days, bool(s["came_down"]), s))
                jobs.append((t, h, last - days, end, end_km, float(s["inclination_deg"]), model))
    with Pool() as pool:
        ratios = pool.map(ratio, jobs, chunksize=1)

    print("Real time / predicted time")
    for model in ("older", "MSIS"):
        for days, down in [(d, True) for d in LEFT_DAYS] + [(STILL_UP_DAYS, False)]:
            found = [(s["name"], r) for (m, d, c, s), r in zip(cases, ratios) if (m, d, c) == (model, days, down) and r]
            r = np.array([x for _, x in found])
            print(f"{model:6}{days:4} days, {'came down' if down else 'still up':9} n={r.size:3}  median {np.median(r):.2f}"
                  f"  {r.min():.2f} to {r.max():.2f}  within 30%: {(abs(r - 1) < 0.3).sum()}")
            print("       " + ", ".join(f"{name} {x:.3f}" for name, x in found))
        for name, wanted in (("FAR", (90, 180, 365)), ("NEAR", (30,))):
            pairs = [(s["launch"], r) for (m, d, _, s), r in zip(cases, ratios) if m == model and d in wanted and r]
            launch, r = np.array([x for x, _ in pairs]), np.array([x for _, x in pairs])
            low, high = 1 / getattr(decay, name)["early"][0], 1 / getattr(decay, name)["late"][0]
            inside = left_out(launch, r)
            print(f"{model:6}{name}: {r.min():.2f} to {r.max():.2f}, {r.size} runs from {len(set(launch))} launches."
                  f"  Inside today's {low:.2f} to {high:.2f}: {((r >= low) & (r <= high)).sum()}."
                  f"  Left-out launches inside the others' range: {inside} ({inside / r.size:.0%}), so it"
                  f" {'can' if inside >= ENOUGH * r.size else 'must not'} change")


if __name__ == "__main__":
    main()
