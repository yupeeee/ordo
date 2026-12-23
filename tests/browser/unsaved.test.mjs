import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { add, download, load, readProject, setupEditor, slide } from './support.mjs';

const openEditor = setupEditor();

function warnsOnClose(page) {
  return page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
}

test('Dismissing the browser warning keeps the edit and saving allows a quiet close', async (t) => {
  const { page, temp } = await openEditor(t);
  const title = page.locator('#fields [data-key=title]');
  await title.click(); // Chromium requires user activation for a beforeunload prompt.
  await title.fill('Work in progress');
  const [warning] = await Promise.all([
    page.waitForEvent('dialog'),
    page.close({ runBeforeUnload: true }),
  ]);
  assert.equal(warning.type(), 'beforeunload');
  await warning.dismiss();
  assert.equal(await title.inputValue(), 'Work in progress');

  await page.waitForSelector('#toastSave');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#toastSave')]);
  const path = join(temp, 'work.ordo');
  await saved.saveAs(path);
  assert.equal((await readProject(path)).deck.slides[0].fields.title, 'Work in progress');
  const dialogs = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.accept();
  });
  await Promise.all([page.waitForEvent('close'), page.close({ runBeforeUnload: true })]);
  assert.deepEqual(dialogs, []);
});

test('Undo and redo track the saved content independently of slide selection', async (t) => {
  const { page, temp } = await openEditor(t);
  assert.equal(await warnsOnClose(page), false);
  await slide(page, 2).click();
  assert.equal(await warnsOnClose(page), false);
  await slide(page, 0).click();
  await page.fill('#fields [data-key=name]', 'Presenter');
  assert.equal(await warnsOnClose(page), true);
  await download(page, 'saveProject', join(temp, 'talk.ordo'));
  await slide(page, 1).click();
  assert.equal(await warnsOnClose(page), false);

  await page.click('#undo');
  assert.equal(await warnsOnClose(page), true, 'Undo moved before the saved edit');
  await page.click('#redo');
  assert.equal(await warnsOnClose(page), false, 'Redo restored the saved content');
  await page.fill('#footer', 'Revised footer');
  await slide(page, 0).click();
  assert.equal(await warnsOnClose(page), true, 'Navigation kept the pending edit');
  await page.click('#undo');
  assert.equal(await warnsOnClose(page), false, 'Undo restored the saved content');
});

test('New and loaded presentations start clean and warn after an edit', async (t) => {
  const { page, temp } = await openEditor(t);
  const title = page.locator('#fields [data-key=title]');
  await title.fill('Saved title');
  const file = await download(page, 'saveProject', join(temp, 'saved.ordo'));
  await page.click('#saveToggle');
  await page.click('#newProject');
  assert.notEqual(await title.inputValue(), 'Saved title');
  assert.equal(await warnsOnClose(page), false);
  await load(page, file);
  assert.equal(await title.inputValue(), 'Saved title');
  assert.equal(await warnsOnClose(page), false);
  await title.fill('Updated title');
  assert.equal(await warnsOnClose(page), true);
  await page.click('#saveToggle');
  await page.click('#newProject');
  assert.equal(await warnsOnClose(page), false);
  await page.click('#undo');
  assert.equal(await title.inputValue(), 'Updated title');
  assert.equal(await warnsOnClose(page), true, 'Undo restores the unsaved project');
  await page.click('#undo');
  assert.equal(await warnsOnClose(page), false, 'Undo restores its saved version');
});

test('Canceled saves, failed writes and PDF exports leave edits protected', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'figure');
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => {
      throw new DOMException('Canceled', 'AbortError');
    };
  });
  await page.click('#saveProject');
  assert.equal(await warnsOnClose(page), true);
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => ({
      name: 'read-only.ordo',
      async createWritable() {
        throw new Error('Write failed');
      },
    });
  });
  await page.click('#saveProject');
  await page.waitForSelector('#fileNote:text("Could not write")');
  await page.click('#fileCancel');
  assert.equal(await warnsOnClose(page), true);
  await download(page, 'exportPDF', join(temp, 'slides.pdf'));
  assert.equal(await warnsOnClose(page), true);
});

test('Language switches and edits reverted by hand leave a clean document', async (t) => {
  const { page } = await openEditor(t);
  await page.click('#languageToggle');
  await page.click('#languageMenu [data-language=ko]');
  await slide(page, 2).click();
  assert.equal(await warnsOnClose(page), false);
  await page.fill('#footer', 'New footer');
  assert.equal(await warnsOnClose(page), true);
  await page.fill('#footer', '');
  assert.equal(await warnsOnClose(page), false);
});
