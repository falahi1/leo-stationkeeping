"""Write the files the web page reads.

Run with src on PYTHONPATH:  python -m orbitkeeper.build --data <folder> --out site/data

Everywhere, t is in days since 1 January 2026 UTC, heights are a - 6378.137 km, null means
not known unless said otherwise, and a satellite is keyed by its catalogue number.

satellites.json   built (UTC), and satellites: the fixed facts, the latest orbit as
                  Space-Track sent it, and the number of lifts, in all and in the 365 days
                  before the build (lifts_12_months).  operator is B for a company, C for a
                  civil agency, D for the military, or two of them.  James Webb has no orbit:
                  far names its entry in far.json.
heights/<id>.json t, h and lifts [t, h1, h2, dv in m/s].  Thinned: see THIN_KM.
forecasts.json    height_km at day t, drop_km_month (tracked), and then either
                  B (drag per kg, m2/kg) and the days it comes down: early, mid and late,
                  where null means still up when the Sun table ends (forecast.end in sun.json);
                  or reason, "short", "steady" or "odd" (see decay.fit_drag).  With "short",
                  short_since says what the tracking starts after: "lift", "gap" or, for a
                  new satellite, "start".
sun.json          F10.7, measured and forecast, and the density table (see _sun_json)
air.json          the air's density under the measured Sun and the middle forecast (see _air_json)
check.json        the model against tracking, two ways (see _along_track and _look_ahead).  compare
                  has the summaries of the second for two other air densities: the older model
                  (Vallado's table scaled with F10.7), and MSIS with the trailing 81-day mean
far.json          where James Webb and the Moon are (see far.py)
"""

import argparse
import gzip
import json
import math
import os
import shutil
import sys
from datetime import date, datetime, timedelta, timezone
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from scipy.stats import theilslopes

import propagator
from orbitkeeper import air, decay, far, lifts, seed, store, sun
from orbitkeeper.orbit import MU_M3_S2, R_EARTH_M, height_km

MAX_AGE = timedelta(days=14)    # an older latest orbit: down, or lost.  Also the most a date may lead
LOW_REV_DAY = 11                # laps a day: more than this is a low orbit, as in site/js/satellites.js
LEAST_B = 0.007                 # m2/kg, the least drag found in the 253 histories
WEBB = "50463"                  # its Space-Track orbit dates from launch week
# What the page needs to place a satellite; each must be a number.
ELEMENTS = ("MEAN_MOTION", "ECCENTRICITY", "INCLINATION", "RA_OF_ASC_NODE", "ARG_OF_PERICENTER",
            "MEAN_ANOMALY", "BSTAR", "MEAN_MOTION_DOT", "MEAN_MOTION_DDOT")

# Rises that are not shown or counted as lifts: catalogue number, and the days they lie between.
# They are still jumps in the height, so the sinking sums leave them out like any lift.
NOT_LIFTS = [
    # Lemur Deanandmaeve, 0.63 km.  NUSAT-51 from the same launch fell by about as much within
    # the same 15 hours: probably the catalogue mixing them up, not proven.
    ("66680", 30, 31),
]

# Our choices.
MAX_FAILED = 10         # satellites whose tracking can't be used, before the build gives up
NEW_DAYS = 250          # a history must begin this soon after launch, or after store.HISTORY_START.
                        # Of the 253, the slowest was first tracked 220 days after launch
THIN_KM = 0.05, 0.1, 0.2, 0.4, 0.8      # height error allowed by thinning: the first that fits
MAX_HEIGHTS_BYTES = 19_500              # the limit is 20 kB
MAX_AIR_BYTES = 150_000                 # gzipped, as the page is sent
LN_STEP, OFFSET_LN_STEP = 0.002, 0.003  # ln(density) in air.json is rounded to these: 0.25% at most in all
MONTH_DAYS = 30.44                      # as in the sketch
MIN_CHECK_DAYS = 150                    # as in the sketch's along-track test
AHEAD_DAYS = 90, 180, 365
CLOSE = 0.25                            # "within 25%"

# From propagator._f107_scale, which has them in its code: height above the mean radius (km)
# where each band starts, and beta in exp(beta * (F10.7 - 150)).
SUN_SCALING = [[0, 0.004], [200, 0.006], [300, 0.010], [400, 0.013], [500, 0.017], [600, 0.020]]
F107_REF = 150.0


