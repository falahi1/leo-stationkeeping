"""Sun activity, the sinking model, the drag fit and the forecast.  No downloads.
Run from the repo root: python -m pytest tests"""

import json
import math
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from orbitkeeper import air, decay, store
from orbitkeeper import sun as sun_module
from orbitkeeper.lifts import find_lifts
from orbitkeeper.orbit import MU_M3_S2, R_EARTH_M

FIXTURES = ROOT / "tests" / "fixtures"
SUN = sun_module.load(FIXTURES)


def day(text):
    return (datetime.fromisoformat(text) - store.ORIGIN).total_seconds() / 86400


def drag_and_forecast(sat_id):
    t, h = store.load(FIXTURES, sat_id)
    B = decay.fit_drag(t, h, find_lifts(t, h)[-1].t, SUN)
    return B, t[-1], decay.forecast(h[-1], t[-1], B, SUN)


def tracked(B, h_km=450, days=60, t0=290.0):
    """Made-up tracking, a point every 0.3 days, of a satellite sinking under the past Sun."""
    t = np.arange(t0, t0 + days, 0.3)
    return t, np.interp(t, *decay.sink(h_km, t0, days, B, SUN.observed))


# --- sinking ---

def test_constant_density_matches_the_exact_solution(monkeypatch):
    monkeypatch.setattr(decay, "atm_density", lambda alt_m, f107: 1e-12)
    B, a0_m = 0.02, 450e3 + R_EARTH_M
    k = B * 1e-12 * math.sqrt(MU_M3_S2)

    _, h = decay.sink(450, 0, 1, B, lambda t: 100)
    assert 450 - h[-1] == pytest.approx(k * math.sqrt(a0_m) * 86400 / 1000, rel=1e-3)

    # da/dt = -k sqrt(a) gives sqrt(a) = sqrt(a0) - k t / 2.
    t, h = decay.sink(450, 0, 1000, B, lambda t: 100)
    exact = ((math.sqrt(a0_m) - k * t * 86400 / 2) ** 2 - R_EARTH_M) / 1000
    assert t[-1] == 1000 and h == pytest.approx(exact, abs=1e-3)


def test_density_is_asked_above_the_mean_radius(monkeypatch):
    asked = []

    def density(alt_m, f107):
        asked.append((alt_m, f107))
        return 1e-12
    monkeypatch.setattr(decay, "atm_density", density)
    decay.sink(450, 0, 1, 0.02, lambda t: 123)
    assert asked[0] == pytest.approx((457137, 123))


def test_sinking_ends_at_160_km():
    t, h = decay.sink(300, 5, 1000, 0.02, lambda t: 150)
    assert t[0] == 5 and h[0] == 300 and t[-1] < 1005
    assert h[-1] == pytest.approx(160, abs=1e-6) and (np.diff(h) < 0).all()
    t, h = decay.sink(155, 5, 1000, 0.02, lambda t: 150)
    assert list(t) == [5] and list(h) == [155]


def test_a_solver_failure_is_never_a_date(monkeypatch):
    failed = SimpleNamespace(status=-1, message="step size became too small",
                             t=np.array([5.0, 6.0]), y=np.array([[6.7e6, 6.6e6]]))
    monkeypatch.setattr(decay, "solve_ivp", lambda *args, **kwargs: failed)
    with pytest.raises(RuntimeError, match="too small"):
        decay.sink(300, 5, 1000, 0.02, lambda t: 150)


# --- drag ---

@pytest.mark.parametrize("B", [0.005, 0.02, 0.07])
def test_known_drag_comes_back(B):
    assert decay.fit_drag(*tracked(B), None, SUN) == pytest.approx(B, rel=0.01)


def test_drag_uses_only_tracking_after_the_last_lift():
    t, h = tracked(0.02)
    h[t < 310] -= 2
    assert decay.fit_drag(t, h, 310, SUN) == pytest.approx(0.02, rel=0.01)


def test_drag_uses_only_tracking_after_a_long_gap():        # a 2 km lift hidden in the gap
    t, h = tracked(0.02)
    h[t < 312] -= 2
    seen = (t < 302) | (t > 312.5)
    assert decay.fit_drag(t[seen], h[seen], None, SUN) == pytest.approx(0.02, rel=0.01)


def test_too_little_tracking_is_short():
    t, h = tracked(0.02)
    assert decay.fit_drag(t, h, t[-1] - 20, SUN) == "short"
    assert decay.fit_drag(*tracked(0.02, days=20), None, SUN) == "short"
    seen = (t < 320) | (t > 331)                            # 19 days since an 11-day gap
    assert decay.fit_drag(t[seen], h[seen], None, SUN) == "short"
    assert decay.fit_drag(*tracked(0.02, days=28), None, SUN) == "short"
    few = np.linspace(0, 133, 12).astype(int)               # 12 points over 40 days
    assert decay.fit_drag(t[few], h[few], None, SUN) == "short"
    assert decay.fit_drag(t[:0], h[:0], None, SUN) == "short"


