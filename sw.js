importScripts('./src/hosted/precache.js');

const root = self.registration.scope;
const prefix = 'ordo-static:' + new URL(root).pathname + ':';
const cacheName = prefix + 'shell';
const shell = new URL('index.html', root).href;
const files = new Set(self.ordoFiles.map((name) => new URL(name, root).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll(
        [...files].map((url) => new Request(url, { cache: 'no-cache', priority: 'low' })),
      );
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

async function serve(event, key) {
  const cache = await caches.open(cacheName);
  // Paper filenames contain a digest. Avoid downloading them on each lookup.
  if (key.endsWith('.bin')) {
    const saved = await cache.match(key);
    if (saved) return saved;
  }
  // Revalidate editable files online. Updating source never requires a new
  // bundle or a manual revision bump. Keep the latest good copy for offline use.
  let response;
  try {
    response = await fetch(event.request, { cache: 'no-cache' });
  } catch {
    return (await cache.match(key)) || Response.error();
  }
  if (response.ok && !response.redirected) {
    // Return each module as soon as it arrives while the worker saves its offline copy.
    event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!url.href.startsWith(root)) return;
  url.search = '';
  url.hash = '';
  const key = url.href === root ? shell : url.href;
  if (!files.has(key)) return;
  event.respondWith(serve(event, key));
});
