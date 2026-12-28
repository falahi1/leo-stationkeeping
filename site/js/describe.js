// What the details card says about a satellite.  Only words and sums: details.js puts them on the page.
import { EARTH_KM, MU_KM3_S2 } from './geometry.js';
import { count, dayFromIso, farKm, longDate, longMonth, massText, monthName, msToDay, wholeKm, yearOf } from './format.js';
import { cut } from './heights.js';
import { ISS, LOW, OWNER_FIXES, WEBB, WEBB_KM } from './satellites.js';
import { MIN_DAYS } from './replay.js';
import { ABOUT, ABOUT_MILITARY, ABOUT_SERIES, A_SATELLITE, OWNERS, SITES } from './words.js';

const DAY_TURN_MIN = 1436.07;           // the Earth turns once against the stars

/** "417 km up", "13,700 to 135,100 km up", or for James Webb how far away.  Empty if not known. */
export function whereabouts({ id, group, heights }, distanceKm) {
  if (id === WEBB) return distanceKm ? `${farKm(distanceKm)} km away` : '';
  if (!heights) return '';
  if (heights.length === 2) return `${farKm(heights[0])} to ${farKm(heights[1])} km up`;
  return `${group === LOW ? Math.round(heights[0]) : wholeKm(heights[0])} km up`;
}

/** The same, short, for the search list. */
export function shortHeight({ id, group, heights }, distanceKm) {
  if (id === WEBB) return `${farKm(distanceKm ?? WEBB_KM)} km`;
  if (!heights) return '';
  if (heights.length === 2) return `to ${farKm(heights[1])} km`;
  return `${group === LOW ? Math.round(heights[0]) : wholeKm(heights[0])} km`;
}

/**
 * The card for one satellite: {title, kind, say, about, facts: [name, value][], scale}.
 * say is null for one with a height history: heightStory says it once that has come.
 * scale is {low, high, about} in km for higher orbits: how far out to draw it.  low is null unless its path
 * is a long oval; about means the distance is only roughly known.
 * What is known of its place now: distanceKm and moonKm from the Earth's centre, null if not known
 * and undefined while they are being worked out; lon, the degrees east it is over.
 */
export function describe(sat, { distanceKm, moonKm, lon }) {
  const { series, seriesCount, launch_owner, maker, model, size, mass_kg, mass_about } = sat;
  const facts = [['Group', series && (seriesCount > 1 ? `${series}, ${seriesCount} of them here` : series)],
    ['Launched', launch(sat)], ['Owner at launch', launch_owner], ['Built by', maker], ['Model', model], ['Size', size],
    [sat.id === ISS ? 'Weight' : 'Weight at launch', mass_kg && `${mass_about ? 'About ' : ''}${massText(mass_kg)}`],
    ['Registered to', ownerName(sat)]];
  const card = sat.group === LOW ? describeLow(sat) : sat.id === WEBB ? describeWebb(distanceKm, moonKm) : describeHigh(sat, lon);
  return {
    title: sat.id === ISS ? 'International Space Station' : sat.name,
    kind: [card.purpose ?? sat.purpose, card.where ?? whereabouts(sat)].filter(Boolean).join(', '),
    say: card.say,
    about: ABOUT[sat.name] ?? (sat.operator === 'D' ? ABOUT_MILITARY[series] : null) ?? ABOUT_SERIES[series ?? sat.family] ?? plainly(sat),
    facts: [...facts, ...card.facts].filter(([, value]) => value),
    scale: card.scale ?? null,
  };
}

const ownerName = ({ owner }) => owner && (OWNERS[owner] ?? owner);

// For one without a description of its own: what its purpose and owner say.
function plainly(sat) {
  const what = A_SATELLITE[sat.purpose], owner = ownerName(sat);
  if (!what) return '';
  return `${what}${owner ? `, registered to ${/^(United|European) /.test(owner) ? 'the ' : ''}${owner}` : ''}.`;
}

function launch({ launched, site }) {
  const day = msToDay(Date.parse(launched));
  if (Number.isNaN(day)) return null;
  return longDate(day) + (site ? `, from ${SITES[site] ?? site}` : '');
}

const speed = heightKm => `${count(Math.round(Math.sqrt(MU_KM3_S2 / (EARTH_KM + heightKm)) * 36) * 100)} km/h`;

function describeLow({ name, heights, has_history, inclination, periodMin }) {
  const widest = inclination > 90 ? 180 - inclination : inclination, lat = Math.round(widest);
  return {
    purpose: name === 'Envisat' ? 'Earth science, no longer working' : undefined,
    say: has_history ? null : "There isn't enough tracking for this one yet.",
    facts: [
      ['Speed', heights && periodMin && `${speed(heights[0])}, once around every ${Math.round(periodMin)} minutes`],
      ['Flies over', inclination !== null && (widest > 80 ? 'Almost the whole Earth' : `Between ${lat}° north and ${lat}° south`)]],
  };
}

