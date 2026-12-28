// Where the globe is looked at from, and how it gets there.
import { clamp, dot, EARTH_KM, eastNorth, RAD, unit, wrap } from './geometry.js';

const HOME = { lat: 16, lon: -32 };             // seen from here when nothing is picked; lon is from the Sun
const COAST_S = 0.55;                           // how fast a flick of the globe dies away

export class Camera {
  lat = HOME.lat;
  lon = 0;
  zoom = 1;
  zoomTo = 1;
  home = { ...HOME };
  spin = null;                  // {lat, lon} in degrees a second, after a flick
  x = 0; y = 0; radius = 1;     // the middle of the Earth and its radius at zoom 1, in pixels
  #flight = null;
  #speed = { lat: 0, lon: 0 };

  get scale() { return this.radius * this.zoom / EARTH_KM; }    // pixels a km
  get flying() { return this.#flight !== null; }
  get moving() {
    return this.flying || this.spin !== null || this.zoom !== this.zoomTo || Math.abs(this.#speed.lat) + Math.abs(this.#speed.lon) > 0.02;
  }

  aim() {
    this.up = unit(this.lat, this.lon);
    [this.east, this.north] = eastNorth(this.lat, this.lon);
  }

  /** On screen: seen is false behind the Earth, over is true in front of it. */
  project(p) {
    const right = dot(p, this.east), up = dot(p, this.north), k = this.scale;
    const beside = right * right + up * up > EARTH_KM * EARTH_KM;
    return { x: this.x + right * k, y: this.y - up * k, seen: beside || dot(p, this.up) > 0, over: !beside };
  }

  goHome() { this.home = { ...HOME }; }

  stop() { this.spin = this.#flight = null; }

  jump([lat, lon]) {
    Object.assign(this, { lat, lon, zoom: this.zoomTo });
    this.#flight = null;
    this.#speed = { lat: 0, lon: 0 };
  }

  /** Set off for a goal, [lat, lon], which step() is then given afresh each time: it may move. */
  glide([lat, lon], { opening = false } = {}) {
    const angle = Math.acos(clamp(dot(unit(this.lat, this.lon), unit(lat, lon)), -1, 1)) / RAD;
    const change = Math.abs(Math.log(this.zoomTo / this.zoom));
    this.spin = null;
    this.#flight = {
      lat: this.lat, lon: this.lon, zoom: this.zoom, opening, start: performance.now(),
      ms: opening ? 3000 : Math.min(3400, 950 + angle * 8 + change * 480),
      dip: opening || change > 0.5 ? 0 : Math.min(0.2, angle / 700),    // draws back a little on a long way
    };
  }

  open([, lon]) {
    Object.assign(this, { lat: 6, lon: lon - 80, zoom: 0.66 });
    this.glide([0, lon], { opening: true });
  }

  /**
   * Move on by dt seconds.  goal() gives [lat, lon, latitude of the satellite].  mode is
   * 'fixed' on the goal, 'home', 'follow' (softly) or 'loose' (turned by hand).
   */
  step(dt, mode, goal, hurry = false) {
    if (this.#flight) return this.#fly(dt, goal());
    this.zoom += (this.zoomTo - this.zoom) * (1 - Math.exp(-dt / 0.13));
    if (Math.abs(this.zoomTo / this.zoom - 1) < 0.001) this.zoom = this.zoomTo;
    if (mode === 'follow') return this.#follow(dt, goal(), hurry);
    this.#speed = { lat: 0, lon: 0 };
    if (mode === 'home') this.#coast(dt, this.home);
    if (mode === 'loose') this.#coast(dt, this);
    else [this.lat, this.lon] = goal();
  }

  #coast(dt, moved) {
    if (!this.spin) return;
    moved.lon = wrap(moved.lon + this.spin.lon * dt);
    moved.lat = clamp(moved.lat + this.spin.lat * dt, -85, 85);
    const slower = Math.exp(-dt / COAST_S);
    this.spin = { lat: this.spin.lat * slower, lon: this.spin.lon * slower };
    if (Math.hypot(this.spin.lat, this.spin.lon) < 0.4) this.spin = null;
  }

  // Speeds up and slows down gently.  Near the poles longitude changes fast and means little.
  #follow(dt, [lat, lon, overLat], hurry) {
    const most = hurry ? 500 : 38, ease = 1 - Math.exp(-dt / 0.32), nearPole = clamp(Math.cos(overLat * RAD) * 1.7, 0, 1);
    this.#speed.lon += (clamp(wrap(lon - this.lon) * 1.4 * nearPole, -most, most) - this.#speed.lon) * ease;
    this.#speed.lat += (clamp((lat - this.lat) * 1.4, -most, most) - this.#speed.lat) * ease;
    this.lon = wrap(this.lon + this.#speed.lon * dt);
    this.lat += this.#speed.lat * dt;
  }

  // Along the shortest way round the globe from where the flight began to where the goal is now.
  #fly(dt, [lat, lon]) {
    const f = this.#flight, k = Math.min(1, (performance.now() - f.start) / f.ms), before = { lat: this.lat, lon: this.lon };
    const ease = f.opening ? 1 - (1 - k) ** 4 : k < 0.5 ? 8 * k ** 4 : 1 - (2 - 2 * k) ** 4 / 2;
    const from = unit(f.lat, f.lon), to = unit(lat, lon), angle = Math.acos(clamp(dot(from, to), -1, 1));
    if (angle < 0.002 || angle > 3.1) {
      this.lat = f.lat + (lat - f.lat) * ease;
      this.lon = wrap(f.lon + wrap(lon - f.lon) * ease);
    } else {
      const a = Math.sin((1 - ease) * angle) / Math.sin(angle), b = Math.sin(ease * angle) / Math.sin(angle);
      const v = from.map((c, i) => c * a + to[i] * b);
      this.lat = Math.asin(clamp(v[2], -1, 1)) / RAD;
      this.lon = Math.atan2(v[1], v[0]) / RAD;
    }
    this.zoom = f.zoom * (this.zoomTo / f.zoom) ** ease * (1 - f.dip * Math.sin(Math.PI * k));
    if (dt > 0) {                                       // so that following takes over at the same speed
      this.#speed.lon = clamp(wrap(this.lon - before.lon) / dt, -38, 38);
      this.#speed.lat = clamp((this.lat - before.lat) / dt, -38, 38);
    }
    if (k >= 1) {
      this.#flight = null;
      this.zoom = this.zoomTo;
    }
  }
}
