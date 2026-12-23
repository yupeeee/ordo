import assert from 'node:assert/strict';
import { test } from 'node:test';
import { add, setupEditor, slide } from './support.mjs';

const openEditor = setupEditor();
const body = '#fields [data-key=body]';

async function outline(page) {
  const labels = await page.locator('#strip .thumbLabel, #strip .subName').allTextContents();
  return labels.map((label) => label.replace(/\s+/g, ' '));
}

test('Delete removes a backward Shift range across a divider in one undo step', async (t) => {
  const { page } = await openEditor(t);
  await page.click('#outlineToggle');
  await page.fill('#outlineLine0', 'Background');
  await page.click('#newHeading');
  await page.fill('#outlineLine3', 'Methods');
  await page.click('#outlineDone');
  await page.locator('#strip .subHead').first().click();
  await add(page, 'equation');
  await add(page, 'statement');
  await slide(page, 5).click();
  await add(page, 'text');
  await add(page, 'columns');
  const original = await outline(page);

  await slide(page, 6).click();
  await slide(page, 3).click({ modifiers: ['Shift'] });
  assert.equal(await page.locator('#strip .thumb[aria-pressed=true]').count(), 3);
  await page.keyboard.press('Delete');
  const remaining = original.filter((label) => !['Equation', 'Statement', 'List'].includes(label));
  assert.deepEqual(await outline(page), remaining);
  assert.equal(await page.locator('#strip .thumb[aria-pressed=true]').count(), 0);

  await page.keyboard.press('Control+z');
  assert.deepEqual(await outline(page), original);
  await slide(page, 3).click();
  assert.equal(await page.inputValue('#headingMode'), '1/sub:1');
  await page.keyboard.press('Control+Shift+z');
  assert.deepEqual(await outline(page), remaining);
});

test('Backspace deletes only Command-clicked slides and ignores a held key', async (t) => {
  const { page } = await openEditor(t);
  for (const text of ['First', 'Keep A', 'Third', 'Keep B', 'Fifth']) {
    await add(page, 'statement');
    await page.fill(body, text);
  }
  await slide(page, 7).click();
  await slide(page, 3).click({ modifiers: ['Meta'] });
  await slide(page, 5).click({ modifiers: ['Meta'] });
  await page.keyboard.down('Backspace');
  await page.keyboard.down('Backspace');
  await page.keyboard.up('Backspace');
  assert.equal(await page.textContent('#slideCount'), '5');
  for (const [index, text] of [[3, 'Keep A'], [4, 'Keep B']]) {
    await slide(page, index).click();
    assert.equal(await page.inputValue(body), text);
  }
  await page.click('#undo');
  assert.equal(await page.textContent('#slideCount'), '8');
  await slide(page, 7).click();
  assert.equal(await page.inputValue(body), 'Fifth');
  await page.click('#redo');
  assert.equal(await page.textContent('#slideCount'), '5');
});

test('Deleting the final group focuses the previous slide and offers one Undo', async (t) => {
  const { page } = await openEditor(t);
  await add(page, 'statement');
  await add(page, 'equation');
  await add(page, 'columns');
  await slide(page, 4).click();
  await slide(page, 5).click({ modifiers: ['Shift'] });
  // The keyboard can focus a selected thumbnail other than the active slide.
  await slide(page, 4).press('Delete');
  assert.equal(await page.textContent('#slideCount'), '4');
  assert.equal(await page.textContent('#toastMessage'), '2 slides deleted');
  assert.ok(await slide(page, 3).evaluate((button) => document.activeElement === button));
  await page.click('#toastUndo');
  assert.equal(await page.textContent('#slideCount'), '6');
  assert.equal(await slide(page, 5).getAttribute('aria-current'), 'true');
});

test('Deletion keys inside a text field edit the text while slides are selected', async (t) => {
  const { page } = await openEditor(t);
  await add(page, 'statement');
  await add(page, 'statement');
  await page.fill(body, 'ABC');
  await slide(page, 3).click();
  await slide(page, 4).click({ modifiers: ['Shift'] });
  await page.press(body, 'Home');
  await page.press(body, 'Delete');
  await page.press(body, 'End');
  await page.press(body, 'Backspace');
  assert.equal(await page.inputValue(body), 'B');
  assert.equal(await page.textContent('#slideCount'), '5');
});
