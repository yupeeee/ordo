import { outlineEntries, positions } from '../deck/derive.js';
import { headingFormatLocation } from '../deck/headings.js';
import { activeSlide, deck, isContent, isDivider, isOutline } from '../deck/model.js';
import { citationSelection, citeButton, citeDialog } from './citation-dialog.js';
import { $, elem, icon, isPresenting } from './dom.js';
import { t } from './language.js';
import { headingFormatSources, isOutlineOpen, syncOutlineMarks } from './outline.js';
import { repaint } from './preview.js';
import { activeReference } from './references.js';
import { changed, selectSlide } from './session.js';
import { isReady } from './status.js';
import { treeTarget } from './tree.js';
import { gridCellKey, tableData } from '../slides/table/model.js';
import { gridFormatSources } from '../slides/table/selection.js';
import { mathPieces } from '../text/math.js';
import { applyEmphasis, formatStyles, sourceMasks, storeMasks } from '../text/ranges.js';

// The same toolbar and range controls drive every slide field.

let formatBar;

let formatting = null,
  formatFrame = 0,
  formatOwner = null,
  formatBranch = '',
  formatTick = 0,
  selectionHeld = false;
const koreanStyleNames = {
  accent: '강조색',
  bold: '굵게',
  italic: '기울임꼴',
  underline: '밑줄',
  serif: '세리프체',
};
const styleName = (style) => t(style.name, koreanStyleNames[style.id]);
const styleNames = (mask) =>
  formatStyles.filter((style) => mask & style.bit).map(styleName).join(', ');
