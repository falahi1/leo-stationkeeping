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

// What a whole orbit takes at its own zoom: 0.84 Earth radii at zoom 1, or less where there is less room.
test('a whole orbit fits beside the panel, above the bar, at every width', () => {
  for (const height of [660, 768, 800, 900, 1000]) for (let width = 901; width <= 1920; width += 13) {
    const panelEnd = Math.max(24, (width - 1320) / 2 + 24) + 400, { radius, liveSpot, orbitShare } = placeEarth({ width, height, panelEnd });
    const orbit = orbitShare * radius;
    assert.ok(liveSpot[0] + orbit + 16 <= width + 1e-9, `right edge at ${width} x ${height}`);
    assert.ok(liveSpot[0] - orbit - 16 > panelEnd, `panel at ${width} x ${height}`);
    assert.ok(liveSpot[1] - orbit > 16);
    if (width < 1280) assert.ok(liveSpot[1] + orbit + 16 <= height - 110 + 1e-9, `bar at ${width} x ${height}`);
    assert.ok(orbit > 100);
  }
});

test('where there was room already, nothing changes', () => {
  for (const [width, height, panelEnd] of [[1280, 800, 424], [1366, 768, 447], [1440, 900, 484], [1920, 1080, 724]]) {
    assert.equal(placeEarth({ width, height: Math.min(1000, height), panelEnd }).orbitShare, 0.84);
  }
  assert.equal(placeEarth({ width: 375, height: 375, panelEnd: null }).orbitShare, 0.84);
});
