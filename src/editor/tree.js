import { moveBlock, slideTarget } from '../deck/commands.js';
import { endOfSection, parentFor, positions } from '../deck/derive.js';
import { subNumber } from '../deck/headings.js';
import { activeSlide, deck, fixedOpening, isContent, isDivider, isOutline } from '../deck/model.js';
import { $, elem, icon, pad, toast } from './dom.js';
import { t as translate } from './language.js';
import { moveSlide, transferSlide } from './navigation.js';
import { closeOutline, isOutlineOpen, outlineModel, takeOutlineFocus } from './outline.js';
import { drawThumb, previewSize, resizeSmall, thumbAt } from './preview.js';
import {
  activeReference,
  referenceNode,
  selectOutput,
  selectReferences,
  syncReferenceView,
} from './references.js';
import { extendSelection, selectedSlides } from './selection.js';
import { selectSlide, selectSlideGroup } from './session.js';
import { layoutName } from '../slides/catalog.js';
import { cleanLines } from '../slides/fields.js';

// Subsections are insertion points. The numbered slides remain the only pages
// in the presentation, exports and file format.
let treeTarget = null,
  branches = [],
  treeStamp = '';

function setTreeTarget(target) {
  treeTarget = target;
}

function restoreSubsection() {
  const section = activeSlide(),
    key = deck.selectedSub;
  if (
    isDivider(section) &&
    typeof key === 'string' &&
    subNumber(key) > 0 &&
    subNumber(key) <= cleanLines(section.fields.subs).length
  )
    return { section, key };
  return null;
}

