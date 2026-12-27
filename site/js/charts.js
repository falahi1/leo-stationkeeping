// The two small charts on the details card, both drawn in the same place: the tracked height over the
// last year (or the dates being played), and for higher orbits how far out it is.
import { svg, tag } from './dom.js';
import { longDate, monthYear, shortDate } from './format.js';
import { heightAt } from './heights.js';
import { placeLabels } from './labels.js';

const WIDTH = 390, TOP = 24, TALL = 56, FLOOR = 96;     // in the units of the drawing
const TICKS = [['ISS', 417, 'below', 'start'], ['GPS', 20_190, 'below', 'middle'], ['TV satellites', 35_786, 'above', 'middle'],
  ['Moon', 384_400, 'below', 'middle'], ['Webb', 1.69e6, 'above', 'end']];

// How wide a height is written, at the most: 14px digits, a point and " km".
const widthOf = text => text.replace(/\D/g, '').length * 9 + (text.includes('.') ? 4 : 0) + 25;

export function createChart(drawing, caption) {
  let marker = null;            // {show(day), hide()} once heights are drawn

  const say = (label, text) => {
    if (caption.textContent !== `${label} ${text}`) caption.replaceChildren(...text ? [tag(label), ` ${text}`] : []);
  };
  function frame(height, label, ...children) {
    drawing.setAttribute('viewBox', `0 0 ${WIDTH} ${height}`);
    drawing.setAttribute('aria-label', label);
    drawing.replaceChildren(...children);
    drawing.removeAttribute('hidden');
    drawing.classList.remove('replaying');
    drawing.onpointermove = drawing.onpointerdown = drawing.onpointerleave = marker = null;
  }
  const axis = (from, to, right, words) => [
    svg('line', { class: 'axis', x1: 0, x2: right, y1: FLOOR, y2: FLOOR }),
    svg('text', { x: 0, y: 113 }, words(from)), svg('text', { x: right, y: 113, 'text-anchor': 'end' }, words(to))];

  return {
    hide() {
      drawing.setAttribute('hidden', '');
      say('', '');
    },

    /** The empty frame, while the heights are on their way. */
    wait({ from, to, text }) {
      frame(118, 'Height, loading', ...axis(from, to, 330, monthYear));
      say('Real', text);
    },

    /**
     * piece as cut() gives it.  from and to are the days at the ends of the axis, text the caption.
     * replaying: only what has been played so far is drawn in full, up to the day given to mark().
     */
    heights({ name, piece, from, to, text, replaying = false }) {
      const { t, h, lifts } = piece, most = Math.max(...h), least = Math.min(...h), extra = Math.max(0, 1 - (most - least)) / 2;
      const high = most + extra, low = least - extra, digits = high - low < 3 ? 1 : 0, right = most - least < 3 ? 316 : 330;
      const x = day => (day - from) / (to - from) * right, y = height => TOP + (high - height) / (high - low) * TALL;
      const km = height => `${height.toFixed(digits)} km`;
      const words = !replaying ? monthYear : to - from < 100 ? day => shortDate(day) : monthYear;
      const path = `M${t.map((day, i) => `${x(day).toFixed(1)} ${y(h[i]).toFixed(1)}`).join('L')}`;
      const labels = placeLabels(t.map((day, i) => [x(day), y(h[i])]), { widthOf: i => widthOf(km(h[i])), width: WIDTH, floor: 86 });

      const clip = svg('rect', { y: 0, width: 0, height: 118 });
      const line = svg('line', { y1: 16, y2: FLOOR }), dot = svg('circle', { r: 4 });
      const pointer = svg('g', { class: 'marker', visibility: 'hidden' }, line, dot);
      frame(118, `${name} height from ${longDate(t[0])} to ${longDate(t.at(-1))}, ${km(h[0])} to ${km(h.at(-1))}`,
        ...axis(from, to, right, words),
        ...lifts.map(day => svg('path', { class: lifts.length > 50 ? 'lift many' : 'lift', d: `M${x(day).toFixed(1)} 89v7` })),
        svg('path', { class: 'line', d: path }),
        svg('circle', { class: 'dot', cx: x(t.at(-1)), cy: y(h.at(-1)), r: 3.5 }),
        ...labels.map(({ index, x: left, y: base }, i) => svg('text', { class: i ? 'height latest' : 'height', x: left, y: base }, km(h[index]))),
        svg('clipPath', { id: 'played' }, clip),
        svg('path', { class: 'line played', d: path, 'clip-path': 'url(#played)' }),
        pointer, svg('rect', { width: WIDTH, height: 100, fill: 'transparent' }));
      drawing.classList.toggle('replaying', replaying);
      say('Real', text);

      marker = {
        show(day) {
          const at = x(day);
          pointer.setAttribute('visibility', 'visible');
          for (const [node, name_, value] of [[line, 'x1', at], [line, 'x2', at], [dot, 'cx', at], [dot, 'cy', y(heightAt(piece, day))],
            [clip, 'width', Math.max(0, at)]]) node.setAttribute(name_, value);
        },
      };
      if (replaying) return;
      drawing.onpointermove = drawing.onpointerdown = event => {
        const box = drawing.getBoundingClientRect(), across = (event.clientX - box.left) / box.width * WIDTH / right;
        const day = Math.min(t.at(-1), Math.max(t[0], from + across * (to - from)));
        marker.show(day);
        say('Real', `${longDate(day)}: ${km(heightAt(piece, day))} up`);
      };
      drawing.onpointerleave = () => {
        pointer.setAttribute('visibility', 'hidden');
        say('Real', text);
      };
    },
    mark(day) { marker?.show(day); },

    /** Draw the line from left to right once. */
    unroll() {
      const line = drawing.querySelector('.line');
      line.setAttribute('pathLength', 1);
      line.animate([{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }],
        { duration: 900, easing: 'cubic-bezier(.3, 0, .1, 1)' });
    },

    /** scale: {low, high, about} in km, as describe() gives it. */
    distance({ low, high, about }, label) {
      const x = km => 6 + (Math.log10(km) - 2.3) / 4.1 * 366, line = 58;        // each quarter is about ten times farther
      frame(92, label,
        svg('line', { class: 'scale', x1: 0, x2: 378, y1: line, y2: line }),
        ...low ? [svg('line', { class: 'span', x1: x(low), x2: x(high), y1: line, y2: line })] : [],
        ...TICKS.flatMap(([name, km, side, anchor]) => [svg('path', { class: 'tick', d: `M${x(km)} ${side === 'below' ? line : line - 7}v7` }),
          svg('text', { x: x(km), y: side === 'below' ? 84 : 42, 'text-anchor': anchor }, name)]),
        ...low ? [] : [svg('circle', { class: 'dot', cx: x(high), cy: line, r: 7, stroke: '#fff', 'stroke-width': 2 })]);
      say('Calculated', `${about ? 'Roughly how' : 'How'} far out it is. Each quarter of the line is about ten times farther.`);
    },
  };
}
