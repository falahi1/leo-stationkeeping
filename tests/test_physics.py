"""Physics checks.  Run from the repo root: python -m pytest tests"""

import math
import sys
from pathlib import Path

import pytest
from sgp4.api import Satrec

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

import propagator as prop
from phase2_stationkeeping import hohmann_dv

LINE1, LINE2 = [
    l.strip() for l in (ROOT / "data/nusat26_tle.txt").read_text(encoding="utf-8").splitlines()
    if l.startswith(("1 ", "2 "))
]


def test_density_matches_vallado_table():
    # Vallado, Fundamentals of Astrodynamics and Applications (4th ed.), exponential atmosphere
    for alt_km, rho in [(350, 9.518e-12), (400, 3.725e-12), (500, 6.967e-13),
                        (600, 1.454e-13), (700, 3.614e-14)]:
        assert prop.atm_density(alt_km * 1e3) == pytest.approx(rho, rel=1e-6, abs=0)


def test_density_continuous_at_layer_boundaries():
    for h_km in prop._ATM[1:, 0]:
        below = prop.atm_density(h_km * 1e3 - 1.0)
        above = prop.atm_density(h_km * 1e3)
        assert above / below == pytest.approx(1.0, abs=0.02), f"jump at {h_km} km"


def test_bstar_conversion():
    # rho0 = 2.461e-5 kg/m²/km x 6378.135 km = 0.157 kg/m² per Earth radius
    bstar = Satrec.twoline2rv(LINE1, LINE2).bstar
    assert prop.bstar_to_CdAm(bstar) == pytest.approx(2 * 5.0917e-4 / 0.15697, rel=1e-3)


def test_small_raise_splits_evenly():
    mu, r1, r2 = 398600.4418, 6803.0, 6808.0          # km³/s², km, km
    dv1 = (math.sqrt(2 * mu * r2 / (r1 * (r1 + r2))) - math.sqrt(mu / r1)) * 1e3
    dv2 = (math.sqrt(mu / r2) - math.sqrt(2 * mu * r1 / (r2 * (r1 + r2)))) * 1e3
    assert dv1 == pytest.approx(dv2, rel=1e-3)
    assert hohmann_dv(432.0, 437.0) == pytest.approx(dv1 + dv2, rel=1e-4)


def test_no_decay_without_drag():
    # Drag off: the decay rate must vanish (function floors at 0.005 km/day)
    assert prop.decay_rate(LINE1, LINE2, days=2, Am=0.0) < 0.02
