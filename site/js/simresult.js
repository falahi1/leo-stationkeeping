// The simulator's result: the words, the chart being drawn, the fuel, the table and one lift up close.
import { $, el, labelled, setText, still } from './dom.js';
import { fuelText, unbroken } from './format.js';
import { heightAt } from './heights.js';
import { ISS } from './satellites.js';
import { canCarryOn } from './simcase.js';
import { createSimChart } from './simchart.js';
import { showLift } from './simlift.js';
import { nowName, simLabels, simStory } from './simstory.js';

const RUN_MS = 8000, MORE_MS = 6000;    // how long the line takes to draw

/** today is a day, as in the data files. */
export function createResult({ today }) {
  const box = $('sim-result'), chart = createSimChart($('sim-chart'), { onDot: openLift });
  let result = null, old = false, frame = 0, liftIndex = null, finish = () => {};

  // For a satellite "now" is its last tracked height, for your own the last measured day of the Sun.
  const nowText = () => nowName(result.settings[result.future ? 'startDay' : 'endDay'], today);
  const draw = () => {
    chart.draw(result, { nowText: nowText(), picked: liftIndex });
    $('sim-lift').setAttribute('aria-expanded', liftIndex !== null);
  };

  function setProgress(progress) {
    chart.setProgress(progress);
    const { run, more, settings: { values: { fuelKg } } } = result, part = more && chart.day > more.t[0] ? more : run;
    const left = progress >= 1 ? part.fuel.at(-1) : heightAt({ t: part.t, h: part.fuel }, chart.day);    // it reads any curve
    $('sim-fuel-bar').style.width = `${fuelKg ? left / fuelKg * 100 : 0}%`;
    setText($('sim-fuel'), `${fuelText(left)} left of ${fuelText(fuelKg)}`);
  }

  function showTable(table) {
    $('sim-table').hidden = !table;
    if (!table) return;
    $('sim-table').replaceChildren(
      el('thead', {}, el('tr', {}, el('td'), ...table.columns.map(name => el('th', { scope: 'col' }, name)))),
      el('tbody', {}, ...table.rows.map(([name, ...values]) => el('tr', {}, el('th', { scope: 'row' }, name), ...values.map(value => el('td', {}, value))))));
  }

  function showLegend() {
    const { settings: { sat }, real, future, edited } = result;
    const realOne = sat && `The real ${sat.id === ISS ? 'Space Station' : sat.name}${future ? ', so far' : ''}`;
    const line = (className, words) => el('span', {}, el('i', { class: className }), words);
    $('sim-legend').replaceChildren(...sat ? [line('tracked', future || edited ? realOne : 'Tracked')] : [], line('model', real ? 'My model' : 'Your run'));
  }

  /** An old result is faded, and nothing can be done with it: it no longer belongs to the settings. */
  function setOld(on) {
    old = on;
    box.classList.toggle('old', on);
    for (const id of ['sim-more', 'sim-lift', 'lift-previous', 'lift-next']) $(id).disabled = on;
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    box.classList.remove('running');
  }

  /** Draws the line over a few seconds, then calls done.  Whatever is there already isn't drawn again. */
  function animate(ms, done) {
    const start = chart.start, began = performance.now();
    const step = time => {
      const part = Math.max(0, (time - began) / ms);
      if (part >= 1) return done();
      setProgress(start + (1 - start) * part);
      frame = requestAnimationFrame(step);
    };
    setProgress(start);
    frame = requestAnimationFrame(step);
  }

  // --- one lift up close ---
  function openLift(index) {
    const { lifts } = result.run;
    liftIndex = (index + lifts.length) % lifts.length;
    $('lift').hidden = false;
    showLift(lifts, liftIndex, result.settings.beyondKm);
    draw();
  }
  function closeLift() {
    if (liftIndex === null) return;
    liftIndex = null;
    $('lift').hidden = true;
    draw();
    $($('sim-lift').disabled ? 'sim-run' : 'sim-lift').focus();
  }
  const biggest = lifts => lifts.reduce((best, lift, i) => lift[3] > lifts[best][3] ? i : best, 0);
  $('sim-lift').onclick = () => liftIndex === null ? openLift(biggest(result.run.lifts)) : closeLift();
  $('lift-previous').onclick = () => openLift(liftIndex - 1);
  $('lift-next').onclick = () => openLift(liftIndex + 1);
  $('lift-close').onclick = closeLift;
  $('sim-chart').onclick = event => { if (!old) chart.click(event); };

  let width = 0;
  new ResizeObserver(([{ contentRect }]) => {
    if (result && contentRect.width && contentRect.width !== width) draw();
    width = contentRect.width;
  }).observe($('sim-chart'));

  return {
    get current() { return result; },
    get drawing() { return frame !== 0; },
    /** byHand: the visitor asked for it, so the line is drawn over a few seconds and the result is read out. */
    show(next, { byHand = false } = {}) {
      stop();
      result = next;
      liftIndex = null;
      box.hidden = false;
      $('lift').hidden = true;
      setOld(false);
      const { headline, say, table } = simStory(result);
      $('sim-headline').setAttribute('aria-live', byHand ? 'polite' : 'off');
      setText($('sim-say'), unbroken(say));
      showTable(table);
      $('sim-labels').replaceChildren(...labelled(simLabels(result)));
      showLegend();
      $('sim-more').hidden = !canCarryOn(result);
      $('sim-lift').hidden = !result.run.lifts.length || Boolean(result.more);
      draw();
      finish = () => {
        stop();
        setProgress(1);
        setText($('sim-headline'), headline);
        setText($('sim-run'), 'Run again');
      };
      if (!byHand || still) {
        finish();
        return;
      }
      box.classList.add('running');
      setText($('sim-headline'), 'Running…');
      setText($('sim-run'), 'Skip to the end');
      animate(result.more ? MORE_MS : RUN_MS, finish);
    },
    /** To the end at once, if it is being drawn. */
    finish() { if (frame) finish(); },
    fade() { setOld(true); },
    unfade() { setOld(false); },
    closeLift,
  };
}
