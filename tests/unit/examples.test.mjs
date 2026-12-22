import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { buildPositions, positions } from '../../src/deck/derive.js';
import { replaceDeck, starter } from '../../src/deck/model.js';
import { copyDraft } from '../../src/editor/history.js';
import { setLanguage } from '../../src/editor/language.js';
import { decodeProject, validDraft } from '../../src/files/validation.js';
import { createSlide, order } from '../../src/slides/catalog.js';
import { isExample, localizeExamples } from '../../src/slides/examples.js';
import { project } from './support.mjs';

afterEach(() => setLanguage('en'));

test('The same registered layouts produce Korean examples and round-trip to English', () => {
  const english = project(...order.map(createSlide)).deck;
  setLanguage('ko');
  const deck = project(...order.map(createSlide)).deck;
  assert.ok(validDraft(deck));
  const fields = (id) => deck.slides.find((slide) => slide.id === id).fields;
  const cover = deck.slides[0];
  assert.deepEqual(
    cover.marks.title.map(({ start, end, mask }) => [cover.fields.title.slice(start, end), mask]),
    [['제목', 1], ['입력하세요', 2]],
  );
  assert.equal(fields('section').subs, '첫 번째 하위 섹션\n두 번째 하위 섹션');
  assert.equal(fields('text').h1, '첫 번째 요점');
  assert.equal(fields('columns').h2, '대안 2');
  assert.match(fields('statement').body, /청중/);
  assert.match(fields('equation').body, /수식/);
  assert.equal(fields('equation').formula, english.slides.find((s) => s.id === 'equation').fields.formula);
  assert.match(fields('table').rows, /그룹 A/);
  assert.equal(fields('figure').h1, '핵심 메시지');
  assert.equal(fields('pair').caption4, '그림 4 설명');
  setLanguage('en');
  localizeExamples(deck.slides);
  assert.deepEqual(deck, english);
});

test('History remembers untouched examples while loaded projects, annotations and edits stay put', () => {
  const record = project(createSlide('text'), createSlide('table'));
  const restored = decodeProject(JSON.stringify(record)).deck;
  const { slides } = record.deck;
  const snapshot = copyDraft(record.deck);
  delete slides[0].marks;
  slides[0].fields.name = 'Lee';
  slides[3].fields.h1 = '';
  slides[4].marks = { cell_0_0: [{ start: 0, end: 5, mask: 1 }] };
  setLanguage('ko');
  localizeExamples(slides);
  assert.equal(slides[0].fields.title, 'Write your title here');
  assert.equal(slides[0].fields.name, 'Lee');
  assert.equal(slides[0].fields.affiliation, '소속 기관');
  assert.equal(slides[3].fields.h1, '');
  assert.equal(slides[3].fields.h2, '두 번째 요점');
  assert.equal(slides[4].fields.rows, restored.slides[4].fields.rows);
  localizeExamples(snapshot.slides);
  assert.equal(snapshot.slides[0].fields.title, '발표 제목을 입력하세요');
  assert.ok(isExample(snapshot.slides[3], 'h1'));
  const saved = JSON.stringify(restored);
  localizeExamples(restored.slides);
  assert.equal(JSON.stringify(restored), saved);
});

test('A matching custom heading cannot capture a link when the example changes language', () => {
  const deck = starter();
  const content = createSlide('text');
  deck.slides.push(content);
  deck.slides[2].fields.title = 'First subsection';
  content.headingMode = 'sub:1';
  replaceDeck(deck);
  buildPositions();
  setLanguage('ko');
  localizeExamples(deck.slides);
  buildPositions();
  assert.equal(positions.get(content).selected.key, 'sub:1');
  assert.equal(positions.get(content).selected.title, '첫 번째 하위 섹션');
  assert.equal(deck.slides[2].fields.title, 'First subsection');
});
