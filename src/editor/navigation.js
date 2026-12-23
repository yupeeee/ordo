import {
  insertionIndex,
  moveBlock,
  relocateSlides,
  slideTarget,
  targetHeading,
} from '../deck/commands.js';
import { endOfSection, positions } from '../deck/derive.js';
import { subNumber } from '../deck/headings.js';
import { activeSlide, deck, fixedOpening, isContent, isDivider } from '../deck/model.js';
import { thumbAt } from './preview.js';
import { selectedSlides, selection } from './selection.js';
import { selectSlide, selectSlideGroup } from './session.js';
import { branches, treeTarget } from './tree.js';

// New and pasted content slides use the same heading and insertion point.
function slideInsertion(planned = null) {
  const last = selectedSlides().at(-1);
  if (last && !planned && !treeTarget)
    return { target: slideTarget(last), index: deck.slides.indexOf(last) + 1 };
  let target = planned || treeTarget || slideTarget(activeSlide());
  if (!target && deck.active < fixedOpening.length) {
    const first = deck.slides.find(isDivider);
    if (first) target = { section: first, key: 'parent' };
  }
  const index = target && (planned || treeTarget) ? targetEnd(target) : insertionIndex();
  return { target, index };
}

function moveSlide(delta) {
  let index = deck.active + delta;
  if (deck.active < fixedOpening.length) return;
  if (isDivider(activeSlide())) {
    if (index < fixedOpening.length || index >= deck.slides.length) return;
    const from = deck.active,
      end = endOfSection(from);
    if (delta < 0) {
      while (index >= fixedOpening.length && !isDivider(deck.slides[index])) index--;
      if (index < fixedOpening.length) return;
    } else {
      if (end >= deck.slides.length) return;
      index = endOfSection(end) - (end - from);
    }
    moveBlock(from, end, index);
    selectSlide(index, true);
    return;
  }
  // Use the outer edge in the direction of travel for Alt+Arrow moves.
  const edge = selectedSlides().at(delta < 0 ? 0 : -1);
  moveContentStep(edge ? deck.slides.indexOf(edge) : deck.active, delta);
}

function targetEnd(target) {
  const parent = deck.slides.indexOf(target.section);
  if (parent < 0) return insertionIndex();
  const last = endOfSection(parent);
  if (!targetHeading(target)) return parent + 1;
  if (target.branch && branches.includes(target.branch)) return target.branch.end;
  const same = branches.find((b) => b.section === target.section && b.key === target.key);
  if (same) return same.end;
  let end = parent + 1;
  for (let i = parent + 1; i < last; i++) {
    const key = positions.get(deck.slides[i]).selected?.key;
    if (key === target.key) end = i + 1;
    else if (subNumber(key) > subNumber(target.key) && end === parent + 1) break;
  }
  return end;
}
function transferSlide(from, dest, target) {
  const range = selectedSlides(),
    slide = deck.slides[from],
    moving = range.includes(slide) ? range : [slide],
    activeOffset = moving.indexOf(activeSlide());
  const index = relocateSlides(moving, dest, target);
  if (index === null) return false;
  if (moving.length === 1) selectSlide(index, true);
  else selectSlideGroup(index + activeOffset, selection, true);
  return true;
}
function moveToHeading(from, target) {
  transferSlide(from, targetEnd(target), target);
}
function moveContentStep(from, direction) {
  const row = thumbAt(from).parentElement;
  const prev = direction < 0;
  const other = prev ? row.previousElementSibling : row.nextElementSibling;
  if (!other) return;
  if (other.branch) {
    if (!prev) return transferSlide(from, other.branch.start, other.branch);
    const before = other.previousElementSibling;
    if (!before) return;
    const t = before.branch || slideTarget(deck.slides[Number(before.dataset.index)]);
    if (t) transferSlide(from, from, t);
  } else {
    const i = Number(other.dataset.index),
      next = deck.slides[i];
    if (!next) return; // Generated references follow the last authored slide.
    if (isDivider(next)) {
      if (prev) {
        const before = other.previousElementSibling;
        if (!before) return;
        const t = before.branch || slideTarget(deck.slides[Number(before.dataset.index)]);
        if (t) transferSlide(from, i, t);
      } else transferSlide(from, i + 1, slideTarget(next));
    } else if (isContent(next)) {
      const t = slideTarget(next);
      if (t) transferSlide(from, prev ? i : i + 1, t);
      else {
        moveBlock(from, from + 1, i);
        selectSlide(i, true);
      }
    }
  }
}

export { moveSlide, moveToHeading, slideInsertion, targetEnd, transferSlide };
