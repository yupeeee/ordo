import { deleteSlide } from '../deck/commands.js';
import { deck, replaceDeck } from '../deck/model.js';
import { $, toast } from './dom.js';
import { setPanelTab } from './formatting.js';
import { isOutlineOpen } from './outline.js';
import { thumbAt } from './preview.js';
import { activeReference } from './references.js';
import { changed, rememberFocus, restoreFocus, selectSlide } from './session.js';
import { isReady } from './status.js';
import { closePop, refreshGlobal } from './toolbar.js';
import { collapsedSections, drag, restoreSubsection, treeTarget } from './tree.js';
import { save } from '../files/drafts.js';
import { updateFileTarget } from '../files/handles.js';

// Snapshots copy the editable data while sharing immutable strings, including image URLs.
const editHistory = { past: [], future: [], last: null, field: null, time: 0, limit: 80 };
function copyDraft(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(copyDraft);
  const result = {};
  for (const k of Object.keys(value)) result[k] = copyDraft(value[k]);
  return result;
}
function historyButtons() {
  $('undo').disabled = !editHistory.past.length;
  $('redo').disabled = !editHistory.future.length;
}
function initializeHistory() {
  editHistory.last = copyDraft(deck);
  historyButtons();
}
function endTyping() {
  editHistory.field = null;
}
function trackHistory(immediate, edit) {
  const h = editHistory;
  if (!h.last) return;
  const active = document.activeElement;
  const field =
    !immediate && active.matches('textarea,input[type=text],input[type=number]') ? active : null;
  const now = performance.now();
  if (edit) {
    // A toast can only undo the action it describes.
    if (!$('toastUndo').hidden) $('snack').hidden = true;
    if (!field || field !== h.field || now - h.time > 750) {
      h.past.push(h.last);
      if (h.past.length > h.limit) h.past.shift();
    }
    h.future.length = 0;
    h.field = field;
    h.time = now;
  } else endTyping();
  h.last = copyDraft(deck);
  historyButtons();
}

function replayEdit(redo = false) {
  if (
    !isReady ||
    $('citeDialog').open ||
    $('fileStatus').open ||
    $('templates').open ||
    $('mathGuide').open ||
    drag?.active
  )
    return;
  const h = editHistory,
    from = redo ? h.future : h.past,
    to = redo ? h.past : h.future;
  if (!from.length) return;
  const wasMarks = activeReference < 0 && !$('emphasisList').hidden;
  const focus = rememberFocus(),
    folded = new Set(deck.slides.filter((s) => collapsedSections.has(s)).map((s) => s.sectionKey));
  if ($('gridDialog')?.open) $('gridDialog').close();
  $('snack').hidden = true;
  if (deck.openedId !== from.at(-1).openedId) save();
  to.push(copyDraft(deck));
  replaceDeck(from.pop());
  updateFileTarget();
  for (const s of deck.slides)
    if (s.sectionKey && folded.has(s.sectionKey)) collapsedSections.add(s);
  refreshGlobal();
  selectSlide(deck.active, true, true, restoreSubsection());
  changed(true, false);
  restoreFocus(focus);
  if (wasMarks) setPanelTab(true);
}

function initHistory() {
  $('toastUndo').onclick = $('undo').onclick = () => replayEdit();
  $('redo').onclick = () => replayEdit(true);
  for (const event of ['focusout', 'paste', 'cut', 'drop'])
    document.addEventListener(event, endTyping, true);
  document.addEventListener('beforeinput', (event) => {
    if (event.isComposing || !event.cancelable) return;
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault();
      replayEdit(event.inputType === 'historyRedo');
    } else if (
      ['insertFromPaste', 'insertReplacementText', 'deleteByCut'].includes(event.inputType)
    )
      endTyping();
  });
  document.addEventListener('keydown', (e) => {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.keyCode === 229 ||
      !isReady ||
      $('fileStatus').open ||
      $('templates').open ||
      $('mathGuide').open ||
      drag?.active
    )
      return;
    const key = /^[a-z]$/i.test(e.key)
      ? e.key.toLowerCase()
      : e.code === 'KeyZ'
        ? 'z'
        : e.code === 'KeyY'
          ? 'y'
          : '';
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === 'z' || (e.ctrlKey && key === 'y'))) {
      e.preventDefault();
      replayEdit(key === 'y' || e.shiftKey);
      return;
    }
    if (
      !['Backspace', 'Delete'].includes(e.key) ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey
    )
      return;
    if (
      e.target.isContentEditable ||
      e.target.closest(
        'input,textarea,select,dialog,[role=textbox],#outlineEditor,a.citationLink,#formatBar,#emphasisList,#referencePanel',
      )
    )
      return;
    if (
      (activeReference >= 0 && !e.target.closest('.thumb:not(.referenceThumb)')) ||
      e.target.closest('.referenceThumb')
    ) {
      e.preventDefault();
      toast('References update when you add or remove citations.');
      return;
    }
    if (isOutlineOpen() && !e.target.closest('.thumb')) return;
    if (treeTarget || e.target.closest('.subRow')) {
      e.preventDefault();
      if (!e.repeat) toast('Edit the outline to remove a subsection.');
      return;
    }
    e.preventDefault();
    if (e.repeat) return;
    if (!$('colors').hidden) {
      closePop();
      return;
    }
    const button = e.target.closest('.thumb');
    const index = button ? Number(button.dataset.index) : deck.active;
    if (deck.slides[index].required) {
      toast('This starter slide is protected.');
      return;
    }
    if (index !== deck.active) selectSlide(index);
    deleteSlide(index);
    selectSlide(Math.min(index, deck.slides.length - 1), true);
    if (button) thumbAt(deck.active)?.focus({ preventScroll: true });
    toast('Slide deleted');
  });
}

export { copyDraft, editHistory, endTyping, initHistory, initializeHistory, trackHistory };
