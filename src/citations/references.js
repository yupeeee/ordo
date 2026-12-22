import { citationKey, paperURL } from './identity.js';
import { paperDetails } from './metadata.js';
import { deck } from '../deck/model.js';
import { catalog } from '../slides/catalog.js';
import { tableData } from '../slides/table/model.js';

// Citations are offsets in editable text, alongside emphasis. The bibliography
// is a view over current source fields, never a second copy of the slides.
function fieldText(owner, key, table = null) {
  if (owner === deck.settings) return key === 'footer' ? owner.footer : '';
  const rc = /^cell_(\d+)_(\d+)$/.exec(key);
  if (rc) return (table || tableData(owner))[+rc[1]]?.[+rc[2]] || '';
  const value = owner?.fields?.[key];
  return typeof value === 'string' ? value : '';
}
function referenceFields(s) {
  if (s === deck.settings) return ['footer'];
  return catalog[s.id].getTextFields(s);
}
function collectPapers() {
  const papers = new Map();
  function add(entry, owner, key, index) {
    const { label } = entry;
    const url = paperURL(entry.url),
      id = url && citationKey(entry);
    if (!id || !label.trim()) return;
    let p = papers.get(id);
    if (!p) {
      p = {
        ...paperDetails(entry),
        id,
        url,
        label,
        title: entry.title || '',
        state: entry.state,
        uses: [],
      };
      papers.set(id, p);
    }
    if (!p.title && entry.title) p.title = entry.title;
    if (!p.venue && entry.venue) p.venue = entry.venue;
    if (!p.authors?.length && entry.authors?.length) p.authors = entry.authors.slice();
    if (!p.year && entry.year) p.year = entry.year;
    if (p.state === 'missing' && entry.state !== 'missing') {
      p.label = label;
      p.state = entry.state;
      p.url = url;
    }
    p.uses.push({ owner, key, index, entry });
  }
  function visit(owner, index) {
    if (!owner.refs) return;
    const grid = owner.id === 'table' ? tableData(owner) : null;
    for (const key of referenceFields(owner)) {
      const list = owner.refs[key];
      if (!list?.length) continue;
      const value = fieldText(owner, key, grid);
      for (const r of list)
        if (r.end <= value.length && value.slice(r.start, r.end).trim()) add(r, owner, key, index);
    }
  }
  deck.slides.forEach((s, i) => {
    visit(s, i);
    if (i === 1) visit(deck.settings, -1);
  });
  return Array.from(papers.values());
}

function referenceGroups(papers) {
  if (papers.length < 2) return [];
  const count = Math.ceil(papers.length / (deck.settings.ratio === '4:3' ? 5 : 4));
  const groups = [];
  for (let i = 0, pos = 0; i < count; i++) {
    const n = Math.ceil((papers.length - pos) / (count - i));
    groups.push({ entries: papers.slice(pos, pos + n), offset: pos });
    pos += n;
  }
  return groups;
}

// Derived pages are excluded from the editable slide array and project files.
let referencePages = [];
function setReferencePages(pages) {
  referencePages = pages;
}

function outputLength() {
  return deck.slides.length + referencePages.length;
}

export { collectPapers, outputLength, referenceGroups, referencePages, setReferencePages };
