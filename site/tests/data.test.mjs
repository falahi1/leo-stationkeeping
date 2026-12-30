import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createData } from '../js/data.js';

const files = {
  'data/satellites.json': { built: '2026-12-27T19:22:14+00:00', satellites: [{ id: '1', name: 'One' }] },
  'data/forecasts.json': { 1: { t: 360, height_km: 417 } },
  'data/far.json': { webb: null, moon: null },
  'data/heights/1.json': { t: [0, 1], h: [420, 419], lifts: [] },
};

// Answers like fetch.  `asked` lists the paths; `hold` can make one wait.
function site(changes = {}, hold = () => null) {
  const all = { ...files, ...changes }, asked = [];
  const get = async url => {
    const path = Object.keys(all).find(p => String(url).endsWith(p));
    asked.push(path);
    await hold(path);
    if (all[path] === undefined) return { ok: false, status: 404 };
    if (all[path] instanceof Error) throw all[path];
    return { ok: true, json: async () => typeof all[path] === 'string' ? JSON.parse(all[path]) : structuredClone(all[path]) };
  };
  return { data: createData(get), asked, all };
}

test('load gives the satellites, forecasts and far bodies', async () => {
  const found = await site().data.load();
  assert.equal(found.satellites.length, 1);
  assert.equal(found.forecasts[1].height_km, 417);
  assert.deepEqual(found.missing, []);
});

test('without satellites.json there is nothing to show', async () => {
  for (const bad of [undefined, new TypeError('offline'), 'not json', { satellites: [] }, {}]) {
    await assert.rejects(site({ 'data/satellites.json': bad }).data.load());
  }
});

test('the other files can be missing, and that is said', async () => {
  const found = await site({ 'data/far.json': undefined, 'data/forecasts.json': new TypeError('offline') }).data.load();
  assert.deepEqual([found.far, found.forecasts], [null, {}]);
  assert.deepEqual(found.missing, ['forecasts', 'far']);
});

test('heights are asked for once and kept', async () => {
  const { data, asked } = site();
  const [a, b] = await Promise.all([data.heights('1'), data.heights('1')]);
  assert.equal(a, b);
  assert.equal(await data.heights('1'), a);
  assert.equal(asked.length, 1);
});

test('a height file that is missing or damaged is null, and is asked for again next time', async () => {
  const path = 'data/heights/1.json';
  for (const bad of [undefined, new TypeError('offline'), 'cut off {', {}, { t: [], h: [], lifts: [] },
    { t: [0, 1], h: [420], lifts: [] }, { t: [0, 1], h: [420, null], lifts: [] }]) {
    const { data, all } = site({ [path]: bad });
    assert.equal(await data.heights('1'), null);
    all[path] = files[path];
    assert.equal((await data.heights('1')).h[1], 419);
  }
});

test("the Sun's activity and the checks are loaded once, and are null if they can't be used", async () => {
  const curve = { t: [0, 1], f107: [100, 101] };
  const sun = { observed: curve, forecast: { t: [1, 2], mid: [120, 121], end: 2 }, density: { table: [[0, 1, 7]], sun_scaling: [[400, 1]] } };
  const check = { along_track: { summary: {} }, look_ahead: {} };
  const { data, asked } = site({ 'data/sun.json': sun, 'data/check.json': check });
  assert.deepEqual([await data.sun(), await data.check(), await data.sun()], [sun, check, sun]);
  assert.equal(asked.length, 2);
  for (const bad of [undefined, new TypeError('offline'), 'cut off {', {}, null]) {
    const broken = site({ 'data/sun.json': bad, 'data/check.json': bad }).data;
    assert.deepEqual([await broken.sun(), await broken.check()], [null, null]);
  }
  assert.equal(await site({ 'data/sun.json': { ...sun, observed: { t: [0, 1], f107: [100, null] } } }).data.sun(), null);
});

test('the density of the air is null unless the whole table is there', async () => {
  const air = { inclinations: [28, 97.5], heights: [140, 20, 4], observed_t: [0.5, 1.5], forecast_t: [1.5, 11.5], step: 0.002, offset_step: 0.004, rows: Array(32).fill(-1) };
  const { data, asked } = site({ 'data/air.json': air });
  assert.deepEqual([await data.air(), await data.air()], [air, air]);
  assert.equal(asked.length, 1);
  for (const bad of [undefined, new TypeError('offline'), 'cut off {', {}, null, { ...air, rows: air.rows.slice(1) },
    { ...air, rows: [null, ...air.rows.slice(1)] }, { ...air, step: null }, { ...air, offset_step: undefined }, { ...air, observed_t: [] }]) {
    assert.equal(await site({ 'data/air.json': bad }).data.air(), null);
  }
});
