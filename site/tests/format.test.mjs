import assert from 'node:assert/strict';
import { test } from 'node:test';
import { count, dayFromIso, duration, farKm, fuelText, isoDay, kmTo, longDate, longMonth, massText, monthName, monthYear, plural, pushText, shortDate, timeSpan, unbroken, wholeKm } from '../js/format.js';

test('days since 1 January 2026 become dates, in UTC', () => {
  assert.equal(longDate(0), '1 January 2026');
  assert.equal(longDate(356.67), '23 December 2026');
  assert.equal(longDate(-552.8), '27 June 2024');
  assert.equal(longDate(356.67, { year: false }), '23 December');
  assert.equal(shortDate(100), '11 Apr');
  assert.equal(shortDate(100, { year: true }), '11 Apr 2026');
  assert.equal(monthName(-4), 'December');
  assert.equal(monthYear(360.8), 'Dec 2026');
  assert.equal(longMonth(5766), 'October 2041');
});

test('dates for the date boxes go there and back', () => {
  assert.equal(isoDay(0), '2026-01-01');
  assert.equal(isoDay(356.67), '2026-12-23');
  assert.equal(dayFromIso('2026-12-23'), 356);
  assert.equal(isoDay(dayFromIso('2024-02-29')), '2024-02-29');
});

test('lengths of time', () => {
  assert.equal(timeSpan(90, 900), '3 months to 2½ years');
  assert.equal(timeSpan(90, 150), '3 to 5 months');
  assert.equal(timeSpan(20, 40), '3 to 6 weeks');
  assert.equal(timeSpan(5, 8), '1 week');
  assert.equal(timeSpan(7, 30), '1 to 4 weeks');
  assert.equal(timeSpan(30, 100), '4 weeks to 3 months');
  assert.equal(timeSpan(400, 800), '1 to 2 years');
  assert.equal(timeSpan(365, 1300), '1 to 3½ years');
});

test('heights and distances', () => {
  assert.equal(wholeKm(417.4), '417');
  assert.equal(wholeKm(35786.4), '35,786');
  assert.equal(wholeKm(384400), '384,400');
  assert.equal(farKm(1234.5), '1,235');
  assert.equal(farKm(139123), '139,100');
  assert.equal(farKm(1_691_000), '1.7 million');
  assert.equal(kmTo(23.42, 1), '23.4 km');
  assert.equal(count(1234), '1,234');
});

test('fuel, mass and push', () => {
  assert.deepEqual([0, 0.004, 0.69, 0.996, 2.31, 12.4, 472, 996, 5930, 10_000].map(fuelText),
    ['none', 'under 10 g', '690 g', '1.0 kg', '2.3 kg', '12 kg', '470 kg', '1.0 tonnes', '5.9 tonnes', '10 tonnes']);
  assert.deepEqual([5, 41.5, 7547, 420_000].map(massText), ['5 kg', '41.5 kg', '7,547 kg', '420 tonnes']);
  assert.deepEqual([0.02, 0.5, 6.64, 9.96, 124.3, 3210].map(pushText), ['under 0.1 m/s', '0.5 m/s', '6.6 m/s', '10 m/s', '124 m/s', '3,210 m/s']);
});

test('how long something took', () => {
  assert.deepEqual([0, 0.4, 0.99].map(duration), ['less than a day', 'less than a day', 'less than a day']);
  assert.deepEqual([1, 35, 61, 545, 700, 913, 2370].map(duration), ['1 day', '35 days', '2 months', '18 months', '2 years', '2½ years', '6½ years']);
  assert.deepEqual([plural(1, 'lift'), plural(1200, 'lift')], ['1 lift', '1,200 lifts']);
});

test('a number stays on the line of its unit', () => {
  assert.equal(unbroken('It is at 420 km. 3 kites used 36 m/s and 2 kg.'), 'It is at 420\u00a0km. 3 kites used 36\u00a0m/s and 2\u00a0kg.');
});
