import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { offlineFiles } from '../../scripts/files.mjs';
import { parse } from '../../vendor/es-module-lexer/lexer.asm.js';

const root = new URL('../../', import.meta.url);
const read = (name, encoding) => readFileSync(new URL(name, root), encoding);
const html = read('index.html', 'utf8');
const inventory = new Set(offlineFiles());

test('The main README is a user guide and setup belongs to the developer guide', () => {
  const guide = read('README.md', 'utf8');
  const development = read('docs/DEVELOPMENT.md', 'utf8');
  assert.match(guide, /Open ordo/);
  assert.match(guide, /Add slide/);
  assert.doesNotMatch(
    guide,
    /publish on github pages|develop locally|npm (?:ci|run|test)|nojekyll/i,
  );
  assert.match(development, /## Publish on GitHub Pages/);
  assert.match(development, /## Develop locally/);
});

test('The root page directly loads the editor, KaTeX and separate stylesheets', () => {
  for (const id of ['ordoUI', 'ordoData', 'ordoMath']) {
    const tag = new RegExp('^\\s*<(?:template|script) id="' + id + '"', 'gm');
    assert.equal([...html.matchAll(tag)].length, 1, id);
  }
  assert.ok(html.includes('<script id="ordoData" type="application/json">null</script>'));
  assert.ok(html.includes('<script type="module" src="./src/hosted/start.js"></script>'));
  assert.ok(html.includes('src="./vendor/katex/katex.min.js"'));
  assert.doesNotMatch(html, /<style>|data:font\/|\{\{\w+\}\}|dist\//);
  const styles = new Set();
  const fonts = new Set();
  for (const [, name] of html.matchAll(/<(?:link|script)\b[^>]*\b(?:src|href)="\.\/([^"]+)"/g)) {
    assert.ok(inventory.has(name), name);
    if (!name.endsWith('.css')) continue;
    styles.add(name);
    for (const [, relative] of read(name, 'utf8').matchAll(/url\(["']?([^"'()]+\.woff)["']?\)/gi)) {
      const path = new URL(relative, new URL(name, root)).href.slice(root.href.length);
      assert.ok(inventory.has(path), path);
      assert.equal(read(path).toString('ascii', 0, 4), 'wOFF');
      fonts.add(path);
    }
  }
  assert.deepEqual(styles, new Set([...inventory].filter((name) => name.endsWith('.css'))));
  assert.deepEqual(fonts, new Set([...inventory].filter((name) => name.endsWith('.woff'))));
});

function reachableModules(entry, portable = false) {
  const pending = new Set([entry]);
  for (const name of pending) {
    assert.ok(inventory.has(name), name);
    const [references] = parse(read(name, 'utf8'), name);
    for (const ref of references) {
      if (!portable && ref.d === -2) continue; // import.meta.url in hosted modules
      assert.equal(ref.d, -1, name);
      assert.ok(ref.n.startsWith('.'), name);
      const url = new URL(ref.n, new URL(name, root)).href;
      assert.ok(url.startsWith(portable ? root.href + 'src/' : root.href), url);
      pending.add(url.slice(root.href.length));
    }
  }
  return pending;
}

test('The portable editor has a complete, static graph of relative module imports', () => {
  const modules = reachableModules('src/main.js', true);
  for (const name of ['src/slides/registry.js', 'src/export/standalone.js', 'src/deck/model.js']) {
    assert.ok(modules.has(name), name);
  }
  assert.ok(!modules.has('src/hosted/start.js'));
});

test('Every cached source is reachable from the hosted editor or its image worker', () => {
  const modules = reachableModules('src/hosted/start.js');
  const worker = html.match(/data-worker="\.\/([^"]+)"/)[1];
  const decoder = html.match(/data-decoder="\.\/([^"]+)"/)[1];
  assert.ok(inventory.has(decoder));
  for (const file of reachableModules(worker)) modules.add(file);
  for (const name of inventory) {
    if (name.startsWith('src/') && name.endsWith('.js')) assert.ok(modules.has(name), name);
  }
});

test('The app manifest, offline inventory and all paper packs agree on relative filenames', () => {
  const manifest = JSON.parse(read('manifest.webmanifest', 'utf8'));
  assert.equal(manifest.scope, './');
  assert.equal(manifest.file_handlers[0].action, './?open=ordo');
  const packs = JSON.parse(read('src/hosted/packs.json', 'utf8'));
  const expected = new Set([
    'index.html',
    'manifest.webmanifest',
    ...Array.from(
      html.matchAll(/data-(?:library|decoder|resources|worker)="\.\/([^"]+)"/g),
      (match) => match[1],
    ),
    ...manifest.icons.map(({ src }) => src.replace(/^\.\//, '')),
    ...Object.values(packs).map(([name]) => 'assets/papers/' + name),
  ]);
  const worker = read('sw.js', 'utf8');
  assert.ok(worker.includes("importScripts('./src/hosted/precache.js')"));
  const script = read('src/hosted/precache.js', 'utf8');
  const list = JSON.parse(script.slice(script.indexOf('['), script.lastIndexOf(']') + 1));
  assert.deepEqual(list, [...inventory], 'Run npm run precache after adding or renaming assets.');
  for (const name of expected) assert.ok(inventory.has(name), name);
  for (const name of inventory) assert.ok(read(name).byteLength > 0, name);
});

test('Every published offline volume and lookup shard resolves to its catalog entries', () => {
  const catalog = JSON.parse(read('src/hosted/catalog.json', 'utf8'));
  const directory = JSON.parse(read('src/hosted/packs.json', 'utf8'));
  const files = new Map();
  function load(id) {
    const [file, start, length] = directory[id];
    if (!files.has(file)) files.set(file, read('assets/papers/' + file));
    return JSON.parse(gunzipSync(files.get(file).subarray(start, start + length)));
  }
  let total = 0;
  for (const [i, volume] of catalog.volumes.entries()) {
    const records = load('v' + i);
    assert.equal(records.length, volume[3], volume[0]);
    total += records.length;
  }
  assert.equal(total, catalog.total);
  for (let i = 0; i < catalog.shards; i++) {
    for (const address of Object.values(load('k' + i))) {
      assert.ok(Number.isSafeInteger(address) && address >= 0);
      assert.ok(address % 65536 < catalog.volumes[Math.floor(address / 65536)][3]);
    }
  }
});
