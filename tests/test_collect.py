"""Scheduled collection.  No network: the client or its session is fake."""

import json
import os
import shlex
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from orbitkeeper import collect, seed, store
from orbitkeeper.spacetrack import Client, SpaceTrackError

NOW = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
IDS = [int(s["id"]) for s in seed.read_satellites()]


def orbit(sat_id, epoch="2026-12-27T06:00:00", **changed):
    fields = {name: "0" for name in collect.FIELDS}
    fields.update(NORAD_CAT_ID=str(sat_id), EPOCH=epoch, MEAN_MOTION="15.5", TLE_LINE1="1 ...")
    return fields | changed


class FakeClient:
    def __init__(self, records=(), error=None):
        self.records, self.error, self.asked = list(records), error, []

    def latest(self, ids):
        self.asked.append(list(ids))
        if self.error:
            raise self.error
        return self.records


def stored(folder):
    """Histories for satellites 20580 and 25544, and a latest.json retrieved long ago."""
    store.merge(folder, [orbit(i, "2026-12-26T00:00:00") for i in (20580, 25544)])
    store.write_text(folder / "latest.json",
                     json.dumps({"retrieved_utc": "2020-01-01T00:00:00+00:00", "orbits": []}))
    return folder


def contents(folder):
    """Every file and folder, with the bytes of each file."""
    return {p.relative_to(folder).as_posix(): p.read_bytes() if p.is_file() else None
            for p in folder.rglob("*")}


@pytest.mark.parametrize("client, error", [
    (FakeClient(error=SpaceTrackError("down")), SpaceTrackError),
    (FakeClient([]), SpaceTrackError),                              # an empty reply
    (FakeClient([orbit(20580), orbit(25544, "not a date"), {"NORAD_CAT_ID": "1"}]), SpaceTrackError),  # most are bad
])
def test_a_failure_changes_no_file(tmp_path, client, error):
    before = contents(stored(tmp_path))
    with pytest.raises(error):
        collect.run(client, tmp_path, NOW)
    assert contents(tmp_path) == before


def test_a_reply_updates_latest_and_the_histories(tmp_path):
    stored(tmp_path)
    client = FakeClient([orbit(100123), orbit(25544), orbit(20580)])
    assert collect.run(client, tmp_path, NOW) == 2

    assert len(client.asked) == 1 and len(client.asked[0]) == 839
    text = (tmp_path / "latest.json").read_text(encoding="utf-8")
    latest = json.loads(text)
    assert list(latest) == ["retrieved_utc", "orbits"]
    assert latest["retrieved_utc"] == "2026-12-27T12:00:00+00:00"
    assert [o["NORAD_CAT_ID"] for o in latest["orbits"]] == ["20580", "25544", "100123"]
    assert all(tuple(o) == collect.FIELDS for o in latest["orbits"])     # no TLE lines
    assert sum("NORAD_CAT_ID" in line for line in text.splitlines()) == 3
    assert len(text.splitlines()) == 5
    for sat_id in (20580, 25544):
        assert len(store.epochs(tmp_path, sat_id)) == 2
    # 100123 has no history: making one would stop the seed downloading its past
    assert sorted(contents(tmp_path)) == ["history", "history/20580.csv",
                                          "history/25544.csv", "latest.json"]


@pytest.mark.parametrize("bad", [
    orbit(25544, None), orbit(25544, ""), orbit(25544, "not a date"), orbit(25544, "2026-12-27T06:00:00Z"),
    orbit(25544, MEAN_MOTION="0"), orbit(25544, MEAN_MOTION="-1"), orbit(25544, MEAN_MOTION="nan"),
    orbit(25544, MEAN_MOTION=None), {"NORAD_CAT_ID": "25544"}, orbit("x25544"), None,
])
def test_a_bad_record_is_skipped_and_named(tmp_path, capsys, bad):
    client = FakeClient([bad, orbit(20580), orbit(100123)])
    assert collect.run(client, stored(tmp_path), NOW) == 1
    latest = json.loads((tmp_path / "latest.json").read_text(encoding="utf-8"))
    assert [o["NORAD_CAT_ID"] for o in latest["orbits"]] == ["20580", "100123"]
    assert len(store.epochs(tmp_path, 20580)) == 2 and len(store.epochs(tmp_path, 25544)) == 1
    [line] = capsys.readouterr().err.splitlines()
    assert line.startswith("Skipped a bad record") and ("25544" in line or bad is None)


def test_the_date_a_satellite_came_down_is_kept_if_sent(tmp_path):
    records = [orbit(20580, DECAY_DATE=None), orbit(25544, DECAY_DATE="2026-12-26"), orbit(100123)]
    collect.run(FakeClient(records), stored(tmp_path), NOW)
    orbits = json.loads((tmp_path / "latest.json").read_text(encoding="utf-8"))["orbits"]
    assert [o.get("DECAY_DATE") for o in orbits] == [None, "2026-12-26", None]
    assert "DECAY_DATE" not in orbits[0]


def test_a_satellite_sent_twice_is_not_a_failure(tmp_path):
    records = [orbit(25544), orbit(25544, "2026-12-27T07:00:00")]
    assert collect.run(FakeClient(records), stored(tmp_path), NOW) == 2
    assert len(store.epochs(tmp_path, 25544)) == 3


