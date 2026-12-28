// Searching the satellites, and the four suggestions.

// The well-known ones, in the order they are listed.
const FAMOUS = ['ISS', 'Tiangong', 'Hubble', 'Fermi', 'Terra', 'Aqua', 'Aura', 'Landsat 8', 'Landsat 9', 'Sentinel-2A',
  'Sentinel-2B', 'Sentinel-2C', 'Sentinel-1A', 'Sentinel-3A', 'Sentinel-6A', 'Envisat', 'ICESat-2', 'CryoSat-2', 'SWOT',
  'NOAA-20', 'NOAA-21', 'MetOp-B', 'James Webb', 'Chandra', 'XMM-Newton', 'SDO', 'Astra 2E', 'Himawari-9', 'TDRS-13',
  'Meteosat-12', 'GOES-19'];

const HEADINGS = new Map([
  ['Well known', 'Well known'], ['Higher', 'Well known, much higher up'], ['ÑuSat', 'ÑuSat: small Earth cameras'],
  ['Dove', 'Dove: shoebox Earth cameras'], ['LEMUR', 'LEMUR: weather and ships'], ['GPS', 'GPS: finding your way'],
  ['GEO', 'High orbits: television, calls and weather']]);
const NOT_SHOWN = 'Not on the globe right now';

const OTHER_NAMES = {
  ISS: 'international space station', Tiangong: 'css chinese space station', Hubble: 'hst space telescope',
  'James Webb': 'jwst space telescope', 'GOES-19': 'weather noaa', 'Astra 2E': 'sky tv', 'Meteosat-12': 'weather', 'Himawari-9': 'weather',
};

/** The satellites in the order of the list: by family, then the famous ones as above and the rest by name. */
export function inOrder(satellites) {
  const families = [...HEADINGS.keys()], place = s => families.indexOf(s.family);
  return satellites.toSorted((a, b) => place(a) - place(b) || FAMOUS.indexOf(a.name) - FAMOUS.indexOf(b.name)
    || a.name.localeCompare(b.name, 'en', { numeric: true }));
}

/** What to list, as [{heading, satellites}].  shown holds the ids on the globe; without text, only those. */
export function search(ordered, text, shown) {
  const wanted = plain(text.trim());
  const found = ordered.filter(s => wanted
    ? plain([s.name, s.family, s.series ?? '', OTHER_NAMES[s.name] ?? '', s.kind].join(' ')).includes(wanted)
    : shown.has(s.id));
  const groups = new Map;
  for (const s of [...found.filter(s => shown.has(s.id)), ...found.filter(s => !shown.has(s.id))]) {
    const heading = shown.has(s.id) ? HEADINGS.get(s.family) : NOT_SHOWN;
    groups.set(heading, [...groups.get(heading) ?? [], s]);
  }
  return [...groups].map(([heading, satellites]) => ({ heading, satellites }));
}

// Lower case without accents, so that "nusat" finds ÑuSat and the other way round.
const plain = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// --- four famous ones under the search box ---

const SUGGESTED = ['ISS', 'Hubble', 'James Webb', 'GPS 11', 'Tiangong', 'GOES-19', 'NUSAT-26', 'Chandra', 'Astra 2E', 'Landsat 9'];
const FIRST_BACK = ['ISS', 'Hubble', 'James Webb'];             // these return to the front of the queue

export function startSuggestions(names) {
  const known = SUGGESTED.filter(name => names.includes(name));
  return { known, shown: known.slice(0, 4), waiting: known.slice(4) };
}

/** The one just picked gives its place to the next in line.  Those picked before rejoin the queue. */
export function swapSuggestion({ known, shown, waiting }, picked) {
  waiting = waiting.filter(name => name !== picked);
  for (const name of known) {
    if (name === picked || shown.includes(name) || waiting.includes(name)) continue;
    if (FIRST_BACK.includes(name)) waiting.unshift(name); else waiting.push(name);
  }
  if (shown.includes(picked)) {
    const [next, ...rest] = waiting;
    shown = shown.flatMap(name => name !== picked ? [name] : next ? [next] : []);
    waiting = rest;
  }
  return { known, shown, waiting };
}
