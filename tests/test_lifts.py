"""Lift finding on real and made-up histories.  Run from the repo root: python -m pytest tests"""

import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from orbitkeeper import store
from orbitkeeper.lifts import find_lifts
from orbitkeeper.orbit import burns


def fixture(sat_id):
    return store.load(ROOT / "tests" / "fixtures", sat_id)


def falling(lifts=(), days=100, noise_km=0.01):
    """A satellite sinking 0.1 km a day from 450 km, with instant lifts [(day, km)]."""
    t = np.arange(0, days, 0.3)
    h = 450 - 0.1 * t + np.random.default_rng(0).normal(0, noise_km, t.size)
    for day, rise_km in lifts:
        h[t > day] += rise_km
    return t, h


def test_nusat26():
    L = find_lifts(*fixture("52184"))
    assert len(L) == 10 and sum(x.dv_mps for x in L) == pytest.approx(36.3, abs=0.5)


def test_iss():
    L = find_lifts(*fixture("25544"))
    assert abs(len(L) - 35) <= 1 and sum(x.dv_mps for x in L) == pytest.approx(43.0, abs=1.0)


# Doves have no engines.  Two were mixed up with their neighbours soon after launch
# (66715, 66736); one had a week of noisy tracking (66730).  The files are cut short.
@pytest.mark.parametrize("sat_id", ["66715", "66730", "66736"])
def test_satellites_without_engines_have_no_lifts(sat_id):
    assert find_lifts(*store.load(ROOT / "tests" / "fixtures" / "doves", sat_id)) == []


def test_steady_fall_has_no_lifts():
    t = np.arange(0, 100, 0.3)
    assert find_lifts(t, 450 - 0.1 * t) == []


def test_gap_is_not_a_lift():                   # 12 days missing, still falling
    t = np.r_[np.arange(0, 40, 0.3), np.arange(52, 90, 0.3)]
    assert find_lifts(t, 450 - 0.1 * t) == []


def test_lift_inside_a_gap_is_found():          # up 3 km at day 46, unseen from day 40 to 52
    t, h = falling([(46, 3)])
    seen = (t < 40) | (t > 52)
    [lift] = find_lifts(t[seen], h[seen])
    assert 40 <= lift.t <= 52 and lift.h2 - lift.h1 == pytest.approx(3, abs=0.05)


def test_known_lift_comes_back():
    [lift] = find_lifts(*falling([(50, 2)]))
    assert lift.t == pytest.approx(50, abs=0.3)
    assert lift.h1 == pytest.approx(445, abs=0.05)
    assert lift.h2 == pytest.approx(447, abs=0.05)
    assert lift.dv_mps == pytest.approx(sum(burns(445, 447)[0]), abs=0.03)


def test_five_day_climb_comes_back():           # up 0.6 km a day from day 50 to 55, on top of the sinking
    t, h = falling()
    h += 0.6 * np.clip(t - 50, 0, 5)
    [lift] = find_lifts(t, h)
    assert lift.t == pytest.approx(52.5, abs=0.5)
    assert lift.h1 == pytest.approx(444.75, abs=0.1)
    assert lift.h2 == pytest.approx(447.75, abs=0.1)


def test_history_ending_three_points_after_a_jump_has_no_lift():
    t, h = falling()
    end = 200
    h[end - 3:end] += [0.35, 0.36, 0.35]
    assert find_lifts(t[:end], h[:end]) == []


@pytest.mark.parametrize("count", [3, 4, 12])   # Space-Track can publish several fits within milliseconds
def test_a_burst_of_epochs_is_not_enough_to_judge_a_lift(count):
    t, h = falling([(50, 2)])
    before, after = t < 50, t > 50
    ms = 1e-8 * np.arange(count)                # days
    spread_km = 0.05 * (-1.0) ** np.arange(count)
    assert find_lifts(np.r_[t[before], 50.3 + ms], np.r_[h[before], 447 + spread_km]) == []
    assert find_lifts(np.r_[49.7 + ms, t[after]], np.r_[445 + spread_km, h[after]]) == []


@pytest.mark.parametrize("later", [52.1, 55])
def test_two_close_lifts_stay_two(later):
    lifts = find_lifts(*falling([(50, 2), (later, 1)]))
    assert [x.t for x in lifts] == pytest.approx([50, later], abs=0.3)
    assert [x.h2 - x.h1 for x in lifts] == pytest.approx([2, 1], abs=0.05)


@pytest.mark.parametrize("width", [1, 3, 5])
def test_stray_points_are_not_a_lift(width):
    t, h = falling()
    h[150:150 + width] += 5
    assert find_lifts(t, h) == []


def test_inputs_are_unchanged():
    t, h = falling([(50, 2)])
    h[100] += 5
    t0, h0 = t.copy(), h.copy()
    find_lifts(t, h)
    assert (t == t0).all() and (h == h0).all()


@pytest.mark.parametrize("n", [0, 1, 2, 5])
def test_too_little_data_has_no_lifts(n):
    assert find_lifts(np.arange(n) * 0.3, np.full(n, 450.0)) == []
