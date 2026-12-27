// The bar under the globe: play, slider, speed and the button at the end.  It works for whatever it is
// given to control: the live globe (below) or a history being played (history.js).
import { $, el, pauseIcon, playIcon, setText } from './dom.js';
import { clockTime } from './format.js';
import { LAST_MIN } from './positions.js';
import { SPEEDS } from './livetime.js';

/**
 * A source has: running, speed, speeds [[value, label]], progress 0 to 1, sliderLabel, valueText,
 * steps [an arrow key, Page Up or Down] as parts of the whole, clock [bold, plain], tag [text, real], end {label, pressed, disabled}, and does
 * play(), seek(progress), setSpeed(value), finish(), and if it needs to know, grab(whether the slider is held).
 */
export function createTimebar() {
  const [play, slider, speed, end, info, infoButton] = ['play', 'time', 'speed', 'live', 'info', 'info-button'].map($);
  let source = null, speeds = null, icon = null, pressed = false;

  function refresh() {
    if (!source) return;
    if (icon !== source.running) {
      icon = source.running;
      play.replaceChildren(icon ? pauseIcon() : playIcon());
      play.setAttribute('aria-label', icon ? 'Pause' : 'Play');
    }
    slider.value = source.progress * slider.max;
    slider.setAttribute('aria-label', source.sliderLabel);
    slider.setAttribute('aria-valuetext', source.valueText);
    if (speeds !== source.speeds) {
      speeds = source.speeds;
      speed.replaceChildren(...speeds.map(([value, label]) => el('option', { value }, label)));
    }
    if (+speed.value !== source.speed) speed.value = source.speed;
    setText(end, source.end.label);
    end.disabled = source.end.disabled ?? false;
    if (source.end.pressed === undefined) end.removeAttribute('aria-pressed');
    else end.setAttribute('aria-pressed', source.end.pressed);
    const [bold, plain] = source.clock, clock = $('clock');
    if (clock.textContent !== bold + plain) clock.replaceChildren(...(bold ? [el('b', {}, bold)] : []), plain);
    setText($('tag'), source.tag[0]);
    $('tag').classList.toggle('real', source.tag[1]);
  }

  play.onclick = () => { source?.play(); refresh(); };
  slider.oninput = () => {
    source?.grab?.(true);
    source?.seek(slider.value / slider.max);
    refresh();
  };
  slider.onpointerdown = () => source?.grab?.(true);
  slider.onchange = () => source?.grab?.(false);
  // The keys move it by whole steps, though it can be dragged to any place.
  slider.onkeydown = event => {
    if (!source) return;
    const [small, large] = source.steps;
    const by = { ArrowRight: small, ArrowUp: small, ArrowLeft: -small, ArrowDown: -small, PageUp: large, PageDown: -large }[event.key];
    if (!by) return;
    event.preventDefault();
    source.seek(Math.max(0, Math.min(1, source.progress + by)));
    refresh();
  };
  speed.onchange = () => { source?.setSpeed(+speed.value); refresh(); };
  end.onclick = () => { source?.finish(); refresh(); };

  function showInfo(open) {
    info.hidden = !open;
    infoButton.setAttribute('aria-expanded', open);
    if (open) $('hint').classList.add('off');
  }
  infoButton.onclick = () => showInfo(info.hidden);

  // Nothing is redrawn under a finger: it would move the slider or close the list of speeds.
  addEventListener('pointerdown', event => {
    pressed = true;
    if (!info.hidden && !event.target.closest('#info, #info-button')) showInfo(false);
  });
  // Also from the keyboard, or it would lie over the filters.
  addEventListener('click', event => { if (!info.hidden && event.target.closest('#more-filters')) showInfo(false); });
  for (const kind of ['pointerup', 'pointercancel']) addEventListener(kind, () => {
    source?.grab?.(false);
    setTimeout(() => { pressed = false; }, 50);
  });

  return {
    use(next) { source = next; refresh(); },
    refresh,
    tick() { if (!pressed) refresh(); },
    /** Close "About this globe".  True if it was open. */
    closeInfo() {
      if (info.hidden) return false;
      showInfo(false);
      infoButton.focus();
      return true;
    },
  };
}

/** The live globe as a source.  onSeek and onLive follow a change of time made by hand. */
export function liveSource(time, { onSeek, onLive }) {
  return {
    speeds: SPEEDS,
    sliderLabel: 'Time over the next 24 hours',
    tag: ['Simulated', false],
    steps: [5 / LAST_MIN, 60 / LAST_MIN],
    get running() { return time.running; },
    get speed() { return time.speed; },
    get progress() { return time.minute / LAST_MIN; },
    get valueText() { return clockTime(time.ms); },
    get clock() {
      const pace = !time.running ? 'paused' : time.speed === 1 ? 'real speed' : `${time.speed}× real speed`;
      return [clockTime(time.ms), ` your time, ${pace}`];
    },
    get end() { return { label: 'Live', pressed: time.live, disabled: !time.canGoLive }; },
    play() { time.running = !time.running; },
    seek(progress) { time.seek(progress * LAST_MIN); onSeek(); },
    grab(held) { time.grabbed = held; },
    setSpeed(speed) { time.speed = speed; },
    finish() { onLive(time.goLive()); },
  };
}