class BuildError(Exception):
    """The site can't be built from this data."""


def build(data, out, now=None, session=None, workers=None) -> str:
    """Replace the out folder with files made from the data folder.  Returns the totals.

    Nothing in out changes until every new file is written.
    A satellite whose tracking can't be used is reported and listed without a history.
    """
    data, out = Path(data), Path(out)
    _restore(out)
    now = now or datetime.now(timezone.utc)
    for failure in sun.fetch(data, session, now) + far.fetch(data, session, now):
        print(failure, file=sys.stderr)
    try:
        f107 = sun.load(data)
    except (OSError, *sun.UNREADABLE) as error:
        raise BuildError(f"no usable Sun data ({type(error).__name__}: {error})") from error

    try:
        table = air.table(f107, workers=workers)
        trailing = air.table(f107, "trailing", workers=workers)
    except ValueError as error:
        raise BuildError(f"no air density ({error})") from error

    latest = json.loads((data / "latest.json").read_text(encoding="utf-8"))
    orbits = _current_orbits(latest["orbits"], now)
    if not orbits:
        raise BuildError(f"no orbit in latest.json is under {MAX_AGE.days} days old")
    satellites = [s for s in seed.read_satellites() if s["id"] in orbits or s["id"] == WEBB]
    catalogue = {r["NORAD_CAT_ID"]: r
                 for r in json.loads((data / "catalogue.json").read_text(encoding="utf-8"))}
    density = {}
    for i, r in orbits.items():
        if store.history_path(data, i).exists():
            inclination = float(r["INCLINATION"])
            density[i] = table.at(inclination), trailing.at(inclination)._replace(future={})
    studies = _studies(data, satellites, catalogue, f107, density, now, workers)
    down = _come_down(orbits, studies, f107, table)
    for i in sorted(down):
        print(f"{i} has come down by now, going by its last orbit, so it is left out", file=sys.stderr)
    satellites = [s for s in satellites if s["id"] not in down]
    studies = {i: study for i, study in studies.items() if i not in down}

    new = out.with_name(out.name + ".tmp")
    try:
        if new.exists():
            shutil.rmtree(new)
        (new / "heights").mkdir(parents=True)
    except OSError as error:
        raise BuildError(f"{new} can't be replaced, so {out} keeps the old files ({error})") from error
    for i, study in studies.items():
        store.write_text(new / "heights" / f"{i}.json", study["heights"])
    forecasts = {i: study["forecast"] for i, study in studies.items()}
    files = {"satellites": _satellites_json(satellites, catalogue, orbits, studies, now),
             "forecasts": forecasts,
             "sun": _sun_json(f107),
             "check": _check_json(satellites, studies, catalogue),
             "far": far.load(data)}
    for name, content in files.items():
        store.write_text(new / f"{name}.json", _dumps(content))
    air_text = _dumps(_air_json(table))
    _report_air(air_text)
    store.write_text(new / "air.json", air_text)
    _swap(new, out)

    reasons = [f.get("reason", "forecast") for f in forecasts.values()]
    counts = ", ".join(f"{reasons.count(r)} {r}" for r in ("forecast", "steady", "short", "odd"))
    lifted = [len(study["lifts"]) for study in studies.values() if study["lifts"]]
    return (f"{len(satellites)} satellites, {len(studies)} with heights: {counts}; "
            f"{sum(lifted)} lifts on {len(lifted)}")


def _restore(out):
    """Bring back the old files if a build was killed half way through _swap."""
    old = out.with_name(out.name + ".old")
    if old.exists() and not out.exists():
        os.replace(old, out)


def _swap(new, out):
    """Put the folder new in place of out.  Neither Windows nor Linux can do it in one step."""
    old = out.with_name(out.name + ".old")
    try:
        shutil.rmtree(old, ignore_errors=True)
        if out.exists():
            os.replace(out, old)
        os.replace(new, out)
    except OSError as error:        # on Windows, a file in use is enough
        _restore(out)
        shutil.rmtree(new, ignore_errors=True)
        raise BuildError(f"{out} can't be replaced, so it keeps the old files ({error})") from error
    shutil.rmtree(old, ignore_errors=True)


