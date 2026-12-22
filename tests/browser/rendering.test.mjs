import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  add,
  download,
  layouts,
  load,
  readProject,
  ready,
  settled,
  setupEditor,
  slide,
  slideKinds,
  target,
} from './support.mjs';

const openEditor = setupEditor({ comparePixels: true });
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function checkHeader(page, width, art, accent = '#d90b40') {
  await page.setViewportSize({ width, height: 900 });
  await ready(page);
  const logo = page.locator('h1 picture img');
  await logo.waitFor({ state: 'visible' });
  assert.equal(await logo.getAttribute('alt'), 'ordo');
  const selected = await logo.evaluate(async (img) => {
    await img.decode();
    return img.currentSrc;
  });
  const original = await readFile(join(target, 'assets/brand', art), 'utf8');
  if (page.url().startsWith('file:')) {
    assert.match(selected, /^data:image\/svg\+xml;base64,/);
    const embedded = Buffer.from(selected.split(',')[1], 'base64').toString('utf8');
    assert.equal(embedded, original);
  } else {
    assert.equal(new URL(selected).pathname, '/ordo/assets/brand/' + art);
    const svg = await page.evaluate(async (url) => (await fetch(url)).text(), selected);
    assert.equal(svg, original);
  }
  const metrics = await page.locator('header.bar').evaluate((bar) => {
    const style = getComputedStyle(bar);
    return {
      chrome: style.getPropertyValue('--action').trim().toLowerCase(),
      accent: style.getPropertyValue('--accent').trim().toLowerCase(),
      headerOverflow: bar.scrollWidth - bar.clientWidth,
      documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  assert.equal(metrics.chrome, '#d90b40');
  assert.equal(metrics.accent, accent);
  assert.ok(metrics.headerOverflow <= 1, 'Header exceeds ' + width + 'px');
  assert.ok(metrics.documentOverflow <= 1, 'Page exceeds ' + width + 'px');
}

async function checkGallery(page, trigger) {
  await page.click(trigger);
  await page.waitForSelector('#templates[open] #gallery .choice .paper');
  await settled(page);
  const metrics = await page.locator('#gallery').evaluate((gallery) => {
    const frames = [...gallery.querySelectorAll('[data-template] .frame')];
    return {
      layouts: frames.map((frame) => frame.closest('[data-template]').dataset.template),
      fits:
        frames.every((frame) => frame.clientWidth > 0 && frame.clientHeight > 0) &&
        gallery.scrollWidth <= gallery.clientWidth + 1,
    };
  });
  assert.deepEqual(metrics.layouts, layouts);
  assert.ok(metrics.fits, 'All layout previews fit in the gallery without horizontal scrolling');
  await page.click('#closeTemplates');
}

test('The Ordo logo and layout gallery fit desktop and phone screens online and offline', async (t) => {
  const { page, temp } = await openEditor(t);
  await checkHeader(page, 1440, 'Logo-Color.svg');
  await checkGallery(page, '#addSlide');
  await checkHeader(page, 390, 'Symbol-Color.svg');
  await checkGallery(page, '#quickAdd');
  await checkHeader(page, 1440, 'Logo-Color.svg');
  const html = await download(page, 'exportHTML', join(temp, 'branded.html'));
  await page.context().setOffline(true);
  const portable = await page.context().newPage();
  await portable.goto(pathToFileURL(html).href);
  await checkHeader(portable, 1440, 'Logo-Color.svg');
  await checkGallery(portable, '#addSlide');
  await checkHeader(portable, 390, 'Symbol-Color.svg');
});

async function useNativeSize(page) {
  // Keep the preview at its native size so scaling cannot hide layout changes.
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addStyleTag({
    content: '#usable { position: fixed; left: 400px; top: 160px; width: 960px; height: 720px }',
  });
}

async function snapshot(page, ratio) {
  await page.mouse.move(0, 0);
  await ready(page);
  const paper = page.locator('#preview > .paper');
  const { width, height } = await paper.boundingBox();
  assert.equal(width, 960);
  assert.equal(height, ratio === '16:9' ? 540 : 720);
  const png = await paper.screenshot({ animations: 'disabled', caret: 'hide' });
  return digest(png);
}

test('Fitted slide text keeps descenders visible on the last line', async (t) => {
  const { page } = await openEditor(t);
  await useNativeSize(page);
  await slide(page, 2).click();
  for (const [layout, key, text] of [
    ['section', 'title', 'Typography'],
    ['columns', 'h1', 'Mapping'],
    ['figure', 'h1', 'Grouping'],
    ['statement', 'body', Array(50).fill('ypgqj').join(' ')],
  ]) {
    if (layout !== 'section') await add(page, layout);
    await page.fill('#fields [data-key="' + key + '"]', text);
    for (const ratio of ['16:9', '4:3']) {
      await page.click('[data-ratio="' + ratio + '"]');
      const original = await snapshot(page, ratio);
      const zone = page.locator('#preview .zone').filter({ hasText: text });
      const fits = await zone.evaluate((frame) => {
        const inner = frame.querySelector('.content');
        return inner.scrollHeight <= frame.clientHeight;
      });
      assert.ok(fits, layout + ' lines fit in ' + ratio);
      // Removing the clip must not reveal any missing parts of the letters.
      await zone.evaluate((frame) => (frame.style.overflow = 'visible'));
      assert.equal(await snapshot(page, ratio), original, layout + ' clips text in ' + ratio);
    }
  }
});

async function captureDeck(page, temp) {
  const snapshots = {};
  assert.equal(await page.locator('#strip .thumb').count(), slideKinds.length);
  for (const ratio of ['16:9', '4:3']) {
    await page.click('[data-ratio="' + ratio + '"]');
    for (const [index, kind] of slideKinds.entries()) {
      await slide(page, index).click();
      snapshots[ratio + ' ' + kind] = await snapshot(page, ratio);
    }
    const pdf = await download(page, 'exportPDF', join(temp, ratio.replace(':', '-') + '.pdf'));
    snapshots[ratio + ' PDF'] = digest(await readFile(pdf));
  }
  return snapshots;
}

test('Project and HTML round trips preserve every slide and PDF at both aspect ratios', async (t) => {
  const { page, temp } = await openEditor(t);
  await page.click('#chooseColor');
  await page.click('[data-color="Electric blue"]');
  await checkHeader(page, 1440, 'Logo-Color.svg', '#0036ff');
  await page.fill('#fields [data-key="title"]', 'Why Do Neural Networks Remember $x_1$?');
  await page.fill('#fields [data-key="name"]', '이수민');
  await page.fill('#footer', 'Research seminar');
  for (const layout of layouts) await add(page, layout);

  await useNativeSize(page);
  const snapshots = await captureDeck(page, temp);
  const project = await download(page, 'saveProject', join(temp, 'talk.ordo'));
  const html = await download(page, 'exportHTML', join(temp, 'talk.html'));
  const expected = await readProject(project);
  assert.deepEqual(
    expected.deck.slides.map((slide) => slide.id),
    slideKinds,
  );

  for (const path of [project, html]) {
    await page.click('#saveToggle');
    await page.click('#newProject');
    assert.equal(await page.locator('#strip .thumb').count(), 3);
    await load(page, path);
    const saved = await download(page, 'saveProject', join(temp, 'roundtrip.ordo'));
    const actual = await readProject(saved);
    assert.deepEqual(actual.deck, expected.deck);
    assert.deepEqual(actual.media, expected.media);
    assert.deepEqual(await captureDeck(page, temp), snapshots);
  }
});

test('List and Columns toolbars cover the fields scrolling behind them', async (t) => {
  const { page } = await openEditor(t);
  for (const layout of ['text', 'columns']) {
    await page.setViewportSize({ width: 1440, height: 800 });
    await add(page, layout);
    await page.click('#addPoint');
    await page.click('#addPoint');
    await page.mouse.move(0, 0);
    for (const [width, height] of [
      [1440, 800],
      [1024, 600],
      [390, 500],
    ]) {
      await page.setViewportSize({ width, height });
      await settled(page);
      const heading = page.locator('#fields [data-key=h1]');
      await heading.focus();
      await heading.evaluate((input) =>
        input.scrollIntoView({ block: 'start', container: 'nearest' }),
      );
      await settled(page);

      // The inspector scrolls on desktop and the whole page scrolls on phones.
      const fields = await page.locator('#fields').boundingBox();
      const bar = await page.locator('.pointBar').boundingBox();
      const top = Math.max(0, fields.y);
      assert.ok(Math.abs(bar.y - top) < 1, layout + ' has a gap above the toolbar at ' + width);

      // Hiding the input and its focus ring should change no pixels across the pinned row.
      const clip = { x: fields.x, y: top, width: fields.width, height: Math.floor(bar.height) };
      const toolbar = async () =>
        digest(await page.screenshot({ clip, caret: 'hide', animations: 'disabled' }));
      const visible = await toolbar();
      await heading.evaluate((input) => (input.style.opacity = '0'));
      assert.equal(await toolbar(), visible, layout + ' shows through the toolbar at ' + width);
      await heading.evaluate((input) => input.style.removeProperty('opacity'));
    }
  }
});
