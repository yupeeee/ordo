import { providerCitation, reviewRecord } from '../metadata.js';

function oaRecord(w) {
  return providerCitation(
    w?.authorships?.map((p) => p.author?.display_name || p.raw_author_name),
    w?.publication_year,
    w?.title,
  );
}

function lookupExactPages(addresses, get) {
  if (!addresses.length) return null;
  const query = 'locations.landing_page_url:' + encodeURIComponent(addresses.join('|'));
  return get(
    'https://api.openalex.org/works?filter=' +
      query +
      '&select=title,publication_year,authorships,locations&per_page=3',
    (data) => {
      const hits = data?.results?.filter((w) =>
        w.locations?.some((r) => addresses.includes(r.landing_page_url)),
      );
      if (hits?.length !== 1) return null;
      const w = hits[0];
      if (addresses[0].startsWith('https://openreview.net/')) {
        const authors = w?.authorships?.map((a) => a.author?.display_name || a.raw_author_name);
        const venue =
          w.locations?.find((l) => addresses.includes(l.landing_page_url))?.source?.display_name ||
          '';
        return reviewRecord(
          authors,
          w.title,
          /openreview/i.test(venue) ? '' : venue,
          w.publication_year,
        );
      }
      return oaRecord(w);
    },
  );
}

export { lookupExactPages, oaRecord };