def _dumps(content) -> str:
    return json.dumps(content, allow_nan=False, ensure_ascii=False, separators=(",", ":")) + "\n"


def _current_orbits(records, now) -> dict[str, dict]:
    """The newest usable orbit of each satellite, leaving out those too old to trust, and those
    that Space-Track gives a day of coming down for."""
    newest, down = {}, set()
    for r in records:
        try:
            i = r["NORAD_CAT_ID"]
            if _day_in(r, "DECAY_DATE"):
                down.add(i)
            epoch = datetime.fromisoformat(r["EPOCH"]).replace(tzinfo=timezone.utc)
            usable = float(r["MEAN_MOTION"]) > 0 and all(math.isfinite(float(r[e])) for e in ELEMENTS)
        except (KeyError, TypeError, ValueError):
            continue
        if usable and abs(now - epoch) <= MAX_AGE and (i not in newest or epoch > newest[i][0]):
            newest[i] = epoch, r
    return {i: r for i, (_, r) in newest.items() if i not in down}


def _come_down(orbits, studies, f107, table=None) -> set[str]:
    """The satellites that must have come down since their newest orbit.

    Orbits stop when a satellite comes down, but also when Space-Track has an outage.  So the
    time gone by is up to the middle one of the low satellites' newest orbits, not up to now.
    (Not up to the newest of all: some orbits, such as Chandra's, are dated a day ahead.)
    A satellite is down if even the slow case of the forecast ends within that time.
    """
    low = {i: ((datetime.fromisoformat(r["EPOCH"]) - store.ORIGIN) / timedelta(days=1),
               height_km(float(r["MEAN_MOTION"])))
           for i, r in orbits.items() if float(r["MEAN_MOTION"]) > LOW_REV_DAY}
    if not low:
        return set()
    usual_t = float(np.median([t for t, _ in low.values()]))
    slower, case = decay.NEAR["late"]
    down = set()
    for i, (t, h) in low.items():
        if t < usual_t:
            B = studies.get(i, {}).get("forecast", {}).get("B", LEAST_B)
            density = table and table.at(float(orbits[i]["INCLINATION"]))
            _, path = decay.sink(h, t, usual_t - t, B * slower, lambda t: f107.forecast(t, case),
                                 density and (lambda t, h_km: density.forecast(t, h_km, case)))
            if path[-1] < decay.STOP_KM + 1:        # it stops there, give or take rounding
                down.add(i)
    return down


FACTS = ("series", "launch_owner", "maker", "model", "size")      # left out of a row where not known


def _satellites_json(satellites, catalogue, orbits, studies, now):
    built_day = (now.replace(tzinfo=None) - store.ORIGIN) / timedelta(days=1)
    rows = []
    for s in satellites:
        i = s["id"]
        listed = catalogue.get(i, {})
        lift_days = [lift.t for lift in studies[i]["lifts"]] if i in studies else []
        rows.append({
            **{k: s[k] for k in ("id", "name", "family", "purpose", "kind", "operator")},
            **{k: s[k] for k in FACTS if s[k]}, **({"mass_about": True} if s["mass_about"] else {}),
            **{k: float(s[k]) if s[k] else None for k in ("mass_kg", "dry_mass_kg")},
            "owner": listed.get("COUNTRY"), "launched": _day_in(listed, "LAUNCH"), "site": listed.get("SITE"),
            "has_history": i in studies, "lifts": len(lift_days),
            "lifts_12_months": sum(t >= built_day - 365 for t in lift_days),
            "orbit": None if i == WEBB else orbits[i], **({"far": "webb"} if i == WEBB else {})})
    return {"built": now.isoformat(timespec="seconds"), "satellites": rows}


def _day_in(record, name) -> str | None:
    """A date in a Space-Track record, or None if it has none that can be read."""
    try:
        return date.fromisoformat(record[name]).isoformat()
    except (KeyError, TypeError, ValueError):
        return None


