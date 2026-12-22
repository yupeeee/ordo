import assert from 'node:assert/strict';
import test from 'node:test';
import { arxivDoi } from '../../src/citations/providers/arxiv.js';
import { doiLookup } from '../../src/citations/providers/doi.js';
import { externalReview } from '../../src/citations/providers/openreview.js';

test('Versioned arXiv PDFs use DataCite first and retain the paper identifier', async () => {
  const doi = arxivDoi('arxiv.org', '/pdf/2103.12345v4.pdf');
  assert.equal(doi, '10.48550/arXiv.2103.12345');
  const paper = await doiLookup(
    doi,
    async (url, parse) => {
      assert.equal(url, 'https://api.datacite.org/dois/' + doi);
      return parse({
        data: {
          attributes: {
            creators: [{ familyName: 'Cho' }],
            titles: [{ title: 'An example' }],
            publicationYear: 2021,
          },
        },
      });
    },
    assert.fail,
  );
  assert.equal(paper.label, 'Cho (2021)');
  assert.equal(paper.title, 'An example');
});

test('An ordinary DOI starts with Crossref and falls back when metadata is absent', async () => {
  const calls = [];
  const paper = await doiLookup(
    '10.1234/example',
    async (url, parse) => {
      calls.push(new URL(url).hostname);
      if (calls.length < 3) return null;
      return parse({
        title: 'A second example',
        publication_year: 2023,
        authorships: [{ raw_author_name: 'A. Park' }, { raw_author_name: 'S. Han' }],
      });
    },
    assert.fail,
  );
  assert.deepEqual(calls, ['api.crossref.org', 'api.datacite.org', 'api.openalex.org']);
  assert.equal(paper.label, 'Park & Han (2023)');
});

test('OpenReview accepts only the requested paper and skips work after cancellation', async () => {
  const id = 'Example123';
  const get = async (url, parse) => {
    if (!url.includes('openreview.net/notes')) return null;
    return parse({
      notes: [
        {
          id: 'Other',
          content: { title: 'Wrong paper', venue: 'ICLR 2025', authors: ['A. Park'] },
        },
        {
          id,
          content: {
            title: { value: 'Chosen paper' },
            venue: { value: 'ICLR 2025' },
            authors: { value: ['S. Lee'] },
          },
        },
      ],
    });
  };
  const paper = await externalReview(id, get, assert.fail, new AbortController().signal);
  assert.equal(paper.title, 'Chosen paper');
  assert.equal(paper.label, 'Lee (2025)');
  const controller = new AbortController();
  controller.abort();
  assert.equal(await externalReview(id, assert.fail, assert.fail, controller.signal), null);
});
