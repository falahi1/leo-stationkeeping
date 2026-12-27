"""The files the page reads, and the Webb and Moon positions.  No downloads.
Run from the repo root: python -m pytest tests"""

import json
import math
import shutil
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pytest
import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from orbitkeeper import build, decay, far, store, sun
from orbitkeeper.lifts import find_lifts
from propagator import atm_density

FIXTURES = ROOT / "tests" / "fixtures"
NOW = datetime(2026, 12, 27, 18, tzinfo=timezone.utc)
SUN = sun.load(FIXTURES)
REPLIES = {i: (FIXTURES / f"horizons_{i}.json").read_text() for i in ("-170", "301")}
NUSAT26, WEBB, CHANDRA, USA324 = "52184", "50463", "25867", "51280"


class Reply:
    def __init__(self, text, status_code=200):
        self.text, self.status_code = text, status_code

    def json(self):
        return json.loads(self.text)


class Session:
    """Horizons answers with the fixtures, or with what replies says.  The Sun files fail."""

    def __init__(self, replies=REPLIES):
        self.headers, self.asked, self.replies = {}, [], replies

    def get(self, url, params=None, timeout=None):
        if params is None:
            raise requests.ConnectionError("offline")
        self.asked.append(params)
        reply = self.replies[params["COMMAND"].strip("'")]
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, Reply) else Reply(reply)


def read(path):
    def refuse(text):
        raise ValueError(text)
    return json.loads(path.read_text(encoding="utf-8"), parse_constant=refuse)


def small_data(folder, *extra):
    """A data folder with no histories, and extra records in latest.json."""
    shutil.copytree(FIXTURES / "sun", folder / "sun")
    shutil.copy(FIXTURES / "catalogue.json", folder)
    orbits = read(FIXTURES / "latest.json")["orbits"] + list(extra)
    (folder / "latest.json").write_text(json.dumps({"retrieved_utc": "", "orbits": orbits}))
    return folder


def orbit(sat_id, **changes):
    [found] = [r for r in read(FIXTURES / "latest.json")["orbits"] if r["NORAD_CAT_ID"] == sat_id]
    return {**found, **changes}


def by_id(out):
    return {s["id"]: s for s in read(out / "satellites.json")["satellites"]}


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    """The whole build from the fixtures, with NUSAT-45's latest orbit made 20 days old."""
    data = tmp_path_factory.mktemp("build") / "data"
    shutil.copytree(FIXTURES, data)
    latest = read(data / "latest.json")
    for r in latest["orbits"]:
        if r["NORAD_CAT_ID"] == "62640":
            r["EPOCH"] = "2026-12-07T04:14:53.796192"
    (data / "latest.json").write_text(json.dumps(latest))
    out = data.parent / "site" / "data"
    build.build(data, out, NOW, Session(), workers=2)
    return out


# --- the whole build ---

def test_every_file_is_plain_json_and_small(site):
    names = {p.name for p in site.iterdir()}
    assert names == {"satellites.json", "forecasts.json", "sun.json", "check.json", "far.json", "heights"}
    assert sum(p.stat().st_size for p in site.glob("*.json")) < 1_000_000
    for path in site.rglob("*.json"):
        read(path)                                          # no NaN or infinity
    assert all(p.stat().st_size < 20_000 for p in site.glob("heights/*"))
    assert [p.name for p in site.parent.iterdir()] == ["data"]      # nothing left beside it


def test_a_satellite_with_an_old_orbit_is_left_out_everywhere(site):
    satellites, heights = by_id(site), {p.stem for p in site.glob("heights/*")}
    check = read(site / "check.json")
    listed = [satellites, heights, read(site / "forecasts.json"), check["along_track"]["satellites"],
              *(t["satellites"] for t in check["look_ahead"].values())]
    for old in (USA324, "62640"):
        assert not any(old in part for part in listed)
    assert CHANDRA in satellites                            # its epoch is a day ahead


