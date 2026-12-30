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

from orbitkeeper import air, build, decay, far, seed, store, sun
from orbitkeeper.lifts import Lift, find_lifts
from orbitkeeper.orbit import MU_M3_S2, R_EARTH_M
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
    """Horizons answers what is asked, or what replies says for a body.  The Sun files fail."""

    def __init__(self, replies=None):
        self.headers, self.asked, self.replies = {}, [], replies or {}

    def get(self, url, params=None, timeout=None):
        if params is None:
            raise requests.ConnectionError("offline")
        self.asked.append(params)
        reply = self.replies.get(params["COMMAND"].strip("'"), horizons)
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, Reply) else Reply(reply(params))


def horizons(params, change=lambda rows: rows):
    """The real reply for this body, with rows for the times asked for."""
    reply = json.loads(REPLIES[params["COMMAND"].strip("'")])
    head, rest = reply["result"].split("$$SOE")
    rows, tail = rest.split("$$EOE")
    places = [line.split(",")[2:5] for line in rows.strip().splitlines()]
    start, stop = (datetime.fromisoformat(params[k].strip("'")) for k in ("START_TIME", "STOP_TIME"))
    step_h = int(params["STEP_SIZE"].strip("'h"))
    hours = range(0, int((stop - start).total_seconds() / 3600) + 1, step_h)
    first = 2461041.5 + (start - store.ORIGIN).total_seconds() / 86400
    rows = change([[f"{first + h / 24:.9f}", " A.D.", *places[n % len(places)]] for n, h in enumerate(hours)])
    return json.dumps({"result": f"{head}$$SOE\n" + "\n".join(",".join(row) for row in rows)
                                 + f"\n$$EOE{tail}"})


def read(path):
    def refuse(text):
        raise ValueError(text)
    return json.loads(path.read_text(encoding="utf-8"), parse_constant=refuse)


def small_data(folder, *extra):
    """A data folder with one history, too short to forecast, and extra records in latest.json."""
    shutil.copytree(FIXTURES / "sun", folder / "sun")
    shutil.copy(FIXTURES / "catalogue.json", folder)
    (folder / "history").mkdir()
    rows = (FIXTURES / "history" / "60500.csv").read_text().splitlines()
    store.history_path(folder, "60500").write_text("\n".join(rows[:91]))
    orbits = read(FIXTURES / "latest.json")["orbits"] + list(extra)
    (folder / "latest.json").write_text(json.dumps({"retrieved_utc": "", "orbits": orbits}))
    return folder


def orbit(sat_id, **changes):
    [found] = [r for r in read(FIXTURES / "latest.json")["orbits"] if r["NORAD_CAT_ID"] == sat_id]
    return {**found, **changes}


def by_id(out):
    return {s["id"]: s for s in read(out / "satellites.json")["satellites"]}


class NoPool:
    """Stands in for the process pool, whose workers take seconds to start."""

    def __init__(self, workers):
        self.map = lambda work, jobs, chunksize: [work(job) for job in jobs]

    __enter__ = lambda self: self
    __exit__ = lambda self, *error: None


@pytest.fixture(autouse=True)
def pool(request, monkeypatch):
    if "real_pool" not in request.fixturenames:
        monkeypatch.setattr(build, "Pool", NoPool)


@pytest.fixture
def real_pool():
    pass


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
    assert names == {"satellites.json", "forecasts.json", "sun.json", "air.json", "check.json", "far.json", "heights"}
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
    assert (s["lifts"], s["lifts_12_months"], s["mass_kg"]) == (10, 0, 41.5)
    assert (s["operator"], s["kind"]) == ("B", "Earth imaging")
    assert [s[k] for k in build.FACTS] == ["ÑuSat", "Satellogic", "Satellogic", "NewSat Mark IV", "81 cm long"]
    assert s["orbit"] == orbit(NUSAT26) and "far" not in s and "mass_about" not in s

    t, h = store.load(FIXTURES, NUSAT26)
    heights = read(site / "heights" / f"{NUSAT26}.json")
    assert (heights["t"][-1], heights["h"][-1]) == pytest.approx((t[-1], h[-1]), abs=0.006)
    assert heights["lifts"][0] == pytest.approx(find_lifts(t, h)[0], abs=0.006)

    f = read(site / "forecasts.json")[NUSAT26]
    density = air.table(SUN).at(float(orbit(NUSAT26)["INCLINATION"]))
    B = decay.fit_drag(t, h, find_lifts(t, h)[-1].t, SUN, density)
    days = decay.forecast(h[-1], t[-1], B, SUN, density)
    assert f["B"] == pytest.approx(B, rel=1e-3) and f["t"] == pytest.approx(t[-1], abs=0.006)
    assert [f[k] - f["t"] for k in days] == pytest.approx(list(days.values()), abs=0.2)
    assert f["drop_km_month"] == pytest.approx(3.5, abs=0.5)


