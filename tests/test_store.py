"""Stored histories and the one-time download.  No network: the session is fake."""

import csv
import json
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
        "2026-01-01T00:00:00,15.45714027",
        "2026-01-02T00:00:00,15.45714027",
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
    assert list(rows[0]) == ["id", "name", "family", "purpose", "kind",
                             "mass_kg", "dry_mass_kg", "history"]
    ids = [int(r["id"]) for r in rows]
    assert len(ids) == 839 and ids == sorted(set(ids))
    assert sum(r["history"] == "1" for r in rows) == 253
    sats = {r["name"]: r for r in rows}
    assert sats["ISS"]["mass_kg"] == "420000" and sats["ISS"]["dry_mass_kg"] == ""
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
