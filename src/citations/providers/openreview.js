import { parseReviewBibtex } from '../bibtex.js';
import { reviewRecord, reviewText, reviewVenue, reviewYear } from '../metadata.js';
import { lookupDblpReview } from './dblp.js';

// OpenReview metadata. Only use exact paper IDs, including for the optional
// online sources. A submission invitation alone is not a publication venue.
function reviewNote(data, id) {
  const n = data?.notes?.find((note) => note?.id === id);
  if (!n) return null;
  const field = (k) => n.content?.[k]?.value ?? n.content?.[k];
  const bib = parseReviewBibtex(field('_bibtex') || field('bibtex'), id);
  const venue = reviewText(field('venue')),
    group = reviewText(field('venueid'));
  const date = Number(n.pdate || n.odate || n.cdate);
  const year =
    reviewYear(venue) ||
    reviewYear(group) ||
    reviewYear(bib?.year) ||
    reviewYear(field('year')) ||
    (date > 1e11 ? String(new Date(date).getUTCFullYear()) : '');
  const names = field('authors');
  const authors =
    Array.isArray(names) && names.length ? names.map((a) => a?.value ?? a) : bib?.authors;
  const explicit = /withdrawn|rejected|under review|submitted to|submission\b|desk reject/i.test(
    venue,
  );
  const venueName = explicit
    ? ''
    : reviewVenue(venue, year) || bib?.venue || reviewVenue(group, year);
  return reviewRecord(authors, reviewText(field('title')) || bib?.title, venueName, year);
}

async function externalReview(id, get, exactPages, signal) {
  if (!/^[-\w]{4,64}$/.test(id) || signal?.aborted) return null;
  const ask = (host) =>
    get('https://' + host + '.openreview.net/notes?id=' + encodeURIComponent(id), (data) =>
      reviewNote(data, id),
    );
  const primary = async () => {
    const v2 = await ask('api2');
    if (v2 || signal?.aborted) return v2;
    return ask('api');
  };
  const alternatives = [primary(), lookupDblpReview(id, get)];
  const complete = (p) => !!(p?.label && p.title && p.venue && p.authors?.length);
  try {
    return await Promise.any(
      alternatives.map(async (result) => {
        const paper = await result;
        if (complete(paper)) return paper;
        throw new Error('Incomplete metadata');
      }),
    );
  } catch {
    const [note, entry] = await Promise.all(alternatives);
    if (signal?.aborted) return null;
    return (
      note ||
      entry ||
      (await exactPages([
        'https://openreview.net/forum?id=' + id,
        'https://openreview.net/pdf?id=' + id,
      ]))
    );
  }
}

export { externalReview };
