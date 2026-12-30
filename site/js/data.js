// The files in data/, as src/orbitkeeper/build.py writes them.

/**
 * load() gives {built, satellites, forecasts, far, missing}.  It fails without satellites.json.
 * The others can be left out: missing then names them.
 * heights(id) gives {t, h, lifts}, sun() gives sun.json, air() air.json and check() check.json, or
 * null if there is no usable file.  Each file is loaded once.
 */
export function createData(get = fetch) {
  const read = async path => {
    const reply = await get(new URL(`../data/${path}`, import.meta.url));
    if (!reply.ok) throw new Error(`${path}: ${reply.status}`);
    return reply.json();
  };
  const kept = new Map();
  const once = (path, usable) => {
    if (!kept.has(path)) {
      kept.set(path, read(path).then(file => usable(file) ? file : null).catch(() => null).then(file => {
        if (!file) kept.delete(path);                   // so that it is asked for again next time
        return file;
      }));
    }
    return kept.get(path);
  };

  return {
    async load() {
      const [listed, forecasts, far] = await Promise.all([read('satellites.json'),
        ...['forecasts.json', 'far.json'].map(path => read(path).catch(() => null))]);
      if (!listed.satellites?.length) throw new Error('satellites.json lists no satellites');
      const missing = Object.entries({ forecasts, far }).filter(([, file]) => !file).map(([name]) => name);
      return { ...listed, forecasts: forecasts ?? {}, far, missing };
    },

    heights: id => once(`heights/${id}.json`, usableHeights),
    sun: () => once('sun.json', usableSun),
    air: () => once('air.json', usableAir),
    check: () => once('check.json', file => Boolean(file.along_track && file.look_ahead)),
  };
}

const isCurve = (t, values) => [t, values].every(list => Array.isArray(list) && list.length > 1 && list.every(Number.isFinite))
  && t.length === values.length;
const usableHeights = ({ t, h, lifts }) => isCurve(t, h) && Array.isArray(lifts);
const usableSun = ({ observed, forecast, density }) => isCurve(observed.t, observed.f107) && isCurve(forecast.t, forecast.mid)
  && Number.isFinite(forecast.end) && density.table.length > 0 && density.sun_scaling.length > 0;
const usableAir = ({ inclinations, heights: [, , count], observed_t, forecast_t, step, offset_step, rows }) =>
  observed_t.length > 0 && forecast_t.length > 1 && [...observed_t, ...forecast_t, step, offset_step].every(Number.isFinite)
  && rows.length === inclinations.length * (observed_t.length + forecast_t.length) * count && rows.every(Number.isInteger);

export const data = createData((...asked) => fetch(...asked));
