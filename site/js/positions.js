// Where everything is over 24 hours, from orbits-worker.js.  Times are minutes from startMs.

export const LAST_MIN = 1439;                   // the last minute that can be asked for
const MINUTE_MS = 60_000;
export const LEAD_MIN = 42;                     // known before the start as well, for the paths behind
const BEFORE = LEAD_MIN + 1;                    // the curve needs one more point before, and two after
const POINTS = BEFORE + LAST_MIN + 3;

const newWorker = () => new Worker(new URL('./orbits-worker.js', import.meta.url), { type: 'module' });

/**
 * satellites is the list in satellites.json, far is far.json or null.
 *   ask(startMs)       works out a new 24 hours.  The old ones stay until the new are complete
 *   at(id, minute)     [x, y, z], Earth-fixed km, or null, from -LEAD_MIN to LAST_MIN.  The Moon's
 *                      id is 'moon'
 *   state(id)          'waiting', 'known', or 'unknown' if any of its 24 hours is
 *   onChange(started)  more positions have come; started: they begin a new 24 hours
 *   onFail()           the worker has failed, once.  What it had worked out stays
 */
export function createPositions({ satellites, far, onChange, onFail, makeWorker = newWorker }) {
  let worker = null, asked = null, failed = false;
  let current = { startMs: null, tracks: new Map() }, next = null;

  function fail() {
    if (failed) return;
    failed = true;
    asked = next = null;
    worker?.terminate();
    onFail();
  }

  function receive({ ids, startMs, xyz, minutes }) {
    if (startMs + BEFORE * MINUTE_MS !== asked) return;          // the answer to an older question
    // The first window is shown as it comes, a later one only when it is complete.
    const early = current.startMs === null || current === next, started = early ? !next : true;
    next ??= { startMs: asked, tracks: new Map() };
    ids.forEach((id, i) => {
      const track = xyz.subarray(i * minutes * 3, (i + 1) * minutes * 3);
      next.tracks.set(id, isKnown(track) ? track : null);
    });
    const complete = next.tracks.size > satellites.length;      // and the Moon
    if (early || complete) current = next;
    if (complete) asked = next = null;
    if (early || complete) onChange(started);
  }

  return {
    get startMs() { return current.startMs; },
    get failed() { return failed; },

    ask(startMs) {
      if (asked !== null || failed) return;
      try {
        if (!worker) {
          worker = makeWorker();
          worker.onmessage = ({ data }) => receive(data);
          worker.onerror = worker.onmessageerror = event => { event.preventDefault?.(); fail(); };
        }
        asked = startMs;
        worker.postMessage({ satellites, far, startMs: startMs - BEFORE * MINUTE_MS, minutes: POINTS });
      } catch {
        fail();
      }
    },

    at(id, minute) {
      const track = current.tracks.get(id);
      const p = track && between(track, minute);
      return p && !Number.isNaN(p[0]) ? p : null;
    },

    state(id) {
      const track = current.tracks.get(id);
      if (track) return 'known';
      return track === null || failed ? 'unknown' : 'waiting';
    },
  };
}

// What isn't known is missing from a start or up to an end, so those two points tell.
const isKnown = track => !Number.isNaN(track[(BEFORE - 1) * 3]) && !Number.isNaN(track[track.length - 1]);

// A smooth curve (Catmull-Rom) through the points on both sides.  Point k is at minute k - BEFORE.
function between(track, minute) {
  const k = Math.min(track.length / 3 - 3, Math.floor(minute) + BEFORE), u = minute + BEFORE - k;
  return [0, 1, 2].map(axis => {
    const [a, b, c, d] = [k - 1, k, k + 1, k + 2].map(j => track[j * 3 + axis]);
    return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
  });
}
