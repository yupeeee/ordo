import { paperURL, reviewId } from './identity.js';
import { providerCitation } from './metadata.js';
import { arxivDoi } from './providers/arxiv.js';
import { doiLookup, doiName } from './providers/doi.js';
import { lookupExactPages, oaRecord } from './providers/openalex.js';
import { externalReview } from './providers/openreview.js';
import { pmlr, publisherPages, pubmedLookup } from './providers/publishers.js';
import { offlineIndex } from '../hosted/offline-index.js';

// Resolve identifiers only on explicit paste or retry. No deck data or document
// URLs go to a proxy. API requests omit credentials and the referring page.
async function resolvePaper(link, signal) {
  const address = paperURL(link);
  if (!address || signal?.aborted) return null;
  const u = new URL(address),
    host = u.hostname.toLowerCase(),
    q = u.searchParams;
  let path;
  try {
    path = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  const indexed = await offlineIndex.find(address);
  if (signal?.aborted) return null;
  if (indexed) return indexed;
  const until = Date.now() + 11500;
  async function get(url, parse, text = false, timeoutMs = 5000) {
    const left = until - Date.now();
    if (signal?.aborted || left < 100) return null;
    const task = new AbortController(),
      stop = () => task.abort();
    const timeout = setTimeout(stop, Math.min(timeoutMs, left));
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const response = await fetch(url, {
        signal: task.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        mode: 'cors',
      });
      if (!response.ok || Number(response.headers?.get?.('content-length')) > 5000000) return null;
      const data = text ? await response.text() : await response.json();
      return task.signal.aborted ? null : parse(data);
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', stop);
    }
  }
  const exactPages = (addresses) => lookupExactPages(addresses, get);
  const scholar = (id) =>
    get(
      'https://api.semanticscholar.org/graph/v1/paper/' +
        encodeURIComponent(id) +
        '?fields=title,authors,year',
      (v) => providerCitation(v?.authors, v?.year, v?.title),
    );
  const byDoi = (doi) => doiLookup(doi, get, scholar);

  let m;
  const arxiv = arxivDoi(host, path);
  if (arxiv) return byDoi(arxiv);
  if (
    ['openreview.net', 'www.openreview.net', 'api.openreview.net', 'api2.openreview.net'].includes(
      host,
    ) &&
    /^\/(?:forum|pdf|notes|attachment)\/?$/i.test(path)
  ) {
    const id = reviewId(address);
    return id ? externalReview(id, get, exactPages, signal) : null;
  }
  if (
    host === 'proceedings.mlr.press' &&
    (m = path.match(/^\/(v\d+)\/([a-z0-9-]+)(?:\/\2)?\.(?:pdf|html)$/i))
  ) {
    const url = 'https://proceedings.mlr.press/' + m[1] + '/' + m[2] + '.html';
    return (
      (await get(url, pmlr, true)) || (await exactPages([url, url.replace('https:', 'http:')]))
    );
  }
  if (
    host === 'pubmed.ncbi.nlm.nih.gov' ||
    host === 'pmc.ncbi.nlm.nih.gov' ||
    host === 'www.ncbi.nlm.nih.gov'
  ) {
    return pubmedLookup(path, get);
  }
  if (
    ['openalex.org', 'api.openalex.org'].includes(host) &&
    (m = path.match(/^\/(?:works\/)?(W\d+)\/?$/i))
  )
    return get('https://api.openalex.org/works/' + m[1], oaRecord);
  if (
    ['semanticscholar.org', 'www.semanticscholar.org'].includes(host) &&
    (m = path.match(/\/([a-f0-9]{40})\/?$/i))
  )
    return scholar(m[1]);
  if (host === 'aclanthology.org' && (m = path.match(/^\/([\w.-]+?)(?:\.pdf|\/)?$/i)))
    return (await byDoi('10.18653/v1/' + m[1])) || (await scholar('ACL:' + m[1]));
  if (
    ['www.nature.com', 'nature.com'].includes(host) &&
    (m = path.match(/^\/articles\/([\w-]+)(?:\.pdf|\/)?$/i))
  )
    return byDoi('10.1038/' + m[1]);
  const asDOI = path.match(/\/(10\.\d{4,9}\/[^\s?#]+)$/i)?.[1];
  let doi = doiName(
    asDOI || q.get('doi') || q.get('DOI') || (host.endsWith('.plos.org') ? q.get('id') : ''),
  );
  if (doi) {
    if (!['doi.org', 'dx.doi.org'].includes(host))
      doi = doi.replace(/(?:\.full)?\.pdf$|\/(?:full|abstract|pdf|epdf)\/?$|\/$/i, '');
    if (/^10\.48550\/arxiv\./i.test(doi)) doi = doi.replace(/v\d+$/i, '');
    return byDoi(doi);
  }
  return exactPages(publisherPages(host, path));
}

export { resolvePaper };
