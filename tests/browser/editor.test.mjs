import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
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

const openEditor = setupEditor();

test('Pages loads the editor directly from separate source modules, styles and fonts', async (t) => {
  const { page } = await openEditor(t);
  const resources = await page.evaluate(() =>
    performance.getEntriesByType('resource').map(({ name }) => new URL(name).pathname),
  );
  for (const name of [
    'src/main.js',
    'src/editor/preview.js',
    'src/slides/registry.js',
    'src/styles/editor.css',
    'src/slides/table/table.css',
    'vendor/katex/katex.min.js',
    'vendor/katex/katex.min.css',
  ]) {
    assert.ok(resources.includes('/ordo/' + name), 'Missing request for ' + name);
  }
  assert.ok(resources.some((name) => name.includes('/assets/fonts/OrdoLatin-')));
  assert.ok(!resources.some((name) => /\/(Pretendard|OrdoMyeongjo|KaTeX_Math)-/.test(name)));
  assert.ok(!resources.some((name) => /\/(catalog|packs)\.json$/.test(name)));
  assert.ok(resources.every((name) => !name.startsWith('/ordo/dist/')));
});

test('The opening screen shows progress until the editor tools are available', async (t) => {
  const { page } = await openEditor(t);
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/src/editor/preview.js', async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await page.reload({ waitUntil: 'commit' });
    await page.waitForSelector('#openingStep:text("Loading editor tools")');
    assert.ok(await page.locator('#opening img').evaluate((image) => image.naturalWidth > 0));
    const progress = page.getByRole('progressbar', { name: 'Opening ordo' });
    const { value, label } = await progress.evaluate((bar) => ({
      value: Number(bar.getAttribute('aria-valuenow')),
      label: document.getElementById('openingPercent').textContent,
    }));
    assert.ok(value > 0 && value < 100);
    assert.equal(label, value + '%');
    assert.equal(await page.locator('#app').count(), 0);
  } finally {
    release();
  }
  await ready(page);
  assert.equal(await page.locator('#opening').count(), 0);
});

test('A missing stylesheet offers a retry and keeps the unstyled editor hidden', async (t) => {
  const { page } = await openEditor(t);
  const missing = '**/src/styles/slides.css';
  await page.route(missing, (route) => route.abort());
  await page.reload();
  await page.waitForSelector('#openingRetry');
  assert.equal(await page.locator('#app').count(), 0);
  await page.unroute(missing);
  await page.click('#openingRetry');
  await ready(page);
  assert.equal(await page.locator('#opening').count(), 0);
});

