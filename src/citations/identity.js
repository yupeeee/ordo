function paperURL(value) {
  if (typeof value !== 'string') return '';
  let s = value
    .trim()
    .replace(/^<([^<>]+)>$/, '$1')
    .trim();
  if (!s || s.length > 4096 || /[\u0000-\u001F\u007F\\]/u.test(s)) return '';
  s = s.replace(/^doi:\s*/i, '').replace(/^arxiv:\s*/i, '');
  if (/^10\.\d{4,9}\/[^\s]+$/i.test(s)) s = 'https://doi.org/' + s;
  else if (/^(?:\d{4}\.\d{4,5}|[A-Za-z][\w.-]*\/\d{7})(?:v\d+)?$/i.test(s))
    s = 'https://arxiv.org/abs/' + s;
  else if (
    /^(?:www\.|doi\.org\/|dx\.doi\.org\/|(?:export\.)?arxiv\.org\/|openreview\.net\/|pubmed\.ncbi\.nlm\.nih\.gov\/|proceedings\.mlr\.press\/|openaccess\.thecvf\.com\/|proceedings\.neurips\.cc\/|papers\.nips\.cc\/|aclanthology\.org\/|(?:eccv\.)?ecva\.net\/|ojs\.aaai\.org\/|ijcai\.org\/|dl\.acm\.org\/|ieeexplore\.ieee\.org\/|link\.springer\.com\/|proceedings\.colm\.cc\/|raw\.githubusercontent\.com\/mlresearch\/)/i.test(
      s,
    )
  )
    s = 'https://' + s;
  if (!/^https?:\/\/[^/\s]/i.test(s) || /\s/.test(s)) return '';
  try {
    const url = new URL(s);
    if (
      !url.hostname ||
      url.username ||
      url.password ||
      !['https:', 'http:'].includes(url.protocol)
    )
      return '';
    return url.href;
  } catch {
    return '';
  }
}

