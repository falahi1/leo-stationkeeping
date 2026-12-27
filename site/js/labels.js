// Where words go: the two heights on the chart, so that each is plainly about its own point, and the
// names on the globe, so that none lies over another.
import { clamp } from './geometry.js';

const HALF = 8, LIFT = 9, BESIDE = 9;          // half a line of text, and the gaps above and beside a point

/**
 * points: the line of the chart as [x, y], y downwards.  widthOf(index) is how wide that point's label is,
 * width the drawing's, floor the lowest a label may be written.  Gives [label, last label], each
 * {index, x, y}: the point it is about, and where its text starts.
 *
 * The first is about the highest point.  If that is the last one, or their labels would touch, it is
 * about the first point instead.
 */
export function placeLabels(points, { widthOf, width, floor }) {
  const end = points.length - 1, last = { index: end, x: points[end][0] + BESIDE, y: points[end][1] + 5 };
  const top = points.reduce((best, p, i) => p[1] < points[best][1] ? i : best, 0), wide = widthOf(top);
  const highest = { index: top, x: clamp(points[top][0] - wide / 2, 0, width - wide), y: points[top][1] - LIFT };
  const touching = highest.x + wide + 6 > last.x && highest.y + 2 * HALF > last.y - 1;
  return [top !== end && !touching ? highest : besideFirst(points, widthOf(0), floor), last];
}

// To the left if there is room.  Otherwise over or under the line, whichever is nearer.
function besideFirst(points, wide, floor) {
  const [x, y] = points[0];
  if (x >= wide + BESIDE) return { index: 0, x: x - BESIDE - wide, y: y + 5 };
  const near = heightsBetween(points, x + wide + 3);
  const over = Math.min(...near) - LIFT, under = Math.max(...near) + LIFT + HALF;
  return { index: 0, x, y: under <= floor && under - y < y - over + HALF ? under : over };
}

// The heights of the line from its start up to x, with the one at x itself.
function heightsBetween(points, x) {
  const heights = [];
  for (let i = 0; i < points.length && points[i][0] <= x; i++) heights.push(points[i][1]);
  const [a, b] = [points[heights.length - 1], points[heights.length]];
  if (b) heights.push(a[1] + (x - a[0]) / (b[0] - a[0]) * (b[1] - a[1]));
  return heights;
}

/**
 * The names to show on the globe, given with the most important first; one that would lie over an
 * earlier one, or over an earlier one's dot, is left out.  Each is {text, x, y, wide, gap}: its dot, how
 * wide it is written and how far from the dot, and may have rise, how far above the dot, and dot, the
 * dot's radius.  Gives them back with left, where the text starts: right of the dot if the page has room.
 */
export function placeNames(names, width) {
  const taken = [], placed = [];
  for (const name of names) {
    const { x, y, wide, gap, rise = 0, dot } = name;
    const left = x + wide + gap + 6 > width ? x - wide - gap : x + gap;
    const box = [left - 2, y - rise - 9, left + wide + 2, y - rise + 11];
    if (taken.some(t => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    taken.push(box);
    if (dot) taken.push([x - dot, y - dot, x + dot, y + dot]);
    placed.push({ ...name, left });
  }
  return placed;
}
