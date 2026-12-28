// How old the orbits are.  The rest of "About this project" is in index.html, so that it is there
// even when nothing else loads.
import { msToDay } from './format.js';
import { LOW } from './satellites.js';

const OLD_DAYS = 7;

/** The middle of the days the low satellites' orbits are from, or null if there are none. */
export function orbitsDay(satellites) {
  const days = satellites.filter(sat => sat.group === LOW && sat.orbit)
    .map(sat => msToDay(Date.parse(`${sat.orbit.EPOCH.slice(0, 23)}Z`))).filter(Number.isFinite).sort((a, b) => a - b);
  return days.length ? days[(days.length - 1) >> 1] : null;
}

/** What to say when the orbits are old, or null. */
export function ageText(day, today) {
  if (day === null || today - day <= OLD_DAYS) return null;
  return `These orbits are ${Math.round(today - day)} days old, so positions are approximate.`;
}
