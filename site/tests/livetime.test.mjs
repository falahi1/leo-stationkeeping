import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LiveTime } from '../js/livetime.js';

const START = 1_800_000_000_000, MINUTE = 60_000;

function setUp(options) {
  const clock = { ms: START }, time = new LiveTime({ startMs: START, running: true, now: () => clock.ms, ...options });
  const run = minutes => { clock.ms += minutes * MINUTE; return time.advance(minutes * MINUTE); };
  for (let i = 0; i < 200; i++) time.advance(16);       // let it reach its speed
  time.minute = 0;
  return { clock, time, run };
}

test('starts at the moment the page opened, 60 times faster', () => {
  const { time, run } = setUp();
  assert.equal(time.minute, 0);
  run(1);
  assert.ok(Math.abs(time.minute - 60) < 1);
  assert.equal(time.live, false);
});

test('goes back to the start after 24 hours, while those hours last', () => {
  const { time, run } = setUp();
  assert.equal(run(24), 'lap');
  assert.equal(time.minute, 0);
});

test('Live is real time at real speed, and slides back when the slider moves it', () => {
  const { time, clock, run } = setUp();
  clock.ms += 90 * MINUTE;
  assert.equal(time.goLive(), null);
  assert.deepEqual([time.minute, time.speed, time.running, time.live], [90, 1, true, true]);
  run(30);
  assert.ok(time.live);
  time.seek(500);
  assert.deepEqual([time.minute, time.speed, time.live], [500, 60, false]);
});

test('a new window is asked for only when the old one is over', () => {
  const { time, clock, run } = setUp();
  time.goLive();
  assert.equal(run(1438), null);
  assert.equal(run(2), 'over');
  assert.equal(time.minute, 1439);
  assert.equal(time.advance(16), 'over', 'waits at the end for the answer');
  time.setWindow(clock.ms - 0.1 * MINUTE);
  assert.ok(Math.abs(time.minute - 0.1) < 1e-6 && time.live);
  assert.equal(run(1), null);
});

test('coming back to a tab a day later also asks, at any speed or from Live', () => {
  const fast = setUp();
  assert.equal(fast.run(2000), 'over');
  const paused = setUp();
  paused.time.running = false;
  paused.clock.ms += 2000 * MINUTE;
  assert.equal(paused.time.advance(0), null);
  assert.equal(paused.time.goLive(), 'over');
  paused.time.setWindow(paused.clock.ms);
  assert.deepEqual([paused.time.minute, paused.time.live], [0, true]);
});

test('if no new window can be had, Live ends and the rest goes round', () => {
  const { time, clock, run } = setUp();
  time.renewable = false;
  assert.equal(time.canGoLive, true);
  assert.equal(run(2000), 'lap');
  assert.equal(time.canGoLive, false);
  time.speed = 1;
  time.minute = 1438.9;
  clock.ms += MINUTE;
  assert.equal(time.advance(MINUTE), 'lap');
});

test('stops smoothly when paused or held, but never holds real time', () => {
  const { time, clock } = setUp();
  for (let i = 0; i < 200; i++) time.advance(16, { held: true });
  const minute = time.minute;
  time.advance(1000, { held: true });
  assert.equal(time.minute, minute);
  time.goLive();
  clock.ms += MINUTE;
  time.advance(MINUTE, { held: true });
  assert.equal(time.minute, 1);
});

test('Live keeps to the clock, whatever frames are missed', () => {
  const { time, clock } = setUp();
  time.goLive();
  clock.ms += 75 * 1000;                                // scrolled away, or a replay: nothing is advanced
  assert.deepEqual([time.minute, time.live], [1.25, true]);
  assert.equal(time.advance(16), null);
  assert.deepEqual([time.minute, time.ms, time.live], [1.25, clock.ms, true]);
  clock.ms += 60 * MINUTE;                              // asleep
  time.advance(16);
  assert.equal(time.ms, clock.ms);
  clock.ms -= 0.5 * MINUTE;                             // the clock is put right
  time.advance(16);
  assert.deepEqual([time.ms, time.live], [clock.ms, true]);
  clock.ms = START - MINUTE;
  time.advance(16);
  assert.deepEqual([time.minute, time.live], [0, true]);
  clock.ms = START + 1500 * MINUTE;                     // past the end
  assert.deepEqual([time.minute, time.advance(16), time.live], [1439, 'over', true]);
  time.setWindow(clock.ms);
  clock.ms += MINUTE;
  assert.deepEqual([time.minute, time.advance(16), time.live], [1, null, true]);
});

test('pausing, another speed or the slider ends Live', () => {
  for (const end of [time => { time.running = false; }, time => { time.speed = 10; }, time => time.seek(700)]) {
    const { time, clock } = setUp();
    time.goLive();
    clock.ms += 5 * MINUTE;
    const before = time.minute;
    end(time);
    assert.equal(time.live, false);
    if (time.minute !== 700) assert.equal(time.minute, before, 'it stays where it was');
    clock.ms += 5 * MINUTE;
    time.running = true;
    time.speed = 1;
    assert.equal(time.live, false);
  }
});

test('Live that can go no further ends', () => {
  const { time, clock } = setUp();
  time.goLive();
  time.renewable = false;
  clock.ms += 1500 * MINUTE;
  assert.deepEqual([time.advance(16), time.minute, time.live], ['lap', 0, false]);
});

test('moved to the end by hand, it stays there while paused', () => {
  const { time, clock } = setUp();
  time.running = false;
  for (let i = 0; i < 200; i++) time.advance(16);
  time.seek(1439);
  for (let i = 0; i < 50; i++) assert.equal(time.advance(16), null);
  assert.equal(time.minute, 1439);
  clock.ms += 2000 * MINUTE;                            // also when the 24 hours are over
  assert.deepEqual([time.advance(16), time.minute], [null, 1439]);
  time.running = true;
  time.renewable = false;
  assert.deepEqual([time.advance(16), time.minute], ['lap', 0], 'Play goes on from the start');
});

test('pausing just before the end does not go past it', () => {
  const { time } = setUp();
  time.seek(1438.99);
  time.running = false;
  assert.equal(time.advance(MINUTE), null);
  assert.equal(time.minute, 1439);
});

test('while playing it goes on from the end only when the slider is let go', () => {
  const { time } = setUp();
  time.grabbed = true;
  time.seek(1439);
  for (let i = 0; i < 50; i++) assert.equal(time.advance(16), null);
  assert.equal(time.minute, 1439);
  time.grabbed = false;
  assert.deepEqual([time.advance(16), time.minute], ['lap', 0]);
});
