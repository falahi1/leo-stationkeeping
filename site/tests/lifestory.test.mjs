import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lifeStory, lookAheadText, alongTrackText, noForecastReason, sunNote, upkeepStory } from '../js/lifestory.js';
import { FAR, HIGH, LOW, MEDIUM, WEBB } from '../js/satellites.js';

const END = 5766;                       // 15 October 2041
const low = { id: '52184', name: 'NUSAT-26', family: 'ÑuSat', group: LOW, heights: [418.4], has_history: true, lifts_12_months: 0 };
const forecast = { t: 359.9, height_km: 418.38, drop_km_month: 3.62, B: 0.018, early: 450, mid: 710, late: 1290 };
const story = (sat, f, options = {}) => lifeStory({ ...low, ...sat }, f && { ...forecast, ...f }, { loaded: true, endDay: END, ...options });

test('months for the near ones, years for the far ones', () => {
  const s = story({}, {});
  assert.equal(s.when, 'Between Mar 2027 and Jul 2029');
  assert.equal(s.say, 'If nothing lifts it, NUSAT-26 should stay up for roughly 3 months to 2½ years more.');
  assert.deepEqual(s.numbers, [['Average height on 26 Dec 2026', '418.4 km', 'Real'], ['Monthly drop', '3.6 km', 'Real'], ['Best guess', 'Dec 2027', 'Simulated']]);
  assert.equal(s.trust, true);
  assert.match(s.why.join(''), /^The range is wide/);
  const far = story({}, { early: 893.9, mid: 2678, late: 4771.9 });
  assert.equal(far.when, 'Between 2028 and 2039');
  assert.match(far.say, /^Probably years yet\./);
  assert.equal(far.numbers[2][1], '2033');
});

