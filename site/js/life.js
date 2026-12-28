// "How long will it last?", and for higher orbits "What does it take to stay up?".
import { $, el, labelled, setText, tag, withLinks } from './dom.js';
import { msToDay } from './format.js';
import { alongTrackText, lifeStory, lookAheadText, sunNote, upkeepStory } from './lifestory.js';

/** found is what data.load() gives, byId the prepared satellites, data as in data.js. */
export function createLife({ found, byId, data }) {
  const loaded = !found.missing.includes('forecasts');
  const builtDay = msToDay(Date.parse(found.built));
  let shown = null;

  function write(sun) {
    const story = lifeStory(shown, found.forecasts[shown.id], { loaded, endDay: sun?.forecast.end ?? null });
    setText($('life-when'), story.when);
    setText($('life-say'), story.say);
    $('life-label').replaceChildren(...story.trust ? labelled([['Simulated', 'The dates, from my model and forecasts of the Sun by NOAA and CelesTrak.']]) : []);
    $('life-numbers').replaceChildren(...story.numbers.map(([name, value, label]) =>
      el('div', {}, el('dt', {}, name), el('dd', {}, value), el('dd', {}, tag(label)))));
    $('life-why').replaceChildren(...story.whyLabel ? [tag(story.whyLabel), ' '] : [], ...withLinks(story.why ?? []));
    setText($('life-sun'), story.trust ? sunNote(sun, builtDay) : '');
    $('life-trust').hidden = !story.trust;

    const upkeep = upkeepStory(shown);
    $('upkeep').hidden = !upkeep;
    if (!upkeep) return;
    setText($('upkeep-when'), upkeep.when);
    setText($('upkeep-say'), upkeep.say);
    $('upkeep-source').replaceChildren(...upkeep.source ? [tag('Assumed'), ' ', ...withLinks(upkeep.source)] : []);
  }

  function writeChecks(check) {
    const along = alongTrackText(check), ahead = lookAheadText(check);
    $('trust-along').hidden = !along;
    $('trust-ahead').hidden = !ahead;
    $('trust-scope').hidden = !along && !ahead;
    $('trust-lost').hidden = Boolean(along || ahead);
    if (along) setText($('trust-along-result'), along);
    if (ahead) setText($('trust-ahead-result'), ahead);
    setText($('wider-test'), along
      ? `As a wider test, I used each satellite's recent drag to work out how far it should have fallen before that. The answer came within 25% of the tracking for ${along}.`
      : "I also ran a wider test, but its results couldn't be loaded.");
  }

  document.addEventListener('pick', async ({ detail: id }) => {
    const sat = shown = byId.get(id) ?? null;
    $('life').hidden = !sat;
    if (!sat) return;
    write(null);
    const [sun, check] = await Promise.all([data.sun(), data.check()]);
    if (shown !== sat) return;                          // another was picked while these were on their way
    write(sun);
    writeChecks(check);
  });
}
