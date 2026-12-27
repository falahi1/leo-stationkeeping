import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPositions } from '../js/positions.js';

const START = Date.UTC(2026, 11, 28), POINTS = 1485, BEFORE = 43;       // minutes before the start
const low = { id: 'low' }, high = { id: 'high' }, webb = { id: 'webb' };

// A stand-in for the worker, which answers when told to.
function setUp(changes = {}) {
  const events = [], worker = { asked: [], postMessage(m) { this.asked.push(m); }, terminate() {} };
  const positions = createPositions({ satellites: [low, high, webb], far: null, makeWorker: () => worker,
    onChange: started => events.push(started ? 'new' : 'more'), onFail: () => events.push('fail'), ...changes });
  // Minute m of a satellite is at x = 1000 * place + m, y = the day asked for.
  const answer = (ids, startMs, place, bad = () => false) => {
    const xyz = new Float32Array(ids.length * POINTS * 3);
    ids.forEach((id, i) => { for (let k = 0; k < POINTS; k++) xyz.set(bad(id, k) ? [NaN, NaN, NaN] : [1000 * (place + i) + k - BEFORE, startMs / 1e9, 7000], (i * POINTS + k) * 3); });
    worker.onmessage({ data: { ids, startMs: startMs - BEFORE * 60_000, xyz, minutes: POINTS, count: ids.length } });
  };
  return { positions, worker, events, answer };
}

test('asks for the paths before the start too, and joins the points smoothly', () => {
  const { positions, worker, answer } = setUp();
  positions.ask(START);
  assert.deepEqual([worker.asked[0].startMs, worker.asked[0].minutes], [START - BEFORE * 60_000, POINTS]);
  assert.equal(positions.state('low'), 'waiting');
  assert.equal(positions.at('low', 5), null);
  answer(['low'], START, 0);
  assert.equal(positions.state('low'), 'known');
  assert.deepEqual([-42, 0, 0.5, 700, 1439].map(m => +positions.at('low', m)[0].toFixed(3)), [-42, 0, 0.5, 700, 1439]);
  assert.equal(positions.state('high'), 'waiting');
});

// Points a minute apart on a circle of low orbit: the straight line between two is 4 km off.
test('between two points of a low orbit it is within 50 m', () => {
  const { positions, worker } = setUp(), xyz = new Float32Array(POINTS * 3), turn = 2 * Math.PI / 92;
  for (let k = 0; k < POINTS; k++) xyz.set([6800 * Math.cos((k - BEFORE) * turn), 6800 * Math.sin((k - BEFORE) * turn), 0], k * 3);
  positions.ask(START);
  worker.onmessage({ data: { ids: ['low'], startMs: START - BEFORE * 60_000, xyz, minutes: POINTS, count: 1 } });
  for (const m of [0.5, 300.3, 1438.5]) {
    const [x, y] = positions.at('low', m);
    assert.ok(Math.hypot(x - 6800 * Math.cos(m * turn), y - 6800 * Math.sin(m * turn)) < 0.05);
  }
});

test('unknown positions are never handed out', () => {
  const { positions, answer } = setUp();
  positions.ask(START);
  answer(['low'], START, 0);
  answer(['high', 'webb', 'moon'], START, 1, (id, k) => id === 'webb' || id === 'high' && k > 1000);
  assert.deepEqual(['low', 'high', 'webb', 'moon'].map(positions.state), ['known', 'unknown', 'unknown', 'known']);
  assert.equal(positions.at('webb', 3), null);
  assert.equal(positions.at('high', 999.5), null);
  assert.equal(positions.at('other', 3), null);
});

test('James Webb is known if only the minutes before the start are not', () => {
  const { positions, answer } = setUp();
  positions.ask(START);
  answer(['webb'], START, 0, (id, k) => k < BEFORE - 1);
  assert.equal(positions.state('webb'), 'known');
  assert.equal(positions.at('webb', -30), null);
  assert.ok(positions.at('webb', 0));
});

test('a new window takes over whole, and answers to older questions are dropped', () => {
  const { positions, worker, events, answer } = setUp(), next = START + 86_400_000, later = next + 60_000;
  positions.ask(START);
  answer(['low'], START, 0);
  answer(['high', 'webb', 'moon'], START, 1);
  positions.ask(next);
  positions.ask(later);
  assert.equal(worker.asked.length, 2, 'one question at a time');
  answer(['low'], next, 0);
  assert.equal(positions.startMs, START);
  assert.ok(positions.at('high', 0));
  answer(['low'], START, 5);
  assert.equal(positions.at('low', 0)[0], 0);
  answer(['high', 'webb', 'moon'], next, 1);
  assert.equal(positions.startMs, next);
  assert.ok(Math.abs(positions.at('high', 0)[1] - next / 1e9) < 0.01);
  assert.deepEqual(events, ['new', 'more', 'new']);
});

test('a worker that fails is reported once, and the last window stays', () => {
  for (const kind of ['onerror', 'onmessageerror']) {
    const { positions, worker, events, answer } = setUp();
    positions.ask(START);
    answer(['low'], START, 0);
    worker[kind]({ preventDefault() {} });
    worker[kind]({ preventDefault() {} });
    assert.deepEqual(events, ['new', 'fail']);
    assert.deepEqual([positions.state('low'), positions.state('high'), positions.failed], ['known', 'unknown', true]);
    positions.ask(START + 1);
    assert.equal(worker.asked.length, 1);
  }
  const { positions, events } = setUp({ makeWorker: () => { throw new Error('no module workers'); } });
  positions.ask(START);
  assert.deepEqual(events, ['fail']);
});
