"""Which 81-day mean of F10.7 should NRLMSISE-00 get here: centred on the day, or trailing it?

The first scoring can't say.  It looked back from one day, so at each start every satellite had the
same Sun.  This scores both on many dates, on satellites and days never scored before.

From the repo root:

    python scripts/mean_check.py --fetch <folder>       download, with your Space-Track login
    python scripts/mean_check.py --score <folder>       score, and write data/mean_check/results.csv
    python scripts/mean_check.py                        the answer from results.csv
    python scripts/mean_check.py --phase1 <data>        the first scoring again, as a check

THE RULE, written before any of this tracking was downloaded:

1. Satellites: every LEMUR-2 but those with a history in satellites.csv.  Tracking: from 14 days after
   launch to 26 June 2024, the day before the scored tracking starts.
2. Dates to look back from: the end of 26 June 2024, and every 91 days before it.
3. On each, build._look_ahead unchanged: 90, 180 and 365 days back, the drag fitted for each mean to the
   60 days before the start.
4. Left out for both means: a satellite lifted in the window, one without a drag fit for each mean, one
   whose tracking stops over 5 days before the date, and one that really sank under 0.3 km.
5. Error of a launch: |ln(modelled drop / real drop)| of its middle satellite.  Error of a date: the mean
   over launches, then over the 90, 180 and 365 days it has.  A date needs 3 satellites.
6. D: the mean over dates of trailing's error less centred's.  Its 90% range is from 10,000 resamples of
   blocks of 4 neighbouring dates (a year, since the 365-day windows overlap), seed 1.
7. Range all below 0: switch to trailing.  All above 0: keep centred.  Otherwise the test cannot tell,
   and centred stays, since the model was fitted with it.
8. Under 24 dates: stop, and show no score.

Everything else printed is for information.  The Sun counts as rising on a date if its centred mean is
higher than 365 days before.
"""

import argparse
import csv
import getpass
import json
import os
import re
import sys
from collections import Counter
from datetime import date, datetime, timedelta
from multiprocessing import Pool
from pathlib import Path

import numpy as np
import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from orbitkeeper import seed, store, sun
from orbitkeeper.spacetrack import IDS_PER_HISTORY, Client, SpaceTrackError
# build and air are imported where they are used: they need pymsis, and the download doesn't.

FIRST, STOP = datetime(2015, 1, 1), datetime(2024, 6, 27)       # before the first LEMUR-2; and up to here
ENDS = [float((STOP - store.ORIGIN).days - 91 * k) for k in range(36)]
AHEAD_DAYS = 90, 180, 365
MODELS = "centred", "trailing", "older"
LEAST_DATES, LEAST_SATELLITES = 24, 3
MOST_STALE_DAYS, LEAST_DROP_KM = 5, 0.3
BLOCK, RESAMPLES, SEED = 4, 10_000, 1

SUN_URL = "https://celestrak.org/SpaceData/SW-All.csv"
MOST_REQUESTS = 280             # in one run.  Space-Track allows 300 an hour
RESULTS = ROOT / "data/mean_check/results.csv"


# The download

def wanted(catalogue):
    """The LEMUR-2s launched in time and never scored."""
    scored = {s["id"] for s in seed.read_satellites() if s["history"] == "1"}
    return [r for r in catalogue if re.match(r"LEMUR.2\b", r["SATNAME"]) and r["OBJECT_TYPE"] == "PAYLOAD"
            and r["LAUNCH"] < f"{STOP:%Y-%m-%d}" and r["NORAD_CAT_ID"] not in scored]


def fetch(client, folder) -> int:
    """Download the catalogue entries, then each history once.  Run again, it carries on."""
    folder, made = Path(folder), 1                              # the login
    catalogue = folder / "catalogue.json"
    if not catalogue.exists():
        store.write_text(catalogue, json.dumps(client._query("satcat/SATNAME/~~LEMUR/CURRENT/Y")))
        made += 1
    satellites = sorted(wanted(json.loads(catalogue.read_text(encoding="utf-8"))), key=lambda r: r["LAUNCH"])
    missing = [r for r in satellites if not store.history_path(folder, r["NORAD_CAT_ID"]).exists()]
    print(f"{len(satellites)} satellites, {len(missing)} histories to download")
    for i in range(0, len(missing), IDS_PER_HISTORY):
        group = missing[i:i + IDS_PER_HISTORY]
        start = date.fromisoformat(group[0]["LAUNCH"])
        made += STOP.year - start.year + 1                      # one request a year
        if made > MOST_REQUESTS:
            print("Stopped before Space-Track's hourly limit.  Run this again in an hour.")
            return 1
        ids = [r["NORAD_CAT_ID"] for r in group]
        store.merge(folder, client.history(ids, start, STOP.date()))
        for sat_id in ids:                                      # no tracking: don't ask again
            path = store.history_path(folder, sat_id)
            if not path.exists():
                store.write_text(path, store.HEADER + "\n")
        print(f"{i + len(group)}/{len(missing)}", flush=True)
    print("All downloaded.")
    return 0


