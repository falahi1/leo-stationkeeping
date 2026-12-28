"""
Custom Numerical Propagator
---------------------------
Integrates the equations of motion in ECI using scipy RK45.

Forces modelled:
  1. Two-body gravity          — dominant force
  2. J2 oblateness perturbation — Earth's equatorial bulge; drives RAAN precession
  3. Atmospheric drag           — piecewise exponential atmosphere (Vallado
                                  table); main LEO decay driver

Usage
-----
  from propagator import propagate, decay_rate, comparison_figure

  t, h = propagate(line1, line2, days=7, Cd=2.2, Am=0.010)
  rate = decay_rate(line1, line2, Cd=2.2, Am=0.010)  # km/day
  fig  = comparison_figure(name, line1, line2, Cd=2.2, Am=0.010)

Notes on Cd and A/m
--------------------
Cd (drag coefficient) ≈ 2.2 for most satellites in free-molecular flow.
Am (area-to-mass ratio, m²/kg) depends on satellite geometry:
  - Large microsat  (40 kg, ~0.4 m² mean area)  → Am ≈ 0.010
  - Small CubeSat   ( 5 kg, ~0.03 m² mean area) → Am ≈ 0.006
  - ISS             (420 t, ~2500 m² area)        → Am ≈ 0.006

Unlike SGP4, this propagator does NOT use the TLE B* term.  Instead Cd and Am
are set explicitly.  Tuning Am until the decay rate matches SGP4 gives the
satellite's effective ballistic coefficient at current solar conditions.
"""

import math
from datetime import datetime, timedelta

import numpy as np
import matplotlib.pyplot as plt
from scipy.integrate import solve_ivp
from sgp4.api import Satrec, jday


# ---------------------------------------------------------------------------
# Physical constants  (SI throughout)
# ---------------------------------------------------------------------------
MU      = 3.986004418e14    # m³/s²  gravitational parameter
RE_EQ   = 6.378137e6        # m      Earth equatorial radius  (for J2)
RE_MEAN = 6.371e6           # m      Earth mean radius        (for altitude)
J2      = 1.08262668e-3     # J2 oblateness coefficient
OMEGA_E = 7.2921150e-5      # rad/s  Earth sidereal rotation rate


# ---------------------------------------------------------------------------
# Atmosphere model  — piecewise exponential, taken as mean solar activity
# Source: Vallado, Fundamentals of Astrodynamics and Applications, 4th ed.
# Columns: base altitude (km), density at base (kg/m³), scale height (km)
# ---------------------------------------------------------------------------
_ATM = np.array([
    [200, 2.789e-10, 37.105],
    [250, 7.248e-11, 45.546],
    [300, 2.418e-11, 53.628],
    [350, 9.518e-12, 53.298],
    [400, 3.725e-12, 58.515],
    [450, 1.585e-12, 60.828],
    [500, 6.967e-13, 63.822],
    [600, 1.454e-13, 71.835],
    [700, 3.614e-14, 88.667],
], dtype=float)


def _f107_scale(alt_km: float, f107: float, f107_ref: float = 150.0) -> float:
    """
    Scale table density for actual F10.7 vs reference (150 SFU, mean solar).
    Uses empirical exponential sensitivity:  scale = exp(β × ΔF10.7)
    β increases with altitude (more sensitive at higher altitudes).
    The β values are this project's own approximation, not from a published model.
    """
    if f107 == f107_ref:
        return 1.0
    if alt_km < 200:
        beta = 0.004
    elif alt_km < 300:
        beta = 0.006
    elif alt_km < 400:
        beta = 0.010
    elif alt_km < 500:
        beta = 0.013
    elif alt_km < 600:
        beta = 0.017
    else:
        beta = 0.020
    return math.exp(beta * (f107 - f107_ref))


def atm_density(alt_m: float, f107: float = 150.0) -> float:
    """
    Atmospheric density (kg/m³) at altitude alt_m (metres).
    Piecewise exponential (Vallado table) scaled to actual F10.7 solar flux.
    f107=150 → nominal table density (mean solar activity).
    """
    alt_km = alt_m / 1e3
    idx = int(np.searchsorted(_ATM[:, 0], alt_km, side="right")) - 1
    idx = max(0, min(idx, len(_ATM) - 1))
    h0, rho0, H = _ATM[idx]
    rho = rho0 * math.exp(-(alt_km - h0) / H)
    return rho * _f107_scale(alt_km, f107)


