"""Checks of the rule in scripts/mean_check.py, on made-up results.  Nothing is downloaded."""

import csv
import sys
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
import mean_check
from orbitkeeper import store


def results(right, dates=32, launches=3, seed=5):
    """Windows where one mean ("centred", "trailing" or None for both) is right.

    The other is off by some 10%, up or down, the same for every satellite on a date.
    """
    rng = np.random.default_rng(seed)
    rows = []
    for k in range(dates):
        off = rng.normal(0, 0.1)
        for days in (90, 180, 365):
            for launch in range(launches):
                ln = {m: rng.normal(0, 0.02) for m in ("centred", "trailing")}
                if right is None:
                    ln["trailing"] = ln["centred"]
                else:
                    ln["trailing" if right == "centred" else "centred"] += off
                rows.append({"end": mean_check.ENDS[k], "days": days, "id": f"{launch}", "launch": f"2020-{launch}",
                             "real_km": 10.0, "stale_days": 0.5, "older_km": 12.0,
                             **{f"{m}_km": 10 * np.exp(x) for m, x in ln.items()}})
    return rows


@pytest.mark.parametrize("right, verdict", [("trailing", "switch"), ("centred", "keep"), (None, "cannot tell")])
def test_planted_answers(right, verdict):
    d, low, high, found = mean_check.decide(results(right))
    assert found == verdict
    assert low <= d <= high


def test_the_difference_is_worked_out_as_the_rule_says():
    # One date, two horizons.  90 days: launch A's middle satellite and launch B; 365 days: launch B alone.
    def row(days, i, launch, centred, trailing):
        return {"end": 0.0, "days": days, "id": i, "launch": launch, "real_km": 1.0, "stale_days": 0.0,
                "older_km": 1.0, "centred_km": np.exp(centred), "trailing_km": np.exp(trailing)}
    rows = [row(90, "1", "A", 0.1, -0.2), row(90, "2", "A", 0.3, -0.4), row(90, "3", "A", 9, -9),
            row(90, "4", "B", -0.1, 0.0), row(365, "4", "B", 0.5, 0.1)]
    # centred: ((0.3 + 0.1) / 2 + 0.5) / 2 = 0.35.  trailing: ((0.4 + 0.0) / 2 + 0.1) / 2 = 0.15
    assert mean_check.date_errors(rows) == {0.0: pytest.approx({"centred": 0.35, "trailing": 0.15})}


def test_a_date_counts_once():
    rows = results("trailing")
    first = [r for r in rows if r["end"] == mean_check.ENDS[0]]
    copies = [{**r, "id": f"{r['id']}-{n}"} for r in first for n in range(100)]
    assert mean_check.decide(rows + copies) == pytest.approx(mean_check.decide(rows))


def test_a_date_needs_three_satellites():
    rows = results("trailing", launches=2)
    assert mean_check.date_errors(rows) == {}
    assert len(mean_check.date_errors(results("trailing", launches=3))) == 32


def test_windows_left_out():
    good = results("centred", dates=1)[0]
    bad = [{**good, "stale_days": 5.1}, {**good, "real_km": 0.29}, {**good, "trailing_km": None},
           {**good, "centred_km": None}]
    assert mean_check.usable([good, *bad, {**good, "older_km": None}]) == [good, {**good, "older_km": None}]


def entry(i, name="LEMUR 2 TEST", launch="2018-01-12", kind="PAYLOAD"):
    return {"NORAD_CAT_ID": str(i), "SATNAME": name, "LAUNCH": launch, "OBJECT_TYPE": kind, "DECAY": None}


def test_scored_satellites_are_never_used():
    with open(ROOT / "src/orbitkeeper/satellites.csv", encoding="utf-8", newline="") as f:
        scored = [r["id"] for r in csv.DictReader(f) if r["history"] == "1"]
    assert len(scored) == 253
    others = [entry(1), entry(2, "LEMUR-2-JOEL"), entry(3, "LEMUR 1"), entry(4, "DOVE 2"),
              entry(5, kind="DEBRIS"), entry(6, launch="2024-06-27")]
    assert [r["NORAD_CAT_ID"] for r in mean_check.wanted([entry(i) for i in scored] + others)] == ["1", "2"]


def test_the_end_dates():
    assert mean_check.ENDS[0] == (datetime(2024, 6, 27) - store.ORIGIN).days      # the end of 26 June
    assert set(np.diff(mean_check.ENDS)) == {-91}


def test_only_days_never_scored_and_not_the_first_14(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "HISTORY_START", store.HISTORY_START)        # put back afterwards
    first = datetime(2024, 1, 1)
    store.merge(tmp_path, [{"NORAD_CAT_ID": "1", "MEAN_MOTION": "15.2", "EPOCH": (first + timedelta(d)).isoformat()}
                           for d in range(300)])
    t, h = mean_check.tracking(tmp_path, "1")
    assert t[0] == (first - store.ORIGIN).days + 14
    assert t[-1] == mean_check.ENDS[0] - 1
    assert t.size == h.size


class Client:
    def __init__(self, entries, empty=()):
        self.entries, self.empty, self.asked = entries, empty, []

    def _query(self, path):
        assert path == "satcat/SATNAME/~~LEMUR/CURRENT/Y"
        return self.entries

    def history(self, ids, start, end):
        self.asked.append((list(ids), start, end))
        return [{"NORAD_CAT_ID": i, "MEAN_MOTION": "15.2", "EPOCH": "2018-02-01T00:00:00"}
                for i in ids if i not in self.empty]


def test_each_history_is_asked_for_once(tmp_path):
    client = Client([entry(i) for i in range(1, 13)], empty=("3",))
    assert mean_check.fetch(client, tmp_path) == 0
    assert sorted(i for ids, *_ in client.asked for i in ids) == sorted(map(str, range(1, 13)))
    assert all(len(ids) <= 10 and str(start) == "2018-01-12" and str(end) == "2024-06-27"
               for ids, start, end in client.asked)
    client.asked.clear()
    assert mean_check.fetch(client, tmp_path) == 0
    assert client.asked == []                   # not even the one with no tracking


def test_the_download_stops_before_the_hourly_limit(tmp_path, monkeypatch):
    monkeypatch.setattr(mean_check, "MOST_REQUESTS", 10)        # the login, the catalogue, then 7 years a group
    client = Client([entry(i) for i in range(1, 31)])
    assert mean_check.fetch(client, tmp_path) == 1
    assert len(client.asked) == 1
    assert mean_check.fetch(client, tmp_path) == 1              # carries on from there
    assert mean_check.fetch(client, tmp_path) == 0
    assert len(client.asked) == 3


def test_the_sun_is_cut_where_the_scored_days_begin():
    header = "DATE,F10.7_OBS,AP_AVG,F10.7_OBS_CENTER81,F10.7_OBS_LAST81,F10.7_DATA_TYPE"
    days = [datetime(2023, 1, 1) + timedelta(d) for d in range(700)]
    text = "\n".join([header] + [f"{d:%Y-%m-%d},{100 + n},5,{200 + n},{300 + n},OBS" for n, d in enumerate(days)]
                     + ["2030-01-01,90,,90,90,PRM"])
    activity = mean_check.read_sun(text)
    t = activity.past[0]
    assert t[-1] == mean_check.ENDS[0] + 0.5            # noon on 27 June 2024
    assert all(x.size == t.size for x in activity.daily.values())
    assert activity.daily["trailing"][-1] - activity.daily["centred"][-1] == 100
