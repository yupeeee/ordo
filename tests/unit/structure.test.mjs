import assert from 'node:assert/strict';
import test from 'node:test';
import { createSlide } from '../../src/slides/catalog.js';
import { replaceDeck } from '../../src/deck/model.js';
import {
  deleteSlide,
  deleteSlides,
  insertSlide,
  moveBlock,
  relocateSlides,
} from '../../src/deck/commands.js';
import { buildPositions, derivePositions, positions, resolveHeadings } from '../../src/deck/derive.js';
import { collectPapers, referenceGroups } from '../../src/citations/references.js';
import { project, reference } from './support.mjs';

test('Moving a section keeps its children and updates the outline and subsection numbers', () => {
  const methods = createSlide('section');
  methods.fields.title = 'Methods';
  methods.fields.subs = 'Dataset\nAnalysis';
  const results = createSlide('equation');
  results.headingMode = 'sub:2';
  const { deck } = project(methods, results);
  replaceDeck(deck);
  const slides = deck.slides;
  const opening = slides[2];
  insertSlide(3, createSlide('text'));
  const before = derivePositions(slides, resolveHeadings(slides));
  assert.equal(before.pages[5].d.num, '2.2');
  moveBlock(4, 6, 2);
  assert.equal(slides[2], methods);
  assert.equal(slides[3], results);
  assert.equal(slides[4], opening);
  const after = derivePositions(slides, resolveHeadings(slides));
  assert.deepEqual(
    after.entries.map((item) => item.title),
    ['Methods', 'Your section title'],
  );
  assert.equal(after.pages[3].d.title, 'Analysis');
  assert.equal(after.pages[3].d.num, '1.2');
  assert.equal(deleteSlide(4), false);
  assert.equal(deleteSlide(5), true);
  assert.equal(slides.at(-1), opening);
});

test('Group deletion keeps skipped slides and rejects invalid selections without a partial edit', () => {
  const first = createSlide('text'),
    middle = createSlide('equation'),
    divider = createSlide('section'),
    last = createSlide('statement');
  const { deck } = project(first, middle, divider, last);
  replaceDeck(deck);
  const original = [...deck.slides];
  assert.equal(deleteSlides([deck.slides[2]]), null);
  for (const invalid of [deck.slides[0], divider, first, createSlide('text')]) {
    assert.equal(deleteSlides([first, invalid]), null);
    assert.deepEqual(deck.slides, original);
  }
  assert.equal(deleteSlides([last, first]), 3);
  assert.deepEqual(deck.slides, [...original.slice(0, 3), middle, divider]);
  assert.equal(deleteSlides([divider]), 3);
  assert.equal(deleteSlides([middle]), 2);
  assert.deepEqual(deck.slides, original.slice(0, 3));
});

test('Moving slides from both sides of a divider preserves deck order and updates every heading', () => {
  const first = createSlide('text'),
    divider = createSlide('section'),
    second = createSlide('equation'),
    other = createSlide('statement');
  divider.fields.subs = 'Methods\nResults';
  const { deck } = project(first, divider, second, other);
  replaceDeck(deck);
  buildPositions();
  const target = { section: divider, key: 'sub:2' };
  assert.equal(relocateSlides([second, first], deck.slides.length, target), 5);
  buildPositions();
  assert.deepEqual(deck.slides.slice(3), [divider, other, first, second]);
  for (const slide of [first, second]) {
    assert.equal(positions.get(slide).d.num, '2.2');
    assert.equal(positions.get(slide).d.title, 'Results');
  }
  assert.equal(relocateSlides([first, second], 3, { section: deck.slides[2], key: 'parent' }), 3);
  buildPositions();
  assert.deepEqual(deck.slides.slice(3), [first, second, divider, other]);
  for (const slide of [first, second]) assert.equal(positions.get(slide).d.num, '1');
});

test('A group move rejects invalid or unchanged drops without changing any slide', () => {
  const { deck } = project(createSlide('text'), createSlide('equation'));
  replaceDeck(deck);
  buildPositions();
  const [title, , section, first, second] = deck.slides;
  const target = { section, key: 'parent' };
  const original = structuredClone(deck);
  for (const slides of [[first, title], [first, section], [first, first]]) {
    assert.equal(relocateSlides(slides, 5, target), null);
  }
  assert.equal(relocateSlides([first, second], 2, target), null);
  assert.equal(relocateSlides([first, second], 5, { section, key: 'sub:9' }), null);
  assert.equal(relocateSlides([first, second], 4, target), null);
  assert.deepEqual(deck, original);
  // An unchanged position can still be an intentional heading change.
  assert.equal(relocateSlides([first, second], 5, { section, key: 'sub:1' }), 3);
  assert.equal(first.headingMode, 'sub:1');
  assert.equal(second.headingMode, 'sub:1');
});

test('Numbering skips hidden and unnumbered equations while counting display math in visible fields', () => {
  const hidden = createSlide('equation');
  hidden.eqMode = 'hidden';
  const table = createSlide('table');
  table.fields.rows = 'Inline $x$ | $$P(A|B)$$\n$$a\\notag$$|$$c$$';
  const figures = createSlide('pair');
  figures.fields.caption1 = '$$a$$';
  figures.fields.caption3 = '$$b$$';
  const { deck } = project(hidden, table, figures, createSlide('equation'));
  replaceDeck(deck);
  const headings = resolveHeadings(deck.slides);
  const snapshot = structuredClone(deck);
  const { pages } = derivePositions(deck.slides, headings);
  assert.deepEqual(
    pages.slice(3).map(({ start, total }) => [start, total]),
    [
      [1, 1],
      [1, 2],
      [3, 1],
      [4, 1],
    ],
  );
  assert.deepEqual(deck, snapshot);
});

test('References merge aliases in reading order and skip links in unused figure captions', () => {
  const table = createSlide('table');
  table.fields.rows = 'Lee|Lee';
  const alias = { ...reference(), url: 'https://arxiv.org/pdf/2401.12345v2' };
  table.refs = { cell_0_1: [alias], cell_0_0: [reference()] };
  const pair = createSlide('pair');
  pair.fields.caption3 = 'Lee';
  pair.refs = {
    caption3: [{ ...reference(), url: 'https://arxiv.org/abs/2401.99999' }],
  };
  const { deck } = project(table, pair);
  replaceDeck(deck);
  const papers = collectPapers();
  assert.equal(papers.length, 1);
  assert.deepEqual(
    papers[0].uses.map((use) => use.key),
    ['cell_0_0', 'cell_0_1'],
  );
  assert.deepEqual(referenceGroups(papers), []);
  pair.figureCount = 3;
  pair.figureLayout = '123';
  assert.equal(referenceGroups(collectPapers())[0].entries.length, 2);
  assert.equal(deck.slides.length, 5);
});

test('Reference pages balance entries for each aspect ratio', () => {
  const { deck } = project();
  replaceDeck(deck);
  const papers = Array.from({ length: 10 }, (_, id) => ({ id }));
  const pageSizes = () => referenceGroups(papers).map((group) => group.entries.length);
  assert.deepEqual(pageSizes(), [4, 3, 3]);
  deck.settings.ratio = '4:3';
  assert.deepEqual(pageSizes(), [5, 5]);
  assert.deepEqual(
    referenceGroups(papers).flatMap((group) => group.entries),
    papers,
  );
});
