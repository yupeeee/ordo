import { buildPositions, dirtyIndices } from '../deck/derive.js';
import { activeSlide, deck } from '../deck/model.js';
import { $ } from './dom.js';
import { updateEquationUI } from './inspector.js';
import { activeReference, outputIndex, selectOutput, syncReferenceView } from './references.js';
import { syncSubTree, updateTreeLabel } from './tree.js';
import { render } from '../render/page.js';
import { renderReferences } from '../render/references.js';
import { resetTitleLayout } from '../slides/title/layout.js';

let frameRequest = 0,
  updateEveryThumb = false;
function cancelRepaint() {
  cancelAnimationFrame(frameRequest);
  frameRequest = 0;
}
function clearPendingThumbs() {
  dirtyIndices.clear();
  updateEveryThumb = false;
}

function previewSize() {
  const b = $('usable').getBoundingClientRect(),
    p = $('preview');
  const ratio = deck.settings.ratio === '4:3' ? 4 / 3 : 16 / 9;
  const w = Math.max(1, Math.min(b.width, b.height * ratio));
  p.style.width = w + 'px';
  p.style.height = w / ratio + 'px';
  if (p.firstChild) p.firstChild.style.transform = 'scale(' + w / 960 + ')';
}
function resizeSmall() {
  for (const b of $('strip').querySelectorAll('button[data-pending]'))
    if (b.offsetWidth) drawThumb(Number(b.dataset.index));
  for (let el of document.querySelectorAll('.frame>.paper'))
    el.style.transform = 'scale(' + el.parentElement.getBoundingClientRect().width / 960 + ')';
}

function initPreview() {
  // CSS loads only the faces used by visible content. Refit text measured
  // with fallback fonts without replacing inputs or disturbing the selection.
  document.fonts.addEventListener('loadingdone', () => {
    resetTitleLayout();
    repaint(true);
  });
  $('previousSlide').onclick = () => selectOutput(outputIndex() - 1);
  $('nextSlide').onclick = () => selectOutput(outputIndex() + 1);
  const rObserver = new ResizeObserver(() => {
    previewSize();
    resizeSmall();
  });
  for (const id of ['usable', 'strip', 'gallery']) rObserver.observe($(id));
}

function paintPreview() {
  if (activeReference >= 0) {
    renderReferences($('preview'), activeReference, 'live', showPageFeedback);
    return;
  }
  updateEquationUI();
  render($('preview'), activeSlide(), deck.active, deck.settings, 'live', showPageFeedback);
}
function thumbAt(i) {
  return $('strip').querySelector('button[data-index="' + i + '"]');
}
function drawThumb(i) {
  const button = thumbAt(i);
  if (!button) return;
  const frame = button.querySelector('.frame');
  updateTreeLabel(button, deck.slides[i], i);
  if (!frame.offsetWidth) {
    button.dataset.pending = 'true';
    return;
  }
  delete button.dataset.pending;
  render(frame, deck.slides[i], i, deck.settings, 'small');
}

function refreshPendingThumbs() {
  syncSubTree();
  const pending = updateEveryThumb ? deck.slides.keys() : dirtyIndices;
  for (const index of pending) drawThumb(index);
  clearPendingThumbs();
}
function repaint(all = false) {
  if (all) updateEveryThumb = true;
  dirtyIndices.add(deck.active);
  if (frameRequest) return;
  frameRequest = requestAnimationFrame(() => {
    frameRequest = 0;
    buildPositions();
    syncReferenceView(updateEveryThumb);
    paintPreview();
    refreshPendingThumbs();
  });
}

// The inspector receives diagnostics only from the active preview. Gallery,
// presentation, thumbnail and PDF renders leave editor controls alone.
function showPageFeedback(feedback) {
  if ('formula' in feedback) {
    const input = $('fields').querySelector('[data-key="formula"]');
    input?.setAttribute('aria-invalid', String(!!feedback.formula));
    if ($('latexStatus')) $('latexStatus').textContent = feedback.formula;
  }
  $('notice').textContent = feedback.note;
}

export {
  cancelRepaint,
  clearPendingThumbs,
  drawThumb,
  initPreview,
  paintPreview,
  previewSize,
  refreshPendingThumbs,
  repaint,
  resizeSmall,
  thumbAt,
};
