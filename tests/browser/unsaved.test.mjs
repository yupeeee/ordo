import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { add, download, load, readProject, settled, setupEditor, slide } from './support.mjs';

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

  await settled(page); // Allow any follow-up scheduled on the next frame to appear.
  assert.ok(await page.isHidden('#quitDialog'));
  assert.equal(await page.locator('#toastSave').count(), 0);
  assert.equal(await warnsOnClose(page), true);
  const path = await download(page, 'saveProject', join(temp, 'work.ordo'));
  assert.equal((await readProject(path)).deck.slides[0].fields.title, 'Work in progress');
  const dialogs = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.accept();
  });
  await Promise.all([page.waitForEvent('close'), page.close({ runBeforeUnload: true })]);
  assert.deepEqual(dialogs, []);
});

async function openQuit(page) {
  await page.click('#saveToggle');
  await page.click('#quitOrdo');
  await page.waitForSelector('#quitDialog[open]');
}

test('Cancel and Escape keep unsaved work after Quit and delivered Mac shortcuts', async (t) => {
  const { page } = await openEditor(t);
  const title = page.locator('#fields [data-key=title]');
  await title.fill('Keep editing');
  await openQuit(page);
  await page.click('#quitCancel');
  assert.ok(await page.isHidden('#quitDialog'));
  assert.equal(await warnsOnClose(page), true);

  // Exercise shortcuts that reach the editor. macOS may intercept these before delivery.
  for (const shortcut of ['Meta+q', 'Meta+w']) {
    await title.click();
    await page.keyboard.press(shortcut);
    await page.waitForSelector('#quitDialog[open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#quitDialog', { state: 'hidden' });
    assert.equal(await title.inputValue(), 'Keep editing');
    assert.equal(await warnsOnClose(page), true, shortcut);
  }
});

test('Canceling the save picker during Quit keeps the draft protected', async (t) => {
  const { page } = await openEditor(t);
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => {
      window.pickerShown = true;
      throw new DOMException('Canceled', 'AbortError');
    };
  });
  await page.fill('#footer', 'Unfinished');
  await openQuit(page);
  await page.click('#quitSave');
  await page.waitForFunction(() => window.pickerShown);
  await settled(page);
  assert.equal(await page.inputValue('#footer'), 'Unfinished');
  assert.equal(await warnsOnClose(page), true);
});

test('Discard requests one close without a second native warning', async (t) => {
  const { page } = await openEditor(t);
  await page.evaluate(() => {
    window.closeAttempts = [];
    window.close = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      window.closeAttempts.push({ warned: event.defaultPrevented });
    };
  });
  await page.fill('#footer', 'Discard this edit');
  assert.equal(await warnsOnClose(page), true);
  await openQuit(page);
  await page.click('#quitDiscard');
  await page.waitForFunction(() => window.closeAttempts.length);
  await settled(page);
  assert.deepEqual(await page.evaluate(() => window.closeAttempts), [{ warned: false }]);
  assert.equal(await warnsOnClose(page), false);
  await page.click('#undo');
  assert.equal(await page.inputValue('#footer'), 'Discard this edit');
  assert.equal(await warnsOnClose(page), true);
});

test('Save before quitting waits for the file write and keeps failed writes open', async (t) => {
  const { page } = await openEditor(t);
  await page.evaluate(() => {
    window.writes = [];
    window.close = () => window.writes.push('quit');
    window.showSaveFilePicker = async () => ({
      name: 'talk.ordo',
      async createWritable() {
        return {
          async write(blob) {
            if (!blob.size) throw Error('Empty file');
            window.writes.push('write');
          },
          async close() {
            if (window.writes.length === 1) throw Error('No space');
            window.writes.push('committed');
          },
          async abort() {
            window.writes.push('aborted');
          },
        };
      },
    });
  });
  await page.fill('#footer', 'Keep this');
  await openQuit(page);
  await page.click('#quitSave');
  await page.waitForSelector('#fileNote:text("Could not write")');
  await page.click('#fileCancel');
  assert.equal(await warnsOnClose(page), true);
  assert.deepEqual(await page.evaluate(() => window.writes), ['write', 'aborted']);
  await openQuit(page);
  await page.click('#quitSave');
  await page.waitForFunction(() => window.writes.includes('quit'));
  assert.deepEqual(await page.evaluate(() => window.writes), [
    'write',
    'aborted',
    'write',
    'committed',
    'quit',
  ]);
  assert.equal(await warnsOnClose(page), false);
});

test('Download-only quit saves an editable file and stays open for verification', async (t) => {
  const { page, temp } = await openEditor(t);
  await page.click('#languageToggle');
  await page.click('#languageMenu [data-language=ko]');
  await page.fill('#footer', '연구 발표');
  assert.equal(await page.innerText('#unsavedLabel'), '저장하지 않은 변경 사항');
  await openQuit(page);
  assert.equal(await page.innerText('#quitTitle'), '종료하기 전에 저장할까요?');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#quitSave')]);
  const path = join(temp, 'saved.ordo');
  await download.saveAs(path);
  assert.equal((await readProject(path)).deck.settings.footer, '연구 발표');
  await page.waitForSelector('#toastMessage:text("다운로드한 파일")');
  assert.ok(await page.isHidden('#unsavedLabel'));
  assert.equal(await warnsOnClose(page), false);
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
