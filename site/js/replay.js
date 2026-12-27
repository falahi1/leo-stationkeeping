// Playing back a height history.  The satellite goes round a ring in the plane of its orbit, whose
// radius is the tracked height, stretched.  Only sums: history.js has the controls, ring.js draws.
import { clamp, cross, dot, EARTH_KM, eastNorth, latLon, RAD, scale, size, turnZ, TURN_DEG_MIN, unit } from './geometry.js';
import { cut, heightAt } from './heights.js';

export const SPEEDS = [[1, '1 day/s'], [5, '5 days/s'], [20, '20 days/s'], [60, '60 days/s']];
const RING = 1.09, RING_BAND = 0.19;            // the ring lies between 1.09 and 1.28 Earth radii
const LAPS = 1.5;                               // whatever the dates
const SECONDS = 18;                             // how long a replay should last
export const MIN_DAYS = 7;

/** The plane of an orbit, seen from its sunny side: where its axis meets the sky (lat, lon), which way
 *  round the satellite goes, and its angle at `now`.  later is where it is laterMin minutes after. */
export function orbitPlane(now, later, sun, laterMin = 10) {
  const axis = cross(now, turnZ(later, TURN_DEG_MIN * laterMin));
  const direction = dot(axis, sun) < 0 ? -1 : 1;
  const [lat, lon] = latLon(scale(axis, direction / size(axis)));
  const [east, north] = eastNorth(lat, lon);
  return { lat, lon, direction, startAngle: Math.atan2(dot(now, north), dot(now, east)) };
}

/** Where to look from to see the ring from the side: 50 degrees from its axis, towards the Sun or, if
 *  the Sun is nearly over it, the north. */
export function besideOrbit({ lat, lon }, sunDir) {
  const axis = unit(lat, lon), across = v => v.map((c, i) => c - dot(v, axis) * axis[i]);
  let side = across(sunDir);
  if (size(side) < 0.25) side = across([0, 0, 1]);
  const [freeLat, freeLon] = latLon(axis.map((c, i) => c * Math.cos(50 * RAD) + side[i] / size(side) * Math.sin(50 * RAD)));
  return { lat: freeLat, lon: freeLon };
}

export class Replay {
  running = true;
  free = false;                 // free view: the globe can be turned
  entered = false;              // the camera has got there
  #speedChosen = false;

  constructor(history, plane) {
    Object.assign(this, { history, plane });
    this.first = history.t[0];
    this.last = history.t.at(-1);
    this.setRange(-Infinity, Infinity);
  }

  /** The dates to play, kept inside the tracking and a week or more apart. */
  setRange(from, to, { keepDay = false } = {}) {
    this.to = clamp(to, this.first + MIN_DAYS, this.last);
    this.from = clamp(from, this.first, this.to - MIN_DAYS);
    this.day = keepDay ? clamp(this.day, this.from, this.to) : this.from;
    this.piece = cut(this.history, this.from, this.to);
    const low = Math.min(...this.piece.h), high = Math.max(...this.piece.h);
    const extra = Math.max(0, 1 - (high - low)) / 2;            // at least 1 km from bottom to top
    this.low = low - extra;
    this.high = high + extra;
    if (!this.#speedChosen) {
      const wanted = (this.to - this.from) / SECONDS, off = speed => Math.abs(Math.log(speed / wanted));
      this.speed = SPEEDS.map(([speed]) => speed).reduce((best, speed) => off(speed) < off(best) ? speed : best);
    }
    if (!keepDay) this.running = true;
  }

  chooseSpeed(speed) {
    this.speed = speed;
    this.#speedChosen = true;
  }

  get height() { return heightAt(this.piece, this.day); }
  get liftsSoFar() { return this.piece.lifts.filter(day => day <= this.day).length; }
  get progress() { return (this.day - this.from) / (this.to - this.from); }
  get stretch() { return RING_BAND * EARTH_KM / (this.high - this.low); }

  /** Radius in Earth radii, and angle round the ring. */
  radius(height) { return RING + RING_BAND * (height - this.low) / (this.high - this.low); }
  angle(day) {
    return this.plane.startAngle + this.plane.direction * LAPS * 2 * Math.PI * (day - this.from) / (this.to - this.from);
  }

  advance(seconds) {
    this.day = Math.min(this.to, this.day + seconds * this.speed);
    if (this.day >= this.to) this.running = false;
  }

  /** progress from 0 to 1. */
  seek(progress) {
    this.day = progress >= 1 ? this.to : this.from + progress * (this.to - this.from);
    this.running = false;
  }

  toggle() {
    const again = this.day >= this.to;
    if (again) this.day = this.from;
    this.running = again || !this.running;
  }
}
