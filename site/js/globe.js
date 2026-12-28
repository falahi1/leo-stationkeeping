// The globe: what it shows, how it is turned and zoomed, and the loop that keeps it moving.
// earth.js draws the Earth, sky.js the satellites, ring.js a history being played.
import { Camera } from './camera.js';
import { whereabouts } from './describe.js';
import { $, isWide, setText, still } from './dom.js';
import { createEarth, NoEarth } from './earth.js';
import { clamp, latLon, RAD, size, sunOverhead, TURN_DEG_MIN, unit, wrap } from './geometry.js';
import { watchGestures } from './gestures.js';
import { placeEarth } from './layout.js';
import { farLap, lap } from './orbits.js';
import { besideOrbit } from './replay.js';
import { drawRing } from './ring.js';
import { FAR, fitZoom, HIGH, LOW, MEDIUM, WEBB } from './satellites.js';
import { drawSky } from './sky.js';

const MOON_LAP_DAYS = 27.32;
const CLOSEST = 5;
const REPLAY_MIN_PER_S = 12;            // how fast the Earth turns under a replay

/**
 * satellites as prepare() gives them, positions and time as in positions.js and livetime.js, far is
 * far.json or null.  Callbacks: onDot(id) a dot was clicked; onTick() a few times a second while things
 * move; onReplay() on every frame of a replay; onView() the replay's view has changed; onOver() a new 24
 * hours is needed; onFail(message) there is no globe.
 */