function describeWebb(distanceKm, moonKm) {
  const lost = distanceKm === null, farther = moonKm ? `, ${(distanceKm / moonKm).toFixed(1)} times as far as the Moon is now` : '';
  return {
    where: lost ? `about ${farKm(WEBB_KM)} km away` : whereabouts({ id: WEBB }, distanceKm),
    say: 'It circles the Sun alongside us. Little fuel is needed to stay there, but it still needs a small push about every three weeks.'
      + (lost ? " Its exact position isn't available right now, so it's left off the globe." : ''),
    facts: [['Distance', distanceKm && `${farKm(distanceKm)} km${farther}`]],
    scale: { low: null, high: distanceKm ?? WEBB_KM, about: !distanceKm },
  };
}

function describeHigh({ heights, periodMin, inclination }, lon) {
  if (!heights || !periodMin) return { say: '', facts: [] };
  const oval = heights.length === 2, hours = periodMin / 60;
  const daily = !oval && periodMin > 1380 && periodMin < 1500;
  const drifting = daily && Math.abs(periodMin - DAY_TURN_MIN) > 1;     // by more than 0.25° a day
  const overOneSpot = daily && !drifting && inclination < 3;
  let say = 'It goes round twice a day, far too high for air to slow it. It only needs an occasional nudge to keep its place among the others.';
  if (oval) say = `Its path is a long oval that takes ${Math.round(hours)} hours. It's far too high for air to slow it.`;
  else if (overOneSpot) say = "It goes round once a day, exactly as the Earth turns, so it stays above one spot. There's almost no air up here to slow it, so its fuel goes on holding that spot.";
  else if (drifting) say = `It goes round about once a day, not quite in step with the Earth, so it drifts slowly ${periodMin > DAY_TURN_MIN ? 'west' : 'east'}. It's too high for air to slow it.`;
  else if (daily) say = "It goes round once a day, so it stays over the same side of the Earth, swinging north and south. It's too high for air to slow it.";

  let lap = 'Just under 12 hours';
  if (oval) lap = `${Math.round(hours)} hours`;
  else if (drifting) lap = `${hours.toFixed(1)} hours`;
  else if (daily) lap = 'Just under 24 hours';
  return {
    say,
    facts: [['Speed', !oval && speed(heights[0])], ['One lap', lap],
      ['Stays above', overOneSpot && Number.isFinite(lon) && `The equator at ${Math.abs(lon).toFixed(1)}° ${lon < 0 ? 'west' : 'east'}`]],
    scale: { low: oval ? heights[0] : null, high: heights.at(-1), about: false },
  };
}

/** What the lines on the globe mean, under "About this globe".  sat is null when none is picked. */
export function viewText(sat, moonShown) {
  if (!sat) return 'Each dot is a satellite, and its tail shows where it has just been. Pick one to see its path.';
  if (sat.group === LOW) return `The bright line is where ${sat.name} has just been, and the dotted line is where it's going.`;
  if (sat.id === WEBB) return `The line joins the Earth to James Webb.${moonShown ? " The dotted ring is the Moon's path." : ''}`;
  return `The line is the path ${sat.name} follows around the Earth.`;
}

/** Where the facts come from: [label, words] for each kind. */
export function sourceNotes({ id, launch_owner, maker, model, size, mass_kg }) {
  const real = [id in OWNER_FIXES ? "Launch, from Space-Track. Country, from CelesTrak's catalogue." : 'Launch and country, from Space-Track.'];
  const listed = [launch_owner && 'owner', maker && 'maker', model && 'model', size && 'size', mass_kg && 'weight'].filter(Boolean);
  if (listed.length) {
    const words = listed.length > 1 ? `${listed.slice(0, -1).join(', ')} and ${listed.at(-1)}` : listed[0];
    real.push(`${words[0].toUpperCase()}${words.slice(1)}, from ${id === ISS ? 'NASA' : id === WEBB ? 'GCAT, NASA and ESA' : 'GCAT'}.`);
  }
  return [['Real', real.join(' ')], ['Calculated', 'The rest, from its published orbit.']];
}

// --- height histories ---

const YEAR = 365;
const CALM_KM = 1;                      // a change smaller than this in a year is no change
const NOISE_KM = 0.1;                   // too little to say anything of a short history

/**
 * The last 12 months of a history, up to the day the data was built: {say, piece, lifts, from, to}.
 * reason is the one in forecasts.json, if any.
 */
