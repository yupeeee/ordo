import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { add, download, load, ready, settled, setupEditor, slide, target } from './support.mjs';

const openEditor = setupEditor();
const body = '#fields [data-key=body]';
const title = '#fields [data-key=title]';

async function copySlide(page, index) {
  await slide(page, index).click();
  await page.keyboard.press('Control+c');
}

async function pasteSlide(page, index) {
  await page.keyboard.press('Control+v');
  await page.waitForSelector('#strip .thumb[data-index="' + index + '"][aria-current=true]');
  await settled(page);
  const thumb = slide(page, index);
  assert.equal(await thumb.getAttribute('aria-current'), 'true');
  assert.ok(await thumb.evaluate((button) => button === document.activeElement));
}

test('Repeated paste inserts independent copies after the current slide, each with its own undo', async (t) => {
  const { page } = await openEditor(t);
  await page.locator('#strip .subHead').first().click();
  await add(page, 'statement');
  await page.fill(body, 'Original finding');
  await add(page, 'text');
  await page.fill('#fields [data-key=h1]', 'Next slide');

  await copySlide(page, 3);
  await pasteSlide(page, 4);
  assert.equal(await page.inputValue('#headingMode'), '1/sub:1');
  await pasteSlide(page, 5);
  assert.equal(await page.textContent('#slideCount'), '7');
  await page.keyboard.press('Control+z');
  assert.equal(await page.textContent('#slideCount'), '6');
  assert.equal(await slide(page, 4).getAttribute('aria-current'), 'true');
  await page.keyboard.press('Control+Shift+z');
  assert.equal(await page.textContent('#slideCount'), '7');
  assert.equal(await slide(page, 5).getAttribute('aria-current'), 'true');

  await page.fill(body, 'Edited copy');
  for (const index of [3, 4]) {
    await slide(page, index).click();
    assert.equal(await page.inputValue(body), 'Original finding');
  }
  await slide(page, 6).click();
  assert.equal(await page.inputValue('#fields [data-key=h1]'), 'Next slide');
});

test('An image slide can travel from standalone HTML to a freshly opened project', async (t) => {
  const { page, temp } = await openEditor(t);
  const empty = await download(page, 'saveProject', join(temp, 'fresh.ordo'));
  await add(page, 'figure');
  await page.setInputFiles('#file-image', resolve(target, 'assets/icons/icon-192.png'));
  await page.waitForSelector('#preview img');
  await page.fill('#fields [data-key=caption]', '그림 1 · Image & text');
  const html = await download(page, 'exportHTML', join(temp, 'figure.html'));
  const standalone = await page.context().newPage();
  await standalone.goto(pathToFileURL(html).href);
  await ready(standalone);
  await copySlide(standalone, 3);
  await standalone.close();
  await page.bringToFront();
  await load(page, empty);
  await pasteSlide(page, 3);
  assert.equal(await page.inputValue('#fields [data-key=caption]'), '그림 1 · Image & text');
  await page.locator('#preview img').evaluate((image) => image.decode());
  await page.click('#toastUndo');
  assert.equal(await page.textContent('#slideCount'), '3');
});

test('A slide copied across tabs uses the destination section and selected subsection', async (t) => {
  const { page } = await openEditor(t);
  await page.locator('#strip .subHead').first().click();
  await add(page, 'statement');
  await page.fill(body, 'Shared result');

  const other = await page.context().newPage();
  await other.goto(page.url());
  await ready(other);
  await slide(other, 2).click();
  await other.fill(title, 'Destination');
  await other.fill('#fields [data-key=subs]', 'Background\nResults');
  await other.locator('#strip .subHead').last().click();
  await add(other, 'text');

  await page.bringToFront();
  await copySlide(page, 3);
  await other.bringToFront();
  await slide(other, 0).click();
  await pasteSlide(other, 3);
  assert.equal(await other.inputValue(body), 'Shared result');
  assert.equal(await other.inputValue('#headingMode'), '1/parent');
  assert.match(await other.innerText('#preview'), /Destination/);

  await other.locator('#strip .subHead').last().click();
  await pasteSlide(other, 5);
  assert.equal(await other.inputValue(body), 'Shared result');
  assert.equal(await other.inputValue('#headingMode'), '1/sub:2');
  assert.match(await other.innerText('#preview'), /Results/);
  assert.equal(await page.textContent('#slideCount'), '4');
  assert.equal(await page.inputValue('#headingMode'), '1/sub:1');
});

test('Shift-selected slides paste across projects in deck order with one undo per group', async (t) => {
  const { page } = await openEditor(t);
  await page.locator('#strip .subHead').first().click();
  for (const text of ['First', 'Second', 'Third']) {
    await add(page, 'statement');
    await page.fill(body, text);
  }
  await slide(page, 5).click();
  await slide(page, 3).click({ modifiers: ['Shift'] });
  await page.keyboard.press('Control+c');

  const other = await page.context().newPage();
  await other.goto(page.url());
  await ready(other);
  await slide(other, 2).click();
  await other.fill('#fields [data-key=subs]', 'Background\nResults');
  await other.locator('#strip .subHead').last().click();
  await add(other, 'statement');
  await other.fill(body, 'Already here');
  await other.locator('#strip .subHead').last().click();
  await pasteSlide(other, 6);
  const selection = other.locator('#strip .thumb[aria-pressed=true]');
  const indices = () =>
    selection.evaluateAll((buttons) => buttons.map((b) => Number(b.dataset.index)));
  assert.deepEqual(await indices(), [4, 5, 6]);
  await pasteSlide(other, 9);
  assert.deepEqual(await indices(), [7, 8, 9]);

  await other.keyboard.press('Control+z');
  assert.equal(await other.textContent('#slideCount'), '7');
  for (const [index, expected] of ['Already here', 'First', 'Second', 'Third'].entries()) {
    await slide(other, index + 3).click();
    assert.equal(await other.inputValue(body), expected);
    assert.equal(await other.inputValue('#headingMode'), '1/sub:2');
    assert.match(await other.innerText('#preview'), /Results/);
  }
  await other.keyboard.press('Control+z');
  assert.equal(await other.textContent('#slideCount'), '4');
  assert.equal(await page.textContent('#slideCount'), '6');
});