def test_the_first_run_needs_no_latest_json(tmp_path):
    assert collect.run(FakeClient([orbit(25544)]), tmp_path, NOW) == 0
    assert sorted(contents(tmp_path)) == ["latest.json"]


def test_asks_for_nothing_within_an_hour(tmp_path):
    collect.run(FakeClient([orbit(25544)]), stored(tmp_path), NOW)
    before = contents(tmp_path)
    client = FakeClient([orbit(25544, "2026-12-27T07:00:00")])
    assert collect.run(client, tmp_path, NOW + timedelta(minutes=59)) == 0
    assert client.asked == [] and contents(tmp_path) == before
    assert collect.run(client, tmp_path, NOW + timedelta(hours=1)) == 1
    assert len(client.asked) == 1


def test_killed_before_latest_json_the_next_run_completes(tmp_path, monkeypatch):
    stored(tmp_path)
    old = (tmp_path / "latest.json").read_bytes()
    replace = os.replace

    def killed_at_latest(source, target):
        if Path(target) == tmp_path / "latest.json":
            raise KeyboardInterrupt
        replace(source, target)

    monkeypatch.setattr(os, "replace", killed_at_latest)
    client = FakeClient([orbit(25544)])
    with pytest.raises(KeyboardInterrupt):
        collect.run(client, tmp_path, NOW)
    assert (tmp_path / "latest.json").read_bytes() == old
    monkeypatch.setattr(os, "replace", replace)
    assert collect.run(client, tmp_path, NOW) == 0          # the row is already stored
    assert len(client.asked) == 2 and len(store.epochs(tmp_path, 25544)) == 2
    assert (tmp_path / "latest.json").read_bytes() != old


class Reply:
    status_code = 200

    def __init__(self, text):
        self.text = text

    def json(self):
        return json.loads(self.text)


class Service:
    def __init__(self, login="", records="[]"):
        self.headers, self.login, self.records = {}, login, records

    def post(self, url, data, timeout):
        return Reply(self.login)

    def get(self, url, timeout):
        asked = url.split("NORAD_CAT_ID/")[1].split("/")[0].split(",")
        return Reply(json.dumps([r for r in json.loads(self.records)
                                 if r["NORAD_CAT_ID"] in asked]))


def run_main(folder, service):
    client = Client("someone@example.com", "s3cret", session=service,
                    clock=lambda: 0, sleep=lambda s: None)
    return collect.main(["--data", str(folder)], client=client)


@pytest.mark.parametrize("service, reason", [
    (Service(login="Login Failed"), "refused the login"),
    (Service(), "no orbits"),
    (Service(records=json.dumps([{"NORAD_CAT_ID": str(i)} for i in IDS])), "bad record"),
])
def test_command_line_failure_is_short_and_keeps_the_login_out(tmp_path, capsys, service, reason):
    before = contents(stored(tmp_path))
    assert run_main(tmp_path, service) == 1
    out, err = capsys.readouterr()
    assert err.startswith("Stopped: ") and len(err.splitlines()) == 1 and reason in err
    assert "s3cret" not in out + err and "someone" not in out + err
    assert contents(tmp_path) == before


class SecondGroupEmpty(Service):
    """Answers every request for current orbits but the second."""

    requests = 0

    def get(self, url, timeout):
        self.requests += 1
        return Reply("[]" if self.requests == 2 else json.dumps([orbit(25544)]))


def test_one_empty_group_of_three_is_a_failure(tmp_path, capsys):
    before = contents(stored(tmp_path))
    service = SecondGroupEmpty()
    assert run_main(tmp_path, service) == 1
    assert service.requests == 2                # it stops at the empty reply
    assert capsys.readouterr().err.startswith("Stopped: ")
    assert contents(tmp_path) == before


def test_command_line_success(tmp_path, capsys):
    stored(tmp_path)
    records = [orbit(i) for i in IDS if i != 20580]        # so one history gains a row
    assert run_main(tmp_path, Service(records=json.dumps(records))) == 0
    assert "1 new history rows" in capsys.readouterr().out
    assert all(b"s3cret" not in data and b"someone" not in data
               for data in contents(tmp_path).values() if data is not None)


def test_command_line_without_a_login_says_so(tmp_path, monkeypatch, capsys):
    monkeypatch.delenv("SPACETRACK_USER", raising=False)
    monkeypatch.delenv("SPACETRACK_PASS", raising=False)
    assert collect.main(["--data", str(tmp_path)]) == 1
    assert "SPACETRACK_USER" in capsys.readouterr().err


def test_temporary_files_and_folders_are_not_committed(tmp_path):
    workflow = (ROOT / ".github" / "workflows" / "site.yml").read_text(encoding="utf-8")
    add = next(line.strip() for line in workflow.splitlines() if line.strip().startswith("git add"))
    kept = ["history/1.csv", "latest.json"]
    left_over = ["latest.json.tmp", "history/2.csv.tmp",
                 "tmpab.tmp/latest.json", "tmpab.tmp/history/1.csv",       # at the top
                 "history/tmpcd.tmp/1.csv"]                                # and below
    for name in kept + left_over:
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text("x")
    for command in ("git init -q", add):
        subprocess.run(shlex.split(command, comments=True), cwd=tmp_path, check=True)
    listed = subprocess.run(["git", "ls-files"], cwd=tmp_path, check=True,
                            capture_output=True, text=True).stdout.split()
    assert listed == kept
