import { canClearSlide, clearedSlide, supportsClearSlide } from '../deck/clear.js';
import { activeSlide, deck } from '../deck/model.js';
import { $, toast } from './dom.js';
import { activeReference } from './references.js';
import { selectSlide } from './session.js';
import { treeTarget } from './tree.js';

// A generated References page leaves deck.active on the previous authored
// slide. Never use that index as the target of an action on a generated page.
function currentTarget() {
  if (activeReference >= 0 || treeTarget) return null;
  const slide = activeSlide();
  return supportsClearSlide(slide) ? slide : null;
}

function updateClearSlide() {
  const slide = currentTarget();
  const button = $('clearSlide');
  button.hidden = !slide;
  button.disabled = !canClearSlide(slide);
  if (!slide) return;
  button.title =
    {
      title: 'Clear the title and presenter details on this slide',
      table: 'Clear all cells, including hidden values, and the caption. Keep the table size.',
      figure: 'Clear the image and text on this slide',
      pair: 'Clear all images, labels and captions on this slide, including hidden figures',
    }[slide.id] || 'Clear all content on this slide. Keep the layout and linked heading.';
}

function initClearSlide() {
  $('clearSlide').onclick = (event) => {
    if ($('fields').hidden) return;
    const slide = currentTarget();
    const blank = clearedSlide(slide);
    if (!blank) return;

    deck.slides[deck.active] = blank;
    // Rebuild dependent numbering and references, and record one history step.
    selectSlide(deck.active, true);
    toast('Slide ' + (deck.active + 1) + ' cleared', { undo: true });

    // Give keyboard users a starting point. Avoid opening a phone keyboard
    // or moving the viewport just because the user tapped Clear all.
    if (event.detail === 0) {
      const first = $('fields').querySelector(
        '.fileLaunch, .tableCell, input[type=text][data-key], textarea[data-key]',
      );
      first?.focus({ preventScroll: true });
    }
  };
}

export { initClearSlide, updateClearSlide };
