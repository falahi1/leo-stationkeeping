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