def test_lifts_of_the_last_12_months_are_counted_across_new_year():
    now = datetime(2027, 1, 5, 12, tzinfo=timezone.utc)
    built = (now.replace(tzinfo=None) - store.ORIGIN).total_seconds() / 86400
    lifts = [Lift(built - days, 420.0, 422.0, 1.1) for days in (400, 365.1, 364.9, 200, 10)]
    [satellite] = [s for s in seed.read_satellites() if s["id"] == "25544"]
    [row] = build._satellites_json([satellite], {}, {"25544": {}}, {"25544": {"lifts": lifts}}, now)["satellites"]
    assert (row["lifts"], row["lifts_12_months"]) == (5, 3)


def test_james_webb_is_placed_from_far_json(site):
    webb = by_id(site)[WEBB]
    assert webb["orbit"] is None and webb["far"] == "webb" and webb["launched"] == "2021-12-25"
    assert len(read(site / "far.json")["webb"]["km"]) == 61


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
    build.build(data, tmp_path / "out", NOW, Session())
    satellites = by_id(tmp_path / "out")
    assert satellites["48859"]["orbit"]["REV_AT_EPOCH"] == "2"
    assert satellites["60133"]["orbit"] == orbit("60133")
    assert satellites[NUSAT26]["orbit"] == orbit(NUSAT26)
    assert satellites["55048"]["orbit"] == orbit("55048")
    assert satellites["56201"]["orbit"] == orbit("56201")


def test_no_current_orbits_at_all_is_an_error_that_keeps_the_old_site(tmp_path):
    data = small_data(tmp_path / "data")
    build.build(data, tmp_path / "out", NOW, Session())
    before = {p.name: p.read_bytes() for p in (tmp_path / "out").glob("*.json")}
    with pytest.raises(build.BuildError, match="14 days"):
        build.build(data, tmp_path / "out", NOW + timedelta(days=30), Session())
    assert {p.name: p.read_bytes() for p in (tmp_path / "out").glob("*.json")} == before


# --- satellites that have come down ---

@pytest.mark.parametrize("decay_date, listed", [
    ("2026-12-26", False), (None, True), ("", True), ("soon", True)])
def test_a_satellite_with_a_decay_date_is_left_out(tmp_path, decay_date, listed):
    data = small_data(tmp_path / "data", orbit(NUSAT26, EPOCH="2026-12-27T17:00:00", DECAY_DATE=decay_date))
    build.build(data, tmp_path / "out", NOW, Session())
    assert (NUSAT26 in by_id(tmp_path / "out")) is listed


def low_orbits(own_t, height_km, others_t=360.0):
    """One satellite and four other low ones, by the days of their newest orbits."""
    def at(t, km):
        n = math.sqrt(MU_M3_S2 / (km * 1000 + R_EARTH_M) ** 3) * 86400 / 2 / math.pi
        return {"EPOCH": (store.ORIGIN + timedelta(days=t)).isoformat(), "MEAN_MOTION": str(n)}
    high = {"EPOCH": "2026-12-30T00:00:00", "MEAN_MOTION": "0.378"}         # like Chandra, dated ahead
    return {"1": at(own_t, height_km), "high": high, **{f"other{i}": at(others_t, 500) for i in range(4)}}


@pytest.mark.parametrize("silent_days, height_km, B, down", [
    (0, 170, 0.03, False),          # still tracked, however low
    (0.1, 180, 0.03, False),
    (3, 180, 0.03, True),           # nothing for three days, and it had hours left
    (3, 250, 0.03, False),          # a gap in the tracking: it can't have come down yet
    (13, 200, None, True),          # no drag known: the least there is still brings it down
    (13, 350, None, False),
    (13, 150, 0.03, True),          # already under the height where a run stops
])
def test_a_satellite_that_must_have_come_down(silent_days, height_km, B, down):
    studies = {"1": {"forecast": {"B": B} if B else {"reason": "odd"}}}
    orbits = low_orbits(360 - silent_days, height_km)
    assert build._come_down(orbits, studies, SUN) == ({"1"} if down else set())


def test_a_late_orbit_of_a_high_enough_satellite_is_not_a_fall():
    # Whatever the rounding of the times: t + (usual - t) isn't always usual.
    for t in np.random.default_rng(0).uniform(-3, -1, 60):
        assert build._come_down(low_orbits(t, 480, others_t=0.3), {}, SUN) == set()


def test_an_outage_brings_nothing_down():
    # No new orbits for anyone: the clock says two weeks, the other satellites say none.
    studies = {"1": {"forecast": {"B": 0.03}}}
    assert build._come_down(low_orbits(346, 180, others_t=346), studies, SUN) == set()


def test_one_that_came_down_is_left_out_everywhere(tmp_path, capsys):
    data = small_data(tmp_path / "data")
    latest = read(data / "latest.json")
    for r in latest["orbits"]:
        if r["NORAD_CAT_ID"] == "60500":
            r.update(low_orbits(350, 170)["1"])
    (data / "latest.json").write_text(json.dumps(latest))
    build.build(data, tmp_path / "out", NOW, Session())
    out = tmp_path / "out"
    assert "60500" not in by_id(out) and "60500" not in read(out / "forecasts.json")
    assert not (out / "heights" / "60500.json").exists() and len(by_id(out)) > 5
    assert "60500 has come down" in capsys.readouterr().err


