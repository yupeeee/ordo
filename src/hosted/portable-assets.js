// Only an exported presentation needs the application embedded in one file.
// Native import maps preserve module scope, live bindings and circular imports.
// The hosted editor always executes the original files directly.
import { parse } from '../../vendor/es-module-lexer/lexer.asm.js';

const source = new URL('../', import.meta.url).href;

async function request(url, signal) {
  const response = await fetch(url, { signal, mode: 'same-origin' });
  if (!response.ok) throw Error('Could not read ' + new URL(url).pathname);
  return response;
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function editorModules(signal) {
  const seen = new Set();
  const imports = {};
  const name = (url) => 'ordo/' + url.slice(source.length);

  async function include(url) {
    if (seen.has(url)) return;
    seen.add(url);
    const code = await (await request(url, signal)).text();
    const [references] = parse(code, url);
    const dependencies = [];
    let rewritten = '',
      offset = 0;
    for (const ref of references) {
      // Only static imports within src/ belong in the portable editor.
      if (ref.d !== -1 || !ref.n?.startsWith('.'))
        throw Error('Unsupported portable import in ' + url);
      const target = new URL(ref.n, url).href;
      if (!target.startsWith(source)) throw Error('Expected an editor module in src/');
      dependencies.push(target);
      rewritten += code.slice(offset, ref.s) + name(target);
      offset = ref.e;
    }
    const module = new Blob([rewritten, code.slice(offset)], { type: 'text/javascript' });
    imports[name(url)] = await dataUrl(module);
    await Promise.all(dependencies.map(include));
  }

  await include(new URL('main.js', source).href);
  return JSON.stringify({ imports });
}

async function inlineStyles(link, signal) {
  const url = link.href;
  const css = await (await request(url, signal)).text();
  const font = /url\(["']?([^"'()]+\.woff)["']?\)/gi;
  const faces = new Map();
  await Promise.all(
    Array.from(css.matchAll(font), async ([, file]) => {
      const bytes = await (await request(new URL(file, url), signal)).arrayBuffer();
      faces.set(file, await dataUrl(new Blob([bytes], { type: 'font/woff' })));
    }),
  );
  return css.replace(font, (_, file) => 'url("' + faces.get(file) + '")');
}

// Embed both the full logo and the mobile symbol.
// Each source in the brand picture has a single SVG without size descriptors.
async function inlineBrand(template, signal) {
  const images = template.content.querySelectorAll('picture source[srcset], picture img[src]');
  await Promise.all(
    Array.from(images, async (image) => {
      const attr = image.hasAttribute('srcset') ? 'srcset' : 'src';
      const url = new URL(image.getAttribute(attr), document.baseURI);
      const bytes = await (await request(url, signal)).arrayBuffer();
      image.setAttribute(attr, await dataUrl(new Blob([bytes], { type: 'image/svg+xml' })));
    }),
  );
  return template.outerHTML;
}

// Store the worker as inert text so it stays available on file:// and survives
// re-export without loading the HEIF decoder when the presentation opens.
async function inlineImageWorker(head, signal) {
  const script = head.querySelector('#ordoHeif');
  const code = await Promise.all(
    [script.dataset.decoder, script.dataset.worker].map(async (path) =>
      (await request(new URL(path, document.baseURI), signal)).text(),
    ),
  );
  if (code.some((text) => /<\/script/i.test(text))) throw Error('Invalid image worker');
  delete script.dataset.decoder;
  delete script.dataset.worker;
  script.textContent = code.join('\n');
}

// Keep the PDF tools inert until import. Compress the modules and their
// resources together so the editable HTML stays small and works on file://.
async function inlinePdfTools(head, signal) {
  const script = head.querySelector('#ordoPdf');
  const { library, worker, resources } = script.dataset;
  const [main, parser, data] = await Promise.all(
    [library, worker, resources].map(async (path) => {
      const response = await request(new URL(path, document.baseURI), signal);
      return path === resources ? response.json() : dataUrl(await response.blob());
    }),
  );
  const bundle = new Blob([JSON.stringify({ library: main, worker: parser, resources: data })]);
  const compress = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
  const bytes = compress
    ? await new Response(bundle.stream().pipeThrough(new CompressionStream('gzip'))).blob()
    : bundle;
  for (const key of Object.keys(script.dataset)) delete script.dataset[key];
  if (compress) script.dataset.gzip = 'true';
  script.textContent = (await dataUrl(bytes)).split(',')[1];
}

export async function portableAssets(head, template, signal) {
  const links = [...head.querySelectorAll('link[rel="stylesheet"]')];
  const [styles, math, map, ui] = await Promise.all([
    Promise.all(links.map((link) => inlineStyles(link, signal))),
    request(document.getElementById('ordoMath').src, signal).then((r) => r.text()),
    editorModules(signal),
    inlineBrand(template, signal),
    inlineImageWorker(head, signal),
    inlinePdfTools(head, signal),
  ]);
  const css = styles.join('\n');
  if (/<\/style/i.test(css) || /<\/script/i.test(math)) throw Error('Invalid embedded resource');
  links.forEach((link) => link.remove());
  const style = document.createElement('style');
  style.textContent = css;
  head.append(style);
  const policy = head.querySelector('[http-equiv="Content-Security-Policy"]');
  policy.content = policy.content
    .replace("script-src 'self'", "script-src 'unsafe-inline' data: 'wasm-unsafe-eval'")
    .replace("worker-src 'self'", 'worker-src blob:')
    .replace("style-src 'self'", 'style-src')
    .replace("font-src 'self'", 'font-src');
  return {
    head: head.outerHTML,
    ui,
    scripts: [
      '<script id="ordoMath">' + math + '</script>',
      '<script id="ordoModules" type="importmap">' + map + '</script>',
      '<script id="ordoCode" type="module">import {startEditor} from "ordo/main.js"; await startEditor();</script>',
    ].join('\n'),
  };
}
