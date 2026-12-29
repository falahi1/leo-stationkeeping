import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ISS, LOW, HIGH } from '../js/satellites.js';
import { allowed, canCarryOn, canUseRealLifts, carryOn, isEdited, ownSettings, resetText, runnable, settingsFor, simulate, tankOf, whyNoRealLifts, whyNot } from '../js/simcase.js';
import { engineNote, nowName, simLabels, simStory, startText } from '../js/simstory.js';

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const { sun, satellites } = read('./sim.json');
sun.air = read('./air.json');
const near = (a, b, limit) => assert.ok(Math.abs(a - b) <= limit, `${a} is not within ${limit} of ${b}`);

// The fixture has only the ends of each history, which is all the runs need.
const stored = satellites.find(s => s.name === 'NUSAT-26');
const n26 = { id: '52184', name: 'NUSAT-26', family: 'ÑuSat', group: LOW, inclination: stored.inclination, mass_kg: 41.5, dry_mass_kg: 38.5, lifts: 10, lifts_12_months: 0 };
const history = { t: [stored.first[0], stored.last[0]], h: [stored.first[1], stored.last[1]], lifts: stored.lifts };
const forecast = { t: stored.last[0], height_km: stored.last[1], B: stored.B, early: 450, mid: 710, late: 1290 };
const past = settingsFor(n26, { history, forecast, sun }), now = settingsFor(n26, { history, forecast, sun, when: 'now' });
const words = result => { const s = simStory(result); return [s.headline, s.say, ...(s.table?.rows.flat() ?? []), ...simLabels(result).flat()].filter(Boolean).join(' | '); };
const clean = result => { const text = words(result); assert.doesNotMatch(text, /NaN|undefined|null|Infinity|--|–|—| {2}|\.\./, text); return text; };
const row = (result, name) => simStory(result).table.rows.find(r => r[0].startsWith(name)).slice(1);

test('the list: those with real lifts, and the rest', () => {
  const B = 0.01, sats = [{ id: 'a', lifts: 4, mass_kg: 5 }, { id: 'b', lifts: 3, mass_kg: 5 }, { id: 'c', lifts: 9, mass_kg: 5 },
    { id: 'd', lifts: 0, mass_kg: 5 }, { id: 'e', lifts: 0, mass_kg: null, usual: { massKg: 5, fuelKg: null } }, { id: 'f', lifts: 9, mass_kg: null, usual: null }];
  const { lifted, others } = runnable(sats, { a: { B }, b: { B }, c: { reason: 'short' }, e: { B }, f: { B } });
  assert.deepEqual([lifted.map(s => s.id), others.map(s => s.id)], [['a'], ['b', 'e']]);
});

test('why one is not in the list', () => {
  assert.match(whyNot({ name: 'GPS 11', group: HIGH }), /^GPS 11 is too high for air to matter/);
  assert.match(whyNot({ ...n26, name: 'Landsat 8' }, { reason: 'steady' }), /^Landsat 8 has hardly sunk lately/);
  assert.match(whyNot({ ...n26, name: 'Tiangong' }, { reason: 'short', short_since: 'lift' }), /^Tiangong was lifted not long ago/);
  assert.equal(whyNot({ ...n26, name: 'Tiangong', mass_kg: null, usual: null }, { B: 0.01 }), "Tiangong has no listed mass, so I can't work out how much fuel its lifts would take.");
});

test('mass and fuel: listed, by share, the usual ones of a family, and the Space Station', () => {
  assert.deepEqual(tankOf(n26), { massKg: 41.5, fuelKg: 3, ispS: 220, massFrom: 'listed', fuelFrom: 'listed' });
  assert.deepEqual(tankOf({ id: '1', mass_kg: 7547, dry_mass_kg: null }), { massKg: 7547, fuelKg: 528, ispS: 220, massFrom: 'listed', fuelFrom: 'share' });
  assert.deepEqual(tankOf({ id: ISS, mass_kg: 420_000, dry_mass_kg: null }), { massKg: 420_000, fuelKg: 10_000, ispS: 310, massFrom: 'listed', fuelFrom: 'refilled' });
  const unlisted = usual => tankOf({ id: '1', mass_kg: null, dry_mass_kg: null, usual });
  assert.deepEqual(unlisted({ massKg: 5.7, fuelKg: null }), { massKg: 5.7, fuelKg: 0.399, ispS: 220, massFrom: 'family', fuelFrom: 'share' });
  assert.deepEqual(unlisted({ massKg: 41.5, fuelKg: 3 }), { massKg: 41.5, fuelKg: 3, ispS: 220, massFrom: 'family', fuelFrom: 'family' });
});

