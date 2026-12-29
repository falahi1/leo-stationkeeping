"""How far does the assumed magnetic activity (Ap) of the coming years move the dates?

From the repo root, with the data branch checked out as in the README:

    python scripts/ap_check.py --data ../orbitkeeper-data

Works out the middle date of every satellite with a forecast at an Ap of 11, which the page assumes,
and again at 7 and 16: about the quietest and the most active year of 2021 to 2026.  Takes a few minutes.
"""

import argparse
import json
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from orbitkeeper import air, build, decay, store, sun

OTHERS = 7.0, 16.0
NUSAT_26 = "52184"


def middle_days(job):
    """Days until it comes down, for each density, or None without a forecast."""
    data, sat_id, densities = job
    t, h = store.load(data, sat_id)
    if not t.size:
        return None
    t, h, found = build._shown(t, h)
    activity = sun.load(data)
    B = decay.fit_drag(t, h, found[-1].t if found else None, activity, densities[0])
    if isinstance(B, str):
        return None
    days = [decay.forecast(h[-1], t[-1], B, activity, density)["mid"] for density in densities]
    return None if None in days else days


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--data", required=True, type=Path)
    data = parser.parse_args().data
    activity = sun.load(data)
    tables = [air.table(activity, future_ap=ap) for ap in (air.FUTURE_AP, *OTHERS)]
    orbits = json.loads((data / "latest.json").read_text(encoding="utf-8"))["orbits"]
    jobs = [(data, r["NORAD_CAT_ID"], [table.at(float(r["INCLINATION"])) for table in tables])
            for r in orbits if (data / "history" / f"{r['NORAD_CAT_ID']}.csv").exists()]
    with Pool() as pool:
        found = pool.map(middle_days, jobs, chunksize=4)
    days = {job[1]: d for job, d in zip(jobs, found) if d}
    print(f"{len(days)} satellites that come down before the Sun forecast ends, at Ap {air.FUTURE_AP:g}")
    usual, *changed = np.array(list(days.values())).T
    for k, (ap, new) in enumerate(zip(OTHERS, changed), 1):
        low, middle, high = np.percentile(100 * (new / usual - 1), [10, 50, 90])
        one = days[NUSAT_26]
        print(f"Ap {ap:g}: the time left changes by {middle:+.1f}% in the middle, {low:+.1f}% to {high:+.1f}%"
              f" for 80% of them.  NUSAT-26: {one[0]:.0f} to {one[k]:.0f} days")


if __name__ == "__main__":
    main()
