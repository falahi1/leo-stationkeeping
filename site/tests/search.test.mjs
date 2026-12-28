import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inOrder, search, startSuggestions, swapSuggestion } from '../js/search.js';

const sat = (name, family, kind) => ({ id: name, name, family, kind });
const list = inOrder([sat('NUSAT-26', 'ÑuSat', 'Earth imaging'), sat('NUSAT-3', 'ÑuSat', 'Earth imaging'), sat('BADR-4', 'GEO', 'TV and data'),
  sat('Hubble', 'Well known', 'Science'), sat('GOES-19', 'Higher', 'Weather'), sat('GPS 11', 'GPS', 'Navigation'), sat('ISS', 'Well known', 'Space stations'),
  sat('FLOCK 4H-5', 'Dove', 'Earth imaging'), sat('James Webb', 'Higher', 'Science'), sat('GPS 2', 'GPS', 'Navigation'), sat('Lemur Andis', 'LEMUR', 'Weather')]);
const names = groups => groups.map(g => [g.heading, ...g.satellites.map(s => s.name)]);
const everything = new Set(list.map(s => s.id));

test('the famous ones come first, in a chosen order, and numbers count as numbers', () => {
  assert.deepEqual(list.map(s => s.name), ['ISS', 'Hubble', 'James Webb', 'GOES-19', 'NUSAT-3', 'NUSAT-26', 'FLOCK 4H-5', 'Lemur Andis', 'GPS 2', 'GPS 11', 'BADR-4']);
});

test('finds names, other names, families and purposes', () => {
  const found = text => search(list, text, everything).flatMap(g => g.satellites.map(s => s.name));
  assert.deepEqual(found('nusat'), ['NUSAT-3', 'NUSAT-26']);
  assert.deepEqual(found('ñusat-26'), ['NUSAT-26']);
  assert.deepEqual(found('  Space TELESCOPE '), ['Hubble', 'James Webb']);
  assert.deepEqual(found('international'), ['ISS']);
  assert.deepEqual(found('dove'), ['FLOCK 4H-5']);
  assert.deepEqual(found('weather'), ['GOES-19', 'Lemur Andis']);
  assert.deepEqual(found('zzz'), []);
});

test('satellites that are not on the globe come last, under their own heading', () => {
  const shown = new Set(['ISS', 'NUSAT-26', 'NUSAT-3']);
  assert.deepEqual(names(search(list, 's', shown)).map(g => g[0]), ['Well known', 'ÑuSat: small Earth cameras', 'Not on the globe right now']);
  assert.deepEqual(names(search(list, '', shown)), [['Well known', 'ISS'], ['ÑuSat: small Earth cameras', 'NUSAT-3', 'NUSAT-26']]);
  assert.deepEqual(search(list, '', new Set()), []);
});

const all = ['ISS', 'Hubble', 'James Webb', 'GPS 11', 'Tiangong', 'GOES-19', 'NUSAT-26', 'Chandra', 'Astra 2E', 'Landsat 9'];

test('a picked suggestion gives its place to the next in line', () => {
  let state = startSuggestions(all);
  assert.deepEqual(state.shown, ['ISS', 'Hubble', 'James Webb', 'GPS 11']);
  state = swapSuggestion(state, 'ISS');
  assert.deepEqual(state.shown, ['Tiangong', 'Hubble', 'James Webb', 'GPS 11']);
  state = swapSuggestion(state, 'Hubble');              // the ISS is free again, and goes first
  assert.deepEqual(state.shown, ['Tiangong', 'ISS', 'James Webb', 'GPS 11']);
  state = swapSuggestion(state, 'BADR-4');              // not a suggestion: nothing moves
  assert.deepEqual(state.shown, ['Tiangong', 'ISS', 'James Webb', 'GPS 11']);
  assert.ok(state.waiting.includes('Hubble'));
});

test('the picked one is never suggested, whatever is picked', () => {
  let state = startSuggestions(all);
  for (const name of [...all, ...all.toReversed(), 'ISS', 'ISS', 'GPS 11']) {
    state = swapSuggestion(state, name);
    assert.ok(!state.shown.includes(name) && new Set(state.shown).size === 4, `${name}: ${state.shown}`);
  }
});

test('satellites that have come down are not suggested', () => {
  assert.deepEqual(startSuggestions(all.filter(n => n !== 'Hubble')).shown, ['ISS', 'James Webb', 'GPS 11', 'Tiangong']);
  const few = swapSuggestion(startSuggestions(['ISS', 'Hubble']), 'ISS');
  assert.deepEqual(few.shown, ['Hubble']);
});
