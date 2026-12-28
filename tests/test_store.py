"""Stored histories and the one-time download.  No network: the session is fake."""

import csv
import json
import os
import shlex
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from orbitkeeper import seed, store
from orbitkeeper.orbit import height_km
from orbitkeeper.spacetrack import Client


def record(sat_id, epoch, mean_motion="15.45714027"):
    return {"NORAD_CAT_ID": str(sat_id), "EPOCH": epoch, "MEAN_MOTION": mean_motion}


def daily(sat_id, first, days):
    return [record(sat_id, (first + timedelta(d)).isoformat()) for d in range(days)]


def test_merge_twice_adds_nothing_and_never_rewrites(tmp_path):
    records = [record(1, "2026-01-01T00:00:00"), record(1, "2026-01-02T00:00:00")]
    assert store.merge(tmp_path, records) == 2
    path = tmp_path / "history" / "1.csv"
    before = path.read_bytes()
    assert store.merge(tmp_path, records) == 0
    assert store.merge(tmp_path, [record(1, "2026-01-01T00:00:00", "14.0")]) == 0
    assert path.read_bytes() == before
    assert before.decode().splitlines() == [
        "epoch_utc,mean_motion_rev_day",
        "2026-01-01T00:00:00.000000,15.45714027",
        "2026-01-02T00:00:00.000000,15.45714027",
    ]


def test_merge_sorts_by_date_one_row_per_epoch(tmp_path):
    a, b, c = (record(1, f"2026-01-0{d}T12:00:00") for d in (1, 2, 3))
    assert store.merge(tmp_path, [c, a, a]) == 2
    assert store.merge(tmp_path, [b]) == 1
    rows = (tmp_path / "history" / "1.csv").read_text().splitlines()[1:]
    assert [r[:10] for r in rows] == ["2026-01-01", "2026-01-02", "2026-01-03"]


def test_six_digit_id_is_stored_and_loaded(tmp_path):
    store.merge(tmp_path, [record(100123, "2024-06-28T00:00:00")])
    t, h = store.load(tmp_path, 100123)
    assert (tmp_path / "history" / "100123.csv").exists() and len(t) == len(h) == 1


def test_load_gives_days_since_2026_and_height(tmp_path):
    store.merge(tmp_path, [record(1, "2024-06-27T00:00:00"), record(1, "2026-01-02T12:00:00")])
    t, h = store.load(tmp_path, 1)
    assert t == pytest.approx([-553, 1.5])      # 27 Jun 2024 is 553 days before 1 Jan 2026
    assert h == pytest.approx(height_km(15.45714027))
    assert isinstance(t, np.ndarray) and isinstance(h, np.ndarray)


@pytest.mark.parametrize("first, kept", [
    (datetime(2024, 6, 27, 5), 30),     # already up: everything
    (datetime(2024, 7, 11), 30),        # exactly 14 days after: still everything
    (datetime(2025, 3, 1), 16),         # launched later: days 14 to 29
])
def test_load_skips_the_first_fortnight_after_launch(tmp_path, first, kept):
    store.merge(tmp_path, daily(1, first, 30))
    assert len(store.load(tmp_path, 1)[0]) == kept