function formatSources(input) {
  if (
    !input?.matches?.('input[type=text], textarea') ||
    input.readOnly ||
    input.disabled ||
    input.closest('.noFormat,#emphasisList')
  )
    return [];
  if (input.id === 'footer')
    return [
      {
        owner: deck.settings,
        key: 'footer',
        text: deck.settings.footer,
        offset: 0,
        label: t('Footer', '바닥글'),
      },
    ];
  const owner = activeSlide(),
    key = input.dataset.key;
  if (input.matches('.outlineInput') || key === 'subTitle') return headingFormatSources(input);
  if (input.matches('.tableCell') || key === 'rows') return gridFormatSources(input, owner);
  if (!key || !input.closest('#fields') || typeof owner.fields[key] !== 'string') return [];
  return [
    {
      owner,
      key,
      text: owner.fields[key],
      offset: 0,
      label: input.getAttribute('aria-label') || key,
    },
  ];
}
function currentRanges(input) {
  if (
    !input ||
    !input.isConnected ||
    input.selectionStart == null ||
    input.selectionEnd <= input.selectionStart
  )
    return [];
  const selected = [];
  for (const src of formatSources(input)) {
    const at = (pos) => (src.mapIndex ? src.mapIndex(pos) : pos + src.offset);
    let a = Math.max(0, at(input.selectionStart)),
      b = Math.min(src.text.length, at(input.selectionEnd));
    while (a < b && /\s/.test(src.text[a])) a++;
    while (b > a && /\s/.test(src.text[b - 1])) b--;
    if (a >= b) continue;
    if (src.key === 'title' && src.owner.id === 'title' && src.text.includes('$')) {
      let pos = 0;
      for (const p of mathPieces(src.text)) {
        const end = pos + p.raw.length;
        if (p.mode && pos < b && end > a) {
          a = Math.min(pos, a);
          b = Math.max(b, end);
        }
        pos = end;
      }
    }
    selected.push({ ...src, start: a, end: b });
  }
  return selected;
}
function rangeState(ranges) {
  let all = 31,
    any = 0;
  for (const r of ranges) {
    const m = sourceMasks(r.text, r.owner.marks?.[r.key]);
    for (let k = r.start; k < r.end; k++) {
      all &= m[k];
      any |= m[k];
    }
  }
  return { all: ranges.length ? all : 0, any };
}
function changeFormat(ranges, bit) {
  if (!ranges.length) return;
  const remove = !!(rangeState(ranges).all & bit);
  for (const r of ranges) {
    const mask = sourceMasks(r.text, r.owner.marks?.[r.key]);
    for (let i = r.start; i < r.end; i++) {
      mask[i] = !bit ? 0 : remove ? mask[i] & ~bit : mask[i] | bit;
    }
    storeMasks(r.owner, r.key, mask);
  }
  if (isOutlineOpen()) syncOutlineMarks();
  const shared = ranges.some((r) => r.owner === deck.settings || isDivider(r.owner));
  changed(true);
  repaint(shared);
  updateFormattingPanel();
}
function toolState(host, ranges) {
  const { all, any } = rangeState(ranges);
  for (const button of host.querySelectorAll('button[data-style]')) {
    const bit = Number(button.dataset.bit);
    if (bit)
      button.setAttribute('aria-pressed', all & bit ? 'true' : any & bit ? 'mixed' : 'false');
    else button.disabled = !any;
  }
}
function labelFormatControl(btn, compact = false) {
  const id = btn.dataset.style;
  const style = formatStyles.find((item) => item.id === id);
  const name = style
    ? styleName(style)
    : compact
      ? t('Remove emphasis', '강조 해제')
      : t('Clear formatting', '서식 지우기');
  btn.setAttribute('aria-label', name);
  btn.title =
    {
      accent: t('Accent color and bold', '강조색과 굵게 적용'),
      serif: t('Bodoni Moda · Noto Serif for Korean', 'Bodoni Moda · 한글은 Noto Serif'),
    }[id] || name;
}
function refreshFormattingLanguage() {
  formatBar.setAttribute('aria-label', t('Format selection', '선택한 텍스트 서식'));
  for (const btn of formatBar.querySelectorAll('button[data-style]')) labelFormatControl(btn);
}
function makeFormatControls(host, apply, compact = false) {
  const tools = [...formatStyles, { id: 'clear', bit: 0, glyph: '' }];
  for (const tool of tools) {
    const btn = elem('button', 'markControl');
    btn.type = 'button';
    btn.dataset.style = tool.id;
    btn.dataset.bit = tool.bit;
    if (compact) labelFormatControl(btn, true);
    if (tool.glyph) btn.append(elem('span', 'styleGlyph', tool.glyph));
    else if (compact) btn.append(icon('x'));
    else btn.append(icon('eraser'));
    btn.onmousedown = (e) => e.preventDefault();
    if (!compact)
      btn.onpointerdown = (e) => {
        if (e.isPrimary) e.preventDefault();
      };
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      apply(tool.bit);
    };
    host.append(btn);
  }
}
function hideFormatBar() {
  cancelAnimationFrame(formatFrame);
  formatFrame = 0;
  formatBar.hidden = true;
  formatting = null;
  if (formatBar.parentElement !== document.body) document.body.append(formatBar);
}
function runFormat(bit) {
  if (!formatting) return;
  const input = formatting.input;
  const list = currentRanges(input);
  if (!list.length) return hideFormatBar();
  changeFormat(list, bit);
  toolState(formatBar, list);
  if (document.activeElement !== input) input.focus({ preventScroll: true });
}