function hasChildren(i) {
  return endOfSection(i) > i + 1 || positions.get(deck.slides[i])?.section?.items.length > 1;
}
function selectedBranch() {
  if (!treeTarget) return null;
  return (
    branches.find((b) => b === treeTarget.branch) ||
    branches.find((b) => b.section === treeTarget.section && b.key === treeTarget.key)
  );
}
function selectedNode() {
  if (activeReference >= 0 && referenceNode()) return referenceNode();
  return selectedBranch()?.button || thumbAt(deck.active);
}
function syncTreeSelection() {
  const current = selectedNode(),
    range = new Set(selectedSlides());
  for (const b of slideStrip.querySelectorAll('.thumb,.subHead')) {
    b.setAttribute('aria-current', String(b === current));
    const slide = deck.slides[b.dataset.index];
    if (slide && isContent(slide)) b.setAttribute('aria-pressed', String(range.has(slide)));
  }
}
function selectMultiple(index, toggle = false) {
  window.getSelection()?.removeAllRanges();
  const next = extendSelection(index, toggle);
  selectSlideGroup(next.index, next.group);
  thumbAt(next.index)?.focus({ preventScroll: true });
}
function selectBranch(b) {
  if (!b || !deck.slides.includes(b.section)) return;
  if (isOutlineOpen()) {
    const row = outlineModel.rows.findIndex(
      (r) => r.isSub && r.group.section === b.section && r.link === b.key,
    );
    if (row !== -1) {
      takeOutlineFocus(row);
      return;
    }
  }
  collapsedSections.delete(b.section);
  selectSlide(deck.slides.indexOf(b.section), false, false, {
    section: b.section,
    key: b.key,
    branch: b,
  });
}
function syncSubTree(force = false) {
  const stamp = JSON.stringify(
    deck.slides.map((s) => (isDivider(s) ? [s.sectionKey, s.fields.subs] : s.headingMode)),
  );
  if (!force && stamp === treeStamp) return;
  treeStamp = stamp;
  branches = [];
  const original = slideStrip.scrollTop;
  for (const row of slideStrip.querySelectorAll('.subRow')) row.remove();
  const all = Array.from(slideStrip.querySelectorAll('.treeRow'));
  for (const row of all)
    if (row.classList.contains('child')) {
      row.classList.remove('nested', 'lastChild', 'lastNested', 'tailGroup');
      row.dataset.level = '2';
      row.ownerBranch = null;
    }
  for (const [index, section] of deck.slides.entries()) {
    if (!isDivider(section)) continue;
    const items = positions.get(section).section.items,
      finish = endOfSection(index);
    const root = all[index];
    let fold = root.querySelector('.fold');
    if (!hasChildren(index)) {
      fold?.remove();
      collapsedSections.delete(section);
      continue;
    }
    if (!fold) {
      fold = elem('button', 'fold');
      fold.append(icon('down'));
      fold.onclick = () => toggleGroup(index);
      root.append(fold);
    }
    const children = [];
    let group = null,
      largest = 0;
    const begin = (k, at) => {
      const h = items[k];
      if (!h) return;
      const row = elem('div', 'treeRow child subRow'),
        button = elem('button', 'subHead');
      group = { section, key: h.key, start: at, end: at, button, row };
      branches.push(group);
      row.branch = group;
      children.push(row);
      row.dataset.parent = index;
      row.dataset.level = '2';
      button.dataset.key = h.key;
      button.type = 'button';
      button.title = h.num + '  ' + h.title;
      button.setAttribute('aria-label', translate('Subsection ', '하위 섹션 ') + h.num + ' ' + h.title);
      button.setAttribute('aria-description', translate('Choose this heading for new slides', '새 슬라이드에 이 제목 사용'));
      button.append(elem('span', 'subNum', h.num), elem('span', 'subName', h.title));
      button.onclick = () => selectBranch(row.branch);
      row.append(button);
      slideStrip.insertBefore(row, all[at] || slideStrip.querySelector('.referenceRow'));
      largest = Math.max(largest, k);
    };
    // Interleaved topics keep their slide order until the user moves a heading.
    for (let i = index + 1; i < finish; i++) {
      const row = all[i],
        n = subNumber(positions.get(deck.slides[i]).selected?.key);
      if (!n) {
        group = null;
        children.push(row);
        continue;
      }
      if (!group || group.key !== 'sub:' + n) {
        for (let k = largest + 1; k < n; k++) begin(k, i);
        begin(n, i);
      }
      if (group) {
        row.classList.add('nested');
        row.dataset.level = '3';
        row.ownerBranch = group;
        group.end = i + 1;
      }
    }
    for (let k = largest + 1; k < items.length; k++) begin(k, finish);
    const last = children.at(-1);
    last?.classList.add('lastChild');
    if (last?.branch)
      for (let i = last.branch.start; i < last.branch.end; i++) all[i].classList.add('tailGroup');
  }
  for (const b of branches) {
    if (b.end > b.start) all[b.end - 1].classList.add('lastNested');
  }
  if (treeTarget && !selectedBranch()) treeTarget = null;
  syncFolds();
  syncTreeSelection();
  slideStrip.scrollTop = original;
}

let smallScreen, slideStrip, nav;

const collapsedSections = new WeakSet();

function setTrayMobile(open = false) {
  open = smallScreen.matches && open;
  if (
    !open &&
    isOutlineOpen() &&
    (smallScreen.matches || document.body.classList.contains('mobileOpen'))
  )
    closeOutline();
  document.body.classList.toggle('mobileOpen', open);
  $('scrim').hidden = !open;
  $('navToggle').setAttribute(
    'aria-expanded',
    String(smallScreen.matches ? open : !$('app').classList.contains('railClosed')),
  );
  nav.inert = smallScreen.matches && !open;
  if (open) {
    resizeSmall();
    showSlide(deck.active);
    (selectedNode() || $('closeTray')).focus({ preventScroll: true });
  }
}

function showSlide(i) {
  const b = i === deck.active ? selectedNode() : thumbAt(i);
  if (!b || !b.offsetHeight) return;
  const rect = b.getBoundingClientRect(),
    outer = slideStrip.getBoundingClientRect();
  if (rect.bottom > outer.bottom - 10) slideStrip.scrollTop += rect.bottom - outer.bottom + 12;
  else if (rect.top < outer.top + 10) slideStrip.scrollTop -= outer.top - rect.top + 12;
}

