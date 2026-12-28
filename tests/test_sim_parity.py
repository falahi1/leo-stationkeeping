"""The page's simulator (site/js/sim.js) against the Python model, on the page's real data.

The Python side is built from decay.sink, a different integrator (LSODA), and from orbit.burns and
orbit.propellant_kg.  Its air density comes from propagator.py, the page's from the fixture.
Run from the repo root: python -m pytest tests"""

import json
import os
import shutil
import subprocess
import sys
from functools import cache
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from orbitkeeper import decay, orbit
from orbitkeeper.sun import Sun

FIXTURE = json.loads((ROOT / "site/tests/sim.json").read_text(encoding="utf-8"))
SATELLITES = FIXTURE["satellites"]
SUN = Sun(tuple(map(np.array, (FIXTURE["sun"]["observed"]["t"], FIXTURE["sun"]["observed"]["f107"]))),
          {"mid": tuple(map(np.array, (FIXTURE["sun"]["forecast"]["t"], FIXTURE["sun"]["forecast"]["mid"])))})
ISP_S = 220
FUEL_SHARE = 3 / 41.5       # assumed: 3 kg in a 41.5 kg NUSAT, the same share in the others
HEIGHT_KM, MISS_KM, DAY = 0.1, 0.05, 0.1       # how closely the two must agree
KINDS = "real", "rules", "bi-elliptic"
# Every satellite flies its real lifts.  These, the sketch's check list, also fly the other two kinds.
ALL_KINDS = "ISS", "NUSAT-26", "NUSAT-35", "NUSAT-37", "NUSAT-39", "NUSAT-42", "NUSAT-45", "NUSAT-49"
RUNS = [(s, kind) for s in SATELLITES for kind in KINDS if kind == "real" or s["name"] in ALL_KINDS]

# Reads [[function, arguments], ...] and prints the answers.
SCRIPT = """
import { readFileSync } from 'node:fs';
const { burns, runSim } = await import(process.argv[1]);
const { sun, calls } = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify(calls.map(([name, args]) => name === 'burns' ? burns(...args) : runSim(args, sun))));
"""


def ask_page(calls):
    node = shutil.which("node")
    if node is None:
        if os.environ.get("CI"):
            pytest.fail("Node.js is not installed, so the page's simulator can't be checked")
        pytest.skip("needs Node.js to run the page's simulator")
    reply = subprocess.run(
        [node, "--input-type=module", "-e", SCRIPT, (ROOT / "site/js/sim.js").as_uri()],
        input=json.dumps({"sun": FIXTURE["sun"], "calls": calls}), capture_output=True, text=True,
        encoding="utf-8", timeout=60)
    assert reply.returncode == 0, reply.stderr
    return json.loads(reply.stdout)


def options(satellite, kind):
    """A run over the tracked days: the real lifts, or the satellite's own median lift as the rule."""
    (start, start_km), (end, _) = satellite["first"], satellite["last"]
    chosen = {"startDay": start, "endDay": end, "startKm": start_km, "dragM2Kg": satellite["B"],
              "massKg": satellite["mass_kg"], "fuelKg": satellite["mass_kg"] * FUEL_SHARE,
              "ispS": ISP_S, "beyondKm": 25 if kind == "bi-elliptic" else None}
    if kind == "rules":
        _, h1, h2, _ = np.array(satellite["lifts"]).T
        return chosen | {"lowestKm": float(np.median(h1)), "raiseKm": float(np.median(h2 - h1))}
    return chosen | {"lifts": satellite["lifts"]}


def f107(t):
    return SUN.observed(t) if t <= SUN.past[0][-1] else SUN.forecast(t, "mid")


@cache       # a bi-elliptic run sinks exactly like the real one until its fuel is gone
def sink(h, t, end, B, stop_km):
    """Day and height on reaching stop_km, or at the end."""
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(decay, "STOP_KM", stop_km)
        days, heights = decay.sink(h, t, end - t, B, f107)
    return float(days[-1]), float(heights[-1])


def python_run(o):
    """The same run from the Python model: last day and height, misses, lifts, push and fuel left."""
    t, h, end, mass, fuel = (o[key] for key in ("startDay", "startKm", "endDay", "massKg", "fuelKg"))
    B, real = o["dragM2Kg"], [lift[:3] for lift in o.get("lifts", [])]
    misses, pushes, has_fuel = [], [], True

    while has_fuel:
        if real:
            day, h1, h2 = real.pop(0)
            t, h = sink(h, t, day, B, 160)
            misses.append(h - h1)
        else:
            lowest = o.get("lowestKm", 160)
            t, h = sink(h, t, end, B, lowest)
            if h > lowest + 1e-6 or lowest == 160:
                break               # it reached the end, or came down
            h1, h2 = h, h + o["raiseKm"]
        push = sum(abs(dv) for dv in orbit.burns(h1, h2, o["beyondKm"])[0])
        used = orbit.propellant_kg(push, mass, o["ispS"])
        has_fuel = used <= fuel
        if has_fuel:
            mass, fuel, h = mass - used, fuel - used, h2
            pushes.append(push)
    else:
        t, h = sink(h, t, end, B, 160)      # no fuel: nothing holds it up
    return {"t": t, "h": h, "misses": misses, "lifts": len(pushes), "push": sum(pushes), "fuel": fuel}


@pytest.fixture(scope="module")
def page_runs():
    answers = ask_page([["runSim", options(*run)] for run in RUNS])
    return {(s["name"], kind): answer for (s, kind), answer in zip(RUNS, answers)}


@pytest.mark.parametrize("satellite, kind", RUNS, ids=lambda x: x if isinstance(x, str) else x["name"])
def test_runs_agree(satellite, kind, page_runs):
    page, python = page_runs[satellite["name"], kind], python_run(options(satellite, kind))
    assert page["h"][-1] == pytest.approx(python["h"], abs=HEIGHT_KM)
    assert page["t"][-1] == pytest.approx(python["t"], abs=DAY)         # some come down before the end
    assert [m["missKm"] for m in page["misses"]] == pytest.approx(python["misses"], abs=MISS_KM)
    assert len(page["lifts"]) == python["lifts"]
    assert sum(lift[3] for lift in page["lifts"]) == pytest.approx(python["push"], abs=1e-6)
    assert page["fuel"][-1] == pytest.approx(python["fuel"], rel=1e-6)


def test_some_runs_use_up_their_fuel(page_runs):
    # Otherwise the runs above would not compare what happens after that.
    assert any(run["fuelOut"] is not None for run in page_runs.values())


def test_burns_agree():
    cases = [(470, 476.7, None), (470, 476.7, 25), (476.7, 470, None), (300, 35786, None), (300, 35786, 5000)]
    for case, page in zip(cases, ask_page([["burns", case] for case in cases])):
        dv, minutes = orbit.burns(*case)
        assert page["dv"] == pytest.approx(dv, abs=1e-6)
        assert page["minutes"] == pytest.approx(minutes, abs=1e-6)