def _sun_json(f107):
    """observed: daily, from the start of the histories.  forecast: by month, for each case.

    Read both with straight lines between the points, and hold the first or last value before
    or after them, as np.interp does.  After that, floor is the least F10.7 in a forecast.
    Density in kg/m3 at a height above mean_radius_km (not above
    6378.137 km), from the last row of table and of sun_scaling that starts at or below it
    (the first row, if none does):

        table row [h0, rho0, H], sun_scaling row [h0, beta]
        rho = rho0 * exp(-(height - h0) / H) * exp(beta * (F10.7 - f107_ref))
    """
    t, value = f107.past
    first = np.searchsorted(t, (store.HISTORY_START - store.ORIGIN).days) - 1
    t, value = t[max(first, 0):], value[max(first, 0):]
    return {"observed": {"t": t.tolist(), "f107": value.tolist()},
            "forecast": {"end": f107.end, "t": f107.months["mid"][0].tolist(),
                         **{case: f107.months[case][1].round(3).tolist() for case in sun.CASES}},
            "floor": sun.FLOOR,
            "density": {"mean_radius_km": propagator.RE_MEAN / 1000, "f107_ref": F107_REF,
                        "table": propagator._ATM.tolist(), "sun_scaling": SUN_SCALING}}


def _air_json(table):
    """NRLMSISE-00's mean density round an orbit, for site/js/air.js.  See air.py.

    observed_t and forecast_t are the days, heights is [first, step, count] in km.  rows has whole
    numbers, by inclination, then day, then height.  The last inclination has ln(density in kg/m3) in
    units of step, the others how much theirs differs from it in units of offset_step.  Then, to make
    it smaller, each day is less the day before and each height less the one below.
    forecast_t starts on the last measured day.
    """
    ahead = table.future_t >= table.past_t[-1]
    grid = np.concatenate([table.past, table.future["mid"][:, ahead]], axis=1)
    whole = np.round(np.concatenate([(grid[:-1] - grid[-1]) / OFFSET_LN_STEP, grid[-1:] / LN_STEP])).astype(int)
    rows = np.diff(np.diff(whole, axis=1, prepend=0), axis=2, prepend=0)
    first, step_km = air.HEIGHTS_KM[0], air.HEIGHTS_KM[1] - air.HEIGHTS_KM[0]
    return {"inclinations": list(air.INCLINATIONS), "heights": [first, step_km, air.HEIGHTS_KM.size],
            "observed_t": table.past_t.tolist(), "forecast_t": table.future_t[ahead].tolist(),
            "step": LN_STEP, "offset_step": OFFSET_LN_STEP, "rows": rows.ravel().tolist()}


def _report_air(text):
    size = len(gzip.compress(text.encode()))
    if size > MAX_AIR_BYTES:
        print(f"air.json is too big, {size} bytes gzipped", file=sys.stderr)


def _check_json(satellites, studies, catalogue):
    """satellites: real_km and model_km, the real and the modelled drop.  summary: the same
    for "all" and for "doves", which change their drag on purpose, as numbers of satellites
    and the middle, 10% and 90% values of model over real.  Satellites launched together are
    much alike, so "all" also has the number of launches, each judged by its middle satellite."""
    doves = {s["id"] for s in satellites if s["family"] == "Dove"}
    launches = {i: r["OBJECT_ID"][:8] for i, r in catalogue.items() if r.get("OBJECT_ID")}

    def everyone(drops):
        return {**_summary(list(drops.values())), **_by_launch(drops, launches)}

    def test(drops):
        drops = {i: d for i, d in drops.items() if d}
        return {"summary": {"all": everyone(drops),
                            "doves": _summary([d for i, d in drops.items() if i in doves])},
                "satellites": drops}
    return {"along_track": test({i: r["along_track"] for i, r in studies.items()}),
            "look_ahead": {str(days): test({i: r["look_ahead"].get(days) for i, r in studies.items()})
                           for days in AHEAD_DAYS},
            "compare": {name: {str(days): everyone({i: r["compare"][name][days] for i, r in studies.items()
                                                    if days in r["compare"][name]})
                               for days in AHEAD_DAYS}
                        for name in ("older model", "trailing mean")}}


def _by_launch(drops, launches):
    """How many launches, and how many whose middle satellite came within 25%."""
    ratios = {}
    for i, d in drops.items():
        ratios.setdefault(launches.get(i, i), []).append(d["model_km"] / d["real_km"])
    if not ratios:
        return {}
    middle = np.array([np.median(r) for r in ratios.values()])
    return {"launches": len(ratios), "launches_within_25_percent": int((abs(middle - 1) <= CLOSE).sum())}


