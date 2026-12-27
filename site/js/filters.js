// Which satellites are on the globe, and the line that says so.
import { FAR, HIGH, LOW, MEDIUM } from './satellites.js';

export const newFilters = () => ({
  orbits: new Set([LOW]), kinds: new Set(), operator: '', owner: '', launched: '', history: false, lifted: false,
});

/** How many of the filters under "More filters" are set. */
export const activeCount = f => f.kinds.size + [f.operator, f.owner, f.launched, f.history, f.lifted].filter(Boolean).length;

function passes(s, f, kindsToo) {
  const [from, to] = f.launched.split(',');
  return (!kindsToo || !f.kinds.size || f.kinds.has(s.kind))
    && (!f.operator || s.operator.includes(f.operator))
    && (!f.owner || s.owner === f.owner)
    && (!f.launched || s.launchYear !== null && s.launchYear >= from && s.launchYear <= to)
    && (!f.history || s.has_history)
    && (!f.lifted || s.lifts_12_months > 0);
}

/**
 * shown: the ids to show.  perOrbit: how many pass in each orbit, ticked or not.  perKind: how many
 * there are for each purpose with the other filters on.  hasPlace(id) is false for one that can't be
 * put on the globe.
 */
export function applyFilters(satellites, f, hasPlace = () => true) {
  const shown = new Set(), perOrbit = [0, 0, 0, 0], perKind = new Map();
  for (const s of satellites) {
    if (!hasPlace(s.id)) continue;
    if (passes(s, f, false)) perKind.set(s.kind, (perKind.get(s.kind) ?? 0) + 1);
    if (!passes(s, f, true)) continue;
    perOrbit[s.group]++;
    if (f.orbits.has(s.group)) shown.add(s.id);
  }
  return { shown, perOrbit, perKind };
}

const ALONE = [n => `${n} in low orbit, below 2,000 km.`, n => `${n} in medium orbit, about 20,000 km up.`,
  n => `${n} in high orbit, going round once a day.`, n => `${n} far out, on long or distant paths.`];
const WORDS = { [LOW]: 'low', [MEDIUM]: 'medium', [HIGH]: 'high', [FAR]: 'far-out' };

/**
 * {text, offer}.  offer is null, or a way out when nothing is shown: ['widen' or 'clear', label].
 * staying names a picked satellite that the filters leave out.
 */
export function sentence(orbits, perOrbit, staying) {
  const ticked = [...orbits].sort(), sum = counts => counts.reduce((a, b) => a + b, 0);
  const n = sum(ticked.map(k => perOrbit[k])), others = sum(perOrbit) - n;
  const say = text => ({ text: staying ? `${text} ${staying} stays on screen.` : text, offer: null });
  if (!ticked.length) return say('No orbit ticked.');
  if (!n && !others) return { text: 'Nothing matches.', offer: ['clear', 'Clear filters'] };
  if (!n) {
    const where = ticked.length === 1 && ticked[0] !== FAR ? `in ${WORDS[ticked[0]]} orbit` : 'here';
    return { text: `None ${where}, but ${others} in other orbits.`, offer: ['widen', `Show ${others === 1 ? 'it' : 'them'}`] };
  }
  if (ticked.length === 1) return say(ALONE[ticked[0]](n));
  if (ticked.length === 4) return say(`${n} satellites, at every height.`);
  const words = ticked.map(k => WORDS[k]);
  return say(`${n} in ${words.slice(0, -1).join(', ')} and ${words.at(-1)} orbits.`);
}

/** The zoom to go to after an orbit is ticked or unticked, or null to stay.  fits: the zoom for each orbit. */
export function zoomForOrbits({ orbits, changed, zoom, fits }) {
  const ticked = [...orbits].sort(), farthest = ticked.at(-1);
  if (!ticked.length) return null;
  if (orbits.has(changed)) return changed !== LOW || ticked.length === 1 ? fits[changed] : null;
  const tooFarOut = zoom < fits[farthest] * 0.9, tooClose = ticked[0] !== LOW && zoom > 0.3;
  return tooFarOut || tooClose ? fits[farthest] : null;
}
