// Vectors and angles.  Angles are in degrees outside these functions.  Axes are Earth-fixed:
// x towards 0° N 0° E, z towards the north pole.
export const EARTH_KM = 6378.137;
export const MU_KM3_S2 = 398600.4418;
export const TURN_DEG_MIN = 0.25068448;         // how fast the Earth turns against the stars
export const RAD = Math.PI / 180;

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const wrap = lon => ((lon + 180) % 360 + 360) % 360 - 180;        // to -180 up to 180

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const scale = (a, k) => a.map(v => v * k);
export const size = a => Math.hypot(a[0], a[1], a[2]);

/** The direction of a place on the globe, of length 1. */
export function unit(lat, lon) {
  const c = Math.cos(lat * RAD);
  return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)];
}

export const latLon = p => [Math.asin(clamp(p[2] / size(p), -1, 1)) / RAD, Math.atan2(p[1], p[0]) / RAD];

/** Turned about the Earth's axis, eastwards. */
export function turnZ([x, y, z], degrees) {
  const c = Math.cos(degrees * RAD), s = Math.sin(degrees * RAD);
  return [x * c - y * s, x * s + y * c, z];
}

/** East and north where a direction meets the ground. */
export function eastNorth(lat, lon) {
  const [slat, clat, slon, clon] = [Math.sin(lat * RAD), Math.cos(lat * RAD), Math.sin(lon * RAD), Math.cos(lon * RAD)];
  return [[-slon, clon, 0], [-slat * clon, -slat * slon, clat]];
}

/** [lat, lon] where the Sun is overhead: the Astronomical Almanac's short formula, good to about 0.01°. */
export function sunOverhead(ms) {
  const days = ms / 86_400_000 - 10957.5;                       // from noon on 1 January 2000
  const anomaly = (357.529 + 0.98560028 * days) * RAD;
  const along = (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = 23.439 * RAD;
  const rightAscension = Math.atan2(Math.cos(tilt) * Math.sin(along), Math.cos(along)) / RAD;
  const greenwich = 280.46061837 + 360.98564736629 * days;
  return [Math.asin(Math.sin(tilt) * Math.sin(along)) / RAD, wrap(rightAscension - greenwich)];
}
