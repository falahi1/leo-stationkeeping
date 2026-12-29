// What the simulator can run: which satellites, the numbers each starts with, and the run itself.
// The model is in sim.js, the words about a result in simstory.js.
import { clamp } from './geometry.js';
import { noForecastReason } from './lifestory.js';
import { called, hasNoEngine, ISS, listedFuelKg, LOW, median } from './satellites.js';
import { runSim } from './sim.js';

export const OWN = 'own';               // "Build your own" in the list
export const REAL_LIFTS = 4;            // from this many on, "The real ones" is offered

export const OWN_INCLINATION = 97.5;    // degrees, assumed for "Build your own": most of the satellites are at 97 to 99
const DRAG_COEFFICIENT = 2.2;           // assumed, to turn drag per kg into an area
const HYDRAZINE_ISP_S = 220;            // assumed engine
const FUEL_SHARE = 0.07;                // assumed part of the mass that is fuel, where it isn't known
const ISS_FUEL_KG = 10_000, ISS_ISP_S = 310;    // assumed
const MOST_FUEL = 0.9;                  // part of the mass that may be fuel

export const FIELDS = [
  { key: 'massKg', label: 'Mass, kg', min: 0.5, max: 500_000 },
  { key: 'areaM2', label: 'Area facing the air, m²', min: 0.001, max: 5000 },
  { key: 'startKm', label: 'Starting height, km', min: 200, max: 900 },
  { key: 'fuelKg', label: 'Fuel, kg', min: 0, max: 50_000 },
  { key: 'ispS', label: 'Specific impulse, s', min: 30, max: 460 },
];
export const LOWEST_KM = { min: 300, max: 700 }, RAISE_KM = { min: 1, max: 30 };

const rounded = value => Number(value.toPrecision(3));

/** Whether its mass is listed, or that of others like it.  Without one, the fuel it needs would be made up. */
const hasMass = sat => Boolean(sat.mass_kg || sat.usual);

/** The satellites that can be run, as {lifted, others}: those with real lifts to replay, and the rest. */
export function runnable(ordered, forecasts) {
  const known = ordered.filter(sat => forecasts[sat.id]?.B && hasMass(sat));
  return { lifted: known.filter(sat => sat.lifts >= REAL_LIFTS), others: known.filter(sat => sat.lifts < REAL_LIFTS) };
}

/** Why a satellite can't be run. */
export function whyNot(sat, forecast) {
  if (sat.group !== LOW) return `${sat.name} is too high for air to matter, so there's nothing to run.`;
  if (forecast?.reason === 'steady') {
    const name = called(sat);
    return `${name[0].toUpperCase()}${name.slice(1)} has hardly sunk lately, so I can't tell how much the air slows it.`;
  }
  if (forecast?.B && !hasMass(sat)) return `${sat.name} has no listed mass, so I can't work out how much fuel its lifts would take.`;
  return noForecastReason(sat, forecast);
}

/**
 * The settings a satellite starts with.  They are plain values, for the form to change:
 *   sat, history, forecast   null for "Build your own"
 *   when                     "past" or "now"
 *   startDay, endDay
 *   base, values             the numbers as found, and as changed: massKg, areaM2, startKm, fuelKg, ispS
 *   lifts                    its real lifts, as in heights/<id>.json
 *   burns                    "real" or "mine"
 *   lowestKm, raiseKm        the rules, for "mine"
 *   beyondKm                 null for Hohmann, or how far past the target bi-elliptic lifts climb
 */
export function settingsFor(sat, { history, forecast, sun, when = 'past' }) {
  const { t, h, lifts } = history, now = when === 'now', real = !now && lifts.length >= REAL_LIFTS;
  const tank = tankOf(sat);
  // From today, the real lifts have already used some of the fuel.  Visiting ships refill the ISS.
  const pushed = now && sat.id !== ISS ? lifts.reduce((sum, lift) => sum + lift[3], 0) : 0;
  const used = Math.min(tank.fuelKg, tank.massKg * (1 - Math.exp(-pushed / (tank.ispS * 9.80665))));
  const massKg = used ? Number((tank.massKg - used).toFixed(2)) : tank.massKg;
  const base = {
    massKg, areaM2: rounded(forecast.B * massKg / DRAG_COEFFICIENT), startKm: now ? h.at(-1) : h[0],
    fuelKg: rounded(tank.fuelKg - used), ispS: tank.ispS,
  };
  const often = lifts.length >= REAL_LIFTS;
  let lowestKm = Math.round(often ? median(lifts.map(lift => lift[1])) : base.startKm - 10);
  if (now) lowestKm = Math.floor(base.startKm);
  return {
    sat, history, forecast, when, base, values: { ...base }, lifts,
    startDay: now ? t.at(-1) : t[0], endDay: now ? sun.forecast.end : t.at(-1),
    burns: real ? 'real' : 'mine',
    lowestKm: clamp(lowestKm, LOWEST_KM.min, LOWEST_KM.max),
    raiseKm: often ? clamp(Number(median(lifts.map(lift => lift[2] - lift[1])).toFixed(1)), RAISE_KM.min, RAISE_KM.max) : 10,
    beyondKm: null,
  };
}

/** "Build your own": a made-up satellite, on the days the Sun was measured or from the last of them on. */
export function ownSettings({ sun, when = 'past' }) {
  const measured = sun.observed.t, now = when === 'now', base = { massKg: 100, areaM2: 1, startKm: 500, fuelKg: 7, ispS: HYDRAZINE_ISP_S };
  return {
    sat: null, history: null, forecast: null, when, base, values: { ...base }, lifts: [],
    startDay: now ? measured.at(-1) : measured[0], endDay: now ? sun.forecast.end : measured.at(-1),
    burns: 'mine', lowestKm: 490, raiseKm: 10, beyondKm: null,
  };
}

