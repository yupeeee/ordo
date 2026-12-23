import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { add, download, load, readProject, ready, setupEditor } from './support.mjs';

const openEditor = setupEditor();

// The background identifies the chosen page. A Symbol glyph exercises
// PDF.js's bundled fonts, even when a system font happens to be available.
function pdf(...colors) {
  const kids = colors.map((_, i) => `${3 + i * 2} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${colors.length} /Kids [${kids}] >>`,
  ];
  for (const color of colors) {
    const paint = `${color} rg 0 0 480 240 re f\n0 g BT /F 36 Tf 10 180 Td (a) Tj ET\n`;
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 480 240] ' +
        '/Resources << /Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Symbol >> >> >> ' +
        `/Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${paint.length} >>\nstream\n${paint}endstream`,
    );
  }
  let data = '%PDF-1.4\n';
  const xref = ['0000000000 65535 f \n'];
  for (const object of objects) {
    xref.push(`${String(data.length).padStart(10, '0')} 00000 n \n`);
    data += `${xref.length - 1} 0 obj\n${object}\nendobj\n`;
  }
  const start = data.length;
  data += `xref\n0 ${xref.length}\n${xref.join('')}trailer\n<< /Size ${xref.length} /Root 1 0 R >>\n`;
  return Buffer.from(`${data}startxref\n${start}\n%%EOF\n`);
}

async function checkFigure(page, name, color) {
  const image = page.locator(`#preview img[alt="${name}"]`);
  const result = await image.evaluate(async (img) => {
    await img.decode();
    const { naturalWidth: width, naturalHeight: height } = img;
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.canvas.width = 480;
    ctx.canvas.height = 240;
    ctx.drawImage(img, 0, 0, 480, 240);
    const pixel = [...ctx.getImageData(240, 120, 1, 1).data];
    const caption = ctx.getImageData(0, 0, 60, 80).data;
    const ink = new Uint32Array(caption.buffer).some((value) => (value & 0xffffff) === 0);
    return { width, height, pixel, ink };
  });
  assert.ok(result.width >= 960);
  assert.ok(Math.abs(result.width - 2 * result.height) <= 1);
  assert.deepEqual(result.pixel, [...color, 255]);
  assert.ok(result.ink, 'The PDF font was available to render the label');
}

test('A single PDF page imports offline and survives project reload and PDF export', async (t) => {
  const { page, temp } = await openEditor(t, { worker: true });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  await page.reload();
  await ready(page);
  assert.equal(await page.evaluate(() => typeof window.pdfjsLib), 'undefined');
  await add(page, 'figure');
  const accept = (await page.getAttribute('#file-image', 'accept')).split(',');
  assert.ok(accept.includes('application/pdf') && accept.includes('.pdf'));
  await page.setInputFiles('#file-image', {
    name: 'chart.v1.PDF',
    mimeType: 'application/octet-stream',
    buffer: pdf('1 0 0'),
  });
  await checkFigure(page, 'chart.v1.png', [255, 0, 0]);
  assert.ok(await page.isHidden('#pdfPicker'));
  const file = await download(page, 'saveProject', join(temp, 'chart.ordo'));
  const record = await readProject(file);
  assert.match(record.media[0], /^data:image\/png;base64,iVBORw0KGgo/);
  await page.reload();
  await ready(page);
  await load(page, file);
  await checkFigure(page, 'chart.v1.png', [255, 0, 0]);
  const exported = await download(page, 'exportPDF', join(temp, 'chart.pdf'));
  assert.match((await readFile(exported)).toString('latin1'), /\/Subtype \/Image/);
});

test('A grid uses the chosen PDF page and keeps it on cancellation or invalid input', async (t) => {
  const { page } = await openEditor(t);
  await add(page, 'pair');
  const file = { name: 'plots.pdf', mimeType: 'application/pdf', buffer: pdf('1 0 0', '0 0 1') };
  await page.setInputFiles('#file-image2', file);
  await page.waitForSelector('#pdfPage');
  assert.equal(await page.inputValue('#pdfPage'), '1');
  await page.fill('#pdfPage', '3');
  assert.ok(await page.isDisabled('#pdfInsert'));
  await page.fill('#pdfPage', '1');
  await page.click('#pdfNext');
  assert.equal(await page.inputValue('#pdfPage'), '2');
  await page.click('#pdfInsert');
  await checkFigure(page, 'plots-p2.png', [0, 0, 255]);

  await page.setInputFiles('#file-image2', { ...file, name: 'replacement.pdf' });
  await page.waitForSelector('#pdfPage');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#pdfPicker', { state: 'hidden' });
  await checkFigure(page, 'plots-p2.png', [0, 0, 255]);
  await page.setInputFiles('#file-image2', { ...file, buffer: Buffer.from('broken') });
  await page.waitForSelector('#pdfPicker', { state: 'hidden' });
  await page.getByText('Could not open this PDF. Try another file.').waitFor();
  await checkFigure(page, 'plots-p2.png', [0, 0, 255]);
  await page.click('#undo');
  assert.equal(await page.locator('#preview img').count(), 0);
});

test('Standalone HTML can import a new PDF from disk offline', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'figure');
  const html = await download(page, 'exportHTML', join(temp, 'offline.html'));
  const portable = await page.context().newPage();
  await page.context().setOffline(true);
  await portable.goto(pathToFileURL(html).href);
  await ready(portable);
  await portable.setInputFiles('#file-image', {
    name: 'offline.pdf',
    mimeType: 'application/pdf',
    buffer: pdf('0 1 0'),
  });
  await checkFigure(portable, 'offline.png', [0, 255, 0]);
});