function foldLabel(state) {
  return state ? translate('Expand section', '섹션 펼치기') : translate('Collapse section', '섹션 접기');
}
function syncFolds() {
  let groups = 0,
    expanded = 0;
  for (const row of slideStrip.querySelectorAll('.treeRow')) {
    if (row.branch) {
      row.hidden = collapsedSections.has(row.branch.section);
      continue;
    }
    const i = Number(row.dataset.index),
      s = deck.slides[i],
      parent = parentFor(i);
    row.hidden = parent >= 0 && collapsedSections.has(deck.slides[parent]);
    const fold = row.querySelector('.fold');
    if (fold) {
      groups++;
      const collapsed = collapsedSections.has(s);
      if (!collapsed) expanded++;
      fold.setAttribute('aria-expanded', String(!collapsed));
      fold.setAttribute(
        'aria-label',
        foldLabel(collapsed) + ' ' + (s.fields.title || positions.get(s).d.num),
      );
      fold.title = foldLabel(collapsed);
    }
  }
  const all = $('foldAll');
  all.disabled = groups === 0;
  all.title = expanded
    ? translate('Collapse sections', '섹션 모두 접기')
    : translate('Expand sections', '섹션 모두 펼치기');
  all.setAttribute('aria-label', all.title);
  all.replaceChildren(icon(expanded ? 'fold' : 'unfold'));
  resizeSmall();
}
function openParent(i) {
  const p = parentFor(i);
  if (
    (p >= 0 && collapsedSections.delete(deck.slides[p])) ||
    (treeTarget && collapsedSections.delete(treeTarget.section))
  )
    syncFolds();
}
function toggleGroup(i) {
  const s = deck.slides[i];
  if (!collapsedSections.delete(s)) {
    if (activeReference < 0 && (parentFor(deck.active) === i || treeTarget?.section === s))
      selectSlide(i);
    collapsedSections.add(s);
  }
  syncFolds();
}

function fixedLabel(i) {
  return translate(`Fixed at slide ${i + 1}`, `${i + 1}번 슬라이드로 고정됨`);
}

