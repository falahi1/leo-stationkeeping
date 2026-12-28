import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeCount, applyFilters, newFilters, sentence, zoomForOrbits } from '../js/filters.js';

const sat = (id, group, more) => ({ id, group, kind: 'Science', operator: 'C', owner: 'US', launchYear: 2015, has_history: false, lifts_12_months: 0, ...more });
const list = [
  sat('a', 0, { kind: 'Earth imaging', operator: 'B', owner: 'ARGN', launchYear: 2022, has_history: true, lifts_12_months: 3 }),
  sat('b', 0, { has_history: true, launchYear: 1998 }), sat('c', 1, { kind: 'Navigation', operator: 'D' }),
  sat('d', 2, { operator: 'CB', launchYear: 2009 }), sat('e', 3, { launchYear: null }),
];
const apply = changes => applyFilters(list, { ...newFilters(), ...changes });
const ids = found => [...found.shown].join('');
const every = new Set([0, 1, 2, 3]);

test('low orbit only to begin with', () => {
  const found = apply({});
  assert.equal(ids(found), 'ab');
  assert.deepEqual(found.perOrbit, [2, 1, 1, 1]);
  assert.equal(activeCount(newFilters()), 0);
});

test('each filter', () => {
  const shown = changes => ids(apply({ orbits: every, ...changes }));
  assert.equal(shown({ kinds: new Set(['Navigation', 'Earth imaging']) }), 'ac');
  assert.equal(shown({ operator: 'B' }), 'ad');
  assert.equal(shown({ operator: 'C' }), 'bde');
  assert.equal(shown({ owner: 'ARGN' }), 'a');
  assert.equal(shown({ launched: '2020,2099' }), 'a');
  assert.equal(shown({ launched: '1900,1999' }), 'b');
  assert.equal(shown({ history: true }), 'ab');
  assert.equal(shown({ lifted: true }), 'a');
  assert.equal(shown({ history: true, operator: 'D' }), '');
});

test('the counts beside the purposes leave out the purpose filter itself', () => {
  const found = apply({ orbits: every, kinds: new Set(['Navigation']), operator: 'C' });
  assert.deepEqual([ids(found), found.perKind.get('Science'), found.perKind.get('Navigation') ?? 0], ['', 3, 0]);
  assert.equal(activeCount({ ...newFilters(), kinds: new Set(['x', 'y']), owner: 'US', lifted: true }), 4);
});

test('what has no position is not counted as shown', () => {
  const found = applyFilters(list, { ...newFilters(), orbits: every }, id => id !== 'e');
  assert.equal(ids(found), 'abcd');
  assert.deepEqual(found.perOrbit, [2, 1, 1, 0]);
});

const say = (orbits, perOrbit, picked) => sentence(new Set(orbits), perOrbit, picked);
test('one line says what is on the globe', () => {
  assert.equal(say([0], [253, 32, 548, 3]).text, '253 in low orbit, below 2,000 km.');
  assert.equal(say([1], [253, 32, 548, 3]).text, '32 in medium orbit, about 20,000 km up.');
  assert.equal(say([0, 3], [253, 32, 548, 3]).text, '256 in low and far-out orbits.');
  assert.equal(say([2, 0, 1], [253, 32, 548, 3]).text, '833 in low, medium and high orbits.');
  assert.equal(say([0, 1, 2, 3], [253, 32, 548, 3]).text, '836 satellites, at every height.');
  assert.equal(say([], [1, 1, 1, 1], 'ISS').text, 'No orbit ticked. ISS stays on screen.');
  assert.equal(say([1], [1, 1, 1, 1], 'ISS').text, '1 in medium orbit, about 20,000 km up. ISS stays on screen.');
});

test('and offers a way out when nothing matches', () => {
  assert.deepEqual(say([0], [0, 0, 1, 0]), { text: 'None in low orbit, but 1 in other orbits.', offer: ['widen', 'Show it'] });
  assert.deepEqual(say([0, 1], [0, 0, 4, 2]), { text: 'None here, but 6 in other orbits.', offer: ['widen', 'Show them'] });
  assert.deepEqual(say([0], [0, 0, 0, 0]), { text: 'Nothing matches.', offer: ['clear', 'Clear filters'] });
});

const FIT = [1, 0.2, 0.127, 0.04];
test('ticking an orbit zooms out until it fits, and unticking zooms back in when that helps', () => {
  assert.equal(zoomForOrbits({ orbits: new Set([0, 2]), changed: 2, zoom: 1, fits: FIT }), 0.127);
  assert.equal(zoomForOrbits({ orbits: new Set([0, 2]), changed: 0, zoom: 0.127, fits: FIT }), null);
  assert.equal(zoomForOrbits({ orbits: new Set([0]), changed: 0, zoom: 0.5, fits: FIT }), 1);
  assert.equal(zoomForOrbits({ orbits: new Set([0]), changed: 2, zoom: 0.127, fits: FIT }), 1);
  assert.equal(zoomForOrbits({ orbits: new Set([2]), changed: 0, zoom: 1, fits: FIT }), 0.127);
  assert.equal(zoomForOrbits({ orbits: new Set([0, 1]), changed: 2, zoom: 0.5, fits: FIT }), null);
  assert.equal(zoomForOrbits({ orbits: new Set(), changed: 0, zoom: 1, fits: FIT }), null);
});
