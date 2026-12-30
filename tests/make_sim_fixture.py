"""Write site/tests/sim.json: the Sun table, and the tracked lifts of the satellites that have both
regular lifts (more than 3) and a drag, cut from the page's data.  And site/tests/air.json, a copy.

Run from the repo root:  python tests/make_sim_fixture.py site/data
"""

import json
import shutil
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "site" / "tests" / "sim.json"
MIN_LIFTS = 4

folder = Path(sys.argv[1])


def read(name):
    return json.loads((folder / name).read_text(encoding="utf-8"))


sun, forecasts = read("sun.json"), read("forecasts.json")
for case in ("low", "high"):        # the simulator uses the middle case
    del sun["forecast"][case]

satellites = []
for s in read("satellites.json")["satellites"]:
    forecast = forecasts.get(s["id"], {})
    if s["lifts"] < MIN_LIFTS or "B" not in forecast:
        continue
    history = read(f"heights/{s['id']}.json")
    satellites.append({
        "name": s["name"], "inclination": float(s["orbit"]["INCLINATION"]),
        "mass_kg": s["mass_kg"], "B": forecast["B"], "mid": forecast["mid"],
        "first": [history["t"][0], history["h"][0]], "last": [history["t"][-1], history["h"][-1]],
        "lifts": history["lifts"]})

lines = ",\n".join(json.dumps(s) for s in satellites)
OUT.write_text(f'{{"sun": {json.dumps(sun)},\n"satellites": [\n{lines}\n]}}\n',
               encoding="utf-8", newline="\n")
shutil.copyfile(folder / "air.json", OUT.with_name("air.json"))
