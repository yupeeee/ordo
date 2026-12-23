import assert from 'node:assert/strict';
import { test } from 'node:test';
import { add, setupEditor, slide } from './support.mjs';

const openEditor = setupEditor();

async function advanceAndExit(page, key, last) {
  await page.click('#showCurrent');
  const stage = page.locator('#presentation .showCanvas');
  assert.equal(await stage.getAttribute('aria-label'), `Slide ${last - 1} of ${last}`);
  await page.keyboard.press(key);
  assert.ok(await stage.isVisible());
  assert.equal(await stage.getAttribute('aria-label'), `Slide ${last} of ${last}`);
  await page.keyboard.press(key);
  await stage.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !document.fullscreenElement && !document.querySelector('#app').inert);
  assert.equal(await page.textContent('#position'), `Slide ${last} of ${last}`);
}

test('Right Arrow advances to the last slide, then exits to that slide in the editor', async (t) => {
  const { page } = await openEditor(t);
  await slide(page, 1).click();
  await advanceAndExit(page, 'ArrowRight', 3);
  assert.equal(await slide(page, 2).getAttribute('aria-current'), 'true');
});

test('Enter advances through generated References before exiting the presentation', async (t) => {
  const { page } = await openEditor(t);
  for (const i of [0, 1]) {
    await add(page, 'statement');
    await page.press('#fields [data-key="body"]', 'Control+k');
    await page.click('#citeBrowse');
    await page.selectOption('#indexVenue', 'AAAI');
    await page.selectOption('#indexYear', '2026');
    await page.locator('#indexList .paperChoice').nth(i).click();
    await page.click('#citeInsert');
  }
  await page.waitForSelector('.referenceThumb');
  await advanceAndExit(page, 'Enter', 6);
  assert.equal(await page.innerText('#selectedName'), 'References');
});