def test_every_history_gets_a_height_file_and_every_forecast_has_one(site):
    heights = {p.stem for p in site.glob("heights/*")}
    assert heights == {p.stem for p in (FIXTURES / "history").glob("*.csv")} - {"62640"}
    assert set(read(site / "forecasts.json")) <= heights
    assert heights == {i for i, s in by_id(site).items() if s["has_history"]}


def test_nusat26(site):
    s = by_id(site)[NUSAT26]
    assert (s["name"], s["owner"], s["launched"]) == ("NUSAT-26", "ARGN", "2022-04-01")
    assert (s["lifts"], s["lifts_this_year"], s["mass_kg"]) == (10, 0, 41.5)
    assert s["orbit"] == orbit(NUSAT26) and "far" not in s

    t, h = store.load(FIXTURES, NUSAT26)
    heights = read(site / "heights" / f"{NUSAT26}.json")
    assert (heights["t"][-1], heights["h"][-1]) == pytest.approx((t[-1], h[-1]), abs=0.006)
    assert heights["lifts"][0] == pytest.approx(find_lifts(t, h)[0], abs=0.006)

    f = read(site / "forecasts.json")[NUSAT26]
    B = decay.fit_drag(t, h, find_lifts(t, h)[-1].t, SUN)
    days = decay.forecast(h[-1], t[-1], B, SUN)
    assert f["B"] == pytest.approx(B, rel=1e-3) and f["t"] == pytest.approx(t[-1], abs=0.006)
    assert [f[k] - f["t"] for k in days] == pytest.approx(list(days.values()), abs=0.2)
    assert f["drop_km_month"] == pytest.approx(3.5, abs=0.5)


def test_james_webb_is_placed_from_far_json(site):
    webb = by_id(site)[WEBB]
    assert webb["orbit"] is None and webb["far"] == "webb" and webb["launched"] == "2021-12-25"
    assert len(read(site / "far.json")["webb"]["km"]) == 4


# --- which orbits are used ---

def test_bad_records_are_left_out_and_the_newest_of_two_wins(tmp_path):
    data = small_data(tmp_path / "data",
                      orbit("48859", EPOCH="2026-12-27T01:00:00", REV_AT_EPOCH="2"),
                      orbit("48859", EPOCH="2026-12-20T01:00:00", REV_AT_EPOCH="1"),
                      orbit("60133", EPOCH="2026-12-27T05:00:00", MEAN_MOTION=None),
                      orbit("60133", EPOCH="soon"), orbit("60133", EPOCH=None),
                      orbit(NUSAT26, EPOCH="2026-12-27T05:00:00", MEAN_MOTION="nan"),
                      orbit("55048", EPOCH="2027-03-01T00:00:00"),
                      {k: v for k, v in orbit("56201").items() if k != "NORAD_CAT_ID"},
                      None, "56201", ["56201"], 5)
    build.build(data, tmp_path / "out", NOW, Session(), workers=1)
    satellites = by_id(tmp_path / "out")
    assert satellites["48859"]["orbit"]["REV_AT_EPOCH"] == "2"
    assert satellites["60133"]["orbit"] == orbit("60133")
    assert satellites[NUSAT26]["orbit"] == orbit(NUSAT26)
    assert satellites["55048"]["orbit"] == orbit("55048")
    assert satellites["56201"]["orbit"] == orbit("56201")


def test_no_current_orbits_at_all_is_an_error_that_keeps_the_old_site(tmp_path):
    data = small_data(tmp_path / "data")
    build.build(data, tmp_path / "out", NOW, Session(), workers=1)
    before = {p.name: p.read_bytes() for p in (tmp_path / "out").glob("*.json")}
    with pytest.raises(build.BuildError, match="14 days"):
        build.build(data, tmp_path / "out", NOW + timedelta(days=30), Session(), workers=1)
    assert {p.name: p.read_bytes() for p in (tmp_path / "out").glob("*.json")} == before


# --- a satellite whose tracking can't be used ---

FRESH = [r["NORAD_CAT_ID"] for r in read(FIXTURES / "latest.json")["orbits"]
         if r["NORAD_CAT_ID"] not in (WEBB, USA324)]