def bstar_to_CdAm(bstar: float) -> float:
    """
    Cd*A/m (m²/kg) implied by a TLE B* term (1/Earth radii).
    B* = (1/2)(Cd*A/m) * rho0, so Cd*A/m = 2 B* / rho0.
    """
    rho0_per_km = 2.461e-5    # kg/m² per km  (SGP4 reference density)
    Re_km       = 6378.135    # km  (WGS72 radius used by SGP4)
    return 2.0 * abs(bstar) / (rho0_per_km * Re_km)


# ---------------------------------------------------------------------------
# Equations of motion
# ---------------------------------------------------------------------------
def _eom(t: float, state: list, Cd_Am: float, f107: float) -> list:
    """
    Equations of motion in ECI frame.  SI units (m, m/s, s).

    State vector: [x, y, z, vx, vy, vz]
    Cd_Am:  Cd * A/m  (m²/kg) — combined drag parameter
    f107:   F10.7 solar flux index (SFU) — scales atmospheric density

    Returns: [vx, vy, vz, ax, ay, az]
    """
    x, y, z, vx, vy, vz = state

    r2 = x*x + y*y + z*z
    r  = math.sqrt(r2)
    r3 = r2 * r
    r5 = r2 * r3

    # ── Two-body ──────────────────────────────────────────────────────────
    c   = -MU / r3
    ax  = c * x
    ay  = c * y
    az  = c * z

    # ── J2 perturbation ───────────────────────────────────────────────────
    # a_J2 from the gradient of the J2 gravitational potential (Vallado eq 8-20)
    fac  = 1.5 * J2 * MU * RE_EQ**2 / r5
    zr2  = (z / r) ** 2
    ax  += fac * x * (5.0 * zr2 - 1.0)
    ay  += fac * y * (5.0 * zr2 - 1.0)
    az  += fac * z * (5.0 * zr2 - 3.0)

    # ── Atmospheric drag ──────────────────────────────────────────────────
    # Velocity relative to the rotating atmosphere  (omega x r subtracted)
    vrx = vx + OMEGA_E * y
    vry = vy - OMEGA_E * x
    vrz = vz
    vr  = math.sqrt(vrx*vrx + vry*vry + vrz*vrz)

    rho      = atm_density(r - RE_MEAN, f107)
    drag_fac = -0.5 * rho * Cd_Am * vr    # multiply by v_rel vector below
    ax      += drag_fac * vrx
    ay      += drag_fac * vry
    az      += drag_fac * vrz

    return [vx, vy, vz, ax, ay, az]


# ---------------------------------------------------------------------------
# Propagation
# ---------------------------------------------------------------------------
def propagate(
    line1:  str,
    line2:  str,
    days:   float = 7.0,
    step_s: int   = 60,
    Cd:     float = 2.2,
    Am:     float = 0.010,
    f107:   float = 150.0,
) -> tuple:
    """
    Integrate equations of motion from TLE epoch.

    SGP4 is used only to get the initial position and velocity at epoch.
    All subsequent integration uses the custom RK45 propagator.

    Parameters
    ----------
    Am : float
        Drag area-to-mass ratio (m²/kg).  Tune this to match the satellite's
        measured decay rate: larger Am → faster decay.

    Returns
    -------
    times_days : np.ndarray   time from epoch (days)
    alts_km    : np.ndarray   altitude above mean Earth radius (km)
    """
    sat      = Satrec.twoline2rv(line1, line2)
    jd_epoch = sat.jdsatepoch + sat.jdsatepochF
    epoch    = (datetime(2000, 1, 1, 12, 0, 0)
                + timedelta(days=jd_epoch - 2451545.0))

    # Initial state from SGP4 at epoch  (km → m,  km/s → m/s)
    jd, fr = jday(epoch.year, epoch.month, epoch.day,
                  epoch.hour, epoch.minute, epoch.second)
    err, r_km, v_kms = sat.sgp4(jd, fr)
    if err != 0:
        raise ValueError(f"SGP4 error at epoch: {err}")

    state0 = [
        r_km[0] * 1e3, r_km[1] * 1e3, r_km[2] * 1e3,
        v_kms[0] * 1e3, v_kms[1] * 1e3, v_kms[2] * 1e3,
    ]

    t_end  = days * 86400.0
    t_eval = np.arange(0.0, t_end + step_s, step_s)

    sol = solve_ivp(
        _eom,
        (0.0, t_end),
        state0,
        method       = "RK45",
        t_eval       = t_eval,
        args         = (Cd * Am, f107),
        rtol         = 1e-6,
        atol         = 1e-7,
        max_step     = float(step_s),
        dense_output = False,
    )

    radii_m    = np.sqrt(sol.y[0]**2 + sol.y[1]**2 + sol.y[2]**2)
    alts_km    = (radii_m - RE_MEAN) / 1e3
    times_days = sol.t / 86400.0

    return times_days, alts_km