def test_a_stray_point_at_each_end_does_not_move_the_drag():
    t, h = tracked(0.02)
    h[0] += 5
    h[-1] -= 5
    assert decay.fit_drag(t, h, None, SUN) == pytest.approx(0.02, rel=0.01)


def test_drag_that_cannot_be_fitted_gives_a_reason():
    t = np.arange(290, 350, 0.3)
    assert decay.fit_drag(t, 700 - 0.002 * t, None, SUN) == "steady"    # 0.1 km in 60 days
    assert decay.fit_drag(t, 700 - 0.1 * t, None, SUN) == "odd"         # brought down on purpose
    assert decay.fit_drag(t, 260 - 0.01 * t, None, SUN) == "steady"     # held up: air alone takes far more


# --- forecast ---

def test_nusat26_forecast():
    _, t0, days = drag_and_forecast("52184")
    down = {k: store.ORIGIN + timedelta(days=t0 + d) for k, d in days.items()}
    assert {k: (d.year, d.month) for k, d in down.items()} == {
        "early": (2027, 4), "mid": (2027, 12), "late": (2030, 1)}


def test_halving_the_largest_step_hardly_moves_nusat26(monkeypatch):
    B, t0, days = drag_and_forecast("52184")
    h0 = store.load(FIXTURES, "52184")[1][-1]
    monkeypatch.setattr(decay, "MAX_STEP_DAYS", decay.MAX_STEP_DAYS / 2)
    assert decay.forecast(h0, t0, B, SUN)["mid"] == pytest.approx(days["mid"], abs=1)


def test_a_satellite_about_to_come_down_gets_the_narrow_range():
    _, t0, days = drag_and_forecast("56203")                # NUSAT-37, 312 km
    assert days["mid"] < 45

    def left(h_km, B, case):
        return decay.sink(h_km, t0, 1000, B, lambda t: SUN.forecast(t, case))[0][-1] - t0
    t, h = store.load(FIXTURES, "56203")
    B = decay.fit_drag(t, h, find_lifts(t, h)[-1].t, SUN)
    assert days["early"] == pytest.approx(left(h[-1], B / 0.7, "high"), abs=0.01)
    assert days["late"] == pytest.approx(left(h[-1], B / 1.5, "low"), abs=0.01)


def test_just_over_45_days_gets_the_wide_range():
    h_km, t0, B = 321, 360, 0.02
    days = decay.forecast(h_km, t0, B, SUN)
    assert 45 < days["mid"] < 47
    for name, drag, case in (("early", 2.5, "high"), ("late", 1 / 2.3, "low")):
        t, _ = decay.sink(h_km, t0, 1000, B * drag, lambda t: SUN.forecast(t, case))
        assert days[name] == pytest.approx(t[-1] - t0, abs=0.01)


def test_still_up_when_the_sun_table_ends_is_none():
    assert decay.forecast(800, 360, 0.01, SUN) == {"early": None, "mid": None, "late": None}
    days = decay.forecast(575, 360, 0.02, SUN)
    assert days["early"] < SUN.end - 360 and days["late"] is None


# --- the same with NRLMSISE-00 in place of the old density ---

@pytest.fixture(scope="module")
def msis():
    return air.table(SUN).at(97.5)


@pytest.mark.parametrize("B", [0.005, 0.02, 0.07])
def test_known_drag_comes_back_with_msis(msis, B):
    t = np.arange(290, 350, 0.3)
    h = np.interp(t, *decay.sink(450, 290.0, 60, B, None, msis.observed))
    assert decay.fit_drag(t, h, None, SUN, msis) == pytest.approx(B, rel=0.01)
    old = decay.fit_drag(t, h, None, SUN)               # and it is not the old model that did it
    assert not isinstance(old, str) and old != pytest.approx(B, rel=0.02)


def test_sinking_with_msis_follows_its_density(msis):
    _, h = decay.sink(450, 340, 1, 0.02, None, msis.observed)
    a_m = 450e3 + R_EARTH_M
    mean = np.mean([msis.observed(t, 450) for t in np.linspace(340, 341, 101)])
    rate = 0.02 * mean * math.sqrt(MU_M3_S2 * a_m) * 86.4                           # km a day
    assert 450 - h[-1] == pytest.approx(rate, rel=0.02)


