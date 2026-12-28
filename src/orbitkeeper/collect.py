"""Scheduled collection of the current orbits, added to the stored histories.

Run with src on PYTHONPATH:  python -m orbitkeeper.collect --data <folder>
The login comes from the SPACETRACK_USER and SPACETRACK_PASS environment variables.
"""

import argparse
import json
import math
import os
import shutil
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from orbitkeeper import seed, store
from orbitkeeper.spacetrack import SpaceTrackError

# What latest.json keeps of each orbit.
FIELDS = ("NORAD_CAT_ID", "OBJECT_NAME", "OBJECT_ID", "EPOCH", "MEAN_MOTION", "ECCENTRICITY",
          "INCLINATION", "RA_OF_ASC_NODE", "ARG_OF_PERICENTER", "MEAN_ANOMALY",
          "EPHEMERIS_TYPE", "CLASSIFICATION_TYPE", "ELEMENT_SET_NO", "REV_AT_EPOCH",
          "BSTAR", "MEAN_MOTION_DOT", "MEAN_MOTION_DDOT")
MIN_GAP = timedelta(hours=1)    # Space-Track's limit for current orbits


def _problem(record) -> str | None:
    """What is wrong with a record from Space-Track, or None."""
    try:
        for name in FIELDS:
            record[name]
        int(record["NORAD_CAT_ID"])
        if datetime.fromisoformat(record["EPOCH"]).tzinfo is not None:      # the stored ones have none
            return f"EPOCH {record['EPOCH']!r}"
        if not 0 < float(record["MEAN_MOTION"]) < math.inf:
            return f"MEAN_MOTION {record['MEAN_MOTION']!r}"
    except (KeyError, TypeError, ValueError) as error:
        return f"{type(error).__name__}: {error}"
    return None


def _usable(records) -> list[dict]:
    """The good records.  Names the bad ones, and gives up if they are most of the reply."""
    problems = [_problem(r) for r in records]
    bad = [(r, problem) for r, problem in zip(records, problems) if problem]
    if 2 * len(bad) > len(records):
        raise SpaceTrackError(f"{len(bad)} bad records of {len(records)}, such as {bad[0][1]}")
    for r, problem in bad:
        name = r.get("NORAD_CAT_ID") if isinstance(r, dict) else None
        print(f"Skipped a bad record, satellite {name}: {problem}", file=sys.stderr)
    return [r for r, problem in zip(records, problems) if not problem]


def run(client, folder, now=None) -> int:
    """Store the latest orbits and add them to the histories.  Returns the rows added.

    Does nothing if latest.json is less than an hour old.  On any failure no file changes.
    """
    folder = Path(folder)
    now = now or datetime.now(timezone.utc)
    latest = folder / "latest.json"
    if latest.exists():
        retrieved = json.loads(latest.read_text(encoding="utf-8"))["retrieved_utc"]
        if now - datetime.fromisoformat(retrieved) < MIN_GAP:
            return 0

    records = client.latest([int(s["id"]) for s in seed.read_satellites()])
    if not records:
        raise SpaceTrackError("Space-Track sent no orbits")
    records = sorted(_usable(records), key=lambda r: int(r["NORAD_CAT_ID"]))
    # DECAY_DATE, the day it came down, only for those that have one.
    kept = [{name: r[name] for name in FIELDS}
            | ({"DECAY_DATE": r["DECAY_DATE"]} if r.get("DECAY_DATE") else {}) for r in records]
    orbits = ",\n".join(json.dumps(r) for r in kept)
    # Only the seed may start a history: it skips satellites that already have one.
    known = [r for r in records if store.history_path(folder, r["NORAD_CAT_ID"]).exists()]

    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder, suffix=".tmp") as work:
        histories = {store.history_path(work, r["NORAD_CAT_ID"]) for r in known}    # each once
        for path in histories:
            path.parent.mkdir(exist_ok=True)
            shutil.copyfile(folder / path.relative_to(work), path)
        added = store.merge(work, known)
        store.write_text(Path(work) / "latest.json",
                         f'{{"retrieved_utc": "{now.isoformat(timespec="seconds")}", '
                         f'"orbits": [\n{orbits}\n]}}\n')

        # latest.json goes last.  Its time is what makes the next run skip, so a run
        # killed part way is simply repeated, and merge ignores rows already stored.
        for path in histories:
            os.replace(path, folder / path.relative_to(work))
        os.replace(Path(work) / "latest.json", latest)
    return added


def main(argv=None, client=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", required=True, type=Path, help="folder holding the data")
    folder = parser.parse_args(argv).data

    client = client or seed.client_from_env()
    if client is None:
        return 1
    try:
        added = run(client, folder)
    except SpaceTrackError as error:
        print(f"Stopped: {error}", file=sys.stderr)
        return 1
    except (KeyError, TypeError, ValueError) as error:
        print(f"Stopped: bad record ({type(error).__name__}: {error})", file=sys.stderr)
        return 1
    print(f"{added} new history rows.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
