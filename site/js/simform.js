// The simulator's form: the satellite, its numbers, the dates, the burns and the transfer.
import { $, el, setText, withLinks } from './dom.js';
import { fuelText, unbroken, yearOf } from './format.js';
import { ISS } from './satellites.js';
import { allowed, canUseRealLifts, FIELDS, isEdited, OWN, ownSettings, resetText, settingsFor, whyNoRealLifts } from './simcase.js';
import { engineNote, nowName, startText } from './simstory.js';

const FIRST_BEYOND_KM = 25;

/**
 * lifted and others are the satellites that can be run.  today is a day, as in the data files.
 * onSatellite(id) is called when one is chosen in the list, onChange(message) when a setting is changed.
 */
export function createForm({ lifted, others, today, onSatellite, onChange }) {
  let settings = null, sun = null, note = '', beyondKm = FIRST_BEYOND_KM, locked = false;

  const option = sat => el('option', { value: sat.id }, sat.id === ISS ? 'Space Station' : sat.name);
  const group = (label, sats) => sats.length ? [el('optgroup', { label }, ...sats.map(option))] : [];
  $('sim-satellite').replaceChildren(...group('With real lifts', lifted), ...group('No regular lifts', others), el('option', { value: OWN }, 'Build your own'));
  $('sim-satellite').onchange = () => onSatellite($('sim-satellite').value);

  const inputs = new Map(FIELDS.map(({ key, label, min, max }) => {
    const input = el('input', { type: 'number', id: `sim-${key}`, min, max, step: 'any', inputmode: 'decimal' });
    $('sim-fields').append(el('label', { for: input.id }, label), input);
    input.oninput = () => { if (!locked) onChange(); };
    input.onchange = () => { if (!locked) takeNumber(key, label, input.value.trim()); };
    return [key, input];
  }));

  /** Takes a number once it is whole, and says so if it had to be put right. */
  function takeNumber(key, label, text) {
    const { values } = settings, typed = text === '' ? NaN : Number(text);
    const value = Number.isFinite(typed) ? allowed(key, typed, values.massKg) : values[key];
    values[key] = value;
    const fuelKg = allowed('fuelKg', values.fuelKg, values.massKg), lessFuel = fuelKg !== values.fuelKg;
    values.fuelKg = fuelKg;
    withoutRealLifts();
    show();
    if (lessFuel || key === 'fuelKg' && typed > value) onChange(`Fuel can be up to 90% of the mass, so it is now ${fuelText(fuelKg)}.`);
    else if (typed !== value) onChange(`${label.split(',')[0]} can't be ${text || 'empty'}, so it is now ${Number(value.toFixed(3))}.`);
    else onChange();
  }

  /** Goes over to rules if the real lifts don't fit these settings. */
  function withoutRealLifts() {
    if (settings.burns === 'real' && !canUseRealLifts(settings)) settings.burns = 'mine';
  }

  function show() {
    const { sat, history, when, burns, lowestKm, raiseKm, values, startDay, endDay } = settings, now = when === 'now';
    const nowText = nowName(now ? startDay : endDay, today), firstDay = now ? (history?.t ?? sun.observed.t)[0] : startDay;
    const engine = engineNote(sat);
    $('sim-satellite').value = sat?.id ?? OWN;
    $('sim-note').replaceChildren(note, note && engine ? ' ' : '', ...withLinks(engine ?? []));
    setText($('sim-start'), unbroken(startText(settings)));
    for (const [key, input] of inputs) input.value = Number(values[key].toPrecision(6));
    inputs.get('fuelKg').max = allowed('fuelKg', Infinity, values.massKg);
    $('sim-reset').hidden = !isEdited(settings);

    setText($('sim-past-label'), `${yearOf(firstDay)} to ${nowText}`);
    setText($('sim-now-label'), `From ${nowText}`);
    $('sim-past').checked = !now;
    $('sim-now').checked = now;

    $('sim-real').disabled = !canUseRealLifts(settings);
    $('sim-real').checked = burns === 'real';
    $('sim-mine').checked = burns === 'mine';
    setText($('sim-why-mine'), whyNoRealLifts(settings) ?? '');
    $('sim-rules').hidden = burns === 'real';
    $('sim-lowest').value = lowestKm;
    setText($('sim-lowest-value'), `${lowestKm} km`);
    $('sim-raise').value = raiseKm;
    setText($('sim-raise-value'), `${raiseKm.toFixed(1)} km`);

    $('sim-hohmann').checked = settings.beyondKm === null;
    $('sim-bielliptic').checked = settings.beyondKm !== null;
    $('sim-detour').hidden = settings.beyondKm === null;
    $('sim-beyond').value = beyondKm;
    setText($('sim-beyond-value'), `${beyondKm} km`);
  }

  /** message says what else changed, if anything did. */
  function change(changes, message) {
    if (!settings) return;
    if (!locked) {
      Object.assign(settings, changes);
      withoutRealLifts();
      onChange(message);
    }
    show();                     // while another satellite is on its way, this puts the control back
  }

  /** The satellite's own numbers, for these dates.  Your own satellite keeps the numbers you gave it. */
  function settingsAt(when) {
    const { sat, history, forecast, lowestKm, raiseKm, values, beyondKm: beyond } = settings;
    if (sat) return { ...settingsFor(sat, { history, forecast, sun, when }), beyondKm: beyond };
    return { ...ownSettings({ sun, when }), lowestKm, raiseKm, values, beyondKm: beyond };
  }

  $('sim-past').onchange = $('sim-now').onchange = () => {
    if (!settings) return;
    const message = settings.sat ? resetText(settings, settingsAt(settings.when)) : null;
    change(settingsAt($('sim-now').checked ? 'now' : 'past'), message);
  };
  $('sim-real').onchange = $('sim-mine').onchange = () => change({ burns: $('sim-real').checked ? 'real' : 'mine' });
  $('sim-hohmann').onchange = $('sim-bielliptic').onchange = () => change({ beyondKm: $('sim-bielliptic').checked ? beyondKm : null });
  $('sim-lowest').oninput = () => change({ lowestKm: Number($('sim-lowest').value) });
  $('sim-raise').oninput = () => change({ raiseKm: Number($('sim-raise').value) });
  $('sim-beyond').oninput = () => {
    if (!locked) beyondKm = Number($('sim-beyond').value);
    change({ beyondKm });
  };
  $('sim-reset').onclick = () => {
    change({ values: { ...settings.base }, burns: settingsAt(settings.when).burns });
    inputs.get('massKg').focus();                       // the button that was pressed has gone
  };

  return {
    get settings() { return settings; },
    /** Nothing can be changed while another satellite is on its way. */
    lock(on) { locked = on; },
    /** Starts with one satellite, or with null for your own.  text goes under its name. */
    start(sat, { history, forecast, sun: foundSun, text }) {
      [sun, note, beyondKm] = [foundSun, text, FIRST_BEYOND_KM];
      settings = sat ? settingsFor(sat, { history, forecast, sun }) : ownSettings({ sun });
      if (!sat) $('sim-numbers').open = true;
      show();
    },
    /** Keeps the settings, with another note under the name. */
    stay(text) {
      note = text;
      show();
    },
  };
}
