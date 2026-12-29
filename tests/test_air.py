"""The NRLMSISE-00 density table: against MSIS itself, Vallado's table and its own limits.  No downloads.
Run from the repo root: python -m pytest tests"""

import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from orbitkeeper import air
from orbitkeeper import sun as sun_module
from orbitkeeper.orbit import R_EARTH_M
from propagator import RE_MEAN, atm_density

SUN = sun_module.load(ROOT / "tests" / "fixtures")
LAST = SUN.past[0][-1]                  # noon on the last measured day


@pytest.fixture(scope="module")
def table():
    return air.table(SUN)


def msis(t, h_km, inclination=97.5, case=None, ap=None):
    """ln density straight from MSIS, for one time: on a measured day at noon, or in a forecast."""
    if case:
        f107 = f107a = float(SUN.forecast(t, case))
        ap = air.FUTURE_AP if ap is None else ap
    else:
        i = int(np.searchsorted(SUN.past[0], t))
        assert SUN.past[0][i] == t
        f107, f107a, ap = (SUN.daily[k][i] for k in ("previous", "centred", "ap"))
    return air.log_density([t], [f107], [f107a], [ap], inclination, h_km)[0]


# --- the orbit average ---

@pytest.mark.parametrize("h_km", [300, 400, 500])
def test_same_order_as_vallado(h_km):
    # Vallado's table is for a mean Sun, which the old model took as 150.
    ours = np.exp(air.log_density([80], [150], [150], [11], 97.5, [h_km]))[0, 0]
    assert 0.5 < ours / atm_density(h_km * 1000 + R_EARTH_M - RE_MEAN, 150) < 2


@pytest.mark.parametrize("inclination", [28, 51.6, 97.5])
def test_the_average_round_the_orbit_has_converged(inclination):
    inputs = [172.5], [140], [130], [15], inclination, [200, 450, 800]
    fine = air.log_density(*inputs, points=48, local_times=24)
    assert air.log_density(*inputs) == pytest.approx(fine, abs=1e-3)


def test_density_falls_with_height_and_rises_with_the_sun_and_ap():
    def at(f107=120, f107a=120, ap=10):
        return air.log_density([10], [f107], [f107a], [ap], 97.5, [200, 400, 600, 800])[0]
    assert (np.diff(at()) < 0).all()
    assert (at(f107=160) > at()).all() and (at(f107a=160) > at()).all() and (at(ap=40) > at()).all()


def test_many_days_at_once_are_the_same_as_one_by_one():
    days, f107, f107a, ap = [0.5, 100.5], [90, 200], [100, 180], [4, 60]
    together = air.log_density(days, f107, f107a, ap, 60, [300, 500])
    for i in range(2):
        alone = air.log_density(days[i:i + 1], f107[i:i + 1], f107a[i:i + 1], ap[i:i + 1], 60, [300, 500])
        assert together[i] == pytest.approx(alone[0], abs=1e-6)


# --- the table ---

def test_the_table_matches_msis_between_its_heights(table):
    pick = np.random.default_rng(0)
    heights, density = np.arange(160, 901, 7.0), table.at(97.5)
    for t in pick.choice(SUN.past[0][-80:], 15, replace=False):
        ours = [density.observed(t, h) for h in heights]
        assert np.log(ours) == pytest.approx(msis(t, heights), abs=0.01)


@pytest.mark.parametrize("case", ["low", "mid", "high"])
def test_the_table_matches_msis_between_its_forecast_days(table, case):
    pick = np.random.default_rng(1)
    heights, density = np.arange(160, 901, 7.0), table.at(97.5)
    for t in LAST + pick.integers(0, int(SUN.end - LAST), 12):      # at noon, like the table
        ours = [density.forecast(t, h, case) for h in heights]
        assert np.log(ours) == pytest.approx(msis(t, heights, case=case), abs=0.01)


def test_the_table_matches_msis_between_its_inclinations(table):
    heights = np.arange(160, 901, 25.0)
    for low, high in zip(air.INCLINATIONS, air.INCLINATIONS[1:]):
        middle, density = (low + high) / 2, table.at((low + high) / 2)
        for t in SUN.past[0][-60::20]:
            ours = [density.observed(t, h) for h in heights]
            assert np.log(ours) == pytest.approx(msis(t, heights, middle), abs=0.01)


def test_the_real_satellites_inclinations_are_near_enough(table):
    for inclination in (97.0, 98.7):            # above 97.5 the last column is held
        ours = [table.at(inclination).observed(LAST, h) for h in (300, 500, 700)]
        assert np.log(ours) == pytest.approx(msis(LAST, [300, 500, 700], inclination), abs=0.01)


def test_ends_are_held(table):
    density = table.at(97.5)
    first, last, top, bottom = SUN.past[0][0], LAST, air.HEIGHTS_KM[-1], air.HEIGHTS_KM[0]
    assert density.observed(first - 500, 400) == density.observed(first, 400)
    assert density.observed(last + 500, 400) == density.observed(last, 400)
    assert density.observed(last, bottom - 40) == density.observed(last, bottom)
    assert density.observed(last, top + 200) == density.observed(last, top)
    assert density.forecast(SUN.end + 500, 400, "mid") == density.forecast(SUN.end + 20, 400, "mid")
    assert table.at(10).observed(last, 400) == table.at(air.INCLINATIONS[0]).observed(last, 400)


def test_missing_ap_or_mean_is_filled():
    daily = {k: v.copy() for k, v in SUN.daily.items()}
    daily["ap"][-1] = np.nan
    daily["centred"][-2:] = np.nan
    gaps = air.drivers(SUN._replace(daily=daily), "centred")
    assert gaps[2][-1] == air.FUTURE_AP
    assert (gaps[1][-2:] == SUN.daily["centred"][-3]).all()
    assert all(np.isfinite(x).all() for x in gaps)


def test_the_assumed_ap_changes_only_the_forecast(monkeypatch):
    # Two inclinations and few days are enough, and quicker.
    monkeypatch.setattr(air, "INCLINATIONS", (52, 97.5))
    monkeypatch.setattr(air, "FORECAST_STEP_DAYS", 400)
    quiet, usual, active = (air.table(SUN, future_ap=ap).at(97.5) for ap in (7, 11, 16))
    t = LAST + 400
    assert quiet.forecast(t, 450, "mid") < usual.forecast(t, 450, "mid") < active.forecast(t, 450, "mid")
    assert quiet.observed(LAST, 450) == active.observed(LAST, 450)


def test_the_trailing_mean_can_be_used_instead(monkeypatch):
    monkeypatch.setattr(air, "INCLINATIONS", (52, 97.5))
    monkeypatch.setattr(air, "FORECAST_STEP_DAYS", 400)
    trailing = air.table(SUN, mean81="trailing").at(97.5)
    i = SUN.past[0].size - 20
    expected = air.log_density([SUN.past[0][i]], *([SUN.daily[k][i]] for k in ("previous", "trailing", "ap")),
                               97.5, [440])[0]
    assert np.log(trailing.observed(SUN.past[0][i], 440)) == pytest.approx(expected[0], abs=1e-3)


# --- its inputs ---

def test_the_daily_inputs_are_the_files():
    t, f107 = SUN.past
    i = int(np.searchsorted(t, 357.5))          # 24 December 2026
    assert t[i] == 357.5
    assert [SUN.daily[k][i] for k in ("previous", "centred", "trailing", "ap")] == [87.9, 105.2, 108.9, 40]
    assert all(v.shape == t.shape for v in SUN.daily.values())
