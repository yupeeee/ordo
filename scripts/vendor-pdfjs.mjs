// Run with a path to the unpacked pdfjs-dist package. Only the renderer,
// parser worker and their local font, character map and image data ship.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './files.mjs';

const source = process.argv[2];
const destination = join(root, 'vendor/pdfjs');
const { name, version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
if (name !== 'pdfjs-dist' || version !== '6.5.438') throw Error('Expected pdfjs-dist 6.5.438');
mkdirSync(destination, { recursive: true });
for (const module of ['pdf.min', 'pdf.worker.min']) {
  copyFileSync(join(source, 'legacy/build', module + '.mjs'), join(destination, module + '.js'));
}

// One lookup table works in both the service worker cache and a single HTML file.
const files = {};
let notices = readFileSync(join(source, 'LICENSE'), 'utf8');
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  for (const file of readdirSync(join(source, dir)).sort()) {
    if (file.toLowerCase().includes('quickjs')) continue;
    const content = readFileSync(join(source, dir, file));
    if (file.startsWith('LICENSE')) notices += '\n' + dir + '/' + file + '\n' + content;
    else if (/\.(bcmap|ttf|pfb|wasm)$/.test(file)) files[file] = content.toString('base64');
  }
}
writeFileSync(join(destination, 'LICENSE'), notices.trimEnd() + '\n');
writeFileSync(join(destination, 'resources.json'), JSON.stringify({ files, notices }) + '\n');
