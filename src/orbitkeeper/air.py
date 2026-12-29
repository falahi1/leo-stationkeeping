"""Air density from NRLMSISE-00, averaged around the orbit, as a table over days, heights and
inclinations.  pymsis runs the model.  sim.js reads the same table: see build._air_json.

Inputs for a measured day: F10.7 of the day before, the 81-day mean of F10.7 centred on the day
(as in the data MSIS was fitted to) and the day's mean Ap.  In the forecast, both F10.7 values are the
monthly forecast, and Ap is assumed.  Days count from 1 January 2026 UTC.  Each value is for noon UTC:
other hours give up to 1.3% more or less at 450 km, and 4% at 800 km.
Assumes a circular orbit and an even spread of local times.  Most of the satellites here keep to
two local times, which differs by a factor that the drag fit takes in.
"""

import math
from bisect import bisect_right
from multiprocessing import Pool
from typing import NamedTuple

import numpy as np
import pymsis

from orbitkeeper import store
from orbitkeeper.orbit import R_EARTH_M

VERSION = 0                             # NRLMSISE-00.  MSIS 2 may not be used commercially without asking NRL
FLATTENING = 1 / 298.257                # of the Earth, WGS84
POINTS, LOCAL_TIMES = 16, 8             # in the average.  48 and 24 change it by under 0.1%

HEIGHTS_KM = np.arange(140, 1001, 20.0)         # a - 6378.137 km
INCLINATIONS = 28, 40, 52, 66, 80, 97.5         # degrees
FORECAST_STEP_DAYS = 10
OVERLAP_DAYS = 20       # the forecast starts this long before the last measured day, since some
                        # satellites were last tracked before it
FUTURE_AP = 11.0        # assumed: the mean of CelesTrak's daily Ap from 2021 to 2026 is 11.1
CHUNK_DAYS = 30         # days in one job for the workers


def log_density(days, f107, f107a, ap, inclination_deg, heights_km, points=POINTS,
                local_times=LOCAL_TIMES) -> np.ndarray:
    """ln of the mean density in kg/m3 around the orbit, one row per day and one column per height."""
    days, heights_km = np.asarray(days, float), np.asarray(heights_km, float)
    when = np.datetime64("2026-01-01") + np.round(days * 86400).astype("timedelta64[s]")
    round_orbit = (np.arange(points) + 0.5) * 2 * np.pi / points
    # The same latitude comes up twice in each orbit.
    sin_lat, times = np.unique(np.round(np.sin(np.radians(inclination_deg)) * np.sin(round_orbit), 12),
                               return_counts=True)
    longitudes = np.arange(local_times) * 360 / local_times     # at one moment, so every local time
    ap7 = np.repeat(np.asarray(ap, float)[:, None], 7, axis=1)
    total = 0.0
    for s, n in zip(sin_lat, times):
        ground_km = R_EARTH_M / 1000 * (1 - FLATTENING * s**2)
        out = pymsis.calculate(when, longitudes, [math.degrees(math.asin(s))],
                               heights_km + R_EARTH_M / 1000 - ground_km, f107, f107a, ap7, version=VERSION)
        rho = out[..., pymsis.Variable.MASS_DENSITY]
        total = total + n * rho.reshape(days.size, local_times, heights_km.size).mean(axis=1)
    return np.log(total / points)


def drivers(sun, mean81="centred", future_ap=FUTURE_AP) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """F10.7 of the day before, its 81-day mean and Ap for each measured day, with no gaps.

    A missing mean is the nearest one known, a missing Ap the assumed one.
    """
    t, mean, ap = sun.past[0], sun.daily[mean81], sun.daily["ap"]
    known = np.isfinite(mean)
    return (sun.daily["previous"], np.interp(t, t[known], mean[known]),
            np.where(np.isfinite(ap), ap, future_ap))


