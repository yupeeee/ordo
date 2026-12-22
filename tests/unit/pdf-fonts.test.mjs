import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { embedPdfFace, getPdfFace } from '../../src/export/pdf/fonts.js';

test('PDF uses identical local or embedded WOFF outlines and retries failed requests', async (t) => {
  const base = 'https://example.test/ordo/';
  const file = readFileSync(new URL('../../assets/fonts/Pretendard-Regular.woff', import.meta.url));
  const rule = (fontFamily, path) => ({
    type: 5,
    style: { fontFamily, getPropertyValue: () => 'url("' + path + '") format("woff")' },
  });
  const sheets = [
    {
      href: base + 'src/styles/fonts.css',
      cssRules: [
        rule('Hosted', '../../assets/fonts/Pretendard-Regular.woff'),
        rule('ThirdParty', 'https://example.org/external.woff'),
      ],
    },
    {
      href: null,
      cssRules: [rule('Portable', 'data:font/woff;base64,' + file.toString('base64'))],
    },
  ];
  globalThis.document = { styleSheets: sheets, baseURI: base };
  globalThis.location = new URL(base);
  globalThis.CSSRule = { FONT_FACE_RULE: 5 };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.location;
    delete globalThis.CSSRule;
  });
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, base + 'assets/fonts/Pretendard-Regular.woff');
    assert.equal(options.mode, 'same-origin');
    return new Response(file);
  });
  fetch.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  const embedded = await getPdfFace('Portable');
  assert.equal(await getPdfFace('ThirdParty'), null);
  assert.equal(fetch.mock.callCount(), 0);

  await assert.rejects(getPdfFace('Hosted'), /Could not load PDF font/);
  const hosted = await getPdfFace('Hosted');
  assert.equal(await getPdfFace('Hosted'), hosted);
  assert.equal(fetch.mock.callCount(), 2);

  // Capture all three PDF binary streams, independent of the labels on the faces.
  const glyphs = [...'Ordo연구'].map((s) => s.codePointAt(0));
  async function streams(face) {
    const bytes = [];
    const pdf = { stream: (_, data) => bytes.push(data), object: () => 1 };
    await embedPdfFace(pdf, face, glyphs);
    return bytes;
  }
  assert.deepEqual(await streams(hosted), await streams(embedded));
});
