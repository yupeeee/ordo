import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { add, download, load, ready, settled, setupEditor, slide } from './support.mjs';

const openEditor = setupEditor();

const headings = (page) => page.locator('#strip .subName').allTextContents();
const examples = ['First subsection', 'Second subsection'];

test('New decks show editable subsection examples that can be removed, saved and reset', async (t) => {
  const { page, temp } = await openEditor(t);
  assert.deepEqual(await headings(page), examples);
  assert.equal(await page.locator('#strip .thumb').count(), 3);
  await slide(page, 2).click();
  const subs = page.locator('#fields [data-key="subs"]');
  assert.equal(await subs.inputValue(), examples.join('\n'));
  for (const title of examples) assert.ok((await page.innerText('#preview')).includes(title));

  await subs.fill('Background\nApproach');
  await settled(page);
  assert.deepEqual(await headings(page), ['Background', 'Approach']);
  await ready(page);
  await page.reload();
  await ready(page);
  assert.deepEqual(await headings(page), ['Background', 'Approach']);

  await subs.fill('');
  await settled(page);
  assert.deepEqual(await headings(page), []);
  const empty = await download(page, 'saveProject', join(temp, 'no-subsections.ordo'));
  await page.click('#saveToggle');
  await page.click('#newProject');
  assert.deepEqual(await headings(page), examples);
  await load(page, empty);
  assert.deepEqual(await headings(page), []);
  assert.equal(await subs.inputValue(), '');
});

async function pasteOutline(page, text) {
  await page.locator('#outlineLine0').evaluate((line, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    line.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
  await settled(page);
}

test('Pasting a complete outline over the selected starter title replaces both examples', async (t) => {
  const { page } = await openEditor(t);
  await page.click('#outlineToggle');
  await settled(page);
  assert.ok(await page.isHidden('#formatBar'));
  const first = page.locator('#outlineLine0');
  assert.ok(
    await first.evaluate(
      (el) =>
        document.activeElement === el &&
        el.selectionStart === 0 &&
        el.selectionEnd === el.value.length,
    ),
  );
  assert.equal(await page.inputValue('#outlineLine1'), examples[0]);
  assert.equal(await page.inputValue('#outlineLine2'), examples[1]);
  await pasteOutline(page, '1. Background\n1.1 Motivation\n2. Methods');
  const values = () =>
    page.locator('.outlineInput').evaluateAll((els) => els.map((el) => el.value));
  assert.deepEqual(await values(), ['Background', 'Motivation', 'Methods']);
  await page.click('#newHeading');
  assert.deepEqual(await values(), ['Background', 'Motivation', 'Methods', '']);
  await page.fill('#outlineLine3', 'Results');
  await page.click('#outlineDone');
  assert.deepEqual(await headings(page), ['Motivation']);
  assert.equal(await page.locator('#strip .thumb').count(), 5);
});

test('A renamed subsection and its linked slide survive pasting into just the section title', async (t) => {
  const { page } = await openEditor(t);
  await page.locator('#strip .subHead').first().click();
  await page.fill('#fields [data-key=subTitle]', 'Evidence');
  await add(page, 'text');
  await page.click('#outlineToggle');
  await page.locator('#outlineLine0').selectText();
  await pasteOutline(page, '1. Background\n2. Results');
  await page.click('#outlineDone');
  assert.deepEqual(await headings(page), ['Evidence', examples[1]]);
  await slide(page, 4).click();
  assert.match(await page.innerText('#preview'), /Evidence/);
});

test('Selecting a subsection by hand opens the formatting toolbar above it', async (t) => {
  const { page } = await openEditor(t);
  await page.click('#outlineToggle');
  await settled(page);
  const input = page.locator('#outlineLine1');
  await input.click();
  await input.press('Control+a');
  const toolbar = page.locator('#formatBar');
  await toolbar.waitFor({ state: 'visible' });
  const bar = await toolbar.boundingBox();
  assert.ok(bar.y + bar.height <= (await input.boundingBox()).y);
  await toolbar.locator('[data-style=bold]').click();
  await page.waitForSelector('#preview [data-emphasis~=bold]');
  assert.equal(await page.inputValue('#outlineLine1'), examples[0]);
});
