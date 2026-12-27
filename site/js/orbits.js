// Where the satellites, James Webb and the Moon are.  Only sums: nothing here touches the page.
//
// Every result is {xyz, minutes, count}: Earth-fixed km, x towards 0° N 0° E and z towards the
// north pole, one point a minute.  Point m of satellite i is xyz[(i * minutes + m) * 3 + 0, 1, 2],
// at startMs + m minutes.  `minutes` counts the points, so the last is one minute before
// startMs + minutes: 1440 covers a day without the first minute of the next.
// A position that isn't known is NaN.

import { json2satrec } from '../vendor/satellite/io.js';
import { gstime } from '../vendor/satellite/propagation/gstime.js';
import { sgp4 } from '../vendor/satellite/propagation/sgp4.js';

const MINUTE_MS = 60_000, DAY_MIN = 1440, DAY_MS = DAY_MIN * MINUTE_MS;
const ORIGIN_MS = Date.UTC(2026, 0, 1);         // the t = 0 of the data files
const FILL_MIN = 10;                            // minutes between points on slow orbits

const julianDate = ms => ms / DAY_MS + 2440587.5;

/** Positions of `satellites`, entries of satellites.json, in the order given. */
export function positions(satellites, startMs, minutes) {
  const xyz = new Float32Array(satellites.length * minutes * 3);
  const spin = earthSpin(startMs, minutes);
  satellites.forEach(({ orbit }, i) => {
    const km = orbit ? orbitKm(orbit, startMs, minutes) : unknown(minutes);
    turn(km, spin, xyz.subarray(i * minutes * 3));
  });
  return { xyz, minutes, count: satellites.length };
}

/** The same for one body of far.json, or null.  Minutes outside its stored times are NaN. */
export function farPositions(body, startMs, minutes) {
  const xyz = new Float32Array(minutes * 3);
  const startDay = (startMs - ORIGIN_MS) / DAY_MS;
  const km = body
    ? fill(body.t.map(t => (t - startDay) * DAY_MIN), equatorOfDate(body.km, startMs), minutes)
    : unknown(minutes);
  turn(km, earthSpin(startMs, minutes), xyz);
  return { xyz, minutes, count: 1 };
}

/** One whole lap of an orbit as it lies in space, held at the angle the Earth has at startMs: points
 *  [x, y, z] in the axes above.  To draw it m minutes later, turn it back by the Earth's turn since. */
export function lap(orbit, startMs) {
  const steps = 240;
  return held(propagate(orbit, startMs, DAY_MIN / orbit.MEAN_MOTION / steps, steps + 1), startMs);
}

/** The same for one body of far.json, or null: its stored points from the first `days`. */
export function farLap(body, startMs, days) {
  const points = body ? body.km.filter((_, i) => body.t[i] <= body.t[0] + days) : [];
  return held(equatorOfDate(points, startMs), startMs);
}

/** What the worker posts: low orbits, then everything else.  See orbits-worker.js. */
export function* batches({ satellites, far, startMs, minutes }) {
  const low = satellites.filter(s => s.has_history);
  yield { ids: low.map(s => s.id), startMs, ...positions(low, startMs, minutes) };

  const rest = [...satellites.filter(s => !s.has_history), { id: 'moon', far: 'moon' }];
  const found = positions(rest, startMs, minutes);
  rest.forEach((s, i) => {
    if (s.far) found.xyz.set(farPositions(far?.[s.far], startMs, minutes).xyz, i * minutes * 3);
  });
  yield { ids: rest.map(s => s.id), startMs, ...found };
}

// The helpers below pass km as x, y, z, x, y, z... in axes that don't turn with the Earth.

const unknown = count => new Float64Array(count * 3).fill(NaN);

// One point a minute.  Near-circular orbits of half a day or more (GPS, geostationary) bend so
// slowly that a point every 10 minutes and a cubic between them is within 0.1 km.  MEAN_MOTION is
// in revolutions a day.  Both fields are text, which > turns into numbers.
function orbitKm(orbit, startMs, minutes) {
  if (orbit.MEAN_MOTION > 2.1 || orbit.ECCENTRICITY > 0.1) return propagate(orbit, startMs, 1, minutes);
  const count = Math.floor((minutes - 1) / FILL_MIN) + 4;       // one before the start, two after the end
  const times = Array.from({ length: count }, (_, k) => (k - 1) * FILL_MIN);
  return fill(times, propagate(orbit, startMs - FILL_MIN * MINUTE_MS, FILL_MIN, count), minutes);
}