export function heightStory(history, { builtDay, reason }) {
  const to = builtDay, from = builtDay - YEAR;
  const piece = cut(history, Math.max(from, history.t[0]), history.t.at(-1)), lifts = piece.lifts.length;
  const days = piece.t.at(-1) - piece.t[0], lower = piece.h[0] - piece.h.at(-1), moved = Math.max(...piece.h) - Math.min(...piece.h);
  const whole = days > YEAR - 31;       // otherwise it was launched since, and the month says when
  const back = Math.abs(lower) / days * YEAR < CALM_KM;         // at this rate, no change in a year
  const thisYear = days => days.every(t => yearOf(t) === yearOf(builtDay));       // if not, the year is given too
  const start = (thisYear([piece.t[0]]) ? monthName : longMonth)(piece.t[0]), over = whole ? 'over the last 12 months' : `since ${start}`;
  const perDay = lower / days * 1000, metres = perDay < 100 ? Math.round(perDay) : Math.round(perDay / 10) * 10;
  const pace = `about ${metres} m a day on average`, amount = roughly(Math.abs(lower));
  const months = [...new Set(piece.lifts.map(thisYear(piece.lifts) ? monthName : longMonth))].join(' and '), lifted = `Lifted ${lifts === 1 ? 'once' : 'twice'}, in ${months}.`;

  let say;
  if (lifts > 2) {
    if (Math.abs(lower) < CALM_KM) say = `Drifts lower, then gets lifted back up. Tracking shows ${lifts} lifts ${over}.`;
    else say = `Lifted ${lifts} times ${over}, ${lower > 0 ? `but ${amount} lower` : `and ${amount} higher`} overall.`;
  } else if (back && moved >= CALM_KM) {
    say = `Its height changed by ${roughly(moved)} ${over}, but it's back where it was.${lifts ? ` ${lifted}` : ''}`;
  } else if (back) {
    say = `Holding steady: its height has changed by less than 1 km ${over}${lifts ? `, with ${lifts === 1 ? 'one lift' : 'two lifts'}, in ${months}` : ''}.`;
  } else if (Math.abs(lower) < NOISE_KM && !lifts) {
    say = `Tracked only since ${start}. Its height has changed by less than 100 m so far.`;
  } else if (lower < 0) {
    say = `${amount} higher than ${whole ? '12 months ago' : `in ${start}`}${lifts ? `, after ${lifts === 1 ? 'a lift' : 'lifts'} in ${months}` : ''}.`;
  } else if (lifts) {
    say = `${lifted} Overall it's ${amount} lower ${over}, ${pace}.`;
  } else if (reason === 'odd') {
    say = `${amount} lower ${over}, but thin air alone doesn't explain it.`;
  } else {
    say = `${perDay < 100 ? 'Drifting slowly lower' : perDay < 250 ? 'Drifting lower' : 'Low enough now that it is dropping quickly'}: ${amount} ${over}, ${pace}.`;
  }
  return { say, piece, lifts, from, to };
}

const roughly = km => km < 0.95 ? `${Math.round(km * 100) * 10} m` : `${Math.round(km)} km`;

const OLD_DAYS = 2;

/** The line under the height chart.  lastDay is the day of the last confirmed height. */
export function heightCaption({ lastDay, lifts, today }) {
  const marks = lifts === 1 ? ' The mark on the bottom line is the lift.' : lifts ? ' Each mark on the bottom line is a lift.' : '';
  const old = today - lastDay > OLD_DAYS ? ` Last confirmed on ${longDate(lastDay)}.` : '';
  return `Average height over the last 12 months, km.${marks}${old}`;
}

const TRACKED_FROM = dayFromIso('2024-06-27');   // when the histories start, as in store.py
const MONTH_DAYS = 30.4;

/**
 * A guess, made while a history is on its way, so that the page needn't move when it comes: how many
 * lines its sentence takes, and whether it can be played.  forecast is its part of forecasts.json, if any.
 */
export function expectHeights({ launched, lifts, lifts_12_months }, forecast, today) {
  const from = launched ? Math.max(TRACKED_FROM, dayFromIso(launched)) : TRACKED_FROM;
  const months = (today - from) / MONTH_DAYS, drop = forecast?.drop_km_month ?? 0;
  return { lines: lifts_12_months === 1 || lifts_12_months === 2 || drop > 10 ? 3 : 2, play: lifts > 2 || drop * months >= CALM_KM };
}

/** Whether a history has anything to watch: some lifts, or a change of 1 km. */
export function mayPlay({ t, h, lifts }) {
  return t.at(-1) - t[0] >= MIN_DAYS && (lifts.length > 2 || Math.max(...h) - Math.min(...h) >= CALM_KM);
}