def test_satellite_list():
    with open(ROOT / "src" / "orbitkeeper" / "satellites.csv", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    assert list(rows[0]) == ["id", "name", "family", "purpose", "kind", "operator", "series",
                             "launch_owner", "maker", "model", "size", "mass_kg", "mass_about", "dry_mass_kg", "history"]
    ids = [int(r["id"]) for r in rows]
    assert len(ids) == 839 and ids == sorted(set(ids))
    assert sum(r["history"] == "1" for r in rows) == 253
    assert {r["operator"] for r in rows} == {"B", "C", "D", "CB", "CD"}
    sats = {r["name"]: r for r in rows}
    assert (sats["ISS"]["operator"], sats["NUSAT-26"]["operator"], sats["GPS 11"]["operator"]) == ("C", "B", "D")
    assert sats["ISS"]["mass_kg"] == "420000" and sats["ISS"]["dry_mass_kg"] == ""
    facts = [sats["GPS 11"][k] for k in ("series", "launch_owner", "maker", "model", "size")]
    assert facts == ["GPS", "US Space Force", "Lockheed Martin", "GPS III, built on the A2100", "About 14 m across its solar panels"]
    assert sum(r["maker"] == "" for r in rows) == 27
    assert not any("?" in value or value != value.strip() for r in rows for value in r.values())
    assert sats["Tiangong"]["mass_kg"] == sats["Tiangong"]["dry_mass_kg"] == ""
    assert all(float(r["dry_mass_kg"]) < float(r["mass_kg"]) for r in rows if r["dry_mass_kg"])


class Reply:
    def __init__(self, data, status_code=200):
        self.text, self.status_code = json.dumps(data), status_code

    def json(self):
        return json.loads(self.text)


class Service:
    """Answers each request with one record per satellite asked for; can fail on the nth."""

    def __init__(self, fail_on=None):
        self.headers, self.fail_on, self.urls = {}, fail_on, []

    def post(self, url, data, timeout):
        return Reply("")

    def get(self, url, timeout):
        self.urls.append(url)
        if len(self.urls) == self.fail_on:
            return Reply([], status_code=500)
        ids = url.split("NORAD_CAT_ID/")[1].split("/")[0].split(",")
        epoch = url.split("EPOCH/")[1][:10] if "EPOCH/" in url else "2026-01-01"
        return Reply([record(i, epoch + "T00:00:00") for i in ids])

    def asked(self, cls):
        return [int(i) for u in self.urls if f"/class/{cls}/" in u
                for i in u.split("NORAD_CAT_ID/")[1].split("/")[0].split(",")]


def run_seed(folder, service):
    client = Client("u", "p", session=service, clock=lambda: 0, sleep=lambda s: None)
    return seed.main(["--data", str(folder)], client=client)


def test_seed_downloads_once(tmp_path):
    first = Service()
    assert run_seed(tmp_path, first) == 0
    assert len(list((tmp_path / "history").glob("*.csv"))) == 253
    assert len(json.loads((tmp_path / "catalogue.json").read_text(encoding="utf-8"))) == 839
    second = Service()
    assert run_seed(tmp_path, second) == 0
    assert second.urls == []


def test_seed_failure_keeps_earlier_batches(tmp_path):
    broken = Service(fail_on=5)         # inside the second group of ten satellites
    assert run_seed(tmp_path, broken) != 0
    kept = {int(p.stem) for p in (tmp_path / "history").glob("*.csv")}
    assert len(kept) == 10
    rows = (tmp_path / "history" / f"{min(kept)}.csv").read_text().splitlines()
    assert len(rows) > 3                # every year of a kept satellite, not just the first
    retry = Service()
    assert run_seed(tmp_path, retry) == 0
    assert not kept & set(retry.asked("gp_history"))
    assert len(list((tmp_path / "history").glob("*.csv"))) == 253


def test_seed_without_a_login_says_so(tmp_path, monkeypatch, capsys):
    monkeypatch.delenv("SPACETRACK_USER", raising=False)
    monkeypatch.delenv("SPACETRACK_PASS", raising=False)
    assert seed.main(["--data", str(tmp_path)]) != 0
    assert "SPACETRACK_USER" in capsys.readouterr().err


def killed(*args):
    raise KeyboardInterrupt


def test_a_killed_write_leaves_no_cut_off_history(tmp_path, monkeypatch):
    store.merge(tmp_path, [record(1, "2026-01-01T00:00:00")])
    path = tmp_path / "history" / "1.csv"
    before = path.read_bytes()
    monkeypatch.setattr(os, "replace", killed)
    for sat_id in (1, 2):
        with pytest.raises(KeyboardInterrupt):
            store.merge(tmp_path, [record(sat_id, "2026-01-02T00:00:00")])
    assert path.read_bytes() == before
    assert list((tmp_path / "history").glob("*.csv")) == [path]


def store_all_histories(folder, epochs=("2026-01-01T00:00:00",), special=None):
    """A history for each of the 253, so that the seed asks for no histories."""
    with open(seed.SATELLITES, encoding="utf-8", newline="") as f:
        ids = [int(r["id"]) for r in csv.DictReader(f) if r["history"] == "1"]
    special = special or {}
    store.merge(folder, [record(i, e) for i in ids for e in special.get(i, epochs)])


def test_a_killed_write_leaves_no_cut_off_catalogue(tmp_path, monkeypatch):
    store_all_histories(tmp_path)
    monkeypatch.setattr(os, "replace", killed)
    with pytest.raises(KeyboardInterrupt):
        run_seed(tmp_path, Service())
    assert not (tmp_path / "catalogue.json").exists()


def test_left_over_temporary_files_are_not_committed(tmp_path):
    workflow = (ROOT / ".github" / "workflows" / "seed.yml").read_text(encoding="utf-8")
    add = next(line.strip() for line in workflow.splitlines() if line.strip().startswith("git add"))
    (tmp_path / "history").mkdir()
    for name in ("history/1.csv", "history/2.csv.tmp", "catalogue.json.tmp"):
        (tmp_path / name).write_text("x")
    for command in ("git init -q", add):
        subprocess.run(shlex.split(command, comments=True), cwd=tmp_path, check=True)
    listed = subprocess.run(["git", "ls-files"], cwd=tmp_path, check=True,
                            capture_output=True, text=True).stdout.split()
    assert listed == ["history/1.csv"]


@pytest.mark.parametrize("mean_motion", [None, ""])
def test_merge_skips_records_without_mean_motion(tmp_path, mean_motion):
    empty = record(1, "2026-01-01T00:00:00", mean_motion)
    assert store.merge(tmp_path, [empty]) == 0
    assert not (tmp_path / "history" / "1.csv").exists()
    assert store.merge(tmp_path, [empty, record(1, "2026-01-02T00:00:00")]) == 1
    assert len(store.epochs(tmp_path, 1)) == 1
    store.load(tmp_path, 1)                     # the history is still readable
    # a later record for the skipped epoch is still accepted
    assert store.merge(tmp_path, [record(1, "2026-01-01T00:00:00")]) == 1


def test_merge_stores_one_row_per_instant_however_it_is_written(tmp_path):
    assert store.merge(tmp_path, [record(1, "2026-01-01T00:00:00")]) == 1
    assert store.merge(tmp_path, [record(1, "2026-01-01T00:00:00.000000"),
                                  record(1, "2026-01-01 00:00:00")]) == 0
    assert store.merge(tmp_path, [record(1, "2026-01-01T00:00:00.000001")]) == 1
    rows = (tmp_path / "history" / "1.csv").read_text().splitlines()[1:]
    assert [r.split(",")[0] for r in rows] == ["2026-01-01T00:00:00.000000",
                                               "2026-01-01T00:00:00.000001"]


def test_seed_reports_gaps_over_60_days(tmp_path, capsys):
    store_all_histories(tmp_path, special={
        25544: ("2025-01-01T00:00:00", "2025-03-02T00:00:00"),     # 60 days: not a gap
        20580: ("2025-01-01T00:00:00", "2025-03-02T00:00:01", "2025-04-01T00:00:00",
                "2025-09-01T00:00:00"),
    })
    assert run_seed(tmp_path, Service()) == 0
    lines = [l for l in capsys.readouterr().out.splitlines() if "Gaps" in l]
    assert lines == ["Gaps over 60 days: 20580 (2025-01-01 to 2025-03-02), "
                     "20580 (2025-04-01 to 2025-09-01)"]
