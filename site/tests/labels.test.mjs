import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeLabels, placeNames } from '../js/labels.js';

const words = { widthOf: () => 50, width: 390, floor: 86 };
const place = points => placeLabels(points, words);

test('the highest point is labelled above itself', () => {
  assert.deepEqual(place([[0, 60], [100, 24], [200, 50], [330, 80]])[0], { index: 1, x: 75, y: 15 });
});

test('and kept inside the drawing', () => {
  assert.deepEqual(place([[0, 24], [330, 80]])[0], { index: 0, x: 0, y: 15 });
  assert.equal(place([[0, 60], [10, 24], [330, 80]])[0].x, 0);
});

test('the last point is labelled beside itself', () => {
  assert.deepEqual(place([[0, 24], [330, 80]])[1], { index: 1, x: 339, y: 85 });
});

test('if the highest point is the last, or too near it, the first is labelled', () => {
  assert.deepEqual(place([[0, 80], [330, 24]])[0], { index: 0, x: 0, y: 80 - 53 * 56 / 330 - 9 }, 'above the line');
  assert.equal(place([[0, 60], [325, 24], [330, 26]])[0].index, 0);
  assert.equal(place([[0, 60], [325, 24], [330, 80]])[0].index, 1, 'the last is far enough below');
});

test('the first label goes to the left when there is room, and under the line when that is nearer', () => {
  assert.deepEqual(place([[100, 40], [330, 24]])[0], { index: 0, x: 41, y: 45 });
  assert.deepEqual(place([[0, 60], [20, 30], [40, 62], [330, 24]])[0], { index: 0, x: 0, y: 79 });
});

test('the line is looked at between its points too', () => {
  const [label] = place([[0, 70], [100, 26], [330, 24]]);        // over the label, up to x = 53, it rises to 46.68
  assert.equal(label.y, 70 - 53 * 0.44 - 9);
});

const name = (text, x, y, more) => ({ text, x, y, wide: text.length * 8, gap: 11, ...more });
const shown = names => placeNames(names, 400).map(n => n.text);

test('a name goes to the right of its dot, or to the left where the page ends', () => {
  assert.deepEqual(placeNames([name('Moon', 100, 50)], 400).map(n => n.left), [111]);
  assert.deepEqual(placeNames([name('Moon', 390, 50)], 400).map(n => n.left), [390 - 32 - 11]);
});

test('names that would lie over a more important one are left out', () => {
  assert.deepEqual(shown([name('James Webb', 390, 50, { gap: 17 }), name('Earth', 300, 54), name('Moon', 280, 47), name('Chandra', 100, 50)]), ['James Webb', 'Chandra']);
  assert.deepEqual(shown([name('James Webb', 390, 50, { gap: 17 }), name('Earth', 300, 75)]), ['James Webb', 'Earth'], 'under it there is room');
  assert.deepEqual(shown([name('A', 100, 50), name('B', 100, 50), name('C', 100, 50)]), ['A']);
});

test('nor over the dot of the picked one', () => {
  assert.deepEqual(shown([name('GPS 11', 200, 50, { gap: 17, dot: 16 }), name('SDO', 165, 55)]), ['GPS 11']);
});
