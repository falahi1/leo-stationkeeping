// The card about the picked satellite.
import { createChart } from './charts.js';
import { describe, expectHeights, heightCaption, heightStory, mayPlay, whereabouts } from './describe.js';
import { $, el, setText, still, tag } from './dom.js';
import { msToDay } from './format.js';
import { WEBB } from './satellites.js';

/**
 * built is when the data was built, forecasts is forecasts.json, heights(id) as in data.js.
 * placeOf(id) gives {km, lon} now, null if not known or undefined while it is being worked out.
 * onHistory(satellite, history or null) says whether there is a history to play.
 */
export function createDetails({ built, forecasts, heights, placeOf, onHistory }) {
  const chart = createChart($('chart'), $('caption')), builtDay = msToDay(Date.parse(built));
  let shown = null, history = null;

  function write(sat) {
    const place = placeOf(sat.id), moon = placeOf('moon');
    const card = describe(sat, { distanceKm: sat.id === WEBB ? place && place.km : undefined, moonKm: moon?.km ?? null, lon: place?.lon ?? null });
    setText($('name'), card.title);
    setText($('kind'), card.kind);
    setText($('about'), card.about);
    $('facts').replaceChildren(...card.facts.flatMap(([name, value]) => [el('dt', {}, name), el('dd', {}, value)]));
    $('facts-label').replaceChildren(tag('Real'), ' Launch and owner, from the catalogue. ', tag('Calculated'), ' The rest, from its published orbit.');
    if (card.say !== null) setText($('say'), card.say);
    if (card.scale) chart.distance(card.scale, `${sat.name} is ${whereabouts(sat, place?.km) || 'far out'}, on a scale from the space station to James Webb`);
  }

  function drawYear() {
    const { reason } = forecasts[shown.id] ?? {}, story = heightStory(history, { builtDay, reason });
    setText($('say'), story.say);
    chart.heights({ ...story, name: shown.name, text: captionOf(shown, story.marks ? story.lifts : 0, history.t.at(-1)) });
  }
  const captionOf = (sat, lifts, lastDay) => heightCaption({ lastDay, lifts, today: msToDay(Date.now()) });

  async function showHeights(sat) {
    const lifts = sat.lifts_12_months, lastDay = forecasts[sat.id]?.t ?? Infinity;
    setText($('say'), 'Loading its height history.');
    const room = expectHeights(sat, forecasts[sat.id], builtDay);
    $('say').classList.add(room.lines === 3 ? 'three-lines' : 'two-lines');
    $('card').classList.toggle('will-play', room.play);
    chart.wait({ from: builtDay - 365, to: builtDay, text: captionOf(sat, lifts, lastDay) });
    const found = await heights(sat.id);
    if (shown !== sat) return;                          // another was picked while this was on its way
    $('card').classList.remove('will-play');
    history = found;
    if (!found) {
      setText($('say'), "Its height history couldn't be loaded. Please try again later.");
      chart.hide();
    } else {
      drawYear();
      if (!still) chart.unroll();
    }
    onHistory(sat, found && mayPlay(found) ? found : null);
  }

  return {
    chart,
    /** A satellite, or null to close the card. */
    show(sat) {
      const again = sat !== null && shown === sat && history !== null;
      shown = sat;
      if (!again) history = null;
      $('card').hidden = !sat;
      if (!sat) return;
      write(sat);
      if (again) {
        drawYear();
        onHistory(sat, mayPlay(history) ? history : null);
        return;
      }
      $('say').classList.remove('two-lines', 'three-lines');
      $('card').classList.remove('will-play');
      if (sat.has_history) showHeights(sat);
      else if (!describe(sat, {}).scale) chart.hide();
      if (!still) $('card').animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    },
    /** New positions have come. */
    refresh() { if (shown) write(shown); },
    /** Back to the year after a replay. */
    drawYear() { if (history) drawYear(); },
  };
}