export function createGlobe({ satellites, positions, time, far, onDot, onTick, onReplay, onView, onOver, onFail }) {
  const canvas = $('sky'), ctx = canvas.getContext('2d'), camera = new Camera();
  const byId = new Map(satellites.map(s => [s.id, s]));
  const strengths = new Float32Array(satellites.length);        // how far each has faded in, 0 to 1
  let earth = null, failed = false, onScreen = true, dirty = true;
  let shown = new Set(), orbits = new Set([LOW]);
  let picked = null, waiting = false, following = true, hovered = null, hits = [];
  let replay = null, turnedMin = 0, zoomBefore = 1;
  const mix = { layout: 0, sky: 1, ring: 0 };                   // from the live globe to a replay
  let hurryUntil = 0, width = 600, height = 600, pixelRatio = 1, liveSpot, replaySpot, replayZoom = 0.7, orbitShare = 0.84;

  const placeOf = id => positions.at(id, time.minute);
  const sun = () => sunOverhead(time.ms + turnedMin * 60_000);
  const distanceOf = id => { const p = placeOf(id); return p ? size(p) : null; };
  const fit = s => fitZoom(s, { share: orbitShare, distanceKm: s.id === WEBB ? distanceOf(WEBB) ?? s.reachKm : s.reachKm });

  // The zoom for each orbit box, from one satellite in it.
  const fitsNow = () => [[LOW], [MEDIUM, 'GPS 11'], [HIGH, 'GOES-19'], [FAR, 'Chandra']].map(([group, name]) => {
    const inGroup = satellites.filter(s => s.group === group), s = inGroup.find(s => s.name === name) ?? inGroup[0];
    return s ? fit(s) * (group === FAR ? 0.98 : 1) : 1;
  });

  // --- paths, worked out when first needed for each 24 hours ---
  let laps = { startMs: null };
  function lapsNow() {
    if (laps.startMs !== time.startMs) laps = { startMs: time.startMs, moon: farLap(far?.moon, time.startMs, MOON_LAP_DAYS), of: new Map() };
    return laps;
  }
  function lapOf(s) {
    const { of } = lapsNow();
    if (!of.has(s.id)) of.set(s.id, s.orbit ? lap(s.orbit, time.startMs) : []);
    return of.get(s.id);
  }

  // --- where to look ---
  function goal() {
    if (replay) {
      const { lat, lon } = replay.free ? replay.freeFrom : replay.plane;
      return [lat, wrap(lon - TURN_DEG_MIN * turnedMin), lat];
    }
    if (!picked) return [camera.home.lat, wrap(sun()[1] + camera.home.lon), 0];
    const p = placeOf(picked.id);
    if (!p) return [camera.lat, camera.lon, 0];
    const [lat, lon] = latLon(p);
    if (picked.group !== LOW) return [21, lon - 62, 0];         // from beside its path, a little above
    const { zoom } = camera, closer = Math.max(0, zoom - 1), farOut = clamp((0.8 - zoom) / 0.45, 0, 1), most = Math.min(82, 36 + 30 * closer);
    const tilt = clamp(lat * Math.min(1, 0.45 + 0.35 * closer), -most, most);
    return [tilt * (1 - farOut) + 21 * farOut, lon - 20 / Math.max(0.8, zoom), lat * (1 - farOut)];
  }
  function mode() {
    if (replay) return replay.free ? 'loose' : 'fixed';
    if (!picked) return 'home';
    return following ? 'follow' : 'loose';
  }
  function glide() {
    if (still || !earth) camera.jump(goal());
    else camera.glide(goal());
    dirty = true;
  }

  // --- zoom ---
  function farthest() {
    if (replay) return Math.min(0.8, replayZoom);
    const smaller = orbitShare / 0.84;                          // where a whole orbit has less room
    return Math.min(orbits.has(MEDIUM) || orbits.has(HIGH) ? 0.1 * smaller : 0.6, orbits.has(FAR) ? 0.0029 * smaller : 1,
      picked && picked.group !== LOW ? Math.min(0.1, fit(picked) * 0.7) : 1);
  }
  function showLimits() {
    $('zoom-in').disabled = camera.zoomTo >= CLOSEST - 0.01;
    $('zoom-out').disabled = camera.zoomTo <= farthest() * 1.02;
  }
  function zoomBy(factor, { atOnce = still } = {}) {
    if (replay && !replay.free) return;
    camera.zoomTo = clamp((atOnce ? camera.zoom : camera.zoomTo) * factor, farthest(), CLOSEST);
    if (atOnce) camera.zoom = camera.zoomTo;
    showLimits();
    dirty = true;
  }
  $('zoom-in').onclick = () => zoomBy(camera.zoomTo < 0.45 ? 2 : 1.5);
  $('zoom-out').onclick = () => zoomBy(camera.zoomTo < 0.65 ? 1 / 2 : 1 / 1.5);

  // --- the place and size of the Earth on the page ---
  function layOut() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    pixelRatio = Math.min(2, devicePixelRatio || 1);
    for (const c of [canvas, $('earth')]) Object.assign(c, { width: Math.round(width * pixelRatio), height: Math.round(height * pixelRatio) });
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const panelEnd = isWide() ? document.querySelector('.panel').getBoundingClientRect().right : null;
    const before = orbitShare;
    ({ radius: camera.radius, liveSpot, replaySpot, replayZoom, orbitShare } = placeEarth({ width, height, panelEnd }));
    for (const zoom of ['zoom', 'zoomTo']) if (!replay && camera[zoom] < 0.5) camera[zoom] *= orbitShare / before;
    if (replay && !replay.free) {
      camera.zoomTo = replayZoom;
      if (!camera.flying) camera.zoom = replayZoom;
    }
    settle();
  }
  function settle() {
    const m = mix.layout, ease = m < 0.5 ? 4 * m ** 3 : 1 - (2 - 2 * m) ** 3 / 2;
    [camera.x, camera.y] = liveSpot.map((v, i) => v + (replaySpot[i] - v) * ease);
    dirty = true;
  }

  // --- turning, zooming and clicking by hand ---
  function turn(dx, dy) {
    if (replay && !replay.entered) return 0;
    if (replay && !replay.free) setView(true, { byHand: true });
    following = false;
    camera.stop();
    $('hint').classList.add('off');
    const perPixel = 1 / (camera.radius * camera.zoom) / RAD;
    camera.lon = wrap(camera.lon - dx * perPixel);
    camera.lat = clamp(camera.lat + dy * perPixel, -85, 85);
    if (!picked) camera.home = { lat: camera.lat, lon: wrap(camera.lon - sun()[1]) };
    dirty = true;
    onTick();
    return perPixel;
  }
  function dotNear(x, y, reach) {
    let nearest = null;
    for (const hit of hits) {
      const away = Math.hypot(hit.x - x, hit.y - y);
      if (away < reach) [nearest, reach] = [hit.id, away];
    }
    return nearest;
  }
  function hover(...place) {
    const id = place.length ? dotNear(...place) : null;
    canvas.classList.toggle('over-dot', id !== null);
    if (hovered !== id) dirty = true;
    hovered = id;
  }
  watchGestures(canvas, {
    turn, hover,
    press() { camera.spin = null; },
    flick(speed) { if (!still && (!replay || replay.free)) camera.spin = speed; },
    pinch(factor) { zoomBy(factor, { atOnce: true }); },
    step(factor) { zoomBy(factor); },
    click(...place) {
      const id = dotNear(...place);
      if (id === null) return;
      $('hint').classList.add('off');
      onDot(id);
    },
  });

  // --- the two ways to watch a replay: straight down on the orbit, or from the side ---
  function setView(free, { byHand = false } = {}) {
    if (!replay) return;
    replay.free = free;
    camera.spin = null;
    if (!byHand) {
      if (free) replay.freeFrom = besideOrbit(replay.plane, unit(...sun()));
      camera.zoomTo = replayZoom;
      glide();
    }
    showLimits();
    onView({ byHand });
    dirty = true;
  }

  // --- drawing ---
  function draw() {
    camera.aim();
    ctx.clearRect(0, 0, width, height);
    earth.draw(camera, sun(), pixelRatio);
    if (replay && mix.ring > 0.01) drawRing(ctx, camera, replay, { turnedMin, opacity: mix.ring, width });
    let tip = null;
    hits = [];
    if (mix.sky >= 0.01) {
      ({ hits, tip } = drawSky(ctx, { camera, width, height, minute: time.minute, opacity: mix.sky, satellites, strengths,
        picked, hovered, positions, lapOf, moonLap: lapsNow().moon, smaller: orbitShare / 0.84 }));
    }
    showTip(tip);
  }
  function showTip(spot) {
    const box = $('tip');
    box.hidden = !spot;
    if (!spot) return;
    const s = byId.get(hovered), toLeft = spot.x > width * 0.6;
    setText(box, [s.name, whereabouts(s, distanceOf(s.id))].filter(Boolean).join(', '));
    box.style.left = toLeft ? 'auto' : `${spot.x + 12}px`;
    box.style.right = toLeft ? `${width - spot.x + 12}px` : 'auto';
    box.style.top = `${Math.max(0, spot.y - 36)}px`;
  }

  // --- the loop ---
  const towards = (value, target, seconds, dt) => {
    const left = target - value;
    return still || Math.abs(left) < 0.002 ? target : value + Math.sign(left) * Math.min(Math.abs(left), dt / seconds);
  };
  function fade(dt) {
    const before = [mix.layout, mix.sky, mix.ring, turnedMin].join();
    mix.layout = towards(mix.layout, replay ? 1 : 0, 1.15, dt);
    mix.sky = towards(mix.sky, replay ? 0 : 1, 0.35, dt);
    if (replay && !camera.flying) replay.entered = true;
    mix.ring = towards(mix.ring, replay?.entered ? 1 : 0, 0.35, dt);
    if (!replay && turnedMin) turnedMin = still || turnedMin < 0.3 ? 0 : turnedMin * Math.exp(-dt / 0.35);
    if (before !== [mix.layout, mix.sky, mix.ring, turnedMin].join()) settle();

    satellites.forEach((s, i) => {
      const target = shown.has(s.id) && positions.state(s.id) === 'known' ? 1 : 0, left = target - strengths[i];
      if (!left) return;
      strengths[i] = still || Math.abs(left) < 0.02 ? target : strengths[i] + left * (1 - Math.exp(-dt / 0.16));
      dirty = true;
    });
  }
  function playOn(dt) {
    if (mix.ring > 0.99 && replay.running) {
      replay.advance(dt);
      const turned = still ? 0 : REPLAY_MIN_PER_S * dt;
      turnedMin += turned;
      if (replay.free && !camera.flying) camera.lon = wrap(camera.lon - TURN_DEG_MIN * turned);
      dirty = true;
    }
    if (dirty) onReplay();
  }
  let last = performance.now(), ticked = 0;
  function frame(now) {
    if (failed) return;
    const real = Math.max(0, now - last), dt = Math.min(0.05, real / 1000);
    last = now;
    requestAnimationFrame(frame);
    if (!earth || !onScreen || document.hidden) return;
    fade(dt);
    if (replay) playOn(dt);
    else {
      const event = time.advance(real, { held: hovered !== null });
      if (event === 'over') onOver();
      if (event === 'lap' && following) glide();
    }
    const hurry = hurryUntil > now;
    if (!dirty && !hurry && !camera.moving && (replay || !time.moving)) return;
    dirty = false;
    camera.step(dt, mode(), goal, hurry);
    draw();
    if (!replay && now - ticked > 300) {
      onTick();
      ticked = now;
    }
  }

  function start() {
    addEventListener('resize', layOut);
    document.fonts.ready.then(layOut);
    new IntersectionObserver(entries => { onScreen = entries.at(-1).isIntersecting; }).observe(canvas);
    layOut();
    if (still) camera.jump(goal());
    else camera.open(goal());
    if (picked) glide();
    $('earth').classList.add('ready');
    showLimits();
    last = performance.now();
    requestAnimationFrame(frame);
  }
  createEarth($('earth')).then(made => { earth = made; start(); }).catch(error => {
    failed = true;
    $('stage').classList.add('off');
    $('no-globe').hidden = false;
    const expected = error instanceof NoEarth;
    onFail(expected ? error.message : "The globe couldn't be shown. Search, filters and details still work.");
    if (!expected) throw error;                 // for the console
  });

  return {
    get failed() { return failed; },
    get following() { return following; },
    refresh() { dirty = true; },

    /** Fly to a satellite and stay with it, or with null go back to them all. */
    follow(id) {
      const before = picked ? fit(picked) : 1;
      picked = byId.get(id) ?? null;
      following = true;
      hover();
      waiting = picked !== null && positions.state(id) === 'waiting';
      if (!picked) {
        camera.goHome();
        camera.zoomTo = orbits.size ? fitsNow()[Math.min(...orbits)] : 1;
      } else if (positions.state(id) !== 'unknown') {
        const zoom = fit(picked);
        if (zoom < 1 || before < 1 || camera.zoomTo < 0.8) camera.zoomTo = zoom;
      }
      showLimits();
      glide();
    },
    followAgain() {
      following = true;
      glide();
    },

    /** The ids to show, and the orbits that are ticked. */
    show(ids, ticked) {
      [shown, orbits] = [ids, ticked];
      showLimits();
      dirty = true;
    },
    get fits() { return fitsNow(); },
    get zoomTo() { return camera.zoomTo; },
    zoomAndFollow(zoom) {
      if (Math.abs(camera.zoomTo / zoom - 1) < 0.02 && following) return;
      camera.zoomTo = zoom;
      following = true;
      showLimits();
      glide();
    },

    /** New positions have come. */
    placesChanged() {
      if (waiting && positions.state(picked?.id) !== 'waiting') {
        waiting = false;
        if (positions.state(picked.id) === 'known') camera.zoomTo = picked.group === LOW ? camera.zoomTo : fit(picked);
        glide();
      }
      showLimits();
      dirty = true;
    },
    /** The time has been moved by hand: catch up quickly. */
    hurry() {
      hurryUntil = performance.now() + 900;
      dirty = true;
    },
    glideIfFollowing() {
      if (following) glide();
    },

    startReplay(next) {
      replay = next;
      turnedMin = 0;
      zoomBefore = camera.zoomTo;
      camera.lat = clamp(camera.lat, -88, 88);
      camera.zoomTo = replayZoom;
      hover();
      glide();
    },
    /** stay: something else moves the camera next. */
    stopReplay({ stay = false } = {}) {
      replay = null;
      camera.zoomTo = zoomBefore;
      following = true;
      if (!stay) glide();
      showLimits();
      dirty = true;
    },
    setView,
    /** Where the box with the date goes: the middle of the ring. */
    get middle() { return [camera.x, camera.y]; },
  };
}