def fetch_sun(folder):
    path = Path(folder) / "SW-All.csv"
    if not path.exists():
        reply = requests.get(SUN_URL, headers={"User-Agent": "orbitkeeper"}, timeout=120)
        reply.raise_for_status()
        read_sun(reply.text)                                    # raises if it isn't the table
        store.write_text(path, reply.text)


def login():
    user = os.environ.get("SPACETRACK_USER") or input("Space-Track email: ")
    return Client(user, os.environ.get("SPACETRACK_PASS") or getpass.getpass("Space-Track password (not shown): "))


# The scoring

def read_sun(text):
    """The measured Sun to 27 June 2024.  The forecast is not used, but air.table wants one."""
    past, _ = sun._parse_celestrak(text)
    daily, keep = sun._daily(text, past), past[0] < ENDS[0] + 1
    end = past[0][keep][-1:], past[1][keep][-1:]
    return sun.Sun((past[0][keep], past[1][keep]), {"mid": end}, {name: x[keep] for name, x in daily.items()})


def tracking(folder, sat_id):
    """Days and heights from 14 days after launch, and none that were scored before."""
    store.HISTORY_START = FIRST         # store.load leaves out the 14 days for launches after this
    t, h = store.load(folder, sat_id)
    return t[t < ENDS[0]], h[t < ENDS[0]]


def look_back(job):
    """One satellite's windows, as rows of the results."""
    from orbitkeeper import build
    sat_id, launch, t, h, ends, activity, densities = job
    rows = []
    for end in ends:
        seen = t <= end
        if not seen.any():
            continue
        found = build._shown(t[seen], h[seen])[2]
        runs = {m: build._look_ahead(t[seen], h[seen], found, activity, densities[m]) for m in MODELS}
        for days in AHEAD_DAYS:
            drops = {m: r[days] for m, r in runs.items() if days in r}
            if drops:
                rows.append({"end": end, "days": days, "id": sat_id, "launch": launch,
                             "stale_days": round(end - t[seen][-1], 2),
                             "real_km": next(iter(drops.values()))["real_km"],
                             **{f"{m}_km": drops[m]["model_km"] if m in drops else None for m in MODELS}})
    return rows


def run(satellites, activity, ends):
    """The rows for satellites given as (id, launch, inclination, days, heights)."""
    from orbitkeeper import air
    tables = {m: air.table(activity, m) for m in ("centred", "trailing")}
    jobs = [(i, launch, t, h, ends, activity,
             {"older": None, **{m: x.at(inclination)._replace(future={}) for m, x in tables.items()}})
            for i, launch, inclination, t, h in satellites if t.size]
    with Pool() as pool:
        return [row for rows in pool.imap(look_back, jobs) for row in rows]


def score(folder):
    folder = Path(folder)
    catalogue = json.loads((folder / "catalogue.json").read_text(encoding="utf-8"))
    activity = read_sun((folder / "SW-All.csv").read_text(encoding="utf-8"))
    satellites = [(r["NORAD_CAT_ID"], r["OBJECT_ID"][:8], float(r["INCLINATION"]),
                   *tracking(folder, r["NORAD_CAT_ID"])) for r in wanted(catalogue)]
    return run(satellites, activity, ENDS)


# The answer

def usable(rows):
    return [r for r in rows if r["stale_days"] <= MOST_STALE_DAYS and r["real_km"] >= LEAST_DROP_KM
            and r["centred_km"] is not None and r["trailing_km"] is not None]


def date_errors(rows):
    """Each date's error for both means, for the dates with enough satellites."""
    errors = {}
    for end in sorted({r["end"] for r in rows}):
        here = [r for r in rows if r["end"] == end]
        if len({r["id"] for r in here}) < LEAST_SATELLITES:
            continue
        errors[end] = {}
        for mean in ("centred", "trailing"):
            by_days = {}
            for r in here:
                by_days.setdefault(r["days"], {}).setdefault(r["launch"], []).append(
                    np.log(r[f"{mean}_km"] / r["real_km"]))
            errors[end][mean] = float(np.mean([np.mean([abs(np.median(x)) for x in launches.values()])
                                               for launches in by_days.values()]))
    return errors


