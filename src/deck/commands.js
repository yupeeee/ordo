import { buildPositions, dirtyIndices, endOfSection, positions } from './derive.js';
import {
  freshSectionId,
  headingSlices,
  outlineText,
  subNumber,
  writeHeadingMarks,
} from './headings.js';
import { deck, fixedOpening, isContent, isDivider } from './model.js';
import { createSlide } from '../slides/catalog.js';
import { forgetExample } from '../slides/examples.js';
import { cleanLines } from '../slides/fields.js';

function insertionIndex() {
  if (deck.active < fixedOpening.length) {
    const first = deck.slides.findIndex(isDivider);
    if (first >= 0) return first + 1;
  }
  return Math.max(fixedOpening.length, deck.active + 1);
}

function insertSlide(index, slide) {
  deck.slides.splice(index, 0, slide);
}
function deleteSlide(index) {
  if (deck.slides[index].required) return false;
  deck.slides.splice(index, 1);
  return true;
}

// Match by identity to preserve gaps and dividers. Focus the slide that fills
// the first gap, or the previous slide if the selection ran to the end.
function deleteSlides(slides) {
  const picked = new Set(slides);
  const first = deck.slides.findIndex((slide) => picked.has(slide));
  if (first < 0) return null;
  if (slides.length === 1) {
    if (!deleteSlide(first)) return null;
  } else {
    if (slides.some((slide) => slide.required || !isContent(slide))) return null;
    const remaining = deck.slides.filter((slide) => !picked.has(slide));
    if (remaining.length + slides.length !== deck.slides.length) return null;
    deck.slides = remaining;
  }
  return Math.min(first, deck.slides.length - 1);
}

function moveBlock(start, end, destination) {
  const block = deck.slides.splice(start, end - start);
  deck.slides.splice(destination, 0, ...block);
}

function writeHeadings(outlineModel, reorderGroups = false) {
  const { rows, before, members } = outlineModel;
  const groups = indexOutline(outlineModel);
  const kept = new Set(rows);
  const oldRoots = new Map(deck.slides.filter(isDivider).map((s, i) => [s, i]));
  for (const group of groups) {
    let sec = group.row.slide;
    if (!sec) {
      sec = group.row.slide = createSlide('section');
      forgetExample(sec, 'title');
      sec.sectionKey = freshSectionId();
      if (!group.row.text.trim()) sec.pendingHeading = true;
    }
    group.section = sec;
    sec.fields.title = group.row.text;
    sec.fields.subs = group.sub.map((row) => row.text).join('\n');
    writeHeadingMarks(group);
    if (sec.fields.title.trim() || sec.fields.subs.trim()) delete sec.pendingHeading;
    if (group.sub.length === 1 && !sec.fields.subs) sec.emptySub = true;
    else delete sec.emptySub;
  }
  for (const m of members) {
    // Removing a heading never removes its research slides.
    if (!kept.has(m.target)) {
      const old = oldRoots.get(m.original.slide) ?? 0;
      m.target = kept.has(m.original)
        ? m.original
        : groups[Math.max(0, Math.min(groups.length - 1, old - 1))].row;
    }
    const row = m.target,
      g = row.group,
      s = m.slide,
      key = g.section.sectionKey;
    m.original = g.row;
    const link = row.link;
    s.headingLinks ??= {};
    s.headingLinks[key] = { key: link, title: (link === 'parent' ? g.row.text : row.text).trim() };
    s.headingMode = link;
    s.lastHeading = s.headingLinks[key].title;
  }
  if (reorderGroups) {
    const order = new Map(rows.map((row, i) => [row, i]));
    members.sort((a, b) => order.get(a.target) - order.get(b.target));
  }
  for (const m of members) m.target.group.slides.push(m.slide);
  deck.slides = before.concat(groups.flatMap((g) => [g.section, ...g.slides]));
}

function outlineGroups(outlineModel) {
  const groups = [];
  let group;
  for (const row of outlineModel.rows) {
    if (!row.isSub) {
      group = { row, sub: [], slides: [], section: row.slide };
      groups.push(group);
    } else group.sub.push(row);
    row.group = group;
  }
  return groups;
}
function indexOutline(outlineModel) {
  const groups = outlineGroups(outlineModel);
  for (const [i, g] of groups.entries()) {
    const num = String(i + 1);
    g.row.label = num + '.';
    g.row.link = 'parent';
    let count = 0;
    g.sub.forEach((r, j) => {
      r.label = num + '.' + (j + 1);
      r.link = r.text.trim() ? 'sub:' + ++count : 'parent';
    });
  }
  return groups;
}

