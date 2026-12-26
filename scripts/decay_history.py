"""
Measured decay of NUSAT-26 from its tracking history, beside solar activity.
Run from the repo root: python scripts/decay_history.py

Sources (CelesTrak): graph-orbit-data.php (semi-major axis from every published
TLE) and SW-Last5Years.csv (observed F10.7 solar radio flux).  Both are saved to
data/ on first run and reused; delete the two CSVs to refresh.
Altitude here is semi-major axis minus 6378.137 km (CelesTrak's convention),
7.137 km lower than the project's |r| - 6371 km.  Decay rates are unaffected.
"""

import csv
import re
import sys
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

import matplotlib.dates as mdates
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from phase1_altitude_plot import figure_path

NORAD_ID = 52184
START = datetime(2026, 9, 1)                      # start of the plot
HISTORY_START = datetime(2026, 1, 1)              # start of the saved orbit history (used by Phase 2)
ORBIT_URL = f"https://celestrak.org/NORAD/elements/graph-orbit-data.php?CATNR={NORAD_ID}"
SOLAR_URL = "https://celestrak.org/SpaceData/SW-Last5Years.csv"
ORBIT_CSV = ROOT / "data/nusat26_history.csv"
SOLAR_CSV = ROOT / "data/f107_history.csv"

# SGP4 7-day decay rates from the two TLEs (phase1_altitude_plot.py), km/day
TLE_RATES = [(datetime(2026, 9, 26, 14, 30), 0.143), (datetime(2026, 12, 24, 4, 33), 0.045)]


def _get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode("utf-8")


