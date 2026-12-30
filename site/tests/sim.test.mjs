import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { heightAt } from '../js/heights.js';
import { burns, runSim } from '../js/sim.js';

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const { sun, satellites } = read('./sim.json');
sun.air = read('./air.json');
const near = (a, b, limit) => assert.ok(Math.abs(a - b) <= limit, `${a} is not within ${limit} of ${b}`);
const sum = values => values.reduce((a, b) => a + b, 0);
const push = run => sum(run.lifts.map(lift => lift[3]));
const median = values => {
  const a = values.toSorted((x, y) => x - y), n = a.length;
  return (a[(n - 1) >> 1] + a[n >> 1]) / 2;
};
const year = day => new Date(Date.UTC(2026, 0, 1) + day * 86_400_000).getUTCFullYear();
const month = day => new Date(Date.UTC(2026, 0, 1) + day * 86_400_000).toISOString().slice(0, 7);

const FUEL_KG = 3, ISP_S = 220;          // assumed: a full tank in June 2024, and hydrazine
const find = name => satellites.find(s => s.name === name);

/** The options for a satellite from its first tracked height to its last, with no lifts. */
const past = s => ({
  startDay: s.first[0], endDay: s.last[0], startKm: s.first[1], dragM2Kg: s.B, inclinationDeg: s.inclination,
  massKg: s.mass_kg, fuelKg: FUEL_KG, ispS: ISP_S,
});
const fromToday = s => ({ ...past(s), startDay: s.last[0], endDay: s.last[0] + 15 * 365.25, startKm: s.last[1] });
const n26 = find('NUSAT-26');
const realRun = runSim({ ...past(n26), lifts: n26.lifts }, sun);

// --- burns and fuel ---

// By hand: r1 = 6678.137, r2 = 42164.137, a = 24421.137 km.
//   perigee sqrt(mu (2/r1 - 1/a)) = 10.1516, circular 7.7258: 2.4258 km/s
//   apogee 1.6079, circular 3.0747: 1.4668 km/s;  half the period pi sqrt(a^3 / mu) = 316.5 min
test('burns: low orbit to geostationary, worked by hand', () => {
  const { dv, minutes } = burns(300, 35786);
  near(dv[0], 2425.8, 0.2);
  near(dv[1], 1466.8, 0.2);
  near(minutes, 316.5, 0.1);
});

test('burns: a small lift takes about half the change of height times the orbital rate', () => {
  const rate = Math.sqrt(398600.4418 / (6378.137 + 472.5) ** 3);         // rad/s
  near(sum(burns(470, 475).dv), rate * 5 / 2 * 1000, 0.01);
  near(sum(burns(475, 470).dv), -sum(burns(470, 475).dv), 1e-9);
});

test('burns: a bi-elliptic lift has a last burn that slows down, and costs more', () => {
  const { dv, minutes } = burns(470, 476.7, 25), hohmann = burns(470, 476.7);
  assert.deepEqual(dv.map(Math.sign), [1, 1, -1]);
  assert.ok(sum(dv.map(Math.abs)) > 2 * sum(hohmann.dv));
  near(sum(dv), sum(hohmann.dv), 0.1);          // the difference is what the last burn takes back
  near(minutes, 2 * hohmann.minutes, 0.5);
});

test('fuel follows the rocket equation', () => {
  const run = realRun;
  assert.equal(run.lifts.length, 10);
  const used = n26.mass_kg * (1 - Math.exp(-push(run) / (ISP_S * 9.80665)));
  near(FUEL_KG - run.fuel.at(-1), used, 1e-9);
  near(sum(run.lifts.map(lift => lift[4])), used, 1e-9);
  near(run.massKg, n26.mass_kg - used, 1e-9);
});

// --- sinking ---

// Made-up air: one layer, scale height 60 km.
const density = { mean_radius_km: 6378.137, f107_ref: 150, table: [[400, 4e-12, 60]], sun_scaling: [[0, 0.01]] };

