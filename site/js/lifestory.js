// What "How long will it last?" and "What does it take to stay up?" say.  Only words and sums: life.js
// puts them on the page.  Parts of a text that are links are [words, address].
import { kmTo, longDate, longMonth, monthYear, shortDate, timeSpan, yearOf } from './format.js';
import { called, HIGH, LOW, MEDIUM, WEBB } from './satellites.js';

const YEARS_FROM_DAYS = 1200;           // a range that ends later than this is given in years
const YEARS_YET_DAYS = 730;
const OLD_SUN_DAYS = 7;                 // as in sun.py: after this the publishing job fails too
const SOON_DAYS = 45;                   // as in decay.py: a date this near has a narrower range

const WIDE = 'The range is wide because two things are hard to predict: how active the Sun will be, and how the satellite is turned as it flies. An active Sun thickens the thin air up there, so satellites sink faster.';
const HUBBLE_STUDY = ['2033', 'https://ntrs.nasa.gov/citations/20250010561'], HUBBLE_YEAR = 2033;

/**
 * {when, say, numbers: [name, value, label][], why, trust} for one satellite.
 * forecast is its part of forecasts.json, if any, and loaded whether that file is there.
 * endDay is the day the Sun forecast ends, or null if sun.json isn't there.
 * why is text with links, or null, and whyLabel the label before it, if any.  trust: there is a forecast, so say how far to trust it.
 */
export function lifeStory(sat, forecast, { loaded, endDay }) {
  if (sat.group !== LOW) return { numbers: [], why: null, trust: false, ...highStory(sat) };
  const none = { numbers: numbersFor(forecast), why: null, trust: false };
  if (!loaded) return { ...none, when: 'No date to give', say: "The forecasts couldn't be loaded. Please try again in a few minutes." };
  if (!forecast) return { ...none, when: 'No forecast yet', say: noForecastReason(sat, forecast) };
  if (forecast.reason) {
    const lifted = forecast.short_since === 'lift' ? ' While it keeps being lifted, it can stay up.' : '';
    return { ...none, when: 'No date to give', say: noForecastReason(sat, forecast) + lifted };
  }

  const { t, early, mid, late } = forecast, soon = mid !== null && mid - t < SOON_DAYS;
  const byYear = late === null || late - t > YEARS_FROM_DAYS;
  const why = [];
  if (!soon && early !== null) why.push(WIDE);
  if (sat.name === 'Hubble') {
    const inside = early !== null && yearOf(early) <= HUBBLE_YEAR && (late === null || yearOf(late) >= HUBBLE_YEAR);
    why.push(" NASA's own study points to ", HUBBLE_STUDY, inside ? ', inside this range.' : '.');
  }
  return {
    when: rangeText(forecast, byYear, endDay),
    say: lastingText(sat, forecast, soon, endDay),
    numbers: [...numbersFor(forecast), ...bestGuess(mid, byYear, endDay)],
    why: why.length ? why : null,
    trust: true,
  };
}

function rangeText({ early, late }, byYear, endDay) {
  if (early === null) return endDay === null ? 'Many years yet' : `Not before ${longMonth(endDay)}`;
  if (late === null) return endDay === null ? `From ${yearOf(early)} at the earliest` : `From ${yearOf(early)}, possibly beyond ${yearOf(endDay)}`;
  const [from, to] = [early, late].map(byYear ? yearOf : monthYear);
  return from === to ? `Around ${from}` : `Between ${from} and ${to}`;
}

function lastingText(sat, { t, early, mid, late }, soon, endDay) {
  const name = called(sat), held = sat.lifts_12_months > 2;
  const sunEnds = `when the Sun forecast ends${endDay === null ? '' : ` in ${longMonth(endDay)}`}`;
  if (early === null) return `There's so little air at this height that ${name} should still be up ${sunEnds}, even if nothing lifts it.`;

  const open = late === null;
  const span = open ? `${timeSpan(early - t, early - t)} or more, and it could still be up ${sunEnds}` : timeSpan(early - t, late - t);
  if (held) return `That's only if the lifts stopped. While ${name} keeps being lifted, it can stay up. Without them, it would stay up for roughly ${span}.`;
  let start = '';
  if (soon) start = "It's already low, so this one is easier to call. ";
  else if (mid === null || mid - t > YEARS_YET_DAYS) start = 'Probably years yet. ';
  return `${start}If nothing lifts it, ${name} should stay up for roughly ${span}${open ? '' : ' more'}.${mid === null ? ' My best guess has it still up then too, so I have no date for it.' : ''}`;
}

function bestGuess(mid, byYear, endDay) {
  if (mid === null) return endDay === null ? [] : [['Best guess', `Still up in ${monthYear(endDay)}`, 'Simulated']];
  return [['Best guess', `${byYear ? yearOf(mid) : monthYear(mid)}`, 'Simulated']];
}

function numbersFor(forecast) {
  if (!forecast) return [];
  const { t, height_km, drop_km_month: drop } = forecast;
  const rows = [[`Average height on ${shortDate(t, { year: true })}`, kmTo(height_km, 1), 'Real']];
  if (drop !== null) rows.push(['Monthly drop', dropText(drop), 'Real']);
  return rows;
}

// A steady one can come out a few metres higher: that is scatter, not a climb.
function dropText(km) {
  if (km < -0.1) return 'none';
  return km < 0.1 ? 'under 0.1 km' : kmTo(km, km < 9.95 ? 1 : 0);
}

