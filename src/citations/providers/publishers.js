import { providerCitation } from '../metadata.js';

function pmlr(html) {
  const meta = {};
  for (const tag of html.match(/<meta\s+[^>]*>/gi) || []) {
    const key = tag
      .match(/\bname\s*=\s*["'](citation_(?:title|author|publication_date|date))["']/i)?.[1]
      ?.toLowerCase();
    const text = tag.match(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i)?.[2];
    if (key && text) {
      const t = document.createElement('textarea');
      t.innerHTML = text.replace(/</g, '&lt;');
      (meta[key] ??= []).push(t.value);
    }
  }
  return providerCitation(
    meta.citation_author,
    meta.citation_publication_date?.[0] || meta.citation_date?.[0],
    meta.citation_title?.[0],
  );
}

// Only send canonical publication URLs on recognized scholarly domains.
// Never forward user-supplied query strings or fragments to metadata indexes.
function publisherPages(host, path) {
  let match;
  if (['papers.nips.cc', 'proceedings.neurips.cc'].includes(host)) {
    match = path.match(
      /^\/(?:paper|paper_files\/paper)\/(\d{4})\/(?:hash|file)\/([a-f0-9]{32})-(?:Abstract|Paper)([-\w]*)\.(?:pdf|html)$/i,
    );
    if (!match) return [];
    const end = match[1] + '/hash/' + match[2] + '-Abstract' + match[3] + '.html';
    return [
      'https://proceedings.neurips.cc/paper_files/paper/',
      'https://papers.nips.cc/paper_files/paper/',
      'https://papers.nips.cc/paper/',
      'https://proceedings.neurips.cc/paper/',
    ].map((h) => h + end);
  }
  if (host === 'openaccess.thecvf.com' && /^\/content[\w.\/-]+_paper\.(pdf|html)$/i.test(path)) {
    const address = path.replace(/\/papers\//, '/html/').replace(/\.pdf$/i, '.html');
    return ['https://' + host + address, 'http://' + host + address];
  }
  if (host === 'ieeexplore.ieee.org' && (match = path.match(/^\/document\/(\d+)/))) {
    return [
      'https://ieeexplore.ieee.org/document/' + match[1],
      'https://ieeexplore.ieee.org/document/' + match[1] + '/',
    ];
  }
  if (
    ['sciencedirect.com', 'www.sciencedirect.com'].includes(host) &&
    (match = path.match(/^\/science\/article\/(?:abs\/)?pii\/([\w-]+)/))
  ) {
    return [
      'https://www.sciencedirect.com/science/article/pii/' + match[1],
      'https://www.sciencedirect.com/science/article/abs/pii/' + match[1],
    ];
  }
  return [];
}

function pubmedLookup(path, get) {
  const id = path.match(/^\/(?:pubmed\/)?(\d+)\/?$/i)?.[1],
    pmc = path.match(/\/articles\/(PMC\d+)(?:\/|$)/i)?.[1];
  if (!id && !pmc) return null;
  const query = encodeURIComponent(
    id ? 'EXT_ID:' + id + ' AND SRC:MED' : 'PMCID:' + pmc.toUpperCase(),
  );
  return get(
    'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=' +
      query +
      '&resultType=core&format=json',
    (data) => {
      const r = data?.resultList?.result?.[0];
      return providerCitation(r?.authorList?.author, r?.pubYear, r?.title);
    },
  );
}

export { pmlr, publisherPages, pubmedLookup };
