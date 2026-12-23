import { paperSource } from '../citations/identity.js';
import {
  collectPapers,
  outputLength,
  referenceGroups,
  referencePages,
  setReferencePages,
} from '../citations/references.js';
import { deck } from '../deck/model.js';
import { goToCitation } from './citation-dialog.js';
import { $, elem, icon, pad } from './dom.js';
import { hideFormatBar, releaseFormatOwner } from './formatting.js';
import { fillPanel } from './inspector.js';
import { slidePosition, t } from './language.js';
import { closeOutline, isOutlineOpen } from './outline.js';
import { paintPreview, previewSize } from './preview.js';
import { setSelection } from './selection.js';
import { selectSlide } from './session.js';
import { isReady } from './status.js';
import { closePop } from './toolbar.js';
import {
  setTrayMobile,
  setTreeTarget,
  showSlide,
  smallScreen,
  syncTreeSelection,
  treeTarget,
} from './tree.js';
import { renderReferences } from '../render/references.js';

let activeReference = -1,
  referenceStamp = '',
  referenceRefresh = false;
function outputIndex() {
  return activeReference < 0 ? deck.active : deck.slides.length + activeReference;
}
function referenceNode(page = activeReference) {
  return $('strip').querySelector('.referenceThumb[data-page="' + page + '"]');
}

// The canvas controls navigate authored slides and generated bibliography pages.
function updatePaging() {
  $('previousSlide').disabled = outputIndex() <= 0;
  $('nextSlide').disabled = outputIndex() >= outputLength() - 1;
}