class Storm:
    """Steady air, but ten times as dense for a day."""
    @staticmethod
    def observed(t, h_km):
        return 1e-12 * (1 + 9 * max(0, 1 - abs(t - 331.7)))


def test_a_one_day_storm_is_not_stepped_over():
    t = np.arange(290, 350, 0.3)
    fall = 0.02 * 1e-12 * math.sqrt(MU_M3_S2 * (450e3 + R_EARTH_M)) * 86.4      # km a day, nearly steady
    fine = np.linspace(290, 350, 60001)
    dense = np.array([Storm.observed(x, 450) for x in fine]) / 1e-12
    h = 450 - fall * np.interp(t, fine, np.r_[0, np.cumsum((dense[1:] + dense[:-1]) / 2 * np.diff(fine))])
    assert decay.fit_drag(t, h, None, SUN, Storm) == pytest.approx(0.02, rel=0.005)


def test_an_msis_forecast_uses_each_case_and_has_converged(msis, monkeypatch):
    days = decay.forecast(420, 360, 0.02, SUN, msis)
    for name, drag, case in (("early", 2.5, "high"), ("mid", 1, "mid"), ("late", 1 / 2.3, "low")):
        t, _ = decay.sink(420, 360, SUN.end - 360, 0.02 * drag, None, lambda t, h: msis.forecast(t, h, case))
        assert days[name] == pytest.approx(t[-1] - 360, abs=0.01)
    monkeypatch.setattr(decay, "MAX_STEP_DAYS", decay.MAX_STEP_DAYS / 2)
    assert decay.forecast(420, 360, 0.02, SUN, msis)["mid"] == pytest.approx(days["mid"], abs=1)


# --- Sun activity ---

def test_observed_sun_holds_the_last_measured_value():
    assert SUN.observed(day("2026-12-24T12:00")) == 92.0
    assert SUN.observed(day("2026-12-25T00:00")) == pytest.approx((92.0 + 95.6) / 2)
    assert SUN.observed(day("2027-02-01")) == 95.6          # the file has predictions here


def test_a_filled_in_day_counts_as_measured():
    assert SUN.observed(day("2026-05-09T12:00")) == 122.6


def test_sun_forecast_joins_noaa_to_celestrak():
    at = day("2030-12-15")                                  # NOAA's last month
    assert [SUN.forecast(at, c) for c in ("low", "mid", "high")] == [67.8, 70.3, 72.7]
    at = day("2034-02-15")                                  # CelesTrak: 148.0
    assert [SUN.forecast(at, c) for c in ("low", "mid", "high")] == pytest.approx([118.4, 148.0, 177.6])
    assert SUN.forecast(day("2041-08-15"), "low") == 67     # never below the floor
    assert store.ORIGIN.date() + timedelta(days=SUN.end) == date(2041, 10, 15)


NOW = datetime(2026, 12, 27, 12, tzinfo=timezone.utc)
FILES = {name: (FIXTURES / "sun" / name).read_text() for name in sun_module.SOURCES}


class Reply:
    def __init__(self, text, status_code=200):
        self.text, self.status_code = text, status_code


class Session:
    """Answers with the fixture files, or with what replies says for a file name."""

    def __init__(self, **replies):
        self.headers, self.asked, self.replies = {}, [], replies

    def get(self, url, timeout):
        name = url.split("/")[-1]
        self.asked.append(name)
        reply = self.replies.get(name.split(".")[0].replace("-", "_"), Reply(FILES[name]))
        if isinstance(reply, Exception):
            raise reply
        return reply


@pytest.mark.parametrize("days, old", [(0, False), (6.9, False), (7.1, True), (60, True)])
def test_old_measurements_of_the_sun_are_reported(capsys, days, old):
    last = SUN.past[0][-1]
    now = (store.ORIGIN + timedelta(days=float(last + days))).replace(tzinfo=timezone.utc)
    assert sun_module.main(["--data", str(FIXTURES)], now) == (1 if old else 0)
    out = capsys.readouterr().out
    assert "last measured on" in out and out.startswith("::error::") is old


def test_fetch_downloads_at_most_once_a_day(tmp_path):
    session = Session()
    assert sun_module.fetch(tmp_path, session, NOW) == []
    assert session.asked == list(FILES) and session.headers["User-Agent"] == "orbitkeeper"
    assert sun_module.load(tmp_path).observed(358) == SUN.observed(358)

    assert sun_module.fetch(tmp_path, session, NOW + timedelta(hours=23)) == []
    assert len(session.asked) == 2
    sun_module.fetch(tmp_path, session, NOW + timedelta(hours=25))
    assert len(session.asked) == 4


