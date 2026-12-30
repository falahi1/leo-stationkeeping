"""How a satellite sinks, the drag that fits its tracking, and when it comes down.

Circular orbit of semi-major axis a, slowed only by air drag:

    da/dt = -B rho sqrt(mu a)       m2/kg * kg/m3 * sqrt(m3/s2 * m) = m/s

B = Cd A / m is the drag per kg (m2/kg) and rho the air density, which depends on height
and Sun activity.  Assumes B stays constant and no engine use.

The density is NRLMSISE-00's where a function is given density, an air.Air for the satellite's
inclination.  Without it, it is the older model in propagator.py, kept to compare with: Vallado's
table scaled with F10.7.
Times are in days since 1 January 2026 UTC, heights are a - 6378.137 km.
"""

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import brentq

from orbitkeeper.orbit import MU_M3_S2, R_EARTH_M
from propagator import RE_MEAN, atm_density

STOP_KM = 160           # from the sketch: by this model, under two days are left from here
RTOL, ATOL_M = 1e-8, 0.01   # about 0.08 m of a.  1e-6 is 7 m, too coarse for a drop of 300 m
MAX_STEP_DAYS = 10          # only a cap: the tolerances set the accuracy.  Halving it moves
                            # NUSAT-26's dates by under 0.1 day
STORM_STEP_DAYS = 0.5       # the same with NRLMSISE-00, whose density can double for a day in a solar
                            # storm.  Longer steps can miss one altogether

# The drag fit.  Our choices, from the sketch unless noted.
WINDOW_DAYS = 60        # tracking used
MIN_WINDOW_DAYS = 30
MIN_POINTS = 15
LIFT_DAYS = 1           # left out after a lift
GAP_DAYS = 10           # not in the sketch: a lift can hide in a gap this long
MIN_DROP_KM = 0.3       # a smaller drop could be scatter, or hide lifts too small to find
B_RANGE = 1e-4, 0.15    # assumed limits, m2/kg.  The 253 histories gave 0.007 to 0.083

# The date range: drag multiplier and Sun for each date.
# FAR covers scripts/backtest.py, rounded outwards: 90 to 365 days ahead, the real time was 0.42 to 2.29
# times the predicted one.
FAR = {"early": (2.5, "high"), "mid": (1, "mid"), "late": (1 / 2.3, "low")}
NEAR = {"early": (1 / 0.7, "high"), "mid": (1, "mid"), "late": (1 / 1.5, "low")}
NEAR_DAYS = 45          # NEAR applies below this.  A month ahead it was 0.90 to 1.36 times, from too few
                        # launches to change our 0.7 to 1.5


def sink(h_km, t0, days, B, f107, rho=None) -> tuple[np.ndarray, np.ndarray]:
    """Times and heights from h_km at t0, for this many days or until 160 km.

    rho(t, h_km) gives the density in kg/m3.  Without it, the older model is used with f107,
    a function of time.  Between the times returned, up to 10 days apart, the path is curved.
    """
    if h_km <= STOP_KM:
        return np.array([t0]), np.array([h_km])

    def rate_m_day(t, a_m):
        if rho:
            kg_m3 = rho(t, (a_m[0] - R_EARTH_M) / 1000)
        else:                           # the older table counts height from the mean radius
            kg_m3 = atm_density(a_m[0] - RE_MEAN, float(f107(t)))
        return [-B * kg_m3 * np.sqrt(MU_M3_S2 * a_m[0]) * 86400]

    def stop(t, a_m):
        return a_m[0] - R_EARTH_M - STOP_KM * 1000
    stop.terminal = True

    path = solve_ivp(rate_m_day, (t0, t0 + days), [h_km * 1000 + R_EARTH_M], method="LSODA",
                     events=stop, rtol=RTOL, atol=ATOL_M, max_step=STORM_STEP_DAYS if rho else MAX_STEP_DAYS)
    if path.status < 0:
        raise RuntimeError(path.message)
    return path.t, (path.y[0] - R_EARTH_M) / 1000


def fit_drag(t, h, last_lift, sun, density=None) -> float | str:
    """Drag per kg (m2/kg) from the last 60 days of tracking, or the reason there is none.

    last_lift is the day of the last lift, or None.  The reasons:
    "short"   under 30 days of tracking since the last lift, long gap or launch
    "steady"  it has hardly sunk, or far less than air drag would bring it down
    "odd"     it has sunk faster than air drag can explain
    """
    if not t.size:
        return "short"
    start = max(t[0], t[-1] - WINDOW_DAYS, *t[1:][np.diff(t) >= GAP_DAYS])
    if last_lift is not None:
        start = max(start, last_lift + LIFT_DAYS)
    t, h = t[t >= start], h[t >= start]
    if t.size < MIN_POINTS or t[-1] - start < MIN_WINDOW_DAYS:
        return "short"

    # Medians at each end, so a bad orbit fit doesn't matter.
    n = max(3, t.size // 12)
    t1, h1, t2, h2 = (np.median(x) for x in (t[:n], h[:n], t[-n:], h[-n:]))
    if h1 - h2 < MIN_DROP_KM:
        return "steady"

    def too_high_km(log_B):
        return sink(h1, t1, t2 - t1, np.exp(log_B), sun.observed, rho)[1][-1] - h2
    rho = density and density.observed
    least, most = np.log(B_RANGE)
    if too_high_km(least) <= 0:
        return "steady"
    if too_high_km(most) >= 0:
        return "odd"
    return float(np.exp(brentq(too_high_km, least, most, xtol=1e-4)))


def forecast(h_km, t0, B, sun, density=None) -> dict:
    """Days from t0 until it comes down: "early", "mid" (the best guess) and "late".

    None means still up when the Sun table ends (sun.end, some 15 years ahead).  The
    forecast stops there: holding the last value flat would be invented data.
    """
    limit = sun.end - t0

    def days_left(drag, case):
        rho = density and (lambda t, h_km: density.forecast(t, h_km, case))
        t, _ = sink(h_km, t0, limit, B * drag, lambda t: sun.forecast(t, case), rho)
        days = float(t[-1] - t0)
        return days if days < limit else None

    mid = days_left(*FAR["mid"])
    dates = NEAR if mid is not None and mid < NEAR_DAYS else FAR
    return {"early": days_left(*dates["early"]), "mid": mid, "late": days_left(*dates["late"])}