def _summary(drops):
    if not drops:
        return {"n": 0}
    ratios = np.array([d["model_km"] / d["real_km"] for d in drops])
    low, middle, high = np.percentile(ratios, [10, 50, 90]).round(3).tolist()
    return {"n": len(drops), "within_25_percent": int((abs(ratios - 1) <= CLOSE).sum()),
            "median_ratio": middle, "low_ratio": low, "high_ratio": high}


# --- the tracking, satellite by satellite ---

def _studies(data, satellites, catalogue, f107, density, now, workers) -> dict[str, dict]:
    """What the tracking says of each satellite that has any.  Reports those it can't use."""
    jobs, failed = [], {}
    for s in satellites:
        i = s["id"]
        due = _history_due(_day_in(catalogue.get(i, {}), "LAUNCH"))
        if store.history_path(data, i).exists():
            jobs.append((data, i, f107, due, *density[i]))
        elif s["history"] == "1" and now.replace(tzinfo=None) > due:
            failed[i] = "no history file"
    with Pool(workers) as pool:
        results = dict(zip([job[1] for job in jobs], pool.map(_study, jobs, chunksize=4)))
    failed |= {i: r for i, r in results.items() if isinstance(r, str)}
    for i, error in failed.items():
        print(f"{i} is left without a history: {error}", file=sys.stderr)
    studies = {i: r for i, r in results.items() if isinstance(r, dict)}
    if len(failed) > MAX_FAILED or not studies:
        raise BuildError(f"the tracking of {len(failed)} satellites can't be used, "
                         f"and that of {len(studies)} can")
    _report_sizes(studies)
    return studies


def _report_sizes(studies):
    """Say which height files are coarser than usual, or over the limit all the same."""
    for i, study in studies.items():
        size, error_km = len(study["heights"]), study["thinned_km"]
        if size > MAX_HEIGHTS_BYTES:
            print(f"heights/{i}.json is too big, {size} bytes", file=sys.stderr)
        elif error_km > THIN_KM[0]:
            print(f"heights/{i}.json is thinned to {error_km} km, not {THIN_KM[0]}", file=sys.stderr)


def _history_due(launched) -> datetime:
    """The latest day a satellite's history can begin.  With no launch date, takes it as old."""
    start = datetime.fromisoformat(launched) if launched else store.HISTORY_START
    return max(start, store.HISTORY_START) + timedelta(NEW_DAYS)


def _study(job) -> dict | str | None:
    """What the tracking of one satellite says, what went wrong, or None if there is none to go on.

    The job can end with two densities: the one to use, and the one with the trailing mean to
    compare it with.  Without them the older model is used, and nothing is compared.
    """
    data, sat_id, f107, due, *given = job
    density, trailing = given or (None, None)
    try:
        epochs = store.epochs(data, sat_id)
        if not epochs:
            raise ValueError("no rows")
        if any(later < earlier for earlier, later in zip(epochs, epochs[1:])):
            raise ValueError("times go backwards")
        if epochs[0] > due:             # emptied or cut, and perhaps added to since
            raise ValueError(f"starts on {epochs[0]:%Y-%m-%d}, too late: older rows are missing")
        all_t, all_h = store.load(data, sat_id)
        if not np.isfinite(all_h).all():
            raise ValueError("a height is not a number")
    except (OSError, TypeError, ValueError) as error:       # a damaged file
        return f"{type(error).__name__}: {error}"
    if not all_t.size:
        return None                                         # new: the orbit is still settling
    # Not in a try: an error here is a mistake in the code, and should be loud.
    t, h, found = _shown(all_t, all_h)
    counted = [x for x in found if not any(sat_id == i and first <= x.t <= last
                                           for i, first, last in NOT_LIFTS)]
    heights, thinned_km = _heights_json(t, h, found, counted)
    try:
        forecast = _forecast(t, h, found[-1].t if found else None, f107, density)
        B = forecast.get("B")
        return {"lifts": counted, "heights": heights, "thinned_km": thinned_km,
                "forecast": forecast,
                "along_track": _along_track(t, h, found, B, f107, density) if B else None,
                "look_ahead": _look_ahead(all_t, all_h, found, f107, density),
                "compare": {"older model": _look_ahead(all_t, all_h, found, f107),
                            "trailing mean": _look_ahead(all_t, all_h, found, f107, trailing)} if given else {}}
    except RuntimeError as error:                           # the solver gave up
        return f"{type(error).__name__}: {error}"