test('with steady air it sinks as the exact solution', () => {
  // Sun at the reference: with g = B rho0 sqrt(mu a) nearly constant, exp(z / H) falls in a
  // straight line, so the time to sink from z1 to z2 is H (e^(z1/H) - e^(z2/H)) / g.
  const steady = {
    observed: { t: [0, 1], f107: [150, 150] }, forecast: { end: 4000, t: [0, 4000], mid: [150, 150] }, floor: 67, density,
  };
  const B = 0.02, H = 60;
  const run = runSim({ ...past(n26), startDay: 0, endDay: 4000, startKm: 420, dragM2Kg: B }, steady);
  assert.equal(run.outcome, 'down');
  const middle = run.h.findIndex(h => h < 410), h2 = run.h[middle];
  const g = B * 4e-12 * Math.sqrt(3.986004418e14 * (6378.137 + (420 + h2) / 2) * 1e3) * 86.4;
  near(run.t[middle], H * (Math.exp(20 / H) - Math.exp((h2 - 400) / H)) / g, 0.01);
});

test('the forecast never goes below the floor', () => {
  // The forecast falls from 97 to 37 and climbs back, so it is held at 67 from day 5 to day 15.
  // As above, but g also follows the Sun: g days becomes g times the integral of e^(0.01 (F10.7 - 150)).
  const quiet = {
    observed: { t: [-1, 0], f107: [97, 97] }, forecast: { end: 20, t: [0, 10, 20], mid: [97, 37, 97] }, floor: 67, density,
  };
  const run = runSim({ ...past(n26), startDay: 0, endDay: 20, startKm: 420, dragM2Kg: 0.02 }, quiet);
  const [atStart, atFloor] = [97, 67].map(f107 => Math.exp(0.01 * (f107 - 150)));
  const days = 2 * (atStart - atFloor) / (0.01 * 6) + 10 * atFloor;
  const g = 0.02 * 4e-12 * Math.sqrt(3.986004418e14 * (6378.137 + (420 + run.h.at(-1)) / 2) * 1e3) * 86.4;
  near(run.h.at(-1), 400 + 60 * Math.log(Math.exp(20 / 60) - g * days / 60), 0.001);
});

test('half the step gives the same answer', () => {
  for (const s of satellites) {
    const options = { ...past(s), fuelKg: Infinity, lifts: s.lifts };
    const run = runSim(options, sun), fine = runSim(options, sun, 0.125);
    near(run.h.at(-1), fine.h.at(-1), 0.001);
    run.misses.forEach((miss, i) => near(miss.missKm, fine.misses[i].missKm, 0.001));
  }
});

// --- section 10 of the design brief ---

test('NUSAT-26, real burns', () => {
  const misses = realRun.misses.map(m => Math.abs(m.missKm));
  near(median(misses), 1.5, 0.2);
  near(Math.max(...misses), 2.8, 0.2);
  near(push(realRun), 36.3, 0.2);
  assert.equal(Math.round(realRun.h.at(-1)), 412);
  assert.equal(Math.round(n26.last[1]), 418);
  assert.equal(realRun.outcome, 'up');
});

test('the drops before each real lift, tracked and modelled', () => {
  realRun.misses.forEach((miss, i) => {
    const top = i ? n26.lifts[i - 1][2] : n26.first[1];
    near(miss.trackedDropKm, top - n26.lifts[i][1], 1e-9);
    near(miss.trackedDropKm - miss.modelDropKm, miss.missKm, 1e-9);
  });
});

test('NUSAT-26, my rules: 10 lifts by June 2025', () => {
  const lowestKm = Math.round(median(n26.lifts.map(l => l[1])));
  const raiseKm = +median(n26.lifts.map(l => l[2] - l[1])).toFixed(1);
  assert.deepEqual([lowestKm, raiseKm], [470, 6.7]);
  const run = runSim({ ...past(n26), lowestKm, raiseKm }, sun), last = n26.lifts.at(-1)[0];
  assert.equal(month(last), '2025-06');
  assert.equal(run.lifts.filter(l => l[0] <= last + 0.5).length, 10);
  for (const [, h1, h2] of run.lifts) near(h1, 470, 1e-9), near(h2, 476.7, 1e-9);
});

test('NUSAT-26, bi-elliptic: fuel for 9 of the 10 lifts', () => {
  const run = runSim({ ...past(n26), lifts: n26.lifts, beyondKm: 25 }, sun);
  assert.equal(run.lifts.length, 9);
  assert.equal(run.fuelOut, n26.lifts[9][0]);
  assert.ok(run.fuel.at(-1) > 0);
});

test('NUSAT-26, from today', () => {
  const today = { ...fromToday(n26), fuelKg: realRun.fuel.at(-1), massKg: realRun.massKg };
  const held = runSim({ ...today, lowestKm: 418, raiseKm: 6.7 }, sun);
  assert.deepEqual([year(held.fuelOut), year(held.down), held.outcome], [2033, 2034, 'down']);
  assert.equal(month(runSim(today, sun).down), '2027-12');
});

