// The simulator: a circular orbit that sinks through the air, and burns that lift it.
// The model is the same as in src/orbitkeeper/decay.py and orbit.py:
//
//     da/dt = -B rho sqrt(mu a)       a = 6378.137 km + height
//
// B is the drag per kg, Cd A / m.  Days count from 1 January 2026 UTC, heights are in km.
//
// rho is NRLMSISE-00's, from air.json.  The older model, Vallado's table scaled with F10.7, is still
// here to compare with: it is used when sun has no air.
import { airAt } from './air.js';
import { EARTH_KM, MU_KM3_S2 } from './geometry.js';
import { heightAt } from './heights.js';

const G0_M_S2 = 9.80665;
const DOWN_KM = 160;            // under two days are left from here, so it counts as down
const STEP_DAYS = 0.25;
const STEP_KM = 5;              // the most it sinks in one step
const USUAL_INCLINATION = 97.5; // degrees: 244 of the 253 satellites with a history are at 97 to 99
const MAX_LIFTS = 100_000;      // so that no settings can hang the page
const POINT_KM = 0.25;          // a new point for the chart after this much sinking,
const POINT_DAYS = 7;           // or this long

/**
 * The burns between circular orbits at two heights: { dv, minutes }.
 * dv is in m/s, one number for each burn: positive speeds up, negative slows down.
 * beyondKm null is a Hohmann transfer (two burns).  A number is a bi-elliptic transfer
 * (three burns), which first climbs that far past the new height.
 */
export function burns(h1Km, h2Km, beyondKm = null) {
  const r1 = EARTH_KM + h1Km, r2 = EARTH_KM + h2Km;
  const turns = beyondKm === null ? [r1, r2] : [r1, r2 + beyondKm, r2];
  // Each leg is half an ellipse joining one turning radius to the next.
  const axes = turns.slice(1).map((r, i) => (turns[i] + r) / 2);
  const orbits = [r1, ...axes, r2];             // semi-major axis before and after each burn
  const dv = turns.map((r, i) => (speed(r, orbits[i + 1]) - speed(r, orbits[i])) * 1000);
  const minutes = axes.reduce((sum, a) => sum + Math.PI * Math.sqrt(a ** 3 / MU_KM3_S2), 0) / 60;
  return { dv, minutes };
}

/** Vis-viva: speed (km/s) at radius r on an orbit of semi-major axis a. */
const speed = (r, a) => Math.sqrt(MU_KM3_S2 * (2 / r - 1 / a));

/**
 * Runs a satellite from startDay to endDay.  sun is sun.json, with air.json as sun.air.  The Sun is as
 * measured up to the last measured day, then as in the middle forecast.  A run never goes past the end
 * of that forecast.
 *
 * Options
 *   startDay, endDay   days.  startDay can't be before the first measured day, nor endDay before startDay
 *   startKm            height at the start
 *   dragM2Kg           B, m²/kg
 *   inclinationDeg     of the orbit, 97.5 if left out.  The older model has no use for it
 *   massKg             mass at the start, with its fuel
 *   fuelKg             fuel at the start, less than massKg.  Infinity never runs out
 *   ispS               specific impulse, s
 *   beyondKm           null for Hohmann lifts, or how far past the new height bi-elliptic ones climb
 * and one of these, or neither for no lifts:
 *   lifts              real lifts, [day, from km, to km, ...], as in heights/<id>.json: in order, and none
 *                      before startDay.  The run is put back on the tracked heights at each one
 *   lowestKm, raiseKm  lift by raiseKm whenever it sinks to lowestKm
 *
 * Results
 *   t, h, fuel         points for a chart: day, km, kg.  A lift has two points on the same day.
 *                      The last point is the end of the run
 *   massKg             mass at the end
 *   lifts              the lifts made: [day, from km, to km, push in m/s, fuel used in kg]
 *   misses             with real lifts, one for each lift reached, also the one it had no fuel for:
 *                      { day, missKm, trackedDropKm, modelDropKm }.  missKm is the modelled height
 *                      just before the lift minus the tracked one.  The drops are since the last lift
 *   fuelOut            the day of the first lift it had too little fuel for, or null.  None follow it
 *   down               the day it sank to 160 km, or null
 *   outcome            "down", "up" (still up on endDay) or "sun-end" (still up when the Sun table
 *                      ends, before endDay)
 *
 * Throws a RangeError for a number that makes no sense, or after 100,000 lifts.
 * stepDays is for checking that the answer doesn't depend on the step.
 */