def damage(data, sat_ids):
    (data / "history").mkdir(exist_ok=True)
    for i in sat_ids:
        store.history_path(data, i).write_text(store.HEADER + "\n2026-12-0")


def test_a_damaged_history_costs_only_that_satellite(tmp_path, capsys):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    damage(data, ["55048"])
    shutil.copy(FIXTURES / "history" / "60500.csv", data / "history")
    build.build(data, out, NOW, Session(), workers=1)
    [line] = [x for x in capsys.readouterr().err.splitlines() if "55048" in x]
    assert "ValueError" in line
    assert by_id(out)["55048"]["has_history"] is False and by_id(out)["55048"]["orbit"]
    assert [p.stem for p in out.glob("heights/*")] == list(read(out / "forecasts.json")) == ["60500"]
    assert "55048" not in (out / "check.json").read_text()


def test_a_solver_failure_costs_only_that_satellite(monkeypatch):
    def fail(*args):
        raise RuntimeError("step size became too small")
    monkeypatch.setattr(decay, "sink", fail)                # in this process: a pool wouldn't see it
    result = build._study((FIXTURES, NUSAT26, SUN))
    assert "RuntimeError: step size became too small" in result


@pytest.mark.filterwarnings("ignore:divide by zero")
def test_a_history_that_is_not_numbers_is_a_failure(tmp_path):
    (tmp_path / "history").mkdir()
    for bad in ("nan", "0"):
        store.history_path(tmp_path, "1").write_text(f"{store.HEADER}\n2024-06-28T00:00:00,{bad}\n")
        assert "ValueError" in build._study((tmp_path, "1", SUN))


def test_a_mistake_in_the_code_is_not_hidden(monkeypatch):
    monkeypatch.setattr(build, "_forecast", lambda *args: {}["B"])
    with pytest.raises(KeyError):
        build._study((FIXTURES, NUSAT26, SUN))


def test_too_many_failures_keep_the_old_output(tmp_path):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    damage(data, FRESH[:10])
    build.build(data, out, NOW, Session(), workers=1)       # ten are put up with
    before = {p.name: p.read_bytes() for p in out.glob("*.json")}
    damage(data, FRESH[:11])
    with pytest.raises(build.BuildError, match="11"):
        build.build(data, out, NOW, Session(), workers=1)
    assert {p.name: p.read_bytes() for p in out.glob("*.json")} == before
    assert {p.name for p in tmp_path.iterdir()} == {"data", "out"}


# --- replacing the output ---

def test_the_old_output_is_replaced_whole(tmp_path):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    (out / "heights").mkdir(parents=True)
    (out / "heights" / "1.json").write_text("{}")
    (tmp_path / "out.tmp").mkdir()                          # left by a killed build
    (tmp_path / "out.tmp" / "junk.json").write_text("{}")
    build.build(data, out, NOW, Session(), workers=1)
    assert not list(out.glob("heights/*")) and not (out / "junk.json").exists()
    assert {p.name for p in tmp_path.iterdir()} == {"data", "out"}


def test_a_failure_part_way_keeps_the_old_output(tmp_path, monkeypatch):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    out.mkdir()
    (out / "old.json").write_text("{}")

    def full(*args):
        raise OSError("disk full")
    monkeypatch.setattr(build, "_sun_json", full)
    with pytest.raises(OSError):
        build.build(data, out, NOW, Session(), workers=1)
    assert [p.name for p in out.iterdir()] == ["old.json"]


def test_no_sun_data_stops_with_a_message(tmp_path, monkeypatch, capsys):
    data = small_data(tmp_path / "data")
    shutil.rmtree(data / "sun")
    monkeypatch.setattr(requests, "Session", Session)
    assert build.main(["--data", str(data), "--out", str(tmp_path / "out")]) == 1
    assert "Sun" in capsys.readouterr().err
    assert not (tmp_path / "out").exists()


# --- sun.json ---