test('Command-click copies only the chosen slides across projects in deck order', async (t) => {
  const { page } = await openEditor(t);
  for (const text of ['First', 'Skip me', 'Third']) {
    await add(page, 'statement');
    await page.fill(body, text);
  }
  await slide(page, 5).click();
  await slide(page, 3).click({ modifiers: ['Meta'] });
  await page.keyboard.press('Control+c');

  const other = await page.context().newPage();
  await other.goto(page.url());
  await ready(other);
  await other.locator('#strip .subHead').last().click();
  await pasteSlide(other, 4);
  assert.equal(await other.textContent('#slideCount'), '5');
  assert.equal(await other.inputValue(body), 'Third');
  await slide(other, 3).click();
  assert.equal(await other.inputValue(body), 'First');
  assert.equal(await other.inputValue('#headingMode'), '1/sub:2');
  await other.keyboard.press('Control+z');
  assert.equal(await other.textContent('#slideCount'), '3');
});

test('A copied section keeps its children and their subsection links in one undo step', async (t) => {
  const { page } = await openEditor(t);
  await page.locator('#strip .subHead').last().click();
  await add(page, 'statement');
  await page.fill(body, 'Linked finding');
  await copySlide(page, 2);
  await pasteSlide(page, 4);
  assert.equal(await page.textContent('#slideCount'), '6');
  assert.equal(await slide(page, 4).locator('.lockMark').count(), 0);
  await page.keyboard.press('Control+z');
  assert.equal(await page.textContent('#slideCount'), '4');
  await page.keyboard.press('Control+Shift+z');
  await slide(page, 5).click();
  assert.equal(await page.inputValue(body), 'Linked finding');
  assert.equal(await page.inputValue('#headingMode'), '2/sub:2');
  await slide(page, 3).click();
  assert.equal(await page.inputValue('#headingMode'), '1/sub:2');
});

test('A copied Title can only replace the existing Title', async (t) => {
  const { page } = await openEditor(t);
  await page.fill(title, 'First title');
  await copySlide(page, 0);
  await page.fill(title, 'Revised title');
  await slide(page, 2).click();
  await page.keyboard.press('Control+v');
  await settled(page);
  assert.equal(await page.textContent('#slideCount'), '3');
  await slide(page, 0).click();
  assert.equal(await page.inputValue(title), 'Revised title');
  await pasteSlide(page, 0);
  assert.equal(await page.inputValue(title), 'First title');
  assert.equal(await page.textContent('#slideCount'), '3');
  await page.keyboard.press('Control+z');
  assert.equal(await page.inputValue(title), 'Revised title');
});

test('Text fields copy and paste plain text without duplicating the slide', async (t) => {
  const { page } = await openEditor(t);
  await add(page, 'text');
  await page.fill('#fields [data-key=h1]', 'Just these words');
  await copySlide(page, 3);
  const heading = page.locator('#fields [data-key=h1]');
  const explanation = page.locator('#fields [data-key=p1]');
  await heading.press('Control+a');
  await heading.press('Control+c');
  await explanation.press('Control+a');
  await explanation.press('Control+v');
  assert.equal(await explanation.inputValue(), 'Just these words');
  await slide(page, 3).click();
  await page.keyboard.press('Control+v');
  await settled(page);
  assert.equal(await page.textContent('#slideCount'), '4');
});

test('HTML clipboard fallback works without custom types and ignores invalid data', async (t) => {
  const { page } = await openEditor(t);
  await page.click('#languageToggle');
  await page.click('[data-language=ko]');
  await add(page, 'statement');
  const text = '사례 <a> & "B" · x > 0';
  await page.fill(body, text);
  await slide(page, 3).click();
  const html = await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData });
    document.activeElement.dispatchEvent(event);
    return clipboardData.getData('text/html');
  });
  const pasteHTML = async (value) => {
    await page.evaluate((value) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/html', value);
      document.activeElement.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
      );
    }, value);
    await settled(page);
  };
  await pasteHTML(html);
  assert.equal(await page.textContent('#slideCount'), '5');
  assert.equal(await page.inputValue(body), text);
  assert.equal(await page.textContent('#toastMessage'), '슬라이드를 붙여넣었습니다.');
  await pasteHTML('<span data-ordo-slides="%00">Broken</span>');
  await pasteHTML('<p>Unrelated rich text</p>');
  assert.equal(await page.textContent('#slideCount'), '5');
  await page.keyboard.press('Control+z');
  assert.equal(await page.textContent('#slideCount'), '4');
});
