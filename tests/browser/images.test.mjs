import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { add, download, load, readProject, ready, settled, setupEditor, target } from './support.mjs';

const openEditor = setupEditor();
const fixture = new URL('../fixtures/quadrants.heic', import.meta.url);

async function checkPhoto(page) {
  await settled(page);
  const image = page.locator('#preview img');
  await image.waitFor();
  const photo = await image.evaluate(async (img) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const samples = [[16, 12], [48, 12], [16, 36], [48, 36]];
    return {
      size: [canvas.width, canvas.height],
      png: img.src.startsWith('data:image/png;base64,iVBORw0KGgo'),
      colors: samples.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]),
    };
  });
  assert.equal(photo.png, true);
  assert.deepEqual(photo.size, [64, 48]);
  const expected = [
    [255, 0, 0, 255],
    [0, 255, 0, 255],
    [0, 0, 255, 255],
    [255, 255, 0, 255],
  ];
  // The source HEIC uses lossy compression.
  for (const [i, color] of expected.entries())
    assert.ok(color.every((v, c) => Math.abs(v - photo.colors[i][c]) < 5), 'Quadrant ' + i);
}

test('HEIC with a generic MIME type becomes a PNG and survives undo, save, load and PDF export', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'figure');
  const accept = (await page.getAttribute('#file-image', 'accept')).split(',');
  for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/gif', '.heic', '.heif'])
    assert.ok(accept.includes(type));
  await page.setInputFiles('#file-image', resolve(target, 'assets/icons/icon-192.png'));
  await page.waitForSelector('.fileStrip img[alt="icon-192.png"]');
  const startup = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((e) => e.name),
  );
  assert.ok(!startup.some((name) => /heif-worker|libheif/.test(name)));

  await page.setInputFiles('#file-image', {
    name: 'camera.photo.HEIC',
    mimeType: 'application/octet-stream',
    buffer: await readFile(fixture),
  });
  await page.waitForSelector('.fileStrip img[alt="camera.photo.png"]');
  await checkPhoto(page);
  await page.click('#undo');
  await page.waitForSelector('.fileStrip img[alt="icon-192.png"]');
  await page.click('#redo');
  const file = await download(page, 'saveProject', join(temp, 'photo.ordo'));
  const record = await readProject(file);
  assert.equal(record.deck.slides.at(-1).fields.image.name, 'camera.photo.png');
  assert.match(record.media[0], /^data:image\/png;base64,iVBORw0KGgo/);
  await page.reload();
  await ready(page);
  await load(page, file);
  await checkPhoto(page);
  const pdf = await download(page, 'exportPDF', join(temp, 'photo.pdf'));
  assert.match((await readFile(pdf)).toString('latin1'), /\/Subtype \/Image/);
});

test('Grid conversion works offline and a bad replacement keeps the current image', async (t) => {
  const { page, temp } = await openEditor(t, { worker: true });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  await page.reload();
  await ready(page);
  await add(page, 'pair');
  const file = { name: 'grid.heif', mimeType: 'image/heif', buffer: await readFile(fixture) };
  await page.setInputFiles('#file-image2', file);
  await checkPhoto(page);
  await page.setInputFiles('#file-image2', { ...file, buffer: Buffer.from('broken') });
  await page.waitForSelector('#toastMessage:text("Could not convert")');
  await checkPhoto(page);
  await page.click('#undo');
  assert.equal(await page.locator('#preview img').count(), 0);

  // Import a new photo in the standalone file, even after re-exporting it.
  const portable = await page.context().newPage();
  const exported = await download(page, 'exportHTML', join(temp, 'grid.html'));
  await portable.goto(pathToFileURL(exported).href);
  await ready(portable);
  const second = await download(portable, 'exportHTML', join(temp, 'second.html'));
  await portable.goto(pathToFileURL(second).href);
  await ready(portable);
  await portable.setInputFiles('#file-image2', { ...file, name: 'photo', mimeType: 'image/heic' });
  await checkPhoto(portable);
  assert.equal(await portable.locator('.fileStrip img').getAttribute('alt'), 'photo.png');
});