function updateTreeLabel(button, slide, i) {
  const info = positions.get(slide),
    d = info.d,
    category = layoutName(slide.id);
  let label = category;
  if (isDivider(slide)) label = [d.num, d.title || category].filter(Boolean).join('  ');

  const text = button.querySelector('.thumbLabel');
  text.textContent = label;
  button.title = label + (label !== category ? ' · ' + category : '');
  if (i < fixedOpening.length) button.title += ' · ' + fixedLabel(i);
  else {
    button.title +=
      isDivider(slide) && endOfSection(i) > i + 1
        ? translate(' · Drag with slides', ' · 슬라이드와 함께 드래그')
        : translate(' · Drag to move', ' · 드래그하여 이동');
    if (isContent(slide)) {
      const key = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
      button.title += translate(
        ` · Shift-click for a range · ${key}-click to add or remove a slide`,
        ` · Shift+클릭으로 범위 선택 · ${key}+클릭으로 슬라이드 선택 또는 해제`,
      );
    }
    button.title += slide.required
      ? translate(' · Protected slide', ' · 보호된 슬라이드')
      : translate(' · Delete or Backspace to remove', ' · Delete 또는 Backspace로 삭제');
  }
  button.setAttribute(
    'aria-label',
    translate('Slide ', '슬라이드 ') + (i + 1) + ', ' + category + (label !== category ? ', ' + label : ''),
  );
  const fold = button.parentNode?.querySelector('.fold');
  if (fold)
    fold.setAttribute(
      'aria-label',
      foldLabel(collapsedSections.has(slide)) + ' ' + (d.title || d.num),
    );
}
function drawStrip() {
  const y = slideStrip.scrollTop;
  slideStrip.replaceChildren();
  $('slideCount').textContent = deck.slides.length;
  const parentIndex = parentFor(deck.active);
  if (parentIndex >= 0) collapsedSections.delete(deck.slides[parentIndex]);
  if (treeTarget) collapsedSections.delete(treeTarget.section);
  deck.slides.forEach((s, i) => {
    const parent = parentFor(i),
      child = parent >= 0,
      divider = isDivider(s);
    const row = elem('div', 'treeRow' + (child ? ' child' : '') + (divider ? ' divider' : ''));
    row.dataset.index = i;
    row.dataset.level = child ? '2' : '1';
    if (child) {
      row.dataset.parent = parent;
      if (i === deck.slides.length - 1 || parentFor(i + 1) !== parent)
        row.classList.add('lastChild');
    }
    const button = elem('button', 'thumb'),
      frame = elem('div', 'frame'),
      label = elem('span', 'thumbLabel');
    const slot = elem('span', 'slot'),
      fixed = i < fixedOpening.length;
    slot.append(elem('b', '', pad(i + 1)));
    if (fixed) {
      button.classList.add('fixedSlide');
      button.style.cursor = 'pointer';
    } else {
      const handle = elem('span', 'handle');
      handle.append(icon('grip'));
      slot.append(handle);
      handle.title = divider
        ? translate('Drag the section with its slides', '섹션과 슬라이드를 함께 드래그')
        : translate('Drag to move', '드래그하여 이동');
    }
    frame.setAttribute('aria-hidden', 'true');
    button.dataset.index = i;
    button.setAttribute('aria-current', String(i === deck.active));
    const shortcuts = ['Control+V', 'Meta+V'];
    if (!isOutline(s)) shortcuts.push('Control+C', 'Meta+C');
    if (isContent(s)) shortcuts.push('Shift+ArrowUp', 'Shift+ArrowDown');
    if (!s.required) shortcuts.push('Delete', 'Backspace');
    button.setAttribute('aria-keyshortcuts', shortcuts.join(' '));
    button.setAttribute(
      'aria-description',
      fixed
        ? fixedLabel(i)
        : s.required
          ? translate('Protected starter slide', '보호된 기본 슬라이드')
          : translate('Press Delete or Backspace to remove', 'Delete 또는 Backspace로 삭제'),
    );
    button.append(slot, frame, label);
    row.append(button);
    if (s.required) {
      const badge = icon('lock');
      badge.classList.add('lockMark');
      button.append(badge);
      button.classList.add('protectedSlide');
    }
    button.onclick = (event) => {
      if (performance.now() < suppressTreeClick) return;
      if (isOutlineOpen() && !isDivider(s) && !isOutline(s)) closeOutline();
      const index = deck.slides.indexOf(s);
      const toggle = event.metaKey || event.ctrlKey;
      if ((event.shiftKey || toggle) && activeReference < 0 && isContent(activeSlide()) && isContent(s))
        selectMultiple(index, toggle);
      else selectSlide(index);
      if (smallScreen.matches) setTrayMobile(false);
    };
    slideStrip.append(row);
    drawThumb(i);
  });
  syncSubTree(true);
  syncReferenceView(true);
  slideStrip.scrollTop = y;
  showSlide(deck.active);
}

// Pointer capture on the strip keeps dragging reliable while it scrolls.
let drag = null,
  suppressTreeClick = 0;