def test_sun_json_gives_the_same_density_as_python(site):
    d = read(site / "sun.json")["density"]

    def density(alt_km, f107):      # what the page will do; alt_km is above the mean radius
        i = max((i for i, row in enumerate(d["table"]) if row[0] <= alt_km), default=0)
        h0, rho0, H = d["table"][i]
        beta = [b for start, b in d["sun_scaling"] if start <= alt_km][-1]
        return rho0 * math.exp(-(alt_km - h0) / H) * math.exp(beta * (f107 - d["f107_ref"]))

    edges = [row[0] for row in d["table"]] + [start for start, _ in d["sun_scaling"]]
    near = [e + step for e in edges if e for step in (-1e-6, 0, 1e-6)]
    for alt_km in [*np.arange(160, 1400, 7.3), *near]:
        for f107 in (67, 100, 150, 220):
            assert density(alt_km, f107) == pytest.approx(atm_density(alt_km * 1000, f107), rel=1e-9)
    assert d["mean_radius_km"] == 6371


def test_sun_json_gives_the_same_sun_as_python(site):
    s = read(site / "sun.json")
    for t in np.arange(s["observed"]["t"][0], 362, 0.7):
        assert np.interp(t, s["observed"]["t"], s["observed"]["f107"]) == pytest.approx(SUN.observed(t))
    for case in ("low", "mid", "high"):
        for t in np.arange(360, SUN.end, 40.3):
            value = max(s["floor"], np.interp(t, s["forecast"]["t"], s["forecast"][case]))
            assert value == pytest.approx(SUN.forecast(t, case), abs=1e-3)
    assert s["forecast"]["end"] == SUN.end


# --- strays, heights and reasons ---

def tracked(days=120, B=0.02, h_km=450, t0=240.0, noise_km=0.01):
    """Made-up tracking of a satellite sinking under the past Sun."""
    t = np.arange(t0, t0 + days, 0.3)
    h = np.interp(t, *decay.sink(h_km, t0, days, B, SUN.observed))
    return t, h + np.random.default_rng(0).normal(0, noise_km, t.size)


@pytest.mark.parametrize("bad_km", [[5], [-5], [0.6], [5, 5], [5, 0, -3], [3, 3, 3]])
def test_bad_newest_points_are_not_trusted(bad_km):
    t, h = tracked()
    good = h.copy()
    h[-len(bad_km):] += bad_km
    clean_t, clean_h = build._without_strays(t, h)
    assert set(clean_h) <= set(good) and clean_t[-1] >= t[-1 - len(bad_km)]


@pytest.mark.parametrize("bad_km", [[-5], [5, 5], [3, 3, 3]])
def test_bad_oldest_points_are_left_out(bad_km):            # FLOCK 4H-34's history starts 5 km too low
    t, h = tracked()
    h[:len(bad_km)] += bad_km
    clean_t, clean_h = build._without_strays(t, h)
    assert clean_t[0] == t[len(bad_km)] and clean_t.size == t.size - len(bad_km)


def test_a_lift_is_believed_after_four_points():
    t, h = tracked()
    for points in (1, 2, 3, 4, 5, 6):
        lifted = h.copy()
        lifted[-points:] += 3
        assert build._without_strays(t, lifted)[0][-1] == (t[-1] if points >= 4 else t[-1 - points])


def test_strays_stay_out_of_the_heights_and_lifts_stay_in():
    t, h = tracked()
    h[t > 300] += 3
    h[[100, 350, -1]] += 6
    found = find_lifts(t, h)
    clean_t, clean_h = build._without_strays(t, h)
    assert len(found) == 1 and clean_t.size == t.size - 3
    d = json.loads(build._heights_json(clean_t, clean_h, found, found))
    i = np.searchsorted(d["t"], 300)
    assert d["t"][i] - d["t"][i - 1] < 0.32 and d["h"][i] - d["h"][i - 1] == pytest.approx(3, abs=0.06)
    assert max(np.diff(d["h"])) < 3.1


