// "Run it yourself": loads what a satellite needs, and passes it between the form and the result.
import { $, isWide, setText, still } from './dom.js';
import { msToDay } from './format.js';
import { sunNote } from './lifestory.js';
import { called } from './satellites.js';
import { inOrder } from './search.js';
import { carryOn, OWN, runnable, simulate, whyNot } from './simcase.js';
import { createForm } from './simform.js';
import { createResult } from './simresult.js';

const FIRST_CHOICE = 'NUSAT-26';        // shown when the picked one can't be run
const SLOW_MS = 300;                    // a wait shorter than this isn't mentioned

/** found is what data.load() gives, satellites the prepared ones, data as in data.js. */
export function createSimulator({ found, satellites, byId, data }) {
  const { forecasts } = found, { lifted, others } = runnable(inOrder(satellites), forecasts), today = msToDay(Date.now());
  const canRun = new Set([...lifted, ...others].map(sat => sat.id));
  const first = lifted.find(sat => sat.name === FIRST_CHOICE) ?? lifted[0] ?? others[0];
  const result = createResult({ today });
  const form = createForm({ lifted, others, today, onSatellite: id => load(id), onChange });
  const say = text => setText($('sim-status'), text);
  let sun = null, request = 0, loading = false;
  let changed = false;                                  // the result shown isn't that of the settings

  function onChange(message) {
    changed = true;
    result.finish();
    result.fade();
    setText($('sim-run'), 'Run');
    askToRun(message);
  }

  const askToRun = message => say(`${message ?? 'Settings changed.'} Press Run to see the result.`);

  /** Loads a satellite and runs it, or your own.  Only the last one asked for is shown.  text goes under its name. */
  async function load(id, text = '') {
    const mine = ++request, sat = byId.get(id) ?? null;
    setLoading(true);
    $('sim-satellite').value = id;
    setTimeout(() => {
      if (mine !== request || !loading) return;
      setText($('sim-wait'), form.settings ? '' : 'Loading.');
      say(sat ? 'Loading its height history.' : 'Loading.');
      result.fade();
    }, SLOW_MS);
    const [foundSun, air, history] = await Promise.all([data.sun(), data.air(), sat && data.heights(id)]);
    if (mine !== request) return;
    setLoading(false);
    say('');
    const lost = foundSun ? 'The density of the air' : "The Sun's activity";
    setText($('sim-wait'), foundSun && air ? '' : `${lost} couldn't be loaded, so the simulator can't run. Please try again later.`);
    $('sim-form').hidden = !foundSun || !air;
    if (!foundSun || !air) return;
    sun = { ...foundSun, air };
    setText($('sim-sun'), sunNote(sun, msToDay(Date.parse(found.built))));
    if (sat && !history) {
      withoutHistory(sat);
      return;
    }
    form.start(sat, { history, forecast: forecasts[id], sun, text });
    run();
  }
  function setLoading(on) {
    loading = on;
    form.lock(on);
  }

  function withoutHistory(sat) {
    const lost = `The height history of ${called(sat)} couldn't be loaded, so it can't be run.`;
    if (form.settings) {
      form.stay(`${lost} This still shows ${form.settings.sat ? called(form.settings.sat) : 'your own satellite'}.`);
      if (changed) askToRun(); else result.unfade();
    } else if (first && sat !== first) load(first.id, `${lost} This shows ${called(first)} instead.`);
    else load(OWN, `${lost} You can still build your own.`);
  }

  document.addEventListener('pick', ({ detail: id }) => {
    const sat = byId.get(id) ?? null;
    $('simulator').hidden = !sat;
    if (!sat) {
      request++;                                        // whatever is on its way is no longer wanted
      setLoading(false);
      result.finish();
    } else if (canRun.has(id)) load(id);
    else if (!first) load(OWN, "The drag of each satellite couldn't be loaded, so you can only build your own.");
    else {
      const instead = form.settings?.sat ?? first;
      load(instead.id, `${whyNot(sat, forecasts[id])} This shows ${called(instead)} instead.`);
    }
  });

  // The form keeps to numbers that can be run.  This is for what it didn't foresee.
  function run(options) {
    attempt(() => simulate(form.settings, sun), options);
  }
  function attempt(work, options) {
    let done;
    try {
      done = work();
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      console.warn(error);
      changed = true;
      result.fade();
      say("These numbers can't be run. Please try others.");
      return;
    }
    changed = false;
    say('');
    result.show(done, options);
  }

  $('sim-run').onclick = () => {
    if (loading) return;
    if (result.drawing) {
      result.finish();
      return;
    }
    run({ byHand: true });
    if (!isWide()) $('sim-result').scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
  };
  $('sim-more').onclick = () => {
    if (loading) return;
    attempt(() => carryOn(result.current, sun), { byHand: true });
    $('sim-headline').focus({ preventScroll: true });   // the button that was pressed has gone
  };

  // Escape shuts the lift, not the satellite the visitor is working on.
  $('simulator').addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    result.closeLift();
  });
}
