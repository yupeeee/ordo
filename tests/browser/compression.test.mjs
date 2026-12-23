import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { add, download, load, picture, readProject, settled, setupEditor } from './support.mjs';

const openEditor = setupEditor();

test('Photo imports shrink before embedding while transparent figures preserve alpha', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'pair');
  const path = join(temp, 'camera.png');
  const input = Buffer.from((await picture(page)).split(',')[1], 'base64');
  await writeFile(path, input);
  await page.setInputFiles('#file-image', path);
  await page.waitForSelector('.fileStrip img[alt="camera.jpg"]');
  await settled(page);
  const size = await page.locator('#preview img').evaluate(async (img) => {
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  assert.deepEqual(size, [482, 1608]);
  assert.ok(input.equals(await readFile(path)));

  const alpha = await picture(page, 'transparent');
  await page.setInputFiles('#file-image2', {
    name: 'overlay.png',
    mimeType: 'image/png',
    buffer: Buffer.from(alpha.split(',')[1], 'base64'),
  });
  await page.waitForSelector('.fileStrip img[alt="overlay.png"]');
  await settled(page);
  const opacity = await page.locator('#preview img').nth(1).evaluate(async (img) => {
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(5, 5, 1, 1).data[3];
  });
  assert.equal(opacity, 0);
  const project = await readProject(await download(page, 'saveProject', join(temp, 'new.ordo')));
  assert.match(project.media[0], /^data:image\/jpeg;base64,/);
  assert.ok(project.media[0].length < input.length / 2);
  assert.match(project.media[1], /^data:image\/png;base64,/);
  assert.ok(project.media[1].length <= alpha.length);
});

test('Compression preserves a one-pixel annotation on a textured photo', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'figure');
  const original = await picture(page, 'annotated');
  await page.setInputFiles('#file-image', {
    name: 'annotation.png',
    mimeType: 'image/png',
    buffer: Buffer.from(original.split(',')[1], 'base64'),
  });
  await page.waitForSelector('.fileStrip img[alt="annotation.png"]');
  const saved = await readProject(await download(page, 'saveProject', join(temp, 'label.ordo')));
  assert.ok(saved.media[0] === original);
});

test('Save and Save As shrink legacy pictures once, including duplicate and hidden figures', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'pair');
  await page.click('#figureCount [data-count="1"]');
  const project = await readProject(await download(page, 'saveProject', join(temp, 'blank.ordo')));
  const fields = project.deck.slides.at(-1).fields;
  fields.image = { name: 'first.png', media: 0 };
  fields.image2 = { name: 'hidden.png', media: 0 };
  project.media = [await picture(page)];
  const path = join(temp, 'source.ordo');
  const original = gzipSync(JSON.stringify(project));
  await writeFile(path, original);
  await load(page, path);
  await page.evaluate(() => {
    window.encodes = 0;
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      window.encodes++;
      return original.apply(this, args);
    };
  });
  const compressed = await download(page, 'saveProject', join(temp, 'compressed.ordo'));
  assert.ok((await readFile(compressed)).length < original.length / 2);
  const smaller = await readProject(compressed);
  assert.equal(smaller.media.length, 1);
  assert.match(smaller.media[0], /^data:image\/jpeg;base64,/);
  const copy = smaller.deck.slides.at(-1).fields;
  assert.equal(copy.image.name, 'first.jpg');
  assert.equal(copy.image2.name, 'hidden.jpg');
  assert.equal(copy.image.media, copy.image2.media);
  assert.ok(original.equals(await readFile(path)));
  const live = await page.locator('#preview img').evaluate((img) => img.src);
  assert.ok(live === project.media[0]);
  const savedAs = await readProject(await download(page, 'saveAs', join(temp, 'copy.ordo')));
  assert.ok(savedAs.media[0] === smaller.media[0]);
  assert.equal(await page.evaluate(() => window.encodes), 1);
  const html = await download(page, 'exportHTML', join(temp, 'slides.html'));
  const source = await readFile(html, 'utf8');
  assert.ok(source.includes(smaller.media[0]) && !source.includes(project.media[0]));
  await load(page, compressed);
  await page.click('#figureCount [data-count="2"]');
  await settled(page);
  assert.equal(await page.locator('#preview img').count(), 2);
  const second = await readProject(await download(page, 'saveProject', join(temp, 'again.ordo')));
  assert.ok(second.media[0] === smaller.media[0], 'Repeat compression must not degrade the photo');
  assert.equal(await page.evaluate(() => window.encodes), 1);
});