test('it starts with the real lifts, from the first tracked day', () => {
  assert.deepEqual([past.burns, past.startDay, past.endDay, past.values.fuelKg], ['real', history.t[0], history.t[1], 3]);
  assert.equal(startText(past), '41.5 kg, starting at 474 km with 3.0 kg of fuel');
  assert.ok(canUseRealLifts(past));
});

test('from today, the fuel the real lifts used is gone, and so is its mass', () => {
  near(3 - now.values.fuelKg, 0.7, 0.03);
  near(41.5 - now.values.massKg, 0.7, 0.03);
  assert.equal(startText(now), '40.8 kg, starting now at 418 km with 2.3 kg of fuel');
  assert.equal(now.burns, 'mine');
  assert.equal(whyNoRealLifts(now), 'The real burns are all in the past, so you make the rules.');
});

test('fuel stays under the mass whatever is typed', () => {
  assert.equal(allowed('fuelKg', 100, 41.5), 0.9 * 41.5);
  assert.equal(allowed('fuelKg', -1, 41.5), 0);
  assert.equal(allowed('startKm', 5000, 41.5), 900);
  const silly = { ...past, burns: 'mine', values: { ...past.values, massKg: 1, fuelKg: 50_000 } };
  assert.ok(simulate(silly, sun).run.lifts.length > 0);
});

test('real lifts: how far out my model is', () => {
  const result = simulate(past, sun), { headline, say } = simStory(result);
  assert.equal(headline, 'My model is typically 1.3 km out');
  assert.match(say, /Since the last lift it has run 18 months on its own, and it says 420 km\. Tracking says 418 km\.$/);
  assert.deepEqual(row(result, 'Biggest miss'), ['', '4.2 km']);
  assert.deepEqual(row(result, 'Push for 10 lifts'), ['', '36 m/s']);
  assert.deepEqual(row(result, 'Height on 26 Dec 2026'), ['418 km', '420 km']);
  assert.match(clean(result), /A full tank in June 2024, and a hydrazine engine\./);
});

test('real lifts, bi-elliptic: too little fuel, and what Hohmann would cost', () => {
  const result = simulate({ ...past, beyondKm: 25 }, sun), { headline, say } = simStory(result);
  assert.equal(headline, 'Enough fuel for only 9 of its 10 lifts');
  assert.match(say, /^Bi-elliptic needs 158 m\/s for those lifts\. Hohmann would need only 33 m\/s\. It would now be at/);
  clean(result);
});

test('real lifts, when the model comes down though the real one is still up', () => {
  const result = simulate({ ...past, forecast: { ...forecast, B: 0.15 } }, sun);
  assert.match(clean(result), /Here it comes down in \w+ \d{4}, while the real one is still at 418 km\./);
  assert.deepEqual(row(result, 'Height'), ['418 km', 'Came down']);
});

