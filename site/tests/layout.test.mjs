import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeEarth } from '../js/layout.js';

test('beside the panel the Earth clears it, and a replay fits above the bar', () => {
  for (const [width, height] of [[1280, 800], [1000, 700], [1920, 1080]]) {
    const { radius, liveSpot, replaySpot, replayZoom } = placeEarth({ width, height, panelEnd: 424 });
    assert.ok(liveSpot[0] - radius > 424);
    const ring = 1.28 * radius * replayZoom;
    assert.ok(replaySpot[0] - ring > 424 && replaySpot[0] + ring < width);
    assert.ok(replaySpot[1] - ring > 0 && replaySpot[1] + ring < height - 150);
  }
});

test('on a phone it is in the middle and inside the edges', () => {
  const { radius, liveSpot, replaySpot, replayZoom } = placeEarth({ width: 375, height: 375, panelEnd: null });
  assert.deepEqual([liveSpot, replaySpot], [[187.5, 187.5], [187.5, 187.5]]);
  assert.ok(radius < 187.5 && 1.28 * radius * replayZoom < 187.5);
});