function beginDrag() {
  const t = drag;
  t.active = true;
  try {
    slideStrip.setPointerCapture(t.id);
  } catch {}
  document.body.classList.add('movingItem');
  const moving = new Set(t.slides);
  for (const button of slideStrip.querySelectorAll('.treeRow .thumb'))
    if (moving.has(deck.slides[button.dataset.index])) button.parentElement.classList.add('dragSource');
  const ghost = elem('div', 'dragGhost');
  ghost.append(icon('grip'), elem('span', '', t.btn.querySelector('.thumbLabel').textContent));
  if (t.slides.length > 1) {
    const count = t.slides.length;
    ghost.append(elem('small', '', translate(`${count} slides`, `슬라이드 ${count}장`)));
  }
  document.body.append(ghost);
  t.ghost = ghost;
  dragTick();
}
function positionDrag() {
  const t = drag;
  if (!t?.active) return;
  const rect = slideStrip.getBoundingClientRect(),
    guide = $('dropGuide');
  t.ghost.style.left = Math.max(5, Math.min(innerWidth - t.ghost.offsetWidth - 5, t.x + 15)) + 'px';
  t.ghost.style.top =
    Math.max(6, Math.min(innerHeight - t.ghost.offsetHeight - 6, t.y - 18)) + 'px';
  if (
    t.x < rect.left - 15 ||
    t.x > rect.right + 24 ||
    t.y < rect.top - 32 ||
    t.y > rect.bottom + 32
  ) {
    guide.hidden = true;
    t.slot = null;
    return;
  }
  const nodes = [...slideStrip.querySelectorAll('.treeRow:not([hidden])')];
  const group = isDivider(deck.slides[t.start]);
  if (!group) {
    t.target = null;
    const candidates = nodes.filter(
      (n) => n.branch || Number(n.dataset.index) >= fixedOpening.length,
    );
    let voted = candidates.find((n) => t.y < n.getBoundingClientRect().bottom) || candidates.at(-1);
    if (!voted || voted.classList.contains('dragSource')) {
      guide.hidden = true;
      t.slot = null;
      return;
    }
    const box = voted.getBoundingClientRect(),
      ix = Number(voted.dataset.index);
    let y = box.top;
    if (voted.branch) {
      t.target = voted.branch;
      t.slot = voted.branch.end;
      y = box.bottom;
      if (voted.branch.end > voted.branch.start) t.slot = voted.branch.start;
    } else if (isDivider(deck.slides[ix])) {
      t.target = slideTarget(deck.slides[ix]);
      t.slot = ix + 1;
      y = box.bottom;
    } else {
      const after = t.y >= box.top + box.height / 2;
      t.target = slideTarget(deck.slides[ix]);
      t.slot = ix + Number(after);
      y = after ? box.bottom : box.top;
    }
    guide.style.top =
      Math.min(rect.bottom - 1, Math.max(rect.top + 1, y)) -
      nav.getBoundingClientRect().top -
      1 +
      'px';
    guide.style.left = subNumber(t.target?.key) ? '59px' : t.target ? '36px' : '14px';
    guide.hidden = false;
    return;
  }
  const stops = nodes.filter(
    (n) =>
      Number(n.dataset.index) >= fixedOpening.length && (!group || !n.classList.contains('child')),
  );
  const here = stops.find((n) => {
    const b = n.getBoundingClientRect();
    return t.y < b.top + b.height * (Number(n.dataset.index) > t.start ? 0.44 : 0.56);
  });
  t.slot = here ? Number(here.dataset.index) : deck.slides.length;
  const y = here ? here.getBoundingClientRect().top : nodes.at(-1).getBoundingClientRect().bottom;
  const top = nav.getBoundingClientRect().top;
  guide.style.top = Math.min(rect.bottom - 2, Math.max(rect.top + 1, y)) - top - 1 + 'px';
  guide.style.left = !group && here?.classList.contains('child') ? '40px' : '14px';
  guide.hidden = false;
}
function dragTick() {
  const t = drag;
  if (!t?.active) return;
  const edge = slideStrip.getBoundingClientRect(),
    y = t.y;
  const delta =
    y < edge.top + 38
      ? Math.max(-16, (y - edge.top - 38) * 0.27)
      : y > edge.bottom - 38
        ? Math.min(16, (y - edge.bottom + 38) * 0.27)
        : 0;
  if (delta && t.x < edge.right + 24) {
    slideStrip.scrollTop += delta;
    positionDrag();
  }
  t.raf = requestAnimationFrame(dragTick);
}

