import { indexOutline, readOutline, targetHeading, writeHeadings } from '../deck/commands.js';
import { buildPositions, dirtyIndices, positions } from '../deck/derive.js';
import {
  copyHeadingSlice,
  headingFormatLocation,
  outlineText,
  parseHeadings,
} from '../deck/headings.js';
import { activeSlide, deck } from '../deck/model.js';
import { isExample } from '../slides/examples.js';
import { $, elem, icon, toast } from './dom.js';
import { endTyping } from './history.js';
import { fillPanel } from './inspector.js';
import { t } from './language.js';
import { paintPreview, previewSize, repaint, resizeSmall } from './preview.js';
import { activeReference } from './references.js';
import { changed, selectSlide } from './session.js';
import { isReady } from './status.js';
import { closePop } from './toolbar.js';
import { setTrayMobile, showSlide, smallScreen, treeTarget } from './tree.js';
import { adjustMarks } from '../text/ranges.js';

// The slide objects are the document. While the panel is open, keep a reference
// from each content slide to its heading so edits do not depend on matching text.
let writingOutline = false,
  outlineModel = null,
  outlineIndex = 0,
  allHeadings = false,
  selectedLine = null;

let outlineList;

const isOutlineOpen = () => !$('outlineEditor').hidden;
const lineAt = (n) => outlineList.querySelector('.outlineInput[data-row-index="' + n + '"]');

function headingFormatSources(input) {
  if (input?.classList.contains('outlineInput')) {
    const row = outlineModel?.rows[Number(input.dataset.rowIndex)];
    if (!row) return [];
    const owner = row.group.section,
      key = row.isSub ? 'subs' : 'title';
    const label = row.isSub ? t('Subsection ', '하위 섹션 ') + row.label : t('Section title', '섹션 제목');
    return [{ owner, key, text: owner.fields[key], offset: row.offset || 0, label }];
  }
  if (input?.dataset.key === 'subTitle' && treeTarget) {
    const loc = headingFormatLocation(treeTarget.section, treeTarget.key);
    if (loc) {
      // The single-line control initially shows a trimmed title. While
      // editing, count newly typed leading spaces as part of its value.
      loc.offset -= input.value.length - input.value.trimStart().length;
      loc.offset = Math.max(0, loc.offset);
      loc.label = t('Subsection ', '하위 섹션 ') + (targetHeading(treeTarget)?.num || '');
      return [loc];
    }
  }
  return [];
}

function syncOutlineMarks() {
  if (!outlineModel) return;
  for (const row of outlineModel.rows) {
    const owner = row.group.section,
      key = row.isSub ? 'subs' : 'title',
      offset = row.offset || 0;
    copyHeadingSlice(row, owner, key, offset, offset + row.text.length);
  }
}
function editOutlineText(row, text) {
  if (row.text !== text && (row.marks?.text || row.refs?.text))
    adjustMarks(row, 'text', row.text, text);
  row.text = text;
}

