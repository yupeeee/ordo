import { buildPositions } from '../deck/derive.js';
import { activeSlide, deck } from '../deck/model.js';
import { committingReference } from './citation-dialog.js';
import { updateClearSlide } from './clear.js';
import { $ } from './dom.js';
import { updateFormatLater } from './formatting.js';
import { trackHistory } from './history.js';
import { fillPanel } from './inspector.js';
import {
  highlightOutlineSlide,
  isOutlineOpen,
  outlineFocusState,
  refreshOutline,
  restoreOutlineFocus,
  writingOutline,
} from './outline.js';
import {
  cancelRepaint,
  clearPendingThumbs,
  paintPreview,
  previewSize,
  refreshPendingThumbs,
} from './preview.js';
import { restoreSourcePanel, scheduleReferences, syncReferenceView } from './references.js';
import { setSelection } from './selection.js';
import { closePop } from './toolbar.js';
import {
  drawStrip,
  openParent,
  selectedNode,
  setTreeTarget,
  showSlide,
  syncTreeSelection,
} from './tree.js';

// Selection changes update the current history snapshot without adding an undo entry.
function changed(immediate = false, edit = true) {
  if (committingReference) return;
  updateClearSlide();
  scheduleReferences();
  updateFormatLater();
  trackHistory(immediate, edit);
}

function selectSlide(n, all = false, init = false, target = null, group = null) {
  if (n < 0 || n >= deck.slides.length) return;
  restoreSourcePanel();
  setSelection(group);
  setTreeTarget(target);
  deck.active = n;
  closePop();
  cancelRepaint();
  if (target) deck.selectedSub = target.key;
  else delete deck.selectedSub;
  buildPositions();
  if (all) {
    clearPendingThumbs();
    drawStrip();
  } else {
    syncTreeSelection();
    refreshPendingThumbs();
    openParent(n);
    showSlide(n);
  }
  syncReferenceView();
  fillPanel();
  previewSize();
  paintPreview();
  if (isOutlineOpen() && !writingOutline) {
    if (all) refreshOutline();
    else highlightOutlineSlide();
  }
  if (!init) changed(true, all);
}

function selectSlideGroup(index, group, edit = false) {
  selectSlide(index, edit, false, null, group);
}

function rememberFocus() {
  const a = document.activeElement;
  const selector = a.matches('.tableCell')
    ? '[data-row="' + a.dataset.row + '"][data-col="' + a.dataset.col + '"]'
    : a.matches('input[data-key],textarea[data-key]')
      ? '#fields [data-key="' + a.dataset.key + '"]'
      : a.id && a.matches('input,select')
        ? '#' + a.id
        : '';
  return {
    selector,
    tree: a.matches('.thumb,.subHead'),
    key: activeSlide().id,
    outline: isOutlineOpen() ? outlineFocusState() : null,
    scroll: $('fields').scrollTop,
    top: a.scrollTop,
    start: a.selectionStart,
    end: a.selectionEnd,
    text: a.value,
    expand: $('gridDialog')?.open,
    paste: $('gridPaste')?.getAttribute('aria-pressed') === 'true',
  };
}
function restoreFocus(f) {
  if (f.outline && isOutlineOpen() && !f.selector && !f.tree) {
    restoreOutlineFocus(f.outline);
    return;
  }
  if (f.tree) {
    selectedNode()?.focus({ preventScroll: true });
    return;
  }
  if (f.key !== activeSlide().id && !f.selector.startsWith('#footer')) return;
  if (f.expand) $('expandTable')?.click();
  if (f.paste) $('gridPaste')?.click();
  $('fields').scrollTop = f.scroll;
  if (!f.selector) return;
  const a = document.querySelector(f.selector);
  if (!a || !a.getClientRects().length) return;
  a.focus({ preventScroll: true });
  if (typeof f.start === 'number' && typeof a.selectionStart === 'number') {
    let start = Math.min(a.value.length, f.start),
      end = Math.min(a.value.length, f.end);
    if (f.text !== a.value && f.start === f.end) {
      const tail = f.text.slice(f.end);
      if (a.value.endsWith(tail)) start = end = a.value.length - tail.length;
    }
    a.setSelectionRange(start, end);
    a.scrollTop = f.top;
  }
  if (a.closest('#fields')) a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export { changed, rememberFocus, restoreFocus, selectSlide, selectSlideGroup };
