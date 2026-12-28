// Dates, heights and lengths of time as text.  Days (t) count from 1 January 2026 UTC, as in the
// data files.
const DAY_MS = 86_400_000, ORIGIN_MS = Date.UTC(2026, 0, 1);

export const dayToMs = t => ORIGIN_MS + t * DAY_MS;
export const msToDay = ms => (ms - ORIGIN_MS) / DAY_MS;

const inUtc = (t, options) => new Date(dayToMs(t)).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
const ifYear = year => year ? { year: 'numeric' } : {};

export const longDate = (t, { year = true } = {}) => inUtc(t, { day: 'numeric', month: 'long', ...ifYear(year) });
export const shortDate = (t, { year = false } = {}) => inUtc(t, { day: 'numeric', month: 'short', ...ifYear(year) });
export const monthName = t => inUtc(t, { month: 'long' });
export const shortMonth = t => inUtc(t, { month: 'short' });
export const monthYear = t => inUtc(t, { month: 'short', year: 'numeric' });
export const longMonth = t => inUtc(t, { month: 'long', year: 'numeric' });
export const yearOf = t => new Date(dayToMs(t)).getUTCFullYear();

/** The time of day where the visitor is, as 19:31. */
export const clockTime = ms => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// As the date boxes write a day: 2026-12-23.  The small step keeps a day that is a rounding
// error short of midnight on the right side of it.
export const isoDay = t => new Date(dayToMs(t + 1e-6)).toISOString().slice(0, 10);
export const dayFromIso = iso => msToDay(Date.parse(`${iso}T00:00Z`));

export const count = n => n.toLocaleString('en-GB');
export const kmTo = (km, digits) => `${km.toFixed(digits)} km`;
export const wholeKm = km => count(Math.round(km));

/** Distances far out, rounded as far as anyone needs: 139,100 or 1.7 million. */
export function farKm(km) {
  if (km >= 1e6) return `${(km / 1e6).toFixed(1)} million`;
  return count(km >= 1e4 ? Math.round(km / 100) * 100 : Math.round(km));
}

/** The same text, with no line break between a number and its unit. */
export const unbroken = text => text.replace(/(\d) (?=(km|kg|g|m\/s|tonnes)\b)/g, '$1\u00a0');

/** An amount of fuel: 690 g, 2.3 kg, 470 kg, 5.9 tonnes. */
export function fuelText(kg) {
  if (kg <= 0) return 'none';
  if (kg < 0.01) return 'under 10 g';
  if (kg < 0.995) return `${Math.round(kg * 100) * 10} g`;
  if (kg < 9.95) return `${kg.toFixed(1)} kg`;
  if (kg < 995) return `${kg < 100 ? Math.round(kg) : Math.round(kg / 10) * 10} kg`;
  return `${kg < 9950 ? (kg / 1000).toFixed(1) : count(Math.round(kg / 1000))} tonnes`;
}

/** The mass of a satellite: 41.5 kg, 7,547 kg, 420 tonnes. */
export function massText(kg) {
  if (kg >= 1e4) return `${count(Math.round(kg / 1000))} tonnes`;
  return `${count(kg < 100 ? Number(kg.toFixed(1)) : Math.round(kg))} kg`;
}

export const pushText = mps => mps < 0.095 ? 'under 0.1 m/s' : `${mps < 9.95 ? mps.toFixed(1) : count(Math.round(mps))} m/s`;

/** A length of time: "less than a day", "12 days", "18 months", "2½ years". */
export function duration(days) {
  if (days < 1) return 'less than a day';
  if (days < 60) return plural(Math.round(days), 'day');
  if (days < 700) return plural(Math.round(days / 30.44), 'month');
  const halves = Math.round(days / 365.25 * 2);
  return `${Math.floor(halves / 2)}${halves % 2 ? '½' : ''} years`;
}
export const plural = (n, word) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;

const WEEKS = ['week', 7, 1], MONTHS = ['month', 30.44, 1], YEARS = ['year', 365.25, 0.5];

/** From a to b days, in the units people use: "3 months to 2½ years". */
export function timeSpan(a, b) {
  const unitFor = days => days < 75 ? WEEKS : days < 600 ? MONTHS : YEARS;
  const inUnits = (days, [name, size, step]) => {
    const value = Math.max(step, Math.round(days / size / step) * step);
    const number = value % 1 ? `${Math.floor(value) || ''}½` : `${value}`;
    return { number, name, text: `${number} ${name}${value === 1 ? '' : 's'}` };
  };
  const from = inUnits(a, a >= 350 && b > 600 ? YEARS : unitFor(a)), to = inUnits(b, unitFor(b));
  if (from.text === to.text) return to.text;
  return `${from.name === to.name ? from.number : from.text} to ${to.text}`;
}
