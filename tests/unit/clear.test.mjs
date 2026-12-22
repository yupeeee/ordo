import assert from 'node:assert/strict';
import test from 'node:test';
import { canClearSlide, clearedSlide } from '../../src/deck/clear.js';
import { decodeProject, validDraft } from '../../src/files/validation.js';
import { createSlide, order } from '../../src/slides/catalog.js';
import { parseTableRows, tableData } from '../../src/slides/table/model.js';
import { project, reference } from './support.mjs';

test('The cover and every content layout clear once and round-trip as valid slides', () => {
  const record = project(...order.map(createSlide));
  const { slides } = record.deck;
  for (const [index, slide] of slides.entries()) {
    if (slide.id === 'section' || slide.id === 'outline') continue;
    const before = structuredClone(slide);
    assert.equal(canClearSlide(slide), true, slide.id);
    const blank = clearedSlide(slide);
    assert.deepEqual(slide, before);
    assert.equal(canClearSlide(blank), false, slide.id);
    assert.equal(clearedSlide(blank), null);
    for (const [key, value] of Object.entries(blank.fields)) {
      if (slide.id === 'table' && key === 'rows') continue;
      const inherited = slide.id !== 'title' && ['num', 'title'].includes(key);
      assert.equal(value, inherited ? slide.fields[key] : '', slide.id + '.' + key);
    }
    slides[index] = blank;
  }
  assert.equal(slides[0].required, true);
  assert.equal(slides[0].marks, undefined);
  assert.ok(validDraft(record.deck));
  assert.deepEqual(decodeProject(JSON.stringify(record)), record);
});

test('Shared structure and generated pages never offer slide clearing', () => {
  for (const slide of [
    createSlide('section'),
    createSlide('outline'),
    { id: 'references', fields: { body: 'Paper' } },
    null,
  ]) {
    assert.equal(canClearSlide(slide), false);
    assert.equal(clearedSlide(slide), null);
  }
});

test('Clearing preserves linked headings and numbering but removes custom equation content', () => {
  const slide = createSlide('equation');
  slide.eqMode = 'custom';
  slide.fields.tag = '(A)';
  slide.headingMode = 'sub:1';
  slide.headingLinks = { s1: { key: 'sub:1', title: 'Results' } };
  const blank = clearedSlide(slide);
  assert.equal(blank.fields.tag, '');
  assert.equal(blank.eqMode, 'custom');
  assert.equal(blank.headingMode, 'sub:1');
  assert.deepEqual(blank.headingLinks, slide.headingLinks);
  assert.notEqual(blank.headingLinks.s1, slide.headingLinks.s1);
});

test('Clearing a list removes inline references and formatting while preserving added rows', () => {
  const slide = createSlide('text');
  slide.pointCount = 3;
  slide.fields.h3 = 'Lee';
  slide.fields.p3 = 'Lee found an effect';
  slide.marks = { p3: [{ start: 0, end: 3, mask: 1 }] };
  slide.refs = { p3: [reference()] };
  const blank = clearedSlide(slide);
  assert.equal(blank.pointCount, 3);
  assert.equal(blank.fields.h3, '');
  assert.equal(blank.fields.p3, '');
  assert.equal(blank.marks, undefined);
  assert.equal(blank.refs, undefined);
  assert.deepEqual(slide.refs.p3, [reference()]);
});

test('Hidden figures clear without changing figure arrangement or bringing back labels', () => {
  const pair = createSlide('pair');
  pair.figureCount = 3;
  pair.figureLayout = '1/23';
  pair.figureChoices = { 4: '1234' };
  pair.fields.image4 = { name: 'hidden.png', data: 'data:image/png;base64,AAAA' };
  const blank = clearedSlide(pair);
  assert.equal(blank.fields.image4, '');
  assert.equal(blank.fields.caption4, '');
  assert.equal(blank.fields.label4, '');
  assert.equal(blank.autoFirstLabel, false);
  assert.equal(blank.figureCount, 3);
  assert.equal(blank.figureLayout, '1/23');
  assert.deepEqual(blank.figureChoices, pair.figureChoices);
  const single = createSlide('figure');
  single.figureSide = 'right';
  assert.equal(clearedSlide(single).figureSide, 'right');
});

test('Table dimensions survive clearing a resized grid, a single column and quoted cells', () => {
  for (const source of ['A|B\n1|2', 'A\nB\nC', '"A|B"|"C\nD"\nE|F', 'Header\n1|2|3']) {
    const table = createSlide('table');
    table.fields.rows = source;
    const cells = tableData(table);
    table.grid = { source, cells, hidden: { '5,4': 'Hidden value' } };
    table.refs = { cell_5_4: [reference()] };
    const blank = clearedSlide(table);
    const expected = cells.map((row) => row.map(() => ''));
    assert.deepEqual(tableData(blank), expected);
    assert.deepEqual(parseTableRows(blank.fields.rows), expected);
    assert.equal(blank.fields.caption, '');
    assert.deepEqual(blank.grid.hidden, {});
    assert.ok(!blank.refs);
    assert.equal(canClearSlide(blank), false);
    blank.grid.hidden['5,4'] = 'Hidden only';
    assert.equal(canClearSlide(blank), true);
    assert.deepEqual(clearedSlide(blank).grid.hidden, {});
  }
});