/**
 * The mass, fuel and engine at the start, and where they come from:
 *   massFrom   "listed" or "family" (the usual one there)
 *   fuelFrom   "listed", "family", "share" (a part of the mass) or "refilled" (the Space Station)
 */
export function tankOf(sat) {
  const usual = sat.mass_kg ? null : sat.usual, massKg = sat.mass_kg || usual.massKg, massFrom = usual ? 'family' : 'listed';
  if (sat.id === ISS) return { massKg, fuelKg: ISS_FUEL_KG, ispS: ISS_ISP_S, massFrom, fuelFrom: 'refilled' };
  const known = listedFuelKg(sat) ?? usual?.fuelKg ?? null;
  let fuelFrom = 'share';
  if (known !== null) fuelFrom = usual ? 'family' : 'listed';
  return { massKg, fuelKg: known ?? rounded(massKg * FUEL_SHARE), ispS: HYDRAZINE_ISP_S, massFrom, fuelFrom };
}

export const isEdited = ({ sat, base, values }) => sat !== null && FIELDS.some(({ key }) => values[key] !== base[key]);

/** Why the real lifts can't be replayed with these settings, or null if they can. */
export function whyNoRealLifts(settings) {
  const { sat, when, lifts } = settings;
  if (!sat) return 'Your own satellite has no real burns to copy.';
  if (hasNoEngine(sat)) return 'It has no engine, so there are no real burns.';
  if (lifts.length < REAL_LIFTS) {
    const name = called(sat);
    return `${name[0].toUpperCase()}${name.slice(1)} has no regular lifts on record.`;
  }
  if (when === 'now') return 'The real burns are all in the past, so you make the rules.';
  return isEdited(settings) ? 'You changed its numbers, so its real burns no longer fit.' : null;
}
export const canUseRealLifts = settings => settings.sat !== null && settings.when === 'past'
  && settings.lifts.length >= REAL_LIFTS && !isEdited(settings);

/** What switching dates resets, or null.  fresh is what the satellite had before anything was changed. */
export function resetText(settings, fresh) {
  const typed = FIELDS.some(({ key }) => settings.values[key] !== fresh.values[key]);
  const rules = settings.lowestKm !== fresh.lowestKm || settings.raiseKm !== fresh.raiseKm;
  if (!typed && !rules) return null;
  const words = [typed && 'the numbers you typed', rules && 'your rules'].filter(Boolean).join(' and ');
  return `${words[0].toUpperCase()}${words.slice(1)} were reset for these dates.`;
}

/** A number typed into the form, kept inside its limits.  Fuel can't be more than 90% of the mass. */
export function allowed(key, value, massKg) {
  const { min, max } = FIELDS.find(field => field.key === key);
  return clamp(value, min, key === 'fuelKg' ? Math.min(max, MOST_FUEL * massKg) : max);
}

/** Drag per kg, m²/kg: as fitted to the tracking, unless the mass or area was changed. */
function dragOf({ forecast, base, values }) {
  const same = forecast && values.massKg === base.massKg && values.areaM2 === base.areaM2;
  return same ? forecast.B : DRAG_COEFFICIENT * values.areaM2 / values.massKg;
}

const inclinationOf = sat => sat?.inclination ?? OWN_INCLINATION;

/**
 * Runs the settings.  sun is sun.json, with air.json as sun.air.  Gives {settings (a copy), run (see runSim), real, future, edited, noLiftDay, more}.
 * noLiftDay, from today only: the day it would come down with no lifts, or null if it would still be
 * up when the Sun forecast ends.  more is null until carryOn().
 */
export function simulate(settings, sun) {
  const copy = { ...settings, base: { ...settings.base }, values: { ...settings.values } };
  const { values, startDay, endDay, burns, lifts, lowestKm, raiseKm, beyondKm } = copy;
  const options = { startDay, endDay, startKm: values.startKm, dragM2Kg: dragOf(copy), inclinationDeg: inclinationOf(copy.sat), massKg: values.massKg,
    fuelKg: allowed('fuelKg', values.fuelKg, values.massKg), ispS: values.ispS };
  const real = burns === 'real', future = copy.when === 'now', edited = isEdited(copy);
  const run = runSim({ ...options, beyondKm, ...real ? { lifts } : { lowestKm, raiseKm } }, sun);
  let noLiftDay;
  // The same date as "How long will it last?" gives, so that the two can't disagree.
  if (future) noLiftDay = copy.sat && !edited ? copy.forecast.mid : runSim(options, sun).down;
  if (future && !run.lifts.length && run.down !== null && noLiftDay !== null) run.down = noLiftDay;
  return { settings: copy, run, real, future, edited, noLiftDay, more: null };
}

/** Whether a run from the past can go on past today. */
export const canCarryOn = ({ future, more, run }) => !future && !more && run.fuelOut === null && run.down === null && run.fuel.at(-1) > 0;

/** The same result, carried on from today under its rules, or for real lifts by holding today's tracked height. */
export function carryOn(result, sun) {
  const { settings, run, real } = result;
  const startKm = real ? settings.history.h.at(-1) : run.h.at(-1), lowestKm = real ? startKm : settings.lowestKm;
  const more = runSim({ startDay: settings.endDay, endDay: sun.forecast.end, startKm, dragM2Kg: dragOf(settings), inclinationDeg: inclinationOf(settings.sat), massKg: run.massKg,
    fuelKg: run.fuel.at(-1), ispS: settings.values.ispS, beyondKm: settings.beyondKm, lowestKm, raiseKm: settings.raiseKm }, sun);
  return { ...result, more, holdKm: lowestKm };
}