# --- a satellite whose tracking can't be used ---

FRESH = [r["NORAD_CAT_ID"] for r in read(FIXTURES / "latest.json")["orbits"]
         if r["NORAD_CAT_ID"] not in (WEBB, USA324)]


DUE = datetime(2027, 1, 1)       # when a history must have begun, for tests of something else


def damage(data, sat_ids):
    for i in sat_ids:
        store.history_path(data, i).write_text(store.HEADER + "\n2026-12-0")


def test_a_damaged_history_costs_only_that_satellite(tmp_path, capsys):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    damage(data, ["55048"])
    build.build(data, out, NOW, Session())
    [line] = [x for x in capsys.readouterr().err.splitlines() if "55048" in x]
    assert "ValueError" in line
    assert by_id(out)["55048"]["has_history"] is False and by_id(out)["55048"]["orbit"]
    assert [p.stem for p in out.glob("heights/*")] == list(read(out / "forecasts.json")) == ["60500"]
    assert "55048" not in (out / "check.json").read_text()


def test_a_solver_failure_costs_only_that_satellite(monkeypatch):
    def fail(*args):
        raise RuntimeError("step size became too small")
    monkeypatch.setattr(decay, "sink", fail)                # in this process: a pool wouldn't see it
    result = build._study((FIXTURES, NUSAT26, SUN, DUE))
    assert "RuntimeError: step size became too small" in result


class SunThatFails(sun.Sun):
    def observed(self, t):
        raise RuntimeError("step size became too small")


def test_a_solver_failure_in_a_real_pool(tmp_path, monkeypatch, capsys, real_pool):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    shutil.copy(FIXTURES / "history" / f"{NUSAT26}.csv", data / "history")
    monkeypatch.setattr(sun, "load", lambda folder: SunThatFails(*SUN))
    build.build(data, out, NOW, Session(), workers=2)
    assert f"{NUSAT26} is left without a history: RuntimeError" in capsys.readouterr().err
    assert list(read(out / "forecasts.json")) == ["60500"]  # too short to need the solver


@pytest.mark.filterwarnings("ignore:divide by zero")
@pytest.mark.parametrize("rows, problem", [
    ([], "no rows"), (["2024-06-28T00:00:00,nan"], "not a number"), (["2024-06-28T00:00:00,0"], "not a number"),
    (["2024-06-29T00:00:00,15.2", "2024-06-28T00:00:00,15.2"], "backwards")])
def test_a_history_that_cannot_be_right_is_a_failure(tmp_path, rows, problem):
    (tmp_path / "history").mkdir()
    store.history_path(tmp_path, "1").write_text("\n".join([store.HEADER, *rows]))
    assert problem in build._study((tmp_path, "1", SUN, DUE))
    store.history_path(tmp_path, "1").write_text("")
    assert "no rows" in build._study((tmp_path, "1", SUN, DUE))


def test_a_shuffled_history_does_not_hang(tmp_path):
    (tmp_path / "history").mkdir()
    rows = (FIXTURES / "history" / "60500.csv").read_text().splitlines()[1:]
    np.random.default_rng(0).shuffle(rows)
    store.history_path(tmp_path, "1").write_text("\n".join([store.HEADER, *rows]))
    assert "backwards" in build._study((tmp_path, "1", SUN, DUE))


def test_a_satellite_still_settling_is_not_a_failure(tmp_path):
    (tmp_path / "history").mkdir()
    store.history_path(tmp_path, "1").write_text(f"{store.HEADER}\n2026-12-20T00:00:00,15.2\n")
    assert build._study((tmp_path, "1", SUN, DUE)) is None


def set_launch(data, sat_id, launched):
    catalogue = read(data / "catalogue.json")
    for r in catalogue:
        if r["NORAD_CAT_ID"] == sat_id:
            r["LAUNCH"] = launched
    (data / "catalogue.json").write_text(json.dumps(catalogue))


def last_rows(data, sat_id, n):
    rows = (FIXTURES / "history" / f"{sat_id}.csv").read_text().splitlines()
    store.history_path(data, sat_id).write_text("\n".join([store.HEADER] + rows[-n:]))


@pytest.mark.parametrize("rows", [3, 160])                  # 160 are the last 40 days
def test_an_old_satellite_with_only_new_tracking_is_a_failure(tmp_path, capsys, rows):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    last_rows(data, "55048", rows)
    build.build(data, out, NOW, Session())
    [line] = [x for x in capsys.readouterr().err.splitlines() if "55048" in x]
    assert "starts on 2026-1" in line
    assert by_id(out)["55048"]["has_history"] is False


