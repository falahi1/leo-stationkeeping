import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cross, dot, eastNorth, scale, size, turnZ, TURN_DEG_MIN, unit } from '../js/geometry.js';
import { besideOrbit, orbitPlane, Replay, SPEEDS } from '../js/replay.js';

const near = (a, b, limit) => assert.ok(Math.abs(a - b) < limit, `${a} is not within ${limit} of ${b}`);
const history = { t: [-500, 0, 100, 300], h: [470, 440, 446, 420], lifts: [[50, 1, 1, 1], [90, 1, 1, 1], [250, 1, 1, 1]] };

// A circle tilted 60 degrees, crossing the equator going north at 20 degrees east, once in 93 minutes.
const inSpace = m => { const a = m / 93 * 2 * Math.PI, t = Math.PI / 3; return turnZ([7000 * Math.cos(a), 7000 * Math.sin(a) * Math.cos(t), 7000 * Math.sin(a) * Math.sin(t)], 20); };
const place = m => turnZ(inSpace(m), -TURN_DEG_MIN * m);

test('the view from the side is 50 degrees from the axis, towards the Sun', () => {
  const angle = (a, b) => Math.acos(dot(a, b)) * 180 / Math.PI;
  const seenFrom = sun => { const { lat, lon } = besideOrbit({ lat: 0, lon: 0 }, sun); return unit(lat, lon); };
  near(angle(seenFrom(unit(0, 80)), unit(0, 0)), 50, 1e-6);
  near(angle(seenFrom(unit(0, 80)), unit(0, 50)), 0, 1e-4);
  near(angle(seenFrom(unit(5, 0)), unit(50, 0)), 0, 1e-4);         // the Sun nearly over the orbit
});

test('the plane is seen from its sunny side, and the ring starts where the satellite is', () => {
  for (const sunny of [1, -1]) {
    const top = scale(cross(inSpace(0), inSpace(10)), 1 / size(cross(inSpace(0), inSpace(10))));
    const plane = orbitPlane(place(0), place(10), scale(top, sunny));
    const normal = unit(plane.lat, plane.lon);
    near(dot(normal, scale(top, sunny)), 1, 1e-4);
    assert.equal(plane.direction, sunny);
    const [east, north] = eastNorth(plane.lat, plane.lon);
    const found = [0, 1, 2].map(i => 7000 * (Math.cos(plane.startAngle) * east[i] + Math.sin(plane.startAngle) * north[i]));
    near(size(found.map((v, i) => v - place(0)[i])), 0, 5);
  }
});

const start = () => new Replay(history, { lat: 0, lon: 0, direction: 1, startAngle: 0 });

test('begins at the start of everything and picks a speed of about 18 seconds', () => {
  const r = start();
  assert.deepEqual([r.from, r.to, r.day, r.height, r.running], [-500, 300, -500, 470, true]);
  assert.equal(r.speed, 60);
  r.setRange(270, Infinity);
  assert.deepEqual([r.from, r.to, r.speed], [270, 300, 1]);
  assert.ok(SPEEDS.some(([s]) => s === r.speed));
});

test('dates stay inside the tracking and at least a week apart', () => {
  const r = start();
  for (const [a, b] of [[-900, 900], [299, 300], [-500, -499], [200, 100], [1000, 2000], [-Infinity, Infinity]]) {
    r.setRange(a, b);
    assert.ok(r.from >= -500 && r.to <= 300 && r.to - r.from >= 7 - 1e-9, `${a} to ${b} gave ${r.from} to ${r.to}`);
    assert.ok(Number.isFinite(r.height) && r.day === r.from);
  }
});

test('a chosen speed stays, and new dates can keep the day', () => {
  const r = start();
  r.chooseSpeed(5);
  r.day = 150;
  r.setRange(100, 300, { keepDay: true });
  assert.deepEqual([r.speed, r.day], [5, 150]);
  r.setRange(200, 300, { keepDay: true });
  assert.equal(r.day, 200);
});

test('plays to the end and stops there; playing again starts over', () => {
  const r = start();
  r.advance(1);
  near(r.day, -440, 1e-9);
  r.advance(60);
  assert.deepEqual([r.day, r.running], [300, false]);
  r.toggle();
  assert.deepEqual([r.day, r.running], [-500, true]);
  r.toggle();
  assert.equal(r.running, false);
  r.seek(1);
  assert.equal(r.day, 300);
  r.seek(0.25);
  assert.deepEqual([r.day, r.running], [-300, false]);
});

test('the ring stretches the heights, and goes one and a half times round', () => {
  const r = start();
  near(r.radius(420), 1.09, 1e-9);
  near(r.radius(470), 1.28, 1e-9);
  near(r.angle(300) - r.angle(-500), 3 * Math.PI, 1e-9);
  near(r.stretch, 0.19 * 6378.137 / 50, 1e-6);
  const flat = new Replay({ t: [0, 100], h: [500, 500], lifts: [] }, { lat: 0, lon: 0, direction: 1, startAngle: 0 });
  near(flat.radius(500), 1.185, 1e-9);          // at least 1 km from top to bottom
});

test('lifts so far', () => {
  const r = start();
  r.setRange(60, 300);
  assert.equal(r.piece.lifts.length, 2);
  r.day = 100;
  assert.equal(r.liftsSoFar, 1);
});
