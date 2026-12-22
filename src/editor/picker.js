import { insertSlide, setSlideHeading, targetHeading } from '../deck/commands.js';
import { deck } from '../deck/model.js';
import { $, elem } from './dom.js';
import { t } from './language.js';
import { slideInsertion } from './navigation.js';
import { closeOutline, finishEmptyHeadings, outlineTarget } from './outline.js';
import { resizeSmall } from './preview.js';
import { activeReference } from './references.js';
import { selectSlide } from './session.js';
import { isReady } from './status.js';
import { closePop } from './toolbar.js';
import { setTrayMobile } from './tree.js';
import { render } from '../render/page.js';
import { catalog, createSlide, layoutName, order } from '../slides/catalog.js';

const categories = { All: '전체', Text: '텍스트', Research: '연구' };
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
  for (const tab of $('categories').children)
    tab.setAttribute('aria-pressed', String(category === tab.dataset.category));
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
      const name = layoutName(id);
      item.setAttribute('aria-label', name);
      frame.setAttribute('aria-hidden', 'true');
      item.append(frame, elem('span', '', name));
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
  ({ target: pickerTarget, index: pickerIndex } = slideInsertion(planned));
  closePop();
  $('snack').hidden = true;
  updatePickerHint();
  setTrayMobile(false);
  $('templates').showModal();
  displayChoices('All');
  $('closeTemplates').focus({ preventScroll: true });
}

function updatePickerHint() {
  const h = targetHeading(pickerTarget);
  $('chooserHint').textContent = h
    ? t(`Under ${h.num}  ${h.title}`, `${h.num}  ${h.title} 아래에 추가`)
    : t(`Insert after slide ${pickerIndex}`, `슬라이드 ${pickerIndex} 다음에 추가`);
}

function refreshPickerLanguage() {
  for (const tab of $('categories').children) {
    const { category } = tab.dataset;
    tab.textContent = t(category, categories[category]);
  }
  if (!$('templates').open) return;
  updatePickerHint();
  for (const item of $('gallery').children) {
    const name = layoutName(item.dataset.template);
    item.setAttribute('aria-label', name);
    item.lastElementChild.textContent = name;
  }
}

function initPicker() {
  document.fonts.addEventListener('loadingdone', () => {
    if (!$('templates').open) return;
    for (const item of $('gallery').children)
      paintSample(item.querySelector('.frame'), item.dataset.template);
  });
  for (const category of Object.keys(categories)) {
    const button = elem('button', 'tab');
    button.dataset.category = category;
    button.onclick = () => displayChoices(category);
    $('categories').appendChild(button);
  }
  refreshPickerLanguage();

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

export { initPicker, openPicker, refreshPickerLanguage };