test('one that is about to come down', () => {
  const s = story({}, { early: 380, mid: 391, late: 400 });
  assert.equal(s.when, 'Between Jan 2027 and Feb 2027');
  assert.match(s.say, /^It's already low, so this one is easier to call\./);
  assert.equal(s.why, null);
  assert.equal(story({}, { early: 366, mid: 372, late: 380 }).when, 'Around Jan 2027');
});

test('late null: it could still be up when the Sun forecast ends, with that date read from the file', () => {
  const s = story({}, { early: 1887.7, mid: 4188.6, late: null });
  assert.equal(s.when, 'From 2031, possibly beyond 2041');
  assert.match(s.say, /roughly 4 years or more, and it could still be up when the Sun forecast ends in October 2041\.$/);
  assert.equal(s.numbers[2][1], '2037');
  assert.match(story({}, { early: 1887.7, mid: 4188.6, late: null }, { endDay: END + 365 }).say, /October 2042/);
  const unknown = story({}, { early: 1887.7, mid: 4188.6, late: null }, { endDay: null });
  assert.equal(unknown.when, 'From 2031 at the earliest');
  assert.match(unknown.say, /when the Sun forecast ends\.$/);
});

test('mid null: no best-guess date, and why', () => {
  const s = story({}, { early: 2589.5, mid: null, late: null });
  assert.equal(s.numbers[2][1], 'Still up in Oct 2041');
  assert.match(s.say, /My best guess has it still up then too, so I have no date for it\.$/);
  assert.equal(story({}, { early: null, mid: null, late: null }).when, 'Not before October 2041');
});

test('one that is kept up', () => {
  const s = story({ id: '25544', name: 'ISS', lifts_12_months: 12 }, { early: 652, mid: 1593, late: 3139 });
  assert.match(s.say, /^That's only if the lifts stopped\. While the Space Station keeps being lifted, it can stay up\./);
  assert.match(story({ lifts_12_months: 5 }, { late: null }).say, /^That's only if the lifts stopped.*October 2041\.$/);
});

test('each reason for having no date has its own sentence', () => {
  const none = f => story({}, { B: undefined, early: undefined, mid: undefined, late: undefined, ...f });
  const texts = [{ reason: 'steady' }, { reason: 'odd' }, { reason: 'short', short_since: 'lift' }, { reason: 'short', short_since: 'gap' },
    { reason: 'short', short_since: 'start' }].map(f => {
    const s = none({ ...f, drop_km_month: null });
    assert.deepEqual([s.when, s.trust, s.numbers.length], ['No date to give', false, 1]);
    return s.say;
  });
  assert.equal(new Set(texts).size, 5);
  [/hardly sunk lately/, /faster than thin air alone/, /lifted not long ago/, /gap of 10 days or more/, /tracking has only just begun/]
    .forEach((words, i) => assert.match(texts[i], words));
});

test('a drop is never negative', () => {
  const drop = km => story({}, { reason: 'steady', B: undefined, drop_km_month: km }).numbers[1][1];
  assert.deepEqual([-0.011, 0, 0.09, 0.16, 27.3, -0.5].map(drop), ['under 0.1 km', 'under 0.1 km', 'under 0.1 km', '0.2 km', '27 km', 'none']);
});

test('no history, and no forecasts file', () => {
  assert.equal(story({ has_history: false }, null).when, 'No forecast yet');
  const lost = story({}, null, { loaded: false });
  assert.match(lost.say, /couldn't be loaded/);
  assert.deepEqual(lost.numbers, []);
});

test('Hubble: the NASA date is only called inside the range when it is', () => {
  const hubble = f => story({ name: 'Hubble' }, f).why.flat().join('');
  assert.match(hubble({ early: 893, mid: 2678, late: 4771 }), /2033.*inside this range/);
  assert.doesNotMatch(hubble({ early: 3500, mid: 4000, late: 4771 }), /inside this range/);
});

test('higher orbits', () => {
  const high = f => lifeStory({ id: '1', name: 'X', group: HIGH, heights: [35786], periodMin: 1436, inclination: 0.1, ...f }, undefined, { loaded: true, endDay: END });
  assert.equal(high().when, "It won't drift back down");
  assert.match(high().say, /moved a little higher/);
  assert.match(high({ group: MEDIUM, periodMin: 718 }).say, /when its fuel or its parts give out/);
  assert.equal(high({ group: FAR, heights: [13700, 135100] }).when, 'No date to give');
  assert.equal(high({ id: WEBB, group: FAR, heights: null }).when, 'Fuel for more than 20 years');
  const up = f => upkeepStory({ id: '1', name: 'X', group: HIGH, heights: [35786], inclination: 0.1, ...f });
  assert.equal(up().when, 'About 48 m/s of push a year');
  assert.match(up({ inclination: 12.4 }).say, /already tilted by 12°/);
  assert.equal(up({ group: MEDIUM }).when, 'No figure to give');
  assert.equal(up({ id: WEBB, group: FAR }).when, 'About 2.4 m/s of push a year');
  assert.deepEqual(up({ id: WEBB, group: FAR }).source.slice(0, 2),
    ['This was the plan before launch: ', ['25.5\u00a0m/s over 10½ years', 'https://ntrs.nasa.gov/citations/20140007519']]);
  assert.equal(upkeepStory(low), null);
});

const summary = (n, within, median) => ({ summary: { all: { n, within_25_percent: within, median_ratio: median } } });
const check = { along_track: summary(199, 161, 1.056), look_ahead: { 90: summary(202, 181, 0.87), 180: summary(191, 158, 1.045), 365: summary(117, 26, 1.348) } };

test('the checks, with every number from the file and the weak year said plainly', () => {
  assert.match(alongTrackText(check), /161 of the 199 satellites with enough tracking/);
  const ahead = lookAheadText(check);
  assert.match(ahead, /181 of 202 satellites after 90 days and 158 of 191 after 180 days/);
  assert.match(ahead, /After a year it was only 26 of 117, which is a weak result\. Typically my model made them fall 35% too far\./);
  const better = lookAheadText({ ...check, look_ahead: { ...check.look_ahead, 365: summary(100, 80, 0.8) } });
  assert.match(better, /After a year it was 80 of 100\. Typically my model made them fall 20% too little\./);
  assert.doesNotMatch(better, /weak|only/);
  assert.match(lookAheadText({ ...check, look_ahead: { 90: summary(5, 4, 1) } }), /4 of 5 satellites after 90 days/);
});

test('the weak side of the year test is said: few launches, and how the older model did', () => {
  const year = summary(117, 96, 0.93);
  Object.assign(year.summary.all, { launches: 18, launches_within_25_percent: 17 });
  const compare = { 'older model': { 365: { n: 117, within_25_percent: 27 } } };
  const text = lookAheadText({ ...check, look_ahead: { ...check.look_ahead, 365: year }, compare });
  assert.match(text, /After a year it was 96 of 117\. They came from only 18 launches, and 17 of those were typically within 25%\./);
  assert.match(text, /fall 7% too little\. With my older model of the air it was 27 of 117\.$/);
});

test('without check.json, or with an empty one, that is said instead', () => {
  for (const bad of [null, {}, { along_track: { summary: { all: { n: 0 } } }, look_ahead: {} }]) {
    assert.equal(alongTrackText(bad), null);
    assert.equal(lookAheadText(bad), null);
  }
});

test('reasons name the satellite', () => {
  assert.match(noForecastReason({ ...low, name: 'Terra' }, { reason: 'odd' }), /^Terra /);
});

test('old measurements of the Sun are said, with their date', () => {
  const sun = last => ({ observed: { t: [last - 1, last], f107: [100, 101] } });
  assert.equal(sunNote(sun(347.5), 361), "The Sun's activity was last measured on 14 December 2026. I had to estimate it for the days since, so these numbers are less certain.");
  assert.equal(sunNote(sun(354.1), 361), '');               // 6.9 days: as usual
  assert.notEqual(sunNote(sun(353.9), 361), '');
  assert.equal(sunNote(null, 361), '');
});