export function runSim(options, sun, stepDays = STEP_DAYS) {
  check(options, sun);
  const { startDay, endDay, startKm, dragM2Kg, inclinationDeg = USUAL_INCLINATION, ispS, beyondKm = null,
    lifts = null, lowestKm = 0, raiseKm } = options;
  const { points, density, floorBelow } = sun.air ? airAt(sun.air, inclinationDeg) : olderAir(sun);
  const end = Math.min(endDay, sun.forecast.end);
  const run = { t: [], h: [], fuel: [], massKg: options.massKg, lifts: [], misses: [], fuelOut: null, down: null };
  let t = startDay, h = startKm, fuel = options.fuelKg;
  let now = 0;                  // the air's point at or before t
  let next = 0, from = startKm; // the next real lift, and the height after the last one

  const addPoint = () => {
    run.t.push(t);
    run.h.push(h);
    run.fuel.push(fuel);
  };
  const addNewPoint = () => {
    if (run.t.at(-1) !== t || run.h.at(-1) !== h) addPoint();
  };

  function lift() {
    addNewPoint();
    const [h1, h2] = lifts ? lifts[next++].slice(1, 3) : [h, h + raiseKm];
    if (lifts) run.misses.push({ day: t, missKm: h - h1, trackedDropKm: from - h1, modelDropKm: from - h });
    const push = burns(h1, h2, beyondKm).dv.reduce((sum, dv) => sum + Math.abs(dv), 0);
    const used = run.massKg * (1 - Math.exp(-push / (ispS * G0_M_S2)));         // rocket equation
    if (used > fuel) {
      run.fuelOut = t;
      return;
    }
    if (run.lifts.length === MAX_LIFTS) throw new RangeError(`over ${MAX_LIFTS} lifts`);
    fuel -= used;
    run.massKg -= used;
    h = from = h2;
    run.lifts.push([t, h1, h2, push, used]);
    addPoint();
  }

  // One step.  The rate bends at every point of the air and at the edges of its layers, where the older
  // model's jumps, so a step stops at both.  It also needs a fourth-order method: F10.7 went from 223
  // to 401 and back within two days in July 2024, and there the midpoint rule with this step is up to
  // 0.1 km out.
  function sink() {
    while (now < points.length - 2 && points[now + 1].t <= t) now++;
    const rho = density(now, h);
    const rate = (day, km) => -dragM2Kg * rho(day, km) * Math.sqrt(MU_KM3_S2 * 1e9 * (EARTH_KM + km) * 1e3) * 86.4;     // km a day

    const lifting = run.fuelOut === null;
    const nextLift = lifting && lifts?.[next] ? lifts[next][0] : Infinity;
    const day = Math.min(t + stepDays, points[now + 1].t, end, nextLift);
    const floor = Math.max(floorBelow(h), DOWN_KM, h - STEP_KM, lifting && !lifts ? lowestKm : 0);
    const km = rungeKutta(rate, t, h, day - t);
    if (km > floor) {
      t = day;
      h = km;
    } else {                    // it gets to the floor first: step in height instead, to find when
      t = Math.min(day, rungeKutta((y, x) => 1 / rate(x, y), h, t, floor - h));
      h = floor;
    }
    if (run.h.at(-1) - h >= POINT_KM || t - run.t.at(-1) >= POINT_DAYS) addPoint();
  }

  addPoint();
  while (h > DOWN_KM) {
    if (run.fuelOut === null && (lifts ? lifts[next]?.[0] <= t : h <= lowestKm)) lift();
    else if (t < end) sink();
    else break;
  }
  addNewPoint();
  if (h <= DOWN_KM) run.down = t;
  run.outcome = run.down !== null ? 'down' : endDay > end ? 'sun-end' : 'up';
  return run;
}

