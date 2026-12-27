// The files in data/, as src/orbitkeeper/build.py writes them.

/**
 * load() gives {built, satellites, forecasts, far, missing}.  It fails without satellites.json.
 * The others can be left out: missing then names them.
 * heights(id) gives {t, h, lifts}, or null if there is no usable file.  Each file is loaded once.
 */
export function createData(get = fetch) {
  const read = async path => {
    const reply = await get(new URL(`../data/${path}`, import.meta.url));
    if (!reply.ok) throw new Error(`${path}: ${reply.status}`);
    return reply.json();
  };
  const kept = new Map();

  return {
    async load() {
      const [listed, forecasts, far] = await Promise.all([read('satellites.json'),
        ...['forecasts.json', 'far.json'].map(path => read(path).catch(() => null))]);
      if (!listed.satellites?.length) throw new Error('satellites.json lists no satellites');
      const missing = Object.entries({ forecasts, far }).filter(([, file]) => !file).map(([name]) => name);
      return { ...listed, forecasts: forecasts ?? {}, far, missing };
    },

    heights(id) {
      if (!kept.has(id)) {
        kept.set(id, read(`heights/${id}.json`).then(file => usable(file) ? file : null, () => null).then(file => {
          if (!file) kept.delete(id);                   // so that the next pick tries again
          return file;
        }));
      }
      return kept.get(id);
    },
  };
}

function usable({ t, h, lifts }) {
  return [t, h, lifts].every(Array.isArray) && t.length > 1 && t.length === h.length
    && t.every(Number.isFinite) && h.every(Number.isFinite);
}

export const data = createData((...asked) => fetch(...asked));
