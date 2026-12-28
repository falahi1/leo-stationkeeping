import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { describe, expectHeights, heightCaption, heightStory, mayPlay, sourceNotes, viewText } from '../js/describe.js';
import { dayFromIso } from '../js/format.js';
import { cut, heightAt } from '../js/heights.js';
import { prepare } from '../js/satellites.js';
import { ABOUT, ABOUT_MILITARY, ABOUT_SERIES } from '../js/words.js';

const BUILT = 360.8;
const orbit = (perDay, eccentricity, inclination) => ({ MEAN_MOTION: `${perDay}`, ECCENTRICITY: `${eccentricity}`, INCLINATION: `${inclination}` });
const base = { family: 'GEO', purpose: 'High-orbit satellite', kind: 'TV and data', operator: 'B', owner: 'US', launched: '2022-04-01', site: 'AFETR',
  has_history: false, lifts: 0, lifts_12_months: 0 };
const one = (fields, forecasts = {}) => prepare({ satellites: [{ ...base, id: '1', name: 'X', ...fields }], forecasts })[0];
const facts = d => Object.fromEntries(d.facts);

const nusat = one({ name: 'NUSAT-26', family: 'ÑuSat', series: 'ÑuSat', launch_owner: 'Satellogic', maker: 'Satellogic', model: 'NewSat Mark IV', size: '81 cm long', mass_kg: 41.5,
  purpose: 'Earth imaging', owner: 'ARGN', has_history: true, lifts: 10, orbit: orbit(15.45, 0.001, 97.2) }, { 1: { height_km: 418.4 } });

test('a low satellite', () => {
  const d = describe(nusat, {});
  assert.deepEqual([d.title, d.kind, d.say], ['NUSAT-26', 'Earth imaging, 418 km up', null]);
  assert.equal(d.about, 'One of a group of small satellites that photograph Earth, run by Satellogic.');
  assert.deepEqual(facts(d), { Group: 'ÑuSat', Launched: '1 April 2022, from Cape Canaveral, Florida', 'Owner at launch': 'Satellogic', 'Built by': 'Satellogic',
    Model: 'NewSat Mark IV', Size: '81 cm long', 'Weight at launch': '41.5 kg', 'Registered to': 'Argentina',
    Speed: '27,600 km/h, once around every 93 minutes', 'Flies over': 'Almost the whole Earth' });
  assert.equal(d.scale, null);
});

test('the ISS by its full name, and Envisat as no longer working', () => {
  const iss = describe(one({ id: '25544', name: 'ISS', family: 'Well known', purpose: 'Space station', owner: 'CIS', orbit: orbit(15.49, 0.0005, 51.6) }), {});
  assert.equal(iss.title, 'International Space Station');
  assert.equal(facts(iss)['Registered to'], 'International partnership');
  assert.equal(facts(iss)['Flies over'], 'Between 52° north and 52° south');
  assert.match(describe(one({ name: 'Envisat', family: 'Well known', purpose: 'Dead since 2012', orbit: orbit(14.4, 0, 98) }), {}).kind, /^Earth science, no longer working, 7\d\d km up$/);
});

test('a low satellite without a history says so', () => {
  assert.equal(describe({ ...nusat, has_history: false }, {}).say, "There isn't enough tracking for this one yet.");
});

test('GPS goes round twice a day', () => {
  const d = describe(one({ name: 'GPS 11', family: 'GPS', series: 'GPS', purpose: 'Navigation', orbit: orbit(2.0056, 0.01, 55) }), {});
  assert.match(d.kind, /^Navigation, 20,1\d\d km up$/);
  assert.match(d.say, /^It goes round twice a day, far too high for air to slow it\./);
  assert.match(d.about, /your phone listens to/);
  assert.equal(facts(d)['One lap'], 'Just under 12 hours');
  assert.equal(facts(d).Speed, '13,900 km/h');
  assert.ok(d.scale.low === null && d.scale.high > 20_000);
});

