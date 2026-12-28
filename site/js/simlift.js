// One lift up close: the path between the two orbits, and its burns.
import { $, el, setText, svg } from './dom.js';
import { count, longDate, unbroken } from './format.js';
import { burns } from './sim.js';

// Sizes in the drawing.  Real lifts change the orbit by well under 1%, so they are stretched.
const EARTH = 40, LOW_ORBIT = 62, TOP_BY_HOHMANN = 104, TOP_BY_BIELLIPTIC = 88, FAR_POINT = 122;

/** Half an ellipse from radius a on one side to radius b on the other, with the Earth at a focus.  side is 1 or -1. */
function halfEllipse(a, b, side) {
  const axis = (a + b) / 2, e = (b - a) / (b + a), points = [];
  for (let i = 0; i <= 60; i++) {
    const angle = Math.PI * i / 60, r = axis * (1 - e * e) / (1 + e * Math.cos(angle));
    points.push(`${(r * Math.cos(angle)).toFixed(1)} ${(-side * r * Math.sin(angle)).toFixed(1)}`);
  }
  return svg('path', { class: 'transfer', d: `M${points.join('L')}` });
}
const burnMark = (x, number) => [svg('circle', { class: 'burn', cx: x, r: 10 }), svg('text', { class: 'burn-number', x, y: 5, 'text-anchor': 'middle' }, `${number}`)];

function drawing(threeBurns) {
  const top = threeBurns ? TOP_BY_BIELLIPTIC : TOP_BY_HOHMANN;
  const transfer = threeBurns
    ? [halfEllipse(LOW_ORBIT, FAR_POINT, 1), halfEllipse(top, FAR_POINT, -1), ...burnMark(LOW_ORBIT, 1), ...burnMark(-FAR_POINT, 2), ...burnMark(top + 5, 3)]
    : [halfEllipse(LOW_ORBIT, top, 1), ...burnMark(LOW_ORBIT, 1), ...burnMark(-top, 2)];
  return svg('svg', { viewBox: '-136 -128 272 256', role: 'img',
    'aria-label': `${threeBurns ? 'Bi-elliptic' : 'Hohmann'} transfer from the lower orbit to the higher one, with ${threeBurns ? 'three' : 'two'} burns` },
  svg('circle', { class: 'earth-disc', r: EARTH }), svg('text', { y: 5, 'text-anchor': 'middle' }, 'Earth'),
  svg('circle', { class: 'old-orbit', r: LOW_ORBIT }), svg('circle', { class: 'new-orbit', r: top }), ...transfer);
}

/** Shows lift number index of lifts, as runSim gives them. */
export function showLift(lifts, index, beyondKm) {
  const [day, from, to, push] = lifts[index], threeBurns = beyondKm !== null, { dv, minutes } = burns(from, to, beyondKm);
  const km = height => `${height.toFixed(1)} km`, mps = value => `${Math.abs(value).toFixed(2)} m/s`;
  const steps = threeBurns
    ? [`Speed up to climb to ${km(to + beyondKm)}`, `At the top, speed up to raise the low side to ${km(to)}`, `Slow down to settle at ${km(to)}`]
    : [`Speed up to climb to ${km(to)}`, 'Speed up again to stay there'];
  $('lift-drawing').replaceChildren(drawing(threeBurns));
  setText($('lift-title'), `${longDate(day)}: ${from.toFixed(1)} to ${km(to)}`);
  $('lift-burns').replaceChildren(...steps.map((words, i) => el('li', {}, el('span', {}, unbroken(words)), el('b', {}, mps(dv[i])))),
    el('li', { class: 'total' }, el('span', {}, `In all, over ${Math.round(minutes)} minutes`), el('b', {}, mps(push))));
  setText($('lift-count'), `Lift ${count(index + 1)} of ${count(lifts.length)}`);
  setText($('lift-compare'), threeBurns ? unbroken(`Hohmann does the same lift for ${mps(burns(from, to).dv.reduce((sum, v) => sum + v, 0))}. Bi-elliptic only pays off when the new orbit is about 12 times wider or more. These lifts widen it by less than 1%.`) : '');
}
