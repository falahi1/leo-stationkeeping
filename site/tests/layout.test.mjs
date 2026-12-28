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

// The canvas in a window: the page keeps 15 px for the scrollbar, and is 1000 px high at the most.
const inWindow = (window, tall) => {
  const width = window - 15, height = Math.max(660, Math.min(1000, tall));
  return { width, height, ...placeEarth({ width, height, panelEnd: Math.max(24, (width - 1320) / 2 + 24) + 400 }) };
};

test('a whole orbit and its dot fit beside the panel at every width, and never change size suddenly', () => {
  for (const tall of [660, 768, 800, 900, 1000]) {
    let before = null;
    for (let window = 901; window <= 1920; window++) {
      const { width, radius, liveSpot, orbitShare } = inWindow(window, tall), orbit = orbitShare * radius;
      assert.ok(liveSpot[0] + orbit + 16 <= width + 1e-9, `right edge at ${window} x ${tall}`);
      assert.ok(orbitShare <= 0.84 && orbit > 100);
      if (before !== null) assert.ok(Math.abs(orbit - before) < 1.5, `from ${before} to ${orbit} at ${window} x ${tall}`);
      before = orbit;
    }
  }
});

test('where there is room, an orbit is as large as it always was', () => {
  for (const [window, tall] of [[1279, 800], [1280, 800], [1294, 800], [1296, 800], [1280, 768], [1366, 768], [1440, 900], [1920, 1080]]) {
    assert.equal(inWindow(window, tall).orbitShare, 0.84, `${window} x ${tall}`);
  }
  assert.equal(placeEarth({ width: 375, height: 375, panelEnd: null }).orbitShare, 0.84);
});