def decide(rows):
    """D, its 90% range and the verdict."""
    d = np.array([e["trailing"] - e["centred"] for e in date_errors(rows).values()])
    starts = np.random.default_rng(SEED).integers(0, d.size, (RESAMPLES, -(-d.size // BLOCK)))
    picks = (starts[:, :, None] + np.arange(BLOCK)) % d.size            # past the last date is the first
    low, high = np.percentile(d[picks.reshape(RESAMPLES, -1)[:, :d.size]].mean(axis=1), (5, 95))
    verdict = "switch" if high < 0 else "keep" if low > 0 else "cannot tell"
    return float(d.mean()), float(low), float(high), verdict


def summary(name, rows):
    """Within 25%, by satellite and by launch, for each model."""
    for days in AHEAD_DAYS:
        for m in MODELS:
            mine = [r for r in rows if r["days"] == days and r[f"{m}_km"] is not None]
            if not mine:
                continue
            ratio, launches = np.array([r[f"{m}_km"] / r["real_km"] for r in mine]), {}
            for r, x in zip(mine, ratio):
                launches.setdefault((r["end"], r["launch"]), []).append(x)
            middle = np.array([np.median(x) for x in launches.values()])
            print(f"{name:12}{days:4} days  {m:9}{(abs(ratio - 1) <= 0.25).sum():5} of {ratio.size:<5}"
                  f" launches {(abs(middle - 1) <= 0.25).sum():4} of {middle.size:<4} median {np.median(ratio):.2f}"
                  f"  10-90% {np.percentile(ratio, 10):.2f}-{np.percentile(ratio, 90):.2f}")


def report(rows) -> int:
    rows = usable(rows)
    errors = date_errors(rows)
    rows = [r for r in rows if r["end"] in errors]
    print(f"{len(errors)} dates, {len({r['id'] for r in rows})} satellites, {len({r['launch'] for r in rows})} launches,"
          f" {len(rows)} windows")
    if errors:
        print(f"From {store.ORIGIN + timedelta(min(errors)):%d %b %Y} to {store.ORIGIN + timedelta(max(errors)):%d %b %Y}."
              f"  Windows: {dict(sorted(Counter(r['days'] for r in rows).items()))}")
    if len(errors) < LEAST_DATES:
        print(f"Under {LEAST_DATES} dates: stopped, and no score shown.")
        return 1
    for mean in ("centred", "trailing"):
        print(f"Error, {mean:9}{np.mean([e[mean] for e in errors.values()]):.3f}")
    d, low, high, verdict = decide(rows)
    print(f"Trailing less centred {d:+.4f}, 90% range {low:+.4f} to {high:+.4f}: {verdict.upper()}\n\nFor information:")
    summary("All", rows)
    for sky in ("rising", "falling"):
        summary(f"Sun {sky}", [r for r in rows if r["sun"] == sky])
    return 0


def phase1(data):
    """The first scoring with this code: all of the build's satellites, looking back from the last day."""
    data = Path(data)
    orbits = {r["NORAD_CAT_ID"]: r for r in json.loads((data / "latest.json").read_text(encoding="utf-8"))["orbits"]}
    satellites = [(p.stem, orbits[p.stem]["OBJECT_ID"][:8], float(orbits[p.stem]["INCLINATION"]),
                   *store.load(data, p.stem)) for p in sorted((data / "history").glob("*.csv")) if p.stem in orbits]
    summary("Phase 1", run(satellites, sun.load(data), [max(t[-1] for *_, t, _ in satellites if t.size)]))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    for name in ("--fetch", "--score", "--phase1"):
        parser.add_argument(name, type=Path, metavar="FOLDER")
    args = parser.parse_args()
    if args.phase1:
        phase1(args.phase1)
        return 0
    if args.fetch:
        try:
            fetch_sun(args.fetch)
            return fetch(login(), args.fetch)
        except (SpaceTrackError, requests.RequestException, ValueError) as error:
            print(f"Stopped: {error}", file=sys.stderr)
            return 1
    if args.score:
        rows = score(args.score)
        t, mean = (lambda s: (s.past[0], s.daily["centred"]))(
            read_sun((args.score / "SW-All.csv").read_text(encoding="utf-8")))
        for r in rows:
            r["sun"] = "rising" if np.interp(r["end"], t, mean) > np.interp(r["end"] - 365, t, mean) else "falling"
        RESULTS.parent.mkdir(parents=True, exist_ok=True)
        with open(RESULTS, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, rows[0].keys(), lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
    with open(RESULTS, encoding="utf-8", newline="") as f:
        text = ("id", "launch", "sun")
        rows = [{k: v if k in text else float(v) if v else None for k, v in r.items()} for r in csv.DictReader(f)]
    return report(rows)


if __name__ == "__main__":
    sys.exit(main())
