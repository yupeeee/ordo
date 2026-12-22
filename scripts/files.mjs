import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));

export function filesIn(folder) {
  return readdirSync(join(root, folder), { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .flatMap((entry) => {
      const name = folder + '/' + entry.name;
      return entry.isDirectory() ? filesIn(name) : entry.isFile() ? [name] : [];
    })
    .sort();
}

export function offlineFiles() {
  return [
    'index.html',
    'manifest.webmanifest',
    ...['src', 'assets', 'vendor']
      .flatMap(filesIn)
      .filter(
        (name) => /\.(js|css|woff|png|svg|json|bin)$/.test(name) && name !== 'src/hosted/precache.js',
      ),
  ];
}