// Identity only. Citation hyperlinks retain the exact URL the author supplied.
// Prefer a publisher's persistent identifier over its HTML/PDF or tracking URL.
function paperIdentity(value) {
  const address = paperURL(value);
  if (!address) return ['', ''];
  const url = new URL(address),
    host = url.hostname.toLowerCase().replace(/^www\./, ''),
    q = url.searchParams;
  let path = url.pathname,
    m;
  try {
    path = decodeURIComponent(path);
  } catch {}
  const one = (name) => (q.getAll(name).length === 1 ? q.get(name) : '');
  const arxiv = (id) => ['arxiv:' + id.toLowerCase(), 'arXiv:' + id];
  function doi(value) {
    const id = value.toLowerCase();
    const anthology = id.match(/^10\.18653\/(?:v1\/)?((?:19|20)\d\d\.[\w.-]+\.\d+)$/);
    if (anthology) return ['acl:' + anthology[1], 'ACL Anthology'];
    const eprint = id.match(
      /^10\.48550\/arxiv\.(\d{4}\.\d{4,5}|[a-z][\w.-]*\/\d{7})(?:v\d+)?(?:\.pdf)?$/,
    );
    return eprint ? arxiv(eprint[1]) : ['doi:' + id, 'doi:' + id];
  }
  if (
    ['arxiv.org', 'export.arxiv.org', 'ar5iv.labs.arxiv.org'].includes(host) &&
    (m = path.match(
      /^\/(?:abs|pdf|html|format|src|e-print)\/(\d{4}\.\d{4,5}|[a-z][\w.-]*\/\d{7})(?:v\d+)?(?:\.pdf)?\/?$/i,
    ))
  )
    return arxiv(m[1]);
  if (
    ['openreview.net', 'api.openreview.net', 'api2.openreview.net'].includes(host) &&
    /^\/(?:forum|pdf|notes|attachment)\/?$/i.test(path) &&
    /^[-\w]{4,64}$/.test(one('id'))
  )
    return ['openreview:' + one('id'), 'OpenReview'];
  if (
    host === 'raw.githubusercontent.com' &&
    (m = path.match(/^\/mlresearch\/(v\d+)\/(?:main|master)\/assets\/([^/]+)\/\2\.pdf$/i))
  )
    return ['pmlr:' + (m[1] + '/' + m[2]).toLowerCase(), 'PMLR'];
  if (
    host === 'proceedings.mlr.press' &&
    (m = path.match(/^\/(v\d+)\/([\w.-]+)(?:\/\2)?\.(?:pdf|html)\/?$/i))
  )
    return ['pmlr:' + (m[1] + '/' + m[2]).toLowerCase(), 'PMLR'];
  if (
    [
      'papers.nips.cc',
      'proceedings.neurips.cc',
      'papers.neurips.cc',
      'proceedings.nips.cc',
      'proceedings.colm.cc',
      'proceedings.mlsys.org',
    ].includes(host) &&
    (m = path.match(
      /^\/(?:paper|paper_files\/paper)\/(\d{4})\/(?:hash|file)\/([a-f0-9]{32})-(?:Abstract|Paper)[-\w]*\.(?:pdf|html)\/?$/i,
    ))
  )
    return host === 'proceedings.mlsys.org'
      ? ['mlsys:' + m[1] + '/' + m[2].toLowerCase(), 'MLSys ' + m[1]]
      : host === 'proceedings.colm.cc'
        ? ['colm:' + m[1] + '/' + m[2].toLowerCase(), 'COLM ' + m[1]]
        : ['neurips:' + m[1] + '/' + m[2].toLowerCase(), 'NeurIPS ' + m[1]];
  if (
    host === 'openaccess.thecvf.com' &&
    (m = path.match(/^\/(content[\w./-]*?)\/(?:papers|html)\/([^/]+_paper)\.(?:pdf|html)\/?$/i))
  ) {
    const venue = m[2].match(/_(CVPR|ICCV|WACV|ECCV)(W?)_(\d{4})_paper$/i);
    return [
      'cvf:' + m[1] + '/' + m[2],
      venue ? (venue[1] + venue[2]).toUpperCase() + ' ' + venue[3] : 'CVF',
    ];
  }
  if (
    host === 'ojs.aaai.org' &&
    (m = path.match(/^\/index\.php\/AAAI\/article\/(?:view|download)\/(\d+)(?:\/|$)/i))
  )
    return ['aaai:' + m[1], 'AAAI'];
  if (host === 'ijcai.org' && (m = path.match(/^\/proceedings\/(20\d\d)\/(\d+)(?:\.pdf|\/)?$/i)))
    return doi('10.24963/ijcai.' + m[1] + '/' + Number(m[2]));
  if (
    host === 'isca-archive.org' &&
    (m = path.match(/^\/(interspeech_\d{4}\/[^/]+?)\.(?:html|pdf)$/i))
  )
    return ['isca:' + m[1].toLowerCase(), 'Interspeech'];
  if (host === 'roboticsproceedings.org' && (m = path.match(/^\/(rss\d+\/p\d+)\.(?:html|pdf)$/i)))
    return ['rss:' + m[1].toLowerCase(), 'RSS'];
  if (
    host === 'rlj.cs.umass.edu' &&
    (m = path.match(/^\/(20\d\d\/papers\/paper\d+)\.(?:html|pdf)$/i))
  )
    return ['rlj:' + m[1].toLowerCase(), 'RLJ'];
  if (host === 'ecva.net' && /^\/papers\/eccv_\d{4}\//i.test(path))
    return ['ecva:' + path.toLowerCase(), 'ECCV'];
  if (
    [
      'eccv.ecva.net',
      'cvpr.thecvf.com',
      'iccv.thecvf.com',
      'wacv.thecvf.com',
      'iclr.cc',
      'icml.cc',
      'neurips.cc',
    ].includes(host) &&
    (m = path.match(/^\/virtual\/(20\d\d)\/(?:[^/]+\/)?(poster|oral|spotlight)\/(\d+)\/?$/i))
  )
    return [
      'virtual:' + host + ':' + m[1] + ':' + m[2].toLowerCase() + ':' + m[3],
      host.split('.')[0].toUpperCase() + ' ' + m[1],
    ];
  if (host === 'media.eventhosts.cc' && /^\/Conferences\/ECCV20\d\d\/pdfs\/\d+\.pdf$/i.test(path))
    return ['media:' + path.toLowerCase(), 'ECCV'];
  if (['pubmed.ncbi.nlm.nih.gov', 'pmc.ncbi.nlm.nih.gov', 'ncbi.nlm.nih.gov'].includes(host)) {
    if ((m = path.match(/^\/(?:pubmed\/)?(\d+)\/?$/i))) return ['pmid:' + m[1], 'PMID ' + m[1]];
    if ((m = path.match(/^\/(?:pmc\/)?articles\/PMC(\d+)(?:\/|$)/i)))
      return ['pmc:' + m[1], 'PMC' + m[1]];
  }
  if (
    ['openalex.org', 'api.openalex.org'].includes(host) &&
    (m = path.match(/^\/(?:works\/)?(W\d+)\/?$/i))
  )
    return ['openalex:' + m[1].toUpperCase(), 'OpenAlex'];
  if (host === 'semanticscholar.org' && (m = path.match(/\/([a-f0-9]{40})\/?$/i)))
    return ['s2:' + m[1].toLowerCase(), 'Semantic Scholar'];
  if (host === 'ieeexplore.ieee.org') {
    const id = path.match(/^\/(?:abstract\/)?document\/(\d+)\/?$/i)?.[1] || one('arnumber');
    if (/^\d+$/.test(id)) return ['ieee:' + id, 'IEEE Xplore'];
  }
  if (
    host === 'sciencedirect.com' &&
    (m = path.match(/^\/science\/article\/(?:abs\/)?pii\/([\w-]+)\/?$/i))
  )
    return ['pii:' + m[1].toUpperCase(), 'ScienceDirect'];
  if (
    host === 'aclanthology.org' &&
    (m = path.match(/^\/([\w.-]+?)(?:\.pdf|\/)?$/i)) &&
    /\d/.test(m[1])
  )
    return doi('10.18653/v1/' + m[1]);
  if (host === 'nature.com' && (m = path.match(/^\/articles\/([\w-]+)(?:\.pdf|\/)?$/i)))
    return doi('10.1038/' + m[1]);
  let identifier =
    path.match(/\/(10\.\d{4,9}\/[^\s?#]+)$/i)?.[1] ||
    one('doi') ||
    one('DOI') ||
    (host.endsWith('.plos.org') ? one('id') : '');
  if (/^10\.\d{4,9}\/[^\s?#]+$/i.test(identifier)) {
    identifier = identifier.replace(/\/$/, '');
    if (host === 'link.springer.com') identifier = identifier.replace(/\.pdf$/i, '');
    if (!['doi.org', 'dx.doi.org', 'api.datacite.org', 'api.crossref.org'].includes(host))
      identifier = identifier.replace(/(?:\.full)?\.pdf$|\/(?:full|abstract|pdf|epdf)$/i, '');
    return doi(identifier);
  }
  // Keep unknown paths, protocol, port, and meaningful query values distinct.
  // Retain hash router paths, but ignore ordinary document anchors.
  if (!/^#(?:!|\/)/.test(url.hash)) url.hash = '';
  for (const k of new Set(q.keys())) {
    if (
      /^(?:utm_.*|gclid|dclid|fbclid|msclkid|srsltid|yclid|gbraid|wbraid|twclid|ttclid|mc_cid|mc_eid|igshid|_ga)$/i.test(
        k,
      )
    )
      q.delete(k);
  }
  q.sort();
  return ['url:' + url.href, host];
}
function paperKey(url) {
  return paperIdentity(url)[0];
}
function paperSource(url) {
  return paperIdentity(url)[1];
}

function citationKey(p) {
  return p?.sourceId || paperKey(p?.url);
}

function reviewId(url) {
  const key = url ? paperKey(url) : '';
  return key.startsWith('openreview:') ? key.slice(11) : '';
}

function citationFallback(source) {
  const u = new URL(source),
    host = u.hostname.replace(/^www\./i, '');
  if (/(^|\.)arxiv\.org$/i.test(host)) {
    const id = u.pathname.match(/^\/(?:abs|pdf|html)\/(.+?)(?:\.pdf)?\/?$/i)?.[1];
    if (id) return 'arXiv:' + id;
  }
  if (/(^|\.)doi\.org$/i.test(host)) return 'DOI ' + u.pathname.slice(1);
  if (/(^|\.)openreview\.net$/i.test(host) && u.searchParams.has('id'))
    return 'OpenReview ' + u.searchParams.get('id');
  if (host === 'pubmed.ncbi.nlm.nih.gov' && /^\/\d+\/?$/.test(u.pathname))
    return 'PMID ' + u.pathname.split('/')[1];
  return host;
}

export { citationFallback, citationKey, paperURL, paperKey, paperSource, reviewId };
