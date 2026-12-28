import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FAR, HIGH, LOW, MEDIUM, fitZoom, prepare } from '../js/satellites.js';

export const orbit = (MEAN_MOTION, ECCENTRICITY = 0.001, INCLINATION = 50) =>
  ({ MEAN_MOTION: String(MEAN_MOTION), ECCENTRICITY: String(ECCENTRICITY), INCLINATION: String(INCLINATION) });
const raw = (id, name, family, o, more) => ({ id, name, family, purpose: 'x', kind: 'Science', operator: 'C', owner: 'US',
  launched: '2020-02-03', site: 'AFETR', has_history: false, lifts: 0, lifts_12_months: 0, orbit: o, ...more });
const near = (a, b, limit) => assert.ok(Math.abs(a - b) < limit, `${a} is not within ${limit} of ${b}`);

const list = [
  raw('1', 'Low', 'Dove', orbit(15.5), { has_history: true }), raw('2', 'GPS 11', 'GPS', orbit(2.0056, 0.01)),
  raw('3', 'TV', 'GEO', orbit(1.00273791, 0.0002, 0.1)), raw('4', 'Chandra', 'Higher', orbit(0.378, 0.754)),
  raw('50463', 'James Webb', 'Higher', null, { owner: 'ESA' }), raw('6', 'Lemur Mjr092620', 'LEMUR', orbit(15.1)),
];
const [low, gps, tv, chandra, webb, lemur] = prepare({ satellites: list, forecasts: { 1: { height_km: 400.4 } } });

test('orbits are sorted into the four boxes', () => {
  assert.deepEqual([low, gps, tv, chandra, webb].map(s => s.group), [LOW, MEDIUM, HIGH, FAR, FAR]);
});

// a = (mu / n^2)^(1/3): a geostationary satellite is 35,786 km up.
test('heights come from the published mean motion', () => {
  near(tv.heights[0], 35786, 1);
  assert.equal(tv.heights.length, 1);
  assert.equal(chandra.heights.length, 2);
  near((chandra.heights[0] + chandra.heights[1]) / 2 + 6378.137, 80799, 5);
  near(tv.periodMin, 1436.07, 0.01);
  assert.equal(webb.heights, null);
});

test('a low satellite shows its last confirmed height, or its orbit without one', () => {
  assert.equal(low.heights[0], 400.4);
  near(lemur.heights[0], 536, 3);
});

test('LEMUR code names are written in capitals', () => {
  assert.equal(lemur.name, 'Lemur MJR092620');
  assert.equal(low.name, 'Low');
});

test('the zoom that fits a whole orbit', () => {
  assert.equal(fitZoom(low), 1);
  near(fitZoom(tv), 0.84 * 6378.137 / 42164, 1e-3);
  near(fitZoom(webb), 0.84 * 6378.137 / 1.5e6, 1e-4);
  near(fitZoom(webb, { distanceKm: 1.7e6 }), 0.84 * 6378.137 / 1.7e6, 1e-5);
  near(fitZoom(tv, { share: 0.5 }), 0.5 * 6378.137 / 42164, 1e-3);
  assert.equal(fitZoom(low, { share: 0.5 }), 1);
});

test('fields that are missing do not turn into NaN', () => {
  const [bare] = prepare({ satellites: [raw('9', 'Bare', 'Dove', {}, { launched: null, owner: null })], forecasts: {} });
  assert.deepEqual([bare.heights, bare.periodMin, bare.inclination, bare.launchYear], [null, null, null, null]);
});

test('one with no listed mass gets the usual one of its family', () => {
  const one = (id, family, mass_kg = null, dry_mass_kg = null) => raw(id, id, family, orbit(15.5), { mass_kg, dry_mass_kg });
  const found = new Map(prepare({ forecasts: {}, satellites: [
    one('a', 'Dove', 5), one('b', 'Dove', 5), one('c', 'Dove', 9), one('d', 'Dove', 6, 5), one('e', 'Dove'),
    one('f', 'ÑuSat', 41.5, 38.5), one('g', 'ÑuSat', 40, 36), one('h', 'ÑuSat', 41.5, 38.5), one('i', 'ÑuSat'),
    one('j', 'Well known'), one('k', 'Well known', 2710, 2390), one('l', 'Well known', 5190, 4854),
  ] }).map(sat => [sat.id, sat.usual]));
  assert.deepEqual(found.get('e'), { massKg: 5.5, fuelKg: null });        // only one of five has a dry mass
  assert.deepEqual(found.get('i'), { massKg: 41.5, fuelKg: 3 });
  assert.equal(found.get('j'), null);                                     // a mixed bag, not a family
  assert.equal(found.get('a'), null);
});
