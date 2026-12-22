import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { root, filesIn } from './files.mjs';

// The repository is the site. Archive the original sources and support files,
// with index.html at the top level and no compiled application or node_modules.
const names = [
  '.gitattributes',
  '.gitignore',
  '.nojekyll',
  'README.md',
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'package.json',
  'package-lock.json',
  ...['assets', 'src', 'vendor', 'scripts', 'tests', 'docs'].flatMap(filesIn),
];
// One unambiguous user guide, including when the ZIP is browsed by filename.
if (names.filter((path) => /(^|\/)readme\.md$/i.test(path)).length !== 1) {
  throw new Error('Keep only the root README.md. Put developer notes in docs/DEVELOPMENT.md.');
}
const entries = {};
for (const name of names) {
  const bytes = readFileSync(join(root, name));
  entries[name] = name.endsWith('.bin') ? [bytes, { level: 0 }] : bytes;
}
const zip = zipSync(entries, { level: 9, mtime: new Date(2000, 0, 1) });
const releases = join(root, 'releases');
mkdirSync(releases, { recursive: true });
const target = join(releases, 'ordo-pages.zip');
writeFileSync(target, zip);
console.log(`Created ${target} (${names.length} files).`);
