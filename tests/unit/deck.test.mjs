import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseSource } from '../../src/deck/headings.js';
import { accents, starter } from '../../src/deck/model.js';
import { catalog, createSlide, order } from '../../src/slides/catalog.js';
import { validDraft } from '../../src/files/validation.js';
import { project } from './support.mjs';

const layouts = ['text', 'columns', 'statement', 'equation', 'table', 'figure', 'pair'];

test('The registry contains three structural slides and seven content layouts', () => {
  assert.deepEqual(Object.keys(catalog), ['title', 'outline', 'section', ...layouts]);
  assert.deepEqual(order, layouts);
  assert.deepEqual(
    order.map((id) => catalog[id].name),
    ['List', 'Columns', 'Statement', 'Equation', 'Table', 'Figure with text', 'Figure grid'],
  );
  const { deck } = project(...layouts.map(createSlide));
  assert.ok(validDraft(deck));
  const pair = deck.slides.find((slide) => slide.id === 'pair');
  assert.equal(pair.figureCount, 2);
  assert.equal(pair.figureLayout, '12');
  for (const id of ['text', 'columns']) {
    assert.equal(createSlide(id).pointCount, 2);
  }
});

test('New decks have independent fields and three protected starter slides', () => {
  const deck = starter();
  assert.equal(deck.version, 5);
  assert.equal(deck.active, 0);
  assert.deepEqual(deck.settings, {
    ratio: '16:9',
    footer: '',
    pages: true,
    hideTitle: true,
    accent: 'Cherry',
  });
  assert.deepEqual(
    deck.slides.map((slide) => slide.id),
    ['title', 'outline', 'section'],
  );
  assert.ok(deck.slides.every((slide) => slide.required));
  assert.equal(deck.slides[2].fields.subs, 'First subsection\nSecond subsection');
  assert.equal(createSlide('section').fields.subs, '');
  deck.slides[2].fields.title = 'Changed';
  assert.equal(starter().slides[2].fields.title, 'Your section title');
});

test('The starter title has two independent, editable styles and generic contact details', () => {
  const cover = starter().slides[0];
  assert.deepEqual(cover.fields, {
    title: 'Write your title here',
    name: 'Your name here',
    affiliation: 'Your affiliation here',
    email: 'your@email.here',
  });
  const selections = (slide) =>
    slide.marks.title.map(({ start, end, mask }) => [slide.fields.title.slice(start, end), mask]);
  const expected = [
    ['title', 1],
    ['here', 2],
  ];
  assert.deepEqual(selections(cover), expected);
  cover.marks.title[0].mask = 2;
  cover.fields.name = '';
  assert.deepEqual(selections(starter().slides[0]), expected);
  assert.equal(starter().slides[0].fields.name, 'Your name here');
});

test('Cherry and Electric blue use the expected colors and every accent is valid', () => {
  assert.equal(accents.Cherry.toLowerCase(), '#d90b40');
  assert.equal(accents['Electric blue'].toLowerCase(), '#0036ff');
  for (const accent of Object.keys(accents)) {
    const deck = starter();
    deck.settings.accent = accent;
    assert.ok(validDraft(deck), accent);
  }
});

test('Invalid selections and inconsistent dynamic lists are rejected', () => {
  const { deck } = project(createSlide('columns'));
  assert.equal(validDraft({ ...deck, active: deck.slides.length }), false);
  deck.slides.at(-1).pointCount = 100;
  assert.equal(validDraft(deck), false);
});

function section(...headings) {
  return {
    key: 's1',
    items: [
      { key: 'parent', title: 'Methods' },
      ...headings.map((title, i) => ({ key: 'sub:' + (i + 1), title })),
    ],
  };
}

test('A linked slide follows its heading through reordering and renaming', () => {
  const slide = { headingMode: 'sub:2' };
  assert.equal(chooseSource(slide, section('Data', 'Analysis')).title, 'Analysis');
  assert.equal(chooseSource(slide, section('Analysis', 'Data')).key, 'sub:1');
  assert.equal(chooseSource(slide, section('Results', 'Data')).title, 'Results');
  assert.deepEqual(slide.headingLinks.s1, { key: 'sub:1', title: 'Results' });
  assert.equal(chooseSource(slide, section()).key, 'parent');
});

test('Repeated headings preserve the linked occurrence when the key still matches', () => {
  const slide = { headingLinks: { s1: { key: 'sub:2', title: 'Data' } } };
  assert.equal(chooseSource(slide, section('Data', 'Data')).key, 'sub:2');
  assert.equal(chooseSource(slide, null), null);
});

test('Renaming a heading cannot switch between a section and its namesake subsection', () => {
  const parent = { headingMode: 'parent' };
  const child = { headingMode: 'sub:1' };
  const before = section('Methods');
  chooseSource(parent, before);
  chooseSource(child, before);
  const renamed = section('Methods');
  renamed.items[0].title = 'Approach';
  assert.equal(chooseSource(parent, renamed).title, 'Approach');
  assert.equal(chooseSource(child, section('Data')).title, 'Data');
});