def test_a_new_satellite_with_three_rows_is_not_a_failure(tmp_path, capsys):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    last_rows(data, "55048", 3)
    set_launch(data, "55048", "2026-12-10")
    build.build(data, out, NOW, Session())
    assert "55048" not in capsys.readouterr().err
    assert by_id(out)["55048"]["has_history"] is False


@pytest.mark.parametrize("launched", ["", "1998", "1998-11-31", "unknown", 19981120, "1998-11-20T06:40Z"])
def test_a_malformed_launch_date_counts_as_none(tmp_path, capsys, launched):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    set_launch(data, "60500", launched)
    build.build(data, out, NOW, Session())
    assert "60500" not in capsys.readouterr().err
    s = by_id(out)["60500"]
    assert s["launched"] is None and s["has_history"] is True


@pytest.mark.parametrize("others", [[], ["20580", "33053", "25994", "27424"]])
def test_emptied_histories_are_noticed_after_an_update(tmp_path, capsys, others):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    build.build(data, out, NOW, Session())
    before = {p.name: p.read_bytes() for p in out.glob("*.json")}
    latest = read(data / "latest.json")
    latest["orbits"] += [orbit("25544", NORAD_CAT_ID=i) for i in others]
    (data / "latest.json").write_text(json.dumps(latest))
    emptied = [p.stem for p in FIXTURES.glob("history/*") if p.stem != "60500"] + others
    for i in emptied:
        store.history_path(data, i).write_text(store.HEADER + "\n")
    records = [r for r in latest["orbits"] if r["NORAD_CAT_ID"] in emptied]
    assert store.merge(data, records) == len(emptied)
    capsys.readouterr()
    if others:
        with pytest.raises(build.BuildError, match="11"):
            build.build(data, out, NOW, Session())
        assert {p.name: p.read_bytes() for p in out.glob("*.json")} == before
    else:
        build.build(data, out, NOW, Session())
    printed = capsys.readouterr().err
    assert all(f"{i} is left without a history" in printed for i in emptied)


def test_a_missing_history_is_a_failure_unless_the_satellite_is_new(tmp_path, capsys):
    data = small_data(tmp_path / "data")
    set_launch(data, "56201", "2026-12-01")
    build.build(data, tmp_path / "out", NOW, Session())
    printed = capsys.readouterr().err
    assert "55048 is left without a history: no history file" in printed
    assert "56201" not in printed and CHANDRA not in printed        # Chandra isn't meant to have one


@pytest.mark.parametrize("lost", ["emptied", "folder gone"])
def test_no_usable_history_at_all_keeps_the_old_output(tmp_path, lost):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    build.build(data, out, NOW, Session())
    before = {p.name: p.read_bytes() for p in out.glob("*.json")}
    if lost == "emptied":
        store.history_path(data, "60500").write_text(store.HEADER + "\n")
    else:
        shutil.rmtree(data / "history")
    with pytest.raises(build.BuildError):                   # 8 failures, within what is put up with
        build.build(data, out, NOW, Session())
    assert {p.name: p.read_bytes() for p in out.glob("*.json")} == before


def test_a_mistake_in_the_code_is_not_hidden(monkeypatch):
    monkeypatch.setattr(build, "_forecast", lambda *args: {}["B"])
    with pytest.raises(KeyError):
        build._study((FIXTURES, NUSAT26, SUN, DUE))


def test_too_many_failures_keep_the_old_output(tmp_path):
    hubble = orbit("25544", NORAD_CAT_ID="20580", EPOCH="2026-12-27T05:00:00")
    data, out = small_data(tmp_path / "data", hubble), tmp_path / "out"
    damage(data, set(FRESH) - {"60500"})
    shutil.copy(store.history_path(data, "60500"), store.history_path(data, "20580"))
    build.build(data, out, NOW, Session())       # ten are put up with
    before = {p.name: p.read_bytes() for p in out.glob("*.json")}
    damage(data, ["20580"])
    with pytest.raises(build.BuildError, match="11"):
        build.build(data, out, NOW, Session())
    assert {p.name: p.read_bytes() for p in out.glob("*.json")} == before
    assert {p.name for p in tmp_path.iterdir()} == {"data", "out"}


# --- replacing the output ---

def test_the_old_output_is_replaced_whole(tmp_path):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    (out / "heights").mkdir(parents=True)
    (out / "heights" / "1.json").write_text("{}")
    (tmp_path / "out.tmp").mkdir()                          # left by a killed build
    (tmp_path / "out.tmp" / "junk.json").write_text("{}")
    build.build(data, out, NOW, Session())
    assert [p.name for p in out.glob("heights/*")] == ["60500.json"] and not (out / "junk.json").exists()
    assert {p.name for p in tmp_path.iterdir()} == {"data", "out"}


def test_a_failure_part_way_keeps_the_old_output(tmp_path, monkeypatch):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    out.mkdir()
    (out / "old.json").write_text("{}")

    def full(*args):
        raise OSError("disk full")
    monkeypatch.setattr(build, "_sun_json", full)
    with pytest.raises(OSError):
        build.build(data, out, NOW, Session())
    assert [p.name for p in out.iterdir()] == ["old.json"]


