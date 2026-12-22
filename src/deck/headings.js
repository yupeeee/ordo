import { splitOutsideMath } from '../text/math.js';
import { adjustMarks } from '../text/ranges.js';

function chooseSource(s, section) {
  if (!section?.items.length) return null;
  const find = (key) => section.items.find((it) => it.key === key);
  const byTitle = (t) => section.items.find((it) => it.title === t);
  const links = (s.headingLinks ??= {}),
    saved = links[section.key];
  let item;
  if (saved) {
    item = find(saved.key);
    // Subsections can change order. A section rename always keeps its parent link.
    if (saved.key !== 'parent' && item?.title !== saved.title) {
      item = section.items.find((it) => it.key !== 'parent' && it.title === saved.title) || item;
    }
  } else if (!Object.keys(links).length) {
    item = find(s.headingMode);
  } else if (s.lastHeading) {
    item = byTitle(s.lastHeading);
  }
  item = item || section.items[0];
  links[section.key] = { key: item.key, title: item.title };
  s.lastHeading = item.title;
  s.headingMode = item.key;
  return item;
}

const subNumber = (key) => (key?.startsWith('sub:') ? Number(key.slice(4)) : 0);

// A pasted list may move intact lines. Keep styles with the matching
// subsection and shift only the text that was actually edited.
function adjustSubsectionMarks(section, oldText, newText) {
  if (oldText === newText || (!section.marks?.subs?.length && !section.refs?.subs?.length)) return;
  // Inserting or deleting a newline can split or join an emphasized phrase
  // across adjacent rows. Preserve the whole span across that edit.
  let prefix = 0;
  while (prefix < Math.min(oldText.length, newText.length) && oldText[prefix] === newText[prefix])
    prefix++;
  const tail = Math.min(oldText.length, newText.length) - prefix;
  if (!tail || oldText.slice(-tail) === newText.slice(-tail)) {
    adjustMarks(section, 'subs', oldText, newText);
    return;
  }
  const old = headingSlices(oldText).filter((row) => row.trimmed);
  const next = headingSlices(newText).filter((row) => row.trimmed);
  const unused = new Set(old);
  const matched = next.map((row) => {
    const before = old.find((prev) => unused.has(prev) && prev.trimmed === row.trimmed);
    if (before) unused.delete(before);
    return before;
  });
  if (!matched.some((row, i) => row && old[i] !== row)) {
    adjustMarks(section, 'subs', oldText, newText);
    return;
  }
  const ranges = [],
    references = [];
  for (let i = 0; i < next.length; i++) {
    const prev = matched[i] || unused.values().next().value;
    if (!prev) continue;
    unused.delete(prev);
    const ref = { text: prev.line };
    copyHeadingSlice(ref, section, 'subs', prev.start, prev.end);
    if (!ref.marks && !ref.refs) continue;
    if (prev.line !== next[i].line) adjustMarks(ref, 'text', prev.line, next[i].line);
    const p = next[i].start;
    for (const r of ref.marks?.text || [])
      ranges.push({ start: p + r.start, end: p + r.end, mask: r.mask });
    for (const r of ref.refs?.text || [])
      references.push({ ...r, start: p + r.start, end: p + r.end });
  }
  setHeadingMarks(section, 'subs', ranges);
  setHeadingMarks(section, 'subs', references, 'refs');
}
const outlineText = (isSub, text = '') => ({ isSub, text });
const freshSectionId = () => 's' + crypto.getRandomValues(new Uint32Array(3)).join('-');
// Heading styling lives in the same strings that provide the section and
// content slide headings. Use local ranges while reorganizing individual rows.
function headingSlices(raw) {
  let at = 0;
  return splitOutsideMath(raw, /\r?\n/).map((line) => {
    const start = at,
      end = start + line.length;
    at = end + (raw.startsWith('\r\n', end) ? 2 : 1);
    return {
      line,
      start,
      end,
      offset: start + line.length - line.trimStart().length,
      trimmed: line.trim(),
    };
  });
}
function headingFormatLocation(owner, link) {
  if (!owner?.fields) return null;
  const key = link === 'parent' ? 'title' : 'subs',
    text = owner.fields[key] || '';
  if (key === 'title') return { owner, key, text, offset: text.length - text.trimStart().length };
  const slice = headingSlices(text).filter((p) => p.trimmed)[subNumber(link) - 1];
  return slice ? { owner, key, text, offset: slice.offset } : null;
}

function localHeadingMarks(ranges, start, end) {
  const clipped = [];
  for (const r of ranges || []) {
    if (r.start >= end || r.end <= start) continue;
    const a = Math.max(r.start, start),
      b = Math.min(r.end, end);
    if (b > a) clipped.push({ start: a - start, end: b - start, mask: r.mask });
  }
  return clipped;
}
// A reference is a single link. Splitting through its label leaves plain
// text on each side, while complete labels travel with their heading.
function localHeadingRefs(refs, start, end) {
  return (refs || [])
    .filter((r) => r.start >= start && r.end <= end && r.start < r.end)
    .map((r) => ({ ...r, start: r.start - start, end: r.end - start }));
}
function setHeadingMarks(owner, key, ranges, bucket = 'marks') {
  if (ranges.length) {
    owner[bucket] ??= {};
    owner[bucket][key] = ranges;
  } else if (owner[bucket]) {
    delete owner[bucket][key];
    if (!Object.keys(owner[bucket]).length) delete owner[bucket];
  }
}
function copyHeadingSlice(row, source, key, start, end) {
  setHeadingMarks(row, 'text', localHeadingMarks(source.marks?.[key], start, end));
  setHeadingMarks(row, 'text', localHeadingRefs(source.refs?.[key], start, end), 'refs');
}

function writeHeadingMarks(group) {
  const sec = group.section,
    subMarks = [],
    subRefs = [];
  group.row.offset = 0;
  setHeadingMarks(sec, 'title', localHeadingMarks(group.row.marks?.text, 0, group.row.text.length));
  setHeadingMarks(
    sec,
    'title',
    localHeadingRefs(group.row.refs?.text, 0, group.row.text.length),
    'refs',
  );
  let offset = 0;
  for (const row of group.sub) {
    row.offset = offset;
    for (const { start, end, mask } of row.marks?.text || [])
      subMarks.push({ start: start + offset, end: end + offset, mask });
    for (const ref of row.refs?.text || [])
      subRefs.push({ ...ref, start: ref.start + offset, end: ref.end + offset });
    offset += row.text.length + 1;
  }
  setHeadingMarks(sec, 'subs', subMarks);
  setHeadingMarks(sec, 'subs', subRefs, 'refs');
}
function parseHeadings(raw, defaultSub = false) {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim());
  const result = [];
  for (const value of lines) {
    const line = value.trim();
    const numbered = line.match(/^(\d+)(?:\.(\d+))?(?:[.)、．])?(?:[ \t\u00a0]+|$)(.*)$/u);
    if (numbered && (numbered[2] || /^\d+[.)、．]/.test(line))) {
      result.push(outlineText(!!numbered[2], numbered[3].trim()));
    } else {
      const sub = /^(?:\t| {2,})/.test(value) || /^[-–•◦▪]\s+/.test(line) || defaultSub;
      result.push(outlineText(sub, line.replace(/^[-–•◦▪]\s+/, '')));
    }
  }
  return result;
}

export {
  adjustSubsectionMarks,
  chooseSource,
  copyHeadingSlice,
  freshSectionId,
  headingFormatLocation,
  headingSlices,
  outlineText,
  parseHeadings,
  subNumber,
  writeHeadingMarks,
};
