import { activeSlide, deck, isContent } from '../deck/model.js';

// Only the active slide is saved. Keep the other slides by identity so the
// selection follows them through a move, even when the active slide is in the middle.
let selection = null;

function setSelection(group) {
  selection = group;
}

function selectedSlides() {
  if (!selection) return [];
  const { anchor, fixed } = selection;
  const start = deck.slides.indexOf(anchor);
  if (start < 0) return [];
  const first = Math.min(start, deck.active),
    last = Math.max(start, deck.active);
  const slides = deck.slides.filter(
    (slide, i) => fixed?.has(slide) || (i >= first && i <= last && isContent(slide)),
  );
  return slides.length > 1 ? slides : [];
}

// Shift adjusts the range from the last click, keeping any individual picks.
// Toggling a member of a range turns its remaining slides into individual picks.
function extendSelection(index, toggle) {
  if (!toggle) return { index, group: selection ?? { anchor: activeSlide() } };
  const clicked = deck.slides[index];
  const fixed = new Set(selectedSlides());
  fixed.add(activeSlide());
  let anchor = clicked;
  if (fixed.has(clicked)) {
    if (fixed.size === 1) return { index, group: null };
    fixed.delete(clicked);
    anchor = clicked === activeSlide() ? [...fixed].at(-1) : activeSlide();
  } else fixed.add(clicked);
  return {
    index: deck.slides.indexOf(anchor),
    group: fixed.size > 1 ? { anchor, fixed } : null,
  };
}

export { extendSelection, selectedSlides, selection, setSelection };