def test_a_build_killed_between_the_renames_is_put_right_first(tmp_path):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    build.build(data, out, NOW, Session())
    before = (out / "satellites.json").read_bytes()
    out.rename(tmp_path / "out.old")
    with pytest.raises(build.BuildError):                   # even if this build fails too
        build.build(data, out, NOW + timedelta(days=30), Session())
    assert (out / "satellites.json").read_bytes() == before


@pytest.mark.parametrize("held", ["out", "out.tmp"])
def test_an_output_folder_in_use_gives_a_message_and_stays(tmp_path, monkeypatch, capsys, held):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    out.mkdir()
    (out / "old.json").write_text("{}")
    replace = build.os.replace

    def replace_unless_held(a, b):
        if Path(a).name == held:
            raise PermissionError("in use")
        replace(a, b)
    monkeypatch.setattr(build.os, "replace", replace_unless_held)
    monkeypatch.setattr(requests, "Session", Session)
    monkeypatch.setattr(build, "MAX_AGE", timedelta(days=36500))    # main uses today's date
    assert build.main(["--data", str(data), "--out", str(out)]) == 1
    assert "in use" in capsys.readouterr().err
    assert [p.name for p in out.iterdir()] == ["old.json"]
    assert {p.name for p in tmp_path.iterdir()} == {"data", "out"}


def test_a_leftover_folder_in_use_gives_a_message(tmp_path, monkeypatch):
    data, out = small_data(tmp_path / "data"), tmp_path / "out"
    (tmp_path / "out.tmp" / "heights").mkdir(parents=True)
    out.mkdir()
    (out / "old.json").write_text("{}")

    def held(folder, ignore_errors=False):                  # as Windows does with an open file
        if not ignore_errors:
            raise PermissionError("in use")
    monkeypatch.setattr(build.shutil, "rmtree", held)
    with pytest.raises(build.BuildError, match="in use"):
        build.build(data, out, NOW, Session())
    assert [p.name for p in out.iterdir()] == ["old.json"]


def test_a_failing_density_model_keeps_the_old_output(tmp_path, monkeypatch):
    def fail(*args, **kwargs):
        raise ValueError("MSIS gave a density that is not a number")
    monkeypatch.setattr(air, "table", fail)
    out = tmp_path / "out"
    out.mkdir()
    (out / "old.json").write_text("{}")
    with pytest.raises(build.BuildError, match="MSIS"):
        build.build(small_data(tmp_path / "data"), out, NOW, Session())
    assert [p.name for p in out.iterdir()] == ["old.json"]


def test_every_satellite_is_fitted_at_its_own_inclination(site):
    table = air.table(SUN)
    for i, inclination in (("25544", 51.6), (NUSAT26, 97.3)):
        assert float(orbit(i)["INCLINATION"]) == pytest.approx(inclination, abs=0.1)
        t, h, found = build._shown(*store.load(FIXTURES, i))
        B = decay.fit_drag(t, h, found[-1].t, SUN, table.at(float(orbit(i)["INCLINATION"])))
        assert read(site / "forecasts.json")[i]["B"] == pytest.approx(B, rel=1e-3)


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


# --- air.json ---

def test_air_json_gives_the_same_density_as_python(site):
    a, table = read(site / "air.json"), air.table(SUN)
    first, step_km, count = a["heights"]
    assert (first + step_km * np.arange(count) == air.HEIGHTS_KM).all()
    assert a["inclinations"] == list(air.INCLINATIONS)
    assert a["observed_t"] == table.past_t.tolist()
    assert a["forecast_t"][0] == a["observed_t"][-1] and a["forecast_t"][-1] >= SUN.end

    # What the page will do: add up along the heights, then the days, then add the last inclination.
    days = len(a["observed_t"]) + len(a["forecast_t"])
    grid = np.array(a["rows"]).reshape(len(a["inclinations"]), days, count).cumsum(axis=2).cumsum(axis=1)
    ln = grid[-1] * a["step"] + np.concatenate([grid[:-1] * a["offset_step"], 0 * grid[-1:]])
    past, future = np.split(ln, [len(a["observed_t"])], axis=1)
    # Half a step each: 0.1% of the density at 97.5 degrees, and 0.25% at the others.
    for ours, exact in ((past, table.past), (future, table.future["mid"][:, -future.shape[1]:])):
        assert ours[-1] == pytest.approx(exact[-1], abs=0.00101)
        assert ours == pytest.approx(exact, abs=0.00251)


def test_an_air_json_over_the_limit_is_reported(capsys, monkeypatch):
    build._report_air("x" * 1000)
    assert capsys.readouterr().err == ""
    monkeypatch.setattr(build, "MAX_AIR_BYTES", 10)
    build._report_air("x" * 1000)
    assert "air.json" in capsys.readouterr().err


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
    clean_t, clean_h, _ = build._shown(t, h)
    assert set(clean_h) <= set(good) and clean_t[-1] >= t[-1 - len(bad_km)]


