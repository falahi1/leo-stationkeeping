// The page's orbits against Python's (see tests/make_orbit_fixture.py).  Run:
// node --test "site/tests/*.test.mjs"
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { batches, farLap, farPositions, lap, positions } from '../js/orbits.js';

const fixture = JSON.parse(readFileSync(new URL('orbits.json', import.meta.url)));
const { satellites, far, expected_km: expected } = fixture;
const start = Date.parse(fixture.start);        // 19:22:14, so not on a whole minute
const DAY = 1440, MINUTE_MS = 60_000;
const named = name => satellites.find(s => s.name === name);
const [iss, nusat, gps, webb] = ['ISS', 'NUSAT-26', 'GPS 7', 'James Webb'].map(named);
const changed = (satellite, fields) => ({ ...satellite, orbit: { ...satellite.orbit, ...fields } });

const point = ({ xyz, minutes }, i, m) => [...xyz.subarray((i * minutes + m) * 3, (i * minutes + m + 1) * 3)];
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const row = ({ xyz, minutes }, i) => xyz.slice(i * minutes * 3, (i + 1) * minutes * 3);
const missing = values => values.every(Number.isNaN);
const known = values => values.every(Number.isFinite);
const furthest = (found, i, name) =>
  Math.max(...fixture.minutes.map((m, n) => apart(point(found, i, m), expected[name][n])));

const all = positions(satellites, start, DAY);

for (const [i, { name, orbit }] of satellites.entries()) {
  if (orbit) test(`${name} is within 1 km of Python for 24 hours`, t => {
    const km = furthest(all, i, name);
    t.diagnostic(`largest difference ${km.toFixed(3)} km`);
    assert.ok(km < 1, `${km} km`);
  });
}

// The page leaves out nutation, at most 20 arcseconds: 1 part in 10,000 of the distance.
for (const [name, body] of [['James Webb', far.webb], ['Moon', far.moon]]) {
  test(`${name} is within 1 part in 10,000 of Python`, t => {
    const km = furthest(farPositions(body, start, DAY), 0, name);
    t.diagnostic(`largest difference ${km.toFixed(1)} km`);
    assert.ok(km < 1e-4 * Math.hypot(...expected[name][0]), `${km} km`);
  });
}

test('one point a minute, satellite after satellite, the end not included', () => {
  assert.ok(all.xyz instanceof Float32Array);
  assert.deepEqual([all.count, all.minutes, all.xyz.length], [satellites.length, DAY, satellites.length * DAY * 3]);
  const later = positions([nusat, iss], start + 100 * MINUTE_MS, 1);
  assert.deepEqual([later.count, later.minutes], [2, 1]);
  assert.ok(apart(point(later, 1, 0), point(all, satellites.indexOf(iss), 100)) < 0.01);
  assert.ok(apart(point(later, 0, 0), point(all, satellites.indexOf(nusat), 100)) < 0.01);
  assert.equal(positions([], start, DAY).xyz.length, 0);
});

test('points filled in for slow satellites are within 0.1 km', t => {
  let worst = 0;
  for (const [i, satellite] of satellites.entries()) {
    if (!satellite.orbit) continue;
    for (let m = 0; m < DAY; m += 7) {          // a minute asked for on its own is not filled in
      const alone = positions([satellite], start + m * MINUTE_MS, 1);
      worst = Math.max(worst, apart(point(alone, 0, 0), point(all, i, m)));
    }
  }
  t.diagnostic(`largest error ${worst.toFixed(4)} km`);
  assert.ok(worst < 0.1, `${worst} km`);
});

test('a six-digit catalogue number loads and changes nothing', () => {
  const six = positions([changed(iss, { NORAD_CAT_ID: '270001' })], start, DAY);
  assert.ok(known(six.xyz));
  assert.deepEqual(six.xyz, row(all, satellites.indexOf(iss)));
});

test('no orbit or a broken one gives NaN and leaves the others alone', () => {
  const broken = [webb, changed(iss, { ECCENTRICITY: '1.2' }), changed(iss, { EPOCH: undefined }),
    changed(iss, { EPOCH: 'soon' }), changed(gps, { MEAN_MOTION: '' }), changed(gps, { INCLINATION: 'x' })];
  const found = positions([iss, ...broken, gps], start, DAY);
  assert.deepEqual(row(found, 0), row(all, satellites.indexOf(iss)));
  assert.deepEqual(row(found, found.count - 1), row(all, satellites.indexOf(gps)));
  for (let i = 1; i <= broken.length; i++) assert.ok(missing(row(found, i)), `broken ${i}`);
});

test('a satellite that comes down is NaN from then on', () => {
  const falling = changed(iss, { MEAN_MOTION: '16.1', BSTAR: '0.002' });
  const x = positions([falling], start, 14 * DAY).xyz.filter((_, n) => n % 3 === 0);
  const down = x.findIndex(Number.isNaN);
  assert.ok(down > 0, `down at ${down}`);
  assert.ok(known(x.slice(0, down)) && missing(x.slice(down)));
  assert.ok(missing(positions([falling], start + 10 * DAY * MINUTE_MS, DAY).xyz));
});