test('my rules beside the real record', () => {
  const result = simulate({ ...past, burns: 'mine', lowestKm: 470, raiseKm: 6.7 }, sun);
  assert.match(clean(result), /last lifted in June 2025\. Up to then it was lifted 10 times, and your rules made it 9\./);
  assert.deepEqual(row(result, 'Lifts')[0], '10');
  const none = simulate({ ...past, burns: 'mine', lowestKm: 300 }, sun);
  assert.match(clean(none), /^It comes down in Oct 2025 \| The fuel was enough for 41 lifts\. After September 2025 it can't be lifted again/);
  const dry = simulate({ ...past, burns: 'mine', lowestKm: 470, values: { ...past.values, fuelKg: 0 } }, sun);
  assert.match(clean(dry), /^It comes down in May 2025 \| After July 2024 it can't be lifted, so it sinks\./);
});

test('from today: until the fuel is gone, and beside doing nothing', () => {
  const result = simulate(now, sun), { headline, say } = simStory(result);
  assert.equal(headline, 'Fuel gone in 2033, down in 2034');
  assert.match(say, /^Keeping NUSAT-26 above 418 km takes \d+ lifts\. The fuel lasts 6½? years, then it sinks for \d+ months\.$/);
  assert.deepEqual(row(result, 'Comes down'), ['Dec 2027', '2034']);
  assert.match(clean(result), /The fuel left if its tank was full in June 2024, and a hydrazine engine\./);
});

test('from today: still up when the Sun forecast ends, whatever year that is', () => {
  const result = simulate({ ...now, values: { ...now.values, fuelKg: 20 } }, sun);
  assert.match(clean(result), /^Still flying in October 2041 \| Keeping NUSAT-26 above 418 km takes \d+ lifts by October 2041, when the Sun forecast ends/);
  assert.equal(row(result, 'Comes down')[1], 'After Oct 2041');
  assert.match(clean(simulate({ ...now, values: { ...now.values, startKm: 900 } }, sun)), /It never needs a lift/);
});

test('from today, unchanged: the date with no lifts is the one in forecasts.json', () => {
  assert.equal(simulate(now, sun).noLiftDay, 710);
  assert.equal(simulate({ ...now, forecast: { ...forecast, mid: null } }, sun).noLiftDay, null);
  const changed = simulate({ ...now, values: { ...now.values, areaM2: 1 } }, sun);
  assert.ok(changed.edited && changed.noLiftDay < 600);
  const single = simulate({ ...now, values: { ...now.values, fuelKg: 0 }, base: { ...now.base, fuelKg: 0 } }, sun);
  assert.match(clean(single), /^Not enough fuel for a single lift \| Without one it comes down in Dec 2027\./);
});

test('carrying on past today', () => {
  const real = simulate(past, sun);
  assert.ok(canCarryOn(real));
  const more = carryOn(real, sun);
  assert.ok(!canCarryOn(more));
  assert.match(clean(more), /^Fuel gone in 2033, down in 2034 \| After that, holding it near 418 km takes \d+ more lifts\./);
  assert.match(clean(carryOn(simulate({ ...past, burns: 'mine' }, sun), sun)), /keeping your rules/);
  assert.ok(!canCarryOn(simulate({ ...past, beyondKm: 25 }, sun)));
});

test('one launched in 2026: its own first year, and nothing about years it did not fly', () => {
  const sat = { id: '9', name: 'FLOCK 4J-17', family: 'Dove', group: LOW, mass_kg: null, dry_mass_kg: null, lifts: 0, usual: { massKg: 5.7, fuelKg: null } };
  const young = { t: [293, 359.8], h: [512, 510.3], lifts: [] }, f = { t: 359.8, height_km: 510.3, B: 0.0196, early: 1042, mid: 3022, late: null };
  const result = simulate(settingsFor(sat, { history: young, forecast: f, sun }), sun), text = clean(result);
  assert.match(text, /^No lifts needed \| It stayed above 502 km for the whole 2 months\./);
  assert.match(text, /Assumed \| 5\.7 kg, the usual listed mass of a Dove\. A hydrazine engine it doesn't have, with 7% of its weight as fuel\./);
  const twin = { ...sat, name: 'NUSAT-56', family: 'ÑuSat', usual: { massKg: 41.5, fuelKg: 3 } };
  assert.match(clean(simulate(settingsFor(twin, { history: young, forecast: f, sun }), sun)), /41\.5 kg, the usual listed mass of a ÑuSat\. A full tank in October 2026, holding 3\.0 kg as is usual for a ÑuSat, and a hydrazine engine\./);
  assert.doesNotMatch(text, /202[45]/);
  assert.match(engineNote(sat).map(part => [part].flat()[0]).join(''), /^FLOCK 4J-17 has no engine\. .* Planet's Doves, like this one, are spaced out by changing their drag on purpose, so the drag used here is less certain\.$/);
  assert.equal(engineNote(n26), null);
  assert.equal(row(result, 'Lifts')[0], 'None seen');
  const late = simulate(settingsFor(sat, { history: young, forecast: f, sun, when: 'now' }), sun);
  assert.match(clean(late), /\|/);
});

test('each flies at its own inclination, and your own at a stated one', () => {
  const tilted = inclination => simulate({ ...past, sat: { ...n26, inclination } }, sun).run.h.at(-1);
  assert.ok(Math.abs(tilted(28.5) - tilted(97.5)) > 0.5);
  assert.equal(tilted(97.5), tilted(99));               // the end of the table is held
  assert.match(clean(simulate(ownSettings({ sun }), sun)), /Its orbit is tilted 97\.5° to the equator, like most satellites here\./);
});

test('the assumed magnetic activity is said wherever the forecast is used', () => {
  const said = /magnetic activity \(Ap\) stays at 11/;
  assert.match(clean(simulate(now, sun)), said);
  assert.match(clean(simulate(ownSettings({ sun, when: 'now' }), sun)), said);
  assert.match(clean(carryOn(simulate(past, sun), sun)), said);
  assert.doesNotMatch(clean(simulate(past, sun)), said);
});

test('build your own is never beside tracking', () => {
  for (const when of ['past', 'now']) {
    const result = simulate(ownSettings({ sun, when }), sun), text = clean(result);
    assert.doesNotMatch(text, /Real|Tracked|real one/);
    assert.ok(!result.edited);
  }
  assert.deepEqual(simStory(simulate(ownSettings({ sun }), sun)).table.columns, ['Yours']);
});

test('changed numbers rule out the real lifts, and are labelled', () => {
  const changed = { ...past, burns: 'mine', values: { ...past.values, massKg: 60 } };
  assert.ok(isEdited(changed) && !canUseRealLifts(changed));
  assert.match(whyNoRealLifts(changed), /You changed its numbers/);
  assert.match(clean(simulate(changed, sun)), /And the numbers you changed\./);
});

test('"today" is a date once the tracking is over a week old', () => {
  assert.equal(nowName(359.9, 361), 'today');
  assert.equal(nowName(359.9, 370), '26 Dec 2026');
});

test('too little fuel to get up to the chosen height is said, and nothing is kept above it', () => {
  const high = simulate({ ...now, lowestKm: 700 }, sun), top = Math.round(high.run.lifts.at(-1)[2]);
  assert.ok(top < 660);
  assert.match(clean(high), new RegExp(`^Not enough fuel to get above 700 km \\| ${high.run.lifts.length} lifts get NUSAT-26 to ${top} km, and there isn't enough fuel for another\\. (It comes down in 20\\d\\d|It is still up in October 2041, when the Sun forecast ends)\\. \\|`));
  const before = simulate({ ...past, burns: 'mine', lowestKm: 700, values: { ...past.values, fuelKg: 1.5 } }, sun);
  assert.match(clean(before), /^Not enough fuel to get above 700 km \| \d+ lifts got NUSAT-26 to [56]\d\d km, and there wasn't enough fuel for another\./);
  assert.doesNotMatch(words(high) + words(before), /[Kk]eeping|kept|lasts/);
  // Just short of it must not be rounded up to it, and reaching it is not "above" it.
  const short = (startKm, raiseKm) => simStory(simulate({ ...now, lowestKm: 430, raiseKm, values: { ...now.values, startKm, fuelKg: 0.045 } }, sun)).say;
  assert.match(short(426.6, 3), /^1 lift gets NUSAT-26 to 429 km/);
  assert.match(short(427, 3), /^1 lift gets NUSAT-26 to 430 km/);
});

test('fuel is called gone only when next to none is left', () => {
  const spent = simulate(now, sun);
  assert.ok(spent.run.fuel.at(-1) < 0.02 * now.values.fuelKg);
  assert.match(clean(spent), /^Fuel gone in 2033, down in 2034 .* The fuel lasts 6½ years/);

  const left = simulate({ ...now, beyondKm: 200 }, sun);
  assert.ok(left.run.fuel.at(-1) > 0.02 * now.values.fuelKg);
  assert.match(clean(left), /^Last lift in \w+ \d{4}, down in \w+ \d{4} \| Keeping NUSAT-26 above 418 km takes 1 lift\. After \d+ \w+ the fuel left \(\d+ g\) is too little for another, so it sinks and comes down \d+ months later\. Bi-elliptic/);
  assert.doesNotMatch(words(left), /gone|lasts/);

  const iss = satellites.find(s => s.name === 'ISS');
  const station = { id: ISS, name: 'ISS', family: 'Well known', group: LOW, mass_kg: 420_000, dry_mass_kg: null, lifts: 35, lifts_12_months: 9 };
  const settings = settingsFor(station, { history: { t: [iss.first[0], iss.last[0]], h: [iss.first[1], iss.last[1]], lifts: iss.lifts }, forecast: { B: iss.B, mid: 700 }, sun, when: 'now' });
  const heavy = simulate({ ...settings, beyondKm: 25 }, sun);
  assert.match(clean(heavy), /^Last lift in .* the fuel left \(1\.\d tonnes\) is too little for another/);
  assert.match(clean(heavy), /Assumed \| 10 tonnes of fuel, and an engine with a specific impulse of 310 s\. Visiting ships refill the fuel, so it has no fixed amount\./);
});

test('carrying on with too little fuel for even one more lift', () => {
  const settings = { ...past, burns: 'mine', lowestKm: 470, raiseKm: 6.7 }, before = simulate(settings, sun);
  before.run.fuel[before.run.fuel.length - 1] = 0.05;
  assert.match(clean(carryOn(before, sun)), /^Not enough fuel for another lift \| After that it can only sink\. It comes down in 20\d\d\./);
});

test('no length of time is given as zero', () => {
  // The last lifts are a kilometre each, low down, where they last hours.
  const low = simulate({ ...now, lowestKm: 300, raiseKm: 1, values: { ...now.values, startKm: 299, areaM2: 40, fuelKg: 0.06 } }, sun);
  assert.doesNotMatch(clean(low), /\b0 (day|week|month|year)/);
});

test('why the real lifts are not offered: the lasting reason before the date', () => {
  const as = (sat, when) => whyNoRealLifts({ ...now, sat, when, lifts: [] });
  for (const when of ['past', 'now']) {
    assert.equal(whyNoRealLifts(ownSettings({ sun, when })), 'Your own satellite has no real burns to copy.');
    assert.equal(as({ ...n26, name: 'Hubble' }, when), 'It has no engine, so there are no real burns.');
    assert.equal(as(n26, when), 'NUSAT-26 has no regular lifts on record.');
  }
});

test('large numbers of lifts are written the same everywhere', () => {
  const many = simulate({ ...past, burns: 'mine', lowestKm: 470, raiseKm: 1 }, sun);
  const run = { ...many.run, lifts: Array.from({ length: 18_401 }, () => many.run.lifts[0]) };
  const result = { ...many, run };
  assert.match(simStory(result).headline, /18,401 lifts/);
  assert.equal(row(result, 'Lifts')[1], '18,401');
  assert.equal(row({ ...simulate(now, sun), run }, 'Lifts')[1], '18,401');
});

test('switching dates says what it resets', () => {
  assert.equal(resetText(past, past), null);
  const typed = { ...past, values: { ...past.values, massKg: 60 } };
  assert.equal(resetText(typed, past), 'The numbers you typed were reset for these dates.');
  assert.equal(resetText({ ...past, raiseKm: 20 }, past), 'Your rules were reset for these dates.');
  assert.equal(resetText({ ...typed, lowestKm: 480 }, past), 'The numbers you typed and your rules were reset for these dates.');
});