function endDrag(commit) {
  const t = drag;
  drag = null;
  if (!t?.active) return;
  cancelAnimationFrame(t.raf);
  suppressTreeClick = performance.now() + 130;
  t.ghost.remove();
  $('dropGuide').hidden = true;
  document.body.classList.remove('movingItem');
  for (const el of slideStrip.querySelectorAll('.dragSource')) el.classList.remove('dragSource');
  if (slideStrip.hasPointerCapture(t.id)) slideStrip.releasePointerCapture(t.id);
  if (!commit || t.slot === null || t.slot < fixedOpening.length || t.start < fixedOpening.length)
    return;
  if (!isDivider(deck.slides[t.start])) {
    if (!transferSlide(t.start, t.slot, t.target)) return;
    const count = t.slides.length;
    thumbAt(deck.active)?.focus({ preventScroll: true });
    toast(
      count > 1
        ? translate(`${count} slides moved`, `슬라이드 ${count}장을 이동했습니다.`)
        : translate('Slide moved', '슬라이드를 이동했습니다.'),
    );
    return;
  }
  if (t.slot >= t.start && t.slot <= t.end) return;
  const count = t.end - t.start,
    dest = t.slot > t.start ? t.slot - count : t.slot;
  moveBlock(t.start, t.end, dest);
  selectSlide(dest, true);
  toast(count > 1
    ? translate('Section moved', '섹션을 이동했습니다.')
    : translate('Slide moved', '슬라이드를 이동했습니다.'));
}

