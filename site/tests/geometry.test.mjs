import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cross, dot, latLon, sunOverhead, turnZ, unit, wrap } from '../js/geometry.js';

const near = (a, b, limit) => assert.ok(Math.abs(a - b) < limit, `${a} is not within ${limit} of ${b}`);

test('directions and angles', () => {
  const [lat, lon] = latLon(unit(-34, 151).map(v => v * 7000));
  near(lat, -34, 1e-9);
  near(lon, 151, 1e-9);
  assert.deepEqual([wrap(190), wrap(-190), wrap(540)], [-170, 170, -180]);
  near(latLon(turnZ(unit(10, 20), 30))[1], 50, 1e-9);
  near(dot(cross(unit(0, 0), unit(0, 90)), unit(90, 0)), 1, 1e-12);
});

// Textbook values: 23.44 degrees north at the June solstice, over the equator at the equinox.
// At 12:00 UTC it is overhead at the equation of time: 16.4 minutes early in early November.
test('where the Sun is overhead', () => {
  near(sunOverhead(Date.UTC(2026, 5, 21, 8, 25))[0], 23.44, 0.01);
  near(sunOverhead(Date.UTC(2026, 2, 20, 14, 46))[0], 0, 0.01);
  near(sunOverhead(Date.UTC(2026, 10, 3, 12))[1], -16.4 / 4, 0.05);
});
