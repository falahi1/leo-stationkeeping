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


def main(argv=None, client=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", required=True, type=Path, help="folder to store the data in")
    folder = parser.parse_args(argv).data

    if client is None:
        user, password = os.environ.get("SPACETRACK_USER"), os.environ.get("SPACETRACK_PASS")
        if not user or not password:
            print("Set SPACETRACK_USER and SPACETRACK_PASS to your Space-Track login.",
                  file=sys.stderr)
            return 1
        client = Client(user, password)

    with open(SATELLITES, encoding="utf-8", newline="") as f:
        satellites = list(csv.DictReader(f))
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
            folder.mkdir(parents=True, exist_ok=True)
            catalogue.write_text(json.dumps(records), encoding="utf-8")
    except SpaceTrackError as error:
        print(f"Stopped: {error}", file=sys.stderr)
        return 1

    empty = [i for i in wanted if not store.history_path(folder, i).exists()]
    print(f"{len(wanted) - len(empty)} of {len(wanted)} histories stored.")
    if empty:
        print("No tracking returned for:", ", ".join(map(str, empty)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
