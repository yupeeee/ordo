import assert from 'node:assert/strict';
import { test } from 'node:test';
import { add, setupEditor, slide } from './support.mjs';

const openEditor = setupEditor();

async function order(page) {
  const labels = await page.locator('#strip .thumbLabel, #strip .subName').allTextContents();
  return labels.slice(2).map((label) => label.replace(/\s+/g, ' '));
}

async function checkSelection(page, selected, current) {
  const indices = (attribute) =>
    page
      .locator('#strip .thumb[' + attribute + '=true]')
      .evaluateAll((buttons) => buttons.map((button) => Number(button.dataset.index)));
  assert.deepEqual(await indices('aria-pressed'), selected);
  assert.deepEqual(await indices('aria-current'), [current]);
}

test('Heading source moves a backward range in deck order and skips section dividers', async (t) => {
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
  const original = await order(page);

  await slide(page, 6).click();
  await slide(page, 3).click({ modifiers: ['Shift'] });
  await checkSelection(page, [3, 4, 6], 3);
  assert.equal(await page.inputValue('#headingMode'), '');
  await page.selectOption('#headingMode', '2/parent');
  assert.deepEqual(await order(page), [
    '1 Background',
    'First subsection',
    'Second subsection',
    '2 Methods',
    'Columns',
    'Equation',
    'Statement',
    'List',
  ]);
  await checkSelection(page, [5, 6, 7], 5);
  assert.equal(await page.inputValue('#headingMode'), '2/parent');

  await page.click('#undo');
  assert.deepEqual(await order(page), original);
  await checkSelection(page, [], 3);
  assert.equal(await page.inputValue('#headingMode'), '1/sub:1');
});

test('Dragging a middle member moves the range to the start of a subsection in one undo step', async (t) => {
  const { page } = await openEditor(t);
  const headings = page.locator('#strip .subHead');
  await headings.first().click();
  await add(page, 'text');
  await headings.last().click();
  await add(page, 'equation');
  await add(page, 'statement');
  await add(page, 'columns');
  const original = await order(page);

  await slide(page, 4).click();
  await slide(page, 6).click({ modifiers: ['Shift'] });
  await checkSelection(page, [4, 5, 6], 6);
  await slide(page, 5).dragTo(headings.first());
  assert.deepEqual((await order(page)).slice(1), [
    'First subsection',
    'Equation',
    'Statement',
    'Columns',
    'List',
    'Second subsection',
  ]);
  await checkSelection(page, [3, 4, 5], 5);
  assert.equal(await page.inputValue('#headingMode'), '1/sub:1');

  await page.click('#undo');
  assert.deepEqual(await order(page), original);
  await checkSelection(page, [], 6);
  assert.equal(await page.inputValue('#headingMode'), '1/sub:2');
});

test('Shift and arrow keys adjust a range and Alt moves the group', async (t) => {
  const { page } = await openEditor(t);
  await page.locator('#strip .subHead').first().click();
  await add(page, 'equation');
  await add(page, 'statement');
  await add(page, 'columns');
  await slide(page, 3).click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await checkSelection(page, [3, 4, 5], 5);
  await page.keyboard.press('Shift+ArrowUp');
  await checkSelection(page, [3, 4], 4);
  await page.keyboard.press('Alt+ArrowDown');
  await checkSelection(page, [4, 5], 5);
  assert.deepEqual((await order(page)).slice(2, 5), ['Columns', 'Equation', 'Statement']);
  await page.keyboard.press('Escape');
  await checkSelection(page, [], 5);
});

test('Command-click and Ctrl-click toggle individual members of a Shift range', async (t) => {
  const { page } = await openEditor(t);
  await page.locator('#strip .subHead').first().click();
  for (const layout of ['equation', 'statement', 'columns', 'text']) await add(page, layout);
  await slide(page, 3).click();
  await slide(page, 6).click({ modifiers: ['Shift'] });
  await slide(page, 4).click({ modifiers: ['Meta'] });
  await checkSelection(page, [3, 5, 6], 6);
  await slide(page, 6).click({ modifiers: ['Control'] });
  await checkSelection(page, [3, 5], 5);
  assert.ok(await slide(page, 5).evaluate((button) => document.activeElement === button));
  await page.keyboard.press('Shift+ArrowDown');
  await checkSelection(page, [3, 5, 6], 6);
  await page.keyboard.press('Shift+ArrowUp');
  await checkSelection(page, [3, 5], 5);
  await slide(page, 5).click({ modifiers: ['Meta'] });
  await checkSelection(page, [], 3);
  await slide(page, 6).click({ modifiers: ['Control'] });
  await checkSelection(page, [3, 6], 6);
  await slide(page, 4).click();
  await checkSelection(page, [], 4);
});

test('Moving distinct slides preserves the active middle slide and leaves gaps behind', async (t) => {
  const { page } = await openEditor(t);
  await page.locator('#strip .subHead').first().click();
  for (const layout of ['equation', 'statement', 'columns', 'text']) await add(page, layout);
  const original = await order(page);
  await slide(page, 6).click();
  await slide(page, 3).click({ modifiers: ['Meta'] });
  await slide(page, 5).click({ modifiers: ['Meta'] });
  await checkSelection(page, [3, 5, 6], 5);
  await page.selectOption('#headingMode', '1/sub:2');
  assert.deepEqual((await order(page)).slice(1), [
    'First subsection', 'Statement', 'Second subsection', 'Equation', 'Columns', 'List',
  ]);
  await checkSelection(page, [4, 5, 6], 5);
  await page.click('#undo');
  assert.deepEqual(await order(page), original);
  await checkSelection(page, [], 5);

  await slide(page, 3).click({ modifiers: ['Meta'] });
  await slide(page, 5).dragTo(page.locator('#strip .subHead').last());
  assert.deepEqual((await order(page)).slice(1), [
    'First subsection', 'Statement', 'List', 'Second subsection', 'Equation', 'Columns',
  ]);
  await checkSelection(page, [5, 6], 5);
});

test('A plain click on a range member limits the next heading change to that slide', async (t) => {
  const { page } = await openEditor(t);
  await page.locator('#strip .subHead').first().click();
  await add(page, 'equation');
  await add(page, 'statement');
  await add(page, 'columns');
  await slide(page, 3).click();
  await slide(page, 5).click({ modifiers: ['Shift'] });
  await checkSelection(page, [3, 4, 5], 5);

  await slide(page, 4).click();
  await checkSelection(page, [], 4);
  await page.selectOption('#headingMode', '1/sub:2');
  assert.deepEqual((await order(page)).slice(1), [
    'First subsection',
    'Equation',
    'Columns',
    'Second subsection',
    'Statement',
  ]);
});