// Measure a copy of the input's text with the same wrap width and scroll offsets.
function selectionBox(input) {
  const rect = input.getBoundingClientRect(),
    style = getComputedStyle(input);
  const mirror = elem('div'),
    text = input.value;
  Object.assign(mirror.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: input.clientWidth + 'px',
    height: 'auto',
    pointerEvents: 'none',
    visibility: 'hidden',
    margin: '0',
    border: 'none',
    boxSizing: 'border-box',
  });
  for (const name of [
    'fontFamily',
    'fontWeight',
    'fontSize',
    'fontStyle',
    'lineHeight',
    'padding',
    'letterSpacing',
    'wordSpacing',
    'textTransform',
    'textAlign',
    'textIndent',
    'wordBreak',
    'overflowWrap',
    'whiteSpace',
    'direction',
    'tabSize',
  ])
    mirror.style[name] = style[name];
  if (input.tagName === 'INPUT' || input.wrap === 'off') mirror.style.whiteSpace = 'pre';
  const span = elem('span', '', text.slice(input.selectionStart, input.selectionEnd));
  mirror.append(
    document.createTextNode(text.slice(0, input.selectionStart)),
    span,
    document.createTextNode(text.slice(input.selectionEnd)),
  );
  document.body.append(mirror);
  const bounds = Array.from(span.getClientRects()).map((r) => ({
    x: rect.left + input.clientLeft + r.left - input.scrollLeft,
    y: rect.top + input.clientTop + r.top - input.scrollTop,
    w: r.width,
    h: r.height,
  }));
  mirror.remove();
  const lines = bounds.filter((r) => r.y + r.h > rect.top && r.y < rect.bottom);
  if (!lines.length || input.tagName === 'INPUT')
    return { x: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom };
  const first = lines[0],
    last = lines.at(-1);
  return {
    x: Math.max(rect.left, Math.min(rect.right, first.x + first.w / 2)),
    top: Math.max(rect.top, first.y),
    bottom: Math.min(rect.bottom, last.y + last.h),
  };
}
function showFormatBar(input) {
  if (!isReady || isPresenting() || selectionHeld || !input?.getClientRects?.().length)
    return hideFormatBar();
  if (citeDialog.open) return hideFormatBar();
  const ranges = currentRanges(input),
    location = citationSelection(input);
  const only = !ranges.length;
  if (only && (!location || input.value.length)) return hideFormatBar();
  formatBar.classList.toggle('citeOnly', only);
  citeButton.disabled = !location;
  const parent = input.closest('dialog[open]') || document.body;
  if (formatBar.parentElement !== parent) parent.append(formatBar);
  const rect = input.getBoundingClientRect(),
    clip = input.closest('#fields,.gridScroll,#outlineRows')?.getBoundingClientRect();
  if (
    (clip && (rect.bottom < clip.top || rect.top > clip.bottom)) ||
    rect.bottom < 0 ||
    rect.top > innerHeight
  )
    return hideFormatBar();
  formatting = { input };
  formatBar.hidden = false;
  toolState(formatBar, ranges);
  const sel = selectionBox(input),
    width = formatBar.offsetWidth,
    h = formatBar.offsetHeight;
  const view = window.visualViewport,
    top = view?.offsetTop || 0,
    left = view?.offsetLeft || 0;
  const right = left + (view?.width || innerWidth),
    bottom = top + (view?.height || innerHeight);
  const x = Math.min(right - width - 8, Math.max(left + 8, sel.x - width / 2));
  let y = sel.top - h - 10;
  // Keep the outline and expanded table controls available while a first
  // row is selected, including the initial selection after opening the editor.
  const tools = input.closest('#outlineRows, #gridDialog .gridScroll');
  const under = sel.bottom + 9;
  if (y < top + 7 || (tools && y < tools.getBoundingClientRect().top && under + h < bottom - 7))
    y = under;
  y = Math.max(top + 6, Math.min(y, bottom - h - 7));
  formatBar.style.left = Math.round(x) + 'px';
  formatBar.style.top = Math.round(y) + 'px';
}
function scheduleFormatBar() {
  if (formatFrame) return;
  formatFrame = requestAnimationFrame(() => {
    formatFrame = 0;
    const input = document.activeElement;
    if (input?.dataset.autoSelected) return hideFormatBar();
    if (!formatBar.contains(input)) showFormatBar(input);
  });
}

