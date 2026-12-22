import { providerCitation } from '../metadata.js';
import { arxivLookup } from './arxiv.js';
import { oaRecord } from './openalex.js';

const doiName = (s) => s?.match(/^10\.\d{4,9}\/[^\s#?]+$/i)?.[0] || '';

async function doiLookup(doi, get, scholar) {
  const name = doi.split('/').map(encodeURIComponent).join('/');
  const arxiv = /^10\.48550\/arxiv\./i.test(doi);
  const dc = () =>
    get('https://api.datacite.org/dois/' + name, (data) => {
      const a = data?.data?.attributes;
      return providerCitation(
        a?.creators,
        a?.publicationYear || a?.published,
        a?.titles?.[0]?.title,
      );
    });
  const cr = () =>
    get('https://api.crossref.org/works/' + name, (data) => {
      const m = data?.message;
      const year = (k) => m?.[k]?.['date-parts']?.[0]?.[0];
      return providerCitation(
        m?.author,
        year('published') || year('issued') || year('published-print') || year('published-online'),
        m?.title?.[0],
      );
    });
  const openAlex = () => get('https://api.openalex.org/works/https://doi.org/' + name, oaRecord);
  if (arxiv) return arxivLookup(doi, dc, openAlex, scholar);
  return (await cr()) || (await dc()) || (await openAlex());
}

export { doiLookup, doiName };
