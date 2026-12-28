// The satellites of satellites.json, with what the page works out from their orbits.
import { EARTH_KM, MU_KM3_S2 } from './geometry.js';

export const WEBB = '50463', ISS = '25544';
export const LOW = 0, MEDIUM = 1, HIGH = 2, FAR = 3;            // the four orbit boxes
export const WEBB_KM = 1.5e6;           // about how far Webb is when its position isn't known

// The catalogue lists the ISS under Russia, for its first module, and James Webb under ESA, which
// launched it.  These are the owners CelesTrak's catalogue gives.
export const OWNER_FIXES = { [ISS]: 'ISS', [WEBB]: 'US' };

/**
 * One entry per satellite, in the order given: its fields in satellites.json, and
 *   group                LOW, MEDIUM, HIGH or FAR
 *   periodMin, inclination, launchYear       null if not known
 *   heights              [km], or [lowest, highest] on a long oval.  For low orbits the last
 *                        height confirmed by tracking.  null if not known, and for James Webb
 *   reachKm              its farthest point, from the Earth's centre
 */
export function prepare({ satellites, forecasts }) {
  return satellites.map(s => {
    const [perDay, eccentricity, inclination] = ['MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION'].map(k => number(s.orbit?.[k]));
    const known = perDay > 0 && eccentricity !== null;
    const axisKm = known ? Math.cbrt(MU_KM3_S2 / (perDay * 2 * Math.PI / 86400) ** 2) : null;
    const group = groupOf(s, perDay, eccentricity);
    let heights = known ? spread(axisKm * (1 - eccentricity) - EARTH_KM, axisKm * (1 + eccentricity) - EARTH_KM) : null;
    if (group === LOW) {
      const confirmed = forecasts[s.id]?.height_km ?? (known ? axisKm - EARTH_KM : null);
      heights = confirmed === null ? null : [confirmed];
    }
    return {
      ...s, group, heights, inclination,
      name: displayName(s),
      owner: OWNER_FIXES[s.id] ?? s.owner,
      launchYear: number(s.launched?.slice(0, 4)),
      periodMin: known ? 1440 / perDay : null,
      reachKm: known ? axisKm * (1 + eccentricity) : WEBB_KM,
    };
  });
}

/** The zoom at which its whole orbit fits: it then reaches share Earth radii at zoom 1.  Low orbits all fit at 1. */
export const fitZoom = ({ group, reachKm }, { share = 0.84, distanceKm = reachKm } = {}) => group === LOW ? 1 : share * EARTH_KM / distanceKm;

/** What to call one in the middle of a sentence. */
export const called = ({ id, name }) => id === ISS ? 'the Space Station' : name;

/** Known to have no engine, so nothing can lift them but a visiting spacecraft. */
export const hasNoEngine = ({ name, family }) => name === 'Hubble' || family === 'Dove';

const number = value => value === null || value === undefined || value === '' || isNaN(value) ? null : Number(value);

// An orbit whose lowest and highest points are close is given by the height between them.
const spread = (low, high) => high - low > 0.1 * high ? [low, high] : [(low + high) / 2];

function groupOf({ id, has_history }, perDay, eccentricity) {
  if (id === WEBB) return FAR;
  if (perDay === null) return has_history ? LOW : FAR;
  if (perDay > 11) return LOW;
  if (perDay > 0.9 && perDay < 1.1) return HIGH;
  return perDay > 1.9 && perDay < 2.1 && eccentricity < 0.25 ? MEDIUM : FAR;
}

// Spire names some satellites with codes, which the catalogue writes like words.
function displayName({ name, family }) {
  return family === 'LEMUR' && /[a-z]\d|\d[a-z]/i.test(name) ? `Lemur ${name.slice(6).toUpperCase()}` : name;
}