# ---------------------------------------------------------------------------
# Decay rate  (same interface as phase2_stationkeeping.measure_decay_rate)
# ---------------------------------------------------------------------------
def _orbit_average(times: np.ndarray, alts: np.ndarray,
                   period_min: float, step_s: int = 60) -> tuple:
    chunk = max(1, int(round(period_min * 60.0 / step_s)))
    n_orb = len(alts) // chunk
    ot = np.array([np.mean(times[k*chunk:(k+1)*chunk]) for k in range(n_orb)])
    oa = np.array([np.mean(alts [k*chunk:(k+1)*chunk]) for k in range(n_orb)])
    return ot, oa


def decay_rate(
    line1:  str,
    line2:  str,
    days:   float = 7.0,
    step_s: int   = 60,
    Cd:     float = 2.2,
    Am:     float = 0.010,
    f107:   float = 150.0,
) -> float:
    """
    Measure decay rate (km/day, positive) from the numerical propagator.
    Linear fit to orbit-averaged altitudes — same method as the SGP4 approach
    in phase2_stationkeeping, but using the custom integrator.
    """
    sat        = Satrec.twoline2rv(line1, line2)
    period_min = 2 * math.pi / sat.no_kozai  # no_kozai in rad/min

    t, h   = propagate(line1, line2, days=days, step_s=step_s, Cd=Cd, Am=Am, f107=f107)
    ot, oa = _orbit_average(t, h, period_min, step_s)
    slope  = np.polyfit(ot, oa, 1)[0]         # km/day  (negative = decaying)
    return max(-slope, 0.005)


