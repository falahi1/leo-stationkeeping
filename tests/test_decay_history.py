"""Checks on the measured-decay analysis.  Run: python -m pytest tests"""

import math
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import decay_history as dh
import phase2_stationkeeping as sk


def test_rate_recovers_known_slope():
    rng = np.random.default_rng(0)
    days = np.sort(rng.uniform(0, 30, 150))
    alt = 430.0 - 0.12 * days
    assert dh.rate_at([5.0, 15.0, 25.0], days, alt) == pytest.approx([0.12] * 3, rel=1e-6)


def test_history_matches_saved_tle():
    # Kepler's third law on the saved TLE's mean motion (epoch 2026 day 269.60424588)
    n = 15.45714027 * 2 * math.pi / 86400                      # rad/s
    a_km = (398600.4418 / n**2) ** (1 / 3)
    days, alt = dh.load(dh.ORBIT_CSV)
    epoch = 269.60424588 - 244                                 # 1 Sep 2026 = day 244
    i = int(np.argmin(np.abs(days - epoch)))
    assert days[i] == pytest.approx(epoch, abs=1e-4)
    assert alt[i] == pytest.approx(a_km - 6378.137, abs=0.01)


def test_drop_time_constant_rate():
    # Constant decay: every drop takes depth / rate
    days = np.arange(0, 200, 0.05)
    lo, med, hi = sk.measured_drop_times(days, 450.0 - 0.1 * days, 5.0)
    assert (lo, med, hi) == pytest.approx((50.0, 50.0, 50.0), abs=0.06)


def test_drop_time_brackets_varying_rate():
    # Rate 0.1 + 0.05 cos(2 pi t / 27) km/day.  Over 13.5 days the drop is
    # 1.35 +/- 0.05 * 27 / pi km, so the extreme times bracket 13.5 days.
    days = np.arange(0, 200, 0.05)
    alt = 450.0 - 0.1 * days - 0.05 * 27 / (2 * math.pi) * np.sin(2 * math.pi * days / 27)
    fast = 1.35 + 0.05 * 27 / math.pi
    slow = 1.35 - 0.05 * 27 / math.pi
    assert sk.measured_drop_times(days, alt, fast)[0] == pytest.approx(13.5, abs=0.1)
    assert sk.measured_drop_times(days, alt, slow)[2] == pytest.approx(13.5, abs=0.1)


def test_drop_time_needs_two_drops_of_history():
    days = np.arange(0, 100, 0.05)
    assert sk.measured_drop_times(days, 450.0 - 0.1 * days, 6.0) is None


def test_history_has_no_orbit_raise():
    # A raise would corrupt the drop times; tracking noise is below 0.05 km
    _, alt = sk.load_history("52184")
    assert np.diff(alt).max() < 0.05


def test_simulated_range_scales_with_solar_factor():
    l1, l2 = [l.strip() for l in (ROOT / "data/nusat26_tle.txt").read_text(encoding="utf-8").splitlines()
              if l.startswith(("1 ", "2 "))]
    base, double = (sk.simulate("x", l1, l2, 437.0, 5.0, 90.0, 65.0, 40.0,
                                solar_factor=s, decay_rate_override=0.115) for s in (1.0, 2.0))
    assert base["interval_days"] == pytest.approx(10 / 0.115)
    assert base["interval_range"][0] < base["interval_days"] < base["interval_range"][2]
    assert double["interval_range"] == sk.measured_drop_times(*sk.load_history("52184"), 5.0)