def _shown(t, h) -> tuple[np.ndarray, np.ndarray, list]:
    """The heights to go by, and the lifts in them.

    Leaves out bad orbit fits, and everything after a rise that is too new for find_lifts to
    judge.  So the newest point is never above a lift that isn't listed yet.
    """
    while True:
        shown_t, shown_h = _without_new_rise(*_without_strays(t, h))
        seen = t <= shown_t[-1]
        if seen.all():
            return shown_t, shown_h, lifts.find_lifts(t, h)
        # The points left out can have changed which of the others are strays, so start again
        # without them.  Each round has fewer points, so this ends.
        t, h = t[seen], h[seen]


def _without_new_rise(t, h):
    """Stop before a climb until there are four points and a day of tracking from its top.

    Those are the limits in lifts.py, whose climbs these are.  Repeating the newest point
    lets it see one there.  A rise that it then turns down is taken as part of the path.
    """
    while True:
        padded = np.r_[h, np.full(lifts.LEVEL_POINTS - 1, h[-1])]
        for start, top in lifts._climbs(padded):
            after = t[min(top, t.size - 1):]
            if after.size < lifts.MIN_SIDE_POINTS or np.ptp(after) < lifts.MIN_SIDE_DAYS:
                t, h = t[:start + 1], h[:start + 1]     # then look again: an earlier climb may
                break                                   # now be too close to the end
        else:
            return t, h


def _without_strays(t, h):
    """Leave out bad orbit fits, and up to three points at either end that are off the path.

    The stray filter in lifts.py asks the points on both sides, so it can't judge the ends.
    """
    t, h = lifts._drop_strays(t, h)
    for _ in ("newest", "oldest"):
        good = _agreeing(t, h)
        t, h = t[good][::-1], h[good][::-1]     # the second time puts them back in order
    return t, h


def _agreeing(t, h) -> list[int]:
    """All points but those of the last three that are off the path of the ones before.

    Each is compared with the last good point, carried on at the pace of the last six.
    """
    good = list(range(max(0, t.size - lifts.MIN_SIDE_POINTS + 1)))
    for i in range(len(good), t.size):
        before = good[-lifts.STRAY_POINTS:]
        if len(before) == lifts.STRAY_POINTS and np.ptp(t[before]) > 0:
            pace = min(0.0, theilslopes(h[before], t[before])[0])   # drag only ever lowers the orbit
            if abs(h[i] - h[before[-1]] - pace * (t[i] - t[before[-1]])) > lifts.STRAY_KM:
                continue
        good.append(i)
    return good


def _forecast(t, h, last_lift, f107, density=None):
    """This satellite's entry in forecasts.json."""
    starts = {"start": t[0]}
    gaps = t[1:][np.diff(t) >= decay.GAP_DAYS]
    if gaps.size:
        starts["gap"] = gaps[-1]
    if last_lift is not None:
        starts["lift"] = last_lift + decay.LIFT_DAYS
    since = max(starts, key=starts.get)
    start = max(starts[since], t[-1] - decay.WINDOW_DAYS)
    days = t[-1] - start
    drop_km_month = None
    if days >= decay.MIN_WINDOW_DAYS:
        if last_lift is not None:       # its climb can go on, or be out of sight, for days more
            tops = [t[top] for low, top in lifts._climbs(h) if t[low] <= last_lift]
            start = max([start, *tops[-1:]])
        drop_km_month = round((np.interp(start, t, h) - h[-1]) / (t[-1] - start) * MONTH_DAYS, 3)
    entry = {"t": round(t[-1], 2), "height_km": round(h[-1], 2), "drop_km_month": drop_km_month}

    B = decay.fit_drag(t, h, last_lift, f107, density)
    if isinstance(B, str):
        return {**entry, "reason": B, **({"short_since": since} if B == "short" else {})}
    dates = decay.forecast(h[-1], t[-1], B, f107, density)
    return {**entry, "B": float(f"{B:.5g}"),
            **{k: None if d is None else round(t[-1] + d, 1) for k, d in dates.items()}}


