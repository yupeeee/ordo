import { paperKey } from '../citations/identity.js';
import { reviewLabel } from '../citations/metadata.js';

// The hosted editor supplies the index. A link reads one lookup shard and one
// publication volume. The export and project writers never copy the paper packs.
let offlineIndex;

function initOfflineIndex() {
  const host = typeof DecompressionStream === 'function' ? window.ordoHosted : null;
  const cache = new Map();
  // Opening the citation dialog and resolving a pasted link share one request.
  let pending, catalog;
  async function getCatalog() {
    if (!host) return null;
    pending ??= host.readCatalog();
    catalog = await pending;
    if (!catalog) pending = null;
    return catalog;
  }
  function load(id) {
    if (cache.has(id)) {
      const hit = cache.get(id);
      cache.delete(id);
      cache.set(id, hit);
      return hit;
    }
    const value = host.load(id).catch((e) => {
      if (cache.get(id) === value) cache.delete(id);
      throw e;
    });
    cache.set(id, value);
    if (cache.size > 5) cache.delete(cache.keys().next().value);
    return value;
  }
  function record(vol, item) {
    if (!item) return null;
    const [title, authors, url] = item,
      [venue, , year] = catalog.volumes[vol];
    const label = reviewLabel(authors, year);
    if (!label) return null;
    return { url, label, title, authors, year, venue, sourceId: paperKey(url) };
  }
  async function find(url) {
    const key = paperKey(url);
    if (!key || !(await getCatalog())) return null;
    try {
      let rem = 2166136261;
      for (let i = 0; i < key.length; i++) rem = Math.imul(rem ^ key.charCodeAt(i), 16777619);
      const shard = await load('k' + ((rem >>> 0) % catalog.shards));
      if (!Object.hasOwn(shard, key)) return null;
      const n = shard[key],
        vol = Math.floor(n / 65536);
      return record(vol, (await load('v' + vol))[n % 65536]);
    } catch {
      return null;
    }
  }
  offlineIndex = { getCatalog, find, record, volume: (i) => load('v' + i) };
}

export { initOfflineIndex, offlineIndex };
