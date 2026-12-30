import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airAt } from '../js/air.js';

// ln density made up as a cubic in height, so that reading it between the heights is exact, and
// straight in time and inclination.  Written the way build.py does.
const STEP = 1e-6, OFFSET_STEP = 4e-6, FIRST = 140, STEP_KM = 20, COUNT = 12;
const lnDensity = (inclination, day, km) => -20 - 0.02 * (km - 140) + 3e-5 * (km - 250) ** 2 - 1e-8 * (km - 200) ** 3
  + 0.001 * day + 0.002 * (90 - inclination);
const inclinations = [30, 60, 90], observedT = [0.5, 1.5, 2.5], forecastT = [2.5, 12.5];
const forecastJump = 0.3;

function made() {
  const days = [...observedT.map(t => [t, 0]), ...forecastT.map(t => [t, forecastJump])];
  const ln = inclinations.map(i => days.map(([t, jump]) => Array.from({ length: COUNT },
    (_, k) => lnDensity(i, t, FIRST + STEP_KM * k) + jump)));
  const rows = ln.flatMap((grid, i) => {
    const part = grid.map((row, d) => row.map((v, k) => i === ln.length - 1 ? Math.round(v / STEP)
      : Math.round((v - ln.at(-1)[d][k]) / OFFSET_STEP)));
    const down = part.map((row, d) => row.map((v, k) => v - (d ? part[d - 1][k] : 0)));
    return down.flatMap(row => row.map((v, k) => v - (k ? row[k - 1] : 0)));
  });
  return { inclinations, heights: [FIRST, STEP_KM, COUNT], observed_t: observedT, forecast_t: forecastT, step: STEP, offset_step: OFFSET_STEP, rows };
}
const close = (a, b) => assert.ok(Math.abs(Math.log(a / b)) < 1e-5, `${a} is not ${b}`);
const file = made();
const read = (inclination, day, km) => {
  const { points, density } = airAt(file, inclination);
  return density(points.findLastIndex((p, i) => p.t <= day && i < points.length - 1))(day, km);
};

test('the days: measured, then forecast, with the last measured day twice', () => {
  assert.deepEqual(airAt(file, 90).points.map(p => p.t), [0.5, 1.5, 2.5, 2.5, 12.5]);
});

test('density between days, heights and inclinations', () => {
  for (const [i, day, km] of [[90, 0.5, 140], [90, 1.1, 233], [60, 2.4, 355], [45, 0.9, 149], [72, 1.7, 301]]) {
    close(read(i, day, km), Math.exp(lnDensity(i, day, km)));
  }
  close(read(90, 7, 233), Math.exp(lnDensity(90, 7, 233) + forecastJump));
});

test('beyond the ends the last values hold', () => {
  close(read(97.5, 1, 200), read(90, 1, 200));
  close(read(10, 1, 200), read(30, 1, 200));
  close(read(90, 1, 100), read(90, 1, 140));
  close(read(90, 1, 900), read(90, 1, 360));
});

test('one file is worked out once for each inclination', () => {
  assert.equal(airAt(file, 45), airAt(file, 45));
  assert.notEqual(airAt(file, 45), airAt(made(), 45));
});