test('with no lifts, each comes down on the day the forecast gives', () => {
  // The heights are stored to 10 m, which these satellites take up to a quarter of a day to sink.
  for (const s of satellites) near(runSim(fromToday(s), sun).down, s.mid, 0.3);
});

// --- how a run ends, and what it returns ---

test('a run says why it ended', () => {
  const options = { ...fromToday(find('ISS')), fuelKg: Infinity, lowestKm: 410, raiseKm: 2 };
  const toSunEnd = runSim({ ...options, endDay: 1e9 }, sun);
  assert.deepEqual([toSunEnd.outcome, toSunEnd.t.at(-1), toSunEnd.down], ['sun-end', sun.forecast.end, null]);
  const toEnd = runSim({ ...options, endDay: 1000 }, sun);
  assert.deepEqual([toEnd.outcome, toEnd.t.at(-1)], ['up', 1000]);
  const low = runSim({ ...options, startKm: 150 }, sun);
  assert.deepEqual([low.outcome, low.down, low.t.length], ['down', options.startDay, 1]);
  const down = runSim(fromToday(n26), sun);
  assert.deepEqual([down.outcome, down.h.at(-1), down.t.at(-1)], ['down', 160, down.down]);
});

test('the points are few, and between them the chart is right to 0.3 km', () => {
  const options = { ...fromToday(n26), fuelKg: Infinity, lowestKm: 418, raiseKm: 6.7 };
  const run = runSim(options, sun);
  assert.ok(run.t.length < 5000, `${run.t.length} points`);
  assert.ok(run.t.every((t, i) => i === 0 || t >= run.t[i - 1]));
  assert.deepEqual([run.h.length, run.fuel.length], [run.t.length, run.t.length]);
  const alone = runSim(fromToday(n26), sun);
  for (const day of [400, 500.3, 600, 700]) {
    near(heightAt(alone, day), runSim({ ...fromToday(n26), endDay: day }, sun).h.at(-1), 0.3);
  }
});

test('a lift has a point before and after it, even back to the modelled height', () => {
  const start = past(n26), day = start.startDay + 10;
  const before = runSim({ ...start, endDay: day }, sun).h.at(-1);
  const run = runSim({ ...start, endDay: day, lifts: [[day, before - 2, before]] }, sun);
  assert.deepEqual(run.t.slice(-2), [day, day]);
  near(run.fuel.at(-2) - run.fuel.at(-1), run.lifts[0][4], 1e-12);
  assert.ok(run.fuel.at(-1) < FUEL_KG);
});

test('numbers that make no sense are refused', () => {
  const good = { ...fromToday(n26), lowestKm: 418, raiseKm: 5 };
  runSim(good, sun);
  assert.equal(runSim({ ...good, endDay: good.startDay }, sun).t.length, 1);
  const bad = [
    { raiseKm: 0 }, { raiseKm: -1 }, { raiseKm: undefined }, { raiseKm: NaN }, { lowestKm: Infinity },
    { startDay: NaN }, { startDay: -1e15 }, { endDay: Infinity }, { startKm: Infinity }, { dragM2Kg: -0.02 },
    { dragM2Kg: NaN }, { massKg: 0 }, { fuelKg: NaN }, { fuelKg: 50 }, { ispS: 0 }, { beyondKm: NaN },
    { lifts: [[NaN, 418, 425]] }, { endDay: good.startDay - 1 },
    { lifts: [[good.startDay - 1, 418, 425]] },                                 // before the start
    { lifts: [[good.startDay + 9, 418, 425], [good.startDay + 5, 418, 425]] },  // out of order
  ];
  for (const change of bad) {
    assert.throws(() => runSim({ ...good, ...change }, sun), RangeError, JSON.stringify(change));
  }
});

test('extreme numbers still finish', { timeout: 20_000 }, () => {
  const run = runSim({ ...fromToday(n26), startKm: 900, dragM2Kg: 22000 }, sun);
  assert.equal(run.outcome, 'down');
  const tiny = { ...fromToday(n26), fuelKg: Infinity, lowestKm: 700, raiseKm: 1e-9 };
  assert.throws(() => runSim(tiny, sun), /lifts/);
});