def _save(path, header, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows([header, *rows])


def download():
    if not ORBIT_CSV.exists():
        text = re.search(r'plotData = "([^"]*)"', _get(ORBIT_URL)).group(1)
        rows = [r.split(",") for r in text.strip("|").split("|")[1:]]
        _save(ORBIT_CSV, ["epoch_utc", "alt_km"],
              [(r[0], r[4]) for r in rows if datetime.fromisoformat(r[0]) >= HISTORY_START])
    if not SOLAR_CSV.exists():
        rows = csv.DictReader(_get(SOLAR_URL).splitlines())
        _save(SOLAR_CSV, ["date", "f107_obs_sfu"],
              [(r["DATE"], r["F10.7_OBS"]) for r in rows
               if r["F10.7_DATA_TYPE"] == "OBS" and datetime.fromisoformat(r["DATE"]) >= START])


def load(path):
    """Two-column CSV -> (days since START, values)."""
    with open(path, encoding="utf-8") as f:
        rows = list(csv.reader(f))[1:]
    days = [(datetime.fromisoformat(r[0]) - START).total_seconds() / 86400 for r in rows]
    return np.array(days), np.array([float(r[1]) for r in rows])


def rate_at(centres, days, alt_km, window=7.0):
    """Decay rate (km/day, positive = falling): linear fit in a window about each centre."""
    out = []
    for c in centres:
        m = np.abs(days - c) <= window / 2
        out.append(-np.polyfit(days[m] - c, alt_km[m], 1)[0])
    return np.array(out)


def main():
    download()
    d, alt = load(ORBIT_CSV)
    d, alt = d[d >= 0], alt[d >= 0]
    ds, f107 = load(SOLAR_CSV)

    centres = np.arange(3.5, d[-1] - 3.5 + 1e-9, 1.0)
    rate = rate_at(centres, d, alt)
    weekly = centres[::7]                             # non-overlapping windows
    wk_rate = rate_at(weekly, d, alt)
    wk_f107 = np.array([f107[(ds >= c - 3.5) & (ds < c + 3.5)].mean() for c in weekly])
    r = np.corrcoef(wk_f107, wk_rate)[0, 1]

    print(f"{len(d)} orbit fits, {alt[0]:.2f} -> {alt[-1]:.2f} km in {d[-1] - d[0]:.1f} days")
    print(f"Mean decay            : {(alt[0] - alt[-1]) / (d[-1] - d[0]):.4f} km/day")
    print(f"Largest rise in 3 days: {max((alt[(d > x) & (d <= x + 3)].max(initial=0) - a) for x, a in zip(d, alt)) * 1e3:.0f} m")
    print(f"Weekly rate vs F10.7  : r = {r:.2f}, n = {len(weekly)}")
    for w in (5.0, 7.0, 10.0, 14.0):
        cc = np.arange(7, d[-1] - 7, 1.0)
        x = rate_at(cc, d, alt, w)
        print(f"  window {w:4.0f} d: rate min {x.min():.3f}  max {x.max():.3f}  mean {x.mean():.3f}")
    for t, sgp4 in TLE_RATES:
        c = min((t - START).total_seconds() / 86400, d[-1] - 3.5)
        print(f"  {t:%d %b}: TLE {sgp4:.3f}, measured {rate_at([c], d, alt)[0]:.3f} km/day "
              f"(window centred {START + timedelta(days=c):%d %b})")
    t0 = (TLE_RATES[0][0] - START).total_seconds() / 86400
    a0 = np.interp(t0, d, alt)
    t5 = d[(d > t0) & (alt <= a0 - 5)][0] - t0
    print(f"5 km drop from 26 Sep : {t5:.1f} days measured, {5 / 0.143:.1f} predicted")

    when = lambda x: [START + timedelta(days=float(v)) for v in x]
    ink, blue, ref = "#333333", "#2a78d6", "#777777"
    fig, ax = plt.subplots(3, 1, figsize=(10, 9.5), sharex=True)
    fig.suptitle("NUSAT-26 measured orbit decay, Sep–Dec 2026", fontweight="bold")

    ax[0].plot(when(d), alt, color=blue, lw=2, label="Measured (every published TLE)")
    line = np.array([t0, d[-1]])
    ax[0].plot(when(line), a0 - 0.143 * (line - t0), "--", color=ref, lw=1.5,
               label="Constant 0.143 km/day from 26 Sep TLE")
    ax[0].set_ylabel("Mean altitude, a − 6378.137 (km)")
    ax[0].legend()

    ax[1].plot(when(centres), rate, color=blue, lw=2, label="Measured (7-day fit)")
    ax[1].plot([t for t, _ in TLE_RATES], [v for _, v in TLE_RATES], "D", color=ink, ms=8,
               label="SGP4 forecast from a single TLE")
    ax[1].set_ylabel("Decay rate (km/day)")
    ax[1].set_ylim(0, None)
    ax[1].legend(loc="lower left")

    mean7 = [f107[np.abs(ds + 0.5 - c) <= 3.5].mean() for c in centres]
    ax[2].plot(when(ds + 0.5), f107, ".", color=ref, ms=5, label="Daily")
    ax[2].plot(when(centres), mean7, color=blue, lw=2, label="7-day mean")
    ax[2].set_ylabel("F10.7 solar flux (sfu)")
    ax[2].set_xlabel("Date (UTC, 2026)")
    ax[2].legend(loc="lower left")
    ax[2].xaxis.set_major_locator(mdates.WeekdayLocator(byweekday=mdates.TU, interval=2))
    ax[2].xaxis.set_major_formatter(mdates.DateFormatter("%d %b"))

    for a in ax:
        a.grid(True, alpha=0.25)
        a.spines[["top", "right"]].set_visible(False)
    fig.text(0.01, 0.01, f"NORAD {NORAD_ID}. Orbit and F10.7 data: CelesTrak. "
             f"Weekly decay rate vs F10.7: r = {r:.2f}, n = {len(weekly)} weeks.",
             fontsize=8.5, color=ink)
    fig.tight_layout(rect=(0, 0.025, 1, 1))
    out = figure_path(None, "decay_history", str(ROOT / "figures"))
    fig.savefig(out, dpi=150)
    print(f"Plot saved: {out}")
    plt.show()


if __name__ == "__main__":
    main()
