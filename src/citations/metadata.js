import { reviewId } from './identity.js';

// Shared normalization for offline records, BibTeX and the online providers.

function reviewText(value) {
  return typeof value === 'string'
    ? value
        .replace(/<\/?(?:i|b|span|em|sup|sub|strong|br)\b[^>]*>/gi, '')
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
}
function reviewYear(value) {
  return String(value ?? '').match(/(?:^|[^\d])((?:19|20)\d{2})(?!\d)/)?.[1] || '';
}
function reviewVenue(text, year) {
  let raw = reviewText(text);
  if (
    !raw ||
    /withdrawn|rejected|under review|submitted to|submission\b|desk reject|^anonymous$/i.test(raw)
  )
    return '';
  const when = reviewYear(raw) || reviewYear(year);
  raw = raw
    .replace(/^https?:\/\/(?:www\.)?openreview\.net\/group\?id=/i, '')
    .replace(/\.cc\//gi, '/')
    .replace(/\/(?:Conference|Journal|[A-Za-z_]+_Track)$/i, '')
    .replace(/[/_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const conferences = [
    [/\bICLR\b|international conference on learning representations/i, 'ICLR'],
    [/\b(?:NeurIPS|NIPS)\b|neural information processing systems/i, 'NeurIPS'],
    [/\bICML\b|international conference on machine learning/i, 'ICML'],
    [/\bTMLR\b|transactions on machine learning research|Trans\. Mach\. Learn\. Res\./i, 'TMLR'],
    [/\bCVPR\b|conference on computer vision and pattern recognition/i, 'CVPR'],
    [/\bICCV\b|international conference on computer vision/i, 'ICCV'],
    [/\bAISTATS\b|artificial intelligence and statistics/i, 'AISTATS'],
    [/\bCOLM\b|conference on language modeling/i, 'COLM'],
    [/\bUAI\b|uncertainty in artificial intelligence/i, 'UAI'],
  ];
  const found = conferences.find(([re]) => re.test(raw));
  if (found && !/workshop|symposium|tutorial|journal.track|findings of/i.test(raw)) raw = found[1];
  else raw = raw.replace(/\s+(?:poster|oral|spotlight|accept)$/i, '').trim();
  if (!raw) return '';
  return (raw + (when && !reviewYear(raw) ? ' ' + when : '')).slice(0, 240);
}
function reviewLabel(authors, year) {
  if (!authors?.length || !reviewYear(year)) return '';
  if (
    authors.some(
      (n) =>
        !n ||
        /^(?:anonymous|anonymi[sz]ed|unknown|n\/a|redacted|blind submission|undisclosed)(?:\b|$)/i.test(
          n,
        ),
    )
  )
    return '';
  return paperCitationLabel(authors, reviewYear(year));
}
function reviewRecord(names, title, venue, date) {
  const authors = Array.isArray(names) ? names.map(reviewText) : [];
  const year = reviewYear(venue) || reviewYear(date),
    label = reviewLabel(authors, year);
  if (!label || authors.length > 1024) return null;
  return {
    label,
    title: reviewText(title).slice(0, 4000),
    authors,
    venue: reviewVenue(venue, year),
    year,
  };
}

function validPaperDetails(r) {
  return (
    (r.sourceId == null || typeof r.sourceId === 'string') &&
    (r.venue == null || typeof r.venue === 'string') &&
    (r.year == null || typeof r.year === 'string') &&
    (r.authors == null ||
      (Array.isArray(r.authors) && r.authors.every((n) => typeof n === 'string')))
  );
}
function paperDetails(r) {
  if (!r || !validPaperDetails(r) || !(r.venue || r.year || r.authors?.length)) return {};
  return {
    ...(r.sourceId ? { sourceId: r.sourceId } : {}),
    venue: r.venue || '',
    authors: r.authors?.slice() || [],
    year: r.year || '',
  };
}
function reviewNeedsDetails(p) {
  return !!reviewId(p?.url) && !(p?.venue && p?.title && p?.authors?.length);
}
function cachedCitation(p) {
  return p.state !== 'missing' && (p.state === 'manual' || !reviewNeedsDetails(p));
}

function displayDetails(p) {
  return !!(p?.sourceId || p?.venue || p?.authors?.length || reviewId(p?.url));
}

function paperCitationLabel(authors, year) {
  const clean = reviewText;
  function surname(person) {
    const known = clean(
      person?.family || person?.familyName || person?.lastName || person?.collectiveName,
    );
    if (known) return known;
    const name = clean(
      typeof person === 'string'
        ? person
        : person?.name || person?.display_name || person?.fullName,
    );
    if (!name) return '';
    if (
      person?.nameType === 'Organizational' ||
      /\b(consortium|collaboration|research group|working group|team|laboratory|association|organization)\b/i.test(
        name,
      )
    )
      return name;
    const words = name
      .replace(/,?\s+(?:Jr\.?|Sr\.?|II|III|IV)$/i, '')
      .split(',')[0]
      .trim()
      .split(' ');
    let i = words.length - 1;
    while (
      i > 0 &&
      /^(d[ieu]|da|del|de[lnrs]|van|von|ter|la|le|al|bin|dos|das|des|der|den)$/i.test(words[i - 1])
    )
      i--;
    return words.slice(i).join(' ');
  }
  if (!Array.isArray(authors) || !authors.length || !year) return null;
  const first = surname(authors[0]),
    second = authors.length === 2 ? surname(authors[1]) : '';
  if (
    !first ||
    (authors.length === 2 && !second) ||
    /^(?:anonymous|anonymized|unknown|n\/a|redacted|blind submission)/i.test(first)
  )
    return null;
  const lead = authors.length > 2 ? first + ' et al.' : second ? first + ' & ' + second : first;
  return lead + ' (' + year + ')';
}

// Short labels from providers that supply only the author list, title and year.
function providerCitation(authors, date, title) {
  const clean = (value) =>
    typeof value === 'string'
      ? value
          .replace(/<[^>]*>/g, '')
          .replace(/[\u0000-\u001f\u007f]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
  const yearOf = (value) => String(value ?? '').match(/\b(?:1\d{3}|20\d\d)\b/u)?.[0] || '';
  const year = yearOf(date);
  const label = paperCitationLabel(authors, year);
  return label ? { label, title: clean(title).slice(0, 800) } : null;
}

export {
  cachedCitation,
  displayDetails,
  paperDetails,
  providerCitation,
  reviewLabel,
  reviewNeedsDetails,
  reviewRecord,
  reviewText,
  reviewVenue,
  reviewYear,
  validPaperDetails,
};
