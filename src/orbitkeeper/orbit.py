"""Height, burns and fuel for circular orbits.  Two-body, impulsive burns."""

import math

MU_M3_S2 = 3.986004418e14    # Earth's gravitational parameter (WGS-84)
R_EARTH_M = 6378137.0        # Earth's equatorial radius (WGS-84)
G0_M_S2 = 9.80665            # standard gravity (CGPM 1901)


def height_km(mean_motion_rev_day: float) -> float:
    """Semi-major axis minus Earth's equatorial radius, from the published mean motion."""
    n_rad_s = mean_motion_rev_day * 2 * math.pi / 86400
    return ((MU_M3_S2 / n_rad_s**2) ** (1 / 3) - R_EARTH_M) / 1000


def burns(h1_km: float, h2_km: float, beyond_km: float | None = None) -> tuple[list[float], float]:
    """Burns (m/s) and transfer time (minutes) between circular orbits at h1_km and h2_km.

    beyond_km=None is a Hohmann transfer (two burns).  A number is a bi-elliptic
    transfer (three burns) that first climbs to h2_km + beyond_km.
    A positive burn speeds up, a negative burn slows down.
    """
    r1 = R_EARTH_M + h1_km * 1000
    r2 = R_EARTH_M + h2_km * 1000
    turns = [r1, r2] if beyond_km is None else [r1, r2 + beyond_km * 1000, r2]

    # Each leg is half an ellipse joining one turning radius to the next.
    axes = [(a + b) / 2 for a, b in zip(turns, turns[1:])]
    orbits = [r1, *axes, r2]     # semi-major axis before and after each burn
    dv_mps = [_speed(r, after) - _speed(r, before)
              for r, before, after in zip(turns, orbits, orbits[1:])]
    minutes = sum(math.pi * math.sqrt(a**3 / MU_M3_S2) for a in axes) / 60
    return dv_mps, minutes


def propellant_kg(dv_mps: float, mass_kg: float, isp_s: float) -> float:
    """Fuel used by a total delta-v of dv_mps (rocket equation); mass_kg is before the burn."""
    return mass_kg * (1 - math.exp(-dv_mps / (isp_s * G0_M_S2)))


def _speed(r_m: float, a_m: float) -> float:
    """Vis-viva: speed (m/s) at radius r_m on an orbit of semi-major axis a_m."""
    return math.sqrt(MU_M3_S2 * (2 / r_m - 1 / a_m))
