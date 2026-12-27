"""One-time download of the tracking histories and the satellite catalogue.

Run with src on PYTHONPATH:  python -m orbitkeeper.seed --data <folder>
The login comes from the SPACETRACK_USER and SPACETRACK_PASS environment variables.
"""

import argparse
import csv
import json
import os
import sys
from datetime import date, timedelta
from pathlib import Path

from orbitkeeper import store
from orbitkeeper.spacetrack import IDS_PER_HISTORY, Client, SpaceTrackError

SATELLITES = Path(__file__).with_name("satellites.csv")
# Our choice: a longer silence than this suggests Space-Track left part of a history out.
GAP_DAYS = 60


def main(argv=None, client=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", required=True, type=Path, help="folder to store the data in")
    folder = parser.parse_args(argv).data

    client = client or client_from_env()
    if client is None:
        return 1

    satellites = read_satellites()
    wanted = [int(s["id"]) for s in satellites if s["history"] == "1"]
    missing = [i for i in wanted if not store.history_path(folder, i).exists()]
    end = date.today() + timedelta(days=1)

    try:
        # Saved after every group of satellites, with all its years, so that a
        # history file is always complete and a rerun can skip it.
        for first in range(0, len(missing), IDS_PER_HISTORY):
            group = missing[first:first + IDS_PER_HISTORY]
            added = store.merge(folder, client.history(group, store.HISTORY_START.date(), end))
            print(f"{first + len(group)}/{len(missing)} satellites, {added} new rows", flush=True)

        catalogue = folder / "catalogue.json"
        if not catalogue.exists():
            records = client.catalogue([int(s["id"]) for s in satellites])
            store.write_text(catalogue, json.dumps(records))
    except SpaceTrackError as error:
        print(f"Stopped: {error}", file=sys.stderr)
        return 1

    empty = [i for i in wanted if not store.history_path(folder, i).exists()]
    print(f"{len(wanted) - len(empty)} of {len(wanted)} histories stored.")
    if empty:
        print("No tracking returned for:", ", ".join(map(str, empty)))
    gaps = [gap for i in wanted if i not in empty for gap in _gaps(folder, i)]
    if gaps:
        print(f"Gaps over {GAP_DAYS} days:", ", ".join(gaps))
    return 0


def client_from_env() -> Client | None:
    """A client with the login from the environment, or None after saying what to set."""
    user, password = os.environ.get("SPACETRACK_USER"), os.environ.get("SPACETRACK_PASS")
    if not user or not password:
        print("Set SPACETRACK_USER and SPACETRACK_PASS to your Space-Track login.",
              file=sys.stderr)
        return None
    return Client(user, password)


def read_satellites() -> list[dict]:
    """The rows of satellites.csv."""
    with open(SATELLITES, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def _gaps(folder, sat_id) -> list[str]:
    times = store.epochs(folder, sat_id)
    return [f"{sat_id} ({a.date()} to {b.date()})"
            for a, b in zip(times, times[1:]) if b - a > timedelta(days=GAP_DAYS)]


if __name__ == "__main__":
    sys.exit(main())