# ---------------------------------------------------------------------------
# Comparison figure
# ---------------------------------------------------------------------------
def comparison_figure(
    name:   str,
    line1:  str,
    line2:  str,
    days:   float = 7.0,
    Cd:     float = 2.2,
    Am:     float = 0.010,
    f107:   float = 150.0,
) -> plt.Figure:
    """
    Two-panel comparison:
      Left  — first 6 orbits raw altitude  (SGP4 vs RK45 overlay)
      Right — 7-day orbit-averaged decay   (both rates annotated)
    """
    step_s = 60

    # ── SGP4 propagation ─────────────────────────────────────────────────
    sat      = Satrec.twoline2rv(line1, line2)
    jd_epoch = sat.jdsatepoch + sat.jdsatepochF
    epoch    = datetime(2000, 1, 1, 12, 0, 0) + timedelta(days=jd_epoch - 2451545.0)
    period_min = 2 * math.pi / sat.no_kozai

    n_sgp4 = int(days * 86400 / step_s)
    t_sgp4 = np.empty(n_sgp4)
    h_sgp4 = np.empty(n_sgp4)
    for i in range(n_sgp4):
        dt = epoch + timedelta(seconds=i * step_s)
        jd, fr = jday(dt.year, dt.month, dt.day,
                      dt.hour, dt.minute, dt.second)
        err, r, _ = sat.sgp4(jd, fr)
        t_sgp4[i] = i * step_s / 86400.0
        h_sgp4[i] = (np.nan if err != 0
                     else math.sqrt(r[0]**2 + r[1]**2 + r[2]**2) - 6371.0)

    # ── Custom propagator ─────────────────────────────────────────────────
    t_num, h_num = propagate(line1, line2, days=days,
                             step_s=step_s, Cd=Cd, Am=Am, f107=f107)

    # ── Orbit-averaged decay ──────────────────────────────────────────────
    ot_s, oa_s = _orbit_average(t_sgp4, h_sgp4, period_min, step_s)
    ot_n, oa_n = _orbit_average(t_num,  h_num,  period_min, step_s)

    rate_sgp4 = max(-float(np.polyfit(ot_s, oa_s, 1)[0]), 0.005)
    rate_num  = max(-float(np.polyfit(ot_n, oa_n, 1)[0]), 0.005)

    # ── Figure ────────────────────────────────────────────────────────────
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5))
    fig.patch.set_facecolor("white")
    solar_label = ("solar min" if f107 < 100 else "solar max" if f107 > 200 else "mean solar")
    fig.suptitle(
        f"Propagator Comparison — {name}\n"
        f"SGP4 (B*-calibrated)  vs  Custom RK45  (two-body + J2 + drag,  "
        f"Cd = {Cd},  A/m = {Am} m²/kg,  F10.7 = {f107:.0f} SFU [{solar_label}])",
        fontsize=10, fontweight="bold",
    )

    # Left: raw altitude — first 6 orbits
    zoom_h = 6 * period_min / 60.0
    m_s = t_sgp4 * 24 <= zoom_h
    m_n = t_num  * 24 <= zoom_h
    ax1.plot(t_sgp4[m_s] * 24, h_sgp4[m_s],
             color="#2176ae", lw=1.2, alpha=0.9, label="SGP4")
    ax1.plot(t_num[m_n]  * 24, h_num[m_n],
             color="#ef233c", lw=1.2, alpha=0.85,
             linestyle="--", label="Custom RK45")
    ax1.set_xlabel("Time from epoch (hours)", fontsize=10)
    ax1.set_ylabel("Altitude (km)", fontsize=10)
    ax1.set_title("First 6 orbits — raw altitude", fontsize=10)
    ax1.legend(fontsize=9, framealpha=0.85, loc="lower right")
    ax1.grid(True, linestyle="--", alpha=0.35)

    # Right: orbit-averaged decay
    ax2.plot(ot_s, oa_s, color="#2176ae", lw=1.5,
             label=f"SGP4          {rate_sgp4:.3f} km/day")
    ax2.plot(ot_n, oa_n, color="#ef233c", lw=1.5, linestyle="--",
             label=f"Custom RK45   {rate_num:.3f} km/day")

    # Trend lines
    c_s = np.polyfit(ot_s, oa_s, 1)
    c_n = np.polyfit(ot_n, oa_n, 1)
    ax2.plot(ot_s, np.poly1d(c_s)(ot_s), color="#2176ae",
             lw=1.6, linestyle=":", alpha=0.6)
    ax2.plot(ot_n, np.poly1d(c_n)(ot_n), color="#ef233c",
             lw=1.6, linestyle=":", alpha=0.6)

    ax2.set_xlabel("Time from epoch (days)", fontsize=10)
    ax2.set_ylabel("Mean altitude per orbit (km)", fontsize=10)
    ax2.set_title(
        f"7-day orbit-averaged decay\n"
        f"Difference: {abs(rate_sgp4 - rate_num):.4f} km/day  "
        f"({abs(rate_sgp4 - rate_num) / rate_sgp4 * 100:.1f} %)",
        fontsize=10,
    )
    ax2.legend(fontsize=9, framealpha=0.85, loc="upper right")
    ax2.grid(True, linestyle="--", alpha=0.35)

    # Derive Cd·A/m implied by the TLE's B* term for comparison
    sat_check   = Satrec.twoline2rv(line1, line2)
    CdAm_bstar  = bstar_to_CdAm(sat_check.bstar)   # m²/kg  (approximate)

    match_pct = max(0.0, 100.0 - abs(rate_sgp4 - rate_num) / rate_sgp4 * 100)
    ax2.text(
        0.01, 0.04,
        f"SGP4 B* = {sat_check.bstar:.3e} (1/Re)\n"
        f"  → implied Cd·A/m ≈ {CdAm_bstar:.4f} m²/kg\n"
        f"RK45 assumed Cd·A/m = {Cd * Am:.4f} m²/kg\n"
        f"Decay-rate agreement: {match_pct:.0f}%\n"
        f"F10.7 = {f107:.0f} SFU  [{solar_label}  ·  ref 150 SFU]\n"
        f"Initial state: SGP4 at TLE epoch  ·  Frame: TEME\n"
        f"Atmosphere: Vallado exponential × F10.7 scaling (empirical β per altitude band)\n"
        f"Integrator: RK45  rtol=1e-6  atol=1e-7  max_step=60 s",
        transform=ax2.transAxes,
        fontsize=7.5, verticalalignment="bottom",
        bbox=dict(boxstyle="round,pad=0.45", facecolor="white",
                  edgecolor="#cccccc", alpha=0.93),
        family="monospace",
    )

    plt.tight_layout(rect=[0, 0, 1, 0.88])
    return fig
