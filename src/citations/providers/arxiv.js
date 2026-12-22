// arXiv assigns a single DOI to all revisions of a paper.
function arxivDoi(host, path) {
  let m;
  if (
    ['arxiv.org', 'www.arxiv.org', 'export.arxiv.org', 'ar5iv.labs.arxiv.org'].includes(host) &&
    (m = path.match(
      /^\/(?:abs|pdf|html|format)\/(\d{4}\.\d{4,5}|[a-z][\w.-]*\/\d{7})(?:v\d+)?(?:\.pdf)?\/?$/i,
    ))
  )
    return '10.48550/arXiv.' + m[1];
  return '';
}

// arXiv records use DataCite first, with Semantic Scholar as the final fallback.
async function arxivLookup(doi, dataCite, openAlex, scholar) {
  return (
    (await dataCite()) || (await openAlex()) || (await scholar('ARXIV:' + doi.split(/arxiv\./i)[1]))
  );
}

export { arxivDoi, arxivLookup };
