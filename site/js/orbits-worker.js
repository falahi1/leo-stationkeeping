// Works out positions away from the page, so that it can't freeze.
//
//   const worker = new Worker(new URL('./orbits-worker.js', import.meta.url), { type: 'module' });
//   worker.onmessage = ({ data }) => ...
//   worker.postMessage({ satellites, far, startMs, minutes });
//
// satellites is the list in satellites.json, far is far.json or null.  Each request gets two
// messages: the low orbits (has_history), then the rest, James Webb among them, with the Moon last.
// Both are {ids, startMs, xyz, minutes, count}: ids[i] is the catalogue number of satellite i, or
// 'moon', and the others are as in orbits.js.
import { batches } from './orbits.js';

self.onmessage = ({ data }) => {
  for (const batch of batches(data)) self.postMessage(batch, [batch.xyz.buffer]);
};