@pytest.mark.parametrize("bad_km", [[-5], [5, 5], [3, 3, 3]])
def test_bad_oldest_points_are_left_out(bad_km):            # FLOCK 4H-34's history starts 5 km too low
    t, h = tracked()
    h[:len(bad_km)] += bad_km
    clean_t, clean_h = build._without_strays(t, h)
    assert clean_t[0] == t[len(bad_km)] and clean_t.size == t.size - len(bad_km)


@pytest.mark.parametrize("step_days", [0.2, 0.25, 0.3, 0.6])
@pytest.mark.parametrize("rise_km", [0.3, 0.6, 3])
def test_a_lift_is_shown_and_listed_at_the_same_time(rise_km, step_days):
    t, h = tracked(noise_km=0.003)
    for points in range(1, 9):
        after = t[-1] + step_days * np.arange(1, points + 1)
        shown_t, shown_h, found = build._shown(
            np.r_[t, after], np.r_[h, h[-1] + rise_km - 0.1 * (after - t[-1])])
        assert len(found) == (shown_t[-1] > t[-1])
        judged = points >= 4 and after[-1] - after[0] >= 1
        assert shown_t[-1] == (after[-1] if judged else t[-1])
    assert judged


def test_a_climb_of_several_days_is_shown_once_it_is_over():
    t, h = tracked(noise_km=0.003)
    top = t[-20]
    h += 0.6 * np.clip(t - (top - 3), 0, 3)
    for end in range(t.size - 32, t.size + 1):
        shown_t, _, found = build._shown(t[:end], h[:end])
        assert len(found) == (shown_t[-1] >= top) and (found or shown_t[-1] <= top - 2.5)


@pytest.mark.parametrize("sat_id", ["25544", "52184", "55048", "56201", "56966", "60500"])
def test_real_lifts_replayed_point_by_point(sat_id, monkeypatch):
    monkeypatch.setattr(decay, "fit_drag", lambda *args: "odd")     # only the heights matter here
    t, h = store.load(FIXTURES, sat_id)
    for lift in find_lifts(t, h)[-6:]:
        first = np.searchsorted(t, lift.t)
        for end in range(first + 1, min(first + 14, t.size)):
            shown_t, shown_h, found = build._shown(t[max(0, end - 400):end], h[max(0, end - 400):end])
            listed = any(x.t > lift.t - 1 for x in found)
            assert listed or shown_t[-1] < lift.t
            drop = build._forecast(shown_t, shown_h, found[-1].t if found else None, SUN)["drop_km_month"]
            assert drop is None or drop > 0


def test_the_first_of_two_steps_is_not_shown_unlisted(tmp_path):
    """Tiangong was raised on day -434 and again on day -430, with little tracking between."""
    (tmp_path / "history").mkdir()
    shutil.copy(FIXTURES / "48274.csv", tmp_path / "history")
    t, h = store.load(tmp_path, "48274")
    for end in range(np.searchsorted(t, -436), t.size + 1):
        shown_t, shown_h, found = build._shown(t[:end], h[:end])
        assert shown_t[-1] < -435 or found[-1].t > -435
        last = found[-1].t if found else None
        drop = build._forecast(shown_t, shown_h, last, SUN)["drop_km_month"]
        assert drop is None or drop > 0
    assert found[-1].t > -435


@pytest.mark.parametrize("climb_days, untracked_days", [(0.1, 6), (6, 0)])
def test_the_drop_is_measured_from_the_top_of_a_climb(monkeypatch, climb_days, untracked_days):
    monkeypatch.setattr(decay, "fit_drag", lambda *args: "odd")     # only the drop matters here
    t, h = tracked(noise_km=0.003)
    middle = t[-1] - 40
    t, h = t[abs(t - middle) >= untracked_days / 2], h[abs(t - middle) >= untracked_days / 2]
    lifted = h + 5 * np.clip((t - middle) / climb_days + 0.5, 0, 1)
    shown_t, shown_h, [lift] = build._shown(t, lifted)
    drop = build._forecast(shown_t, shown_h, lift.t, SUN)["drop_km_month"]
    top = middle + max(climb_days, untracked_days) / 2
    real = (np.interp(top, t, h) - h[-1]) / (t[-1] - top) * 30.44
    assert drop == pytest.approx(real, rel=0.02)


def test_a_look_ahead_skips_a_climb_that_was_under_way():
    t, h = tracked(days=350, t0=0.0, B=0.01)
    assert 90 in build._look_ahead(t, h, [], SUN)
    h += np.clip(t - (t[-1] - 94), 0, 4)                    # from 94 to 90 days ago
    [climb] = find_lifts(t, h)
    assert climb.t < t[-1] - 91                             # its middle was over a day before
    assert 90 not in build._look_ahead(t, h, [climb], SUN)


