// Only this static site has a web manifest and a persistent offline cache.
// Standalone exports do not include this script, its service worker or the index.
import { startEditor } from '../main.js';
import { t } from '../editor/language.js';
import { openEditor } from './loading.js';
import { portableAssets } from './portable-assets.js';

async function readIndex(name) {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw Error('Paper index unavailable');
  return response.json();
}

function createHost() {
  const root = new URL('./', location.href);
  const launch = new URLSearchParams(location.search).get('open') === 'ordo';
  const packs = new Map();
  let directory;
  async function readCatalog() {
    try {
      const [catalog, files] = await Promise.all([
        readIndex('catalog.json'),
        readIndex('packs.json'),
      ]);
      if (!Array.isArray(catalog?.venues) || !Array.isArray(catalog?.volumes) || !files)
        throw Error('Invalid paper index');
      directory = files;
      return catalog;
    } catch (error) {
      console.warn('Offline papers are unavailable.', error);
      return null;
    }
  }
  async function load(id) {
    const [file, start, length] = directory[id];
    if (!packs.has(file)) {
      const request = fetch(new URL('assets/papers/' + file, root), { credentials: 'omit' })
        .then((r) => {
          if (!r.ok) throw Error('Paper index unavailable');
          return r.arrayBuffer();
        })
        .catch((e) => {
          packs.delete(file);
          throw e;
        });
      packs.set(file, request);
    }
    const buffer = await packs.get(file);
    const slice = new Uint8Array(buffer, start, length);
    return new Response(
      new Blob([slice]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).json();
  }

  async function start({ openLaunchedProject, fileProblem, toast }) {
    if ('serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker
        .register(new URL('sw.js', root), { scope: root.href, updateViaCache: 'none' })
        .catch(() =>
          console.warn('Offline installation was unavailable. The online app is still usable.'),
        );
    }
    if (typeof window.launchQueue?.setConsumer !== 'function') return;
    let queue = Promise.resolve(),
      first = true;
    window.launchQueue.setConsumer((event) => {
      if (!event.files?.length) return;
      queue = queue
        .then(async () => {
          const h = event.files[0];
          if (h.kind !== 'file' || !/\.ordo$/i.test(h.name))
            throw Error('Expected an ordo project');

          const opened = await openLaunchedProject(h, first && launch);
          if (!opened) return;

          first = false;
          if (event.files.length > 1)
            toast(t(
              'Opened the first project. Open the remaining files one at a time.',
              '첫 번째 프로젝트를 열었습니다. 나머지 파일은 하나씩 열어 주세요.',
            ));
        })
        .catch(() =>
          fileProblem(
            t('Could not open the project', '프로젝트를 열 수 없습니다.'),
            t('Select Load and choose the .ordo file again.', '불러오기를 눌러 .ordo 파일을 다시 선택하세요.'),
          ),
        );
    });
  }
  return { load, start, readCatalog, portableAssets };
}

window.ordoHosted = createHost();
await openEditor(startEditor);
