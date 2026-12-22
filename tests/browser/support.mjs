import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { before, after } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { root } from '../../scripts/files.mjs';
import { createSiteServer } from '../../scripts/server.mjs';

export const target = process.env.ORDO_TARGET || root;
export const layouts = ['text', 'columns', 'statement', 'equation', 'table', 'figure', 'pair'];
export const slideKinds = ['title', 'outline', 'section', ...layouts];

// Exercise the same subpath as GitHub Pages, including service worker scope.
async function serve(t) {
  const server = createSiteServer(target);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return 'http://127.0.0.1:' + server.address().port + '/ordo/';
}

// Each suite shares one browser. Each test gets its own origin, local storage and downloads.
export function setupEditor({ comparePixels = false } = {}) {
  let browser;
  before(async () => {
    // A single software rasterizer keeps antialiasing deterministic across screenshots.
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      args: comparePixels
        ? [
            '--disable-gpu',
            '--disable-skia-runtime-opts',
            '--num-raster-threads=1',
            '--disable-partial-raster',
          ]
        : [],
    });
  });
  after(async () => {
    await browser?.close();
  });
  return (t, options) => openEditor(t, browser, options);
}

async function openEditor(t, browser, { worker = false } = {}) {
  const url = await serve(t);
  const temp = await mkdtemp(join(tmpdir(), 'ordo-browser-'));
  const context = await browser.newContext({
    viewport: { width: 1440, height: 940 },
    locale: 'en-US',
    reducedMotion: 'reduce',
    serviceWorkers: worker ? 'allow' : 'block',
  });
  const errors = [];
  t.after(async () => {
    await context.close();
    await rm(temp, { recursive: true, force: true });
    assert.deepEqual(errors, [], 'Uncaught errors in the editor');
  });
  context.on('weberror', (err) => errors.push(err.error().stack));
  context.setDefaultTimeout(12000);
  // Use the download fallback instead of the host OS file picker.
  await context.addInitScript(() => {
    window.showSaveFilePicker = undefined;
    window.showOpenFilePicker = undefined;
  });
  const page = await context.newPage();
  const response = await page.goto(url);
  assert.ok(response.ok(), 'Missing index.html in ' + target);
  await ready(page);
  return { page, temp };
}

export async function ready(page) {
  await page.waitForSelector('#app:not([inert]) #preview .paper');
  await settled(page);
}

export async function settled(page) {
  await page.evaluate(async () => {
    // A scheduled repaint can discover another font after the edit.
    do {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    } while (document.fonts.status === 'loading');
  });
}

export function slide(page, index) {
  return page.locator('#strip .thumb[data-index="' + index + '"]');
}

export async function add(page, id) {
  await page.click('#addSlide');
  await page.click('#gallery [data-template="' + id + '"]');
  await settled(page);
}

export async function download(page, action, path) {
  if (action !== 'saveProject') await page.click('#saveToggle');
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.click('#' + action),
  ]);
  assert.equal(extname(file.suggestedFilename()), extname(path));
  await file.saveAs(path);
  await page.locator('#fileStatus').waitFor({ state: 'hidden' });
  return path;
}

export async function readProject(path) {
  const bytes = await readFile(path);
  const raw = bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes;
  return JSON.parse(raw);
}

export async function load(page, path) {
  await page.setInputFiles('#openFile', path);
  await page.waitForSelector("#snack:not([hidden]) #toastMessage:text('Loaded ')");
  await settled(page);
}