def test_strays_stay_out_of_the_heights_and_lifts_stay_in():
    t, h = tracked()
    h[t > 300] += 3
    h[[100, 350, -1]] += 6
    found = find_lifts(t, h)
    clean_t, clean_h, _ = build._shown(t, h)
    assert len(found) == 1 and clean_t.size == t.size - 3
    d = json.loads(build._heights_json(clean_t, clean_h, found, found)[0])
    i = np.searchsorted(d["t"], 300)
    assert d["t"][i] - d["t"][i - 1] < 0.32 and d["h"][i] - d["h"][i - 1] == pytest.approx(3, abs=0.06)
    assert max(np.diff(d["h"])) < 3.1


def test_the_mixed_up_rise_is_a_jump_but_not_a_lift(monkeypatch):
    t, h = tracked(days=350, t0=0.0, B=0.01)
    h[t > 30.4] += 0.63
    h[t > 200] += 2                                         # a later lift on the same satellite
    monkeypatch.setattr(store, "load", lambda folder, sat_id: (t, h))
    monkeypatch.setattr(store, "epochs", lambda folder, sat_id: [store.ORIGIN + timedelta(x) for x in t])
    mixed_up, other = build._study(("", "66680", SUN, DUE)), build._study(("", "66681", SUN, DUE))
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
    d = json.loads(build._heights_json(t, h, find_lifts(t, h), [])[0])
    assert len(d["t"]) < t.size / 2 and (np.diff(d["t"]) > 0).all()
    assert (d["t"][0], d["t"][-1]) == pytest.approx((t[0], t[-1]), abs=0.006)
    assert abs(np.interp(t, d["t"], d["h"]) - h).max() < build.THIN_KM[0] + 0.02     # and rounding


def test_points_published_together_never_share_a_time():
    t, h = tracked()
    t[200:204] = t[200] + 1e-8 * np.arange(4)
    h[200:204] += [0.2, -0.2, 0.2, -0.2]
    d = json.loads(build._heights_json(t, h, [], [])[0])
    assert (np.diff(d["t"]) > 0).all()


def test_a_noisy_history_with_many_lifts_still_fits():
    t = np.arange(-550, 360, 0.25)
    h = 500 - 0.05 * t + np.random.default_rng(0).normal(0, 0.08, t.size)
    found = [(x, 500.0, 501.0, 0.5) for x in range(-540, 350, 8)]
    text, error_km = build._heights_json(t, h, found, found)
    assert len(text) < 20_000 and error_km > 0.05


def test_a_coarse_or_oversized_height_file_is_reported(capsys):
    build._report_sizes({"1": {"heights": "x" * 100, "thinned_km": 0.05}})
    assert capsys.readouterr().err == ""
    build._report_sizes({"2": {"heights": "x" * 100, "thinned_km": 0.2},
                         "3": {"heights": "x" * 30_000, "thinned_km": 0.8}})
    coarse, big = capsys.readouterr().err.splitlines()
    assert "2.json" in coarse and "0.2 km" in coarse and "3.json" in big and "30000" in big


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
    assert [x[-1] for x in searched if x.size] == pytest.approx(
        [t[-1], t[-1] - 90, t[-1] - 180], abs=0.31)
    assert set(result) == {90, 180}                         # not enough tracking 365 days ago
    for r in result.values():
        assert r["model_km"] == pytest.approx(r["real_km"], rel=0.06)
    later = h.copy()
    later[t > t[-1] - 85] -= 1                              # changes the real drop, not the model's
    changed = build._look_ahead(t, later, [], SUN)[90]
    assert changed["model_km"] == result[90]["model_km"]
    assert changed["real_km"] == pytest.approx(result[90]["real_km"] + 1, abs=0.02)


def test_look_ahead_does_not_step_over_a_storm(monkeypatch):
    class Storm:                # steady air, but thirty times as dense for a day
        observed = staticmethod(lambda t, h_km: 1e-12 * (1 + 29 * max(0, 1 - abs(t - 211.7))))
    t = np.arange(0, 270, 0.3)
    with monkeypatch.context() as finer:
        finer.setattr(decay, "STORM_STEP_DAYS", 0.01)
        h = np.interp(t, *decay.sink(450, 0, 270, 0.02, None, Storm.observed))
    for r in build._look_ahead(t, h, [], SUN, Storm).values():
        assert r["model_km"] == pytest.approx(r["real_km"], rel=0.005)


def test_look_ahead_skips_a_satellite_lifted_since():
    t, h = tracked(days=350, t0=0.0)
    h[t > t[-1] - 130] += 2
    assert set(build._look_ahead(t, h, find_lifts(t, h), SUN)) == {90}


def test_summary():
    pairs = [{"real_km": r, "model_km": m} for r, m in ((10, 12), (10, 10), (10, 13), (10, 7.5))]
    assert build._summary(pairs) == {"n": 4, "within_25_percent": 3, "median_ratio": 1.1,
                                     "low_ratio": 0.825, "high_ratio": 1.27}
    assert build._summary([]) == {"n": 0}


