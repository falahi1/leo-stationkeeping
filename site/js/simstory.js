// What the simulator says about a run.  Only words and sums: simresult.js puts them on the page.
import { duration, fuelText, kmTo, longMonth, massText, monthYear, plural, pushText, shortDate, yearOf } from './format.js';
import { called, hasNoEngine } from './satellites.js';
import { burns } from './sim.js';
import { median, REAL_LIFTS, tankOf } from './simcase.js';

const YEARS_FROM_DAYS = 1200;           // later than this, only the year is given
const OLD_DAYS = 7;
const LONG_GAP_DAYS = 60;

const sum = values => values.reduce((a, b) => a + b, 0);
const pushOf = lifts => sum(lifts.map(lift => lift[3]));
const wholeKm = km => `${Math.round(km)} km`;
const missText = km => kmTo(km, km < 9.95 ? 1 : 0);
const nameOf = ({ sat }) => sat ? called(sat) : 'your satellite';

/** The last day of tracking: "today", or its date once it is over a week old. */
export const nowName = (day, today) => today - day > OLD_DAYS ? shortDate(day, { year: true }) : 'today';

/** The line under the list: "41.5 kg, starting at 475 km with 3.0 kg of fuel". */
export function startText({ values, when }) {
  const fuel = values.fuelKg > 0 ? `${fuelText(values.fuelKg)} of` : 'no';
  return `${massText(values.massKg)}, starting ${when === 'now' ? 'now ' : ''}at ${wholeKm(values.startKm)} with ${fuel} fuel`;
}

/** What to know about a satellite's engine and drag, as text with links, or null. */
export function engineNote(sat) {
  if (!sat || !hasNoEngine(sat)) return null;
  const start = `${sat.name} has no engine. The lifts here show what holding it up would take.`;
  if (sat.family !== 'Dove') return [start];
  return [`${start} Doves are `, ['spaced out by changing their drag on purpose', 'https://arxiv.org/abs/1509.03270'], ', so the drag used here is less certain.'];
}

/**
 * {headline, say, table} for a result of simulate() or carryOn().
 * table is {columns, rows: [name, ...one value for each column][]}, or null.
 */
export function simStory(result) {
  if (result.more) return moreStory(result);
  if (result.future) return futureStory(result);
  return result.real ? realStory(result) : rulesStory(result);
}

/** What the same lifts cost each way.  Empty for Hohmann, the cheaper one. */
function compareTransfers({ settings, run }) {
  if (settings.beyondKm === null || !run.lifts.length) return '';
  const hohmann = sum(run.lifts.map(([, from, to]) => sum(burns(from, to).dv.map(Math.abs))));
  return ` Bi-elliptic needs ${pushText(pushOf(run.lifts))} for ${run.lifts.length === 1 ? 'that lift' : 'those lifts'}. Hohmann would need only ${pushText(hohmann)}.`;
}

// --- from the first tracked day to today ---

const heightRow = settings => `Height on ${shortDate(settings.endDay, { year: true })}`;
const endHeight = run => run.down !== null ? 'Came down' : wholeKm(run.h.at(-1));
const usedText = (run, settings) => run.lifts.length ? fuelText(settings.values.fuelKg - run.fuel.at(-1)) : 'None';

function realStory(result) {
  const { settings, run } = result, { lifts, endDay } = settings, made = run.lifts.length;
  const trackedKm = settings.history.h.at(-1), missesKm = run.misses.map(({ missKm }) => Math.abs(missKm));
  const alone = endDay - lifts.at(-1)[0], compared = compareTransfers(result);
  let headline, say;
  if (run.fuelOut !== null) {
    headline = made ? `Enough fuel for only ${made} of its ${lifts.length} lifts` : 'Not enough fuel for a single lift';
    say = `${compared} ${run.down !== null ? `It would have come down in ${monthYear(run.down)}.`
      : `It would now be at ${wholeKm(run.h.at(-1))}. The real one is at ${wholeKm(trackedKm)}.`}`.trim();
  } else {
    headline = `My model is typically ${missText(Math.max(0.1, median(missesKm)))} out`;
    say = 'It restarts from the tracked height after each real lift, then works out the drop to the next one.';
    if (run.down !== null) say += ` Here it comes down in ${monthYear(run.down)}, while the real one is still at ${wholeKm(trackedKm)}.`;
    else if (alone > LONG_GAP_DAYS) say += ` Since the last lift it has run ${duration(alone)} on its own, and it says ${wholeKm(run.h.at(-1))}. Tracking says ${wholeKm(trackedKm)}.`;
    say += compared;
  }
  const rows = [[heightRow(settings), wholeKm(trackedKm), endHeight(run)]];
  if (run.fuelOut === null) rows.push(['Biggest miss before a lift', '', missText(Math.max(...missesKm))]);
  rows.push([`Push for ${plural(made, 'lift')}`, '', made ? pushText(pushOf(run.lifts)) : 'None'], ['Fuel used', 'Not known', usedText(run, settings)]);
  return { headline, say, table: { columns: ['Tracked', 'My model'], rows } };
}

