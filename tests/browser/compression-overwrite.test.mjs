import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { add, download, picture, readProject, setupEditor } from './support.mjs';

const openEditor = setupEditor();

test('Replacing original photos in a linked project requires confirmation only once', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'figure');
  const project = await readProject(await download(page, 'saveProject', join(temp, 'blank.ordo')));
  project.deck.slides.at(-1).fields.image = { name: 'photo.png', media: 0 };
  project.media = [await picture(page)];
  const original = gzipSync(JSON.stringify(project));

  // Save As returns a distinct handle to the same file in this isolated origin.
  await page.evaluate(async (data) => {
    const dir = await navigator.storage.getDirectory();
    const file = await dir.getFileHandle('talk.ordo', { create: true });
    const writer = await file.createWritable();
    await writer.write(Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0)));
    await writer.close();
    window.showOpenFilePicker = async () => [file];
    window.showSaveFilePicker = () => dir.getFileHandle(file.name);
  }, original.toString('base64'));

  async function savedBytes() {
    const encoded = await page.evaluate(async () => {
      const [handle] = await window.showOpenFilePicker();
      const reader = new FileReader();
      reader.readAsDataURL(await handle.getFile());
      await new Promise((resolve) => (reader.onload = resolve));
      return reader.result.split(',')[1];
    });
    return Buffer.from(encoded, 'base64');
  }

  await page.click('#loadProject');
  await page.waitForSelector('#toastMessage:text("Loaded ")');
  for (const shortcut of ['Control+s', 'Control+Shift+s']) {
    await page.keyboard.press(shortcut);
    await page.waitForSelector('#confirmCompression');
    await page.click('#fileCancel');
    await page.locator('#fileStatus').waitFor({ state: 'hidden' });
    assert.ok(original.equals(await savedBytes()), 'Cancel must preserve every original byte');
  }

  await page.keyboard.press('Control+s');
  await page.click('#confirmCompression');
  await page.waitForSelector('#toastMessage:text("Saved to talk.ordo")');
  const compressed = await savedBytes();
  assert.ok(compressed.length < original.length / 2);

  await page.fill('#fields [data-key="caption"]', 'Second save');
  await page.click('#saveProject');
  await page.waitForSelector('#toastMessage:text("Saved to talk.ordo")');
  const saved = JSON.parse(gunzipSync(await savedBytes()));
  assert.equal(saved.deck.slides.at(-1).fields.caption, 'Second save');
  assert.deepEqual(saved.media, JSON.parse(gunzipSync(compressed)).media);
});