function markedEntries() {
  const s = activeSlide(),
    entries = [],
    seen = new Set();
  function register(owner, key, label, from = 0, to = Infinity) {
    if (!owner?.marks?.[key]) return;
    const id = deck.slides.indexOf(owner) + '/' + key + '/' + from;
    if (seen.has(id)) return;
    seen.add(id);
    let text = owner === deck.settings ? owner[key] : owner.fields[key];
    const coords = key.match(/^cell_(\d+)_(\d+)$/);
    if (coords) text = tableData(owner)[+coords[1]]?.[+coords[2]];
    if (!text || typeof text !== 'string') return;
    for (const r of owner.marks[key]) {
      const start = Math.max(from, r.start),
        end = Math.min(text.length, r.end, to);
      if (start >= end || !text.slice(start, end).trim()) continue;
      entries.push({ owner, key, text, start, end, label, mask: r.mask });
    }
  }
  function derived(owner, key, label) {
    const loc = headingFormatLocation(owner, key);
    if (!loc) return;
    const part = positions.get(owner)?.section?.items.find((h) => h.key === key);
    if (part) register(owner, loc.key, label, loc.offset, loc.offset + part.title.length);
  }
  if (isOutline(s)) {
    for (const e of outlineEntries)
      derived(deck.slides[e.index], 'parent', t(`Section ${e.num}`, `섹션 ${e.num}`));
  } else if (treeTarget)
    derived(treeTarget.section, treeTarget.key, t('Subsection title', '하위 섹션 제목'));
  else {
    const info = positions.get(s);
    if (isContent(s) && info?.section && info.selected)
      derived(
        deck.slides[info.section.index],
        info.selected.key,
        t('Heading', '제목') + ' · ' + info.selected.num,
      );
    for (const input of $('fields').querySelectorAll('[data-key],.tableCell')) {
      if (input.matches('.tableCell'))
        register(
          s,
          gridCellKey(input.dataset.row, input.dataset.col),
          input.getAttribute('aria-label'),
        );
      else if (input.matches('textarea,input[type=text]') && input.dataset.key !== 'rows')
        register(s, input.dataset.key, input.getAttribute('aria-label') || input.dataset.key);
    }
  }
  register(deck.settings, 'footer', t('Footer · All slides', '바닥글 · 모든 슬라이드'));
  return entries;
}
function jumpToMarkedText(r) {
  setPanelTab(false);
  let el,
    offset = 0;
  if (r.owner === deck.settings) el = $('footer');
  else {
    if (r.owner !== activeSlide() || treeTarget) selectSlide(deck.slides.indexOf(r.owner));
    const coords = r.key.match(/^cell_(\d+)_(\d+)$/);
    if (coords) {
      $('gridCells')?.click();
      el = $('fields').querySelector(
        '.tableCell[data-row="' + coords[1] + '"][data-col="' + coords[2] + '"]',
      );
    } else
      el = Array.from($('fields').querySelectorAll('input[data-key],textarea[data-key]')).find(
        (x) => x.dataset.key === r.key,
      );
  }
  if (el) {
    el.focus({ preventScroll: true });
    el.setSelectionRange(r.start - offset, r.end - offset);
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    scheduleFormatBar();
  }
}
function drawFormatEntries(entries) {
  const list = $('emphasisList'),
    prev = list.scrollTop;
  list.replaceChildren();
  if (!entries.length) {
    const empty = elem('div', 'emEmpty');
    empty.append(
      elem('b', '', t('No emphasis yet', '아직 강조한 텍스트가 없습니다')),
      elem(
        'p',
        '',
        t(
          'Select text in a field to show the formatting toolbar. You can combine multiple styles.',
          '입력란에서 텍스트를 선택하면 서식 도구 모음이 나타납니다. 여러 서식을 함께 적용할 수 있습니다.',
        ),
      ),
    );
    list.append(empty);
    return;
  }
  for (const r of entries) {
    const row = elem('section', 'markEntry'),
      label = elem('div', 'emOrigin', r.label);
    const edit = elem('button', 'emPhrase'),
      sample = elem('span', 'emSample', r.text.slice(r.start, r.end));
    applyEmphasis(sample, r.mask);
    edit.title = t(`Edit the selected text in ${r.label}`, `${r.label}에서 선택한 텍스트 편집`);
    edit.setAttribute(
      'aria-label',
      t(`Edit ${sample.textContent} in ${r.label}`, `${r.label}에서 ‘${sample.textContent}’ 편집`),
    );
    edit.append(sample, icon('edit'));
    edit.onclick = () => jumpToMarkedText(r);
    const tools = elem('div', 'formatTools savedTools');
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', styleNames(r.mask));
    makeFormatControls(tools, (bit) => changeFormat([r], bit), true);
    toolState(tools, [r]);
    row.append(label, edit, tools);
    list.append(row);
  }
  list.scrollTop = prev;
}
function updateFormattingPanel() {
  if (!isReady || activeReference >= 0) return;
  const entries = markedEntries();
  $('emphasisCount').textContent = String(entries.length);
  if (!$('emphasisList').hidden) drawFormatEntries(entries);
}
function updateFormatLater() {
  if (!isReady || formatTick) return;
  formatTick = requestAnimationFrame(() => {
    formatTick = 0;
    updateFormattingPanel();
  });
}
function setPanelTab(marks) {
  hideFormatBar();
  $('fields').hidden = marks;
  $('emphasisList').hidden = !marks;
  for (const btn of [$('contentTab'), $('emphasisTab')]) {
    const chosen = (btn.id === 'emphasisTab') === marks;
    btn.setAttribute('aria-selected', String(chosen));
    btn.tabIndex = chosen ? 0 : -1;
  }
  updateFormattingPanel();
}
function resetFormatPanel() {
  const branch = treeTarget?.key || '';
  if (formatOwner !== activeSlide() || branch !== formatBranch) {
    formatBranch = branch;
    formatOwner = activeSlide();
    setPanelTab(false);
  } else updateFormattingPanel();
}