function rulesStory(result) {
  const { settings, run, edited } = result, { sat, lifts, lowestKm, startDay, endDay } = settings;
  const made = run.lifts.length, name = nameOf(settings), compared = compareTransfers(result);
  let headline = 'No lifts needed', say = `It stayed above ${lowestKm} km for the whole ${duration(endDay - startDay)}.`;
  if (run.fuelOut !== null) {
    headline = made ? `Enough fuel for only ${plural(made, 'lift')}` : 'Not enough fuel for a single lift';
    if (run.down !== null) headline = `It comes down in ${monthYear(run.down)}`;
    say = `${made ? `The fuel was enough for ${plural(made, 'lift')}.${compared} ` : ''}After ${longMonth(run.fuelOut)} it can't be lifted${made ? ' again' : ''}, so it sinks.`;
  } else if (made) {
    headline = `${plural(made, 'lift')}, and ${fuelText(run.fuel.at(-1))} of fuel left`;
    say = `Your rules kept ${name} above ${lowestKm} km for ${duration(endDay - startDay)}.${compared}`;
  }
  if (lifts.length >= REAL_LIFTS && !edited && settings.beyondKm === null) {
    const last = lifts.at(-1)[0], by = run.lifts.filter(([day]) => day <= last + 0.5).length;
    say += last < endDay - 120
      ? ` The real one was last lifted in ${longMonth(last)}. Up to then it was lifted ${lifts.length} times, and your rules made it ${by}.`
      : ` The real one was lifted ${lifts.length} times.`;
  }

  const mine = [endHeight(run), `${made || 'None'}`, made ? pushText(pushOf(run.lifts)) : 'None', usedText(run, settings)];
  const names = [heightRow(settings), 'Lifts', 'Push for those lifts', 'Fuel used'];
  if (!sat) return { headline, say, table: { columns: ['Yours'], rows: names.map((row, i) => [row, mine[i]]) } };
  const real = [wholeKm(settings.history.h.at(-1)), lifts.length ? `${lifts.length}` : 'None seen',
    lifts.length ? pushText(pushOf(lifts)) : '', hasNoEngine(sat) ? 'None' : 'Not known'];
  return { headline, say, table: { columns: ['The real one', 'Yours'], rows: names.map((row, i) => [row, real[i], mine[i]]) } };
}

// --- from today on ---

const dayText = (day, from) => day - from < YEARS_FROM_DAYS ? monthYear(day) : `${yearOf(day)}`;

/** How a run into the future ends, as a headline and the end of a sentence. */
function ending(run, startDay) {
  const end = longMonth(run.t.at(-1)), down = run.down !== null && dayText(run.down, startDay);
  if (run.fuelOut === null) return { headline: `Still flying in ${end}`, rest: ` by ${end}, when the Sun forecast ends, and leaves ${fuelText(run.fuel.at(-1))} of fuel.` };
  const out = dayText(run.fuelOut, startDay), lasts = `. The fuel lasts ${duration(run.fuelOut - startDay)}`;
  if (!down) return { headline: `Fuel gone in ${out}, still up in ${yearOf(run.t.at(-1))}`, rest: `${lasts}, and it is still up in ${end}, when the Sun forecast ends.` };
  return { headline: `Fuel gone in ${out}, down in ${down}`, rest: `${lasts}, then it sinks for ${duration(run.down - run.fuelOut)}.` };
}

