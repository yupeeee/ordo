import { deleteSlides } from '../deck/commands.js';
import { resolveHeadings } from '../deck/derive.js';
import { deck, replaceDeck } from '../deck/model.js';
import { $, toast } from './dom.js';
import { setPanelTab } from './formatting.js';
import { language, t } from './language.js';
import { isOutlineOpen } from './outline.js';
import { thumbAt } from './preview.js';
import { activeReference } from './references.js';
import { selectedSlides } from './selection.js';
import { changed, rememberFocus, restoreFocus, selectSlide } from './session.js';
import { isReady } from './status.js';
import { closePop, refreshGlobal } from './toolbar.js';
import { collapsedSections, drag, restoreSubsection, treeTarget } from './tree.js';
import { updateCloseWarning } from './unsaved.js';
import { updateFileTarget } from '../files/handles.js';
import { copyExamples, localizeExamples } from '../slides/examples.js';

// Snapshots copy the editable data while sharing immutable strings, including image URLs.
const editHistory = { past: [], future: [], last: null, field: null, time: 0, limit: 80 };
function copyDraft(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(copyDraft);
  const result = {};
  for (const k of Object.keys(value)) result[k] = copyDraft(value[k]);
  if (value.fields) copyExamples(value, result);
  return result;
}
// Each project and its undo entries share a save point. A new or loaded
// deck starts clean. Dropping the last entry releases its saved pictures.
const savePoints = new WeakMap();
function snapshot() {
  const draft = copyDraft(deck);
  if (!savePoints.has(deck)) savePoints.set(deck, { saved: copyDraft(deck), language });
  savePoints.set(draft, savePoints.get(deck));
  return draft;
}

// Compare authored content only. Image URLs are shared strings, so typing
// never requires serializing a full presentation or its embedded media.
function sameContent(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameContent(a[key], b[key]))
  );
}

function checkChanges() {
  const point = savePoints.get(deck);
  const { saved } = point;
  if (point.language !== language) {
    localizeExamples(saved.slides);
    resolveHeadings(saved.slides);
    point.language = language;
  }
  updateCloseWarning(
    !sameContent(deck.settings, saved.settings) || !sameContent(deck.slides, saved.slides),
  );
}

function markSaved(draft) {
  const point = savePoints.get(draft);
  point.saved = copyDraft(draft);
  point.language = language;
  endTyping();
  checkChanges();
}

function updateHistoryState() {
  $('undo').disabled = !editHistory.past.length;
  $('redo').disabled = !editHistory.future.length;
  checkChanges();
}
function initializeHistory() {
  editHistory.last = snapshot();
  updateHistoryState();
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
  h.last = snapshot();
  updateHistoryState();
}

function replayEdit(redo = false) {
  if (
    !isReady ||
    $('citeDialog').open ||
    $('quitDialog').open ||
    $('pdfPicker').open ||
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
  to.push(snapshot());
  replaceDeck(from.pop());
  localizeExamples(deck.slides);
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
      $('quitDialog').open ||
      $('pdfPicker').open ||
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
      toast(
        t(
          'References update when you add or remove citations.',
          '인용을 추가하거나 삭제하면 참고 문헌이 자동으로 업데이트됩니다.',
        ),
      );
      return;
    }
    if (isOutlineOpen() && !e.target.closest('.thumb')) return;
    if (treeTarget || e.target.closest('.subRow')) {
      e.preventDefault();
      if (!e.repeat)
        toast(t('Edit the outline to remove a subsection.', '목차 편집에서 하위 섹션을 삭제하세요.'));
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
      toast(t('This starter slide is protected.', '이 기본 슬라이드는 삭제할 수 없습니다.'));
      return;
    }
    const selected = selectedSlides();
    const slides = selected.includes(deck.slides[index]) ? selected : [deck.slides[index]];
    if (slides.length === 1 && index !== deck.active) selectSlide(index);
    const next = deleteSlides(slides);
    if (next === null) return;
    selectSlide(next, true);
    if (button) thumbAt(deck.active)?.focus({ preventScroll: true });
    toast(
      slides.length > 1
        ? t(`${slides.length} slides deleted`, `슬라이드 ${slides.length}장을 삭제했습니다.`)
        : t('Slide deleted', '슬라이드를 삭제했습니다.'),
      { undo: true },
    );
  });
}

export { copyDraft, editHistory, endTyping, initHistory, initializeHistory, markSaved, trackHistory };