def test_the_mixed_up_rise_is_a_jump_but_not_a_lift(monkeypatch):
    t, h = tracked(days=350, t0=0.0, B=0.01)
    h[t > 30.4] += 0.63
    h[t > 200] += 2                                         # a later lift on the same satellite
    monkeypatch.setattr(store, "load", lambda folder, sat_id: (t, h))
    mixed_up, other = build._study(("", "66680", SUN)), build._study(("", "66681", SUN))
    assert [x.t for x in mixed_up["lifts"]] == pytest.approx([200], abs=0.3)
    assert [x.t for x in other["lifts"]] == pytest.approx([30.4, 200], abs=0.3)

    ours, theirs = json.loads(mixed_up["heights"]), json.loads(other["heights"])
    assert (ours["t"], ours["h"]) == (theirs["t"], theirs["h"])         # the step stays sharp
    assert ours["lifts"] == theirs["lifts"][1:]
    for part in ("forecast", "along_track", "look_ahead"):
        assert mixed_up[part] == other[part]
    assert mixed_up["along_track"]["model_km"] == pytest.approx(mixed_up["along_track"]["real_km"], rel=0.05)


def test_thinning_keeps_the_ends_and_the_shape():
    t, h = tracked(days=350, t0=0.0, noise_km=0.03)
    h[t > 200] += 2
    d = json.loads(build._heights_json(t, h, find_lifts(t, h), []))
    assert len(d["t"]) < t.size / 2 and (np.diff(d["t"]) > 0).all()
    assert (d["t"][0], d["t"][-1]) == pytest.approx((t[0], t[-1]), abs=0.006)
    assert abs(np.interp(t, d["t"], d["h"]) - h).max() < build.THIN_KM[0] + 0.02     # and rounding


def test_points_published_together_never_share_a_time():
    t, h = tracked()
    t[200:204] = t[200] + 1e-8 * np.arange(4)
    h[200:204] += [0.2, -0.2, 0.2, -0.2]
    d = json.loads(build._heights_json(t, h, [], []))
    assert (np.diff(d["t"]) > 0).all()


def test_a_noisy_history_with_many_lifts_still_fits():
    t = np.arange(-550, 360, 0.25)
    h = 500 - 0.05 * t + np.random.default_rng(0).normal(0, 0.08, t.size)
    found = [(x, 500.0, 501.0, 0.5) for x in range(-540, 350, 8)]
    text = build._heights_json(t, h, found, found)
    assert len(text) < 20_000


def test_short_says_why():
    t, h = tracked()
    sat = lambda t, h, last: build._forecast(t, h, last, SUN)
    assert "reason" not in sat(t, h, None)
    recent = sat(t, h, t[-1] - 12)
    assert (recent["reason"], recent["short_since"]) == ("short", "lift")
    assert recent["drop_km_month"] is None
    new = sat(t[-60:], h[-60:], None)
    assert (new["reason"], new["short_since"]) == ("short", "start")
    seen = (t < 320) | (t > 335)
    gap = sat(t[seen], h[seen], 250)
    assert (gap["reason"], gap["short_since"]) == ("short", "gap")


# --- the two checks ---

def test_along_track_gives_back_a_known_fall():
    t, h = tracked(days=350, t0=0.0, B=0.01)
    h[t > 100] += 2
    h[t > t[-1] - 40] += 1                                  # after the part that is checked
    fall = build._along_track(t, h, find_lifts(t, h), 0.01, SUN)
    assert fall["to"] == pytest.approx(t[-1] - 60, abs=0.01)
    assert fall["real_km"] > 1 and fall["model_km"] == pytest.approx(fall["real_km"], rel=0.05)
    assert build._along_track(t[-600:], h[-600:], [], 0.01, SUN) is None     # 120 days before the window