def _heights_json(t, h, found, counted) -> tuple[str, float]:
    """The height file, and the error allowed in it.

    Keeps the points around every rise found, but lists only the counted ones.
    """
    t_out, h_out = np.round(t, 3), np.round(h, 2)
    alone = np.r_[np.diff(t_out) > 0, True]     # one point for each time as written
    t, h, t_out, h_out = t[alone], h[alone], t_out[alone], h_out[alone]
    must = {0, t.size - 1}
    for lift in found:
        after = int(np.searchsorted(t, lift[0]))
        must.update(range(max(0, after - 2), min(t.size, after + 2)))
    rows = [[round(x, digits) for x, digits in zip(lift, (2, 2, 2, 3))] for lift in counted]
    for error_km in THIN_KM:
        keep = _thin(t, h, sorted(must), error_km)
        text = _dumps({"t": t_out[keep].tolist(), "h": h_out[keep].tolist(), "lifts": rows})
        if len(text) <= MAX_HEIGHTS_BYTES:
            break
    return text, error_km


def _thin(t, h, must, error_km) -> list[int]:
    """Points that straight lines can join, missing none of the rest by more than error_km."""
    keep, spans = set(must), list(zip(must, must[1:]))
    while spans:
        a, b = spans.pop()
        if b - a < 2:
            continue
        miss = abs(h[a:b + 1] - np.interp(t[a:b + 1], t[[a, b]], h[[a, b]]))
        worst = a + int(miss.argmax())
        if miss.max() > error_km:
            keep.add(worst)
            spans += [(a, worst), (worst, b)]
    return sorted(keep)


def _along_track(t, h, found, B, f107, density=None) -> dict | None:
    """The drag of the last 60 days, tried on everything before them.

    Adds up the modelled fall at the tracked heights, so an error can't grow.  The real
    fall is the change in height plus what the lifts put back.
    """
    end = t[-1] - decay.WINDOW_DAYS
    if end - t[0] < MIN_CHECK_DAYS:
        return None
    edges = np.linspace(t[0], end, math.ceil(end - t[0]) + 1)      # steps of about a day
    middles = (edges[:-1] + edges[1:]) / 2
    model_km = 0.0
    for day, height_km in zip(middles, np.interp(middles, t, h)):
        a_m = height_km * 1000 + R_EARTH_M
        rho = (density.observed(day, height_km) if density else
               propagator.atm_density(a_m - propagator.RE_MEAN, float(f107.observed(day))))
        model_km += B * rho * math.sqrt(MU_M3_S2 * a_m) * 86.4 * (edges[1] - edges[0])  # 86400 s, km
    lifted = sum(lift.h2 - lift.h1 for lift in found if lift.t <= end)
    real_km = h[0] - np.interp(end, t, h) + lifted
    return {"from": round(t[0], 2), "to": round(end, 2),
            "real_km": round(real_km, 3), "model_km": round(model_km, 3)}


def _look_ahead(t, h, found, f107, density=None) -> dict[int, dict]:
    """What the model would have said 90, 180 and 365 days ago, under the Sun that followed.

    Uses only what would have been shown then.  Skips a satellite lifted after that.  If the
    model came down, its drop is to 160 km, so really more.
    """
    last_t, last_h = (x[-1] for x in _shown(t, h)[:2])
    results = {}
    for days in AHEAD_DAYS:
        past = t <= last_t - days
        if not past.any():
            continue
        past_t, past_h, known = _shown(t[past], h[past])
        if any(lift.t > past_t[-1] for lift in found):
            continue
        B = decay.fit_drag(past_t, past_h, known[-1].t if known else None, f107, density)
        if isinstance(B, str):
            continue
        _, path = decay.sink(past_h[-1], past_t[-1], last_t - past_t[-1], B, f107.observed,
                             density and density.observed)
        results[days] = {"from": round(past_t[-1], 2), "to": round(last_t, 2),
                         "real_km": round(past_h[-1] - last_h, 3),
                         "model_km": round(past_h[-1] - path[-1], 3)}
    return results


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--data", required=True, type=Path, help="folder holding the data")
    parser.add_argument("--out", required=True, type=Path, help="folder to replace, e.g. site/data")
    args = parser.parse_args(argv)
    try:
        print(build(args.data, args.out))
    except BuildError as error:
        print(f"Stopped: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