function initFormatting() {
  formatBar = elem('div', 'formatTools');
  formatBar.id = 'formatBar';
  formatBar.hidden = true;

  formatBar.setAttribute('role', 'toolbar');
  document.body.append(formatBar);

  makeFormatControls(formatBar, runFormat);
  refreshFormattingLanguage();

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (formatBar.contains(e.target)) return;
      selectionHeld = e.target.matches('textarea,input');
      hideFormatBar();
    },
    true,
  );
  for (const event of ['pointerup', 'pointercancel'])
    document.addEventListener(
      event,
      () => {
        if (selectionHeld) {
          selectionHeld = false;
          scheduleFormatBar();
        }
      },
      true,
    );
  for (const event of ['select', 'selectionchange', 'keyup', 'focusin', 'input'])
    document.addEventListener(
      event,
      (e) => {
        if (e.isComposing || selectionHeld || formatBar.contains(e.target) || e.key === 'Escape')
          return;
        if (e.type === 'focusin' && !e.target.matches('input,textarea')) return hideFormatBar();
        scheduleFormatBar();
      },
      true,
    );
  function reposition() {
    if (formatting) scheduleFormatBar();
  }
  document.addEventListener('scroll', reposition, true);
  window.addEventListener('resize', reposition);
  window.visualViewport?.addEventListener('resize', reposition);
  document.fonts.addEventListener('loadingdone', reposition);
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.isComposing || !isReady || isPresenting()) return;
      if (event.key === 'Escape' && formatting) {
        event.preventDefault();
        event.stopPropagation();
        hideFormatBar();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
        const bit = { KeyB: 1, KeyI: 4, KeyU: 8 }[event.code];
        if (!bit || !currentRanges(document.activeElement).length) return;
        event.preventDefault();
        showFormatBar(document.activeElement);
        runFormat(bit);
      }
    },
    true,
  );

  for (const btn of [$('contentTab'), $('emphasisTab')]) {
    btn.onclick = () => setPanelTab(btn.id === 'emphasisTab');
    btn.onkeydown = (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const to = e.key === 'Home' ? false : e.key === 'End' ? true : btn.id === 'contentTab';
      setPanelTab(to);
      $(to ? 'emphasisTab' : 'contentTab').focus();
    };
  }
}
function releaseFormatOwner() {
  formatOwner = null;
}

export {
  formatBar,
  formatSources,
  formatting,
  hideFormatBar,
  initFormatting,
  refreshFormattingLanguage,
  releaseFormatOwner,
  resetFormatPanel,
  scheduleFormatBar,
  setPanelTab,
  updateFormatLater,
  updateFormattingPanel,
};