def test_look_ahead_uses_only_earlier_tracking(monkeypatch):
    t, h = tracked(days=350, t0=0.0, B=0.01)
    searched = []
    monkeypatch.setattr(build.lifts, "find_lifts",
                        lambda t, h: searched.append(t) or find_lifts(t, h))
    result = build._look_ahead(t, h, [], SUN)
    assert [x[-1] for x in searched if x.size] == pytest.approx([t[-1] - 90, t[-1] - 180], abs=0.31)
    assert set(result) == {90, 180}                         # not enough tracking 365 days ago
    for r in result.values():
        assert r["model_km"] == pytest.approx(r["real_km"], rel=0.06)
    later = h.copy()
    later[t > t[-1] - 85] -= 1                              # changes the real drop, not the model's
    changed = build._look_ahead(t, later, [], SUN)[90]
    assert changed["model_km"] == result[90]["model_km"]
    assert changed["real_km"] == pytest.approx(result[90]["real_km"] + 1, abs=0.02)


def test_look_ahead_skips_a_satellite_lifted_since():
    t, h = tracked(days=350, t0=0.0)
    h[t > t[-1] - 130] += 2
    assert set(build._look_ahead(t, h, find_lifts(t, h), SUN)) == {90}


def test_summary():
    pairs = [{"real_km": r, "model_km": m} for r, m in ((10, 12), (10, 10), (10, 13), (10, 7.5))]
    assert build._summary(pairs) == {"n": 4, "within_25_percent": 3, "median_ratio": 1.1,
                                     "low_ratio": 0.825, "high_ratio": 1.27}
    assert build._summary([]) == {"n": 0}


# --- far.json ---

def test_far_positions(tmp_path):
    session = Session()
    assert far.fetch(tmp_path, session, NOW) == []
    assert [p["COMMAND"] for p in session.asked] == ["'-170'", "'301'"]
    assert session.asked[1]["START_TIME"] == "'2026-12-27 18:00'"
    assert session.asked[1]["STOP_TIME"] == "'2027-01-24 18:00'"
    d = far.load(tmp_path)
    assert d["retrieved_utc"] == "2026-12-27T18:00:00+00:00"
    assert d["moon"]["km"][0] == [-308100, 184291, 76081]
    # 18:00:00 TDB is 17:58:50.816 UTC
    assert d["moon"]["t"][0] == pytest.approx(360.75 - 69.184 / 86400, abs=1e-6)
    assert d["moon"]["t"][1] - d["moon"]["t"][0] == pytest.approx(2 / 24, abs=2e-6)


@pytest.mark.parametrize("bad", [
    requests.ConnectionError("down"), Reply("busy", 503), Reply("<html>"), Reply("[]"),
    Reply('{"error": "no such body"}'), Reply('{"result": "$$SOE\\n$$EOE"}'),
    Reply(REPLIES["301"].split("$$EOE")[0] + '"}'), Reply(REPLIES["301"].replace("-3.08", "nan"))])
@pytest.mark.parametrize("body", ["-170", "301"])
def test_a_horizons_failure_keeps_the_last_positions(tmp_path, body, bad):
    far.fetch(tmp_path, Session(), NOW)
    before = far.load(tmp_path)
    assert len(far.fetch(tmp_path, Session({**REPLIES, body: bad}), NOW + timedelta(hours=6))) == 1
    assert far.load(tmp_path) == before


def test_the_site_reuses_the_last_positions_or_says_there_are_none(tmp_path):
    data = small_data(tmp_path / "data")
    down = Session({"-170": requests.ConnectionError("down"), "301": REPLIES["301"]})
    build.build(data, tmp_path / "out", NOW, down, workers=1)
    assert read(tmp_path / "out" / "far.json") == {"retrieved_utc": None, "webb": None, "moon": None}
    build.build(data, tmp_path / "out", NOW, Session(), workers=1)
    good = read(tmp_path / "out" / "far.json")
    build.build(data, tmp_path / "out", NOW + timedelta(hours=6), down, workers=1)
    assert read(tmp_path / "out" / "far.json") == good and good["webb"]


def test_a_damaged_stored_copy_counts_as_none(tmp_path):
    (tmp_path / "far.json").write_text("{")
    assert far.load(tmp_path)["webb"] is None
