// The air's density from NRLMSISE-00, read from air.json.  src/orbitkeeper/air.py makes it, and
// build.py says how it is packed.  Between its points: straight lines in time and inclination, and a
// cubic through four heights, all in ln(density), as in air.py.
const kept = new WeakMap();         // file => Map of inclination => air

/**
 * The air for one inclination, in degrees: { points, density, floorBelow }.
 *   points            [{ t }], the days: the measured ones, then the forecast's.  The last measured
 *                     day is there twice, first measured and then forecast
 *   density(i)        a function (day, km) => kg/m³, for the days from points[i] to points[i + 1]
 *   floorBelow(km)    the next height down where the cubic changes
 * Beyond the ends the last values hold.
 */
export function airAt(file, inclination) {
  if (!kept.has(file)) kept.set(file, new Map());
  const made = kept.get(file);
  if (!made.has(inclination)) made.set(inclination, make(file, inclination));
  return made.get(inclination);
}

function make({ inclinations, heights: [first, stepKm, count], observed_t, forecast_t, step, offset_step, rows }, inclination) {
  const points = [...observed_t, ...forecast_t].map(t => ({ t }));
  const size = points.length * count, last = inclinations.length - 1;

  /** One inclination's part of rows, added up along the heights and then the days. */
  const unpacked = which => {
    const part = Float64Array.from(rows.slice(which * size, (which + 1) * size));
    for (let i = 0; i < size; i++) if (i % count) part[i] += part[i - 1];
    for (let i = count; i < size; i++) part[i] += part[i - count];
    return part;
  };
  const held = Math.min(Math.max(inclination, inclinations[0]), inclinations[last]);
  const above = Math.max(1, inclinations.findIndex(i => i >= held)), below = above - 1;
  const share = (held - inclinations[below]) / (inclinations[above] - inclinations[below]);
  // The last inclination is there in full, the others as how much they differ from it.
  const base = unpacked(last), under = unpacked(below), over = above === last ? null : unpacked(above);
  const ln = base.map((b, i) => step * b + offset_step * ((1 - share) * under[i] + (over ? share * over[i] : 0)));

  const density = i => {
    const from = points[i].t, span = points[i + 1].t - from, a = i * count, b = a + count;
    return (day, km) => {
      const y = (Math.min(Math.max(km, first), first + stepKm * (count - 1)) - first) / stepKm;
      const j = Math.min(Math.max(Math.floor(y), 1), count - 3), p = y - j, after = (day - from) / span;
      const at = k => ln[a + j + k] + after * (ln[b + j + k] - ln[a + j + k]);
      return Math.exp(-p * (p - 1) * (p - 2) / 6 * at(-1) + (p + 1) * (p - 1) * (p - 2) / 2 * at(0)
        - (p + 1) * p * (p - 2) / 2 * at(1) + (p + 1) * p * (p - 1) / 6 * at(2));
    };
  };
  return { points, density, floorBelow: km => first + stepKm * (Math.ceil((km - first) / stepKm) - 1) };
}
