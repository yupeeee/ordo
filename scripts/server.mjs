import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.bin': 'application/octet-stream',
};

// Mount only the public site, including its manifest and offline worker, at /ordo/.
export function createSiteServer(root, worker) {
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    }
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/' || url.pathname === '/ordo') {
      return response.writeHead(302, { Location: '/ordo/' + url.search }).end();
    }
    const path = url.pathname === '/ordo/' ? '/ordo/index.html' : url.pathname;
    if (
      !/^\/ordo\/(?:index\.html|sw\.js|manifest\.webmanifest|(?:src|vendor|assets)\/(?:[\w-]+\/)*[\w.-]+)$/.test(
        path,
      )
    ) {
      return response.writeHead(404).end();
    }
    const type = types[extname(path)];
    if (!type) return response.writeHead(404).end();
    try {
      const bytes =
        worker && path === '/ordo/sw.js' ? worker : await readFile(join(root, path.slice(6)));
      response.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length });
      response.end(request.method === 'HEAD' ? undefined : bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
}