test('geostationary satellites: over one spot, swinging, and drifting', () => {
  const still = describe(one({ orbit: orbit(1.0027, 0.0002, 0.05) }), { lon: 28.24 });
  assert.match(still.say, /stays above one spot/);
  assert.equal(facts(still)['Stays above'], 'The equator at 28.2° east');
  assert.equal(facts(still)['One lap'], 'Just under 24 hours');
  assert.equal(facts(describe(one({ orbit: orbit(1.0027, 0.0002, 0.05) }), { lon: -75.2 }))['Stays above'], 'The equator at 75.2° west');
  assert.equal(facts(describe(one({ orbit: orbit(1.0027, 0.0002, 0.05) }), { lon: null }))['Stays above'], undefined);
  const swinging = describe(one({ orbit: orbit(1.0027, 0.0002, 7) }), { lon: 5 });
  assert.match(swinging.say, /swinging north and south/);
  assert.equal(facts(swinging)['Stays above'], undefined);
  const west = describe(one({ orbit: orbit(0.985, 0.0002, 0.1) }), { lon: 5 }), east = describe(one({ orbit: orbit(1.01, 0.0002, 5) }), { lon: 5 });
  assert.match(west.say, /drifts slowly west/);
  assert.match(east.say, /drifts slowly east/);
  assert.equal(facts(west)['Stays above'], undefined);
  assert.equal(facts(west)['One lap'], '24.4 hours');
});

test('a long oval', () => {
  const d = describe(one({ name: 'Chandra', family: 'Higher', purpose: 'X-ray telescope', orbit: orbit(0.378, 0.754, 59) }), {});
  assert.match(d.kind, /^X-ray telescope, 13,\d00 to 135,\d00 km up$/);
  assert.match(d.say, /^Its path is a long oval that takes 63 hours\./);
  assert.equal(facts(d)['One lap'], '63 hours');
  assert.equal(facts(d).Speed, undefined);
  assert.ok(d.scale.low > 13_000 && d.scale.high > 135_000);
});

