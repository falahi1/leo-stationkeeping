import assert from 'node:assert/strict';
import { test } from 'node:test';
import { count, dayFromIso, farKm, isoDay, kmTo, longDate, monthName, monthYear, shortDate, timeSpan, wholeKm } from '../js/format.js';

test('days since 1 January 2026 become dates, in UTC', () => {
  assert.equal(longDate(0), '1 January 2026');
  assert.equal(longDate(356.67), '23 December 2026');
  assert.equal(longDate(-552.8), '27 June 2024');
  assert.equal(longDate(356.67, { year: false }), '23 December');
  assert.equal(shortDate(100), '11 Apr');
  assert.equal(shortDate(100, { year: true }), '11 Apr 2026');
  assert.equal(monthName(-4), 'December');
  assert.equal(monthYear(360.8), 'Dec 2026');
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
