// The search box, the four suggestions, the orbit boxes and "More filters".
import { shortHeight } from './describe.js';
import { $, el, setText, still, svg } from './dom.js';
import { activeCount, applyFilters, newFilters, sentence, zoomForOrbits } from './filters.js';
import { inOrder, search, startSuggestions, swapSuggestion } from './search.js';
import { OWNERS } from './words.js';

const ORBITS = [['LEO', 'Low Earth orbit'], ['MEO', 'Medium Earth orbit'], ['GEO', 'Geosynchronous orbit'], ['Far out', 'Far out']];
const KINDS = ['Earth imaging', 'Weather', 'TV and data', 'Navigation', 'Science', 'Space stations', 'Early warning', 'Watching satellites', 'Tech tests'];

const heightMark = () => svg('svg', { viewBox: '0 0 24 14', role: 'img', 'aria-label': 'has a height history' }, svg('path', { d: 'M1 3l6 4V3l7 5V4l9 7' }));

/**
 * hasPlace(id) is false for one that can't be put on the globe; distanceOf(id) is how far away it is now.
 * onPick(fn): fn(id) is called when the visitor picks one.  setPicked(satellite or null) shows what was
 * picked, however it was.
 */
export function createPicker({ satellites, globe, hasPlace, distanceOf, beforeOrbits }) {
  const ordered = inOrder(satellites), byName = new Map(satellites.map(s => [s.name, s])), listeners = [];
  const filters = newFilters();
  let found, picked = null, lent = null;
  const choose = id => listeners.forEach(fn => fn(id));

  // --- search: a combobox whose list never takes the focus ---
  const input = $('search'), results = $('results'), options = $('options');
  let active = -1;

  function showResults() {
    const text = input.value.trim(), groups = search(ordered, text, found.shown);
    options.replaceChildren(...groups.map(({ heading, satellites: listed }, i) =>
      el('div', { role: 'group', 'aria-labelledby': `heading-${i}` }, el('b', { id: `heading-${i}`, role: 'presentation' }, heading), ...listed.map(option))));
    const note = groups.length ? [...text ? [] : ['Showing your filters. Type to search everything.', el('br')], heightMark(), ' has a height history']
      : [text ? 'No match. Try Hubble, ISS or NUSAT.' : 'Nothing matches your filters. Type to search everything.'];
    $('results-note').replaceChildren(...note);
    results.hidden = false;
    results.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }
  const option = s => el('div', { class: 'option', role: 'option', id: `option-${s.id}`, 'data-id': s.id, 'aria-selected': s === picked },
    el('span', { class: 'name' }, s.name), ...s.has_history ? [heightMark()] : [], el('span', { class: 'height' }, shortHeight(s, distanceOf(s.id))));
  function hideResults() {
    results.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function take(id) {
    input.value = '';
    hideResults();
    input.blur();
    choose(id);
  }
  function moveTo(next) {
    const list = [...options.querySelectorAll('.option')];
    if (!list.length) return;
    list[active]?.classList.remove('active');
    active = (next + list.length) % list.length;
    list[active].classList.add('active');
    list[active].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', list[active].id);
  }
  input.onfocus = input.onclick = () => { if (results.hidden) showResults(); };
  input.oninput = showResults;
  input.onblur = hideResults;
  results.onpointerdown = results.onmousedown = event => event.preventDefault();        // keeps the focus in the box
  results.onclick = event => {
    const chosen = event.target.closest('.option');
    if (chosen) take(chosen.dataset.id);
  };
  input.onkeydown = event => {
    if (event.key === 'Escape') hideResults();
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.hidden) showResults();
      else moveTo(event.key === 'ArrowDown' ? active + 1 : active < 0 ? -1 : active - 1);
    } else if (event.key === 'Enter' && !results.hidden) {
      const list = options.querySelectorAll('.option');
      if (list.length) take(list[Math.max(0, active)].dataset.id);
    }
  };

  // --- suggestions ---
  let suggestions = startSuggestions([...byName.keys()]);
  const buttons = suggestions.shown.map(() => el('button', { type: 'button' }));
  buttons.forEach((button, i) => { button.onclick = () => choose(byName.get(suggestions.shown[i]).id); });
  $('suggestions').replaceChildren(...buttons);
  function showSuggestions() {
    buttons.forEach((button, i) => {
      const name = suggestions.shown[i], text = name === 'GPS 11' ? 'GPS' : name;
      button.hidden = !name;
      if (!name || button.textContent === text) return;
      const swapped = button.textContent !== '';
      button.textContent = text;
      if (swapped && !still) button.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, easing: 'ease-out' });
    });
  }

  // --- filters ---
  const tick = (label, title, onchange) => {
    const box = el('input', { type: 'checkbox', 'aria-label': title }), number = el('small');
    box.onchange = () => onchange(box.checked);
    return { box, number, label: el('label', { title }, box, el('span', {}, label), number) };
  };
  const orbitTicks = ORBITS.map(([label, title], k) => tick(label, title, on => tickOrbit(k, on)));
  $('orbits').replaceChildren(...orbitTicks.map(t => t.label));
  const kindTicks = KINDS.map(kind => tick(kind, undefined, on => {
    filters.kinds[on ? 'add' : 'delete'](kind);
    apply();
  }));
  $('kinds').replaceChildren(...kindTicks.map(t => t.label));

  const owners = new Set(satellites.map(s => s.owner).filter(Boolean)), nameOf = code => OWNERS[code] ?? code;
  $('owner').append(...[...owners].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en'))
    .map(code => el('option', { value: code }, `${nameOf(code)} (${satellites.filter(s => s.owner === code).length})`)));

  const fields = { operator: 'operator', owner: 'owner', launched: 'launched', 'with-history': 'history', 'with-lifts': 'lifted' };
  for (const [id, field] of Object.entries(fields)) {
    const control = $(id);
    control.onchange = () => {
      filters[field] = control.type === 'checkbox' ? control.checked : control.value;
      apply();
    };
  }

  function apply() {
    found = applyFilters(satellites, filters, hasPlace);
    orbitTicks.forEach(({ box, number }, k) => { box.checked = filters.orbits.has(k); setText(number, `${found.perOrbit[k]}`); });
    kindTicks.forEach(({ number }, i) => setText(number, `${found.perKind.get(KINDS[i]) ?? 0}`));
    const set = activeCount(filters);
    setText($('more-filters'), set ? `More filters (${set})` : 'More filters');
    $('clear-filters').disabled = !set;
    showSentence();
    globe.show(found.shown, filters.orbits);
    if (!results.hidden) showResults();
  }
  function showSentence() {
    const staying = picked && !found.shown.has(picked.id) && !globe.failed && distanceOf(picked.id) !== null;
    const { text, offer } = sentence(filters.orbits, found.perOrbit, staying ? picked.name : null);
    if ($('shown').textContent === [text, offer?.[1]].filter(Boolean).join(' ')) return;
    const button = offer && el('button', { type: 'button' }, offer[1]);
    if (button) button.onclick = offer[0] === 'widen' ? widen : clear;
    $('shown').replaceChildren(text, ...button ? [' ', button] : []);
  }
  function widen() {
    lent = null;
    found.perOrbit.forEach((n, k) => filters.orbits[n ? 'add' : 'delete'](k));
    apply();
    if (filters.orbits.size) globe.zoomAndFollow(globe.fits[Math.max(...filters.orbits)]);
    $('more-filters').focus();                          // the button that was pressed has gone
  }
  function clear() {
    Object.assign(filters, newFilters(), { orbits: filters.orbits });
    for (const { box } of kindTicks) box.checked = false;
    for (const id of Object.keys(fields)) $(id).type === 'checkbox' ? $(id).checked = false : $(id).value = '';
    apply();
    $('more-filters').focus();
  }
  $('clear-filters').onclick = clear;

  function tickOrbit(k, on) {
    beforeOrbits();
    if (k === lent) lent = null;
    filters.orbits[on ? 'add' : 'delete'](k);
    apply();
    const zoom = zoomForOrbits({ orbits: filters.orbits, changed: k, zoom: globe.zoomTo, fits: globe.fits });
    if (zoom !== null) globe.zoomAndFollow(zoom);
  }

  const panel = $('filter-panel'), more = $('more-filters');
  const openPanel = open => { panel.hidden = !open; more.setAttribute('aria-expanded', open); };
  more.onclick = () => openPanel(panel.hidden);
  $('filters').onkeydown = event => {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.stopPropagation();
    openPanel(false);
    more.focus();
  };
  addEventListener('pointerdown', event => { if (!panel.hidden && !event.target.closest('#filters')) openPanel(false); });
  addEventListener('click', event => { if (!panel.hidden && event.target.closest('#info-button')) openPanel(false); });

  input.placeholder = `Search all ${satellites.length} satellites`;
  input.disabled = false;
  $('filters').hidden = false;
  apply();
  showSuggestions();

  return {
    onPick(fn) { listeners.push(fn); },
    setPicked(satellite) {
      picked = satellite;
      suggestions = swapSuggestion(suggestions, picked?.name);
      showSuggestions();
      // An orbit that isn't ticked is ticked for as long as its satellite is picked.
      if (lent !== null && lent !== picked?.group) {
        filters.orbits.delete(lent);
        lent = null;
      }
      if (picked && hasPlace(picked.id) && !filters.orbits.has(picked.group)) {
        filters.orbits.add(picked.group);
        lent = picked.group;
      }
      apply();
    },
    refresh: apply,
    focusSuggestions() { buttons[0]?.focus({ preventScroll: true }); },
  };
}