def test_launches_vote_once():
    def drops(**ratios):
        return {i: {"real_km": 10, "model_km": 10 * r} for i, r in ratios.items()}
    launches = {"a": "2024-149", "b": "2024-149", "c": "2024-149", "d": "2025-009"}
    votes = build._by_launch(drops(a=1.0, b=1.1, c=3.0, d=1.6), launches)
    assert votes == {"launches": 2, "launches_within_25_percent": 1}    # medians 1.1 and 1.6
    assert build._by_launch(drops(a=1.0, x=1.0), launches)["launches"] == 2     # x is not listed
    assert build._by_launch({}, launches) == {}


def test_check_json_compares_the_densities_on_the_same_satellites(site):
    check = read(site / "check.json")
    assert set(check["compare"]) == {"older model", "trailing mean"}
    for days in map(str, build.AHEAD_DAYS):
        new = check["look_ahead"][days]["summary"]["all"]
        for other in check["compare"].values():
            assert other[days]["n"] == new["n"] and other[days]["launches"] == new["launches"]
            assert other[days] != new
    t, h = store.load(FIXTURES, NUSAT26)
    old = build._look_ahead(t, h, find_lifts(t, h), SUN)
    trailing = air.table(SUN, "trailing").at(float(orbit(NUSAT26)["INCLINATION"]))
    result = build._study((FIXTURES, NUSAT26, SUN, DUE, air.table(SUN).at(97.5), trailing))
    assert result["compare"] == {"older model": old, "trailing mean": build._look_ahead(
        t, h, find_lifts(t, h), SUN, trailing)}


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
    assert len(d["moon"]["t"]) == 169
    # 18:00:00 TDB is 17:58:50.816 UTC
    assert d["moon"]["t"][0] == pytest.approx(360.75 - 69.184 / 86400, abs=1e-6)
    assert d["moon"]["t"][1] - d["moon"]["t"][0] == pytest.approx(4 / 24, abs=2e-6)


def test_webb_is_covered_for_nearly_five_days_whatever_the_minute(tmp_path):
    now = NOW + timedelta(minutes=59, seconds=59)
    assert far.fetch(tmp_path, Session(), now) == []
    t = far.load(tmp_path)["webb"]["t"]
    today = (now.replace(tzinfo=None) - store.ORIGIN).total_seconds() / 86400
    assert t[0] <= today and t[-1] >= today + 4.95


def rows_with(column, value, row=1):
    def change(rows):
        rows[row][column] = value
        return rows
    return change


def all_rows(column, value):
    return lambda rows: [row[:column] + [value(row[column])] + row[column + 1:] for row in rows]


@pytest.mark.parametrize("bad", [
    requests.ConnectionError("down"), Reply("busy", 503), Reply("<html>"), Reply("[]"),
    Reply('{"error": "no such body"}'), Reply('{"result": "$$SOE\\n$$EOE"}'),
    Reply(REPLIES["301"].split("$$EOE")[0] + '"}'), Reply('{"result": null}'), Reply('{"result": ["x"]}'),
    Reply('{"result": 5}'), Reply("null"), Reply('"x"'),
    lambda rows: rows[:2], lambda rows: rows[:-1], lambda rows: rows[::-1],
    rows_with(0, "inf"), rows_with(0, "nan"), rows_with(2, "nan"), rows_with(2, "1e30"),
    lambda rows: [rows[0], rows[1][:2], *rows[2:]], lambda rows: [row[:4] for row in rows],
    all_rows(0, lambda t: str(float(t) - 3000)), all_rows(0, lambda t: str(float(t) + 1)),
    lambda rows: [row[:2] + ["0", "0", "0"] for row in rows],
    lambda rows: [row[:2] + ["6.8E+03", "0", "0"] for row in rows]])
@pytest.mark.parametrize("body", ["-170", "301"])
def test_a_horizons_failure_keeps_the_last_positions(tmp_path, body, bad):
    if callable(bad):
        change, bad = bad, lambda params: horizons(params, change)
    far.fetch(tmp_path, Session(), NOW)
    before = far.load(tmp_path)
    assert before["moon"] and len(far.fetch(tmp_path, Session({body: bad}), NOW + timedelta(hours=6))) == 1
    assert far.load(tmp_path) == before


def test_the_site_reuses_the_last_positions_or_says_there_are_none(tmp_path):
    data = small_data(tmp_path / "data")
    down = Session({"-170": requests.ConnectionError("down")})
    build.build(data, tmp_path / "out", NOW, down)
    assert read(tmp_path / "out" / "far.json") == {"retrieved_utc": None, "webb": None, "moon": None}
    build.build(data, tmp_path / "out", NOW, Session())
    good = read(tmp_path / "out" / "far.json")
    build.build(data, tmp_path / "out", NOW + timedelta(hours=6), down)
    assert read(tmp_path / "out" / "far.json") == good and good["webb"]


def test_a_damaged_stored_copy_counts_as_none(tmp_path):
    (tmp_path / "far.json").write_text("{")
    assert far.load(tmp_path)["webb"] is None
