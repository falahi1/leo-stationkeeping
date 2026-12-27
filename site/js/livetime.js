// The time shown on the globe: a minute of the 24 hours that begin at startMs.
import { LAST_MIN } from './positions.js';

const MINUTE_MS = 60_000;
export const SPEEDS = [[1, '1×'], [10, '10×'], [60, '60×'], [300, '300×']];

export class LiveTime {
  minute = 0;
  speed = 60;
  renewable = true;             // whether a new 24 hours can be had when these are over
  #rate = 0;                    // 0 to 1: eases in and out of pauses
  #speedBefore = 60;

  constructor({ startMs, running, now = () => Date.now() }) {
    Object.assign(this, { startMs, running, now });
  }

  get ms() { return this.startMs + this.minute * MINUTE_MS; }
  get nowMinute() { return Math.max(0, (this.now() - this.startMs) / MINUTE_MS); }
  get over() { return this.nowMinute >= LAST_MIN; }
  get live() { return this.running && this.speed === 1 && Math.abs(this.minute - this.nowMinute) < 0.6; }
  get canGoLive() { return this.renewable || !this.over; }
  get moving() { return this.#rate > 0; }

  /**
   * Move on by some real time.  Gives 'lap' on going back to the start, 'over' when a new 24 hours
   * is needed to go on, or null.  held pauses it for as long as it is given, except at real speed.
   */
  advance(realMs, { held = false } = {}) {
    const wanted = this.running && (!held || this.speed === 1) ? 1 : 0;
    this.#rate += (wanted - this.#rate) * (1 - Math.exp(-Math.min(realMs, 50) / 160));
    if (this.#rate < 0.002) this.#rate = 0;
    if (wanted && this.#rate > 0.998) this.#rate = 1;
    this.minute += realMs / MINUTE_MS * this.speed * this.#rate;
    if (this.minute < LAST_MIN) return null;
    if (this.over && this.renewable) {
      this.minute = LAST_MIN;
      return 'over';
    }
    this.minute = 0;
    return 'lap';
  }

  seek(minute) {
    this.minute = minute;
    if (this.speed === 1) this.speed = this.#speedBefore;
  }

  /** To the present, at real speed.  Gives 'over' if that needs a new 24 hours. */
  goLive() {
    if (this.speed !== 1) this.#speedBefore = this.speed;
    this.speed = 1;
    this.running = true;
    this.minute = Math.min(LAST_MIN, this.nowMinute);
    return this.over && this.renewable ? 'over' : null;
  }

  /** Begin the 24 hours from startMs, at the present if it was at real speed. */
  setWindow(startMs) {
    this.startMs = startMs;
    this.minute = this.speed === 1 ? Math.min(LAST_MIN, this.nowMinute) : 0;
  }
}
