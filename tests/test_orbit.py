"""Orbit maths checks.  Run from the repo root: python -m pytest tests"""

import math
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from orbitkeeper.orbit import burns, height_km, propellant_kg

NUSAT26_MEAN_MOTION = 15.45714027  # rev/day, from data/nusat26_tle.txt


def test_height_matches_stored_tracking():      # NUSAT-26, 26 Sep 2026
    assert height_km(NUSAT26_MEAN_MOTION) == pytest.approx(429.281, abs=0.001)


def test_nusat26_biggest_lift():
    dv, minutes = burns(467.44, 479.37)
    assert sum(map(abs, dv)) == pytest.approx(6.64, abs=0.01) and minutes == pytest.approx(47, abs=0.5)
    dv, minutes = burns(467.44, 479.37, beyond_km=25)
    assert len(dv) == 3 and sum(map(abs, dv)) == pytest.approx(20.5, abs=0.1) and minutes == pytest.approx(94, abs=1)


def test_burn_signs():                          # positive speeds up, negative slows down
    up, _ = burns(467.44, 479.37)
    down, _ = burns(479.37, 467.44)
    over, _ = burns(467.44, 479.37, beyond_km=25)
    assert all(v > 0 for v in up) and all(v < 0 for v in down)
    assert over[0] > 0 and over[1] > 0 and over[2] < 0


def test_hohmann_to_geostationary():            # textbook: 300 km LEO to GEO, 3893 m/s
    dv, _ = burns(300, 35786)
    assert sum(dv) == pytest.approx(3893, abs=1)


def test_fuel_matches_rocket_equation():
    assert propellant_kg(0, 41.5, 220) == 0
    assert propellant_kg(36.3, 41.5, 220) == pytest.approx(41.5 * (1 - math.exp(-36.3 / (220 * 9.80665))))