test('far bodies are NaN outside their stored times', () => {
  const minuteOf = day => (Date.UTC(2026, 0, 1) + day * DAY * MINUTE_MS - start) / MINUTE_MS;
  const first = Math.ceil(minuteOf(far.webb.t[0])), last = Math.floor(minuteOf(far.webb.t.at(-1)));
  const from = first - 60, minutes = last - first + 121;        // an hour more at each end
  const { xyz, count } = farPositions(far.webb, start + from * MINUTE_MS, minutes);
  assert.equal(count, 1);
  assert.ok(missing(xyz.slice(0, 60 * 3)) && missing(xyz.slice(-60 * 3)));
  assert.ok(known(xyz.slice(60 * 3, -60 * 3)));
  assert.ok(missing(farPositions(null, start, 5).xyz));
});

// The path is drawn in space, so it is the same ellipse however the Earth turns: it starts where the
// satellite is, closes on itself, and has the lowest and highest points a(1 - e) and a(1 + e).
for (const name of ['GPS 7', 'GOES-19', 'Chandra']) {
  test(`one lap of ${name} is a closed ellipse`, () => {
    const { orbit } = named(name), path = lap(orbit, start), km = path.map(p => Math.hypot(...p));
    const axis = Math.cbrt(398600.4418 / (orbit.MEAN_MOTION * 2 * Math.PI / 86400) ** 2);
    assert.ok(apart(path[0], point(positions([named(name)], start, 1), 0, 0)) < 0.01);
    assert.ok(apart(path[0], path.at(-1)) < 0.005 * axis, `ends ${apart(path[0], path.at(-1))} km away`);
    assert.ok(Math.abs(Math.min(...km) - axis * (1 - orbit.ECCENTRICITY)) < 0.005 * axis);
    assert.ok(Math.abs(Math.max(...km) - axis * (1 + +orbit.ECCENTRICITY)) < 0.005 * axis);
  });
}

// Two days of the Moon are stored in the fixture: it goes round the stars in 27.32 days, up to a
// fifth faster or slower than that along its oval.
test("the Moon's path keeps to the stars, not to the turning Earth", () => {
  const path = farLap(far.moon, start, 27.32), days = far.moon.t.at(-1) - far.moon.t[0];
  assert.ok(path.length === far.moon.t.length && path.every(p => Math.hypot(...p) > 356_000 && Math.hypot(...p) < 407_000));
  const [a, b] = [path[0], path.at(-1)];
  const degrees = Math.acos(a.reduce((sum, v, i) => sum + v * b[i], 0) / Math.hypot(...a) / Math.hypot(...b)) * 180 / Math.PI;
  assert.ok(Math.abs(degrees / (360 / 27.32 * days) - 1) < 0.2, `${degrees} degrees`);
  assert.ok(farLap(far.moon, start, 1).length < path.length);
  const first = Date.UTC(2026, 0, 1) + far.moon.t[0] * DAY * MINUTE_MS + 1;
  assert.ok(apart(farLap(far.moon, first, 27.32)[0], [...farPositions(far.moon, first, 1).xyz]) < 1);
});

test('no path without an orbit', () => {
  assert.deepEqual(farLap(null, start, 27.32), []);
  assert.deepEqual(lap({}, start), []);
});

test('batches: low orbits first, then the rest with James Webb and the Moon', () => {
  const [low, rest, ...more] = batches({ satellites, far, startMs: start, minutes: DAY });
  assert.equal(more.length, 0);
  assert.deepEqual(low.ids, [iss.id, nusat.id]);
  assert.deepEqual(rest.ids, [...satellites.filter(s => !s.has_history).map(s => s.id), 'moon']);
  for (const batch of [low, rest]) {
    assert.deepEqual([batch.startMs, batch.minutes, batch.count], [start, DAY, batch.ids.length]);
    assert.ok(known(batch.xyz));
  }
  assert.deepEqual(row(low, 0), row(all, satellites.indexOf(iss)));
  assert.deepEqual(row(rest, rest.ids.indexOf(gps.id)), row(all, satellites.indexOf(gps)));
  assert.deepEqual(row(rest, rest.ids.indexOf(webb.id)), farPositions(far.webb, start, DAY).xyz);
  assert.deepEqual(row(rest, rest.count - 1), farPositions(far.moon, start, DAY).xyz);
  const [, without] = batches({ satellites, far: null, startMs: start, minutes: 5 });
  assert.ok(missing(row(without, without.ids.indexOf(webb.id))) && known(row(without, 0)));
});

test('the worker posts the two batches and hands over their buffers', async () => {
  const posted = [];
  globalThis.self = { postMessage: (message, transfer) => posted.push(structuredClone(message, { transfer })) };
  await import('../js/orbits-worker.js');
  self.onmessage({ data: { satellites, far, startMs: start, minutes: 10 } });
  assert.deepEqual(posted, [...batches({ satellites, far, startMs: start, minutes: 10 })]);
});
