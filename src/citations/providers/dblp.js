import { reviewRecord } from '../metadata.js';

function dblpRecord(data) {
  const rows = data?.results?.bindings;
  if (
    !rows?.length ||
    rows.length >= 500 ||
    !rows[0].work?.value ||
    rows.some((r) => r.work?.value !== rows[0].work.value)
  )
    return null;
  const authors = rows
    .slice()
    .sort((a, b) => Number(a.rank.value) - Number(b.rank.value))
    .map((r) => r.name.value.replace(/\s+\d{4}$/, ''));
  const p = rows[0];
  return reviewRecord(authors, p.title.value.replace(/\.$/, ''), p.venue.value, p.year.value);
}

// Match the exact OpenReview note URL, retaining the published author order.
function lookupDblpReview(id, get) {
  const query =
    'PREFIX d: <https://dblp.org/rdf/schema#> SELECT ?work ?title ?venue ?year ?name ?rank WHERE { ?work d:documentPage <https://openreview.net/forum?id=' +
    id +
    '>; d:title ?title; d:publishedIn ?venue; d:yearOfPublication ?year; d:hasSignature ?s . ?s d:signatureOrdinal ?rank; d:signatureDblpName ?name } ORDER BY ?work ?rank LIMIT 500';
  return get(
    'https://sparql.dblp.org/sparql?query=' + encodeURIComponent(query) + '&format=json',
    dblpRecord,
    false,
    9500,
  );
}

export { lookupDblpReview };