class Air(NamedTuple):
    """Density for one inclination.  Outside the table's days and heights, the nearest value holds."""
    past_t: list[float]
    past: np.ndarray                    # ln density, a row per day
    future_t: list[float]
    future: dict[str, np.ndarray]       # the same for the Sun cases "low", "mid" and "high"

    def observed(self, t, h_km) -> float:
        """kg/m3 under the measured Sun."""
        return _read(self.past_t, self.past, t, h_km)

    def forecast(self, t, h_km, case) -> float:
        """kg/m3 under the forecast Sun."""
        return _read(self.future_t, self.future[case], t, h_km)


class Table(NamedTuple):
    past_t: np.ndarray
    past: np.ndarray                    # ln density [inclination, day, height]
    future_t: np.ndarray
    future: dict[str, np.ndarray]

    def at(self, inclination_deg) -> Air:
        """Straight lines between the inclinations, and the end ones held beyond them."""
        x = float(np.interp(inclination_deg, INCLINATIONS, range(len(INCLINATIONS))))
        i = min(int(x), len(INCLINATIONS) - 2)

        def between(grid):
            return (1 - x + i) * grid[i] + (x - i) * grid[i + 1]
        return Air(self.past_t.tolist(), between(self.past), self.future_t.tolist(),
                   {case: between(grid) for case, grid in self.future.items()})


def _read(times, grid, t, h_km) -> float:
    """Straight lines in time and a cubic through four heights, both in ln density."""
    t = min(max(t, times[0]), times[-1])
    i = min(bisect_right(times, t), len(times) - 1) - 1
    after = (t - times[i]) / (times[i + 1] - times[i])
    step = HEIGHTS_KM[1] - HEIGHTS_KM[0]
    y = (min(max(h_km, HEIGHTS_KM[0]), HEIGHTS_KM[-1]) - HEIGHTS_KM[0]) / step
    j = min(max(int(y), 1), HEIGHTS_KM.size - 3)
    p = y - j
    weights = (-p * (p - 1) * (p - 2) / 6, (p + 1) * (p - 1) * (p - 2) / 2,
               -(p + 1) * p * (p - 2) / 2, (p + 1) * p * (p - 1) / 6)
    low, high = grid[i, j - 1:j + 3].tolist(), grid[i + 1, j - 1:j + 3].tolist()
    return math.exp(sum(w * (a + after * (b - a)) for w, a, b in zip(weights, low, high)))


_made = {}      # the parts of tables made by this process, so that asking twice costs nothing


def table(sun, mean81="centred", future_ap=FUTURE_AP, workers=None) -> Table:
    """The density for the measured days since the histories start, and for the forecast to its end."""
    since = sun.past[0] >= (store.HISTORY_START - store.ORIGIN).days - 1
    past_t = sun.past[0][since]
    blocks = [(past_t, *(x[since] for x in drivers(sun, mean81, future_ap)))]
    future_t = np.arange(past_t[-1] - OVERLAP_DAYS, sun.end + FORECAST_STEP_DAYS, FORECAST_STEP_DAYS)
    for case in sun.months:
        f107 = sun.forecast(future_t, case)
        blocks.append((future_t, f107, f107, np.full(future_t.size, float(future_ap))))

    blocks = [np.array(block) for block in blocks]                  # rows t, f107, f107a and ap
    keys = [(block.tobytes(), INCLINATIONS, HEIGHTS_KM.tobytes()) for block in blocks]
    missing = {key: block for key, block in zip(keys, blocks) if key not in _made}
    if missing:
        inputs = np.concatenate(list(missing.values()), axis=1)
        jobs = [(*inputs[:, i:i + CHUNK_DAYS], inclination, HEIGHTS_KM)
                for inclination in INCLINATIONS for i in range(0, inputs.shape[1], CHUNK_DAYS)]
        with Pool(workers) as pool:
            rows = np.concatenate(pool.starmap(log_density, jobs, chunksize=1))
        if not np.isfinite(rows).all():
            raise ValueError("MSIS gave a density that is not a number")
        ends = np.cumsum([block.shape[1] for block in missing.values()])[:-1]
        grid = rows.reshape(len(INCLINATIONS), -1, HEIGHTS_KM.size)
        _made.update(zip(missing, np.split(grid, ends, axis=1)))
    past, *futures = (_made[key] for key in keys)
    return Table(past_t, past, future_t, dict(zip(sun.months, futures)))
