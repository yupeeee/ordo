import {
  insertSlide,
  insertionIndex,
  setSlideHeading,
  slideTarget,
  targetHeading,
} from '../deck/commands.js';
import { activeSlide, deck, fixedOpening, isDivider } from '../deck/model.js';
import { $, elem } from './dom.js';
import { targetEnd } from './navigation.js';
import { closeOutline, finishEmptyHeadings, outlineTarget } from './outline.js';
import { resizeSmall } from './preview.js';
import { activeReference } from './references.js';
import { selectSlide } from './session.js';
import { isReady } from './status.js';
import { closePop } from './toolbar.js';
import { setTrayMobile, treeTarget } from './tree.js';
import { render } from '../render/page.js';
import { catalog, createSlide, order } from '../slides/catalog.js';

let pickerTarget = null,
  pickerIndex = 0;

function paintSample(frame, id) {
  const sample = createSlide(id),
    heading = targetHeading(pickerTarget);
  if (heading) {
    sample.fields.num = heading.num;
    sample.fields.title = heading.title;
  }
  render(frame, sample, pickerIndex, { ...deck.settings, footer: '', pages: false }, 'sample');
}

function displayChoices(category) {
  for (let tab of $('categories').children)
    tab.setAttribute('aria-pressed', String(category === tab.textContent));
  const target = $('gallery');
  target.replaceChildren();
  target.scrollTop = 0;
  order
    .filter((id) => category === 'All' || catalog[id].category === category)
    .forEach((id) => {
      const item = elem('button', 'choice'),
        frame = elem('div', 'frame');
      item.dataset.template = id;
      item.dataset.category = catalog[id].category;
      item.setAttribute('aria-label', catalog[id].name);
      frame.setAttribute('aria-hidden', 'true');
      item.append(frame, elem('span', '', catalog[id].name));
      target.append(item);
      paintSample(frame, id);
      item.onclick = () => {
        const dest = pickerIndex,
          slide = createSlide(id);
        setSlideHeading(slide, pickerTarget);
        insertSlide(dest, slide);
        $('templates').close();
        selectSlide(dest, true);
      };
    });
  resizeSmall();
}

function openPicker() {
  if (!isReady) return;
  if (activeReference >= 0) selectSlide(deck.slides.length - 1);
  finishEmptyHeadings();
  const planned = outlineTarget();
  if (planned) {
    closeOutline();
    const index = deck.slides.indexOf(planned.section);
    if (index >= 0) selectSlide(index, false, false, planned.key === 'parent' ? null : planned);
  }
  pickerTarget = planned || treeTarget || slideTarget(activeSlide());
  if (deck.active < fixedOpening.length && !pickerTarget) {
    const first = deck.slides.find(isDivider);
    if (first) pickerTarget = { section: first, key: 'parent' };
  }
  pickerIndex =
    pickerTarget && (planned || treeTarget) ? targetEnd(pickerTarget) : insertionIndex();
  closePop();
  $('snack').hidden = true;
  const h = targetHeading(pickerTarget);
  $('chooserHint').textContent = h
    ? 'Under ' + h.num + '  ' + h.title
    : 'Insert after slide ' + pickerIndex;
  setTrayMobile(false);
  $('templates').showModal();
  displayChoices('All');
  $('closeTemplates').focus({ preventScroll: true });
}

function initPicker() {
  document.fonts.addEventListener('loadingdone', () => {
    if (!$('templates').open) return;
    for (const item of $('gallery').children)
      paintSample(item.querySelector('.frame'), item.dataset.template);
  });
  for (let category of ['All', 'Text', 'Research']) {
    const button = elem('button', 'tab', category);
    button.onclick = () => displayChoices(category);
    $('categories').appendChild(button);
  }

  $('addSlide').onclick = $('quickAdd').onclick = openPicker;
  $('closeTemplates').onclick = () => $('templates').close();
  $('templates').addEventListener('click', (e) => {
    if (e.target !== $('templates')) return;
    const rect = $('templates').getBoundingClientRect();
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    )
      $('templates').close();
  });
  $('templates').addEventListener('close', () => $('gallery').replaceChildren());
}

export { initPicker, openPicker };
