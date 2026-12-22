import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseTableRows,
  encodeTableRows,
  adjustGridSourceMarks,
} from '../../src/slides/table/model.js';
import { reference } from './support.mjs';

test('Pipe and tab separators work beside quotes, LaTeX and CRLF line endings', () => {
  const input = ' Name | Probability | Note\r\nLee\t$P(A|B)$\t"Use | inside"\r\n';
  assert.deepEqual(parseTableRows(input), [
    ['Name', 'Probability', 'Note'],
    ['Lee', '$P(A|B)$', 'Use | inside'],
  ]);
});

test('Cell content survives encoding, including significant whitespace and empty rows', () => {
  const cells = [['"quoted"', 'a\nb', 'a|b', '  한글  '], [''], ['\t', 'x', '', '']];
  assert.deepEqual(parseTableRows(encodeTableRows(cells)), cells);
});

test('Pasting a row then a column moves cell styles and citations together', () => {
  const mark = { start: 0, end: 3, mask: 2 };
  const slide = {
    marks: { cell_1_0: [mark] },
    refs: { cell_1_0: [reference()] },
  };
  const original = [['Name'], ['Lee']];
  const withRow = [['Name'], ['Kim'], ['Lee']];
  const withColumn = [
    ['Rank', 'Name'],
    ['1', 'Kim'],
    ['2', 'Lee'],
  ];
  adjustGridSourceMarks(slide, original, withRow, {});
  adjustGridSourceMarks(slide, withRow, withColumn, {});
  assert.deepEqual(slide, {
    marks: { cell_2_1: [mark] },
    refs: { cell_2_1: [reference()] },
  });
  adjustGridSourceMarks(slide, withColumn, withColumn.slice(0, 2), {});
  assert.deepEqual(Object.keys(slide.refs ?? {}), []);
  assert.deepEqual(Object.keys(slide.marks ?? {}), []);
});