@pytest.mark.parametrize("bad", [
    requests.ConnectionError("down"), Reply("busy", 503), Reply("<html>Busy</html>"), Reply(""),
    Reply("<html>" + "x" * 200_000),                                    # over csv's limit for a field
    Reply("DATE,F10.7_OBS,F10.7_DATA_TYPE\n2026-12-25,95.6,OBS\n")])     # cut off: no forecast rows
def test_a_failed_download_keeps_the_old_file(tmp_path, bad):
    sun_module.fetch(tmp_path, Session(), NOW)
    later = NOW + timedelta(days=2)
    [problem] = sun_module.fetch(tmp_path, Session(SW_Last5Years=bad), later)
    assert "SW-Last5Years.csv" in problem
    assert (tmp_path / "sun" / "SW-Last5Years.csv").read_text() == FILES["SW-Last5Years.csv"]

    session = Session()                                     # only the failed file is asked for again
    assert sun_module.fetch(tmp_path, session, later + timedelta(hours=6)) == []
    assert session.asked == ["SW-Last5Years.csv"]


@pytest.mark.parametrize("change", [
    lambda text: text.replace("AP_AVG", "AP_MEAN"),                     # a column renamed
    lambda text: "\n".join([text.splitlines()[0]] + [                   # or emptied
        ",".join([*row.split(",")[:3], "", "", row.split(",")[-1]]) for row in text.splitlines()[1:]])])
def test_a_file_without_what_msis_needs_is_refused(tmp_path, change):
    sun_module.fetch(tmp_path, Session(), NOW)
    session = Session(SW_Last5Years=Reply(change(FILES["SW-Last5Years.csv"])))
    assert len(sun_module.fetch(tmp_path, session, NOW + timedelta(days=2))) == 1
    assert (tmp_path / "sun" / "SW-Last5Years.csv").read_text() == FILES["SW-Last5Years.csv"]


@pytest.mark.parametrize("bad", ["{}", "[]", "[1]", '[{"time-tag": "2026-06"}]', "<html>"])
def test_a_bad_noaa_file_is_refused(tmp_path, bad):
    sun_module.fetch(tmp_path, Session(), NOW)
    session = Session(predicted_solar_cycle=Reply(bad))
    assert len(sun_module.fetch(tmp_path, session, NOW + timedelta(days=2))) == 1
    assert sun_module.load(tmp_path).end == SUN.end


@pytest.mark.parametrize("record", [
    "", "[]", "{", '{"SW-Last5Years.csv": "yesterday"}', '{"SW-Last5Years.csv": 5}',
    '{"SW-Last5Years.csv": "2027-06-01T00:00:00+00:00"}'])              # in the future
def test_a_bad_download_record_means_download_again(tmp_path, record):
    sun_module.fetch(tmp_path, Session(), NOW)
    (tmp_path / "sun" / "retrieved.json").write_text(record)
    session = Session()
    assert sun_module.fetch(tmp_path, session, NOW) == []
    assert session.asked == list(FILES)
    sun_module.fetch(tmp_path, session, NOW)                # and the record is good again
    assert len(session.asked) == 2


def test_a_missing_file_is_downloaded_whatever_the_record_says(tmp_path):
    sun_module.fetch(tmp_path, Session(), NOW)
    (tmp_path / "sun" / "SW-Last5Years.csv").unlink()
    session = Session()
    assert sun_module.fetch(tmp_path, session, NOW) == []
    assert session.asked == ["SW-Last5Years.csv"]


def cut_short():
    """Both files as they would be if the download stopped after three forecast months."""
    lines = FILES["SW-Last5Years.csv"].splitlines()
    first = next(i for i, line in enumerate(lines) if line.endswith("PRM"))
    noaa = json.loads(FILES["predicted-solar-cycle.json"])[:3]
    return {"SW_Last5Years": Reply("\n".join(lines[:first + 3])),
            "predicted_solar_cycle": Reply(json.dumps(noaa))}


def test_a_forecast_cut_short_never_replaces_a_longer_one(tmp_path):
    sun_module.fetch(tmp_path, Session(), NOW)
    failures = sun_module.fetch(tmp_path, Session(**cut_short()), NOW + timedelta(days=2))
    assert len(failures) == 2 and all("ends" in f for f in failures)
    for name, text in FILES.items():
        assert (tmp_path / "sun" / name).read_text() == text


def test_any_good_file_replaces_one_that_cannot_be_read(tmp_path):
    sun_module.fetch(tmp_path, Session(), NOW)
    for name in FILES:
        (tmp_path / "sun" / name).write_text("<html>" + "x" * 200_000)
    assert sun_module.fetch(tmp_path, Session(**cut_short()), NOW + timedelta(days=2)) == []
    sun_module.load(tmp_path)
