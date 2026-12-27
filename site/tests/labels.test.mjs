import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeLabels } from '../js/labels.js';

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
