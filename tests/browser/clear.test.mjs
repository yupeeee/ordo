import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  add,
  download,
  load,
  readProject,
  ready,
  settled,
  setupEditor,
  slide,
  target,
} from './support.mjs';

const openEditor = setupEditor();

test('Clear all on Title is a single reversible edit distinct from typing', async (t) => {
  const { page } = await openEditor(t);
  const clear = page.locator('#clearSlide');
  const name = page.locator('#fields [data-key=name]');
  assert.equal(await clear.innerText(), 'Clear all');
  await page.click('#emphasisTab');
  assert.ok(await clear.isHidden());
  await page.click('#contentTab');
  await name.fill('A speaker');
  await clear.press('Enter');
  assert.ok(await clear.isDisabled());
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'title');
  assert.equal(await page.textContent('#emphasisCount'), '0');
  assert.equal(await page.textContent('#preview'), '');
  assert.equal(await page.textContent('#slideCount'), '3');
  assert.equal(await page.textContent('#toastMessage'), 'Slide 1 cleared');
  await page.click('#toastUndo');
  assert.equal(await name.inputValue(), 'A speaker');
  assert.equal(await page.textContent('#emphasisCount'), '2');
  await page.click('#redo');
  assert.equal(await name.inputValue(), '');
  assert.ok(await clear.isDisabled());
  await page.keyboard.press('Control+z');
  assert.equal(await name.inputValue(), 'A speaker');
  await clear.click();
  await name.fill('New speaker');
  assert.ok(await clear.isEnabled());
  assert.ok(await page.isHidden('#toastUndo'), 'A new edit must invalidate the quick undo');
  await page.click('#undo');
  assert.equal(await name.inputValue(), '');
  await page.click('#undo');
  assert.equal(await name.inputValue(), 'A speaker');
});

test('Structural selections are protected and linked slide content clears independently', async (t) => {
  const { page, temp } = await openEditor(t);
  for (const index of [1, 2]) {
    await slide(page, index).click();
    assert.ok(await page.isHidden('#clearSlide'));
  }
  await page.fill('#fields [data-key=subs]', '');
  await page.click('#outlineToggle');
  await page.fill('#outlineLine0', 'Findings');
  await page.press('#outlineLine0', 'End');
  await page.press('#outlineLine0', 'Enter');
  await page.press('#outlineLine1', 'Tab');
  await page.fill('#outlineLine1', 'Evaluation');
  await page.click('#outlineDone');
  await page.click('.subHead');
  assert.ok(await page.isHidden('#clearSlide'));
  await add(page, 'statement');
  await page.fill('#fields [data-key=body]', 'Keep this slide.');
  await page.fill('#footer', 'Annual review');
  await add(page, 'text');
  await page.click('#addPoint');
  await page.fill('#fields [data-key=p3]', 'Clear this point.');
  await page.click('#clearSlide');
  assert.ok(await page.isDisabled('#clearSlide'));
  assert.equal(await page.locator('.pointItem').count(), 3);
  assert.equal(await page.inputValue('#footer'), 'Annual review');
  assert.match(await page.textContent('#preview'), /Evaluation/);
  assert.doesNotMatch(await page.textContent('#preview'), /First point|Clear this point/);
  const file = await download(page, 'saveProject', join(temp, 'cleared.ordo'));
  const { deck } = await readProject(file);
  assert.equal(deck.slides[2].fields.title, 'Findings');
  assert.equal(deck.slides[2].fields.subs, 'Evaluation');
  assert.equal(deck.slides[3].fields.body, 'Keep this slide.');
  assert.equal(deck.slides[4].fields.p3, '');
  await page.fill('#fields [data-key=h1]', 'New point');
  await page.reload();
  await ready(page);
  assert.equal(await page.textContent('#slideCount'), '3');
  await load(page, file);
  assert.ok(await page.isDisabled('#clearSlide'));
  assert.match(await page.textContent('#preview'), /Evaluation/);
});

test('Clearing every content layout retains its controls and can be undone', async (t) => {
  const { page } = await openEditor(t);
  for (const id of ['text', 'columns', 'statement', 'equation', 'table', 'figure', 'pair']) {
    await add(page, id);
    const visibleValues = () =>
      page
        .locator('#fields input[type=text]:visible, #fields textarea:visible')
        .evaluateAll((controls) => controls.map((input) => input.value));
    const initial = await visibleValues();
    assert.ok(initial.some(Boolean), id);
    await page.click('#clearSlide');
    assert.ok(await page.isDisabled('#clearSlide'), id);
    assert.deepEqual(
      await visibleValues(),
      initial.map(() => ''),
      id,
    );
    assert.match(await page.textContent('#preview'), /Your section title/, id);
    await page.click('#toastUndo');
    assert.deepEqual(await visibleValues(), initial, id);
  }
});

test('Hidden figures, captions and media clear together and restore with Undo, including offline', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'pair');
  await page.setInputFiles('#file-image2', resolve(target, 'assets/icons/icon-192.png'));
  await page.waitForSelector('#preview img');
  await page.click('#figureCount [data-count="1"]');
  const html = await download(page, 'exportHTML', join(temp, 'gallery.html'));
  const offline = await page.context().newPage();
  await page.context().setOffline(true);
  await offline.goto(pathToFileURL(html).href);
  await ready(offline);
  await offline.click('#clearSlide');
  assert.ok(await offline.isDisabled('#clearSlide'));
  await offline.click('#figureCount [data-count="2"]');
  await settled(offline);
  assert.equal(await offline.locator('#preview img').count(), 0);
  assert.equal(await offline.inputValue('#fields [data-key=caption2]'), '');
  await offline.click('#undo');
  await offline.click('#undo');
  await offline.click('#figureCount [data-count="2"]');
  await settled(offline);
  assert.equal(await offline.locator('#preview img').count(), 1);
  assert.match(await offline.inputValue('#fields [data-key=caption2]'), /figure 2/);
});

test('Clear all stays within the inspector and quick Undo works on a narrow screen', async (t) => {
  const { page } = await openEditor(t);
  for (const width of [1440, 1171, 1050, 965, 851, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 720 });
    await settled(page);
    const bounds = await page.locator('#clearSlide').boundingBox();
    const status = await page.locator('#saveIndicator').boundingBox();
    assert.ok(status.height < 25, 'Save reminder wraps at ' + width);
    assert.ok(
      status.x + status.width <= bounds.x && bounds.x + bounds.width <= width,
      String(width),
    );
  }
  await page.click('#clearSlide');
  assert.ok(await page.isDisabled('#clearSlide'));
  await page.click('#toastUndo');
  assert.equal(await page.inputValue('#fields [data-key=title]'), 'Write your title here');
});
