import { createSiteServer } from './server.mjs';
import { root } from './files.mjs';

const port = Number(process.env.PORT ?? 4173);
const host = '127.0.0.1';

// Dev uses a pass-through worker so that a reload always shows the current files.
// Serving the root on another port with a static server exercises real offline use.
const devWorker = Buffer.from(`
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
`);

const server = createSiteServer(root, devWorker);
server.listen(port, host, () => {
  console.log(`ordo is ready at http://${host}:${server.address().port}/ordo/`);
});