/** One classic fourth-order Runge-Kutta step: y at x + dx, where dy/dx = f(x, y). */
function rungeKutta(f, x, y, dx) {
  const k1 = f(x, y), k2 = f(x + dx / 2, y + k1 * dx / 2);
  const k3 = f(x + dx / 2, y + k2 * dx / 2), k4 = f(x + dx, y + k3 * dx);
  return y + dx * (k1 + 2 * k2 + 2 * k3 + k4) / 6;
}

/** The older model, in the form airAt() gives, but density(i, h) is for the layer just under the height h. */
function olderAir(sun) {
  const layers = airLayers(sun.density), points = sunTable(sun);
  const under = h => layers.findLast(({ bottom }) => bottom < h);
  const density = (i, h) => {
    const a = points[i], b = points[i + 1], slope = (b.f107 - a.f107) / (b.t - a.t), layer = under(h);
    return (day, km) => {
      const f107 = Math.max(a.least, a.f107 + slope * (day - a.t));
      return layer.rho * Math.exp((layer.base - km) / layer.scale + layer.beta * (f107 - sun.density.f107_ref));
    };
  };
  return { points, density, floorBelow: h => under(h).bottom };
}

/** The density table and its Sun scaling as one list of layers, lowest first, in our heights. */
function airLayers({ mean_radius_km, table, sun_scaling }) {
  const shift = mean_radius_km - EARTH_KM;      // the table counts from the mean radius
  const edges = [...new Set([...table, ...sun_scaling].map(row => row[0]))].sort((a, b) => a - b);
  return edges.map((edge, i) => {
    const at = rows => rows.findLast(row => row[0] <= edge) ?? rows[0];
    const [base, rho, scale] = at(table), [, beta] = at(sun_scaling);
    return { bottom: i ? edge + shift : -Infinity, base: base + shift, rho, scale, beta };
  });
}

/** F10.7 as points to join with straight lines.  The last measured day has two: measured, then forecast. */
function sunTable({ observed, forecast, floor }) {
  const last = observed.t.at(-1);
  const forecastThen = heightAt({ t: forecast.t, h: forecast.mid }, last);      // it reads any table
  return [
    ...observed.t.map((t, i) => ({ t, f107: observed.f107[i], least: 0 })),
    { t: last, f107: forecastThen, least: floor },
    ...forecast.t.map((t, i) => ({ t, f107: forecast.mid[i], least: floor })).filter(({ t }) => t > last),
  ];
}

function check(options, sun) {
  const { startDay, endDay, startKm, dragM2Kg, inclinationDeg = USUAL_INCLINATION, massKg, fuelKg, ispS,
    beyondKm = null, lifts = null, lowestKm = 0, raiseKm } = options;
  const isPositive = value => Number.isFinite(value) && value > 0;
  const fine = {
    startDay: Number.isFinite(startDay) && startDay >= sun.observed.t[0],
    endDay: Number.isFinite(endDay) && endDay >= startDay,
    startKm: Number.isFinite(startKm),
    dragM2Kg: Number.isFinite(dragM2Kg) && dragM2Kg >= 0,
    inclinationDeg: Number.isFinite(inclinationDeg),
    massKg: isPositive(massKg),
    fuelKg: fuelKg >= 0 && (fuelKg < massKg || fuelKg === Infinity),
    ispS: isPositive(ispS),
    beyondKm: beyondKm === null || Number.isFinite(beyondKm) && beyondKm >= 0,
    lifts: lifts === null || lifts.every((lift, i) =>
      lift.slice(0, 3).every(Number.isFinite) && lift[0] >= (i ? lifts[i - 1][0] : startDay)),
    lowestKm: Number.isFinite(lowestKm),
    raiseKm: lifts !== null || lowestKm <= 0 || isPositive(raiseKm),
  };
  const wrong = Object.keys(fine).find(name => !fine[name]);
  if (wrong) throw new RangeError(`${wrong} can't be ${options[wrong]}`);
}