test('Edits made during font loading settle to the same layout as edits made afterwards', async (t) => {
  const { page } = await openEditor(t);
  const field = '#fields [data-key=title]';
  const text = 'How do neural networks remember and generalize?';
  await page.fill(field, text);
  await settled(page);
  const preview = await page.innerHTML('#preview .paper');

  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/*.woff', async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#openingStep:text("Loading fonts")');
    assert.ok(await page.locator('#app').evaluate((app) => app.inert));
    // A stalled font must eventually give way to the editable fallback layout.
    await page.waitForSelector('#app:not([inert]) #preview .paper');
    await page.fill(field, text);
    await page.waitForSelector('#preview .titleLine:has-text("generalize")');
    assert.equal(await page.evaluate(() => document.fonts.status), 'loading');
  } finally {
    release();
  }
  await settled(page);
  assert.equal(await page.innerHTML('#preview .paper'), preview);
  assert.ok(await page.locator(field).evaluate((input) => document.activeElement === input));
});

test('New presentation restores the Cherry title example without changing saved work', async (t) => {
  const { page, temp } = await openEditor(t);
  const title = page.locator('#fields [data-key="title"]');
  const pressed = (color) => page.getAttribute('[data-color="' + color + '"]', 'aria-pressed');
  const checkCover = async () => {
    await settled(page);
    assert.equal(await title.inputValue(), 'Write your title here');
    assert.equal(await pressed('Cherry'), 'true');
    assert.equal(await page.textContent('#emphasisCount'), '2');
    const bold = page.locator('#preview .titleLine [data-emphasis="bold"]');
    const accent = page.locator('#preview .titleLine [data-emphasis="accent"]');
    assert.equal((await bold.textContent()).trim(), 'title');
    assert.ok(await bold.evaluate((el) => Number(getComputedStyle(el).fontWeight) >= 700));
    assert.equal((await accent.textContent()).trim(), 'here');
    assert.equal(await accent.evaluate((el) => getComputedStyle(el).color), 'rgb(217, 11, 64)');
  };
  await checkCover();
  await page.click('[data-ratio="4:3"]');
  await checkCover();
  await title.fill('My research project');
  await page.click('#chooseColor');
  await page.click('[data-color=Emerald]');
  assert.equal(await page.textContent('#emphasisCount'), '0');
  const file = await download(page, 'saveProject', join(temp, 'research.ordo'));
  await page.click('#saveToggle');
  await page.click('#newProject');
  await checkCover();
  await load(page, file);
  assert.equal(await title.inputValue(), 'My research project');
  assert.equal(await page.textContent('#emphasisCount'), '0');
  assert.equal(await pressed('Emerald'), 'true');
});

test('New tabs and reloads start fresh without storing browser drafts', async (t) => {
  const { page } = await openEditor(t);
  const title = '#fields [data-key="title"]';
  await page.fill(title, 'Work in progress');
  await page.fill('#footer', 'Private notes');
  await add(page, 'statement');

  const other = await page.context().newPage();
  await other.goto(page.url());
  await ready(other);
  assert.equal(await other.inputValue(title), 'Write your title here');
  assert.equal(await other.textContent('#slideCount'), '3');
  assert.equal(await page.textContent('#slideCount'), '4');

  await page.reload();
  await ready(page);
  assert.equal(await page.inputValue(title), 'Write your title here');
  assert.equal(await page.inputValue('#footer'), '');
  assert.equal(await page.textContent('#slideCount'), '3');
  assert.ok(await page.isDisabled('#undo'));
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
});

test('Language changes preserve edits and history while each new page starts in English', async (t) => {
  const { page } = await openEditor(t);
  const toggle = page.locator('#languageToggle');
  const title = page.locator('#fields [data-key=title]');
  assert.equal(await toggle.innerText(), 'ENG');
  await title.fill('Save');
  await settled(page);
  const name = page.locator('#fields [data-key=name]');
  assert.equal(await name.inputValue(), 'Your name here');
  await toggle.click();
  const menu = page.locator('#languageMenu');
  assert.equal(await menu.locator('[aria-checked=true]').getAttribute('data-language'), 'en');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await settled(page);
  assert.ok(await menu.isHidden());
  assert.ok(await toggle.evaluate((el) => el === document.activeElement));
  assert.equal(await toggle.innerText(), '한');
  assert.equal(await page.getAttribute('html', 'lang'), 'ko');
  assert.equal(await page.innerText('#saveProject'), '저장');
  assert.equal(await page.innerText('#selectedName'), '제목');
  assert.equal(await title.getAttribute('placeholder'), '발표 제목');
  assert.equal(await page.innerText('#position'), '슬라이드 1 / 3');
  assert.equal(await title.inputValue(), 'Save');
  assert.equal(await name.inputValue(), '발표자 이름');
  assert.match(await page.innerText('#preview'), /Save[\s\S]*발표자 이름/);
  await page.click('#undo');
  assert.equal(await title.inputValue(), '발표 제목을 입력하세요');
  await page.click('#redo');
  assert.equal(await title.inputValue(), 'Save');
  await page.click('#addSlide');
  await page.getByRole('button', { name: '연구', exact: true }).click();
  assert.match(await page.innerText('#gallery [data-template=table]'), /지표 1/);
  assert.match(await page.innerText('#gallery [data-template=pair]'), /그림 1 설명/);
  await page.getByRole('button', { name: '표', exact: true }).click();
  assert.equal(await page.innerText('#selectedName'), '표');
  await page.click('#gridPaste');
  const table = page.locator('#fields [data-key=rows]');
  assert.match(await table.inputValue(), /^그룹 \| 지표 1/);
  await table.fill('Group\t값\nA\t1\n');
  await toggle.click();
  await menu.locator('[data-language=en]').click();
  assert.equal(await page.innerText('#selectedName'), 'Table');
  assert.ok(await table.isVisible());
  assert.equal(await table.inputValue(), 'Group\t값\nA\t1\n');
  await toggle.click();
  await menu.locator('[data-language=ko]').click();
  await page.click('#saveToggle');
  await page.click('#newProject');
  await settled(page);
  assert.equal(await toggle.innerText(), '한');
  assert.equal(await title.inputValue(), '발표 제목을 입력하세요');
  assert.equal(await page.innerText('#slideCount'), '3');
  const fonts = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((entry) => entry.name),
  );
  assert.ok(fonts.some((name) => name.includes('OrdoKoreanUI-')));
  assert.ok(!fonts.some((name) => name.includes('/Pretendard-')));
  assert.equal(await page.evaluate(() => localStorage.getItem('ordo.language')), null);
  // An old saved preference must not override English on startup.
  await page.evaluate(() => localStorage.setItem('ordo.language', 'ko'));
  const other = await page.context().newPage();
  await other.goto(page.url());
  await ready(other);
  assert.equal(await other.innerText('#languageToggle'), 'ENG');
  assert.equal(await toggle.innerText(), '한');
  await page.reload();
  await ready(page);
  assert.equal(await toggle.innerText(), 'ENG');
  assert.equal(await title.inputValue(), 'Write your title here');
  assert.equal(await page.innerText('#saveProject'), 'Save');
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
  assert.ok(await page.isDisabled('#undo'));
});

test('The square language control and its choices fit a phone with browser storage blocked', async (t) => {
  const { page } = await openEditor(t);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Disabled', 'SecurityError');
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 710 });
  await page.reload();
  await ready(page);
  for (const code of ['ko', 'en']) {
    const toggle = page.locator('#languageToggle');
    const bounds = await toggle.boundingBox();
    assert.equal(bounds.width, bounds.height);
    await toggle.click();
    await settled(page);
    const menu = page.locator('#languageMenu');
    const fits = await menu.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth;
    });
    assert.ok(fits, 'The choices must stay inside the menu');
    await menu.locator('[data-language=' + code + ']').click();
    assert.equal(await page.getAttribute('html', 'lang'), code);
  }
});

test('Starter content fits each layout at both aspect ratios', async (t) => {
  const { page } = await openEditor(t);
  for (const id of layouts) await add(page, id);
  for (const ratio of ['16:9', '4:3']) {
    await page.click('[data-ratio="' + ratio + '"]');
    for (const [index, id] of slideKinds.entries()) {
      await slide(page, index).click();
      await settled(page);
      const description = id + ' in ' + ratio;
      assert.equal(await page.textContent('#notice'), '', description);
      assert.equal(await page.locator('#preview .katex-error').count(), 0, description);
      if (id === 'equation') assert.ok(await page.locator('#preview .katex').count(), description);
      if (id !== 'title')
        assert.match(await page.textContent('#preview'), /Your section title/, description);
    }
  }
});

test('Outline, heading links, formatting, undo, redo and presentation navigation', async (t) => {
  const { page } = await openEditor(t);
  assert.equal(await page.locator('#strip .protectedSlide').count(), 3);
  await slide(page, 2).press('Delete');
  assert.equal(await page.locator('#slideCount').textContent(), '3');

  // Exercise adding a subsection to an empty section, independently of the examples.
  await slide(page, 2).click();
  await page.fill('#fields [data-key=subs]', '');
  await page.click('#outlineToggle');
  await page.fill('#outlineLine0', 'Methods');
  await page.press('#outlineLine0', 'End');
  await page.press('#outlineLine0', 'Enter');
  await page.press('#outlineLine1', 'Tab');
  await page.fill('#outlineLine1', 'Training');
  await page.click('#outlineDone');
  await add(page, 'statement');
  const text = page.locator('#fields [data-key="body"]');
  await text.fill('An important result');
  await text.selectText();
  await page.click('#formatBar [data-style="accent"]');
  await page.waitForSelector('#preview [data-emphasis~="accent"]');
  await page.click('#undo');
  assert.equal(await page.locator('#preview [data-emphasis]').count(), 0);
  await page.click('#redo');
  await page.waitForSelector('#preview [data-emphasis~="accent"]');

  await page.click('#outlineToggle');
  await page.fill('#outlineLine1', 'Fine-tuning');
  await page.click('#outlineDone');
  await slide(page, 3).click();
  const preview = await page.locator('#preview').textContent();
  assert.match(preview, /1\.1/);
  assert.match(preview, /Fine-tuning/);
  await slide(page, 1).click();
  assert.match(await page.locator('#preview').textContent(), /Methods/);
  await page.click('#present');
  const stage = page.locator('#presentation .showCanvas');
  assert.equal(await stage.getAttribute('aria-label'), 'Slide 1 of 4');
  await page.keyboard.press('ArrowRight');
  assert.equal(await stage.getAttribute('aria-label'), 'Slide 2 of 4');
  await page.keyboard.press('End');
  assert.equal(await stage.getAttribute('aria-label'), 'Slide 4 of 4');
  await page.keyboard.press('Escape');
  await stage.waitFor({ state: 'hidden' });
  assert.equal(await text.inputValue(), 'An important result');
  await slide(page, 3).press('Delete');
  assert.equal(await page.locator('#slideCount').textContent(), '3');
});

test('Offline citations, generated References and tables survive a project round trip', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'table');
  await page.click('#gridPaste');
  await page.fill('#fields [data-key="rows"]', 'Study\tResult\nFirst\t"One | two"\nSecond\tThree');
  await page.click('#gridCells');
  const cell = page.locator('.tableCell[data-row="1"][data-col="1"]');
  assert.equal(await cell.inputValue(), 'One | two');
  await cell.selectText();
  await page.click('#formatBar [data-style="bold"]');
  await page.click('#expandTable');
  await page.click('#tableColumnsLess');
  await page.click('#tableColumnsMore');
  assert.equal(await cell.inputValue(), 'One | two');
  await page.click('#gridDone');
  // The dialog's close handler moves the cells back to the inspector and
  // restores keyboard focus. Wait for that move before entering shortcuts.
  await page.waitForSelector('#fields #expandTable');
  await page.waitForSelector('#preview [data-emphasis~="bold"]');
  for (const row of [1, 2]) {
    const source = page.locator('.tableCell[data-row="' + row + '"][data-col="0"]');
    await source.click();
    await source.press('End');
    await source.press('Control+k');
    await page.click('#citeBrowse');
    await page.selectOption('#indexVenue', 'AAAI');
    await page.selectOption('#indexYear', '2026');
    await page
      .locator('#indexList .paperChoice')
      .nth(row - 1)
      .click();
    await page.click('#citeInsert');
    await settled(page);
    assert.equal(await page.locator('#preview a.citationLink').count(), row);
    // The existing editor creates a References page at the second distinct paper.
    assert.equal(await page.locator('.referenceThumb').count(), row - 1);
  }
  const project = await download(page, 'saveProject', join(temp, 'cited.ordo'));
  await page.reload();
  await ready(page);
  await load(page, project);
  assert.equal(await cell.inputValue(), 'One | two');
  assert.equal(await page.locator('#preview a.citationLink').count(), 2);
  await page.click('.referenceThumb');
  assert.match(await page.locator('#preview').innerText(), /References/);
  assert.ok(await page.isHidden('#clearSlide'));
  await slide(page, 3).click();
  await page.click('#clearSlide');
  assert.equal(await page.locator('.referenceThumb').count(), 0);
  assert.equal(await page.locator('#preview a.citationLink').count(), 0);
  assert.equal(await cell.inputValue(), '');
  await page.click('#toastUndo');
  assert.equal(await cell.inputValue(), 'One | two');
  assert.equal(await page.locator('#preview a.citationLink').count(), 2);
  await page.click('.referenceThumb');
  const file = await download(page, 'exportPDF', join(temp, 'cited.pdf'));
  const pdf = (await readFile(file)).toString('latin1');
  assert.ok(pdf.includes('/Type /Pages /Count 5 '));
  assert.ok(pdf.includes('/Subtype /Link'));
});

test('Project media, equations, import, editable offline HTML and PDF', async (t) => {
  const { page, temp } = await openEditor(t);
  const title = '학습과 기억 $x_1$';
  await page.fill('#fields [data-key="title"]', title);
  await page.click('[data-ratio="4:3"]');
  await page.click('#chooseColor');
  await page.click('[data-color="Violet"]');
  await page.fill('#footer', 'A < B & C > D');
  await add(page, 'equation');
  await page.fill('#fields [data-key="formula"]', String.raw`\frac{\alpha}{2} + \sqrt{x}`);
  await page.waitForSelector('#preview .katex');
  await add(page, 'equation');
  assert.match(await page.locator('#preview').textContent(), /\(2\)/);
  await add(page, 'pair');
  const icon = resolve(target, 'assets/icons/icon-192.png');
  for (const selector of ['#file-image', '#file-image2']) {
    await page.setInputFiles(selector, icon);
  }
  await page.locator('#preview img').nth(1).waitFor();
  const path = await download(page, 'saveProject', join(temp, 'talk.ordo'));
  const record = await readProject(path);
  assert.equal(record.format, 'ordo-project');
  assert.equal(record.version, 1);
  assert.equal(record.deck.version, 5);
  assert.equal(record.deck.settings.accent, 'Violet');
  assert.equal(record.deck.settings.ratio, '4:3');
  assert.equal(record.deck.slides[0].fields.title, title);
  assert.equal(record.media.length, 1, 'Identical images should share a media entry');
  assert.ok(!('fileTargetId' in record.deck));

  await page.click('#saveToggle');
  await page.click('#newProject');
  await load(page, path);
  assert.equal(await page.locator('#preview img').count(), 2);
  assert.equal(await page.inputValue('#footer'), 'A < B & C > D');
  await page.setInputFiles('#openFile', {
    name: 'broken.ordo',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('{"format":"ordo-project","deck":{}}'),
  });
  await page.waitForSelector('#fileNote:text("Your current slides were kept")');
  await page.click('#fileCancel');
  assert.equal(await page.locator('#slideCount').textContent(), '6');
  const html = await download(page, 'exportHTML', join(temp, 'talk.html'));
  const dataScript = (await readFile(html, 'utf8')).match(
    /<script id="ordoData" type="application\/json">(.+?)<\/script>/,
  );
  assert.ok(dataScript, 'The standalone HTML must include its editable deck');
  const embedded = JSON.parse(dataScript[1]);
  assert.equal(embedded.format, 'ordo-slides');
  assert.equal(embedded.version, 1);
  assert.equal(embedded.deck.slides.at(-1).fields.image.data, record.media[0]);
  const offline = await page.context().newPage();
  await page.context().setOffline(true);
  await offline.goto(pathToFileURL(html).href);
  await ready(offline);
  assert.equal(await offline.locator('#preview img').count(), 2);
  assert.equal(await offline.locator('link[rel="manifest"], [data-hosted]').count(), 0);
  await slide(offline, 0).click();
  assert.equal(await offline.inputValue('#fields [data-key="title"]'), title);
  await offline.fill('#fields [data-key="title"]', title + ' revisited');
  const second = await download(offline, 'exportHTML', join(temp, 'edited.html'));
  await offline.reload();
  await ready(offline);
  await slide(offline, 0).click();
  assert.equal(await offline.inputValue('#fields [data-key="title"]'), title);
  await offline.goto(pathToFileURL(second).href);
  await ready(offline);
  assert.equal(await offline.inputValue('#fields [data-key="title"]'), title + ' revisited');
  const pdf = await download(offline, 'exportPDF', join(temp, 'talk.pdf'));
  const data = (await readFile(pdf)).toString('latin1');
  for (const token of [
    '%PDF-1.7',
    '/Type /Pages /Count 6 ',
    '/FontFile2',
    '/Subtype /Image',
    '/MediaBox [0 0 720 540]',
    '%%EOF',
  ]) {
    assert.ok(data.includes(token), 'Missing ' + token);
  }
  await load(page, second);
  assert.equal(await page.inputValue('#fields [data-key="title"]'), title + ' revisited');
});

test('Installed editor and paper packs survive an offline reload under /ordo/', async (t) => {
  const { page, temp } = await openEditor(t, { worker: true });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  const response = await page.reload();
  assert.ok(response.fromServiceWorker());
  await ready(page);
  await add(page, 'statement');
  await page.press('#fields [data-key="body"]', 'Control+k');
  await page.click('#citeBrowse');
  await page.selectOption('#indexVenue', 'AAAI');
  await page.selectOption('#indexYear', '2026');
  await page.locator('#indexList .paperChoice').first().click();
  await page.click('#citeInsert');
  const citation = await page.locator('#preview a.citationLink').getAttribute('href');
  assert.ok(citation);

  // Every dependency used to create a portable file must be available in
  // the installed app, even if nobody had exported before going offline.
  const file = await download(page, 'exportHTML', join(temp, 'installed.html'));
  const portable = await page.context().newPage();
  await portable.goto(pathToFileURL(file).href);
  await ready(portable);
  assert.equal(await portable.locator('#preview a.citationLink').getAttribute('href'), citation);
  assert.equal(await portable.locator('link[rel="stylesheet"], [data-hosted]').count(), 0);
  await portable.click('#languageToggle');
  await portable.click('[data-language=ko]');
  assert.equal(await portable.innerText('#saveProject'), '저장');
  assert.equal(await portable.locator('#preview a.citationLink').getAttribute('href'), citation);
  await slide(portable, 0).click();
  await portable.fill('#fields [data-key="title"]', 'Updated offline $x_1$');
  const edited = await download(portable, 'exportHTML', join(temp, 'installed-edited.html'));
  await portable.goto(pathToFileURL(edited).href);
  await ready(portable);
  assert.equal(await portable.inputValue('#fields [data-key="title"]'), 'Updated offline $x_1$');
  await portable.waitForSelector('#preview .katex');
});

test('Drag and fold slides, insert OpenReview BibTeX and reuse the citation offline', async (t) => {
  const { page } = await openEditor(t);
  await add(page, 'equation');
  await add(page, 'statement');
  const box = await slide(page, 3).boundingBox();
  await slide(page, 4).dragTo(slide(page, 3), {
    targetPosition: { x: box.width / 2, y: box.height / 4 },
  });
  assert.match(await slide(page, 3).getAttribute('aria-label'), /Statement/);
  assert.match(await slide(page, 4).getAttribute('aria-label'), /Equation/);
  await page.click('#foldAll');
  assert.equal(await slide(page, 4).isVisible(), false);
  await page.click('#foldAll');
  await slide(page, 3).click();
  await page.context().setOffline(true);
  const field = page.locator('#fields [data-key="body"]');
  await field.fill('Findings');
  await field.press('Control+k');
  const link = 'https://openreview.net/forum?id=OrdoExample';
  await page.fill(
    '#citeQuery',
    '@inproceedings{demo, title={Ordo test paper}, author={Jane Doe}, year={2024}, booktitle={ICLR}, url={' +
      link +
      '}}',
  );
  assert.equal(await page.inputValue('#citeTitle'), 'Ordo test paper');
  await page.click('#citeInsert');
  await field.press('End');
  await field.press('Control+k');
  await page.click('#citeList .paperChoice');
  await settled(page);
  const links = page.locator('#preview a.citationLink');
  assert.equal(await links.count(), 2);
  assert.equal(await links.first().getAttribute('href'), link);
  assert.equal(await page.locator('.referenceThumb').count(), 0);
});

test('Simulated .ordo launch, explicit reopening and file conflict detection', async (t) => {
  const { page, temp } = await openEditor(t);
  const title = '#fields [data-key="title"]';
  await page.fill(title, 'Original file');
  const bytes = await readFile(await download(page, 'saveProject', join(temp, 'original.ordo')));
  await page.fill(title, 'Unsaved edits');

  // Simulate the OS handoff using a real handle in Chromium's private storage.
  // This only touches the isolated test origin and never opens the system picker.
  const launched = await page.context().newPage();
  await launched.addInitScript(() => {
    Object.defineProperty(window, 'launchQueue', {
      value: {
        setConsumer(consume) {
          window.consumeLaunch = consume;
        },
      },
    });
  });
  await launched.goto(page.url() + '?open=ordo');
  await launched.waitForFunction(() => typeof window.consumeLaunch === 'function');
  await launched.evaluate(async (data) => {
    const dir = await navigator.storage.getDirectory();
    const file = await dir.getFileHandle('opened.ordo', { create: true });
    const writer = await file.createWritable();
    await writer.write(Uint8Array.from(atob(data), (char) => char.charCodeAt(0)));
    await writer.close();
    window.consumeLaunch({ files: [file] });
  }, bytes.toString('base64'));
  await launched.waitForSelector('#toastMessage:text("Opened opened.ordo")');
  assert.equal(await launched.inputValue(title), 'Original file');
  assert.equal(await launched.locator('#undo').isDisabled(), true);
  await launched.fill(title, 'Edited file');
  await launched.click('#saveProject');
  await launched.waitForSelector('#toastMessage:text("Saved to opened.ordo")');
  await launched.reload();
  await ready(launched);
  assert.equal(await launched.inputValue(title), 'Write your title here');
  assert.doesNotMatch(await launched.title(), /opened\.ordo/);
  await launched.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    window.consumeLaunch({ files: [await dir.getFileHandle('opened.ordo')] });
  });
  await launched.waitForSelector('#toastMessage:text("Opened opened.ordo")');
  assert.equal(await launched.inputValue(title), 'Edited file');
  await launched.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const file = await dir.getFileHandle('opened.ordo');
    const edit = await file.createWritable();
    await edit.write('External change');
    await edit.close();
  });
  await launched.fill(title, 'Would overwrite the file');
  await launched.click('#saveProject');
  await launched.waitForSelector('#fileNote:text("changed outside this editor")');
  const untouched = await launched.evaluate(async () => {
    const file = await (await navigator.storage.getDirectory()).getFileHandle('opened.ordo');
    return (await file.getFile()).text();
  });
  assert.equal(untouched, 'External change');
  assert.equal(await page.inputValue(title), 'Unsaved edits');
});

test('Preview arrows, present from here and accent controls stay in sync', async (t) => {
  const { page, temp } = await openEditor(t);
  const pressed = async (id) => page.locator(id).getAttribute('aria-pressed');
  const current = () => page.textContent('#position');
  const colors = () =>
    page.evaluate(() => {
      const color = (selector) =>
        getComputedStyle(document.querySelector(selector)).backgroundColor;
      return [
        color('#present'),
        color('#chooseColor .dot'),
        getComputedStyle(document.querySelector('#preview .paper')).color,
      ];
    });
  assert.deepEqual(await colors(), ['rgb(217, 11, 64)', 'rgb(217, 11, 64)', 'rgb(23, 21, 27)']);
  assert.equal(await current(), 'Slide 1 of 3');
  assert.ok(await page.isDisabled('#previousSlide'));
  await page.click('#nextSlide');
  assert.equal(await current(), 'Slide 2 of 3');
  await page.click('#showCurrent');
  const stage = page.locator('#presentation .showCanvas');
  assert.equal(await stage.getAttribute('aria-label'), 'Slide 2 of 3');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#presentation', { state: 'hidden' });
  await page.click('#nextSlide');
  assert.ok(await page.isDisabled('#nextSlide'));
  await page.click('#previousSlide');
  assert.equal(await page.innerText('#selectedName'), 'Outline');
  await page.click('#chooseColor');
  assert.equal(await pressed('[data-color=Cherry]'), 'true');
  await page.click('[data-color=Emerald]');
  assert.deepEqual(await colors(), ['rgb(217, 11, 64)', 'rgb(0, 112, 84)', 'rgb(16, 16, 20)']);
  await page.click('#chooseColor');
  await page.click('[data-color=Cherry]');
  const file = await download(page, 'saveProject', join(temp, 'Cherry.ordo'));
  assert.equal((await readProject(file)).deck.settings.accent, 'Cherry');
  await load(page, file);
  assert.deepEqual(await colors(), ['rgb(217, 11, 64)', 'rgb(217, 11, 64)', 'rgb(23, 21, 27)']);
});

test('Toolbar stays usable at narrow widths, menu breakpoints and laptop sizes', async (t) => {
  const { page } = await openEditor(t);
  for (const width of [
    320, 360, 375, 390, 430, 520, 521, 576, 577, 634, 725, 850, 851, 941, 1001, 1171, 1440, 1520,
  ]) {
    await page.setViewportSize({ width, height: 810 });
    await settled(page);
    const problems = await page.evaluate(() => {
      const items = [...document.querySelectorAll('header img,header button,header input')].filter(
        (el) => el.offsetWidth > 0,
      );
      const issues = [];
      for (const [i, item] of items.entries()) {
        const a = item.getBoundingClientRect();
        if (a.left < 0 || a.right > innerWidth) issues.push(item.id + ' outside header');
        for (const sibling of items.slice(i + 1)) {
          const b = sibling.getBoundingClientRect();
          if (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
          ) {
            issues.push(item.id + ' overlaps ' + sibling.id);
          }
        }
      }
      return issues;
    });
    assert.deepEqual(problems, [], width + 'px: ' + problems.join(', '));
  }
  await page.setViewportSize({ width: 320, height: 700 });
  await page.click('#quickAdd');
  await page.waitForSelector('#templates[open]');
  await page.click('#closeTemplates');
  await page.click('#navToggle');
  await page.waitForSelector('#tray');
  await page.click('#closeTray');
  await page.waitForSelector('#tray', { state: 'hidden' });
});

test('Picker categories, gallery, rail and panel use the same layout names', async (t) => {
  const { page } = await openEditor(t);
  const text = ['List', 'Columns', 'Statement'];
  const research = ['Equation', 'Table', 'Figure with text', 'Figure grid'];
  await page.click('#addSlide');
  for (const [category, expected] of [
    ['All', [...text, ...research]],
    ['Text', text],
    ['Research', research],
  ]) {
    await page.locator('#categories').getByText(category, { exact: true }).click();
    const names = await page
      .locator('#gallery .choice')
      .evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')));
    assert.deepEqual(names, expected);
  }
  await page.click('#gallery [data-template="pair"]');
  assert.equal(await page.innerText('#selectedName'), 'Figure grid');
  assert.match(await slide(page, 3).getAttribute('aria-label'), /Figure grid/);
});

test('List headings can cite and edit papers without losing custom text', async (t) => {
  const { page, temp } = await openEditor(t);
  await add(page, 'text');
  const first = page.locator('#fields [data-key=h1]');
  const second = page.locator('#fields [data-key=h2]');
  const cite = page.locator('#fields .citeBrowseRow');
  await cite.first().click();
  await page.click('#citeClose');
  assert.equal(await first.inputValue(), 'First point');
  await cite.first().click();
  const url = 'https://openreview.net/forum?id=ListExample';
  await page.fill(
    '#citeQuery',
    '@inproceedings{demo, title={Survey}, author={Jane Doe}, year={2024}, booktitle={ICLR}, url={' +
      url +
      '}}',
  );
  await page.fill('#citeLabel', 'Doe (2024)');
  await page.click('#citeInsert');
  await settled(page);
  assert.equal(await first.inputValue(), 'Doe (2024)');
  assert.equal(await page.getAttribute('#preview a.citationLink', 'href'), url);
  await page.click('#undo');
  assert.equal(await first.inputValue(), 'First point');
  await page.click('#redo');
  await cite.first().click();
  assert.equal(await page.textContent('#citeHeading'), 'Edit citation');
  await page.click('#citeClose');
  await second.fill('Earlier results');
  await cite.last().click();
  await page.click('#citeList .paperChoice');
  await settled(page);
  assert.equal(await second.inputValue(), 'Earlier results (Doe, 2024)');
  const file = await download(page, 'saveProject', join(temp, 'list.ordo'));
  await load(page, file);
  assert.equal(await page.locator('#preview a.citationLink').count(), 2);
  await page.click('#clearSlide');
  assert.equal(await page.locator('#preview a.citationLink').count(), 0);
});

test('Accent uses a bold colored A on both toolbars and Underline stays separate', async (t) => {
  const { page } = await openEditor(t);
  const verify = async (panel, color) => {
    await settled(page);
    const glyph = page.locator(panel + ' [data-style="accent"] .styleGlyph').first();
    await glyph.waitFor({ state: 'visible' });
    assert.deepEqual(
      await glyph.evaluate((el) => {
        const s = getComputedStyle(el);
        return [
          el.innerText,
          s.color,
          Number(s.fontWeight) >= 700,
          s.textDecorationLine,
          s.borderBottomWidth,
        ];
      }),
      ['A', color, true, 'none', '0px'],
    );
    assert.equal(
      await page
        .locator(panel + ' [data-style="underline"] .styleGlyph')
        .first()
        .evaluate((el) => getComputedStyle(el).textDecorationLine),
      'underline',
    );
  };
  await page.click('#emphasisTab');
  await verify('#emphasisList', 'rgb(217, 11, 64)');
  await page.click('#chooseColor');
  await page.click('[data-color=Emerald]');
  await verify('#emphasisList', 'rgb(0, 112, 84)');
  await page.click('#contentTab');
  await page.locator('#fields [data-key=name]').selectText();
  await verify('#formatBar', 'rgb(0, 112, 84)');
  await page.click('#formatBar [data-style="accent"]');
  await settled(page);
  const styled = page
    .locator('#preview [data-emphasis~="accent"]')
    .filter({ hasText: 'Your name here' });
  assert.equal(await styled.evaluate((el) => getComputedStyle(el).textDecorationLine), 'none');
});
