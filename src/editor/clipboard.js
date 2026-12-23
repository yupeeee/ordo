import { setSlideHeading } from '../deck/commands.js';
import { endOfSection, positions } from '../deck/derive.js';
import { activeSlide, deck, fixedOpening, isDivider, isOutline } from '../deck/model.js';
import { decodeSlides, encodeSlides } from '../files/clipboard.js';
import { checkFigures } from '../files/project.js';
import { layoutName } from '../slides/catalog.js';
import { elem, isPresenting, toast } from './dom.js';
import { t } from './language.js';
import { slideInsertion } from './navigation.js';
import { isOutlineOpen } from './outline.js';
import { thumbAt } from './preview.js';
import { activeReference } from './references.js';
import { selectedSlides, selection } from './selection.js';
import { selectSlide, selectSlideGroup } from './session.js';
import { isReady } from './status.js';
import { drag, treeTarget } from './tree.js';

const slideType = 'application/x-ordo-slide+json';

function editingSlides() {
  if (!isReady || drag?.active || editingText(document.activeElement)) return false;
  if (isPresenting() || activeReference >= 0 || document.querySelector('dialog[open]')) return false;
  return !isOutlineOpen() || !!document.activeElement.closest('.thumb');
}

function editingText(element) {
  return (
    element.isContentEditable ||
    element.closest?.('input, textarea, select, [role=textbox], #formatBar, #emphasisList')
  );
}

function slideContext(event) {
  return !event.defaultPrevented && event.clipboardData && !editingText(event.target) && editingSlides();
}

function copySlide(event) {
  if (!slideContext(event) || treeTarget || !window.getSelection()?.isCollapsed) return;
  const slide = activeSlide();
  if (isOutline(slide)) return;
  // As with dragging, a section travels with its child slides.
  const range = selectedSlides();
  const slides = range.length ? range : deck.slides.slice(deck.active, endOfSection(deck.active));
  const label = range.length
    ? t(`${range.length} slides`, `슬라이드 ${range.length}장`)
    : positions.get(slide).d.title || layoutName(slide.id);
  const data = event.clipboardData;
  const raw = encodeSlides(slides);
  // Some browsers drop custom types when crossing origins or opening a local
  // HTML presentation. Keep the same record in a standard HTML flavor too.
  const span = elem('span', '', label);
  span.dataset.ordoSlides = encodeURIComponent(raw);
  data.setData('text/plain', label);
  data.setData('text/html', span.outerHTML);
  event.preventDefault();
  try {
    data.setData(slideType, raw);
  } catch {
    // The standard clipboard formats above still work without custom types.
  }
  toast(
    range.length
      ? t(`${range.length} slides copied`, `슬라이드 ${range.length}장을 복사했습니다.`)
      : slides.length > 1
        ? t(`Section copied · ${slides.length} slides`, `섹션 복사 완료 · 슬라이드 ${slides.length}장`)
        : t('Slide copied', '슬라이드를 복사했습니다.'),
  );
}

function clipboardSlides(data) {
  if (data.types.includes(slideType)) return decodeSlides(data.getData(slideType));
  // Read just our encoded attribute. Never mount or render clipboard HTML.
  const match = data.getData('text/html').match(/<span\b[^>]*\sdata-ordo-slides="([^"]+)"/i);
  return match ? decodeSlides(decodeURIComponent(match[1])) : null;
}

function insertCopies(slides) {
  const first = slides[0];
  if (first.id === 'title') {
    // There is exactly one cover. Only replace it when explicitly selected.
    if (activeSlide().id !== 'title') {
      toast(t('Select the title slide to paste a title.', '제목 슬라이드를 선택한 후 붙여넣으세요.'));
      return null;
    }
    first.required = true;
    deck.slides[0] = first;
    return 0;
  }
  if (isDivider(first)) {
    // Never split the destination section or take ownership of its children.
    const section = positions.get(activeSlide()).section;
    const index = section ? endOfSection(section.index) : fixedOpening.length;
    deck.slides.splice(index, 0, ...slides);
    return index;
  }
  const { target, index } = slideInsertion();
  for (const slide of slides) setSlideHeading(slide, target);
  deck.slides.splice(index, 0, ...slides);
  return index;
}

async function pasteSlide(event) {
  if (!slideContext(event)) return;
  const project = deck,
    anchor = activeSlide(),
    group = selection,
    branch = treeTarget;
  let slides;
  try {
    slides = clipboardSlides(event.clipboardData);
    if (!slides) return;
    event.preventDefault();
    await checkFigures(slides);
  } catch {
    toast(t('Could not paste these slides.', '슬라이드를 붙여넣을 수 없습니다.'));
    return;
  }
  // A large figure can finish decoding after the user changes projects.
  if (
    project !== deck ||
    activeSlide() !== anchor ||
    selection !== group ||
    branch !== treeTarget ||
    !editingSlides()
  )
    return;
  const index = insertCopies(slides);
  if (index === null) return;
  const section = isDivider(slides[0]);
  const last = section ? index : index + slides.length - 1;
  if (last > index) selectSlideGroup(last, { anchor: slides[0] }, true);
  else selectSlide(index, true);
  thumbAt(last)?.focus({ preventScroll: true });
  toast(
    section
      ? t('Section pasted', '섹션을 붙여넣었습니다.')
      : slides.length > 1
        ? t(`${slides.length} slides pasted`, `슬라이드 ${slides.length}장을 붙여넣었습니다.`)
        : t('Slide pasted', '슬라이드를 붙여넣었습니다.'),
    { undo: true },
  );
}

function initSlideClipboard() {
  // Native events cover Ctrl and Command shortcuts without requesting
  // clipboard permissions or keeping another copy in browser storage.
  document.addEventListener('copy', copySlide);
  document.addEventListener('paste', pasteSlide);
}

export { initSlideClipboard };