// SGP4, every stepMin minutes.  Everything after the first failure is NaN: on an orbit that has
// reached the ground SGP4 fails on some minutes and not on others.
function propagate(orbit, startMs, stepMin, count) {
  const km = unknown(count);
  let satrec;
  try {
    satrec = json2satrec(orbit);
  } catch {                                     // a field is missing
    return km;
  }
  const first = (julianDate(startMs) - satrec.jdsatepoch) * DAY_MIN;    // minutes since the epoch
  for (let k = 0; k < count; k++) {
    const found = sgp4(satrec, first + k * stepMin);
    if (!found) break;
    const { x, y, z } = found.position;
    km.set([x, y, z], k * 3);
  }
  return km;
}

// One point a minute from points at `times` (minutes from the start, rising): the cubic through the
// nearest four, two on each side except in the first and last gap.  Never beyond the times given.
function fill(times, km, minutes) {
  const out = unknown(minutes);
  const last = times.length - 1;
  let gap = 0;
  for (let m = 0; m < minutes; m++) {
    if (m < times[0] || m > times[last]) continue;
    while (times[gap + 1] < m) gap++;
    const k = Math.max(0, Math.min(last - 3, gap - 1));
    const a = m - times[k], b = m - times[k + 1], c = m - times[k + 2], d = m - times[k + 3];
    const wa = b * c * d / ((b - a) * (c - a) * (d - a)), wb = a * c * d / ((a - b) * (c - b) * (d - b));
    const wc = a * b * d / ((a - c) * (b - c) * (d - c)), wd = a * b * c / ((a - d) * (b - d) * (c - d));
    for (let j = 0; j < 3; j++) {
      const p = k * 3 + j;
      out[m * 3 + j] = wa * km[p] + wb * km[p + 3] + wc * km[p + 6] + wd * km[p + 9];
    }
  }
  return out;
}

// From the axes of 2000 (ICRF) to the equator and equinox of the start time: IAU 1976 precession,
// linear terms.  Nutation, at most 20 arcseconds, is left out: up to 170 km for James Webb,
// 1.7 million km away, and 40 km for the Moon.
function equatorOfDate(points, startMs) {
  const arcsec = (julianDate(startMs) - 2451545) / 36525 * Math.PI / 648000;
  const zeta = 2306.2181 * arcsec, theta = 2004.3109 * arcsec;  // the third angle, z, equals zeta
  const s = Math.sin(zeta), c = Math.cos(zeta), st = Math.sin(theta), ct = Math.cos(theta);
  return points.flatMap(([x, y, z]) => {
    const u = ct * (c * x - s * y) - st * z, v = s * x + c * y;
    return [c * u - s * v, s * u + c * v, st * (c * x - s * y) + ct * z];
  });
}

// Cosine and sine of Greenwich sidereal time each minute.  UTC stands in for UT1, which is never
// more than 0.9 s away (0.1 s in 2026): that turns everything by up to 0.4 km in low orbit and
// 2.8 km in geostationary.  Polar motion is left out: under 20 m on the ground, 0.1 km in geostationary.
function earthSpin(startMs, minutes) {
  const spin = new Float64Array(minutes * 2);
  for (let m = 0; m < minutes; m++) {
    const angle = gstime(julianDate(startMs + m * MINUTE_MS));
    spin[m * 2] = Math.cos(angle);
    spin[m * 2 + 1] = Math.sin(angle);
  }
  return spin;
}

// Every point turned by the Earth's angle at startMs, leaving out unknown ones.
function held(km, startMs) {
  const [c, s] = earthSpin(startMs, 1), points = [];
  for (let p = 0; p < km.length; p += 3) {
    const [x, y, z] = [km[p], km[p + 1], km[p + 2]];
    if (!Number.isNaN(x)) points.push([c * x + s * y, c * y - s * x, z]);
  }
  return points;
}

// Into Earth-fixed axes.
function turn(km, spin, out) {
  for (let m = 0; m * 3 < km.length; m++) {
    const x = km[m * 3], y = km[m * 3 + 1], c = spin[m * 2], s = spin[m * 2 + 1];
    out[m * 3] = c * x + s * y;
    out[m * 3 + 1] = c * y - s * x;
    out[m * 3 + 2] = km[m * 3 + 2];
  }
}