function targetHeading(t) {
  return t && positions.get(t.section)?.section?.items.find((h) => h.key === t.key);
}
function slideTarget(s) {
  const info = positions.get(s),
    section = info?.section;
  if (!section) return null;
  return { section: deck.slides[section.index], key: info.selected?.key || 'parent' };
}
function setSlideHeading(s, target) {
  const h = targetHeading(target);
  if (!h) return;
  s.headingMode = h.key;
  s.lastHeading = h.title;
  s.headingLinks ??= {};
  s.headingLinks[target.section.sectionKey] = { key: h.key, title: h.title };
}

// Resolve edits made directly in the multiline Subsections field. Match exact
// titles first (including repeats), then pair renames within the changed lines.
function relinkSubsections(section) {
  const info = positions.get(section)?.section;
  if (!info) return;
  const previous = info.items.slice(1),
    next = cleanLines(section.fields.subs);
  const unused = new Set(previous),
    mapping = new Map();
  const match = next.map((title) => {
    const old = previous.find((h) => unused.has(h) && h.title === title);
    if (old) unused.delete(old);
    return old;
  });
  for (let i = 0; i < next.length; i++) {
    const old = match[i] || unused.values().next().value;
    if (old) {
      unused.delete(old);
      mapping.set(old.key, { key: 'sub:' + (i + 1), title: next[i] });
    }
  }
  const start = info.index + 1,
    end = endOfSection(info.index),
    arr = deck.slides.slice(start, end);
  let regroup = previous.length !== next.length;
  for (const s of arr) {
    const old = positions.get(s)?.selected;
    if (!old || old.key === 'parent') continue;
    const to = mapping.get(old.key) || info.items[0];
    if (old.key !== to.key) regroup = true;
    s.headingLinks[info.key] = { ...to };
    s.headingMode = to.key;
    s.lastHeading = to.title;
  }
  if (regroup) {
    arr.sort((a, b) => subNumber(a.headingMode) - subNumber(b.headingMode));
    deck.slides.splice(start, arr.length, ...arr);
    for (let i = start; i < end; i++) dirtyIndices.add(i);
  }
  buildPositions();
}

function readOutline() {
  buildPositions();
  const rows = [],
    before = [],
    members = [];
  let parent = null,
    headings = [];
  for (const slide of deck.slides) {
    if (isDivider(slide)) {
      parent = { ...outlineText(false, slide.fields.title), slide };
      rows.push(parent);
      headings = [];
      const raw = slide.fields.subs;
      const titles = raw || slide.emptySub ? headingSlices(raw) : [];
      for (const { line: text, start } of titles) {
        const row = outlineText(true, text);
        row.offset = start;
        rows.push(row);
        if (text.trim()) headings.push(row);
      }
    } else if (!parent) before.push(slide);
    else {
      const key = positions.get(slide)?.selected?.key;
      const target = key?.startsWith('sub:') ? headings[Number(key.slice(4)) - 1] : null;
      members.push({ slide, target: target || parent, original: parent });
    }
  }
  return { rows, before, members };
}

// The drop slot is measured before removing the selection. Across sections
// the selected slides may have dividers between them that must stay behind.
function relocateSlides(slides, slot, target) {
  if (!slides.length || !targetHeading(target)) return null;
  const parent = deck.slides.indexOf(target.section);
  if (!Number.isInteger(slot) || parent < 0 || slot <= parent || slot > endOfSection(parent))
    return null;
  const picked = new Set(slides),
    moving = [],
    remaining = [];
  let dest = slot;
  for (const [i, slide] of deck.slides.entries()) {
    if (!picked.has(slide)) {
      remaining.push(slide);
      continue;
    }
    if (!isContent(slide)) return null;
    moving.push(slide);
    if (i < slot) dest--;
  }
  if (moving.length !== slides.length) return null;
  const unchanged = moving.every((slide, i) => {
    const current = slideTarget(slide);
    return (
      deck.slides[dest + i] === slide &&
      current?.section === target.section &&
      current.key === target.key
    );
  });
  if (unchanged) return null;
  for (const slide of moving) setSlideHeading(slide, target);
  remaining.splice(dest, 0, ...moving);
  deck.slides = remaining;
  return dest;
}

export {
  deleteSlide,
  deleteSlides,
  indexOutline,
  insertSlide,
  insertionIndex,
  moveBlock,
  readOutline,
  relinkSubsections,
  relocateSlides,
  setSlideHeading,
  slideTarget,
  targetHeading,
  writeHeadings,
};
