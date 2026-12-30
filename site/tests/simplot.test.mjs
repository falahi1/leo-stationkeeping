import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LOW } from '../js/satellites.js';
import { carryOn, ownSettings, settingsFor, simulate } from '../js/simcase.js';
import { dateTicks, plot, thin } from '../js/simplot.js';

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const { sun, satellites } = read('./sim.json');
sun.air = read('./air.json');
const stored = satellites.find(s => s.name === 'NUSAT-26');
const sat = { id: '52184', name: 'NUSAT-26', family: 'ÑuSat', group: LOW, inclination: stored.inclination, mass_kg: 41.5, dry_mass_kg: 38.5, lifts: 10 };
const history = { t: [stored.first[0], stored.last[0]], h: [stored.first[1], stored.last[1]], lifts: stored.lifts };
const forecast = { t: stored.last[0], height_km: stored.last[1], B: stored.B, mid: 710 };
const settings = when => settingsFor(sat, { history, forecast, sun, when });

const inside = p => {
  for (const [x, y] of [...p.runs.flat(), ...p.tracked ?? [], ...p.dots]) {
    assert.ok(x >= p.left - 0.01 && x <= p.right + 0.01 && y >= p.top - 0.01 && y <= p.bottom + 0.01, `${x} ${y}`);
  }
  assert.ok(p.yTicks.length >= 2 && p.yTicks.length <= 9);
  assert.ok(p.xTicks.every(tick => Number.isFinite(tick.x)));
  assert.doesNotMatch(p.label, /NaN|undefined/);
};

test('everything is inside the frame, wide and narrow', () => {
  const past = simulate(settings('past'), sun);
  for (const result of [past, simulate(settings('now'), sun), carryOn(past, sun), simulate(ownSettings({ sun }), sun)]) {
    for (const width of [280, 335, 725]) inside(plot(result, width));
  }
});

test('the past has a dot for each lift, and carrying on has the day it starts', () => {
  const past = simulate(settings('past'), sun), p = plot(past, 725), more = plot(carryOn(past, sun), 725);
  assert.equal(p.dots.length, 10);
  assert.equal(p.now, null);
  assert.equal(p.fuelOut, null);
  assert.equal(p.label, 'Height over time. Tracked: from 474 km in June 2024 to 418 km in December 2026. My model: from 474 km in June 2024 to 412 km in December 2026.');
  assert.equal(more.runs.length, 2);
  assert.ok(more.now.day === history.t[1] && more.fuelOut.x > more.now.x && more.dots.length === 0);
});

test('the mark for too little fuel knows of lifts made before today', () => {
  // Your own satellite, with little drag: it needs no lift until some time after today.
  const own = ownSettings({ sun }), mark = result => plot(result, 725).fuelOut;
  const later = fuelKg => carryOn(simulate({ ...own, lowestKm: 400, values: { ...own.values, areaM2: 0.3, fuelKg } }, sun), sun);
  const lifted = later(1), never = later(0.001);
  assert.deepEqual([lifted.run.lifts.length, never.run.lifts.length, never.more.lifts.length], [0, 0, 0]);
  assert.ok(lifted.more.lifts.length > 0);
  assert.deepEqual([mark(lifted).again, mark(never).again], [true, false]);
  assert.equal(mark(simulate(settings('now'), sun)).again, true);
});

test('your own satellite has no tracked line', () => {
  for (const when of ['past', 'now']) assert.equal(plot(simulate(ownSettings({ sun, when }), sun), 725).tracked, null);
});

test('thinning keeps the ends and the highest and lowest of each column', () => {
  const many = Array.from({ length: 50_000 }, (_, i) => [i / 500, 50 + 40 * Math.sin(i)]);
  const few = thin(many);
  assert.ok(few.length <= 4 * 101);
  assert.deepEqual([few[0], few.at(-1)], [many[0], many.at(-1)]);
  for (const column of [0, 57, 99]) {
    const ys = points => points.filter(([x]) => Math.floor(x) === column).map(([, y]) => y);
    assert.equal(Math.max(...ys(few)), Math.max(...ys(many)));
    assert.equal(Math.min(...ys(few)), Math.min(...ys(many)));
  }
  assert.deepEqual(thin([[1, 1], [1, 5], [9, 2]]), [[1, 1], [1, 5], [9, 2]]);
  assert.deepEqual(thin([]), []);
});

test('dates on the axis', () => {
  const texts = (from, to, width) => dateTicks(from, to, width).map(tick => tick.text);
  assert.deepEqual(texts(-552.8, 359.9, 671).slice(0, 4), ['Jul 2024', 'Oct', 'Jan 2025', 'Apr']);
  assert.deepEqual(texts(-552.8, 359.9, 281), ['Jan 2025', 'Jan 2026']);
  assert.deepEqual(texts(0, 5766, 671).slice(0, 3), ['2026', '2028', '2030']);
  assert.deepEqual(texts(324, 360, 281), ['21 Nov 2026', '27 Dec 2026']);
});

test('the mark for too little fuel is where the last lift got to, also when all lifts are on one day', () => {
  const { run, ...rest } = simulate({ ...settings('now'), lowestKm: 700 }, sun), p = plot({ run, ...rest }, 725);
  assert.equal(run.lifts[0][0], run.fuelOut);
  assert.ok(Math.abs(p.fuelOut.y - p.y(run.lifts.at(-1)[2])) < 0.01);
});