function showReferencePanel() {
  const page = referencePages[activeReference];
  if (!page) return;
  const panel = $('referencePanel');
  panel.hidden = false;
  $('fields').hidden = true;
  $('emphasisList').hidden = true;
  $('panel').classList.add('referenceSelected');
  updatePaging();
  $('selectedName').textContent = t('References', '참고 문헌');
  $('position').textContent = slidePosition(outputIndex() + 1, outputLength());
  const info = elem(
    'p',
    'bibHint',
    t(
      'This list updates automatically when you cite two or more papers. Select a slide number to edit a citation.',
      '논문을 두 편 이상 인용하면 이 목록이 자동으로 업데이트됩니다. 인용을 편집하려면 슬라이드 번호를 선택하세요.',
    ),
  );
  const previous = panel.scrollTop;
  panel.replaceChildren(info);
  page.entries.forEach((p) => {
    const item = elem('div', 'bibEntry');
    const link = elem('a', 'bibInspectorLink', p.label);
    link.href = p.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = p.url;
    link.append(icon('upArrow'));
    item.append(link, elem('p', 'bibInspectorTitle', p.title || paperSource(p.url)));
    if (p.venue) item.append(elem('p', 'bibVenue', p.venue));
    if (p.authors?.length) {
      const count = p.authors.length;
      const people = elem('details', 'bibAuthors');
      people.append(
        elem('summary', '', t(count + (count === 1 ? ' author' : ' authors'), `저자 ${count}명`)),
        elem('p', '', p.authors.join(', ')),
      );
      item.append(people);
    }
    const row = elem('div', 'bibJumps');
    row.append(elem('span', '', t('Cited on', '인용 위치')));
    const used = new Set();
    for (const loc of p.uses) {
      if (used.has(loc.index)) continue;
      used.add(loc.index);
      const b = elem('button', '', loc.index < 0 ? t('Footer', '바닥글') : String(loc.index + 1));
      b.type = 'button';
      b.title =
        loc.index < 0
          ? t('Go to footer', '바닥글로 이동')
          : t(`Go to slide ${loc.index + 1}`, `${loc.index + 1}번 슬라이드로 이동`);
      b.onclick = () => goToCitation(loc);
      row.append(b);
    }
    item.append(row);
    panel.append(item);
  });
  panel.scrollTop = previous;
}
function restoreSourcePanel() {
  if (activeReference < 0) return;
  activeReference = -1;
  $('referencePanel').hidden = true;
  $('panel').classList.remove('referenceSelected');
  $('fields').hidden = false;
  $('emphasisList').hidden = true;
  releaseFormatOwner();
}
function selectReferences(page) {
  if (isOutlineOpen()) closeOutline(false);
  if (!referencePages.length) return;
  activeReference = Math.min(Math.max(0, page), referencePages.length - 1);
  hideFormatBar();
  closePop();
  setSelection(null);
  setTreeTarget(null);
  delete deck.selectedSub;
  syncTreeSelection();
  showReferencePanel();
  previewSize();
  paintPreview();
  showSlide(deck.active);
  if (smallScreen.matches) setTrayMobile(false);
}
function selectOutput(i) {
  if (i < deck.slides.length) selectSlide(i);
  else if (referencePages.length) selectReferences(i - deck.slides.length);
  else selectSlide(deck.slides.length - 1);
}
function syncReferenceView(force = false) {
  if (!isReady) return;
  const papers = collectPapers(),
    pages = referenceGroups(papers);
  const stamp = pages.length
    ? JSON.stringify([
        deck.slides.length,
        deck.settings.ratio,
        deck.settings.footer,
        deck.settings.marks,
        deck.settings.refs,
        deck.settings.accent,
        papers.map((p) => [
          p.url,
          p.label,
          p.title,
          p.venue,
          p.authors,
          p.uses.map((u) => u.index),
        ]),
      ])
    : '';
  setReferencePages(pages);
  if (activeReference >= 0 && !pages.length) {
    restoreSourcePanel();
    fillPanel();
    paintPreview();
    syncTreeSelection();
  } else if (activeReference >= pages.length) activeReference = pages.length - 1;
  updatePaging();
  $('slideCount').textContent = outputLength();
  if (activeReference < 0 && !treeTarget)
    $('position').textContent = slidePosition(deck.active + 1, outputLength());
  const strip = $('strip');
  if (
    !force &&
    stamp === referenceStamp &&
    strip.querySelectorAll('.referenceThumb').length === pages.length
  ) {
    return;
  }
  referenceStamp = stamp;
  const scroll = strip.scrollTop,
    focused = document.activeElement?.matches('.referenceThumb');
  for (const row of strip.querySelectorAll('.referenceRow')) row.remove();
  pages.forEach((_, k) => {
    const row = elem('div', 'referenceRow'),
      btn = elem('button', 'thumb fixedSlide protectedSlide referenceThumb');
    const frame = elem('div', 'frame'),
      slot = elem('span', 'slot'),
      number = deck.slides.length + k + 1;
    row.append(btn);
    btn.type = 'button';
    btn.dataset.index = number - 1;
    btn.dataset.page = k;
    btn.setAttribute('aria-current', String(k === activeReference));
    btn.setAttribute('aria-label', t(`Slide ${number}, References`, `슬라이드 ${number}, 참고 문헌`));
    btn.title = t('References · Generated from citations', '참고 문헌 · 인용한 논문으로 자동 생성');
    frame.setAttribute('aria-hidden', 'true');
    slot.append(elem('b', '', pad(number)));
    const badge = icon('lock');
    badge.classList.add('lockMark');
    btn.append(
      slot,
      frame,
      elem(
        'span',
        'thumbLabel',
        t('References', '참고 문헌') + (pages.length > 1 ? ' ' + (k + 1) : ''),
      ),
      badge,
    );
    strip.append(row);
    renderReferences(frame, k, 'small');
  });
  strip.scrollTop = scroll;
  if (activeReference >= 0) {
    showReferencePanel();
    syncTreeSelection();
    if (focused) referenceNode()?.focus({ preventScroll: true });
  }
}
function scheduleReferences() {
  if (referenceRefresh || !isReady) return;
  referenceRefresh = true;
  requestAnimationFrame(() => {
    referenceRefresh = false;
    syncReferenceView();
  });
}

export {
  activeReference,
  outputIndex,
  referenceNode,
  restoreSourcePanel,
  scheduleReferences,
  selectOutput,
  selectReferences,
  showReferencePanel,
  syncReferenceView,
};
