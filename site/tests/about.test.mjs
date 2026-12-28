import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ageText, orbitsDay } from '../js/about.js';
import { HIGH, LOW } from '../js/satellites.js';

const at = (EPOCH, group = LOW) => ({ group, orbit: { EPOCH } });

test('the date of the orbits is the middle one of the low satellites', () => {
  const day = orbitsDay([at('2026-12-26T12:00:00'), at('2026-12-27T00:00:00.123456'), at('2026-12-20T00:00:00'), at('2026-01-01T00:00:00', HIGH),
    { group: LOW, orbit: null }]);
  assert.equal(day, 359.5);
  assert.equal(orbitsDay([]), null);
});

test('orbits over a week old are said to be', () => {
  assert.equal(ageText(359.5, 360), null);
  assert.equal(ageText(359.5, 366.4), null);
  assert.equal(ageText(359.5, 367), 'These orbits are 8 days old, so positions are approximate.');
  assert.equal(ageText(359.5, 420), 'These orbits are 61 days old, so positions are approximate.');
  assert.equal(ageText(null, 420), null);
});
