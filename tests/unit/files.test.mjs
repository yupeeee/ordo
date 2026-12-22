import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog, createSlide } from '../../src/slides/catalog.js';
import { decodeProject, validDraft } from '../../src/files/validation.js';
import { project } from './support.mjs';

const read = (record) => decodeProject(JSON.stringify(record));

test('Project and standalone HTML records preserve slides, formatting and settings', () => {
  const record = project(createSlide('table'), createSlide('equation'));
  const { deck, id, version } = record;
  deck.settings.ratio = '4:3';
  deck.active = 4;
  deck.slides[0].fields.title = '한국어 $x$ & <text>';
  deck.slides[0].marks.title = [{ start: 0, end: 3, mask: 2 }];
  deck.slides[4].headingMode = 'sub:2';
  assert.deepEqual(read(record), record);
  const standalone = { format: 'ordo-slides', version, id, deck };
  assert.deepEqual(read(standalone), standalone);
});

test('Imported projects discard browser-local save targets and revision IDs', () => {
  const input = project();
  const clean = structuredClone(input.deck);
  Object.assign(input.deck, {
    fileTargetId: 'local target',
    fileRevision: 'local revision',
    openedId: 'local ID',
  });
  assert.deepEqual(read(input).deck, clean);
});

test('A shared media record restores both images and rejects missing indices', () => {
  const input = project(createSlide('pair'));
  const fields = input.deck.slides.at(-1).fields;
  fields.image = { name: 'caption.png', media: 0 };
  fields.image2 = { name: 'second.png', media: 0 };
  input.media.push(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  );
  const restored = read(input).deck.slides.at(-1).fields;
  assert.deepEqual(restored.image, {
    name: 'caption.png',
    data: input.media[0],
  });
  assert.deepEqual(restored.image2, {
    name: 'second.png',
    data: input.media[0],
  });
  fields.image2.media = 1;
  assert.throws(() => read(input), /Missing figure/);
});

function assertInvalidDeck(record, message) {
  assert.equal(validDraft(record.deck), false, message);
  assert.throws(() => read(record), /Invalid ordo data/, message);
}

test('The title, outline and one section must stay protected', () => {
  for (const index of [0, 1, 2]) {
    const record = project();
    const slide = record.deck.slides[index];
    delete slide.required;
    assertInvalidDeck(record, 'Unprotected ' + slide.id);
  }
  for (const id of Object.keys(catalog)) {
    const extra = createSlide(id);
    extra.required = true;
    assertInvalidDeck(project(extra), 'Additional protected ' + id);
  }
});

test('The opening title and outline cannot be duplicated', () => {
  for (const id of ['title', 'outline']) {
    assertInvalidDeck(project(createSlide(id)), 'Duplicate ' + id);
  }
});

test('A later section can be the only protected section', () => {
  const record = project(createSlide('text'), createSlide('section'));
  const { slides } = record.deck;
  delete slides[2].required;
  assertInvalidDeck(record, 'Both sections are unprotected');
  slides[4].required = true;
  assert.ok(validDraft(record.deck));
  assert.deepEqual(read(record), record);
});

test('Malformed records fail before opening a presentation', () => {
  for (const mutate of [
    (input) => (input.format = 'unknown'),
    (input) => input.version++,
    (input) => input.deck.version++,
    (input) => (input.id = 'invalid'),
    (input) => (input.deck.slides.at(-1).id = 'unknown'),
    (input) => input.deck.slides.reverse(),
    (input) => (input.deck.settings.ratio = '1:1'),
    (input) => (input.deck.slides.at(-1).figureLayout = 'invalid'),
    (input) =>
      (input.deck.slides.at(-1).fields.image = {
        name: 'test',
        data: 'data:text/plain;base64,YQ==',
      }),
    (input) => (input.deck.slides[2].fields.title = 123),
  ]) {
    const input = project(createSlide('pair'));
    mutate(input);
    assert.throws(() => read(input), /Invalid ordo data/);
  }
});
