// Draws the simulator's chart.  simplot.js works out where everything goes.
import { svg } from './dom.js';
import { heightAt } from './heights.js';
import { plot } from './simplot.js';

const TAP_PX = 26;                      // how near a lift a click must be
const NARROW = 500;

const path = (points, className) => svg('path', { class: className, d: `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}` });

/** box is the element to draw in.  onDot(index) is called when a lift on the chart is clicked. */
export function createSimChart(box, { onDot }) {
  let result = null, shape = null, clip = null, tip = null, atEnd = [], outMark = null, progress = 1;

  function frame({ width, left, right, top, bottom, xTicks, yTicks, now }, nowText) {
    const nodes = yTicks.flatMap(({ km, y }) => [svg('line', { class: 'grid', x1: left, x2: right, y1: y, y2: y }),
      svg('text', { x: left - 8, y: y + 5, 'text-anchor': 'end' }, `${km}`)]);
    nodes.push(...xTicks.map(({ x, text, anchor }) => svg('text', { x, y: bottom + 22, 'text-anchor': anchor }, text)));
    if (now) {
      const atRight = now.x > width - 90;
      nodes.push(svg('line', { class: 'now', x1: now.x, x2: now.x, y1: top, y2: bottom }),
        svg('text', { x: now.x + (atRight ? -6 : 6), y: bottom - 8, 'text-anchor': atRight ? 'end' : 'start' }, nowText));
    }
    return nodes;
  }

  function fuelOutMark({ fuelOut, right, bottom, width }) {
    const narrow = width < NARROW, words = narrow ? 'Too little fuel' : `Not enough fuel to lift ${result.run.lifts.length ? 'again' : 'it'}`;
    const before = fuelOut.x > right - (narrow ? 115 : 215), low = fuelOut.y + 24 > bottom;     // room for the words
    return svg('g', {}, svg('circle', { class: 'fuel-out', cx: fuelOut.x, cy: fuelOut.y, r: 6 }),
      svg('text', { class: 'strong', x: fuelOut.x + (before ? -11 : 11), y: fuelOut.y + (low ? -12 : 24), 'text-anchor': before ? 'end' : 'start' }, words));
  }

  function show() {
    const day = shape.from + progress * (shape.to - shape.from), done = progress >= 1;
    clip.setAttribute('width', done ? shape.width : Math.max(0, shape.x(day)));
    for (const node of atEnd) node.setAttribute('visibility', done ? 'visible' : 'hidden');
    outMark?.setAttribute('visibility', shape.fuelOut.day <= day ? 'visible' : 'hidden');
    const part = result.more && day > result.more.t[0] ? result.more : result.run;
    const shown = !done && day >= part.t[0];
    tip.setAttribute('visibility', shown ? 'visible' : 'hidden');
    if (!shown) return;
    tip.setAttribute('cx', shape.x(Math.min(day, part.t.at(-1))));
    tip.setAttribute('cy', shape.y(heightAt(part, day)));
  }

  return {
    /** nowText is the word at the line between the past and the future.  picked is the lift shown up close, or null. */
    draw(next, { nowText, picked }) {
      result = next;
      shape = plot(result, Math.max(240, Math.min(725, box.clientWidth || 725)));
      clip = svg('rect', { x: 0, y: -10, height: shape.height + 10 });
      tip = svg('circle', { class: 'tip-dot', r: 6 });
      atEnd = shape.dots.map(([x, y], i) => svg('circle', { class: i === picked ? 'lift-dot picked' : 'lift-dot', cx: x, cy: y, r: i === picked ? 6 : 3.6 }));
      outMark = shape.fuelOut && fuelOutMark(shape);
      box.replaceChildren(svg('svg', { viewBox: `0 0 ${shape.width} ${shape.height}`, role: 'img', 'aria-label': shape.label },
        ...frame(shape, nowText), svg('clipPath', { id: 'run-so-far' }, clip),
        svg('g', { 'clip-path': 'url(#run-so-far)' },
          ...shape.tracked ? [path(shape.tracked, result.real ? 'tracked wide' : 'tracked')] : [], ...shape.runs.map(run => path(run, 'model'))),
        ...atEnd, tip, ...outMark ? [outMark] : []));
      box.classList.toggle('pickable', shape.dots.length > 0);
      show();
    },
    /** How much of it is drawn, from 0 to 1. */
    setProgress(value) {
      progress = value;
      if (shape) show();
    },
    /** The part of the chart that is before a run into the future. */
    get start() { return shape.now ? (shape.now.day - shape.from) / (shape.to - shape.from) : 0; },
    /** The day drawn up to. */
    get day() { return shape.from + progress * (shape.to - shape.from); },
    click(event) {
      if (!shape?.dots.length || progress < 1) return;
      const bounds = box.firstChild.getBoundingClientRect(), x = (event.clientX - bounds.left) / bounds.width * shape.width;
      const gaps = shape.dots.map(dot => Math.abs(dot[0] - x)), nearest = gaps.indexOf(Math.min(...gaps));
      if (gaps[nearest] < TAP_PX) onDot(nearest);
    },
  };
}
