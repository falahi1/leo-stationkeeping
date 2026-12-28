// Where everything goes in the simulator's chart, in pixels.  Only sums: simchart.js draws it.
import { longMonth, monthYear, msToDay, shortDate, shortMonth, yearOf } from './format.js';
import { cut } from './heights.js';

const LEFT = 44, RIGHT = 10, TOP = 10, NARROW = 500;
const BEFORE_DAYS = 365;                // tracking shown before a run that starts today
const TICK_GAP = 62;                    // least room for a date
const YEARS_ONLY_DAYS = 1240;           // on a longer axis the month is left out
const MOST_DOTS = 60;                   // more lifts than this would run together

/**
 * result as in simcase.js, width in pixels.  Gives {width, height, bottom, left, right, xTicks, yTicks,
 * tracked, runs, dots, fuelOut, now, x(day), label}.  Lines are lists of [x, y]; those not there are null.
 * fuelOut.again: whether any lift was made before the fuel ran out.
 */
export function plot(result, width) {
  const { settings, run, future, more } = result, { history, startDay, endDay } = settings;
  const bottom = width < NARROW ? 200 : 250, right = width - RIGHT;
  const from = future && history ? Math.max(history.t[0], startDay - BEFORE_DAYS) : startDay;
  const to = Math.max(future ? startDay + 60 : endDay, (more ?? run).t.at(-1));
  const tracked = history && (future ? cut(history, from, startDay) : history), parts = more ? [run, more] : [run];

  const heights = [...parts, ...tracked ? [tracked] : []].flatMap(({ h }) => [lowest(h), highest(h)]);
  const least = Math.min(...heights), most = Math.max(...heights), span = Math.max(4, most - least);
  const step = [1, 2, 5, 10, 20, 50, 100].find(size => span / size <= 5.5) ?? 200;
  const low = Math.floor((least - span * 0.03) / step) * step, high = Math.ceil((most + span * 0.03) / step) * step;
  const x = day => LEFT + (day - from) / (to - from) * (right - LEFT), y = km => bottom - (km - low) / (high - low) * (bottom - TOP);
  const line = ({ t, h }) => thin(t.map((day, i) => [x(day), y(h[i])]));
  const yTicks = [];
  for (let km = low; km <= high; km += step) yTicks.push({ km, y: y(km) });

  const out = parts.find(part => part.fuelOut !== null), nowDay = future ? startDay : endDay;
  const ends = ({ t, h }) => `from ${Math.round(h[0])} km in ${longMonth(t[0])} to ${Math.round(h.at(-1))} km in ${longMonth(t.at(-1))}`;
  return {
    width, height: bottom + 28, top: TOP, bottom, left: LEFT, right, x, y,
    xTicks: dateTicks(from, to, right - LEFT).map(tick => ({ ...tick, x: x(tick.day) })), yTicks,
    tracked: tracked && line(tracked), runs: parts.map(line),
    dots: more || run.lifts.length >= MOST_DOTS ? [] : run.lifts.map(([day, , km]) => [x(day), y(km)]),
    fuelOut: out ? { day: out.fuelOut, again: parts.some(part => part.lifts.length > 0), x: x(out.fuelOut), y: y(out.h[out.t.findLastIndex(t => t <= out.fuelOut)]) } : null,
    now: more || future && tracked ? { day: nowDay, x: x(nowDay) } : null,
    from, to,
    label: `Height over time. ${tracked ? `Tracked: ${ends(tracked)}. ` : ''}${settings.sat && result.real ? 'My model' : 'Your run'}: ${ends({ t: [run.t[0], (more ?? run).t.at(-1)], h: [run.h[0], (more ?? run).h.at(-1)] })}.`,
  };
}

const lowest = values => values.reduce((a, b) => Math.min(a, b)), highest = values => values.reduce((a, b) => Math.max(a, b));

/**
 * Leaves out points that wouldn't show.  Of the points in one column of pixels it keeps the first, the
 * lowest, the highest and the last, so the line looks the same however many there are.
 */
export function thin(points) {
  const kept = [];
  for (let start = 0; start < points.length;) {
    const column = Math.floor(points[start][0]);
    let end = start, top = start, bottom = start;
    while (end + 1 < points.length && Math.floor(points[end + 1][0]) === column) {
      end++;
      if (points[end][1] < points[top][1]) top = end;
      if (points[end][1] > points[bottom][1]) bottom = end;
    }
    for (const i of new Set([start, top, bottom, end].sort((a, b) => a - b))) kept.push(points[i]);
    start = end + 1;
  }
  return kept;
}

/** Dates for the axis, as {day, text, anchor}: months or years apart, or for a few weeks just both ends. */
export function dateTicks(from, to, width) {
  const dayWidth = width / (to - from), ticks = [];
  const months = [1, 3, 6, 12, 24].find(size => size * 30.4 * dayWidth >= TICK_GAP) ?? 48;
  for (let i = 0; ; i++) {
    const day = msToDay(Date.UTC(yearOf(from), i * months));
    if (day > to) break;
    if (day < from || (to - day) * dayWidth < 12) continue;
    const isJanuary = i * months % 12 === 0;
    let text = isJanuary || !ticks.length ? monthYear(day) : shortMonth(day);
    if (months >= 12 && to - from > YEARS_ONLY_DAYS) text = `${yearOf(day)}`;
    ticks.push({ day, text, anchor: 'middle' });
  }
  if (ticks.length > 1) return ticks;
  return [{ day: from, anchor: 'start', text: shortDate(from, { year: true }) }, { day: to, anchor: 'end', text: shortDate(to, { year: true }) }];
}
