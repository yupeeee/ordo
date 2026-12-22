import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeSlides, encodeSlides } from '../../src/files/clipboard.js';
import { validDraft } from '../../src/files/validation.js';
import { createSlide, order } from '../../src/slides/catalog.js';
import { project, reference } from './support.mjs';

test('Every content layout round-trips as an independent slide with its editable data', () => {
  const slides = order.map(createSlide);
  const table = slides.find((s) => s.id === 'table');
  table.fields.rows = 'Lee\t2026';
  table.grid = { source: table.fields.rows, cells: [['Lee', '2026']], hidden: { '1:1': 'detail' } };
  table.marks = { cell_0_0: [{ start: 0, end: 3, mask: 3 }] };
  table.refs = { cell_0_0: [reference()] };
  const figures = slides.find((s) => s.id === 'pair');
  figures.fields.image2 = { name: '그림.png', data: 'data:image/png;base64,YWJj' };
  figures.figureChoices = { 3: '1/23' };
  for (const slide of slides) {
    const [copy] = decodeSlides(encodeSlides([slide]));
    assert.deepEqual(copy, slide);
    assert.notEqual(copy.fields, slide.fields);
    assert.ok(validDraft(project(copy).deck));
  }
  const [copy] = decodeSlides(encodeSlides([table]));
  copy.grid.cells[0][0] = 'New';
  copy.refs.cell_0_0[0].title = 'Changed';
  assert.equal(table.grid.cells[0][0], 'Lee');
  assert.equal(table.refs.cell_0_0[0].title, 'A study');
});

test('Section copies carry subsection choices without source locks, keys or previous headings', () => {
  const section = project().deck.slides[2];
  section.sectionKey = 'source-key';
  const slide = createSlide('columns');
  slide.headingMode = 'sub:2';
  slide.headingLinks = { previous: { key: 'parent', title: 'Old heading' } };
  slide.lastHeading = 'Old heading';
  const raw = encodeSlides([section, slide]);
  assert.doesNotMatch(raw, /Old heading|source-key|required/);
  const copies = decodeSlides(raw);
  assert.equal(copies[1].headingMode, 'sub:2');
  assert.ok(validDraft(project(...copies).deck));
});

test('Clipboard validation rejects unsupported, malformed and mixed slide records', () => {
  const slide = createSlide('text');
  const record = JSON.parse(encodeSlides([slide]));
  for (const slides of [
    [],
    [null],
    [createSlide('outline')],
    [slide, slide],
    [createSlide('section'), createSlide('title')],
    [{ ...slide, id: 'unknown' }],
    [{ ...slide, pointCount: 0 }],
    [{ ...slide, marks: { h1: [{ start: 0, end: 1, mask: -1 }] } }],
  ]) {
    assert.throws(() => decodeSlides(JSON.stringify({ ...record, slides })));
  }
  assert.throws(() => decodeSlides(JSON.stringify({ ...record, version: -1 })));
  assert.throws(() => decodeSlides(JSON.stringify(project())));
  const invalid = encodeSlides([slide]).replace('"fields":', '"constructor":{}, "fields":');
  assert.throws(() => decodeSlides(invalid));
});