/** Why a low satellite has no forecast.  The simulator says it too. */
export function noForecastReason(sat, forecast) {
  const name = called(sat), start = name[0].toUpperCase() + name.slice(1);
  if (!forecast) return `A forecast needs a height history, and there isn't enough tracking for ${name} yet.`;
  if (forecast.reason === 'steady') return `${start} has hardly sunk lately, so there's nothing sound to base a date on. Satellites this high, or kept at one height, can stay up for a very long time.`;
  if (forecast.reason === 'odd') return `${start} has come down faster than thin air alone would explain at this height, so it was probably moved on purpose. A forecast would be a guess.`;
  return {
    lift: `${start} was lifted not long ago, and I need about 30 days of sinking after a lift to measure its drag.`,
    gap: `There's a gap of 10 days or more in the tracking of ${name}, and a lift could hide in it. I need about 30 days of tracking after that.`,
    start: `${start} is new here: its tracking has only just begun, and I need about 30 days of it to measure its drag.`,
  }[forecast.short_since];
}

function highStory({ id, heights, periodMin }) {
  if (id === WEBB) return { when: 'Fuel for more than 20 years', say: "James Webb can't fall back to Earth the way a low satellite does. What it can run out of is fuel, or working parts.",
    whyLabel: 'Assumed', why: ['The 20 years comes from ', ['a study of its first months in space', 'https://ntrs.nasa.gov/citations/20230010630'], '.'] };
  if (heights?.length === 2) return { when: 'No date to give', say: "The pull of the Moon and Sun slowly reshapes a long oval path like this one. My model only covers air slowing a satellite, so it can't give a date." };
  const daily = periodMin > 1380 && periodMin < 1500;
  return { when: "It won't drift back down", say: `There's almost no air this high, so nothing drags it down. ${daily
    ? "Its working life usually ends when the fuel for holding its place runs out, and it's then normally moved a little higher, out of the way."
    : 'Its working life ends when its fuel or its parts give out.'}` };
}

const LEVEL_DEG = 3;                    // an orbit tilted less than this is being held level

/** {when, say, source} for the higher orbits, or null for a low one.  source is text with links, or null. */
export function upkeepStory({ id, name, group, inclination }) {
  if (group === LOW) return null;
  if (id === WEBB) return { when: 'About 2.4 m/s of push a year',
    say: "There's no air to fight. Its place in space is slightly unstable, like a ball resting on a hilltop, so it gets a small push about every three weeks.",
    source: ['This was the plan before launch: ', ['25.5\u00a0m/s over 10½ years', 'https://ntrs.nasa.gov/citations/20140007519'], ". I haven't found the figure flown since."] };
  if (group === HIGH) {
    const level = inclination < LEVEL_DEG;
    return { when: level ? 'About 48 m/s of push a year' : 'Less than most at this height',
      say: level ? "There's almost no air to fight, but the Sun and Moon keep tilting its orbit. Undoing that takes about 46 m/s a year, and another 2 m/s stops it drifting east or west."
        : `Keeping an orbit up here level costs about 46 m/s a year, because the Sun and Moon keep tilting it. The orbit of ${name} is already tilted by ${inclination.toFixed(0)}°, so it probably isn't paying for that.`,
      source: ['These are ', ["NASA's general figures", 'https://ntrs.nasa.gov/citations/19710001770'], ' for this kind of orbit, not a measurement of this satellite.'] };
  }
  return { when: 'No figure to give', source: null, say: group === MEDIUM
    ? "There's too little air this high to pull it down. It only needs an occasional nudge to keep its place, and I don't have a reliable figure for how much."
    : "There's too little air this high to slow it down, and I don't have a reliable figure for the small corrections it makes." };
}

/** What to say when the Sun's measured activity was already old on the day the data was built, or ''. */
export function sunNote(sun, builtDay) {
  const last = sun?.observed.t.at(-1);
  if (last === undefined || builtDay - last <= OLD_SUN_DAYS) return '';
  return `The Sun's activity was last measured on ${longDate(last)}. I had to estimate it for the days since, so these numbers are less certain.`;
}

// --- how far to trust it: the page's own checks, from check.json ---

const summaryOf = test => test?.summary?.all?.n > 0 ? test.summary.all : null;

/** "161 of the 199 satellites with enough tracking", or null if there are no results. */
export function alongTrackText(check) {
  const all = summaryOf(check?.along_track);
  return all && `${all.within_25_percent} of the ${all.n} satellites with enough tracking`;
}

/** What came of forecasting from the past, or null if there are no results. */
export function lookAheadText(check) {
  const after = days => summaryOf(check?.look_ahead?.[days]);
  const near = [90, 180].map(days => [days, after(days)]).filter(([, all]) => all);
  const texts = [];
  if (near.length) texts.push(`The drop came within 25% for ${near.map(([days, all], i) =>
    `${all.within_25_percent} of ${all.n}${i ? '' : ' satellites'} after ${days} days`).join(' and ')}.`);
  const year = after(365);
  if (year) {
    const weak = year.within_25_percent < year.n / 2, off = Math.round((year.median_ratio - 1) * 100);
    texts.push(`After a year it was ${weak ? 'only ' : ''}${year.within_25_percent} of ${year.n}${weak ? ', which is a weak result' : ''}.`);
    if (year.launches) texts.push(`They came from only ${year.launches} launches, and ${year.launches_within_25_percent} of those were typically within 25%.`);
    const older = check.compare?.['older model']?.[365];
    if (older?.n) texts.push(`With my older model of the air it was ${older.within_25_percent} of ${older.n}.`);
    if (Math.abs(off) >= 5) texts.push(`Typically my model made them fall ${Math.abs(off)}% too ${off > 0 ? 'far' : 'little'}.`);
  }
  return texts.join(' ') || null;
}