function outlineTarget() {
  if (!isOutlineOpen() || !outlineModel) return null;
  const row = outlineModel.rows[outlineIndex];
  return row ? { section: row.group.section, key: row.link } : null;
}
function takeOutlineFocus(i, start, end) {
  const field = lineAt(i);
  if (!field) return;
  field.focus({ preventScroll: true });
  start ??= field.value.length;
  field.setSelectionRange(Math.max(0, start), Math.max(0, end ?? start));
  field.closest('.outlineRow').scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function outlineFocusState() {
  const field = lineAt(outlineIndex);
  return {
    index: outlineIndex,
    start: field?.selectionStart,
    end: field?.selectionEnd,
    scroll: outlineList.scrollTop,
  };
}
function restoreOutlineFocus(f) {
  outlineList.scrollTop = f.scroll;
  takeOutlineFocus(Math.min(f.index, outlineModel.rows.length - 1), f.start, f.end);
}
function sizeHeading(field) {
  if (!field.offsetWidth) return;
  field.style.height = '0px';
  field.style.height = field.scrollHeight + 1 + 'px';
}
function updateOutlineTools() {
  const row = outlineModel?.rows[outlineIndex];
  $('promote').disabled = !row?.isSub;
  $('demote').disabled = !row || row.isSub || outlineIndex === 0 || !!row.slide?.required;
}
function markOutline(i) {
  outlineIndex = i;
  for (const el of outlineList.children)
    el.classList.toggle('current', Number(el.dataset.index) === i);
  updateOutlineTools();
}
function highlightOutlineSlide() {
  if (!outlineModel) return;
  const active = activeSlide();
  const i = outlineModel.rows.findIndex((row) => !row.isSub && row.slide === active);
  if (i >= 0) markOutline(i);
}
function focusHeading(i) {
  if (!isOutlineOpen()) return;
  resetWholeSelection();
  markOutline(i);
  const row = outlineModel.rows[i];
  const dest = row.isSub ? deck.slides.indexOf(row.group.section) : 1;
  if (dest >= 0 && (dest !== deck.active || treeTarget)) {
    writingOutline = true;
    try {
      selectSlide(dest, false, true);
      changed(true, false);
    } finally {
      writingOutline = false;
    }
  }
}

function commitOutline(i, structural, start, end, reorder = false) {
  const { rows } = outlineModel;
  const row = rows[i];
  if (!row) return;
  resetWholeSelection();
  writingOutline = true;
  try {
    writeHeadings(outlineModel, reorder);
    const dest = row.isSub ? deck.slides.indexOf(row.group.section) : 1;
    if (structural) {
      selectSlide(dest, true, true);
      drawHeadings(i);
      takeOutlineFocus(i, start, end);
    } else {
      dirtyIndices.add(deck.slides.indexOf(row.group.section));
      if (deck.active !== dest) selectSlide(dest, false, true);
      buildPositions();
      repaint();
    }
    changed(structural);
  } finally {
    writingOutline = false;
  }
}
function newLine(i, forceTop = false, split = false) {
  const rows = outlineModel.rows,
    row = rows[i],
    field = lineAt(i);
  if (!row) return;
  if (!forceTop && row.isSub && !row.text.trim()) return changeLevel(i, false);
  const isSub = !forceTop && row.isSub;
  let at = i + 1;
  if (!isSub) while (at < rows.length && rows[at].isSub) at++;
  const added = outlineText(isSub);
  if (
    split &&
    field &&
    field.selectionStart > 0 &&
    field.selectionStart < row.text.length &&
    field.selectionEnd < row.text.length
  ) {
    added.text = row.text.slice(field.selectionEnd);
    copyHeadingSlice(added, row, 'text', field.selectionEnd, row.text.length);
    copyHeadingSlice(row, row, 'text', 0, field.selectionStart);
    row.text = row.text.slice(0, field.selectionStart);
  }
  rows.splice(at, 0, added);
  commitOutline(at, true, 0);
}
function changeLevel(i, sub) {
  const row = outlineModel.rows[i];
  if (!row || row.isSub === sub) return;
  if (sub && (i === 0 || row.slide?.required)) {
    toast(
      i === 0
        ? t('The outline starts with a section.', '목차는 섹션으로 시작해야 합니다.')
        : t('Keep the starter section at the top level.', '기본 섹션은 하위 섹션으로 바꿀 수 없습니다.'),
    );
    return;
  }
  const field = lineAt(i);
  row.isSub = sub;
  commitOutline(i, true, field?.selectionStart, field?.selectionEnd, true);
}
function removeHeading(i) {
  const rows = outlineModel.rows,
    old = rows[i];
  if (!old || (!old.isSub && old.slide?.required)) {
    toast(t('The starter section stays in the outline.', '목차에서 기본 섹션은 삭제할 수 없습니다.'));
    return;
  }
  rows.splice(i, 1);
  // If the first heading was removed after a reorder, retain the former
  // subsections beneath the first remaining section.
  if (rows[0]?.isSub) {
    const first = rows.findIndex((r) => !r.isSub);
    rows.unshift(rows.splice(first, 1)[0]);
  }
  commitOutline(Math.max(0, i - 1), true, undefined, undefined, true);
}
function moveHeading(i, dir) {
  const rows = outlineModel.rows,
    r = rows[i];
  let len = r.isSub ? 1 : 1 + r.group.sub.length,
    at = i;
  if (r.isSub) {
    if (!rows[i + dir]?.isSub) return;
    at = i + dir;
  } else if (dir < 0) {
    if (!i) return;
    at = i - 1;
    while (at > 0 && rows[at].isSub) at--;
  } else {
    if (i + len >= rows.length) return;
    at = i + 1 + rows[i + len].group.sub.length;
  }
  const field = lineAt(i);
  const chunk = rows.splice(i, len);
  rows.splice(at, 0, ...chunk);
  commitOutline(at, true, field?.selectionStart, field?.selectionEnd, r.isSub);
}

function resetWholeSelection() {
  selectedLine = null;
  allHeadings = false;
  outlineList.classList.remove('wholeOutline');
}
function replaceHeadings(i, incoming, whole = false) {
  if (!incoming.length) return;
  const rows = outlineModel.rows,
    removed = whole ? rows.slice() : [rows[i]],
    left = new Set(removed);
  const at = whole ? 0 : i;
  if (at === 0 || (!whole && removed[0].slide?.required)) incoming[0].isSub = false;
  // When replacing a complete list, match named sections first to preserve
  // their slide groups even when a pasted outline changes the order.
  function matchTitle(next, group) {
    if (!next.text) return null;
    const r = removed.find(
      (old) =>
        left.has(old) &&
        (!group || old.group === group) &&
        old.isSub === next.isSub &&
        old.text.trim() === next.text,
    );
    if (r) left.delete(r);
    return r || null;
  }
  const matches = incoming.map((next) => (next.isSub ? null : matchTitle(next)));
  const protectedRow = removed.find((r) => r.slide?.required);
  if (protectedRow && left.has(protectedRow)) {
    let idx = incoming.findIndex((r, j) => !r.isSub && !matches[j]);
    if (idx < 0) {
      idx = 0;
      if (matches[0]) left.add(matches[0]);
    }
    matches[idx] = protectedRow;
    left.delete(protectedRow);
  }
  // Reserve repeated subsection names for their original sections before
  // looking for headings that moved to a different section.
  let group;
  for (const [j, next] of incoming.entries()) {
    if (!next.isSub) group = matches[j]?.group;
    else if (group) matches[j] = matchTitle(next, group);
  }
  for (const [j, next] of incoming.entries()) {
    if (next.isSub && !matches[j]) matches[j] = matchTitle(next);
  }
  const fresh = incoming.map((item, j) => {
    const row =
      matches[j] ||
      removed.find((old) => left.has(old) && old.isSub === item.isSub) ||
      (!whole && j === 0 ? removed[0] : null);
    if (!row) return item;
    left.delete(row);
    editOutlineText(row, item.text);
    row.isSub = item.isSub;
    return row;
  });
  rows.splice(at, removed.length, ...fresh);
  commitOutline(at + fresh.length - 1, true, undefined, undefined, true);
}
function isStarterOutline() {
  const { rows, members } = outlineModel;
  return (
    !members.length &&
    rows[0].slide?.required &&
    isExample(rows[0].slide, 'title') &&
    isExample(rows[0].slide, 'subs') &&
    rows.slice(1).every((row) => row.isSub)
  );
}

function pasteHeadings(e, i) {
  const text = e.clipboardData?.getData('text/plain');
  if (!text) return;
  const field = e.currentTarget,
    rows = outlineModel.rows;
  if (!allHeadings && !/[\r\n]/.test(text) && !/^\s*\d+(?:\.\d+[.)]?|[.)])\s+/.test(text)) return;
  e.preventDefault();
  const parsed = parseHeadings(text, rows[i].isSub && !allHeadings);
  if (!parsed.length) return;
  // Pasting an outline over the preselected example title replaces the
  // demonstration rows too. A single title edit keeps them available.
  const whole =
    allHeadings ||
    (i === 0 &&
      parsed.length > 1 &&
      field.selectionStart === 0 &&
      field.selectionEnd === field.value.length &&
      isStarterOutline());
  if (!whole) {
    const a = field.selectionStart,
      b = field.selectionEnd;
    parsed[0].text = field.value.slice(0, a) + parsed[0].text;
    parsed[parsed.length - 1].text += field.value.slice(b);
  }
  replaceHeadings(i, parsed, whole);
}
function headingKey(e, i) {
  if (e.isComposing || e.keyCode === 229 || e.key === 'Control' || e.key === 'Meta') return;
  const field = e.currentTarget,
    rows = outlineModel.rows,
    row = rows[i];
  const a = field.selectionStart,
    b = field.selectionEnd;
  const cmd = e.ctrlKey || e.metaKey;
  if (cmd && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    if (allHeadings || (selectedLine === field && a === 0 && b === field.value.length)) {
      allHeadings = true;
      outlineList.classList.add('wholeOutline');
    } else {
      field.select();
      selectedLine = field;
    }
    return;
  }
  selectedLine = null;
  if (allHeadings) {
    if (['Backspace', 'Delete'].includes(e.key)) {
      e.preventDefault();
      replaceHeadings(i, [outlineText(false)], true);
      return;
    }
    if (!cmd && e.key !== 'Shift' && e.key.length !== 1) resetWholeSelection();
  }
  if (e.altKey && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    moveHeading(i, e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (cmd || e.altKey) return;
  const key = e.key;
  if (key === 'Enter') {
    e.preventDefault();
    if (!e.repeat) newLine(i, false, true);
  } else if (key === 'Tab') {
    e.preventDefault();
    if (e.shiftKey && !row.isSub) {
      $('outlineDone').focus();
      return;
    }
    if (!e.shiftKey && row.isSub) {
      takeOutlineFocus(i + 1, 0);
      return;
    }
    changeLevel(i, !e.shiftKey);
  } else if ((key === 'Backspace' || key === 'Delete') && !field.value) {
    e.preventDefault();
    if (!e.repeat) removeHeading(i);
  } else if (key === 'Backspace' && a === 0 && b === 0 && row.isSub) {
    e.preventDefault();
    changeLevel(i, false);
  } else if ((key === 'ArrowUp' || key === 'ArrowDown') && !e.shiftKey) {
    const dir = key === 'ArrowUp' ? -1 : 1;
    const multiline =
      field.scrollHeight > parseFloat(getComputedStyle(field).lineHeight) * 1.7 + 12;
    if (rows[i + dir] && (!multiline || (dir < 0 ? a === 0 : b === field.value.length))) {
      e.preventDefault();
      takeOutlineFocus(i + dir, Math.min(a, rows[i + dir].text.length));
    }
  } else if (
    !e.shiftKey &&
    a === b &&
    ((key === 'ArrowLeft' && !a && i > 0) ||
      (key === 'ArrowRight' && a === field.value.length && i + 1 < rows.length))
  ) {
    e.preventDefault();
    if (key === 'ArrowLeft') takeOutlineFocus(i - 1);
    else takeOutlineFocus(i + 1, 0);
  }
}
function drawHeadings(index) {
  const fixedScroll = outlineList.scrollTop,
    fragment = document.createDocumentFragment();
  indexOutline(outlineModel);
  outlineModel.rows.forEach((row, i) => {
    const item = elem('div', 'outlineRow' + (row.isSub ? ' childHeading' : ''));
    item.dataset.index = i;
    item.setAttribute('role', 'listitem');
    const input = elem('textarea', 'outlineInput'),
      num = elem('label', 'outlineNumberLabel', row.label);
    input.setAttribute(
      'aria-label',
      (row.isSub ? t('Subsection ', '하위 섹션 ') : t('Section ', '섹션 ')) + row.label.replace(/\.$/, ''),
    );
    input.placeholder = row.isSub ? t('Subsection title', '하위 섹션 제목') : t('Section title', '섹션 제목');
    input.id = 'outlineLine' + i;
    input.dataset.rowIndex = i;
    input.rows = 1;
    input.autocomplete = 'off';
    input.value = row.text;
    input.wrap = 'soft';
    input.setAttribute('enterkeyhint', 'enter');
    num.htmlFor = input.id;
    num.setAttribute('aria-hidden', 'true');
    input.onfocus = () => focusHeading(i);
    input.onkeydown = (e) => headingKey(e, i);
    input.onpointerdown = resetWholeSelection;
    input.onbeforeinput = (e) => {
      if (e.isComposing) return;
      if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
        e.preventDefault();
        newLine(i, false, true);
      } else if (allHeadings && e.inputType === 'insertText' && e.data) {
        e.preventDefault();
        replaceHeadings(i, [outlineText(false, e.data)], true);
      } else if (e.inputType === 'deleteContentBackward' && !input.value && e.cancelable) {
        e.preventDefault();
        removeHeading(i);
      }
    };
    input.oninput = () => {
      if (!input.isConnected) return;
      editOutlineText(row, input.value);
      sizeHeading(input);
      commitOutline(i, false);
    };
    input.onpaste = (e) => pasteHeadings(e, i);
    input.oncopy = (e) => {
      if (!allHeadings) return;
      e.preventDefault();
      e.clipboardData.setData(
        'text/plain',
        outlineModel.rows.map((r) => r.label + ' ' + r.text).join('\n'),
      );
    };
    item.append(num, input);
    if (!row.slide?.required) {
      const remove = elem('button', 'removeHeading');
      remove.title = t('Remove heading and keep content slides', '제목만 삭제하고 내용 슬라이드는 유지');
      remove.setAttribute('aria-label', t('Remove heading ' + row.label, row.label + ' 제목 삭제'));
      remove.append(icon('x'));
      remove.onclick = () => removeHeading(i);
      item.append(remove);
    }
    fragment.append(item);
  });
  outlineList.replaceChildren(fragment);
  outlineList.scrollTop = fixedScroll;
  for (const input of outlineList.querySelectorAll('textarea')) sizeHeading(input);
  markOutline(Math.min(index, outlineModel.rows.length - 1));
}
function updateOutlineToggle() {
  const toggle = $('outlineToggle');
  toggle.title = isOutlineOpen() ? t('Close outline', '목차 닫기') : t('Edit outline', '목차 편집');
  toggle.setAttribute('aria-label', toggle.title);
  toggle.setAttribute('aria-expanded', String(isOutlineOpen()));
}
function refreshOutline() {
  if (!isOutlineOpen()) return;
  updateOutlineToggle();
  outlineModel = readOutline();
  resetWholeSelection();
  drawHeadings(outlineIndex);
  syncOutlineMarks();
}
function openOutline() {
  if (!isReady || isOutlineOpen()) return;
  if (activeReference >= 0) selectSlide(deck.active);
  closePop();
  endTyping();
  $('app').classList.remove('railClosed');
  if (smallScreen.matches) setTrayMobile(true);
  $('app').classList.add('outlineOpen');
  $('outlineEditor').hidden = false;
  $('navToggle').setAttribute('aria-expanded', 'true');
  const active = activeSlide(),
    source = positions.get(active)?.section;
  outlineIndex = 0;
  refreshOutline();
  const member = outlineModel.members.find((m) => m.slide === active);
  const wanted =
    (treeTarget &&
      outlineModel.rows.find(
        (r) => r.group.section === treeTarget.section && r.link === treeTarget.key,
      )) ||
    member?.target ||
    // Title and Outline have no source. A missing slide is also normal for
    // subsection rows, so do not match one by comparing two missing values.
    (source && outlineModel.rows.find((r) => r.slide === deck.slides[source.index]));
  const i = Math.max(0, outlineModel.rows.indexOf(wanted));
  const starter =
    isStarterOutline() ||
    (outlineModel.rows.length === 1 &&
      isExample(outlineModel.rows[0].slide, 'title') &&
      !outlineModel.members.length);
  if (starter) {
    // The automatic selection is a typing shortcut. Keep the example rows
    // visible until the user interacts with the selection.
    const field = lineAt(i);
    field.dataset.autoSelected = 'true';
    const release = () => delete field.dataset.autoSelected;
    for (const event of ['pointerdown', 'keydown', 'input', 'blur'])
      field.addEventListener(event, release, { once: true });
  }
  takeOutlineFocus(i, starter ? 0 : undefined, outlineModel.rows[i].text.length);
  previewSize();
  resizeSmall();
}
function finishEmptyHeadings() {
  if (!isOutlineOpen()) return;
  // Enter starts a draft. Only discard unused new headings, never a section
  // from an existing deck, a named section or one that owns content.
  const { rows, members } = outlineModel;
  const used = new Set(members.map((m) => m.target.group.row));
  const keep = rows.filter(
    (r) =>
      r.text.trim() ||
      (!r.isSub &&
        (!r.slide?.pendingHeading ||
          r.slide.required ||
          used.has(r) ||
          r.group.sub.some((c) => c.text.trim()))),
  );
  if (keep.length === rows.length) return;
  const current = activeSlide(),
    focus = rows[outlineIndex],
    refocus = outlineList.contains(document.activeElement);
  outlineModel.rows = keep;
  const i = keep.includes(focus)
    ? keep.indexOf(focus)
    : Math.max(0, keep.filter((r) => rows.indexOf(r) < outlineIndex).length - 1);
  writingOutline = true;
  try {
    writeHeadings(outlineModel);
    selectSlide(deck.slides.includes(current) ? deck.slides.indexOf(current) : 1, true, true);
    drawHeadings(i);
    if (refocus) takeOutlineFocus(i);
    changed(true);
  } finally {
    writingOutline = false;
  }
}
function closeOutline(retain = true) {
  if (!isOutlineOpen()) return;
  finishEmptyHeadings();
  const selected = retain && outlineTarget();
  resetWholeSelection();
  endTyping();
  $('app').classList.remove('outlineOpen');
  $('outlineEditor').hidden = true;
  updateOutlineToggle();
  outlineList.replaceChildren();
  outlineModel = null;
  if (selected && selected.key !== 'parent' && selected.section === activeSlide())
    selectSlide(deck.active, false, false, selected);
  else {
    buildPositions();
    fillPanel();
    previewSize();
    paintPreview();
    showSlide(deck.active);
  }
  resizeSmall();
}

function initOutline() {
  outlineList = $('outlineRows');

  $('outlineToggle').onclick = () => {
    if (isOutlineOpen()) closeOutline();
    else openOutline();
  };
  $('outlineDone').onclick = () => {
    closeOutline();
    if (smallScreen.matches) setTrayMobile(false);
    else $('outlineToggle').focus({ preventScroll: true });
  };
  $('promote').onclick = () => changeLevel(outlineIndex, false);
  $('demote').onclick = () => changeLevel(outlineIndex, true);
  $('newHeading').onclick = () => newLine(outlineIndex, true);
  function resizeHeadings() {
    if (isOutlineOpen()) for (const f of outlineList.querySelectorAll('textarea')) sizeHeading(f);
  }
  new ResizeObserver(resizeHeadings).observe(outlineList);
  document.fonts.addEventListener('loadingdone', resizeHeadings);
}

export {
  closeOutline,
  finishEmptyHeadings,
  headingFormatSources,
  highlightOutlineSlide,
  initOutline,
  isOutlineOpen,
  openOutline,
  outlineFocusState,
  outlineModel,
  outlineTarget,
  refreshOutline,
  restoreOutlineFocus,
  syncOutlineMarks,
  takeOutlineFocus,
  writingOutline,
};
