// "Play its history": the button on the card, the dates, the two views and the box with the height.
// replay.js has the sums, ring.js draws it on the globe.
import { $, el, isWide, playIcon, still } from './dom.js';
import { count, dayFromIso, isoDay, kmTo, longDate, shortDate, yearOf } from './format.js';
import { sunOverhead, unit } from './geometry.js';
import { LAST_MIN } from './positions.js';
import { orbitPlane, Replay, SPEEDS } from './replay.js';

const LATER_MIN = 10;           // two places this far apart give the plane of the orbit

/** live is the timebar source to go back to.  details is the card, positions and time as elsewhere. */
export function createHistory({ globe, details, timebar, live, positions, time }) {
  const button = $('play-history'), hero = $('hero'), box = $('replay-box'), [from, to] = [$('date-from'), $('date-to')];
  const liveHint = $('hint').textContent;
  let satellite = null, history = null, replay = null;

  // --- starting and stopping ---
  function start() {
    const minute = Math.min(time.minute, LAST_MIN - LATER_MIN);
    const [now, later] = [minute, minute + LATER_MIN].map(m => positions.at(satellite.id, m));
    const sun = unit(...sunOverhead(time.startMs + minute * 60_000));
    replay = new Replay(history, orbitPlane(now, later, sun, LATER_MIN));
    from.min = to.min = isoDay(Math.ceil(replay.first));
    from.max = to.max = isoDay(replay.last);
    hero.classList.add('replaying');
    globe.startReplay(replay);
    showView();
    showButton();
    setRange(replay.last - 365, Infinity);
    const top = $('sky').getBoundingClientRect().top;
    if (top < -40 || top > innerHeight * 0.5) scrollTo({ top: Math.max(0, scrollY + top - 20), behavior: still ? 'auto' : 'smooth' });
  }

  /** stay: something else moves the globe next. */
  function stop({ stay = false } = {}) {
    if (!replay) return false;
    replay = null;
    hero.classList.remove('replaying', 'free');
    $('hint').textContent = liveHint;
    $('hint').classList.add('off');
    box.classList.remove('on');
    globe.stopReplay({ stay });
    details.drawYear();
    timebar.use(live);
    showButton();
    return true;
  }

  function showButton() {
    button.hidden = !history || positions.state(satellite.id) !== 'known' || globe.failed;
    button.replaceChildren(...replay ? ['Stop'] : [playIcon(), 'Play its history']);
  }
  button.onclick = () => replay ? stop() : start();

  // --- dates ---
  function setRange(a, b, options) {
    replay.setRange(a, b, options);
    details.chart.heights({ name: satellite.name, piece: replay.piece, from: replay.from, to: replay.to,
      text: `Average height, from tracking.${replay.piece.lifts.length ? ' Each mark on the bottom line is a lift.' : ''}`, replaying: true });
    from.value = isoDay(replay.from);
    to.value = isoDay(replay.to - 0.01);
    const { first, last } = replay, toLast = last - replay.to < 1, near = day => toLast && Math.abs(replay.from - Math.max(first, day)) < 1;
    $('latest').disabled = toLast;
    $('last-30').setAttribute('aria-pressed', near(last - 30));
    $('last-year').setAttribute('aria-pressed', near(last - 365) && last - first > 366);
    $('last-year').hidden = last - first <= 366;
    $('all-dates').setAttribute('aria-pressed', near(first));
    timebar.use(source);
    globe.refresh();
    show();
  }
  $('latest').onclick = () => setRange(replay.from, Infinity);
  $('last-30').onclick = () => setRange(replay.last - 30, Infinity);
  $('last-year').onclick = () => setRange(replay.last - 365, Infinity);
  $('all-dates').onclick = () => setRange(-Infinity, Infinity);

  // A date is taken once it is whole and inside the tracking, or put right on leaving the box.
  function takeDate(input) {
    const day = dayFromIso(input.value);
    if (input === from) setRange(day, day > replay.to - 7 ? day + 30 : replay.to);
    else setRange(day + 1 < replay.from + 7 ? day - 29 : replay.from, day + 1);
  }
  for (const input of [from, to]) {
    input.onchange = () => { if (replay && input.value && input.validity.valid) takeDate(input); };
    input.onblur = () => {
      if (!replay || input.value && input.validity.valid) return;
      if (input.value) takeDate(input);
      else setRange(replay.from, replay.to, { keepDay: true });
    };
  }

  // --- the two views ---
  function showView({ byHand = false } = {}) {
    hero.classList.toggle('free', replay.free);
    $('orbit-view').setAttribute('aria-pressed', !replay.free);
    $('free-view').setAttribute('aria-pressed', replay.free);
    $('hint').textContent = 'Drag to turn the globe.';
    if (!byHand) $('hint').classList.toggle('off', !replay.free);
  }
  $('orbit-view').onclick = () => globe.setView(false);
  $('free-view').onclick = () => globe.setView(true);

  // --- the date and height, on the globe and on the chart ---
  function show() {
    const { day, height, piece, free } = replay, change = height - piece.h[0], size = Math.abs(change);
    const startDate = shortDate(replay.from, { year: yearOf(replay.from) !== yearOf(replay.to) });
    const amount = size < 0.95 ? `${Math.round(size * 20) * 50} m` : kmTo(size, 1);
    const compared = size < 0.05 ? 'Same height as' : `${amount} ${change < 0 ? 'lower' : 'higher'} than`;
    const lines = [];
    if (!free) lines.push(`${compared} ${day - replay.from < 0.5 ? 'at the start' : `on ${startDate}`}`);
    const n = replay.liftsSoFar;
    if (piece.lifts.length) lines.push(n === 0 ? 'No lifts yet' : n === 1 ? '1 lift so far' : `${n} lifts so far`);
    box.replaceChildren(longDate(day), el('b', {}, kmTo(height, 1)), ...lines.map(line => el('span', {}, line)));
    const [x, y] = globe.middle, wide = isWide();
    const panelEnd = wide && free ? document.querySelector('.panel').getBoundingClientRect().right : 0;
    box.style.left = `${free ? wide ? panelEnd + 44 : 8 : x}px`;
    box.style.top = `${free ? wide ? 24 : 4 : y}px`;
    box.classList.toggle('on', replay.entered);
    details.chart.mark(day);
    timebar.refresh();
  }

  const stretch = () => {
    const x = replay.stretch, step = x < 20 ? 1 : x < 200 ? 5 : x < 1000 ? 10 : 50;
    return count(Math.round(x / step) * step);
  };
  const source = {
    speeds: SPEEDS,
    sliderLabel: 'Date',
    tag: ['Real heights', true],
    end: { label: 'Done' },
    get steps() { return [1, 30].map(days => days / (replay.to - replay.from)); },
    get running() { return replay.running; },
    get speed() { return replay.speed; },
    get progress() { return replay.progress; },
    get valueText() { return `${longDate(replay.day)}, ${kmTo(replay.height, 1)}`; },
    get clock() { return ['', `Height changes drawn about ${stretch()}× larger. Laps slowed down.`]; },
    play() { replay.toggle(); globe.refresh(); },
    seek(progress) { replay.seek(progress); globe.refresh(); },
    setSpeed(speed) { replay.chooseSpeed(speed); },
    finish() { stop(); },
  };

  return {
    stop,
    /** The satellite on the card, and its history once it is there to be played. */
    offer(sat, found) {
      [satellite, history] = [sat, found];
      if (satellite) showButton();
    },
    onFrame() { if (replay) show(); },
    onView(options) {
      showView(options);
      show();
    },
    refresh() { if (satellite && !replay) showButton(); },
  };
}
