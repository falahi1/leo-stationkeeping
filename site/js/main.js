// Puts the page together.  Every section below the globe listens for the `pick` event on document: its
// detail is the id of the picked satellite, or null when none is.
import { ageText, orbitsDay } from './about.js';
import { data } from './data.js';
import { viewText } from './describe.js';
import { createDetails } from './details.js';
import { $, setText, still } from './dom.js';
import { longDate, msToDay } from './format.js';
import { latLon, size } from './geometry.js';
import { createGlobe } from './globe.js';
import { createHistory } from './history.js';
import { createLife } from './life.js';
import { LiveTime } from './livetime.js';
import { createPicker } from './picker.js';
import { createPositions } from './positions.js';
import { prepare } from './satellites.js';
import { createSimulator } from './simview.js';
import { createTimebar, liveSource } from './timebar.js';

function trouble(text) {
  const box = $('trouble');
  box.textContent = [box.textContent, text].filter(Boolean).join(' ');
  box.hidden = false;
}

const nothing = () => {};

/** The Earth alone, with a message, when there is no satellite data. */
function showWithoutSatellites() {
  trouble("The satellite data couldn't be loaded. Please try again in a few minutes.");
  $('bar').hidden = true;
  const time = new LiveTime({ startMs: Date.now(), running: !still });
  createGlobe({ satellites: [], positions: { at: () => null, state: () => 'unknown' }, time, far: null,
    onDot: nothing, onTick: nothing, onReplay: nothing, onView: nothing, onOver: () => time.setWindow(Date.now()), onFail: showNoGlobe });
}

/** The date of the orbits, in "About this globe" and in "About this project", and a warning if it is old. */
function showOrbitsDate(satellites) {
  const day = orbitsDay(satellites), old = ageText(day, msToDay(Date.now()));
  if (day === null) return;
  for (const id of ['orbits-updated', 'about-updated']) {
    $(id).textContent = `Orbits updated ${longDate(day)}.`;
    $(id).hidden = false;
  }
  if (old) trouble(old);
}

const showNoGlobe = message => { $('no-globe').textContent = message; };

function show(found) {
  const satellites = prepare(found), byId = new Map(satellites.map(s => [s.id, s]));
  const opened = Date.now(), time = new LiveTime({ startMs: opened, running: !still });
  let picked = null;

  const positions = createPositions({ satellites: found.satellites, far: found.far,
    onChange(started) {
      if (started && positions.startMs !== time.startMs) time.setWindow(positions.startMs);
      placesChanged();
    },
    onFail() {
      time.renewable = false;
      trouble(positions.startMs === null
        ? "The satellites' positions couldn't be worked out, so they aren't on the globe. Search and details still work."
        : "New positions couldn't be worked out. Reload the page to see where the satellites are now.");
      placesChanged();
    } });
  // undefined while it is being worked out, null if it isn't known.
  const placeOf = id => {
    const p = positions.at(id, time.minute);
    return p ? { km: size(p), lon: latLon(p)[1] } : positions.state(id) === 'waiting' ? undefined : null;
  };

  const timebar = createTimebar();
  const live = liveSource(time, {
    onSeek: () => globe.hurry(),
    onLive(event) {
      if (event === 'over') positions.ask(Date.now());
      globe.glideIfFollowing();
    } });
  const showBack = () => {
    $('back').hidden = !picked || globe.following;
    if (picked) setText($('back'), `Follow ${picked.name} again`);
  };
  const globe = createGlobe({ satellites, positions, time, far: found.far,
    onDot: pick,
    onTick() { timebar.tick(); showBack(); },
    onReplay() { history.onFrame(); },
    onView(options) { history.onView(options); },
    onOver() { positions.ask(Date.now()); },
    onFail(message) { showNoGlobe(message); history.refresh(); } });
  const details = createDetails({ built: found.built, forecasts: found.forecasts, heights: data.heights, placeOf,
    onHistory: (sat, playable) => history.offer(sat, playable) });
  const history = createHistory({ globe, details, timebar, live, positions, time });
  const picker = createPicker({ satellites, globe, distanceOf: id => placeOf(id)?.km ?? null,
    hasPlace: id => positions.failed || positions.state(id) !== 'unknown',
    beforeOrbits: () => history.stop({ stay: true }) });

  function placesChanged() {
    globe.placesChanged();
    picker.refresh();
    details.refresh();
    history.refresh();
    describeView();
  }
  const describeView = () => setText($('info-view'), viewText(picked, positions.state('moon') === 'known'));

  /** The one way to pick a satellite, or with null to go back to them all. */
  function pick(id) {
    const next = byId.get(id) ?? null;
    if (!next && !picked) return;
    history.stop({ stay: true });
    history.offer(next, null);
    picked = next;
    picker.setPicked(picked);
    globe.follow(picked?.id ?? null);
    details.show(picked);
    describeView();
    showBack();
    timebar.refresh();
    if (!picked) scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    document.dispatchEvent(new CustomEvent('pick', { detail: picked?.id ?? null }));
  }
  picker.onPick(pick);

  function close() {
    pick(null);
    picker.focusSuggestions();
  }
  $('close').onclick = close;
  $('back').onclick = () => { globe.followAgain(); showBack(); };
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.target === $('search')) return;
    if (history.stop() || timebar.closeInfo() || !picked) return;
    if ($('card').contains(document.activeElement)) close(); else pick(null);
  });

  if (found.missing.includes('far')) trouble("The positions of James Webb and the Moon couldn't be loaded, so they aren't on the globe.");
  createLife({ found, byId, data });
  createSimulator({ found, satellites, byId, data });
  data.sun();                   // for the sections below, so that they are ready at the first pick
  data.check();
  showOrbitsDate(satellites);
  $('satellite-count').textContent = satellites.length;
  describeView();
  timebar.use(live);
  positions.ask(opened);
}

data.load().finally(() => $('slow').remove()).then(show, showWithoutSatellites);