const webb = one({ id: '50463', name: 'James Webb', family: 'Higher', purpose: 'Space telescope', owner: 'ESA', launched: '2021-12-25', site: 'FRGUI', orbit: null });
test('James Webb with and without a position', () => {
  const live = describe(webb, { distanceKm: 1_691_000, moonKm: 370_000 });
  assert.equal(live.kind, 'Space telescope, 1.7 million km away');
  assert.equal(facts(live).Distance, '1.7 million km, 4.6 times as far as the Moon is now');
  assert.deepEqual([live.scale.high, live.scale.about], [1_691_000, false]);
  assert.equal(facts(describe(webb, { distanceKm: 1_691_000, moonKm: null })).Distance, '1.7 million km');

  const lost = describe(webb, { distanceKm: null, moonKm: null });
  assert.equal(lost.kind, 'Space telescope, about 1.5 million km away');
  assert.match(lost.say, /exact position isn't available right now/);
  assert.equal(facts(lost).Distance, undefined);
  assert.equal(lost.scale.about, true);
  assert.equal(describe(webb, { distanceKm: undefined }).kind, 'Space telescope');
});

test('nothing on any card is NaN, undefined or null, whatever is missing', () => {
  const bare = { launched: null, owner: null, site: null, purpose: 'Something' };
  const cases = [one({ ...bare, orbit: {} }), one({ ...bare, has_history: true, orbit: {} }), one({ ...bare, id: '50463', orbit: null }), one({ ...bare, orbit: orbit(1.0027, 0, 0) }),
    one({ ...bare, orbit: orbit(15, 0, 50) }), one({ launched: '2020-13-45', site: 'NEW', owner: 'NEW', orbit: orbit(15, 0, 50) })];
  for (const sat of cases) for (const place of [{}, { distanceKm: null, moonKm: null, lon: null }]) {
    const text = JSON.stringify(describe(sat, place), (key, value) => key === 'scale' || key === 'say' ? undefined : value);
    assert.doesNotMatch(text, /NaN|undefined|null|Invalid|Infinity/);
  }
});

test('what the lines on the globe mean', () => {
  assert.match(viewText(null, true), /^Each dot is a satellite/);
  assert.match(viewText(nusat, true), /^The bright line is where NUSAT-26 has just been/);
  assert.match(viewText(webb, true), /Moon's path/);
  assert.doesNotMatch(viewText(webb, false), /Moon/);
  assert.match(viewText(one({ name: 'GPS 11', orbit: orbit(2.0056, 0.01, 55) }), true), /^The line is the path GPS 11 follows/);
});

test('where the facts come from: two owners are not the ones in Space-Track', () => {
  assert.deepEqual(sourceNotes(nusat), [['Real', 'Launch and country, from Space-Track. Owner, maker, model, size and weight, from GCAT.'], ['Calculated', 'The rest, from its published orbit.']]);
  assert.equal(sourceNotes({ id: '1' })[0][1], 'Launch and country, from Space-Track.');
  assert.equal(sourceNotes({ id: '48274', launch_owner: 'x', maker: 'x' })[0][1], 'Launch and country, from Space-Track. Owner and maker, from GCAT.');
  assert.equal(sourceNotes({ id: '25544', size: '109 m', mass_kg: 420000 })[0][1], "Launch, from Space-Track. Country, from CelesTrak's catalogue. Size and weight, from NASA.");
  assert.match(sourceNotes({ id: '50463', maker: 'x' })[0][1], /^Launch, from Space-Track\. Country, .* Maker, from GCAT, NASA and ESA\.$/);
});

test('the description: its own, its series, the military ones of a series, or its purpose and owner', () => {
  const about = fields => describe(one({ orbit: orbit(1.0027, 0, 0), ...fields }), {}).about;
  assert.match(about({ name: 'SXM-7', series: 'Sirius XM' }), /never used\.$/);
  assert.match(about({ series: 'Sirius XM' }), /^Sends radio/);
  assert.match(about({ series: 'GSAT', operator: 'C' }), /television/);
  assert.match(about({ series: 'GSAT', operator: 'D' }), /armed forces/);
  assert.match(about({ series: 'WGS', operator: 'D' }), /US military/);
  assert.equal(about({ series: 'Thor', purpose: 'Commercial communications', owner: 'NOR' }), 'A commercial communications satellite, registered to Norway.');
  assert.equal(about({ purpose: 'Weather', owner: 'UK' }), 'A weather satellite, registered to the United Kingdom.');
  assert.equal(about({ purpose: 'Weather', owner: null }), 'A weather satellite.');
  assert.equal(about({ purpose: 'Weather', owner: 'ESA' }), 'A weather satellite, registered to the European Space Agency.');
  assert.match(about({ name: 'GPS 1', family: 'GPS' }), /your phone/);          // data from before there were series
});

test('the facts say how many of a series there are, and when a weight is not exact', () => {
  const two = prepare({ satellites: ['1', '2', '3'].map(id => ({ ...base, id, name: id, series: id === '3' ? undefined : 'KazSat', mass_kg: 1743, mass_about: id === '1', orbit: orbit(1, 0, 0) })), forecasts: {} });
  const [a, b, c] = two.map(s => facts(describe(s, {})));
  assert.deepEqual([a.Group, b.Group, c.Group], ['KazSat, 2 of them here', 'KazSat, 2 of them here', undefined]);
  assert.deepEqual([a['Weight at launch'], b['Weight at launch']], ['About 1,743 kg', '1,743 kg']);
});

test('every satellite in the list has a description', () => {
  const [head, ...rows] = readFileSync(new URL('../../src/orbitkeeper/satellites.csv', import.meta.url), 'utf8').trim().split(/\r?\n/)
    .map(line => [...line.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map(m => m[1] ?? m[2]));
  const satellites = rows.map(row => ({ ...base, ...Object.fromEntries(head.map((name, i) => [name, row[i] || undefined])), mass_kg: null, orbit: orbit(1.0027, 0, 0) }));
  assert.equal(satellites.length, 839);
  const cards = prepare({ satellites, forecasts: {} }).map(s => ({ ...describe(s, {}), series: s.series }));
  assert.deepEqual(cards.filter(card => card.about.length < 15).map(card => card.title), []);
  for (const name of [...Object.keys(ABOUT_SERIES), ...Object.keys(ABOUT_MILITARY)]) assert.ok(cards.some(card => card.series === name), name);
  for (const name of Object.keys(ABOUT)) assert.ok(satellites.some(s => s.name === name), name);
});

// --- what the last 12 months say ---

const history = (points, lifts = []) => ({ t: points.map(p => p[0]), h: points.map(p => p[1]), lifts: lifts.map(t => [t, 400, 402, 1.1]) });
const story = (h, more = {}) => heightStory(h, { builtDay: BUILT, ...more });

test('sinking, by how fast', () => {
  assert.equal(story(history([[-552, 474], [-4.2, 459.4], [359.9, 418.3]])).say, 'Drifting lower: 41 km over the last 12 months, about 110 m a day on average.');
  assert.match(story(history([[-552, 600], [-4.2, 590], [359.9, 580]])).say, /^Drifting slowly lower: 10 km .* 27 m a day/);
  assert.match(story(history([[-552, 600], [-4.2, 500], [359.9, 380]])).say, /^Low enough now that it is dropping quickly: 120 km/);
});

test('holding its height, never sinking by less than nothing', () => {
  for (const change of [0.9, 0.01, 0, -0.01, -0.9]) {
    assert.equal(story(history([[-552, 700], [-4.2, 700], [359.9, 700 - change]])).say, 'Holding steady: its height has changed by less than 1 km over the last 12 months.');
  }
});

test('lifts', () => {
  const sinking = [[-552, 430], [-4.2, 425], [359.9, 417]];
  assert.equal(story(history([[-552, 430], [-4.2, 425], [359.9, 424.6]], [-300, 20, 60, 200])).say, 'Drifts lower, then gets lifted back up. Tracking shows 3 lifts over the last 12 months.');
  assert.equal(story(history(sinking, [-300, 20, 60, 200])).lifts, 3);
  assert.equal(story(history(sinking, [165])).say, "Lifted once, in June. Overall it's 8 km lower over the last 12 months, about 22 m a day on average.");
  assert.equal(story(history(sinking, [165, 230])).say, "Lifted twice, in June and August. Overall it's 8 km lower over the last 12 months, about 22 m a day on average.");
  assert.equal(story(history([[-4.2, 425], [359.9, 428]], [165])).say, '3 km higher than 12 months ago, after a lift in June.');
  assert.equal(story(history([[-4.2, 425], [359.9, 428]], [165, 170])).say, '3 km higher than 12 months ago, after lifts in June.');
  assert.equal(story(history([[-4.2, 425], [359.9, 428]])).say, '3 km higher than 12 months ago.');
});

test('several lifts, but not back to where it was', () => {
  assert.equal(story(history([[-4.2, 490], [359.9, 479]], [20, 60, 90])).say, 'Lifted 3 times over the last 12 months, but 11 km lower overall.');
  assert.equal(story(history([[-4.2, 479], [359.9, 490]], [20, 60, 90])).say, 'Lifted 3 times over the last 12 months, and 11 km higher overall.');
});

test('steady means the whole time, not only the first and last day', () => {
  const dip = [[-4.2, 789], [20, 784.4], [21, 788.8], [359.9, 789]];
  assert.equal(story(history(dip, [20.5, 28])).say, "Its height changed by 5 km over the last 12 months, but it's back where it was. Lifted twice, in January.");
  assert.equal(story(history(dip, [20.5])).say, "Its height changed by 5 km over the last 12 months, but it's back where it was. Lifted once, in January.");
  assert.equal(story(history(dip)).say, "Its height changed by 5 km over the last 12 months, but it's back where it was.");
});

test('a small lift of a steady satellite is mentioned', () => {
  const small = [[-4.2, 827], [133, 826.87], [134, 827.03], [359.9, 826.9]];
  assert.equal(story(history(small, [133])).say, 'Holding steady: its height has changed by less than 1 km over the last 12 months, with one lift, in May.');
  assert.equal(story(history(small, [133, 170])).say, 'Holding steady: its height has changed by less than 1 km over the last 12 months, with two lifts, in May and June.');
});

test('a short history is judged by its rate', () => {
  assert.equal(story(history([[323.9, 500], [359.9, 499.31]])).say, 'Drifting slowly lower: 690 m since November, about 19 m a day on average.');
  assert.equal(story(history([[323.9, 500], [359.9, 500.5]])).say, '500 m higher than in November.');
  assert.equal(story(history([[340, 500], [359.9, 500.06]])).say, 'Tracked only since December. Its height has changed by less than 100 m so far.');
  assert.equal(story(history([[340, 500], [359.9, 499.94]])).say, 'Tracked only since December. Its height has changed by less than 100 m so far.');
  assert.equal(story(history([[340, 500], [359.9, 500.01]])).say, 'Holding steady: its height has changed by less than 1 km since December.');
});

test('a drop thin air does not explain still tells of its lifts', () => {
  assert.match(story(history([[-4.2, 500], [359.9, 476]], [20]), { reason: 'odd' }).say, /^Lifted once, in January/);
});

test('a satellite launched this year counts from when its tracking starts', () => {
  assert.equal(story(history([[140, 520], [359.9, 510]])).say, 'Drifting slowly lower: 10 km since May, about 45 m a day on average.');
  assert.equal(story(history([[140, 520], [359.9, 524]], [200])).say, '4 km higher than in May, after a lift in July.');
  assert.equal(story(history([[140, 520], [359.9, 519.8]])).say, 'Holding steady: its height has changed by less than 1 km since May.');
});

test('a drop that thin air does not explain', () => {
  assert.equal(story(history([[-4.2, 500], [359.9, 476]]), { reason: 'odd' }).say, "24 km lower over the last 12 months, but thin air alone doesn't explain it.");
});

test('a month in another year has its year', () => {
  const sinking = [[-4.2, 425], [359.9, 417]];
  assert.match(story(history(sinking, [-0.5])).say, /^Lifted once, in December 2025\. /);
  assert.match(story(history(sinking, [-0.5, 355])).say, /^Lifted twice, in December 2025 and December 2026\. /);
  const young = { builtDay: 380 };       // built on 16 January 2027
  assert.match(story(history([[340, 500], [379.9, 499.94]]), young).say, /km since December 2026\.$/);
  assert.match(story(history([[340, 500], [379.9, 503]], [372]), young).say, /^3 km higher than in December 2026, after a lift in January\./);
});

test('the chart covers 12 months up to the build, and marks the lifts', () => {
  const s = story(history([[-552, 430], [-10, 425], [359.9, 417]], [-300, 20, 60, 200]));
  assert.ok(Math.abs(s.from - (BUILT - 365)) < 1e-9 && s.to === BUILT);
  assert.deepEqual(s.piece.lifts, [20, 60, 200]);
  assert.ok(Math.abs(s.piece.t[0] - s.from) < 1e-9 && s.piece.h.at(-1) === 417);
});

test('the caption names the last confirmed height when it is over two days old', () => {
  const caption = (lastDay, lifts) => heightCaption({ lastDay, lifts, today: 361 });
  assert.equal(caption(359.5, 0), 'Average height over the last 12 months, km.');
  assert.equal(caption(359.5, 8), 'Average height over the last 12 months, km. Each mark on the bottom line is a lift.');
  assert.equal(caption(359.5, 1), 'Average height over the last 12 months, km. The mark on the bottom line is the lift.');
  assert.equal(caption(356.67, 0), 'Average height over the last 12 months, km. Last confirmed on 23 December 2026.');
});

test('whether there is anything to play', () => {
  assert.equal(mayPlay(history([[0, 500], [100, 499.5]])), false);
  assert.equal(mayPlay(history([[0, 500], [100, 498.9]])), true);
  assert.equal(mayPlay(history([[0, 500], [100, 499.9]], [1, 2, 3])), true);
  assert.equal(mayPlay(history([[0, 500], [5, 480]])), false);
});

test('reading a height between points, and cutting a piece out', () => {
  const h = history([[0, 10], [10, 20], [20, 0]], [5, 15]);
  assert.deepEqual([-1, 0, 5, 10, 15, 20, 21].map(t => heightAt(h, t)), [10, 10, 15, 20, 10, 0, 0]);
  assert.deepEqual(cut(h, 5, 15), { t: [5, 10, 15], h: [15, 20, 10], lifts: [15] });
});

test('how much room a history needs is guessed before it comes', () => {
  const today = dayFromIso('2026-12-27'), old = { launched: '2010-01-01', lifts: 0, lifts_12_months: 0 };
  assert.deepEqual(expectHeights(old, { drop_km_month: 1 }, today), { lines: 2, play: true });
  assert.deepEqual(expectHeights(old, { drop_km_month: 0.01 }, today), { lines: 2, play: false });
  assert.deepEqual(expectHeights({ ...old, lifts: 9, lifts_12_months: 9 }, undefined, today), { lines: 2, play: true });
  assert.equal(expectHeights({ ...old, lifts: 1, lifts_12_months: 1 }, undefined, today).lines, 3);
  assert.equal(expectHeights(old, { drop_km_month: 17 }, today).lines, 3);
  assert.equal(expectHeights({ ...old, launched: '2026-12-01' }, { drop_km_month: 0.5 }, today).play, false);
  assert.equal(expectHeights({ ...old, launched: null }, { drop_km_month: 0.5 }, today).play, true);
});