function initTree() {
  smallScreen = matchMedia('(max-width:850px)');

  ((slideStrip = $('strip')), (nav = $('tray')));

  $('navToggle').onclick = () => {
    if (isOutlineOpen()) closeOutline();
    if (smallScreen.matches) return setTrayMobile(!document.body.classList.contains('mobileOpen'));
    const hidden = $('app').classList.toggle('railClosed');
    $('navToggle').setAttribute('aria-expanded', String(!hidden));
    previewSize();
    resizeSmall();
    if (!hidden) showSlide(deck.active);
  };
  $('closeTray').onclick = $('scrim').onclick = () => {
    setTrayMobile(false);
    $('navToggle').focus({ preventScroll: true });
  };
  smallScreen.addEventListener('change', () => {
    setTrayMobile(false);
    requestAnimationFrame(() => {
      previewSize();
      resizeSmall();
      showSlide(deck.active);
    });
  });

  $('foldAll').onclick = () => {
    const groups = deck.slides.filter((s, i) => isDivider(s) && hasChildren(i));
    const collapse = groups.some((s) => !collapsedSections.has(s));
    if (collapse && treeTarget) selectSlide(deck.active);
    if (collapse && activeReference < 0 && parentFor(deck.active) >= 0)
      selectSlide(parentFor(deck.active));
    for (const s of groups) collapse ? collapsedSections.add(s) : collapsedSections.delete(s);
    syncFolds();
    showSlide(deck.active);
  };

  slideStrip.addEventListener('click', (e) => {
    const btn = e.target.closest('.referenceThumb');
    if (btn && performance.now() >= suppressTreeClick) selectReferences(+btn.dataset.page);
  });
  slideStrip.addEventListener('keydown', (e) => {
    const btn = e.target.closest('.thumb,.subHead');
    if (!btn || drag?.active) return;
    const row = btn.parentElement,
      sub = row.branch,
      ix = sub ? Number(row.dataset.parent) : Number(btn.dataset.index);
    const nodes = [
        ...slideStrip.querySelectorAll(
          '.treeRow:not([hidden]) :is(.thumb,.subHead),.referenceThumb',
        ),
      ],
      pos = nodes.indexOf(btn);
    let next;
    if (btn.matches('.referenceThumb') && (e.altKey || ['ArrowLeft', 'ArrowRight'].includes(e.key)))
      return;
    if (e.key === 'Escape' && selectedSlides().length) {
      e.preventDefault();
      selectSlide(deck.active);
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const fold = row.querySelector('.fold');
      if (fold && (e.key === 'ArrowRight') === collapsedSections.has(deck.slides[ix]))
        toggleGroup(ix);
      else if (e.key === 'ArrowLeft' && sub) next = thumbAt(ix);
      else if (e.key === 'ArrowLeft' && parentFor(ix) >= 0)
        next = row.ownerBranch?.button || thumbAt(parentFor(ix));
      else if (e.key === 'ArrowRight' && (fold || (sub && sub.end > sub.start)))
        next = nodes[pos + 1];
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const direction = e.key === 'ArrowUp' ? -1 : 1;
      if (e.altKey) {
        e.preventDefault();
        if (sub || ix < fixedOpening.length) return;
        if (!selectedSlides().includes(deck.slides[ix])) selectSlide(ix);
        moveSlide(direction);
        thumbAt(deck.active)?.focus({ preventScroll: true });
        return;
      }
      if (e.shiftKey && !sub && ix === deck.active && isContent(activeSlide())) {
        e.preventDefault();
        for (let i = pos + direction; nodes[i]; i += direction) {
          const index = Number(nodes[i].dataset.index);
          if (deck.slides[index] && isContent(deck.slides[index])) {
            selectMultiple(index);
            break;
          }
        }
        return;
      }
      next = nodes[pos + direction];
    } else if (e.key === 'Home') next = nodes[0];
    else if (e.key === 'End') next = nodes[nodes.length - 1];
    else return;
    e.preventDefault();
    if (next) {
      const branch = next.parentElement.branch;
      if (branch) selectBranch(branch);
      else selectOutput(Number(next.dataset.index));
      if (!isOutlineOpen()) next.focus({ preventScroll: true });
    }
  });

  slideStrip.addEventListener('dragstart', (e) => e.preventDefault());
  slideStrip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary || drag) return;
    const btn = e.target.closest('.thumb');
    if (
      !btn ||
      btn.matches('.referenceThumb') ||
      (e.pointerType === 'touch' && !e.target.closest('.handle'))
    )
      return;
    suppressTreeClick = 0;
    const start = Number(btn.dataset.index);
    if (start < fixedOpening.length) return;
    const end = endOfSection(start),
      range = selectedSlides();
    drag = {
      id: e.pointerId,
      start,
      end,
      slides: range.includes(deck.slides[start]) ? range : deck.slides.slice(start, end),
      btn,
      x: e.clientX,
      y: e.clientY,
      initialX: e.clientX,
      initialY: e.clientY,
      active: false,
      slot: null,
    };
  });

  window.addEventListener('pointermove', (e) => {
    const t = drag;
    if (!t || e.pointerId !== t.id) return;
    t.x = e.clientX;
    t.y = e.clientY;
    if (!t.active && Math.hypot(t.x - t.initialX, t.y - t.initialY) < 5) return;
    if (!t.active) beginDrag();
    positionDrag();
  });

  window.addEventListener('pointerup', (e) => {
    if (e.pointerId === drag?.id) endDrag(true);
  });
  window.addEventListener('pointercancel', (e) => {
    if (e.pointerId === drag?.id) endDrag(false);
  });
  window.addEventListener('blur', () => endDrag(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) {
      if (drag) endDrag(false);
      else if (isOutlineOpen()) {
        e.preventDefault();
        closeOutline();
        $('outlineToggle').focus({ preventScroll: true });
      } else if (document.body.classList.contains('mobileOpen')) $('closeTray').click();
    }
  });
  setTrayMobile(false);
}

export {
  branches,
  collapsedSections,
  drag,
  drawStrip,
  initTree,
  openParent,
  restoreSubsection,
  selectedNode,
  setTrayMobile,
  setTreeTarget,
  showSlide,
  smallScreen,
  syncSubTree,
  syncTreeSelection,
  treeTarget,
  updateTreeLabel,
};
