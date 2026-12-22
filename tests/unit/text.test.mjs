import assert from 'node:assert/strict';
import test from 'node:test';
import { mathPieces, splitOutsideMath } from '../../src/text/math.js';
import {
  adjustMarks,
  sourceMasks,
  runsFor,
  validInlineRefs,
  validMarks,
} from '../../src/text/ranges.js';
import { paperKey } from '../../src/citations/identity.js';
import { reference } from './support.mjs';

test('LaTeX keeps original source offsets for inline and multiline display expressions', () => {
  const source = '비용 \\$5. Let $ x $ be\n$$x = a\n+ b$$.';
  const parts = mathPieces(source);
  assert.deepEqual(
    parts.filter((piece) => piece.mode),
    [
      { raw: '$ x $', mode: 'inline', tex: 'x' },
      { raw: '$$x = a\n+ b$$', mode: 'display', tex: 'x = a\n+ b' },
    ],
  );
  assert.equal(parts.map((piece) => piece.raw).join(''), source);
  assert.deepEqual(splitOutsideMath(source, /\n/), ['비용 \\$5. Let $ x $ be', '$$x = a\n+ b$$.']);
});

test('A price range, an unfinished equation and an escaped dollar stay literal', () => {
  for (const raw of ['$10 and $20', 'Open $x', 'Cost \\$4', '$a\nb$']) {
    assert.deepEqual(mathPieces(raw), [{ raw }]);
  }
});

test('Overlapping emphasis styles round-trip as disjoint runs, including cropped fields', () => {
  const text = 'abcd한글';
  const masks = Uint8Array.of(0, 1, 3, 3, 31, 0);
  const ranges = runsFor(masks);
  assert.deepEqual(ranges, [
    { start: 1, end: 2, mask: 1 },
    { start: 2, end: 4, mask: 3 },
    { start: 4, end: 5, mask: 31 },
  ]);
  assert.deepEqual(sourceMasks(text, ranges), masks);
  assert.deepEqual(sourceMasks(text.slice(3, 5), ranges, 3), masks.slice(3, 5));
  assert.ok(validMarks({ marks: { body: ranges } }));
  assert.equal(validMarks({ marks: { body: [ranges[0], ranges[0]] } }), false);
  assert.equal(validMarks({ marks: { body: [{ ...ranges[0], mask: 32 }] } }), false);
});

test('Inserting inside a style run inherits only styles shared on both sides', () => {
  const slide = {
    marks: {
      body: [
        { start: 0, end: 1, mask: 3 },
        { start: 1, end: 2, mask: 5 },
      ],
    },
  };
  adjustMarks(slide, 'body', 'AB', 'AxB');
  assert.deepEqual(sourceMasks('AxB', slide.marks.body), Uint8Array.of(3, 1, 5));
  adjustMarks(slide, 'body', 'AxB', 'Entirely new content');
  assert.equal(slide.marks, undefined);
});

test('An edit before a citation moves both ranges. Editing the label removes its link', () => {
  const slide = {
    marks: { body: [{ start: 0, end: 3, mask: 5 }] },
    refs: { body: [reference()] },
  };
  adjustMarks(slide, 'body', 'Lee', 'See Lee');
  assert.deepEqual(slide.marks.body, [{ start: 4, end: 7, mask: 5 }]);
  assert.deepEqual(slide.refs.body, [reference(4)]);
  adjustMarks(slide, 'body', 'See Lee', 'See Lei');
  assert.equal(slide.refs, undefined);
  assert.deepEqual(slide.marks.body, [{ start: 4, end: 7, mask: 5 }]);
});

test('Inline citations require well-formed metadata and non-overlapping labels', () => {
  const valid = (list) => validInlineRefs({ refs: { body: list } });
  assert.ok(valid([reference(), reference(3)]));
  assert.equal(valid([reference(), reference(2)]), false);
  for (const change of [
    { url: 'file:///draft' },
    { label: ' ' },
    { authors: [42] },
    { state: 'pending' },
  ]) {
    assert.equal(valid([{ ...reference(), ...change }]), false);
  }
});

test('An arXiv abstract, versioned PDF and equivalent DOI have a single paper identity', () => {
  for (const url of [
    'arXiv:2401.12345v3',
    'https://arxiv.org/pdf/2401.12345v2.pdf#page=7',
    'doi:10.48550/arXiv.2401.12345',
  ]) {
    assert.equal(paperKey(url), 'arxiv:2401.12345');
  }
});

test('OpenReview forum and PDF links share the exact case-sensitive submission ID', () => {
  const key = paperKey('https://openreview.net/forum?id=Ab_cd3');
  assert.equal(key, 'openreview:Ab_cd3');
  assert.equal(key, paperKey('https://openreview.net/pdf?id=Ab_cd3'));
  assert.notEqual(key, paperKey('https://openreview.net/pdf?id=ab_cd3'));
  assert.notEqual(key, paperKey('https://openreview.net/pdf?id=Ab_cd3&id=XYZ678'));
});

test('Unknown sources retain meaningful URL differences while ignoring tracking parameters', () => {
  const key = paperKey('https://example.org/a?paper=2');
  assert.equal(key, paperKey('https://example.org/a?utm_campaign=talk&paper=2#page=2'));
  assert.notEqual(key, paperKey('https://example.org/a?paper=3'));
});
