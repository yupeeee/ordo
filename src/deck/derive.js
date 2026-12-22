import { chooseSource, freshSectionId } from './headings.js';
import { deck, isContent, isDivider, isOutline } from './model.js';
import { cleanLines } from '../slides/fields.js';
import { tableData } from '../slides/table/model.js';
import { isMixedFormula, mathPieces, noTag } from '../text/math.js';

// Source fields remain editable. Derive all references from the current order at paint time.

function displaysOn(s, d) {
  let count = 0;
  for (const [key, src] of Object.entries(d)) {
    if (typeof src !== 'string' || !src.trim() || key === 'tag') continue;
    if (key === 'formula' && !isMixedFormula(src) && !s.refs?.formula?.length) {
      if (!noTag(src)) count++;
      continue;
    }
    if (s.id === 'pair' && /^(label|caption)[1-4]$/.test(key) && Number(key.at(-1)) > s.figureCount)
      continue;
    const strings = key === 'rows' ? tableData(s).flat() : [src];
    for (const t of strings)
      if (t.includes('$$')) {
        for (const p of mathPieces(t)) if (p.mode === 'display' && !noTag(p.tex)) count++;
      }
  }
  return count;
}
const positions = new WeakMap();

let outlineEntries = [],
  outlineKey = '';

// Resolve heading choices once per refresh, before any view is rendered.
function resolveHeadings(slides) {
  let section = null,
    secIndex = 0;
  return slides.map((s, i) => {
    const divider = isDivider(s),
      d = { ...s.fields };
    let selected = null;
    if (divider) {
      const number = String(++secIndex);
      d.num = number;
      const key = (s.sectionKey ??= freshSectionId());
      const items = [];
      items.push({ key: 'parent', title: d.title.trim(), num: number });
      cleanLines(d.subs).forEach((title, j) =>
        items.push({ key: 'sub:' + (j + 1), title, num: number + '.' + (j + 1) }),
      );
      section = { title: d.title.trim(), number, items, index: i, key };
    } else if ('num' in d) {
      selected = chooseSource(s, section);
      d.num = selected?.num || '';
      d.title = selected?.title || '';
    }

    return { d, section: divider || isContent(s) ? section : null, selected };
  });
}

// Pure numbering pass. Its input is the resolved headings in slide order.
function derivePositions(slides, headings) {
  let eq = 0;
  const entries = [];
  const pages = slides.map((s, i) => {
    const heading = headings[i],
      d = heading.d;
    if (isDivider(s))
      entries.push({
        index: i,
        key: heading.section.key,
        title: heading.section.title,
        num: d.num.trim(),
      });

    // An outline repeats a title and never consumes an equation number.
    const total = isOutline(s) ? 0 : displaysOn(s, d),
      start = eq + 1;
    if (s.eqMode !== 'hidden') eq += total;

    return { ...heading, start, total };
  });
  return { pages, entries };
}

const dirtyIndices = new Set();
function buildPositions() {
  const { pages, entries } = derivePositions(deck.slides, resolveHeadings(deck.slides));
  deck.slides.forEach((s, i) => {
    const info = pages[i];
    const { d, start, total } = info;

    const prev = positions.get(s);
    if (
      prev &&
      (prev.d.num !== d.num || prev.d.title !== d.title || (prev.start !== start && total))
    )
      dirtyIndices.add(i);
    positions.set(s, info);
  });
  const nextKey = JSON.stringify(entries);
  if (outlineKey !== nextKey) {
    outlineKey = nextKey;
    outlineEntries = entries;
    dirtyIndices.add(1);
  }
}

function parentFor(i) {
  const s = deck.slides[i],
    section = positions.get(s)?.section;
  return isContent(s) && section ? section.index : -1;
}
function endOfSection(i) {
  if (!isDivider(deck.slides[i])) return i + 1;
  let j = i + 1;
  while (j < deck.slides.length && parentFor(j) === i) j++;
  return j;
}

export {
  buildPositions,
  derivePositions,
  dirtyIndices,
  endOfSection,
  outlineEntries,
  parentFor,
  positions,
  resolveHeadings,
};
