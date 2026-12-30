# OrbitKeeper

A model of how satellites lose height and what it takes to keep them up, checked against real tracking.

**Open the page: https://falahi1.github.io/leo-stationkeeping/**

![The page with NUSAT-26 picked: a globe with its path, and a chart of its height falling from 460 to 418 km in a year](docs/orbitkeeper.jpg)

*The page on 28 December 2026, with the imaging satellite NUSAT-26 picked.*

Built by [Fazley Alahi](https://github.com/falahi1) as an engineering portfolio project.

---

## What it does

Low satellites fly through very thin air. It slows them, so they sink, and the lower they get the faster they sink. To stay up, they have to be lifted.

- **Globe:** 836 satellites on 27 December 2026, placed from their published orbits. 253 of them were in low orbit, and those have a height history.
- **How long will it last?** A range of dates for a low satellite to come down if nothing lifts it.
- **Run it yourself:** replay a satellite's past beside its tracking, or fly it from today until the fuel is gone.

Not every low satellite gets a forecast. On that day, 231 of the 253 had one. For the rest, the page says why not.

Every number on the page has one of four labels, used here too:

| Label | Meaning |
|---|---|
| **Real** | From tracking |
| **Calculated** | Worked out from real numbers with standard equations |
| **Assumed** | Chosen by me, because the real value isn't known |
| **Simulated** | What the model gives |

---

## How many lifts a year?

**About 4 a year would have held NUSAT-26 up in 2026.** Each lift is 10 km. Together they need a push (delta-V) of about 23 m/s a year.

| | Value | Label |
|---|---|---|
| Fall, 1 January to 24 December 2026 | 40.8 km, from 459.5 to 418.7 km | Real |
| Average rate | 0.114 km a day, or 41.7 km a year | Calculated |
| Size of each lift | 10 km | Assumed |
| Lifts a year | 41.7 / 10 = 4.2 | Calculated |
| Push a year | 4.2 × 5.6 m/s = 23 m/s | Calculated |

- **Why 10 km?** It is a round number, chosen by me (Assumed). The satellite's real lifts, ten between July 2024 and June 2025, were 3 to 12 km, with a median of 6.7 km (Real). At that size it would need about 6 a year (Calculated), for the same push a year.
- **The height matters.** I also ran the page's model through 2026 with the Sun's measured activity, starting at the top of a 10 km band (Simulated). It makes 4 lifts between 432 and 442 km, 5 between 415 and 425 km, and 3 between 450 and 460 km.
- **No such lifts happened.** Tracking shows none in 2026.

Further down, the older results give about 10 burns a year. They use a faster rate and smaller lifts: see [why the two differ](#why-10-burns-a-year-here-and-4-at-the-top).

---

## How it was checked

In December 2026 I replaced the weakest part of the model, its air density. It now uses NRLMSISE-00, a published model of the atmosphere, and the **one-year result went from 27 to 96 of 117 satellites within 25%**.

The table compares the model (Simulated) with tracking (Real), on the data of 28 December 2026 (commit `8807eba` of the `data` branch). Each test takes only the tracking known at the start, then runs forward to today with the Sun's real activity.

| Start | Satellites | Older density | **NRLMSISE-00 (in use)** | NRLMSISE-00, trailing mean |
|---|---|---|---|---|
| 90 days ago | 202 | 183, typically 12% too little | **174, 5% too far** | 184, 9% too little |
| 180 days ago | 191 | 161, 2% too far | **153, 12% too little** | 164, 4% too far |
| A year ago | 117 | 27, 33% too far | **96, 7% too little** | 97, 1% too little |

Each cell has the number whose drop came within 25% of the tracking, and how far the typical (median) one fell. By launch, with each launch judged by its middle satellite, the results within 25% are:

| Start | Launches | Older density | **NRLMSISE-00 (in use)** | NRLMSISE-00, trailing mean |
|---|---|---|---|---|
| 90 days ago | 23 | 23 | **23** | 23 |
| 180 days ago | 22 | 22 | **21** | 22 |
| A year ago | 18 | 5 | **17** | 18 |

**What got worse.** At 90 and 180 days the older density did slightly better: 183 against 174, and 161 against 153. A forecast a month ahead and some replays are worse too, as shown further down.

**Which 81-day mean?** NRLMSISE-00 takes the Sun's radio output (F10.7) of the day before, and its mean over 81 days. I use the mean centred on the day, because the model was fitted with that one. The trailing mean scored a little better, but I only saw that afterwards, and picking it for that reason would be tuning on the test. So I fixed a rule for choosing, and only then downloaded new data to test both on (`scripts/mean_check.py`). **The test could not tell them apart**, so by that rule the centred mean stays. Its error was 0.148 and the trailing mean's 0.146 (the typical size of ln(modelled drop / real drop)). The 90% range of the difference, -0.014 to +0.010, includes zero.

**On satellites never scored before.** The new data is the tracking of 156 Spire LEMUR-2 satellites from 34 launches, before 27 June 2024. I looked back from 34 dates between April 2016 and June 2024, so this covers quiet and active years of the Sun. Each cell has the number of drops within 25% of the tracking (Simulated against Real):

| Start | Drops | Older density | **NRLMSISE-00 (in use)** | NRLMSISE-00, trailing mean |
|---|---|---|---|---|
| 90 days before | 1,892 | 1,262 (67%) | **1,671 (88%)** | 1,707 (90%) |
| 180 days before | 1,740 | 1,096 (63%) | **1,452 (83%)** | 1,494 (86%) |
| A year before | 1,454 | 768 (53%) | **1,168 (80%)** | 1,199 (82%) |

By launch, a year before, it is 179 of 334 for the older density, 268 for the one in use and 276 with the trailing mean. Here the new density wins at 90 and 180 days too. It does worse when the Sun's activity is falling: over a year it gets 141 of 206 (68%), and typically sinks 16% too far. The same satellites come up on many dates and the year-long windows overlap, so these are far fewer independent tests than the counts suggest.

**Which part fixed it?** I changed one thing at a time and scored each version the same way (`scripts/ablation.py`):

| Version | 90 days, of 202 | 180 days, of 191 | A year, of 117 | A year, launches of 18 |
|---|---|---|---|---|
| Older density: Vallado's table, my own scaling with the Sun in steps | 183 | 161 | 27 | 5 |
| The same scaling without the steps | 181 | 162 | 30 | 5 |
| NRLMSISE-00 at a fixed, middling Sun, with my scaling | 163 | 154 | 90 | 14 |
| All NRLMSISE-00, but only the daily F10.7 is real | 160 | 142 | 13 | 2 |
| The 81-day mean is real too | 174 | 156 | 96 | 16 |
| Magnetic activity (Ap) is real too: the one in use | 174 | 153 | 96 | 17 |

I had blamed my own scaling with the Sun. That was mostly wrong: keeping it and changing only how the density varies with height and season gives 90 of 117. With NRLMSISE-00's own response to the Sun, the 81-day mean matters most, and Ap makes almost no difference to the count.

**Limits of the first test**, on the 202 satellites
- The 117 satellites came from only 18 launches. Satellites from one launch fly alike, so the launch counts say more than the satellite counts.
- They cover one stretch of the Sun's activity, from June 2024 on.
- They use the Sun's real activity, so they test the density and not the Sun forecast.
- They leave out satellites that have come down, and those lifted during the test.
- The density is an average over the whole orbit and all times of day. Most of these satellites always cross the equator at the same local time, and the drag fitted to each one takes up the difference.

The page repeats these tests each time its data is updated, so its numbers move on. It also tries each satellite's latest drag (up to 60 days) on the tracking before that: the drop came within 25% for 166 of 199, against 162 with the older density. Planet's Doves are harder to model, because they change their drag on purpose.

**Forecast dates.** I tried the method on 27 satellites, using only what was known at an earlier time: 14 have come down since and 13 were still up (`scripts/backtest.py`). The numbers are the real time divided by the predicted time.

| Ahead | Satellites | Older density | NRLMSISE-00 |
|---|---|---|---|
| 30 days | 14 | 0.84 to 1.19 | 0.90 to 1.36 |
| 90 days | 14 | 0.35 to 1.88 | 0.46 to 2.29 |
| 180 days | 14 | 0.55 to 1.85 | 0.52 to 1.50 |
| 365 days | 14 | 0.32 to 1.35 | 0.42 to 1.13 |
| 180 days, still up | 13 | 0.47 to 1.20 | 0.54 to 1.32 |

A month ahead it got worse, and a year ahead better. The page's date ranges come from this: 0.4 to 2.3 times the best guess, or 0.7 to 1.5 times in the last 45 days, with high and low forecasts of the Sun on top. The first range changed with the new density, because at least 90% of the results fell inside the range set by the other launches. The second didn't pass that test, so I left it. The 14 that came down are from only 4 launches.

**Assumed magnetic activity.** Nobody forecasts Ap years ahead, so I hold it at 11, its mean from 2021 to 2026 (Assumed). At 7, about the quietest of those years, the time left is typically 5% longer, and at 16, about the most active, 5% shorter. For NUSAT-26 that is 392 or 341 days instead of 363 (`scripts/ap_check.py`, Simulated).

**Replays of real lifts**, on the data of 27 December 2026
- NUSAT-26: typically 1.5 km out just before a lift, and 2.8 km at worst (older density: 1.3 and 4.2). The model restarts from the tracked height after each lift. In the 18 months since the last one it has run on its own, and says 412 km where tracking says 418 (older: 420).
- Of the 14 I can replay, NUSAT-37 ended furthest out, about 42 km too low (older: 21 km too high). The biggest miss before a lift was NUSAT-44's: 21 km too low after 269 days (older: NUSAT-39's, 30 km after 105 days).
- Without those restarts, NUSAT-26 was 25 km too low after a year (older: 13 km).

**What wasn't checked**
- Satellites without enough tracking, and everything in a higher orbit.
- The forecast dates and the replays, under any other kind of Sun than that from June 2024 on.

**What the model leaves out:** steering, dodging debris, future solar storms, and fuel used before a run starts. Fuel and engine are mostly assumed. For NUSAT-26 I assume a full 3 kg tank in June 2024 and a hydrazine engine with a specific impulse of 220 s.

---

## How it runs

There is no server. GitHub Actions does this every six hours, and on every change to `main`:

1. **Collect** the latest orbits from Space-Track, and add them to the stored histories on the `data` branch.
2. **Build** small data files with Python: heights, lifts, drag, forecasts and checks.
3. **Publish** the page to GitHub Pages, if that worked and all tests pass. Otherwise the last good page stays up.

A satellite leaves the page when it comes down. If Space-Track gives the date, I use that. Otherwise I go by its last orbit: if even my slowest forecast has it down by the time the other low satellites were last tracked, it is left out. So is any satellite with no new orbit for 14 days.

The globe and the simulator run in the visitor's browser, which never contacts Space-Track. The Python and JavaScript models are tested against each other.

### Run it on your computer

You need Git, Python 3.11 or later, and Node 24 for the page's own tests. These are Bash commands. In PowerShell, set `$env:PYTHONPATH = "src"` first and leave out `PYTHONPATH=src`.

```bash
git clone https://github.com/falahi1/leo-stationkeeping.git
cd leo-stationkeeping
pip install -r requirements.txt pytest

# Tests
python -m pytest tests
node --test "site/tests/*.test.mjs"

# Build the page's data from the collected tracking.  No login needed.
# It downloads Sun activity (CelesTrak, NOAA) and the James Webb and Moon positions (JPL).
git worktree add ../orbitkeeper-data origin/data
PYTHONPATH=src python -m orbitkeeper.build --data ../orbitkeeper-data --out site/data

# Open http://localhost:8000
python -m http.server 8000 --directory site
```

Collecting new orbits needs a free Space-Track account, with the login in `SPACETRACK_USER` and `SPACETRACK_PASS`:

```bash
PYTHONPATH=src python -m orbitkeeper.collect --data ../orbitkeeper-data
```

---

## By hand, and with AI

- **Worked out by hand:** the push a lift needs, and the drag force on a satellite.
- **Done with AI:** I used Claude Code to write the code and design the page.
- **What went wrong:** my first table of air density was wrong, so the drag was too. I replaced it with Vallado's published one and added tests. That one fell short over a year, so the page now uses NRLMSISE-00.

---

## Credits

- Orbit data: U.S. Space Command, via [Space-Track.org](https://www.space-track.org).
- Sun activity: [CelesTrak](https://celestrak.org) for past values and the long-range estimate, [NOAA SWPC](https://www.swpc.noaa.gov) for the forecast to about 2030. The saved 2026 history of NUSAT-26 and the tracking in `data/backtest/` are also from CelesTrak.
- Air density: NRLMSISE-00 (Picone et al., 2002, *Journal of Geophysical Research* 107, 1468), run with [pymsis](https://github.com/SWxTREC/pymsis). MSIS 2.1 scored about the same in a trial. I chose the older version because pymsis says the newer code may not be used commercially without asking the Naval Research Laboratory.
- James Webb and Moon positions: [NASA JPL Horizons](https://ssd.jpl.nasa.gov/horizons/).
- Satellite owners at launch, makers, models, sizes, masses and purposes: [GCAT](https://planet4589.org/space/gcat/) by Jonathan McDowell, CC BY 4.0. The Space Station's mass is from NASA.
- Earth images: NASA Earth Observatory.
- Orbit sums in the browser: [satellite.js](https://github.com/shashwatak/satellite-js), MIT.
- Typeface: Hanken Grotesk, SIL Open Font License 1.1.

None of them endorses this project.

---

## The earlier version

Before the page I built a Streamlit app: **[leo-stationkeeping.streamlit.app](https://leo-stationkeeping.streamlit.app)**. It may be asleep; if so, wake it with the button it shows. The rest of this README covers its method and results.

| Part | What it does |
|---|---|
| **Height** | Takes a live orbit (TLE) from Space-Track, runs it forward 7 days with SGP4 and plots the drop |
| **Ground track** | 24 hours on a world map, and a 3D globe with a time slider |
| **Stationkeeping** | Lets the satellite sink at a constant rate, raises it when it leaves a set band, and adds up the push and fuel |
| **Own propagator** | A numerical integrator (two-body, J2 and drag) compared with SGP4 |

It covers four families: Satellogic ÑuSat, Planet Labs Dove, Spire LEMUR and the ISS.

It differs from the page in three ways:
- **Rate:** the app holds one constant rate. The page's model changes the drag with the height and the Sun's daily activity, using NRLMSISE-00. The app's own propagator still uses Vallado's table.
- **Height:** unless a section says otherwise, it is distance from the Earth's centre minus 6371 km. The page subtracts 6378.137 km, so its heights are 7.1 km lower.
- **Words:** a "burn" below is one whole raise, which takes two firings of the engine. The page calls it a lift.

> **The app's stationkeeping is simulated.** NUSAT-26's tracking shows no orbit raise in 2026. The app answers what holding its altitude *would* cost.

---

### Measured decay — NUSAT-26, 2026

![Measured altitude, decay rate and F10.7 solar flux for NUSAT-26, September to December 2026](docs/decay_history.png)

*Altitude from every published TLE (top), decay rate from 7-day fits (middle) and F10.7 solar flux (bottom). Data: CelesTrak. Altitude in this figure is a − 6378.137 km, as on the page.*

| Quantity (Real, or Calculated from tracking) | Value |
|---|---|
| Altitude, 1 Jan → 24 Dec 2026 | 466.6 → 425.8 km (a − 6371 km) |
| Mean decay rate, 1 Jan → 24 Dec | 0.114 km/day |
| 7-day decay rate, Sep–Dec | 0.06–0.19 km/day |
| Weekly decay rate vs F10.7, Sep–Dec | r = 0.73 (n = 16 weeks) |
| Time to fall 5 km from 26 Sep | 42.6 days (35.0 predicted from the 0.143 km/day of one TLE) |
| Time to fall 10 km, all complete drops in 2026 | 73–102 days (median 91) |

A decay rate taken from one TLE is a snapshot: the real rate changed by a factor of three within four months. The app therefore reports the measured range of burn intervals beside its constant-rate value. That range is available for NUSAT-26 only, the one satellite with saved history.

---

### The app's results — NUSAT-26 (M Somerville), epoch 2026-09-26

These come from one saved TLE and the 0.143 km/day that SGP4 gives for it, so they are reproducible but specific to that date. The rate is the drop between the first and last orbit, divided by 7 days. A straight-line fit gives 0.145.

#### Orbit (Calculated)

| Quantity | Value |
|---|---|
| Altitude (mean) | 437 km, sun-synchronous (i = 97.22°) |
| Orbital period | 93.2 min  (15.46 rev/day) |
| **Orbital speed** | **7.652 km/s  (27 547 km/h)** |
| Perigee altitude, from the mean elements | 434 km |
| Apogee altitude, from the mean elements | 440 km |
| Eccentricity | 0.000 44  (near-circular) |
| Altitude decay rate (SGP4, over 7 days) | **0.143 km/day** |
| Annual altitude loss (if that rate held) | 52.2 km/yr |

#### Stationkeeping budget (Simulated)

Assumed: a burn raises the satellite 5 km, from the bottom of a ±5 km band to its middle. The rate stays at 0.143 km/day. The satellite weighs 40 kg and has a cold gas engine with Isp = 65 s. The page uses other numbers: 41.5 kg (GCAT) and an assumed hydrazine engine with Isp = 220 s. I don't know the real engine, and it matters: NUSAT-26's ten real lifts add up to 36.4 m/s, which takes 2.3 kg of fuel at 65 s but 0.69 kg at 220 s (Calculated, from 41.5 kg).

| Quantity | Value |
|---|---|
| ΔV per burn (5 km raise) | ~2.8 m/s |
| Burn frequency, at 0.143 km/day and 5 km a burn | ~10 burns/year |
| Propellant per burn | ~0.175 kg |
| **ΔV/year (steady-state)** | **~29 m/s/yr** |
| Propellant/year | ~1.75 kg/yr  (4.4% of wet mass) |
| Mission life (10% prop budget) | ~2–3 years |

#### Why 10 burns a year here, and 4 at the top?

Burns a year = the yearly drop / the size of each raise. Both are different:

| | Rate | Raise | Burns a year |
|---|---|---|---|
| Top of this README: average of tracking, 1 Jan to 24 Dec 2026 | 0.114 km/day | 10 km | 4.2 |
| The same tracking, timing each 10 km drop (73 to 102 days, median 91) | varies | 10 km | 3.6 to 5.0, median 4.0 |
| This section: SGP4 from one TLE, 26 Sep 2026 | 0.143 km/day | 5 km | 10.4 |

Half the raise doubles the number of burns. The faster rate adds another 25%. The push a year depends only on the rate: 23 m/s at 0.114 km/day, and 29 m/s at 0.143.

I use the first one as my answer, because it comes from a year of tracking and not from one day's orbit.

#### Propagator comparison

| Propagator | Decay rate | Force model |
|---|---|---|
| SGP4 (operational) | 0.145 km/day | Calibrated B* from tracking data |
| Custom RK45 | 0.198 km/day | Two-body + J2 + exponential-atmosphere drag (Cd = 2.2, A/m = 0.010 m²/kg, F10.7 = 150) |

Both rates are 7-day straight-line fits. The RK45 rate is 36% higher than SGP4's. SGP4's B* is fitted to actual observed tracking, while the RK45 uses an assumed area-to-mass ratio and a mean-solar-activity atmosphere. An A/m of about 0.007 m²/kg would match the SGP4 rate at the same Cd and F10.7.

Much of the gap is the F10.7 = 150 assumption. The observed 7-day mean around 26 September was 103, and with that value the RK45 gives 0.107 km/day, against 0.115 km/day measured from tracking. This is a check at one date, not a validation of the model.

---

### Run the app and its scripts

After the clone and install above:

```bash
# The app needs a secrets file to start; an empty one is enough.
# Add SPACETRACK_USER and SPACETRACK_PASS to it to use Space-Track.
python -c "open('.streamlit/secrets.toml', 'a').close()"
streamlit run src/app.py

# Or run single scripts
python src/phase1_altitude_plot.py    # SGP4 altitude decay plot
python src/phase1_groundtrack.py      # 24-hour ground track
python src/phase2_stationkeeping.py   # Stationkeeping simulation
python scripts/decay_history.py       # Measured decay vs solar activity
```

Figures are saved to `figures/` (versioned: `phase1_altitude_v1.png`, `v2.png`, …).
On first run, `skyfield` will download two small data files (~1 MB); these are cached locally.

---

## The app's method

### Phase 1 — SGP4 propagation
- **TLE source:** Space-Track.org GP catalogue (requires free account; credentials passed via `st.secrets`); `data/nusat26_tle.txt` contains a saved TLE for offline reproducibility
- **Propagator:** `sgp4` library (Vallado's implementation of SGP4/SDP4)
- **Coordinate frame:** ECI; altitude = |**r**| − 6371 km
- **Ground track:** `skyfield` converts ECI → geodetic lat/lon via WGS84; coastlines from Natural Earth 110 m GeoJSON

### Phase 2 — Stationkeeping simulation
- **Decay rate:** 30-day TLE history from Space-Track `gp_history` endpoint (semi-major axis extracted from mean motion of each historical TLE, linear trend fitted); falls back to 7-day SGP4 orbit-averaged fit if history unavailable
- Deadband control: impulsive Hohmann raise fires when altitude drops below the lower limit
- ΔV: exact two-impulse Hohmann formula from vis-viva equation
- Propellant: Tsiolkovsky rocket equation `dm = m(1 − exp(−ΔV / (Isp g₀)))`
- **Burn interval range:** for NUSAT-26, the time the satellite really took to fall through the same depth, from every start date in its saved 2026 history (min, median, max)
- **Burn duration:** `t_burn = Δm × Isp × g₀ / F` — finite burn time shown in maneuver log
- Steady-state ΔV/year: `ṙ × 365.25 × v_circ / (2a)` — independent of window size
- **Solar activity multiplier:** scales decay rate from 0.3× (solar min) to 3.0× (solar max)

The defaults are **Assumed**: they are the app's guesses, and I have no source to back them up. The page has its own numbers.

| Satellite family | Wet mass | Engine | Isp | Thrust |
|---|---|---|---|---|
| Satellogic ÑuSat | 40 kg | Cold gas (N₂) | 65 s | ~0.5 N |
| Planet Labs Dove | 5.8 kg | None in reality; the app pretends it has cold gas | 60 s | ~0.1 N |
| Spire LEMUR-2 | 4.5 kg | Cold gas | 55 s | ~0.1 N |
| ISS | 420 000 kg | UDMH/N₂O₄ (Progress/Zvezda) | 310 s | ~400 N |

Doves have no engine. They are [spaced out by changing their drag on purpose](https://arxiv.org/abs/1509.03270), so the app's burns for them only show what holding one up would take.

Target altitude defaults to the satellite's current altitude from the TLE. All parameters are adjustable via sliders.

### Custom numerical propagator (`src/propagator.py`)
- State vector: `[x, y, z, vx, vy, vz]` (ECI, SI units), seeded from SGP4 at TLE epoch
- Forces: two-body gravity · J2 oblateness (Vallado eq. 8-20) · atmospheric drag with rotating atmosphere
- Atmosphere: piecewise exponential from Vallado, *Fundamentals of Astrodynamics and Applications*, 4th ed. (9 layers, base altitudes 200–700 km), **scaled by live F10.7 solar flux** fetched from NOAA SWPC. The scaling is my own approximation, not Vallado's (Assumed): exp(β × (F10.7 − 150)), with β rising in steps from 0.006/SFU at 200–300 km to 0.020/SFU above 600 km
- Integration: `scipy.integrate.solve_ivp` RK45, `rtol=1e-6`, `atol=1e-7`
- A/m slider seeded from satellite geometry estimate (bus dimensions → mean projected area = SA/4); **B\*-implied Cd·A/m** shown alongside as a reference target

---

## Physics and derivations

The app connects through one chain:

**TLE → SGP4 → altitude decay rate → Hohmann ΔV → propellant budget**

Each step is derived below, using NUSAT-26 at 437 km as the worked example throughout.

---

### 1. Circular orbit velocity and period

For a circular orbit of radius r around Earth (μ = 398 600.4 km³/s²), the vis-viva equation reduces to:

```
v = √(μ / r)
```

At 437 km altitude, r = 6371 + 437 = 6808 km:

```
v = √(398 600.4 / 6808) = 7.652 km/s
```

The orbital period follows from the circumference:

```
T = 2π r / v = 2π × 6808 / 7.652 = 5592 s ≈ 93.2 min
```

This agrees with NUSAT-26's TLE mean motion of 15.46 rev/day, as it should: the 437 km comes from that number (section 2).

---

### 2. Reading a TLE — annotated NUSAT-26 example

A Two-Line Element set (TLE) is the standard format published by the US Space Force for every tracked object. Here is NUSAT-26's TLE with every field decoded:

```
NUSAT-26 (M SOMERVILLE)                         ← Line 0: satellite name
1 52184U 22033AD  26269.60424588  .00024559  00000+0  50917-3 0  9991
2 52184  97.2277 348.1020 0004438 222.9360 137.1544 15.45714027120359
```

**Line 1 — identity and timing:**

```
1 52184U 22033AD  26269.60424588  .00024559  00000+0  50917-3 0  9991
  ─────                                                              ↑
  52184 → NORAD catalog number (unique ID for every tracked object)  checksum

         22033AD → International Designator
           22    = launched in 2022
             033 = 33rd launch of that year
                AD = piece "AD" from that launch (ÑuSat rideshares carry many sats)

                   26269.60424588 → Epoch (when the TLE was measured)
                     26           = year 2026
                       269        = day 269 of 2026 = 26 September
                          .60424588 × 24 h = 14:30 UTC
                                    → Epoch: 2026-09-26 14:30 UTC

                                     .00024559 → ṅ/2: half the first time-derivative of mean
                                                   motion (rev/day²) — positive means orbit is
                                                   shrinking (drag is increasing mean motion)

                                                  50917-3 → B* drag term
                                                    = 0.50917 × 10⁻³ = 5.09 × 10⁻⁴ /Rₑ
```

**Line 2 — orbital elements:**

```
2 52184  97.2277 348.1020 0004438 222.9360 137.1544 15.45714027120359
         ───────                                                      ↑
         97.2277° → inclination i                           checksum (9)
                  (> 90° means retrograde — required for sun-synchronous)

                  348.1020° → RAAN Ω (Right Ascension of the Ascending Node)
                  (the "longitude" of where the orbit crosses the equator going north)

                             0004438 → eccentricity e = 0.0004438
                             (implied decimal: the TLE omits the "0.")
                             Near-zero → nearly circular

                                     222.9360° → argument of perigee ω
                                     (where in the orbit the closest point is)

                                              137.1544° → mean anomaly M
                                              (where in the orbit the satellite is at epoch)

                                                       15.45714027 → mean motion n
                                                       (rev/day — the most important number)
                                                                   120359 → revolution count
                                                                   since launch
```

**Deriving physical quantities from the TLE:**

*Orbital period* — directly from mean motion:
```
T = 1440 min/day ÷ 15.45714027 rev/day = 93.17 min  ✓ (matches 93.2 min measured)
```

*Semi-major axis* — from Kepler's third law (n in rad/s):
```
n = 15.45714027 × 2π / 86400 = 1.1248 × 10⁻³ rad/s

a = (μ / n²)^(1/3) = (398600.4 / (1.1248 × 10⁻³)²)^(1/3) = 6808 km

altitude = a − Rₑ = 6808 − 6371 = 437 km  ✓
```

*Perigee and apogee altitudes* — from eccentricity:
```
e = 0.0004438

perigee = a(1 − e) − Rₑ = 6808 × 0.9995562 − 6371 = 434.0 km
apogee  = a(1 + e) − Rₑ = 6808 × 1.0004438 − 6371 = 440.0 km
```

These come from the mean elements. The left panel of the app's altitude plot swings wider, from 431 to 443 km in the first orbit, because SGP4 adds back the effects of Earth's uneven shape within each orbit.

**The B* drag term:**

```
B* = ρ₀ × Cd × A / (2m)       [units: 1/Rₑ]
```

where ρ₀ = 2.461 × 10⁻⁵ kg/m² per km × 6378.135 km = 0.157 kg/m² per Rₑ is SGP4's reference density. B* encodes the satellite's aerodynamic properties in a single number that is calibrated against real tracking data. It implicitly captures Cd, the cross-sectional area A, the mass m, and the actual atmospheric density at epoch — all in one observed quantity.

The inverse relationship gives the implied Cd·A/m:
```
Cd · A/m ≈ B* × 2 / ρ₀ = 5.09 × 10⁻⁴ × 2 / 0.157 = 0.0065 m²/kg
```

> **Key fact:** TLE elements are *mean* elements — short-period oscillations are averaged out and the numbers are tuned specifically for SGP4. They cannot be substituted directly into vis-viva. Always propagate through SGP4.

---

### 3. Atmospheric drag and altitude decay

The drag acceleration on a satellite is:

```
a_drag = ½ × Cd × (A/m) × ρ(h) × v²
```

Atmospheric density ρ(h) falls off exponentially with altitude. At 437 km, ρ ≈ 2 × 10⁻¹² kg/m³ (Vallado exponential model). As drag removes energy, the semi-major axis shrinks at a rate proportional to ρ and B*.

Rather than solving this analytically (which requires knowing ρ precisely), **Phase 1 takes the decay rate from SGP4**:

1. Propagate 7 days at 60 s steps → 10 080 ECI position vectors
2. Convert each to altitude: h = |**r**| − 6371 km
3. Average h over each orbital period → one point per orbit
4. Fit a linear trend to the orbit-averaged altitude vs time

For NUSAT-26 this gives:

```
ḣ = −0.145 km/day  (the slope of the linear fit)
```

The worked examples below use 0.143, the drop between the first and last orbit divided by 7 days. The two differ by 1%.

This is SGP4's forecast from one TLE, not a measurement. Tracking showed 0.115 km/day around that date.

---

### 4. Hohmann transfer ΔV

A Hohmann transfer raises a circular orbit from radius r₁ to r₂ using two tangential (prograde) firings, which together are one burn in the sense used here. From vis-viva, the velocities on the transfer ellipse at perigee and apogee are:

```
v_t1 = √( 2μ r₂ / (r₁ (r₁ + r₂)) )     ← speed at r₁ on the ellipse
v_t2 = √( 2μ r₁ / (r₂ (r₁ + r₂)) )     ← speed at r₂ on the ellipse
```

The two firings are:

```
Δv₁ = v_t1 − √(μ/r₁)      ← firing at r₁: raise apogee to r₂
Δv₂ = √(μ/r₂) − v_t2      ← firing at r₂: circularise
ΔV  = Δv₁ + Δv₂
```

For a small raise Δh ≪ r this linearises to the useful planning approximation:

```
ΔV ≈ v × Δh / (2a)
```

**Worked example — NUSAT-26, stationkeeping raise from 432 → 437 km (Δh = 5 km):**

```
r₁ = 6803 km,  r₂ = 6808 km,  μ = 398 600.4 km³/s²

v_t1 = √(2 × 398 600.4 × 6808 / (6803 × 13 611)) = 7.6559 km/s
Δv₁  = 7.6559 − √(398 600.4 / 6803)
      = 7.65594 − 7.65453 = 0.00141 km/s = 1.41 m/s

v_t2 = √(2 × 398 600.4 × 6803 / (6808 × 13 611)) = 7.6503 km/s
Δv₂  = √(398 600.4 / 6808) − 7.6503
      = 7.65172 − 7.65032 = 0.00141 km/s = 1.41 m/s

ΔV ≈ 2.8 m/s  (split almost equally between the two firings)
```

This is the ΔV that Phase 2 computes exactly for every simulated burn.

---

### 5. Steady-state annual ΔV budget

If the satellite kept sinking at ḣ = 0.143 km/day, over one year it would lose:

```
Δh_annual = 0.143 × 365.25 = 52.2 km
```

Every km lost must be recovered. The cost per km from the linearised Hohmann formula is:

```
ΔV/km = v / (2a) = 7652 m/s / (2 × 6 808 000 m) × 1000 m/km = 0.562 m/s per km
```

Therefore:

```
ΔV/year = ḣ × 365.25 × v / (2a)
         = 0.143 × 365.25 × 0.562
         ≈ 29 m/s/yr
```

At a constant decay rate, this result is **independent of deadband width**: wider deadbands mean fewer, larger burns; narrower deadbands mean more, smaller burns; the total ΔV/year is identical either way, because the satellite always recovers the same total altitude loss.

With the 0.114 km/day averaged from 2026 tracking, the same sum gives 23 m/s/yr, the figure at the top of this README.

---

### 6. Propellant budget — Tsiolkovsky rocket equation

The rocket equation relates ΔV to the propellant mass consumed:

```
ΔV = Isp × g₀ × ln(m_wet / m_dry)
```

Rearranging for the propellant used in a single burn:

```
Δm = m_current × ( 1 − exp(−ΔV / (Isp × g₀)) )
```

**Worked example — NUSAT-26, 5 km raise, Isp = 65 s (cold gas N₂), m = 40 kg:**

```
Isp × g₀ = 65 × 9.807 = 637.5 m/s

Δm = 40 × (1 − exp(−2.8 / 637.5))
   = 40 × (1 − exp(−0.004392))
   = 40 × 0.004382
   ≈ 0.175 kg per burn
```

With ~10 burns/year (0.143 km/day, 5 km a burn):

```
propellant/year ≈ 10 × 0.175 = 1.75 kg/yr  ≈ 4.4% of wet mass
```

---

### 7. J2 perturbation and the sun-synchronous condition

Earth's equatorial bulge (J2 = 1.0826 × 10⁻³) causes the orbital plane to precess. The RAAN drift rate is:

```
dΩ/dt = −(3/2) × n × J2 × (Rₑ/a)² × cos(i) / (1 − e²)²
```

A **sun-synchronous orbit** requires the plane to drift eastward at exactly +0.9856°/day — matching Earth's annual orbit around the Sun. This keeps the local solar crossing time fixed, giving consistent lighting for optical imaging.

Setting dΩ/dt = +0.9856°/day and solving for inclination at a = 6808 km:

```
cos(i) = −0.1243   →   i ≈ 97.14°
```

NUSAT-26's TLE gives i = 97.22° — consistent with SSO design. The slightly retrograde orbit (i > 90°) makes the J2 precession eastward instead of westward, which is what SSO requires.

---

### 8. Custom propagator — equations of motion

`propagator.py` integrates the six-element translational state **r** = [x, y, z, ẋ, ẏ, ż] in ECI (SI units). The total acceleration has three terms:

**Two-body gravity:**
```
a_grav = −(μ / r³) × r⃗
```

**J2 oblateness** (Vallado eq. 8-20), where z is along the polar axis:
```
a_J2x = −(3/2) (μ J2 Rₑ²/ r⁵) x (1 − 5z²/r²)
a_J2y = −(3/2) (μ J2 Rₑ²/ r⁵) y (1 − 5z²/r²)
a_J2z = −(3/2) (μ J2 Rₑ²/ r⁵) z (3 − 5z²/r²)
```

**Atmospheric drag** with rotating atmosphere (ωₑ = 7.292 × 10⁻⁵ rad/s):
```
v_rel = v_sat − ωₑ × r⃗            ← velocity relative to atmosphere
a_drag = −½ Cd (A/m) ρ(r) |v_rel| v_rel
```

ρ(r) comes from the Vallado piecewise exponential model (9 altitude layers with bases between 200–700 km), scaled with F10.7 by my own approximation (see the app's method above).

The integrator is seeded from SGP4 at the TLE epoch. From that point it propagates independently — any divergence from SGP4 reflects genuine differences between the two force models (mainly: SGP4's calibrated B* vs the assumed Cd·A/m).

---

## Assumptions and limitations of the app

- SGP4 is optimised for short-arc propagation (days to weeks); accuracy degrades over months as B* is fixed at epoch
- Stationkeeping simulation uses a constant decay rate — valid for short windows (~weeks); the measured 7-day rate varied from 0.06 to 0.19 km/day in Sep–Dec 2026
- Custom propagator scales a fixed density table by a single F10.7 value held constant over the run; actual density varies by up to 10× with the solar cycle
- Only J2 gravitational harmonic modelled; J3–J6, lunar/solar third-body, and SRP are omitted
- Trajectory change at each burn is instantaneous (impulsive ΔV approximation); burn duration is estimated from thrust and shown in the maneuver log for reference
- Isp and wet mass are assumed; the operators' real values may differ

---

## Possible next steps

- Replace the exponential atmosphere with NRLMSISE-00 (operational standard; the current scaling is a single-parameter approximation)
- Annual ΔV budget heatmap: sweep altitude × deadband, visualise the design trade space
- J2 RAAN drift: propagate the orbital plane over 90 days, show SSO maintenance requirement
- Conjunction screening: minimum approach distance to catalogued debris over a 7-day window

---

## Repository layout

```
site/                     the page: plain HTML, CSS and JavaScript, no build step
  js/                     one file per part; sim.js is the simulator's model
  assets/, vendor/        font and Earth images; satellite.js
  tests/                  JavaScript tests (not published)
  data/                   built from the data branch (git-ignored)
src/orbitkeeper/          collects the orbits and builds site/data
  collect.py, seed.py     latest orbits from Space-Track; one-time history download
  lifts.py, decay.py      finding real lifts; the sinking model and forecasts
  sun.py, far.py          Sun activity; James Webb and the Moon
  build.py                writes the page's data files
src/                      the earlier version
  app.py                  Streamlit app
  phase1_*.py, phase2_*.py  height, ground track and stationkeeping
  propagator.py           numerical integrator; its density table is also used by the page
.github/workflows/        tests, one-time download, and collect-build-publish
tests/                    Python tests
scripts/                  decay_history.py: measured decay vs solar activity
data/                     saved TLE, NUSAT-26 history and F10.7 history, for the earlier version
docs/                     figures shown in this README
figures/                  output of the scripts (git-ignored)
```
