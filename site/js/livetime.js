// The time shown on the globe: a minute of the 24 hours that begin at startMs.
import { LAST_MIN } from './positions.js';

const MINUTE_MS = 60_000;
export const SPEEDS = [[1, '1×'], [10, '10×'], [60, '60×'], [300, '300×']];

export class LiveTime {
  renewable = true;             // whether a new 24 hours can be had when these are over
  grabbed = false;              // whether the slider is held: the end is then only a place
  #minute = 0;
  #running = false;
  #speed = 60;
  #live = false;                // kept to the clock, so frames that are missed don't matter
  #rate = 0;                    // 0 to 1: eases in and out of pauses
  #speedBefore = 60;

  constructor({ startMs, running, now = () => Date.now() }) {
    Object.assign(this, { startMs, now, running });
  }

  get minute() { return this.#live ? Math.min(LAST_MIN, this.nowMinute) : this.#minute; }
  set minute(minute) { this.#minute = minute; this.#live = false; }
  get running() { return this.#running; }
  set running(running) { if (!running) this.#leaveLive(); this.#running = running; }
  get speed() { return this.#speed; }
  set speed(speed) { if (speed !== 1) this.#leaveLive(); this.#speed = speed; }

  get ms() { return this.startMs + this.minute * MINUTE_MS; }
  get nowMinute() { return Math.max(0, (this.now() - this.startMs) / MINUTE_MS); }
  get over() { return this.nowMinute >= LAST_MIN; }
  get live() { return this.#live; }
  get canGoLive() { return this.renewable || !this.over; }
  get moving() { return this.#live || this.#rate > 0; }

  #leaveLive() { this.minute = this.minute; }           // stays where it was

  /**
   * Move on by some real time.  Gives 'lap' on going back to the start, 'over' when a new 24 hours
   * is needed to go on, or null.  held pauses it for as long as it is given, except at real speed.
   */
  advance(realMs, { held = false } = {}) {
    const wanted = this.running && (!held || this.speed === 1) ? 1 : 0;
    this.#rate += (wanted - this.#rate) * (1 - Math.exp(-Math.min(realMs, 50) / 160));
    if (this.#rate < 0.002) this.#rate = 0;
    if (wanted && this.#rate > 0.998) this.#rate = 1;
    if (!this.#live) this.minute += realMs / MINUTE_MS * this.speed * this.#rate;
    if (this.minute < LAST_MIN) return null;
    if (!this.#live && (!this.running || this.grabbed)) {        // put there by hand, it stays
      this.minute = LAST_MIN;
      return null;
    }
    if (this.over && this.renewable) {
      if (!this.#live) this.minute = LAST_MIN;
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
    this.#live = true;
    return this.over && this.renewable ? 'over' : null;
  }

  /** Begin the 24 hours from startMs, at the present if it was at real speed. */
  setWindow(startMs) {
    this.startMs = startMs;
    if (this.#live) return;
    this.minute = this.speed === 1 ? Math.min(LAST_MIN, this.nowMinute) : 0;
  }
}
