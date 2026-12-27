"""Find the times an operator raised a satellite, from its tracked heights."""

from typing import NamedTuple

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from orbitkeeper.orbit import burns

# Our choices, carried over from the sketch.
STRAY_KM = 0.4          # a point this far outside what its neighbours agree on is a bad orbit fit
STRAY_POINTS = 6        # neighbours asked on each side, so up to three bad points in a row are caught
MIN_RISE_KM = 0.10      # smallest rise looked for; slower or smaller ones are missed
LEVEL_POINTS = 4        # points in each median height, about a day of tracking

# Our choices, set from the 253 low-orbit histories up to December 2026.
FIT_POINTS = 12         # points in the line on each side, 2 to 5 days: short enough that drag is steady
MIN_RISE_SCATTER = 4    # rise over scatter about those lines: false finds reach 2.9, real lifts start at 4.7


class Lift(NamedTuple):
    t: float            # middle of the lift, days since 1 January 2026
    h1: float           # height just before, km
    h2: float           # height just after, km
    dv_mps: float       # Hohmann transfer from h1 to h2


def find_lifts(t_days, h_km) -> list[Lift]:
    """The lifts in a history sorted by time, oldest first.

    Rises fewer than about six points (two days) apart count as one lift.  A lift hidden
    in a gap is found only if it outweighs the sinking during the gap.
    """
    t, h = _drop_strays(np.asarray(t_days), np.asarray(h_km))
    climbs = _climbs(h)
    lifts = []
    for i, (start, end) in enumerate(climbs):
        # Each side's line stops at the neighbouring climb.
        first = climbs[i - 1][1] if i else 0
        last = climbs[i + 1][0] if i + 1 < len(climbs) else len(h) - 1
        before = slice(max(first, start - FIT_POINTS + 1), start + 1)
        after = slice(end, min(last, end + FIT_POINTS - 1) + 1)
        middle = (t[start] + t[end]) / 2
        h1, scatter1 = _height_at(middle, t[before], h[before])
        h2, scatter2 = _height_at(middle, t[after], h[after])
        # Noisy tracking and rises that don't last fail this test.
        if h2 - h1 > MIN_RISE_SCATTER * max(scatter1, scatter2):
            lifts.append(Lift(float(middle), h1, h2, sum(burns(h1, h2)[0])))
    return lifts


def _drop_strays(t, h):
    """Leave out points well above or below the medians of both the points before and after."""
    if not h.size:
        return t, h
    medians = _running_median(np.pad(h, STRAY_POINTS, mode="edge"), STRAY_POINTS)
    before, after = medians[:h.size], medians[STRAY_POINTS + 1:]
    good = ((h <= np.maximum(before, after) + STRAY_KM)
            & (h >= np.minimum(before, after) - STRAY_KM))
    return t[good], h[good]


def _climbs(h) -> list[tuple[int, int]]:
    """Index of the last point before and the first point after each climb."""
    if h.size < 2 * LEVEL_POINTS:
        return []
    level = _running_median(h, LEVEL_POINTS)
    rise = np.zeros(h.size)     # rise[i]: the points from i on, against those before i
    rise[LEVEL_POINTS:h.size - LEVEL_POINTS + 1] = level[LEVEL_POINTS:] - level[:-LEVEL_POINTS]
    rising = np.flatnonzero(rise > MIN_RISE_KM)
    if not rising.size:
        return []
    climbs = []
    for run in np.split(rising, np.flatnonzero(np.diff(rising) > 1) + 1):
        steepest = run[np.argmax(rise[run])]
        low = run[0] - 1 + np.argmin(h[run[0] - 1:steepest])
        high = steepest + np.argmax(h[steepest:run[-1] + 2])
        climbs.append((int(low), int(high)))
    return climbs


def _height_at(middle, t, h) -> tuple[float, float]:
    """Height carried along the points' own sinking to time middle, and their scatter (rms), km."""
    # Drag only ever lowers the orbit.  Two points are too few to show how fast.
    slope = min(0.0, np.polyfit(t - middle, h, 1)[0]) if t.size > 2 else 0.0
    heights = h - slope * (t - middle)
    height = np.median(heights)
    return float(height), float(np.sqrt(np.mean((heights - height) ** 2)))


def _running_median(h, n):
    return np.median(sliding_window_view(h, n), axis=1)