function futureStory(result) {
  const { settings, run, noLiftDay } = result, { startDay, lowestKm } = settings, made = run.lifts.length, name = nameOf(settings);
  const end = longMonth(run.t.at(-1)), downText = day => day === null ? `After ${monthYear(settings.endDay)}` : dayText(day, startDay);
  let { headline, rest } = ending(run, startDay), say = `Keeping ${name} above ${lowestKm} km takes ${plural(made, 'lift')}${rest}${compareTransfers(result)}`;
  if (!made && run.fuelOut === null) say = `It never needs a lift to stay above ${lowestKm} km before the Sun forecast ends in ${end}.`;
  else if (!made) {
    headline = 'Not enough fuel for a single lift';
    say = run.down === null ? `It is still up in ${end}, when the Sun forecast ends.` : `Without one it comes down in ${dayText(run.down, startDay)}.`;
  }
  return { headline, say, table: { columns: ['With no lifts', 'Yours'], rows: [
    ['Comes down', downText(noLiftDay), downText(run.down)], ['Lifts', 'None', `${made || 'None'}`],
    ['Push for those lifts', '', made ? pushText(pushOf(run.lifts)) : 'None'], ['Fuel used', '', usedText(run, settings)]] } };
}

function moreStory({ settings, more, real, holdKm }) {
  const { headline, rest } = ending(more, settings.endDay), made = more.lifts.length;
  const doing = real ? `holding it near ${wholeKm(holdKm)}` : 'keeping your rules', end = longMonth(more.t.at(-1));
  if (!made && more.fuelOut === null) return { headline, say: `After that, ${doing} needs no more lifts before the Sun forecast ends in ${end}.`, table: null };
  if (!made) return { headline, say: `There isn't enough fuel left for another lift, so it sinks${more.down === null ? '' : ` for ${duration(more.down - more.fuelOut)}`}.`, table: null };
  return { headline, say: `After that, ${doing} takes ${plural(made, 'more lift')}${rest}`, table: null };
}

// --- what is real, and what isn't ---

/** The labels under the result: [label, words][]. */
export function simLabels({ settings, run, real, future, more }) {
  const { sat } = settings, labels = [];
  if (sat) labels.push(['Real', 'Tracked height.']);
  const measured = "the Sun's measured activity (CelesTrak)", predicted = 'forecasts of the Sun by NOAA and CelesTrak';
  if (future) labels.push(['Simulated', `Your run. It uses ${predicted}, and the real time to come down could be anywhere from a third to twice as long.`]);
  else labels.push(['Simulated', `${real ? 'Model height' : 'Your run'}, using ${measured}.${more ? ` After that it uses ${predicted}, so the years are rough.` : ''}`]);
  if (run.lifts.length || (more ?? settings).lifts.length) labels.push(['Calculated', `${more ? 'Fuel left' : 'Push and fuel used'}, from the heights of each lift.`]);
  labels.push(['Assumed', assumedText(settings)]);
  return labels;
}

function assumedText(settings) {
  const { sat, startDay, lifts, when, history } = settings;
  if (!sat) return 'The mass, area, height, fuel and engine: change them as you like.';
  const { values, base } = settings, changed = Object.keys(base).some(key => values[key] !== base[key]) ? ' And the numbers you changed.' : '';
  const { from } = tankOf(sat), mass = sat.mass_kg ? '' : 'A mass of 100 kg, as I have no figure for this one. ';
  if (from === 'refilled') return `10 tonnes of fuel. Visiting ships refill it, so it has no fixed amount.${changed}`;
  if (hasNoEngine(sat)) return `${mass}A hydrazine engine it doesn't have, with 7% of its weight as fuel.${changed}`;
  const share = from === 'share' ? ' holding 7% of its weight' : '', and = share ? `${share},` : '';
  const tank = when === 'now' && lifts.length ? `The fuel left if its tank was full in ${longMonth(history.t[0])}${and}` : `A full tank ${when === 'now' ? 'today' : `in ${longMonth(startDay)}`}${and && `,${and}`}`;
  const engine = from === 'share' ? " and a hydrazine engine. I don't know what it really carries." : ', and a hydrazine engine.';
  return `${mass}${tank}${engine}${changed}`;
}
